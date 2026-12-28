'use strict';

/*************************************************************************
 * MONTE CARLO AKÜMÜLATÖR & VERİ BİRLEŞTİRME MODÜLÜ (mc-acc.js)
 * Hem hızlı çekirdekten hem tam (engine.js) worker modundan gelen tek
 * çekiliş sonuçlarını bellek dostu TypedArray istatistiklerine toplar.
 *************************************************************************/

const MC_PROV_BINS = 500; // %0.2 adım (0..100)
const MC_DIST_BINS = 200; // %0.5 adım (0..100)
const MC_PRES_PROV_BINS = 200;

function createMcAccumulator(setup, capacity) {
  const P = setup.P;
  const A = setup.alliances.length;
  const N_PROV = setup.provinces.length;
  const N_CONST = setup.constituencies.length;
  const D_TOT = setup.totalDistricts || 0;
  const cap = Math.max(1, capacity | 0);

  // Exact PMF offset tabloları
  const provPmfOffsets = new Int32Array(N_PROV);
  let provPmfSlots = 0;
  for (let i = 0; i < N_PROV; i++) {
    provPmfOffsets[i] = provPmfSlots;
    provPmfSlots += (setup.provinces[i].mv || 0) + 1;
  }
  const constPmfOffsets = new Int32Array(N_CONST);
  let constPmfSlots = 0;
  for (let i = 0; i < N_CONST; i++) {
    constPmfOffsets[i] = constPmfSlots;
    constPmfSlots += (setup.constituencies[i].mv || 0) + 1;
  }

  const presC = setup.includePresidential && setup.pres ? setup.pres.C : 0;

  const provVoteMin = new Float32Array(N_PROV * P);
  provVoteMin.fill(101);
  const provVoteMax = new Float32Array(N_PROV * P);
  provVoteMax.fill(-1);

  const constVoteMin = new Float32Array(N_CONST * P);
  constVoteMin.fill(101);
  const constVoteMax = new Float32Array(N_CONST * P);
  constVoteMax.fill(-1);

  let distAcc = null;
  if (setup.includeDistricts && D_TOT > 0) {
    const distVoteMin = new Float32Array(D_TOT * P);
    distVoteMin.fill(101);
    const distVoteMax = new Float32Array(D_TOT * P);
    distVoteMax.fill(-1);
    distAcc = {
      distVoteSum: new Float64Array(D_TOT * P),
      distVoteSumSq: new Float64Array(D_TOT * P),
      distVoteMin,
      distVoteMax,
      distVoteBins: new Uint32Array(D_TOT * P * MC_DIST_BINS),
      distFirstVoteCounts: new Uint32Array(D_TOT * P),
      distFlipCounts: new Uint32Array(D_TOT),
      distMarginSum: new Float64Array(D_TOT),
    };
  }

  let presAcc = null;
  if (presC > 0) {
    const provR1VoteMin = new Float32Array(N_PROV * presC).fill(101);
    const provR1VoteMax = new Float32Array(N_PROV * presC).fill(-1);
    const provR2VoteMin = new Float32Array(N_PROV * presC).fill(101);
    const provR2VoteMax = new Float32Array(N_PROV * presC).fill(-1);
    const hasDists = setup.includeDistricts && D_TOT > 0;
    presAcc = {
      C: presC,
      r1NatVoteArr: new Float32Array(cap * presC),
      r1WinnerArr: new Int16Array(cap),
      top1Arr: new Int16Array(cap),
      top2Arr: new Int16Array(cap),
      r2PctAArr: new Float32Array(cap),
      r2WinnerArr: new Int16Array(cap),
      overallWinnerArr: new Int16Array(cap),
      r1TurnoutArr: new Float32Array(cap),
      r2TurnoutArr: new Float32Array(cap),
      provR1VoteSum: new Float64Array(N_PROV * presC),
      provR1VoteSumSq: new Float64Array(N_PROV * presC),
      provR1VoteMin,
      provR1VoteMax,
      provR1VoteBins: new Uint32Array(N_PROV * presC * MC_PRES_PROV_BINS),
      provR1WinCounts: new Uint32Array(N_PROV * presC),
      provR1MarginSum: new Float64Array(N_PROV),
      provR2AppearCounts: new Uint32Array(N_PROV * presC),
      provR2VoteSum: new Float64Array(N_PROV * presC),
      provR2VoteSumSq: new Float64Array(N_PROV * presC),
      provR2VoteMin,
      provR2VoteMax,
      provR2VoteBins: new Uint32Array(N_PROV * presC * MC_PRES_PROV_BINS),
      provR2WinCounts: new Uint32Array(N_PROV * presC),
      provR2MarginSum: new Float64Array(N_PROV),
      distR1VoteSum: hasDists ? new Float64Array(D_TOT * presC) : null,
      distR1VoteSumSq: hasDists ? new Float64Array(D_TOT * presC) : null,
      distR1VoteMin: hasDists ? new Float32Array(D_TOT * presC).fill(101) : null,
      distR1VoteMax: hasDists ? new Float32Array(D_TOT * presC).fill(-1) : null,
      distR1VoteBins: hasDists ? new Uint32Array(D_TOT * presC * MC_DIST_BINS) : null,
      distR1WinCounts: hasDists ? new Uint32Array(D_TOT * presC) : null,
      distR1MarginSum: hasDists ? new Float64Array(D_TOT) : null,
      distR2AppearCounts: hasDists ? new Uint32Array(D_TOT * presC) : null,
      distR2VoteSum: hasDists ? new Float64Array(D_TOT * presC) : null,
      distR2VoteSumSq: hasDists ? new Float64Array(D_TOT * presC) : null,
      distR2VoteMin: hasDists ? new Float32Array(D_TOT * presC).fill(101) : null,
      distR2VoteMax: hasDists ? new Float32Array(D_TOT * presC).fill(-1) : null,
      distR2VoteBins: hasDists ? new Uint32Array(D_TOT * presC * MC_DIST_BINS) : null,
      distR2WinCounts: hasDists ? new Uint32Array(D_TOT * presC) : null,
      distR2MarginSum: hasDists ? new Float64Array(D_TOT) : null,
    };
  }

  const B = A > 0 && Array.isArray(setup.blocks) ? setup.blocks.length : 0;
  let blocksAcc = null;
  if (B > 0) {
    const bProvMin = new Float32Array(N_PROV * B);
    bProvMin.fill(101);
    const bProvMax = new Float32Array(N_PROV * B);
    bProvMax.fill(-1);
    const bConstMin = new Float32Array(N_CONST * B);
    bConstMin.fill(101);
    const bConstMax = new Float32Array(N_CONST * B);
    bConstMax.fill(-1);
    let bDistAcc = null;
    if (setup.includeDistricts && D_TOT > 0) {
      const bDistMin = new Float32Array(D_TOT * B);
      bDistMin.fill(101);
      const bDistMax = new Float32Array(D_TOT * B);
      bDistMax.fill(-1);
      bDistAcc = {
        distVoteSum: new Float64Array(D_TOT * B),
        distVoteSumSq: new Float64Array(D_TOT * B),
        distVoteMin: bDistMin,
        distVoteMax: bDistMax,
        distVoteBins: new Uint32Array(D_TOT * B * MC_DIST_BINS),
        distFirstVoteCounts: new Uint32Array(D_TOT * B),
        distFlipCounts: new Uint32Array(D_TOT),
        distMarginSum: new Float64Array(D_TOT),
      };
    }
    blocksAcc = {
      B,
      provVoteSum: new Float64Array(N_PROV * B),
      provVoteSumSq: new Float64Array(N_PROV * B),
      provVoteMin: bProvMin,
      provVoteMax: bProvMax,
      provVoteBins: new Uint32Array(N_PROV * B * MC_PROV_BINS),
      provFirstVoteCounts: new Uint32Array(N_PROV * B),
      provFlipCounts: new Uint32Array(N_PROV),
      provMarginSum: new Float64Array(N_PROV),
      provSeatSum: new Float64Array(N_PROV * B),
      provSeatSumSq: new Float64Array(N_PROV * B),
      provSeatMax: new Uint16Array(N_PROV * B),
      provSeatPmf: new Uint32Array(provPmfSlots * B),
      provFirstSeatCounts: new Uint32Array(N_PROV * B),
      constVoteSum: new Float64Array(N_CONST * B),
      constVoteSumSq: new Float64Array(N_CONST * B),
      constVoteMin: bConstMin,
      constVoteMax: bConstMax,
      constVoteBins: new Uint32Array(N_CONST * B * MC_PROV_BINS),
      constFirstVoteCounts: new Uint32Array(N_CONST * B),
      constMarginSum: new Float64Array(N_CONST),
      constSeatSum: new Float64Array(N_CONST * B),
      constSeatSumSq: new Float64Array(N_CONST * B),
      constSeatMax: new Uint16Array(N_CONST * B),
      constSeatPmf: new Uint32Array(constPmfSlots * B),
      dist: bDistAcc,
    };
  }

  return {
    capacity: cap,
    count: 0,
    P,
    A,
    N_PROV,
    N_CONST,
    D_TOT,
    provPmfOffsets,
    provPmfSlots,
    constPmfOffsets,
    constPmfSlots,

    natVoteArr: new Float32Array(cap * P),
    natSeatArr: new Uint16Array(cap * P),
    natVoteFirstCounts: new Uint32Array(P),
    natSeatFirstCounts: new Uint32Array(P),
    natSeatSoloFirstCounts: new Uint32Array(P),
    passCounts: new Uint32Array(P),
    maj301Counts: new Uint32Array(P),
    maj360Counts: new Uint32Array(P),
    maj400Counts: new Uint32Array(P),
    hungCount: 0,
    thresholdIgnoredCount: 0,
    repVoteSum: 0,
    repVoteSumSq: 0,

    allVoteArr: new Float32Array(cap * Math.max(1, A)),
    allSeatArr: new Uint16Array(cap * Math.max(1, A)),
    allPassCounts: new Uint32Array(Math.max(1, A)),
    allFirstSeatCounts: new Uint32Array(Math.max(1, A)),
    allMaj301Counts: new Uint32Array(Math.max(1, A)),
    allMaj360Counts: new Uint32Array(Math.max(1, A)),

    provVoteSum: new Float64Array(N_PROV * P),
    provVoteSumSq: new Float64Array(N_PROV * P),
    provVoteMin,
    provVoteMax,
    provVoteBins: new Uint32Array(N_PROV * P * MC_PROV_BINS),
    provFirstVoteCounts: new Uint32Array(N_PROV * P),
    provFlipCounts: new Uint32Array(N_PROV),
    provMarginSum: new Float64Array(N_PROV),
    provSeatSum: new Float64Array(N_PROV * P),
    provSeatSumSq: new Float64Array(N_PROV * P),
    provSeatMax: new Uint16Array(N_PROV * P),
    provSeatPmf: new Uint32Array(provPmfSlots * P),
    provFirstSeatCounts: new Uint32Array(N_PROV * P),

    constVoteSum: new Float64Array(N_CONST * P),
    constVoteSumSq: new Float64Array(N_CONST * P),
    constVoteMin,
    constVoteMax,
    constVoteBins: new Uint32Array(N_CONST * P * MC_PROV_BINS),
    constFirstVoteCounts: new Uint32Array(N_CONST * P),
    constMarginSum: new Float64Array(N_CONST),
    constSeatSum: new Float64Array(N_CONST * P),
    constSeatSumSq: new Float64Array(N_CONST * P),
    constSeatMax: new Uint16Array(N_CONST * P),
    constSeatPmf: new Uint32Array(constPmfSlots * P),

    dist: distAcc,
    blocks: blocksAcc,
    pres: presAcc,
  };
}

let _mcAccBlockSeatTmp = null;

function mcClampBin(pct, numBins) {
  const b = Math.floor((pct / 100) * numBins);
  return b < 0 ? 0 : b >= numBins ? numBins - 1 : b;
}

function recordMcDraw(acc, setup, draw) {
  const idx = acc.count;
  if (idx >= acc.capacity) return;
  const P = acc.P;
  const A = acc.A;
  const N_PROV = acc.N_PROV;
  const N_CONST = acc.N_CONST;
  const dNatVotes = draw.natVotes;
  const dNatSeats = draw.natSeats;
  const dProvVotes = draw.provVotes;
  const dProvSeats = draw.provSeats;
  const dConstVotes = draw.constVotes;
  const dConstSeats = draw.constSeats;

  const digerIdx = setup.digerIdx !== undefined ? setup.digerIdx : (setup.allPartyIds ? setup.allPartyIds.indexOf('diger') : -1);
  const soloDigerBIdx = setup.soloDigerBlockIdx !== undefined
    ? setup.soloDigerBlockIdx
    : (Array.isArray(setup.blocks) ? setup.blocks.findIndex((b) => b.id === 'solo_diger' || (digerIdx >= 0 && b.partyIdx === digerIdx)) : -1);
  const fallbackP = digerIdx === 0 && P > 1 ? 1 : 0;

  // Ulusal oy & koltuk
  const nOff = idx * P;
  let topVoteP = fallbackP;
  let topVoteV = -1;
  let topSeatV = -1;
  let topSeatCount = 0;
  let soloSeatWinner = -1;
  for (let p = 0; p < P; p++) {
    const v = draw.natVotes[p] || 0;
    const s = draw.natSeats[p] || 0;
    acc.natVoteArr[nOff + p] = v;
    acc.natSeatArr[nOff + p] = s;
    if (draw.passedParty[p]) acc.passCounts[p]++;
    if (s >= 301) acc.maj301Counts[p]++;
    if (s >= 360) acc.maj360Counts[p]++;
    if (s >= 400) acc.maj400Counts[p]++;
    if (p !== digerIdx || P === 1) {
      if (v > topVoteV) {
        topVoteV = v;
        topVoteP = p;
      }
      if (s > topSeatV) {
        topSeatV = s;
        topSeatCount = 1;
        soloSeatWinner = p;
      } else if (s === topSeatV && s > 0) {
        topSeatCount++;
      }
    }
  }
  acc.natVoteFirstCounts[topVoteP]++;
  if (topSeatV > 0) {
    for (let p = 0; p < P; p++) {
      if ((p !== digerIdx || P === 1) && (draw.natSeats[p] || 0) === topSeatV) acc.natSeatFirstCounts[p]++;
    }
    if (topSeatCount === 1 && soloSeatWinner >= 0) acc.natSeatSoloFirstCounts[soloSeatWinner]++;
  }
  if (topSeatV < 301) acc.hungCount++;
  if (draw.thresholdIgnored) acc.thresholdIgnoredCount++;
  acc.repVoteSum += draw.representedVote || 0;
  acc.repVoteSumSq += (draw.representedVote || 0) * (draw.representedVote || 0);

  // İttifaklar
  if (A > 0) {
    const aOff = idx * A;
    let bestAllSeat = -1;
    let bestAllP = -1;
    for (let a = 0; a < A; a++) {
      const av = draw.allianceVotes[a] || 0;
      let as = 0;
      for (const m of setup.alliances[a].memberIndices) as += draw.natSeats[m] || 0;
      acc.allVoteArr[aOff + a] = av;
      acc.allSeatArr[aOff + a] = as;
      if (draw.alliancePassed[a]) acc.allPassCounts[a]++;
      if (as >= 301) acc.allMaj301Counts[a]++;
      if (as >= 360) acc.allMaj360Counts[a]++;
      if (as > bestAllSeat) {
        bestAllSeat = as;
        bestAllP = a;
      }
    }
    if (bestAllSeat > 0 && bestAllP >= 0) acc.allFirstSeatCounts[bestAllP]++;
  }

  // 81 İl
  const provVoteSum = acc.provVoteSum;
  const provVoteSumSq = acc.provVoteSumSq;
  const provVoteMin = acc.provVoteMin;
  const provVoteMax = acc.provVoteMax;
  const provVoteBins = acc.provVoteBins;
  const provSeatSum = acc.provSeatSum;
  const provSeatSumSq = acc.provSeatSumSq;
  const provSeatMax = acc.provSeatMax;
  const provSeatPmf = acc.provSeatPmf;
  const provPmfOffsets = acc.provPmfOffsets;
  const provFirstVoteCounts = acc.provFirstVoteCounts;
  const provFlipCounts = acc.provFlipCounts;
  const provMarginSum = acc.provMarginSum;
  const provFirstSeatCounts = acc.provFirstSeatCounts;
  for (let i = 0; i < N_PROV; i++) {
    const pOff = i * P;
    const mv = setup.provinces[i].mv || 0;
    const pmfBase = provPmfOffsets[i] * P;
    let v1 = -1;
    let v2 = -1;
    let winV = fallbackP;
    let sTop = 0;
    for (let p = 0; p < P; p++) {
      const v = dProvVotes[pOff + p] || 0;
      const s = dProvSeats[pOff + p] || 0;
      const cell = pOff + p;
      provVoteSum[cell] += v;
      provVoteSumSq[cell] += v * v;
      if (v < provVoteMin[cell]) provVoteMin[cell] = v;
      if (v > provVoteMax[cell]) provVoteMax[cell] = v;
      let bin = ((v / 100) * MC_PROV_BINS) | 0;
      if (bin < 0) bin = 0;
      else if (bin >= MC_PROV_BINS) bin = MC_PROV_BINS - 1;
      provVoteBins[cell * MC_PROV_BINS + bin]++;
      if (p !== digerIdx || P === 1) {
        if (v > v1) {
          v2 = v1;
          v1 = v;
          winV = p;
        } else if (v > v2) {
          v2 = v;
        }
      }
      provSeatSum[cell] += s;
      provSeatSumSq[cell] += s * s;
      if (s > provSeatMax[cell]) provSeatMax[cell] = s;
      const cs = s <= mv ? s : mv;
      provSeatPmf[pmfBase + p * (mv + 1) + cs]++;
      if ((p !== digerIdx || P === 1) && s > sTop) sTop = s;
    }
    provFirstVoteCounts[pOff + winV]++;
    if (winV !== setup.provinces[i].win2023) provFlipCounts[i]++;
    provMarginSum[i] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
    if (sTop > 0) {
      for (let p = 0; p < P; p++) {
        if ((p !== digerIdx || P === 1) && (dProvSeats[pOff + p] || 0) === sTop) provFirstSeatCounts[pOff + p]++;
      }
    }
  }

  // 87 Seçim Çevresi
  const constVoteSum = acc.constVoteSum;
  const constVoteSumSq = acc.constVoteSumSq;
  const constVoteMin = acc.constVoteMin;
  const constVoteMax = acc.constVoteMax;
  const constVoteBins = acc.constVoteBins;
  const constSeatSum = acc.constSeatSum;
  const constSeatSumSq = acc.constSeatSumSq;
  const constSeatMax = acc.constSeatMax;
  const constSeatPmf = acc.constSeatPmf;
  const constPmfOffsets = acc.constPmfOffsets;
  const constFirstVoteCounts = acc.constFirstVoteCounts;
  const constMarginSum = acc.constMarginSum;
  for (let u = 0; u < N_CONST; u++) {
    const uOff = u * P;
    const mv = setup.constituencies[u].mv || 0;
    const pmfBase = constPmfOffsets[u] * P;
    let v1 = -1;
    let v2 = -1;
    let winV = fallbackP;
    for (let p = 0; p < P; p++) {
      const v = dConstVotes[uOff + p] || 0;
      const s = dConstSeats[uOff + p] || 0;
      const cell = uOff + p;
      constVoteSum[cell] += v;
      constVoteSumSq[cell] += v * v;
      if (v < constVoteMin[cell]) constVoteMin[cell] = v;
      if (v > constVoteMax[cell]) constVoteMax[cell] = v;
      let bin = ((v / 100) * MC_PROV_BINS) | 0;
      if (bin < 0) bin = 0;
      else if (bin >= MC_PROV_BINS) bin = MC_PROV_BINS - 1;
      constVoteBins[cell * MC_PROV_BINS + bin]++;
      if (p !== digerIdx || P === 1) {
        if (v > v1) {
          v2 = v1;
          v1 = v;
          winV = p;
        } else if (v > v2) {
          v2 = v;
        }
      }
      constSeatSum[cell] += s;
      constSeatSumSq[cell] += s * s;
      if (s > constSeatMax[cell]) constSeatMax[cell] = s;
      const cs = s <= mv ? s : mv;
      constSeatPmf[pmfBase + p * (mv + 1) + cs]++;
    }
    constFirstVoteCounts[uOff + winV]++;
    constMarginSum[u] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
  }

  // 973 İlçe
  if (acc.dist && draw.distVotes) {
    const dAcc = acc.dist;
    const dDistVotes = draw.distVotes;
    const distVoteSum = dAcc.distVoteSum;
    const distVoteSumSq = dAcc.distVoteSumSq;
    const distVoteMin = dAcc.distVoteMin;
    const distVoteMax = dAcc.distVoteMax;
    const distVoteBins = dAcc.distVoteBins;
    const distFirstVoteCounts = dAcc.distFirstVoteCounts;
    const distFlipCounts = dAcc.distFlipCounts;
    const distMarginSum = dAcc.distMarginSum;
    const pddList = setup.provDistrictData;
    for (let i = 0; i < N_PROV; i++) {
      const districts = pddList[i].districts;
      for (let j = 0; j < districts.length; j++) {
        const dm = districts[j];
        const gIdx = dm.globalIdx;
        const dOff = gIdx * P;
        let v1 = -1;
        let v2 = -1;
        let winV = fallbackP;
        for (let p = 0; p < P; p++) {
          const cell = dOff + p;
          const v = dDistVotes[cell] || 0;
          distVoteSum[cell] += v;
          distVoteSumSq[cell] += v * v;
          if (v < distVoteMin[cell]) distVoteMin[cell] = v;
          if (v > distVoteMax[cell]) distVoteMax[cell] = v;
          let bin = ((v / 100) * MC_DIST_BINS) | 0;
          if (bin < 0) bin = 0;
          else if (bin >= MC_DIST_BINS) bin = MC_DIST_BINS - 1;
          distVoteBins[cell * MC_DIST_BINS + bin]++;
          if (p !== digerIdx || P === 1) {
            if (v > v1) {
              v2 = v1;
              v1 = v;
              winV = p;
            } else if (v > v2) {
              v2 = v;
            }
          }
        }
        distFirstVoteCounts[dOff + winV]++;
        if (winV !== dm.win2023) distFlipCounts[gIdx]++;
        distMarginSum[gIdx] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
      }
    }
  }

  // İttifak + Tekil Parti Blokları (İl, Seçim Çevresi, İlçe)
  if (acc.blocks && setup.blocks) {
    const bAcc = acc.blocks;
    const B = bAcc.B;
    const blocks = setup.blocks;
    const fallbackB = soloDigerBIdx === 0 && B > 1 ? 1 : 0;
    if (!_mcAccBlockSeatTmp || _mcAccBlockSeatTmp.length < B) _mcAccBlockSeatTmp = new Int32Array(B);
    const bSeatTmp = _mcAccBlockSeatTmp;
    const bProvVoteSum = bAcc.provVoteSum;
    const bProvVoteSumSq = bAcc.provVoteSumSq;
    const bProvVoteMin = bAcc.provVoteMin;
    const bProvVoteMax = bAcc.provVoteMax;
    const bProvVoteBins = bAcc.provVoteBins;
    const bProvSeatSum = bAcc.provSeatSum;
    const bProvSeatSumSq = bAcc.provSeatSumSq;
    const bProvSeatMax = bAcc.provSeatMax;
    const bProvSeatPmf = bAcc.provSeatPmf;

    for (let i = 0; i < N_PROV; i++) {
      const pOff = i * P;
      const bOff = i * B;
      const mv = setup.provinces[i].mv || 0;
      const pmfBase = provPmfOffsets[i] * B;
      let v1 = -1;
      let v2 = -1;
      let winB = fallbackB;
      let sTop = 0;
      for (let b = 0; b < B; b++) {
        const mis = blocks[b].memberIndices;
        let v = 0;
        let s = 0;
        for (let k = 0; k < mis.length; k++) {
          const m = mis[k];
          v += dProvVotes[pOff + m] || 0;
          s += dProvSeats[pOff + m] || 0;
        }
        const cell = bOff + b;
        bSeatTmp[b] = s;
        bProvVoteSum[cell] += v;
        bProvVoteSumSq[cell] += v * v;
        if (v < bProvVoteMin[cell]) bProvVoteMin[cell] = v;
        if (v > bProvVoteMax[cell]) bProvVoteMax[cell] = v;
        let bin = ((v / 100) * MC_PROV_BINS) | 0;
        if (bin < 0) bin = 0;
        else if (bin >= MC_PROV_BINS) bin = MC_PROV_BINS - 1;
        bProvVoteBins[cell * MC_PROV_BINS + bin]++;
        if (b !== soloDigerBIdx || B === 1) {
          if (v > v1) {
            v2 = v1;
            v1 = v;
            winB = b;
          } else if (v > v2) {
            v2 = v;
          }
        }
        bProvSeatSum[cell] += s;
        bProvSeatSumSq[cell] += s * s;
        if (s > bProvSeatMax[cell]) bProvSeatMax[cell] = s;
        const cs = s <= mv ? s : mv;
        bProvSeatPmf[pmfBase + b * (mv + 1) + cs]++;
        if ((b !== soloDigerBIdx || B === 1) && s > sTop) sTop = s;
      }
      bAcc.provFirstVoteCounts[bOff + winB]++;
      if (winB !== setup.provinces[i].blockWin2023) bAcc.provFlipCounts[i]++;
      bAcc.provMarginSum[i] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
      if (sTop > 0) {
        for (let b = 0; b < B; b++) {
          if ((b !== soloDigerBIdx || B === 1) && bSeatTmp[b] === sTop) bAcc.provFirstSeatCounts[bOff + b]++;
        }
      }
    }

    const bConstVoteSum = bAcc.constVoteSum;
    const bConstVoteSumSq = bAcc.constVoteSumSq;
    const bConstVoteMin = bAcc.constVoteMin;
    const bConstVoteMax = bAcc.constVoteMax;
    const bConstVoteBins = bAcc.constVoteBins;
    const bConstSeatSum = bAcc.constSeatSum;
    const bConstSeatSumSq = bAcc.constSeatSumSq;
    const bConstSeatMax = bAcc.constSeatMax;
    const bConstSeatPmf = bAcc.constSeatPmf;
    for (let u = 0; u < N_CONST; u++) {
      const uOff = u * P;
      const bOff = u * B;
      const mv = setup.constituencies[u].mv || 0;
      const pmfBase = constPmfOffsets[u] * B;
      let v1 = -1;
      let v2 = -1;
      let winB = fallbackB;
      for (let b = 0; b < B; b++) {
        const mis = blocks[b].memberIndices;
        let v = 0;
        let s = 0;
        for (let k = 0; k < mis.length; k++) {
          const m = mis[k];
          v += dConstVotes[uOff + m] || 0;
          s += dConstSeats[uOff + m] || 0;
        }
        const cell = bOff + b;
        bConstVoteSum[cell] += v;
        bConstVoteSumSq[cell] += v * v;
        if (v < bConstVoteMin[cell]) bConstVoteMin[cell] = v;
        if (v > bConstVoteMax[cell]) bConstVoteMax[cell] = v;
        let bin = ((v / 100) * MC_PROV_BINS) | 0;
        if (bin < 0) bin = 0;
        else if (bin >= MC_PROV_BINS) bin = MC_PROV_BINS - 1;
        bConstVoteBins[cell * MC_PROV_BINS + bin]++;
        if (b !== soloDigerBIdx || B === 1) {
          if (v > v1) {
            v2 = v1;
            v1 = v;
            winB = b;
          } else if (v > v2) {
            v2 = v;
          }
        }
        bConstSeatSum[cell] += s;
        bConstSeatSumSq[cell] += s * s;
        if (s > bConstSeatMax[cell]) bConstSeatMax[cell] = s;
        const cs = s <= mv ? s : mv;
        bConstSeatPmf[pmfBase + b * (mv + 1) + cs]++;
      }
      bAcc.constFirstVoteCounts[bOff + winB]++;
      bAcc.constMarginSum[u] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
    }

    if (bAcc.dist && draw.distVotes) {
      const bdAcc = bAcc.dist;
      const dDistVotes = draw.distVotes;
      const bdVoteSum = bdAcc.distVoteSum;
      const bdVoteSumSq = bdAcc.distVoteSumSq;
      const bdVoteMin = bdAcc.distVoteMin;
      const bdVoteMax = bdAcc.distVoteMax;
      const bdVoteBins = bdAcc.distVoteBins;
      const bdFirstCounts = bdAcc.distFirstVoteCounts;
      const bdFlipCounts = bdAcc.distFlipCounts;
      const bdMarginSum = bdAcc.distMarginSum;
      const pddList = setup.provDistrictData;
      for (let i = 0; i < N_PROV; i++) {
        const districts = pddList[i].districts;
        for (let j = 0; j < districts.length; j++) {
          const dm = districts[j];
          const gIdx = dm.globalIdx;
          const dOff = gIdx * P;
          const bOff = gIdx * B;
          let v1 = -1;
          let v2 = -1;
          let winB = fallbackB;
          for (let b = 0; b < B; b++) {
            const mis = blocks[b].memberIndices;
            let v = 0;
            for (let k = 0; k < mis.length; k++) v += dDistVotes[dOff + mis[k]] || 0;
            const cell = bOff + b;
            bdVoteSum[cell] += v;
            bdVoteSumSq[cell] += v * v;
            if (v < bdVoteMin[cell]) bdVoteMin[cell] = v;
            if (v > bdVoteMax[cell]) bdVoteMax[cell] = v;
            let bin = ((v / 100) * MC_DIST_BINS) | 0;
            if (bin < 0) bin = 0;
            else if (bin >= MC_DIST_BINS) bin = MC_DIST_BINS - 1;
            bdVoteBins[cell * MC_DIST_BINS + bin]++;
            if (b !== soloDigerBIdx || B === 1) {
              if (v > v1) {
                v2 = v1;
                v1 = v;
                winB = b;
              } else if (v > v2) {
                v2 = v;
              }
            }
          }
          bdFirstCounts[bOff + winB]++;
          if (winB !== dm.blockWin2023) bdFlipCounts[gIdx]++;
          bdMarginSum[gIdx] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
        }
      }
    }
  }

  // Cumhurbaşkanlığı
  if (acc.pres && draw.pres) {
    const pAcc = acc.pres;
    const C = pAcc.C;
    const pr = draw.pres;
    const cOff = idx * C;
    for (let c = 0; c < C; c++) pAcc.r1NatVoteArr[cOff + c] = pr.r1NatPct[c] || 0;
    pAcc.r1WinnerArr[idx] = pr.r1Winner;
    pAcc.top1Arr[idx] = pr.top1;
    pAcc.top2Arr[idx] = pr.top2;
    pAcc.r2PctAArr[idx] = pr.r2PctA;
    pAcc.r2WinnerArr[idx] = pr.r2Winner;
    pAcc.overallWinnerArr[idx] = pr.overallWinner;
    pAcc.r1TurnoutArr[idx] = pr.r1TurnoutPct ?? -1;
    pAcc.r2TurnoutArr[idx] = pr.r2TurnoutPct ?? -1;

    const t1 = pr.top1;
    const t2 = pr.top2;
    for (let i = 0; i < N_PROV; i++) {
      const pCOff = i * C;
      let v1 = -1;
      let v2 = -1;
      for (let c = 0; c < C; c++) {
        const v = pr.r1ProvPct[pCOff + c] || 0;
        pAcc.provR1VoteSum[pCOff + c] += v;
        pAcc.provR1VoteSumSq[pCOff + c] += v * v;
        if (v < pAcc.provR1VoteMin[pCOff + c]) pAcc.provR1VoteMin[pCOff + c] = v;
        if (v > pAcc.provR1VoteMax[pCOff + c]) pAcc.provR1VoteMax[pCOff + c] = v;
        pAcc.provR1VoteBins[(pCOff + c) * MC_PRES_PROV_BINS + mcClampBin(v, MC_PRES_PROV_BINS)]++;
        if (v > v1) { v2 = v1; v1 = v; }
        else if (v > v2) { v2 = v; }
      }
      pAcc.provR1MarginSum[i] += Math.max(0, v1 - (v2 < 0 ? 0 : v2));
      pAcc.provR1WinCounts[pCOff + pr.r1ProvWinner[i]]++;
      pAcc.provR2WinCounts[pCOff + pr.r2ProvWinner[i]]++;

      if (pr.r2ProvPctA && t1 >= 0 && t1 < C) {
        const vA = pr.r2ProvPctA[i];
        const idxA = pCOff + t1;
        pAcc.provR2AppearCounts[idxA]++;
        pAcc.provR2VoteSum[idxA] += vA;
        pAcc.provR2VoteSumSq[idxA] += vA * vA;
        if (vA < pAcc.provR2VoteMin[idxA]) pAcc.provR2VoteMin[idxA] = vA;
        if (vA > pAcc.provR2VoteMax[idxA]) pAcc.provR2VoteMax[idxA] = vA;
        pAcc.provR2VoteBins[idxA * MC_PRES_PROV_BINS + mcClampBin(vA, MC_PRES_PROV_BINS)]++;

        if (t2 >= 0 && t2 < C && t2 !== t1) {
          const vB = 100 - vA;
          const idxB = pCOff + t2;
          pAcc.provR2AppearCounts[idxB]++;
          pAcc.provR2VoteSum[idxB] += vB;
          pAcc.provR2VoteSumSq[idxB] += vB * vB;
          if (vB < pAcc.provR2VoteMin[idxB]) pAcc.provR2VoteMin[idxB] = vB;
          if (vB > pAcc.provR2VoteMax[idxB]) pAcc.provR2VoteMax[idxB] = vB;
          pAcc.provR2VoteBins[idxB * MC_PRES_PROV_BINS + mcClampBin(vB, MC_PRES_PROV_BINS)]++;
          pAcc.provR2MarginSum[i] += Math.abs(vA - vB);
        } else {
          pAcc.provR2MarginSum[i] += 100;
        }
      }
    }
    if (pAcc.distR1WinCounts && pr.r1DistWinner) {
      const distR1WinCounts = pAcc.distR1WinCounts;
      const distR2WinCounts = pAcc.distR2WinCounts;
      const distR1VoteSum = pAcc.distR1VoteSum;
      const distR1VoteSumSq = pAcc.distR1VoteSumSq;
      const distR1VoteMin = pAcc.distR1VoteMin;
      const distR1VoteMax = pAcc.distR1VoteMax;
      const distR1VoteBins = pAcc.distR1VoteBins;
      const distR1MarginSum = pAcc.distR1MarginSum;
      const distR2AppearCounts = pAcc.distR2AppearCounts;
      const distR2VoteSum = pAcc.distR2VoteSum;
      const distR2VoteSumSq = pAcc.distR2VoteSumSq;
      const distR2VoteMin = pAcc.distR2VoteMin;
      const distR2VoteMax = pAcc.distR2VoteMax;
      const distR2VoteBins = pAcc.distR2VoteBins;
      const distR2MarginSum = pAcc.distR2MarginSum;
      const r1DistWinner = pr.r1DistWinner;
      const r2DistWinner = pr.r2DistWinner;
      const r1DistPct = pr.r1DistPct;
      const r2DistPctA = pr.r2DistPctA;
      const dTot = acc.D_TOT;
      for (let g = 0; g < dTot; g++) {
        const dCOff = g * C;
        distR1WinCounts[dCOff + r1DistWinner[g]]++;
        distR2WinCounts[dCOff + r2DistWinner[g]]++;
        if (r1DistPct) {
          let dv1 = -1;
          let dv2 = -1;
          for (let c = 0; c < C; c++) {
            const cell = dCOff + c;
            const v = r1DistPct[cell] || 0;
            distR1VoteSum[cell] += v;
            distR1VoteSumSq[cell] += v * v;
            if (v < distR1VoteMin[cell]) distR1VoteMin[cell] = v;
            if (v > distR1VoteMax[cell]) distR1VoteMax[cell] = v;
            let bin = ((v / 100) * MC_DIST_BINS) | 0;
            if (bin < 0) bin = 0;
            else if (bin >= MC_DIST_BINS) bin = MC_DIST_BINS - 1;
            distR1VoteBins[cell * MC_DIST_BINS + bin]++;
            if (v > dv1) { dv2 = dv1; dv1 = v; }
            else if (v > dv2) { dv2 = v; }
          }
          distR1MarginSum[g] += Math.max(0, dv1 - (dv2 < 0 ? 0 : dv2));
        }
        if (r2DistPctA && t1 >= 0 && t1 < C) {
          const vA = r2DistPctA[g];
          const idxA = dCOff + t1;
          distR2AppearCounts[idxA]++;
          distR2VoteSum[idxA] += vA;
          distR2VoteSumSq[idxA] += vA * vA;
          if (vA < distR2VoteMin[idxA]) distR2VoteMin[idxA] = vA;
          if (vA > distR2VoteMax[idxA]) distR2VoteMax[idxA] = vA;
          let binA = ((vA / 100) * MC_DIST_BINS) | 0;
          if (binA < 0) binA = 0;
          else if (binA >= MC_DIST_BINS) binA = MC_DIST_BINS - 1;
          distR2VoteBins[idxA * MC_DIST_BINS + binA]++;

          if (t2 >= 0 && t2 < C && t2 !== t1) {
            const vB = 100 - vA;
            const idxB = dCOff + t2;
            distR2AppearCounts[idxB]++;
            distR2VoteSum[idxB] += vB;
            distR2VoteSumSq[idxB] += vB * vB;
            if (vB < distR2VoteMin[idxB]) distR2VoteMin[idxB] = vB;
            if (vB > distR2VoteMax[idxB]) distR2VoteMax[idxB] = vB;
            let binB = ((vB / 100) * MC_DIST_BINS) | 0;
            if (binB < 0) binB = 0;
            else if (binB >= MC_DIST_BINS) binB = MC_DIST_BINS - 1;
            distR2VoteBins[idxB * MC_DIST_BINS + binB]++;
            distR2MarginSum[g] += Math.abs(vA - vB);
          } else {
            distR2MarginSum[g] += 100;
          }
        }
      }
    }
  }

  acc.count = idx + 1;
}

function mergeMcAccumulators(master, part) {
  const n = part.count;
  if (n <= 0) return;
  const off = master.count;
  const P = master.P;
  const A = master.A;

  master.natVoteArr.set(part.natVoteArr.subarray(0, n * P), off * P);
  master.natSeatArr.set(part.natSeatArr.subarray(0, n * P), off * P);
  for (let p = 0; p < P; p++) {
    master.natVoteFirstCounts[p] += part.natVoteFirstCounts[p];
    master.natSeatFirstCounts[p] += part.natSeatFirstCounts[p];
    master.natSeatSoloFirstCounts[p] += part.natSeatSoloFirstCounts[p];
    master.passCounts[p] += part.passCounts[p];
    master.maj301Counts[p] += part.maj301Counts[p];
    master.maj360Counts[p] += part.maj360Counts[p];
    master.maj400Counts[p] += part.maj400Counts[p];
  }
  master.hungCount += part.hungCount;
  master.thresholdIgnoredCount += part.thresholdIgnoredCount;
  master.repVoteSum += part.repVoteSum;
  master.repVoteSumSq += part.repVoteSumSq;

  if (A > 0) {
    master.allVoteArr.set(part.allVoteArr.subarray(0, n * A), off * A);
    master.allSeatArr.set(part.allSeatArr.subarray(0, n * A), off * A);
    for (let a = 0; a < A; a++) {
      master.allPassCounts[a] += part.allPassCounts[a];
      master.allFirstSeatCounts[a] += part.allFirstSeatCounts[a];
      master.allMaj301Counts[a] += part.allMaj301Counts[a];
      master.allMaj360Counts[a] += part.allMaj360Counts[a];
    }
  }

  const mergeFloatAdd = (dst, src) => {
    for (let i = 0; i < dst.length; i++) dst[i] += src[i];
  };
  const mergeMin = (dst, src) => {
    for (let i = 0; i < dst.length; i++) if (src[i] < dst[i]) dst[i] = src[i];
  };
  const mergeMax = (dst, src) => {
    for (let i = 0; i < dst.length; i++) if (src[i] > dst[i]) dst[i] = src[i];
  };

  mergeFloatAdd(master.provVoteSum, part.provVoteSum);
  mergeFloatAdd(master.provVoteSumSq, part.provVoteSumSq);
  mergeMin(master.provVoteMin, part.provVoteMin);
  mergeMax(master.provVoteMax, part.provVoteMax);
  mergeFloatAdd(master.provVoteBins, part.provVoteBins);
  mergeFloatAdd(master.provFirstVoteCounts, part.provFirstVoteCounts);
  mergeFloatAdd(master.provFlipCounts, part.provFlipCounts);
  mergeFloatAdd(master.provMarginSum, part.provMarginSum);
  mergeFloatAdd(master.provSeatSum, part.provSeatSum);
  mergeFloatAdd(master.provSeatSumSq, part.provSeatSumSq);
  mergeMax(master.provSeatMax, part.provSeatMax);
  mergeFloatAdd(master.provSeatPmf, part.provSeatPmf);
  mergeFloatAdd(master.provFirstSeatCounts, part.provFirstSeatCounts);

  mergeFloatAdd(master.constVoteSum, part.constVoteSum);
  mergeFloatAdd(master.constVoteSumSq, part.constVoteSumSq);
  mergeMin(master.constVoteMin, part.constVoteMin);
  mergeMax(master.constVoteMax, part.constVoteMax);
  mergeFloatAdd(master.constVoteBins, part.constVoteBins);
  mergeFloatAdd(master.constFirstVoteCounts, part.constFirstVoteCounts);
  mergeFloatAdd(master.constMarginSum, part.constMarginSum);
  mergeFloatAdd(master.constSeatSum, part.constSeatSum);
  mergeFloatAdd(master.constSeatSumSq, part.constSeatSumSq);
  mergeMax(master.constSeatMax, part.constSeatMax);
  mergeFloatAdd(master.constSeatPmf, part.constSeatPmf);

  if (master.dist && part.dist) {
    mergeFloatAdd(master.dist.distVoteSum, part.dist.distVoteSum);
    mergeFloatAdd(master.dist.distVoteSumSq, part.dist.distVoteSumSq);
    mergeMin(master.dist.distVoteMin, part.dist.distVoteMin);
    mergeMax(master.dist.distVoteMax, part.dist.distVoteMax);
    mergeFloatAdd(master.dist.distVoteBins, part.dist.distVoteBins);
    mergeFloatAdd(master.dist.distFirstVoteCounts, part.dist.distFirstVoteCounts);
    mergeFloatAdd(master.dist.distFlipCounts, part.dist.distFlipCounts);
    mergeFloatAdd(master.dist.distMarginSum, part.dist.distMarginSum);
  }

  if (master.blocks && part.blocks) {
    const mb = master.blocks;
    const pb = part.blocks;
    mergeFloatAdd(mb.provVoteSum, pb.provVoteSum);
    mergeFloatAdd(mb.provVoteSumSq, pb.provVoteSumSq);
    mergeMin(mb.provVoteMin, pb.provVoteMin);
    mergeMax(mb.provVoteMax, pb.provVoteMax);
    mergeFloatAdd(mb.provVoteBins, pb.provVoteBins);
    mergeFloatAdd(mb.provFirstVoteCounts, pb.provFirstVoteCounts);
    mergeFloatAdd(mb.provFlipCounts, pb.provFlipCounts);
    mergeFloatAdd(mb.provMarginSum, pb.provMarginSum);
    mergeFloatAdd(mb.provSeatSum, pb.provSeatSum);
    mergeFloatAdd(mb.provSeatSumSq, pb.provSeatSumSq);
    mergeMax(mb.provSeatMax, pb.provSeatMax);
    mergeFloatAdd(mb.provSeatPmf, pb.provSeatPmf);
    mergeFloatAdd(mb.provFirstSeatCounts, pb.provFirstSeatCounts);

    mergeFloatAdd(mb.constVoteSum, pb.constVoteSum);
    mergeFloatAdd(mb.constVoteSumSq, pb.constVoteSumSq);
    mergeMin(mb.constVoteMin, pb.constVoteMin);
    mergeMax(mb.constVoteMax, pb.constVoteMax);
    mergeFloatAdd(mb.constVoteBins, pb.constVoteBins);
    mergeFloatAdd(mb.constFirstVoteCounts, pb.constFirstVoteCounts);
    mergeFloatAdd(mb.constMarginSum, pb.constMarginSum);
    mergeFloatAdd(mb.constSeatSum, pb.constSeatSum);
    mergeFloatAdd(mb.constSeatSumSq, pb.constSeatSumSq);
    mergeMax(mb.constSeatMax, pb.constSeatMax);
    mergeFloatAdd(mb.constSeatPmf, pb.constSeatPmf);

    if (mb.dist && pb.dist) {
      mergeFloatAdd(mb.dist.distVoteSum, pb.dist.distVoteSum);
      mergeFloatAdd(mb.dist.distVoteSumSq, pb.dist.distVoteSumSq);
      mergeMin(mb.dist.distVoteMin, pb.dist.distVoteMin);
      mergeMax(mb.dist.distVoteMax, pb.dist.distVoteMax);
      mergeFloatAdd(mb.dist.distVoteBins, pb.dist.distVoteBins);
      mergeFloatAdd(mb.dist.distFirstVoteCounts, pb.dist.distFirstVoteCounts);
      mergeFloatAdd(mb.dist.distFlipCounts, pb.dist.distFlipCounts);
      mergeFloatAdd(mb.dist.distMarginSum, pb.dist.distMarginSum);
    }
  }

  if (master.pres && part.pres) {
    const mp = master.pres;
    const pp = part.pres;
    const C = mp.C;
    mp.r1NatVoteArr.set(pp.r1NatVoteArr.subarray(0, n * C), off * C);
    mp.r1WinnerArr.set(pp.r1WinnerArr.subarray(0, n), off);
    mp.top1Arr.set(pp.top1Arr.subarray(0, n), off);
    mp.top2Arr.set(pp.top2Arr.subarray(0, n), off);
    mp.r2PctAArr.set(pp.r2PctAArr.subarray(0, n), off);
    mp.r2WinnerArr.set(pp.r2WinnerArr.subarray(0, n), off);
    mp.overallWinnerArr.set(pp.overallWinnerArr.subarray(0, n), off);
    mp.r1TurnoutArr.set(pp.r1TurnoutArr.subarray(0, n), off);
    mp.r2TurnoutArr.set(pp.r2TurnoutArr.subarray(0, n), off);
    mergeFloatAdd(mp.provR1VoteSum, pp.provR1VoteSum);
    mergeFloatAdd(mp.provR1VoteSumSq, pp.provR1VoteSumSq);
    mergeMin(mp.provR1VoteMin, pp.provR1VoteMin);
    mergeMax(mp.provR1VoteMax, pp.provR1VoteMax);
    mergeFloatAdd(mp.provR1VoteBins, pp.provR1VoteBins);
    mergeFloatAdd(mp.provR1WinCounts, pp.provR1WinCounts);
    mergeFloatAdd(mp.provR1MarginSum, pp.provR1MarginSum);
    mergeFloatAdd(mp.provR2AppearCounts, pp.provR2AppearCounts);
    mergeFloatAdd(mp.provR2VoteSum, pp.provR2VoteSum);
    mergeFloatAdd(mp.provR2VoteSumSq, pp.provR2VoteSumSq);
    mergeMin(mp.provR2VoteMin, pp.provR2VoteMin);
    mergeMax(mp.provR2VoteMax, pp.provR2VoteMax);
    mergeFloatAdd(mp.provR2VoteBins, pp.provR2VoteBins);
    mergeFloatAdd(mp.provR2WinCounts, pp.provR2WinCounts);
    mergeFloatAdd(mp.provR2MarginSum, pp.provR2MarginSum);
    if (mp.distR1WinCounts && pp.distR1WinCounts) {
      mergeFloatAdd(mp.distR1VoteSum, pp.distR1VoteSum);
      mergeFloatAdd(mp.distR1VoteSumSq, pp.distR1VoteSumSq);
      mergeMin(mp.distR1VoteMin, pp.distR1VoteMin);
      mergeMax(mp.distR1VoteMax, pp.distR1VoteMax);
      mergeFloatAdd(mp.distR1VoteBins, pp.distR1VoteBins);
      mergeFloatAdd(mp.distR1WinCounts, pp.distR1WinCounts);
      mergeFloatAdd(mp.distR1MarginSum, pp.distR1MarginSum);
      mergeFloatAdd(mp.distR2AppearCounts, pp.distR2AppearCounts);
      mergeFloatAdd(mp.distR2VoteSum, pp.distR2VoteSum);
      mergeFloatAdd(mp.distR2VoteSumSq, pp.distR2VoteSumSq);
      mergeMin(mp.distR2VoteMin, pp.distR2VoteMin);
      mergeMax(mp.distR2VoteMax, pp.distR2VoteMax);
      mergeFloatAdd(mp.distR2VoteBins, pp.distR2VoteBins);
      mergeFloatAdd(mp.distR2WinCounts, pp.distR2WinCounts);
      mergeFloatAdd(mp.distR2MarginSum, pp.distR2MarginSum);
    }
  }

  master.count = off + n;
}

/** Tam (engine.js) worker çıktısını aynı Draw yapısına çevirir. */
function extractMcExactDraw(setup, sim, pres) {
  const P = setup.P;
  const allIds = setup.allPartyIds;
  const N_PROV = setup.provinces.length;
  const N_CONST = setup.constituencies.length;
  const natVotes = new Float64Array(P);
  const natSeats = new Int32Array(P);
  const passedParty = new Uint8Array(P);
  const eligSet = new Set(sim.eligibleParties || []);
  let representedVote = 0;
  for (let p = 0; p < P; p++) {
    const pid = allIds[p];
    natVotes[p] = sim.seatWeightedNational[pid] || 0;
    natSeats[p] = sim.seatsTotal[pid] || 0;
    if (eligSet.has(pid)) {
      passedParty[p] = 1;
      representedVote += natVotes[p];
    }
  }
  const allianceVotes = new Float64Array(setup.alliances.length);
  const alliancePassed = new Uint8Array(setup.alliances.length);
  for (let a = 0; a < setup.alliances.length; a++) {
    const st = (sim.allianceStats || []).find((x) => x.id === setup.alliances[a].id);
    allianceVotes[a] = st ? st.totalPct : 0;
    alliancePassed[a] = st && st.passedThreshold ? 1 : 0;
  }

  const provVotes = new Float64Array(N_PROV * P);
  const provSeats = new Int32Array(N_PROV * P);
  for (let i = 0; i < N_PROV; i++) {
    const pr = sim.provinceResults[setup.provinces[i].id];
    const off = i * P;
    for (let p = 0; p < P; p++) {
      const pid = allIds[p];
      provVotes[off + p] = pr?.simVotes?.[pid] || 0;
      provSeats[off + p] = pr?.seats?.[pid] || 0;
    }
  }

  const constVotes = new Float64Array(N_CONST * P);
  const constSeats = new Int32Array(N_CONST * P);
  for (let u = 0; u < N_CONST; u++) {
    const cu = setup.constituencies[u];
    const pr = sim.provinceResults[cu.provId];
    const src = cu.isMultiRegionUnit ? pr?.regionById?.[cu.regionId] : pr;
    const vObj = src?.seatSimVotes || src?.simVotes || {};
    const sObj = src?.seats || {};
    const off = u * P;
    for (let p = 0; p < P; p++) {
      const pid = allIds[p];
      constVotes[off + p] = vObj[pid] || 0;
      constSeats[off + p] = sObj[pid] || 0;
    }
  }

  let distVotes = null;
  if (setup.includeDistricts && setup.totalDistricts > 0) {
    distVotes = new Float64Array(setup.totalDistricts * P);
    for (let i = 0; i < N_PROV; i++) {
      const pdd = setup.provDistrictData[i];
      const dSim = sim.districtDemos?.[pdd.provId];
      for (const dm of pdd.districts) {
        const dr = dSim?.districtResults?.[dm.id];
        const off = dm.globalIdx * P;
        for (let p = 0; p < P; p++) distVotes[off + p] = dr?.simVotes?.[allIds[p]] || 0;
      }
    }
  }

  let presOut = null;
  if (setup.includePresidential && pres && setup.pres) {
    const C = setup.pres.C;
    const cIds = setup.pres.candidates.map((c) => c.id);
    const idxByCand = Object.fromEntries(cIds.map((id, i) => [id, i]));
    const r1NatPct = new Float64Array(C);
    for (let c = 0; c < C; c++) r1NatPct[c] = pres.weightedNational?.[cIds[c]] || 0;
    const top1 = idxByCand[pres.top1?.id] ?? 0;
    const top2 = idxByCand[pres.top2?.id] ?? 0;
    const r1Winner = pres.firstRoundWinner ? idxByCand[pres.firstRoundWinner.id] : -1;
    const r2 = pres.runoff;
    const r2Winner = r2?.winner ? idxByCand[r2.winner.id] : top1;
    const overallWinner = r1Winner >= 0 ? r1Winner : r2Winner;
    const r1ProvPct = new Float64Array(N_PROV * C);
    const r2ProvPctA = new Float64Array(N_PROV);
    const r1ProvWinner = new Int16Array(N_PROV);
    const r2ProvWinner = new Int16Array(N_PROV);
    const idTop1 = cIds[top1];
    for (let i = 0; i < N_PROV; i++) {
      const pid = setup.provinces[i].id;
      const pr1 = pres.provinceResults[pid];
      const pr2 = r2?.provinceResults?.[pid];
      for (let c = 0; c < C; c++) r1ProvPct[i * C + c] = pr1?.simVotes?.[cIds[c]] || 0;
      r2ProvPctA[i] = pr2?.simVotes?.[idTop1] ?? (top1 === top2 ? 100 : 50);
      r1ProvWinner[i] = idxByCand[pr1?.winnerId] ?? 0;
      r2ProvWinner[i] = idxByCand[pr2?.winnerId] ?? r1ProvWinner[i];
    }
    let r1DistPct = null;
    let r2DistPctA = null;
    let r1DistWinner = null;
    let r2DistWinner = null;
    if (setup.includeDistricts && setup.totalDistricts > 0) {
      r1DistPct = new Float64Array(setup.totalDistricts * C);
      r2DistPctA = new Float64Array(setup.totalDistricts);
      r1DistWinner = new Int16Array(setup.totalDistricts);
      r2DistWinner = new Int16Array(setup.totalDistricts);
      for (let i = 0; i < N_PROV; i++) {
        const pdd = setup.provDistrictData[i];
        const d1 = pres.districtDemos?.[pdd.provId]?.districtResults;
        const d2 = r2?.districtDemos?.[pdd.provId]?.districtResults;
        for (const dm of pdd.districts) {
          for (let c = 0; c < C; c++) {
            r1DistPct[dm.globalIdx * C + c] = d1?.[dm.id]?.simVotes?.[cIds[c]] || 0;
          }
          r2DistPctA[dm.globalIdx] = d2?.[dm.id]?.simVotes?.[idTop1] ?? (top1 === top2 ? 100 : 50);
          r1DistWinner[dm.globalIdx] = idxByCand[d1?.[dm.id]?.winnerId] ?? 0;
          r2DistWinner[dm.globalIdx] = idxByCand[d2?.[dm.id]?.winnerId] ?? r1DistWinner[dm.globalIdx];
        }
      }
    }
    presOut = {
      r1NatPct,
      r1ProvPct,
      r2ProvPctA,
      r1ProvWinner,
      r2ProvWinner,
      r1DistPct,
      r2DistPctA,
      r1DistWinner,
      r2DistWinner,
      top1,
      top2,
      r1Winner,
      r2Winner,
      overallWinner,
      r2PctA: r2?.finalistA?.pct ?? 50,
      r1TurnoutPct: pres.turnoutSummary?.turnout ?? null,
      r2TurnoutPct: r2?.turnoutSummary?.turnout ?? null,
    };
  }

  return {
    natVotes,
    natSeats,
    provVotes,
    provSeats,
    constVotes,
    constSeats,
    distVotes,
    passedParty,
    allianceVotes,
    alliancePassed,
    representedVote,
    thresholdIgnored: Boolean(sim.thresholdIgnored),
    pres: presOut,
  };
}
