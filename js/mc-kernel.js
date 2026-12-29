'use strict';

/*************************************************************************
 * MONTE CARLO HIZLI ÇEKİRDEK MOTORU (mc-kernel.js)
 * TypedArray tabanlı sıfır-DOM tek çekiliş simülasyon motoru.
 * Hem ana iş parçacığında hem Web Worker içinde çalışır; engine.js ve
 * presidential.js ile birebir matematiksel uyuma sahiptir.
 *************************************************************************/

function mcCreateMulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mcSampleStandardNormal(rng) {
  let u1 = rng();
  const u2 = rng();
  while (u1 <= 1e-12) u1 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function mcSampleGamma(shape, rng) {
  if (shape <= 0) return 0;
  if (shape < 1) {
    const u = Math.max(1e-12, rng());
    return mcSampleGamma(shape + 1, rng) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let iter = 0; iter < 50; iter++) {
    let x, v;
    do {
      x = mcSampleStandardNormal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(Math.max(1e-12, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

function mcSampleDirichletIdx(pctArr, nKeys, level, rng, includeZeroAtMax, outArr, activeBuf, drawBuf) {
  const lv = Math.max(0, Math.min(100, Number(level) || 0));
  if (lv <= 0) {
    for (let k = 0; k < nKeys; k++) outArr[k] = pctArr[k] || 0;
    return;
  }
  const u = lv / 100;
  const isAbs = u >= 0.999999;
  let K = 0;
  for (let k = 0; k < nKeys; k++) {
    if ((isAbs && includeZeroAtMax) || (pctArr[k] || 0) > 1e-7) {
      activeBuf[K++] = k;
    }
  }
  if (K <= 1) {
    for (let k = 0; k < nKeys; k++) outArr[k] = pctArr[k] || 0;
    return;
  }
  let rawTotal = 0;
  for (let i = 0; i < K; i++) {
    const v = pctArr[activeBuf[i]] || 0;
    if (v > 0) rawTotal += v;
  }
  const totalIn = rawTotal > 1e-9 ? rawTotal : isAbs && includeZeroAtMax ? 100 : 0;
  if (totalIn <= 1e-9) {
    for (let k = 0; k < nKeys; k++) outArr[k] = 0;
    return;
  }
  for (let k = 0; k < nKeys; k++) outArr[k] = 0;
  let sum = 0;
  if (isAbs) {
    for (let i = 0; i < K; i++) {
      const g = -Math.log(Math.max(1e-12, rng()));
      drawBuf[i] = g;
      sum += g;
    }
  } else {
    const lam = u * u * u;
    const ratio = (1 - u) / u;
    const alpha0 = K + 25 * ratio * ratio;
    const invK = 1 / K;
    for (let i = 0; i < K; i++) {
      const idx = activeBuf[i];
      const prob = Math.max(1e-6, (pctArr[idx] || 0) / totalIn);
      const pEff = (1 - lam) * prob + lam * invK;
      const alpha = Math.max(0.05, alpha0 * pEff);
      const g = mcSampleGamma(alpha, rng);
      drawBuf[i] = g;
      sum += g;
    }
  }
  for (let i = 0; i < K; i++) {
    const idx = activeBuf[i];
    outArr[idx] = sum > 0 ? (drawBuf[i] / sum) * totalIn : (pctArr[idx] || 0);
  }
}

function mcApplyIPFFlat(inMat, R, regVotes, K, targetPct, rowTotals, maxIter, tol, outMat, work) {
  let totalVoters = 0;
  let totalRowAbs = 0;
  const rowTargetAbs = work.rowTargetAbs;
  const targetAbs = work.targetAbs;
  const colSums = work.colSums;
  const absMat = work.absMat;

  for (let i = 0; i < R; i++) {
    const rv = regVotes[i];
    totalVoters += rv;
    const rowPct = rowTotals ? Math.max(0, Number(rowTotals[i]) || 0) : 100;
    const g = (rowPct / 100) * rv;
    rowTargetAbs[i] = g;
    totalRowAbs += g;
  }
  let rawTargetSum = 0;
  for (let k = 0; k < K; k++) {
    const t = Number(targetPct[k]) || 0;
    if (t > 0) rawTargetSum += t;
  }
  if (totalRowAbs <= 1e-9 || rawTargetSum <= 1e-9) {
    outMat.fill(0, 0, R * K);
    return;
  }
  for (let k = 0; k < K; k++) {
    const t = Math.max(0, Number(targetPct[k]) || 0);
    targetAbs[k] = totalRowAbs * (t / rawTargetSum);
  }
  for (let i = 0; i < R; i++) {
    const rv = regVotes[i];
    const rowGoal = rowTargetAbs[i];
    const off = i * K;
    for (let k = 0; k < K; k++) {
      if (targetAbs[k] <= 1e-9 || rowGoal <= 1e-9) {
        absMat[off + k] = 0;
      } else {
        const v = ((inMat[off + k] || 0) / 100) * rv;
        absMat[off + k] = v > 1e-7 ? v : 1e-7;
      }
    }
  }
  for (let it = 1; it <= maxIter; it++) {
    for (let k = 0; k < K; k++) colSums[k] = 0;
    for (let i = 0; i < R; i++) {
      const off = i * K;
      for (let k = 0; k < K; k++) colSums[k] += absMat[off + k];
    }
    for (let k = 0; k < K; k++) {
      if (targetAbs[k] <= 1e-9) {
        for (let i = 0; i < R; i++) absMat[i * K + k] = 0;
      } else {
        const factor = colSums[k] > 1e-9 ? targetAbs[k] / colSums[k] : 0;
        for (let i = 0; i < R; i++) absMat[i * K + k] *= factor;
      }
    }
    for (let i = 0; i < R; i++) {
      const goal = rowTargetAbs[i];
      const off = i * K;
      if (goal <= 1e-9) {
        for (let k = 0; k < K; k++) absMat[off + k] = 0;
        continue;
      }
      let rowSum = 0;
      for (let k = 0; k < K; k++) rowSum += absMat[off + k];
      const factor = rowSum > 1e-9 ? goal / rowSum : 0;
      for (let k = 0; k < K; k++) absMat[off + k] *= factor;
    }
    let maxErrPct = 0;
    for (let k = 0; k < K; k++) {
      let cSum = 0;
      for (let i = 0; i < R; i++) cSum += absMat[i * K + k];
      const err = Math.abs(((cSum - targetAbs[k]) / totalVoters) * 100);
      if (err > maxErrPct) maxErrPct = err;
    }
    if (maxErrPct <= tol) break;
  }
  for (let i = 0; i < R; i++) {
    const rv = regVotes[i];
    const off = i * K;
    for (let k = 0; k < K; k++) outMat[off + k] = (absMat[off + k] / rv) * 100;
  }
}

function mcBlendedRegionalSwingFlat(R, regVotes, K, upperBase, upperTarget, regBaseMat, alpha, maxIter, tol, outMat, work) {
  const softWeight = 1 - alpha;
  const sharpWeight = alpha;
  const softRaw = work.softRaw;
  const sharpRaw = work.sharpRaw;
  const softBal = work.softBal;
  const sharpBal = work.sharpBal;
  const diffs = work.diffs;
  const ratios = work.ratios;

  if (softWeight > 1e-9) {
    let totalDrop = 0;
    let totalGain = 0;
    for (let k = 0; k < K; k++) {
      const b = Math.max(0, upperBase[k] || 0);
      const t = Math.max(0, upperTarget[k] || 0);
      const d = t - b;
      diffs[k] = d;
      if (d < -1e-9) {
        totalDrop += -d;
        ratios[k] = b > 1e-9 ? t / b : 0;
      } else if (d > 1e-9) {
        totalGain += d;
        ratios[k] = 1;
      } else {
        ratios[k] = 1;
      }
    }
    const gainDenom = totalGain > 1e-9 ? totalGain : totalDrop;
    for (let i = 0; i < R; i++) {
      const off = i * K;
      let baseSum = 0;
      let provDropPool = 0;
      for (let k = 0; k < K; k++) {
        const pb = Math.max(0, regBaseMat[off + k] || 0);
        baseSum += pb;
        if (diffs[k] < -1e-9) {
          const nv = pb * ratios[k];
          softRaw[off + k] = nv;
          provDropPool += pb - nv;
        } else {
          softRaw[off + k] = pb;
        }
      }
      if (gainDenom > 1e-9 && provDropPool > 1e-9) {
        for (let k = 0; k < K; k++) {
          if (diffs[k] > 1e-9) softRaw[off + k] += provDropPool * (diffs[k] / gainDenom);
        }
      }
      let outSum = 0;
      for (let k = 0; k < K; k++) outSum += softRaw[off + k];
      if (baseSum > 1e-9 && outSum > 1e-9 && Math.abs(outSum - baseSum) > 1e-7) {
        const sc = baseSum / outSum;
        for (let k = 0; k < K; k++) softRaw[off + k] *= sc;
      }
    }
    mcApplyIPFFlat(softRaw, R, regVotes, K, upperTarget, null, maxIter, tol, softBal, work);
  }

  if (sharpWeight > 1e-9) {
    let tSum = 0;
    for (let k = 0; k < K; k++) tSum += Math.max(0, upperTarget[k] || 0);
    for (let i = 0; i < R; i++) {
      const off = i * K;
      let baseSum = 0;
      let rawSum = 0;
      for (let k = 0; k < K; k++) {
        const b = Math.max(0, upperBase[k] || 0);
        const t = Math.max(0, upperTarget[k] || 0);
        const rb = Math.max(0, regBaseMat[off + k] || 0);
        baseSum += rb;
        const val = t <= 1e-9 ? 0 : b > 1e-9 ? rb * (t / b) : t;
        sharpRaw[off + k] = val;
        rawSum += val;
      }
      const targetScale = baseSum > 1e-9 ? baseSum : 100;
      if (rawSum > 1e-9) {
        const sc = targetScale / rawSum;
        for (let k = 0; k < K; k++) sharpRaw[off + k] *= sc;
      } else {
        for (let k = 0; k < K; k++) {
          const t = Math.max(0, upperTarget[k] || 0);
          sharpRaw[off + k] = tSum > 1e-9 ? (t / tSum) * targetScale : targetScale / K;
        }
      }
    }
    mcApplyIPFFlat(sharpRaw, R, regVotes, K, upperTarget, null, maxIter, tol, sharpBal, work);
  }

  const len = R * K;
  for (let i = 0; i < len; i++) {
    const sV = softWeight > 1e-9 ? softBal[i] : 0;
    const hV = sharpWeight > 1e-9 ? sharpBal[i] : 0;
    outMat[i] = softWeight * sV + sharpWeight * hV;
  }
}

function mcApplyAllianceUncertaintyFlat(R, regVotes, S, inMat, units, upperTarget, level, rng, ipfOn, maxIter, tol, outMat, work) {
  const U = units.length;
  const unitMat = work.unitMat;
  const unitNoisy = work.unitNoisy;
  const unitIpfOut = work.unitIpfOut;
  const unitTarget = work.unitTarget;
  const inRowBuf = work.inRowBuf;
  const outRowBuf = work.outRowBuf;

  for (let i = 0; i < R; i++) {
    const rOff = i * S;
    const uOff = i * U;
    for (let u = 0; u < U; u++) {
      const mem = units[u].memberSimIndices;
      let sum = 0;
      for (let m = 0; m < mem.length; m++) sum += inMat[rOff + mem[m]];
      unitMat[uOff + u] = sum;
    }
  }
  for (let i = 0; i < R; i++) {
    const uOff = i * U;
    for (let u = 0; u < U; u++) inRowBuf[u] = unitMat[uOff + u];
    mcSampleDirichletIdx(inRowBuf, U, level, rng, false, outRowBuf, work.activeBuf, work.drawBuf);
    for (let u = 0; u < U; u++) unitNoisy[uOff + u] = outRowBuf[u];
  }
  let noisySrc = unitNoisy;
  if (ipfOn) {
    for (let u = 0; u < U; u++) {
      const mem = units[u].memberSimIndices;
      let t = 0;
      for (let m = 0; m < mem.length; m++) t += upperTarget[mem[m]] || 0;
      unitTarget[u] = t;
    }
    mcApplyIPFFlat(unitNoisy, R, regVotes, U, unitTarget, null, maxIter, tol, unitIpfOut, work);
    noisySrc = unitIpfOut;
  }

  for (let u = 0; u < U; u++) {
    const mem = units[u].memberSimIndices;
    const M = mem.length;
    if (M === 1) {
      const sIdx = mem[0];
      for (let i = 0; i < R; i++) outMat[i * S + sIdx] = noisySrc[i * U + u] || 0;
      continue;
    }
    const subMat = work.subMat;
    const subIpf = work.subIpf;
    const rowTotals = work.subRowTotals;
    const subTarget = work.subTarget;
    for (let i = 0; i < R; i++) {
      const G = noisySrc[i * U + u] || 0;
      rowTotals[i] = G;
      const orig = unitMat[i * U + u] || 0;
      const rOff = i * S;
      const subOff = i * M;
      if (G <= 1e-9) {
        for (let m = 0; m < M; m++) subMat[subOff + m] = 0;
        continue;
      }
      for (let m = 0; m < M; m++) {
        inRowBuf[m] = orig > 1e-9 ? ((inMat[rOff + mem[m]] || 0) / orig) * 100 : 100 / M;
      }
      mcSampleDirichletIdx(inRowBuf, M, level, rng, false, outRowBuf, work.activeBuf, work.drawBuf);
      for (let m = 0; m < M; m++) subMat[subOff + m] = G * ((outRowBuf[m] || 0) / 100);
    }
    let tgtSum = 0;
    for (let m = 0; m < M; m++) {
      const tv = Math.max(0, upperTarget[mem[m]] || 0);
      subTarget[m] = tv;
      tgtSum += tv;
    }
    let subFinal = subMat;
    if (ipfOn && tgtSum > 1e-9) {
      mcApplyIPFFlat(subMat, R, regVotes, M, subTarget, rowTotals, maxIter, tol, subIpf, work);
      subFinal = subIpf;
    }
    for (let i = 0; i < R; i++) {
      const rOff = i * S;
      const subOff = i * M;
      for (let m = 0; m < M; m++) outMat[rOff + mem[m]] = subFinal[subOff + m] || 0;
    }
  }
}

function mcSolveMinCostMaxFlow(nodeCount, source, sink, edges) {
  const adj = Array.from({ length: nodeCount }, () => []);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    adj[e.from].push({ to: e.to, rev: adj[e.to].length, cap: e.cap, flow: 0, cost: e.cost, meta: e.meta || null });
    adj[e.to].push({ to: e.from, rev: adj[e.from].length - 1, cap: 0, flow: 0, cost: -e.cost, meta: null });
  }
  const dist = new Float64Array(nodeCount);
  const parentNode = new Int32Array(nodeCount);
  const parentEdge = new Int32Array(nodeCount);
  const inQueue = new Uint8Array(nodeCount);
  const queue = [];

  while (true) {
    dist.fill(Infinity);
    parentNode.fill(-1);
    parentEdge.fill(-1);
    inQueue.fill(0);
    dist[source] = 0;
    queue.length = 0;
    queue.push(source);
    inQueue[source] = 1;
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      inQueue[u] = 0;
      const du = dist[u];
      const list = adj[u];
      for (let i = 0; i < list.length; i++) {
        const edge = list[i];
        if (edge.cap - edge.flow > 0) {
          const nd = du + edge.cost;
          if (nd < dist[edge.to]) {
            dist[edge.to] = nd;
            parentNode[edge.to] = u;
            parentEdge[edge.to] = i;
            if (!inQueue[edge.to]) {
              queue.push(edge.to);
              inQueue[edge.to] = 1;
            }
          }
        }
      }
    }
    if (parentNode[sink] === -1) break;
    let push = Infinity;
    for (let v = sink; v !== source; v = parentNode[v]) {
      const u = parentNode[v];
      const edge = adj[u][parentEdge[v]];
      const rem = edge.cap - edge.flow;
      if (rem < push) push = rem;
    }
    for (let v = sink; v !== source; v = parentNode[v]) {
      const u = parentNode[v];
      const edge = adj[u][parentEdge[v]];
      edge.flow += push;
      adj[v][edge.rev].flow -= push;
    }
  }
  return adj;
}

function createMcFastKernel(setup) {
  const P = setup.P;
  const S = setup.S;
  const N_PROV = setup.provinces.length;
  const N_CONST = setup.constituencies.length;
  const allPartyIds = setup.allPartyIds;
  const digerIdx = allPartyIds.indexOf('diger');
  const simPartyIndices = setup.simPartyIndices;
  const njlPartnerMask = new Uint8Array(P);
  for (const idx of setup.njlPartnerIndices || []) njlPartnerMask[idx] = 1;
  const passiveJlMask = new Uint8Array(P);
  for (const idx of setup.passiveJlIndices || []) passiveJlMask[idx] = 1;

  // Etkin katman yumuşak/keskin karışım ağırlığı (!hasMultiMemberVoteGroup durumunda doğrusal eşdeğer)
  let effSharp = 0;
  for (const vl of setup.voteLayersSimple || []) {
    effSharp += vl.share * (vl.swingSharpPct / 100);
  }
  const effAlpha = Math.max(0, Math.min(1, setup.voteLayersSimple?.length ? effSharp : 0.5));

  const normTargetSim = new Float64Array(setup.normTargetBySimParty);
  const natBaseSim = new Float64Array(setup.nationalBaseBySimParty);
  const provVotes = new Float64Array(N_PROV);
  const provEffBaseSim = new Float64Array(N_PROV * S);
  let totalProvVotes = 0;
  for (let i = 0; i < N_PROV; i++) {
    provVotes[i] = setup.provinces[i].votes;
    totalProvVotes += provVotes[i];
    const eb = setup.provinces[i].effBase;
    for (let s = 0; s < S; s++) provEffBaseSim[i * S + s] = eb[simPartyIndices[s]] || 0;
  }
  const staticProvMashupFlat = setup.staticProvMashup
    ? Float64Array.from(setup.staticProvMashup.flat())
    : null;

  // Seçim çevresi statik tamponları
  const constMv = new Int32Array(N_CONST);
  const constVotes = new Float64Array(N_CONST);
  const constSortKey = new Float64Array(N_CONST);
  const constProvIdx = new Int32Array(N_CONST);
  const constIsMulti = new Uint8Array(N_CONST);
  let maxDistInProv = 1;
  for (let i = 0; i < N_CONST; i++) {
    const u = setup.constituencies[i];
    constMv[i] = u.mv;
    constVotes[i] = u.votes;
    constSortKey[i] = u.sortKey;
    constProvIdx[i] = u.provIdx;
    constIsMulti[i] = u.isMultiRegionUnit ? 1 : 0;
  }

  // İlçe ön-hesaplı yapılar (sadece gereken iller)
  const pddList = setup.provDistrictData;
  const provNeedDist = new Uint8Array(N_PROV);
  const provHasRegMerge = new Uint8Array(N_PROV);
  for (let u = 0; u < N_CONST; u++) {
    const cu = setup.constituencies[u];
    if (cu.rbmList.length > 0 || cu.rj) provHasRegMerge[cu.provIdx] = 1;
  }
  const anyRegionalMerge = provHasRegMerge.some((x) => x === 1);
  const unitsByProv = anyRegionalMerge ? Array.from({ length: N_PROV }, () => []) : null;
  if (unitsByProv) {
    for (let u = 0; u < N_CONST; u++) unitsByProv[constProvIdx[u]].push(u);
  }
  const provDistOffsets = new Int32Array(N_PROV);
  const provDistCounts = new Int32Array(N_PROV);
  let totalDistCount = 0;
  for (let i = 0; i < N_PROV; i++) {
    const pdd = pddList[i];
    const D = pdd ? pdd.districts.length : 0;
    provDistOffsets[i] = totalDistCount;
    provDistCounts[i] = D;
    totalDistCount += D;
    if (D > maxDistInProv) maxDistInProv = D;
    if (D > 0 && (setup.includeDistricts || pdd.isMultiRegion)) provNeedDist[i] = 1;
  }
  const distVotesAll = new Float64Array(totalDistCount);
  const distEffBaseSimAll = new Float64Array(totalDistCount * S);
  const distPreVotesAll = new Float64Array(totalDistCount * P);
  const distPostVotesAll = new Float64Array(totalDistCount * P);
  for (let i = 0; i < N_PROV; i++) {
    const pdd = pddList[i];
    const dOff = provDistOffsets[i];
    for (let j = 0; j < pdd.districts.length; j++) {
      const dm = pdd.districts[j];
      distVotesAll[dOff + j] = dm.votes;
      for (let s = 0; s < S; s++) distEffBaseSimAll[(dOff + j) * S + s] = dm.effBase[simPartyIndices[s]] || 0;
    }
  }
  const staticDistMashupFlatByProv = {};
  if (setup.staticDistMashupByProv) {
    for (const [pk, mat] of Object.entries(setup.staticDistMashupByProv)) {
      staticDistMashupFlatByProv[pk] = Float64Array.from(mat.flat());
    }
  }

  // Maksimum ilçe sayısına göre paylaşılan çalışma tamponu
  const maxR = Math.max(N_PROV, maxDistInProv);
  const maxK = Math.max(P, S, setup.allianceUncertaintyUnits.length, setup.pres ? setup.pres.extCount : 2);
  const work = {
    rowTargetAbs: new Float64Array(maxR),
    targetAbs: new Float64Array(maxK),
    colSums: new Float64Array(maxK),
    absMat: new Float64Array(maxR * maxK),
    softRaw: new Float64Array(maxR * maxK),
    sharpRaw: new Float64Array(maxR * maxK),
    softBal: new Float64Array(maxR * maxK),
    sharpBal: new Float64Array(maxR * maxK),
    diffs: new Float64Array(maxK),
    ratios: new Float64Array(maxK),
    activeBuf: new Int32Array(maxK),
    drawBuf: new Float64Array(maxK),
    unitMat: new Float64Array(maxR * maxK),
    unitNoisy: new Float64Array(maxR * maxK),
    unitIpfOut: new Float64Array(maxR * maxK),
    unitTarget: new Float64Array(maxK),
    inRowBuf: new Float64Array(maxK),
    outRowBuf: new Float64Array(maxK),
    subMat: new Float64Array(maxR * maxK),
    subIpf: new Float64Array(maxR * maxK),
    subRowTotals: new Float64Array(maxR),
    subTarget: new Float64Array(maxK),
  };

  // Sabit tekil çekiliş tamponları
  const sampledNatSim = new Float64Array(S);
  const provMashupSim = new Float64Array(N_PROV * S);
  const provNoisySim = new Float64Array(N_PROV * S);
  const preProvVotes = new Float64Array(N_PROV * P);
  const postProvVotes = new Float64Array(N_PROV * P);
  const preNatVotes = new Float64Array(P);
  const seatNatVotes = new Float64Array(P);
  const distMashupBuf = new Float64Array(maxDistInProv * S);
  const distNoisyBuf = new Float64Array(maxDistInProv * S);
  const constVotesMat = new Float64Array(N_CONST * P);
  const constSeatsMat = new Int32Array(N_CONST * P);
  const provSeatsMat = new Int32Array(N_PROV * P);
  const natSeats = new Int32Array(P);
  const provWeightedSums = new Float64Array(P);

  // İttifaklar
  const alliances = setup.alliances || [];
  const allUnits = setup.allianceUncertaintyUnits || [];
  const distUnitScratch = new Float64Array(S);

  // Milli Bakiye çalışma tamponları
  const mbPartyAbs = new Float64Array(N_CONST * P);
  const mbEntAbs = new Float64Array(N_CONST * P);
  const mbS1 = new Int32Array(N_CONST * P);
  const mbLockedEnt = new Int32Array(N_CONST);
  const mbQuota = new Float64Array(N_CONST);
  const mbOpenSeats = new Int32Array(N_CONST);
  const mbMacroS3 = new Int32Array(N_CONST * P);
  const mbDCur = new Int32Array(N_CONST * P);
  const mbS3Final = new Int32Array(N_CONST * P);
  const mbEntityOpenSlots = new Int32Array(N_CONST * P);
  const mbFinalOpen = new Int32Array(N_CONST);
  const mbLockedParty = new Int32Array(N_CONST);
  const mbQuotaProxEnt = new Float64Array(N_CONST * P);
  const mbRemVoteEnt = new Float64Array(N_CONST * P);
  const mbAllRem = new Float64Array(N_CONST * P);
  const mbAllProxRaw = new Float64Array(N_CONST * P);

  // CB (Cumhurbaşkanlığı) çalışma tamponları
  const pres = setup.pres;
  const presC = pres ? pres.C : 0;
  const presExt = pres ? pres.extCount : 0;
  const presHomeCand = new Int32Array(P);
  const presPartyTargets = new Float64Array(presExt);
  const presRatios = new Float64Array(P);
  const presRawShares = new Float64Array(presExt);
  const presFinalShares = new Float64Array(presExt);
  const presRawProvMat = new Float64Array(N_PROV * presExt);
  const presBalProvMat = new Float64Array(N_PROV * presExt);
  const presProvTbV = pres ? Float64Array.from(pres.provTb.map((x) => x.V)) : null;
  const presProvCounts = new Float64Array(N_PROV * presC);
  const presProvR1Pct = new Float64Array(N_PROV * presC);
  const presProvR2PctA = new Float64Array(N_PROV);
  const presProvNonPart = new Float64Array(N_PROV);
  const presProvR1Winner = new Int16Array(N_PROV);
  const presProvR2Winner = new Int16Array(N_PROV);
  const presNatR1Pct = new Float64Array(presC);
  const presNatR1Counts = new Float64Array(presC);
  const presRawDistMat = new Float64Array(maxDistInProv * presExt);
  const presBalDistMat = new Float64Array(maxDistInProv * presExt);
  const presDistTbV = new Float64Array(maxDistInProv);
  const presDistR1Pct = setup.includeDistricts ? new Float64Array(totalDistCount * presC) : null;
  const presDistR2PctA = setup.includeDistricts ? new Float64Array(totalDistCount) : null;
  const presDistR1Winner = new Int16Array(totalDistCount);
  const presDistR2Winner = new Int16Array(totalDistCount);
  const presDirectByParty = new Int32Array(P).fill(-1);
  const presPartyToAll = new Int32Array(P).fill(-1);
  if (pres) {
    for (let c = 0; c < presC; c++) {
      const dp = pres.candidates[c].directPartyIdx;
      if (dp >= 0 && presDirectByParty[dp] < 0) presDirectByParty[dp] = c;
    }
    for (let a = 0; a < alliances.length; a++) {
      for (const m of alliances[a].memberIndices) {
        if (presPartyToAll[m] < 0) presPartyToAll[m] = a;
      }
    }
  }
  const presR1Order = new Array(presC);

  const mbDistTier = (mv) => (mv === 2 ? 0 : mv === 3 ? 1 : 2);
  const mbDedTier = (mv) => (mv === 3 ? 0 : mv === 2 ? 1 : 2);

  function buildEntities() {
    const thrOn = setup.thresholdEnabled;
    const thrPct = setup.thresholdPct;
    const memberToAll = new Int32Array(P).fill(-1);
    const allTotalPct = new Float64Array(alliances.length);
    const allPassed = new Uint8Array(alliances.length);

    for (let a = 0; a < alliances.length; a++) {
      let tot = 0;
      for (const m of alliances[a].memberIndices) {
        if (memberToAll[m] === -1) {
          memberToAll[m] = a;
          tot += seatNatVotes[m] || 0;
        }
      }
      allTotalPct[a] = tot;
      allPassed[a] = !thrOn || tot >= thrPct ? 1 : 0;
    }

    let eligIds = [];
    for (let p = 0; p < P; p++) {
      if (p === digerIdx || passiveJlMask[p]) continue;
      if (!thrOn) {
        eligIds.push(p);
        continue;
      }
      if ((seatNatVotes[p] || 0) >= thrPct) {
        eligIds.push(p);
        continue;
      }
      const a = memberToAll[p];
      if (a >= 0 && allPassed[a]) eligIds.push(p);
    }
    let thresholdIgnored = false;
    if (eligIds.length === 0) {
      thresholdIgnored = Boolean(thrOn);
      for (let p = 0; p < P; p++) {
        if (p !== digerIdx && !passiveJlMask[p]) eligIds.push(p);
      }
    }

    const eligMask = new Uint8Array(P);
    for (const p of eligIds) eligMask[p] = 1;

    const entities = [];
    const seenAll = new Uint8Array(alliances.length);
    if (setup.allianceMode === 'allianceSeats') {
      for (const p of eligIds) {
        const a = memberToAll[p];
        if (a >= 0) {
          if (seenAll[a]) continue;
          seenAll[a] = 1;
          const mems = [];
          for (const m of alliances[a].memberIndices) {
            if (eligMask[m] && !njlPartnerMask[m]) mems.push(m);
          }
          if (mems.length > 0) {
            entities.push({
              isMulti: alliances[a].memberIndices.filter((m) => eligMask[m]).length > 1 && mems.length > 1,
              typeAlliance: alliances[a].memberIndices.filter((m) => eligMask[m]).length > 1,
              members: mems,
            });
          }
        } else if (!njlPartnerMask[p]) {
          entities.push({ isMulti: false, typeAlliance: false, members: [p] });
        }
      }
    } else {
      for (const p of eligIds) {
        if (!njlPartnerMask[p]) entities.push({ isMulti: false, typeAlliance: false, members: [p] });
      }
    }

    const activePool = eligIds.filter((p) => !njlPartnerMask[p]);
    return { activePool, entities, allTotalPct, allPassed, thresholdIgnored };
  }

  function runDHondtUnit(uIdx, entities, activePool) {
    const mv = constMv[uIdx];
    const vOff = uIdx * P;
    const sOff = uIdx * P;
    for (let p = 0; p < P; p++) constSeatsMat[sOff + p] = 0;
    if (mv <= 0 || entities.length === 0) return;

    let hasMulti = false;
    for (let e = 0; e < entities.length; e++) {
      if (entities[e].isMulti) {
        hasMulti = true;
        break;
      }
    }

    if (!hasMulti) {
      for (let s = 0; s < mv; s++) {
        let bestP = -1;
        let bestQ = -1;
        for (let i = 0; i < activePool.length; i++) {
          const p = activePool[i];
          const v = constVotesMat[vOff + p];
          const q = v / (constSeatsMat[sOff + p] + 1);
          if (q > bestQ) {
            bestQ = q;
            bestP = p;
          }
        }
        if (bestP >= 0) constSeatsMat[sOff + bestP]++;
      }
      return;
    }

    const E = entities.length;
    const entVotes = new Float64Array(E);
    const entSeats = new Int32Array(E);
    for (let e = 0; e < E; e++) {
      let sum = 0;
      const mem = entities[e].members;
      for (let m = 0; m < mem.length; m++) sum += constVotesMat[vOff + mem[m]];
      entVotes[e] = sum;
    }
    for (let s = 0; s < mv; s++) {
      let bestE = -1;
      let bestQ = -1;
      for (let e = 0; e < E; e++) {
        const v = entVotes[e];
        const q = v / (entSeats[e] + 1);
        if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestE >= 0 && v > entVotes[bestE])) {
          bestQ = q;
          bestE = e;
        }
      }
      if (bestE >= 0) entSeats[bestE]++;
    }
    for (let e = 0; e < E; e++) {
      const eTotal = entSeats[e];
      if (eTotal <= 0) continue;
      const mem = entities[e].members;
      if (!entities[e].typeAlliance || mem.length === 1) {
        constSeatsMat[sOff + mem[0]] = eTotal;
      } else {
        for (let s = 0; s < eTotal; s++) {
          let bestP = -1;
          let bestQ = -1;
          for (let m = 0; m < mem.length; m++) {
            const p = mem[m];
            const v = constVotesMat[vOff + p];
            const q = v / (constSeatsMat[sOff + p] + 1);
            if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestP >= 0 && v > constVotesMat[vOff + bestP])) {
              bestQ = q;
              bestP = p;
            }
          }
          if (bestP >= 0) constSeatsMat[sOff + bestP]++;
        }
      }
    }
  }

  function runMilliBakiyeAll(entities, activePool) {
    const E = entities.length;
    if (E === 0 || activePool.length === 0) {
      constSeatsMat.fill(0);
      return;
    }
    const isPoolActive = entities.some((e) => e.isMulti);
    const natPartyVotes = new Float64Array(P);
    const natEntVotes = new Float64Array(E);
    const entS1 = new Int32Array(E);
    const entMB = new Int32Array(E);
    const partyToEnt = new Int32Array(P).fill(-1);
    for (let e = 0; e < E; e++) {
      for (const m of entities[e].members) partyToEnt[m] = e;
    }

    let totalSeatsAll = 0;
    for (let u = 0; u < N_CONST; u++) {
      const mv = constMv[u];
      const cv = constVotes[u];
      totalSeatsAll += mv;
      const pOff = u * P;
      const eOff = u * P;
      let eligSum = 0;
      for (let i = 0; i < activePool.length; i++) {
        const p = activePool[i];
        const v = ((constVotesMat[pOff + p] || 0) / 100) * cv;
        mbPartyAbs[pOff + p] = v;
        natPartyVotes[p] += v;
        eligSum += v;
      }
      let topE = 0;
      let topEVotes = -1;
      for (let e = 0; e < E; e++) {
        let sum = 0;
        const mem = entities[e].members;
        for (let m = 0; m < mem.length; m++) sum += mbPartyAbs[pOff + mem[m]];
        mbEntAbs[eOff + e] = sum;
        natEntVotes[e] += sum;
        if (sum > topEVotes) {
          topEVotes = sum;
          topE = e;
        }
      }
      mbLockedEnt[u] = topE;
      const quota = mv > 0 ? eligSum / mv : 0;
      mbQuota[u] = quota;
      let assigned = 0;
      for (let e = 0; e < E; e++) {
        mbMacroS3[eOff + e] = 0;
        let used = 0;
        if (quota > 1e-9) {
          const full = Math.floor(mbEntAbs[eOff + e] / quota + 1e-9);
          used = Math.min(full, mv - assigned);
        }
        mbS1[eOff + e] = used;
        assigned += used;
      }
      if (mv > 0 && mbS1[eOff + topE] === 0 && assigned < mv) {
        mbS1[eOff + topE] = 1;
        assigned += 1;
      }
      mbOpenSeats[u] = Math.max(0, mv - assigned);
      for (let e = 0; e < E; e++) entS1[e] += mbS1[eOff + e];
    }

    // Ülke geneli D'Hondt hedefleri
    const entNatTarget = new Int32Array(E);
    const awardOrder = new Int32Array(totalSeatsAll);
    for (let s = 0; s < totalSeatsAll; s++) {
      let bestE = 0;
      let bestQ = -1;
      for (let e = 0; e < E; e++) {
        const v = natEntVotes[e];
        const q = v / (entNatTarget[e] + 1);
        if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && v > natEntVotes[bestE])) {
          bestQ = q;
          bestE = e;
        }
      }
      entNatTarget[bestE]++;
      awardOrder[s] = bestE;
    }

    // 3. Aşama Makro Eksiltme (3 MV -> 2 MV -> Diğerleri)
    for (let e = 0; e < E; e++) {
      let excess = entS1[e] - entNatTarget[e];
      while (excess > 0) {
        let bestU = -1;
        let bestTier = 99;
        let bestMargin = Infinity;
        let bestAbs = Infinity;
        for (let u = 0; u < N_CONST; u++) {
          const cur = mbS1[u * P + e];
          const floor = mbLockedEnt[u] === e ? 1 : 0;
          if (cur <= floor) continue;
          const tier = mbDedTier(constMv[u]);
          const q = mbQuota[u];
          const absV = mbEntAbs[u * P + e];
          const margin = (q > 1e-9 ? absV / q : 0) - cur;
          if (tier < bestTier || (tier === bestTier && (margin < bestMargin - 1e-9 || (Math.abs(margin - bestMargin) <= 1e-9 && absV < bestAbs)))) {
            bestTier = tier;
            bestMargin = margin;
            bestAbs = absV;
            bestU = u;
          }
        }
        if (bestU < 0) break;
        mbS1[bestU * P + e] -= 1;
        mbOpenSeats[bestU] += 1;
        entS1[e] -= 1;
        excess -= 1;
      }
    }

    // Overhang dengelemesi
    const entFinalTarget = new Int32Array(E);
    let totalOverhang = 0;
    for (let e = 0; e < E; e++) {
      if (entS1[e] > entNatTarget[e]) {
        totalOverhang += entS1[e] - entNatTarget[e];
        entFinalTarget[e] = entS1[e];
      } else {
        entFinalTarget[e] = entNatTarget[e];
      }
    }
    for (let idx = totalSeatsAll - 1; idx >= 0 && totalOverhang > 0; idx--) {
      const e = awardOrder[idx];
      if (entFinalTarget[e] > entS1[e]) {
        entFinalTarget[e]--;
        totalOverhang--;
      }
    }
    let macroPool = 0;
    for (let e = 0; e < E; e++) {
      const need = Math.max(0, entFinalTarget[e] - entS1[e]);
      entMB[e] = need;
      macroPool += need;
    }

    for (let u = 0; u < N_CONST; u++) {
      const q = mbQuota[u];
      const off = u * P;
      for (let e = 0; e < E; e++) {
        if (q > 1e-9) {
          const rem = Math.max(0, mbEntAbs[off + e] - mbS1[off + e] * q);
          mbRemVoteEnt[off + e] = rem;
          mbQuotaProxEnt[off + e] = Math.min(0.999999, rem / q);
        } else {
          mbRemVoteEnt[off + e] = 0;
          mbQuotaProxEnt[off + e] = 0;
        }
      }
    }

    // 4a. Makro SPFA (2 MV -> 3 MV -> Diğerleri)
    const remMacroMB = Int32Array.from(entMB);
    if (macroPool > 0) {
      for (let tier = 0; tier <= 2; tier++) {
        const tierUs = [];
        for (let u = 0; u < N_CONST; u++) {
          if (mbOpenSeats[u] > 0 && mbDistTier(constMv[u]) === tier) tierUs.push(u);
        }
        if (tierUs.length === 0) continue;
        const activeEs = [];
        for (let e = 0; e < E; e++) if (remMacroMB[e] > 0) activeEs.push(e);
        if (activeEs.length === 0) break;

        const AE = activeEs.length;
        const M = tierUs.length;
        const src = 0;
        const eOffN = 1;
        const uOffN = 1 + AE;
        const sink = 1 + AE + M;
        const edges = [];
        for (let i = 0; i < AE; i++) edges.push({ from: src, to: eOffN + i, cap: remMacroMB[activeEs[i]], cost: 0 });
        for (let i = 0; i < AE; i++) {
          const e = activeEs[i];
          for (let j = 0; j < M; j++) {
            const u = tierUs[j];
            const q = mbQuota[u];
            const prox = mbQuotaProxEnt[u * P + e];
            const tie = q > 1e-9 ? Math.min(0.99, mbEntAbs[u * P + e] / ((mbS1[u * P + e] + 1) * q)) : 0;
            const cost = -Math.round(prox * 1000000 + tie * 100);
            edges.push({ from: eOffN + i, to: uOffN + j, cap: 1, cost, meta: { e, u } });
            if (mbOpenSeats[u] > 1) {
              edges.push({ from: eOffN + i, to: uOffN + j, cap: mbOpenSeats[u] - 1, cost: 100000000 + cost, meta: { e, u } });
            }
          }
        }
        for (let j = 0; j < M; j++) edges.push({ from: uOffN + j, to: sink, cap: mbOpenSeats[tierUs[j]], cost: 0 });
        const adj = mcSolveMinCostMaxFlow(sink + 1, src, sink, edges);
        for (let i = 0; i < AE; i++) {
          for (const ed of adj[eOffN + i]) {
            if (ed.flow > 0 && ed.meta) {
              mbMacroS3[ed.meta.u * P + ed.meta.e] += ed.flow;
              remMacroMB[ed.meta.e] -= ed.flow;
            }
          }
        }
      }
    }

    if (!isPoolActive) {
      for (let u = 0; u < N_CONST; u++) {
        const off = u * P;
        for (let p = 0; p < P; p++) constSeatsMat[off + p] = 0;
        for (let e = 0; e < E; e++) {
          const pid = entities[e].members[0];
          constSeatsMat[off + pid] = mbS1[off + e] + mbMacroS3[off + e];
        }
      }
      return;
    }

    // 4b. İttifak içi hesap
    const partyTarget = new Int32Array(P);
    const partyDirectTotal = new Int32Array(P);
    const innerAwardLogs = new Array(E);
    for (let e = 0; e < E; e++) {
      const mem = entities[e].members;
      if (!entities[e].typeAlliance || mem.length === 1) {
        partyTarget[mem[0]] = entFinalTarget[e];
      } else {
        const seatsGoal = entFinalTarget[e];
        const log = new Int32Array(seatsGoal);
        for (let s = 0; s < seatsGoal; s++) {
          let bestP = mem[0];
          let bestQ = -1;
          for (let m = 0; m < mem.length; m++) {
            const p = mem[m];
            const v = natPartyVotes[p];
            const q = v / (partyTarget[p] + 1);
            if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && v > natPartyVotes[bestP])) {
              bestQ = q;
              bestP = p;
            }
          }
          partyTarget[bestP]++;
          log[s] = bestP;
        }
        innerAwardLogs[e] = log;
      }
    }

    mbDCur.fill(0);
    mbS3Final.fill(0);
    for (let u = 0; u < N_CONST; u++) {
      const off = u * P;
      mbFinalOpen[u] = mbOpenSeats[u];
      mbLockedParty[u] = -1;
      for (let e = 0; e < E; e++) {
        mbEntityOpenSlots[off + e] = mbMacroS3[off + e];
        const eS1 = mbS1[off + e];
        const mem = entities[e].members;
        if (!entities[e].typeAlliance || mem.length === 1) {
          const p = mem[0];
          mbDCur[off + p] = eS1;
          partyDirectTotal[p] += eS1;
          if (mbLockedEnt[u] === e) mbLockedParty[u] = p;
        } else {
          let firstOrderP = -1;
          for (let s = 0; s < eS1; s++) {
            let bestP = mem[0];
            let bestQ = -1;
            for (let m = 0; m < mem.length; m++) {
              const p = mem[m];
              const v = mbPartyAbs[off + p];
              const q = v / (mbDCur[off + p] + 1);
              if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && v > mbPartyAbs[off + bestP])) {
                bestQ = q;
                bestP = p;
              }
            }
            mbDCur[off + bestP]++;
            if (s === 0) firstOrderP = bestP;
          }
          for (let m = 0; m < mem.length; m++) partyDirectTotal[mem[m]] += mbDCur[off + mem[m]];
          if (mbLockedEnt[u] === e) {
            if (firstOrderP < 0) {
              firstOrderP = mem[0];
              for (let m = 1; m < mem.length; m++) {
                if (mbPartyAbs[off + mem[m]] > mbPartyAbs[off + firstOrderP]) firstOrderP = mem[m];
              }
            }
            mbLockedParty[u] = firstOrderP;
          }
        }
      }
    }

    // İttifak içi eksiltme + iç overhang
    for (let e = 0; e < E; e++) {
      if (!entities[e].typeAlliance || entities[e].members.length <= 1) continue;
      const mem = entities[e].members;
      for (let m = 0; m < mem.length; m++) {
        const pid = mem[m];
        let excess = partyDirectTotal[pid] - partyTarget[pid];
        while (excess > 0) {
          let bestU = -1;
          let bestTier = 99;
          let bestMargin = Infinity;
          let bestAbs = Infinity;
          for (let u = 0; u < N_CONST; u++) {
            const cur = mbDCur[u * P + pid];
            const floor = mbLockedParty[u] === pid ? 1 : 0;
            if (cur <= floor) continue;
            const tier = mbDedTier(constMv[u]);
            const absV = mbPartyAbs[u * P + pid];
            const q = mbQuota[u];
            const ratio = q > 1e-9 ? (absV / cur) / q : 0;
            if (tier < bestTier || (tier === bestTier && (ratio < bestMargin - 1e-9 || (Math.abs(ratio - bestMargin) <= 1e-9 && absV < bestAbs)))) {
              bestTier = tier;
              bestMargin = ratio;
              bestAbs = absV;
              bestU = u;
            }
          }
          if (bestU < 0) break;
          mbDCur[bestU * P + pid]--;
          mbEntityOpenSlots[bestU * P + e]++;
          mbFinalOpen[bestU]++;
          partyDirectTotal[pid]--;
          excess--;
        }
      }
      let innerOh = 0;
      for (let m = 0; m < mem.length; m++) {
        const pid = mem[m];
        if (partyDirectTotal[pid] > partyTarget[pid]) {
          innerOh += partyDirectTotal[pid] - partyTarget[pid];
          partyTarget[pid] = partyDirectTotal[pid];
        }
      }
      const log = innerAwardLogs[e];
      if (innerOh > 0 && log) {
        for (let idx = log.length - 1; idx >= 0 && innerOh > 0; idx--) {
          const cutP = log[idx];
          if (partyTarget[cutP] > partyDirectTotal[cutP]) {
            partyTarget[cutP]--;
            innerOh--;
          }
        }
      }
    }

    const remPartyMB = new Int32Array(P);
    for (let i = 0; i < activePool.length; i++) {
      const p = activePool[i];
      remPartyMB[p] = Math.max(0, partyTarget[p] - partyDirectTotal[p]);
    }

    for (let u = 0; u < N_CONST; u++) {
      const off = u * P;
      const q = mbQuota[u];
      for (let e = 0; e < E; e++) {
        if (!entities[e].typeAlliance || entities[e].members.length <= 1) continue;
        const mem = entities[e].members;
        let actAllDir = 0;
        for (let m = 0; m < mem.length; m++) actAllDir += mbDCur[off + mem[m]];
        if (q > 1e-9) {
          const effRem = Math.max(0, mbEntAbs[off + e] - actAllDir * q);
          mbAllRem[off + e] = effRem;
          mbAllProxRaw[off + e] = effRem / q;
        } else {
          mbAllRem[off + e] = 0;
          mbAllProxRaw[off + e] = 0;
        }
      }
    }

    const slotTasks = [];
    for (let u = 0; u < N_CONST; u++) {
      const off = u * P;
      const tier = mbDistTier(constMv[u]);
      for (let e = 0; e < E; e++) {
        const cap = mbEntityOpenSlots[off + e];
        if (cap <= 0) continue;
        const isMulti = entities[e].isMulti;
        slotTasks.push({
          tier,
          allProxRaw: isMulti ? mbAllProxRaw[off + e] : mbQuotaProxEnt[off + e],
          allRem: isMulti ? mbAllRem[off + e] : mbRemVoteEnt[off + e],
          u,
          e,
          cap,
        });
      }
    }
    slotTasks.sort(
      (a, b) =>
        (a.tier - b.tier) ||
        (Math.abs(b.allProxRaw - a.allProxRaw) > 1e-9 ? b.allProxRaw - a.allProxRaw : 0) ||
        (b.allRem - a.allRem) ||
        (constSortKey[a.u] - constSortKey[b.u])
    );

    const pickLocalBest = (u, cands) => {
      const off = u * P;
      const q = mbQuota[u];
      let bestP = -1;
      let bestProx = -1;
      let bestTie = -1;
      let bestAbs = -1;
      for (let i = 0; i < cands.length; i++) {
        const p = cands[i];
        const curSeats = mbDCur[off + p] + mbS3Final[off + p];
        const absV = mbPartyAbs[off + p];
        const remV = q > 1e-9 ? Math.max(0, absV - curSeats * q) : 0;
        const prox = q > 1e-9 ? Math.min(0.999999, remV / q) : 0;
        const tie = q > 1e-9 ? absV / ((curSeats + 1) * q) : 0;
        if (bestP < 0 || prox > bestProx + 1e-9 || (Math.abs(prox - bestProx) <= 1e-9 && (tie > bestTie + 1e-9 || (Math.abs(tie - bestTie) <= 1e-9 && absV > bestAbs)))) {
          bestP = p;
          bestProx = prox;
          bestTie = tie;
          bestAbs = absV;
        }
      }
      return bestP;
    };

    for (let t = 0; t < slotTasks.length; t++) {
      const task = slotTasks[t];
      const u = task.u;
      const mem = entities[task.e].members;
      for (let s = 0; s < task.cap; s++) {
        if (mbFinalOpen[u] <= 0) break;
        const cands = [];
        for (let m = 0; m < mem.length; m++) if (remPartyMB[mem[m]] > 0) cands.push(mem[m]);
        if (cands.length === 0) break;
        const bestP = pickLocalBest(u, cands);
        if (bestP < 0) break;
        mbS3Final[u * P + bestP]++;
        remPartyMB[bestP]--;
        mbFinalOpen[u]--;
      }
    }

    for (let tier = 0; tier <= 2; tier++) {
      for (let u = 0; u < N_CONST; u++) {
        if (mbFinalOpen[u] <= 0 || mbDistTier(constMv[u]) !== tier) continue;
        while (mbFinalOpen[u] > 0) {
          const cands = [];
          for (let i = 0; i < activePool.length; i++) if (remPartyMB[activePool[i]] > 0) cands.push(activePool[i]);
          if (cands.length === 0) break;
          const bestP = pickLocalBest(u, cands);
          if (bestP < 0) break;
          mbS3Final[u * P + bestP]++;
          remPartyMB[bestP]--;
          mbFinalOpen[u]--;
        }
      }
    }

    for (let u = 0; u < N_CONST; u++) {
      const off = u * P;
      for (let p = 0; p < P; p++) constSeatsMat[off + p] = mbDCur[off + p] + mbS3Final[off + p];
    }
  }

  function applyRegionalMerge(arr, off, mainIdx, memberIndices) {
    let sum = 0;
    for (let i = 0; i < memberIndices.length; i++) {
      const m = memberIndices[i];
      sum += arr[off + m] || 0;
      arr[off + m] = 0;
    }
    arr[off + mainIdx] = sum;
  }

  function runPresidentialFast() {
    if (!pres) return null;
    const C = presC;
    const extCount = presExt;
    const normT = pres.normTransfersFlat;
    const cands = pres.candidates;

    // Parti -> Aday (Direkt / İttifak öncelikli dolaylı / En çok oy)
    const directByParty = presDirectByParty;
    const partyToAll = presPartyToAll;
    for (let p = 0; p < P; p++) {
      if (directByParty[p] >= 0) {
        presHomeCand[p] = directByParty[p];
        continue;
      }
      const wOff = p * extCount;
      const aIdx = partyToAll[p];
      let chosen = -1;
      if (aIdx >= 0) {
        const partners = [];
        for (const m of alliances[aIdx].memberIndices) {
          if (m !== p && directByParty[m] >= 0) partners.push(directByParty[m]);
        }
        if (partners.length > 0) {
          partners.sort((ca, cb) => {
            const dw = normT[wOff + cb] - normT[wOff + ca];
            if (Math.abs(dw) > 1e-9) return dw;
            const na = preNatVotes[cands[ca].directPartyIdx] || 0;
            const nb = preNatVotes[cands[cb].directPartyIdx] || 0;
            if (Math.abs(nb - na) > 1e-9) return nb - na;
            return ca - cb;
          });
          chosen = partners[0];
        }
      }
      if (chosen < 0) {
        let bestC = 0;
        for (let c = 1; c < C; c++) {
          if (normT[wOff + c] > normT[wOff + bestC] + 1e-9) bestC = c;
        }
        chosen = bestC;
      }
      presHomeCand[p] = chosen;
    }

    // Ülke geneli hedefler
    presPartyTargets.fill(0);
    for (let p = 0; p < P; p++) {
      const np = preNatVotes[p] || 0;
      const wOff = p * extCount;
      for (let c = 0; c < extCount; c++) presPartyTargets[c] += np * (normT[wOff + c] / 100);
    }

    // 81 İl ham CB dağılımı
    const fillRawRegion = (regionVotes, rOff, outRaw, outOff) => {
      for (let p = 0; p < P; p++) {
        const nat = preNatVotes[p] || 0;
        presRatios[p] = nat > 1e-9 ? (regionVotes[rOff + p] || 0) / nat : 1;
      }
      for (let c = 0; c < extCount; c++) outRaw[outOff + c] = 0;
      for (let p = 0; p < P; p++) {
        const locVote = regionVotes[rOff + p] || 0;
        const h = presHomeCand[p];
        const kSrc = presRatios[p];
        const wOff = p * extCount;
        let outSum = 0;
        for (let c = 0; c < extCount; c++) {
          if (c === h) continue;
          const w = normT[wOff + c] || 0;
          if (w <= 1e-9) {
            presRawShares[c] = 0;
            continue;
          }
          const dp = c < C ? cands[c].directPartyIdx : -1;
          if (dp < 0) {
            presRawShares[c] = w;
          } else {
            const a = presRatios[dp] * w;
            const b = kSrc * (100 - w);
            presRawShares[c] = a + b > 1e-12 ? (a / (a + b)) * 100 : w;
          }
          outSum += presRawShares[c];
        }
        const minHome = (normT[wOff + h] || 0) / 10;
        const remHome = 100 - outSum;
        if (remHome < minHome - 1e-12) {
          presFinalShares[h] = minHome;
          const budget = Math.max(0, 100 - minHome);
          for (let c = 0; c < extCount; c++) {
            if (c !== h) presFinalShares[c] = outSum > 1e-12 ? presRawShares[c] * (budget / outSum) : 0;
          }
        } else {
          presFinalShares[h] = Math.max(0, remHome);
          for (let c = 0; c < extCount; c++) if (c !== h) presFinalShares[c] = presRawShares[c];
        }
        for (let c = 0; c < extCount; c++) outRaw[outOff + c] += locVote * (presFinalShares[c] / 100);
      }
    };

    for (let i = 0; i < N_PROV; i++) fillRawRegion(preProvVotes, i * P, presRawProvMat, i * extCount);
    mcApplyIPFFlat(presRawProvMat, N_PROV, presProvTbV, extCount, presPartyTargets, null, 45, 0.001, presBalProvMat, work);

    presNatR1Counts.fill(0);
    let r1TotalValid = 0;
    let r1TotalUsed = 0;
    let r1TotalElectorate = 0;
    const nvArr = pres.nonVoterArr;
    for (let i = 0; i < N_PROV; i++) {
      const tb = pres.provTb[i];
      const bOff = i * extCount;
      const cOff = i * C;
      let valid = 0;
      for (let c = 0; c < C; c++) {
        const cnt = (tb.V * (presBalProvMat[bOff + c] || 0)) / 100 + (tb.N * (nvArr[c] || 0)) / 100;
        presProvCounts[cOff + c] = cnt;
        presNatR1Counts[c] += cnt;
        valid += cnt;
      }
      let used = valid / (tb.vr || 1);
      if (tb.E > 0 && used > tb.E) used = tb.E;
      presProvNonPart[i] = Math.max(0, tb.E - used);
      r1TotalValid += valid;
      r1TotalUsed += used;
      r1TotalElectorate += tb.E;

      let winC = 0;
      let winV = -1;
      for (let c = 0; c < C; c++) {
        const pct = valid > 1e-9 ? (presProvCounts[cOff + c] / valid) * 100 : 100 / C;
        presProvR1Pct[cOff + c] = pct;
        if (pct > winV) {
          winV = pct;
          winC = c;
        }
      }
      presProvR1Winner[i] = winC;
    }

    const r1Order = presR1Order;
    for (let c = 0; c < C; c++) {
      const pct = r1TotalValid > 1e-9 ? (presNatR1Counts[c] / r1TotalValid) * 100 : 100 / C;
      presNatR1Pct[c] = pct;
      r1Order[c] = c;
    }
    r1Order.sort((a, b) => presNatR1Pct[b] - presNatR1Pct[a]);
    const top1 = r1Order[0];
    const top2 = r1Order.length > 1 ? r1Order[1] : r1Order[0];
    const r1Winner = r1TotalValid > 0.5 && presNatR1Pct[top1] > 50.0 ? top1 : -1;

    // 2. Tur (top1 vs top2)
    let r2PctA = 50;
    let r2PctB = 50;
    let r2Winner = top1;
    let r2TurnoutPct = null;
    const pair = top1 !== top2 ? pres.runoffPairs[`${top1}_${top2}`] : null;
    if (pair) {
      const sA = pair.shareToA;
      const sB = pair.shareToB;
      let natA = 0;
      let natB = 0;
      let r2UsedSum = 0;
      for (let i = 0; i < N_PROV; i++) {
        const tb = pres.provTb[i];
        const cOff = i * C;
        let A = (presProvNonPart[i] * sA[C]) / 100;
        let B = (presProvNonPart[i] * sB[C]) / 100;
        for (let c = 0; c < C; c++) {
          const cnt = presProvCounts[cOff + c];
          A += (cnt * sA[c]) / 100;
          B += (cnt * sB[c]) / 100;
        }
        natA += A;
        natB += B;
        const pValid = A + B;
        let pUsed = pValid / (tb.vr || 1);
        if (tb.E > 0 && pUsed > tb.E) pUsed = tb.E;
        r2UsedSum += pUsed;
        presProvR2PctA[i] = pValid > 1e-9 ? (A / pValid) * 100 : 50;
        presProvR2Winner[i] = A >= B ? top1 : top2;
      }
      const natValid = natA + natB;
      r2PctA = natValid > 1e-9 ? (natA / natValid) * 100 : 50;
      r2PctB = 100 - r2PctA;
      r2Winner = r2PctA >= r2PctB ? top1 : top2;
      r2TurnoutPct = r1TotalElectorate > 0 ? (r2UsedSum / r1TotalElectorate) * 100 : null;
    } else {
      presProvR2PctA.fill(100);
      for (let i = 0; i < N_PROV; i++) presProvR2Winner[i] = top1;
    }

    // İlçeler (sadece includeDistricts === true ise)
    if (setup.includeDistricts) {
      for (let i = 0; i < N_PROV; i++) {
        const D = provDistCounts[i];
        if (D === 0) continue;
        const dOff = provDistOffsets[i];
        const pdd = pddList[i];
        const isUniform = pdd.isPlaceholder && setup.uncertaintyDistrict === 0;
        if (!isUniform) {
          for (let j = 0; j < D; j++) {
            const gIdx = dOff + j;
            presDistTbV[j] = pres.distTb[gIdx].V;
            fillRawRegion(distPreVotesAll, gIdx * P, presRawDistMat, j * extCount);
          }
          mcApplyIPFFlat(
            presRawDistMat,
            D,
            presDistTbV,
            extCount,
            presBalProvMat.subarray(i * extCount, (i + 1) * extCount),
            null,
            35,
            0.002,
            presBalDistMat,
            work
          );
        }
        for (let j = 0; j < D; j++) {
          const gIdx = dOff + j;
          const tb = pres.distTb[gIdx];
          const srcMat = isUniform ? presBalProvMat : presBalDistMat;
          const sOff = isUniform ? i * extCount : j * extCount;
          const dCOff = gIdx * C;
          let valid = 0;
          let winC = 0;
          let winCnt = -1;
          let A = 0;
          let B = 0;
          const sA = pair ? pair.shareToA : null;
          const sB = pair ? pair.shareToB : null;
          for (let c = 0; c < C; c++) {
            const cnt = (tb.V * (srcMat[sOff + c] || 0)) / 100 + (tb.N * (nvArr[c] || 0)) / 100;
            if (presDistR1Pct) presDistR1Pct[dCOff + c] = cnt;
            valid += cnt;
            if (cnt > winCnt) {
              winCnt = cnt;
              winC = c;
            }
            if (pair) {
              A += (cnt * sA[c]) / 100;
              B += (cnt * sB[c]) / 100;
            }
          }
          if (presDistR1Pct) {
            for (let c = 0; c < C; c++) {
              presDistR1Pct[dCOff + c] = valid > 1e-9 ? (presDistR1Pct[dCOff + c] / valid) * 100 : 100 / C;
            }
          }
          presDistR1Winner[gIdx] = winC;
          if (pair) {
            let used = valid / (tb.vr || 1);
            if (tb.E > 0 && used > tb.E) used = tb.E;
            const nonP = Math.max(0, tb.E - used);
            A += (nonP * sA[C]) / 100;
            B += (nonP * sB[C]) / 100;
            const dValid2 = A + B;
            if (presDistR2PctA) presDistR2PctA[gIdx] = dValid2 > 1e-9 ? (A / dValid2) * 100 : 50;
            presDistR2Winner[gIdx] = A >= B ? top1 : top2;
          } else {
            if (presDistR2PctA) presDistR2PctA[gIdx] = 100;
            presDistR2Winner[gIdx] = top1;
          }
        }
      }
    }

    return {
      r1NatPct: presNatR1Pct,
      r1ProvPct: presProvR1Pct,
      r2ProvPctA: presProvR2PctA,
      r1ProvWinner: presProvR1Winner,
      r2ProvWinner: presProvR2Winner,
      r1DistPct: presDistR1Pct,
      r2DistPctA: presDistR2PctA,
      r1DistWinner: presDistR1Winner,
      r2DistWinner: presDistR2Winner,
      top1,
      top2,
      r1Winner,
      r2Winner,
      overallWinner: r1Winner >= 0 ? r1Winner : r2Winner,
      r2PctA,
      r2PctB,
      r1TurnoutPct: r1TotalElectorate > 0 ? (r1TotalUsed / r1TotalElectorate) * 100 : null,
      r2TurnoutPct,
    };
  }

  function runDraw(seed) {
    const rng = mcCreateMulberry32(seed);
    if (setup.uncertaintyNational > 0) {
      mcSampleDirichletIdx(normTargetSim, S, setup.uncertaintyNational, rng, true, sampledNatSim, work.activeBuf, work.drawBuf);
    } else {
      sampledNatSim.set(normTargetSim);
    }

    if (setup.uncertaintyNational === 0 && staticProvMashupFlat) {
      provMashupSim.set(staticProvMashupFlat);
    } else {
      mcBlendedRegionalSwingFlat(N_PROV, provVotes, S, natBaseSim, sampledNatSim, provEffBaseSim, effAlpha, 45, 0.002, provMashupSim, work);
    }

    let provSimSrc = provMashupSim;
    if (setup.uncertaintyProvince > 0) {
      mcApplyAllianceUncertaintyFlat(
        N_PROV,
        provVotes,
        S,
        provMashupSim,
        allUnits,
        sampledNatSim,
        setup.uncertaintyProvince,
        rng,
        setup.ipfEnabled,
        45,
        0.002,
        provNoisySim,
        work
      );
      provSimSrc = provNoisySim;
    }

    preProvVotes.fill(0);
    provWeightedSums.fill(0);
    for (let i = 0; i < N_PROV; i++) {
      const sOff = i * S;
      const pOff = i * P;
      const pv = provVotes[i];
      for (let s = 0; s < S; s++) {
        const val = provSimSrc[sOff + s] || 0;
        const pIdx = simPartyIndices[s];
        preProvVotes[pOff + pIdx] = val;
        provWeightedSums[pIdx] += (val / 100) * pv;
      }
    }
    for (let p = 0; p < P; p++) preNatVotes[p] = totalProvVotes > 0 ? (provWeightedSums[p] / totalProvVotes) * 100 : 0;

    // Gereken illerde ilçeleri hesapla
    for (let i = 0; i < N_PROV; i++) {
      if (!provNeedDist[i]) continue;
      const D = provDistCounts[i];
      const dOff = provDistOffsets[i];
      const pdd = pddList[i];
      const sOff = i * S;

      if (pdd.isPlaceholder && setup.uncertaintyDistrict === 0) {
        const pOff = i * P;
        for (let j = 0; j < D; j++) {
          const outOff = (dOff + j) * P;
          for (let p = 0; p < P; p++) distPreVotesAll[outOff + p] = preProvVotes[pOff + p];
        }
      } else {
        const staticDM = setup.uncertaintyNational === 0 && setup.uncertaintyProvince === 0 ? staticDistMashupFlatByProv[pdd.provId] : null;
        if (staticDM) {
          distMashupBuf.set(staticDM);
        } else {
          mcBlendedRegionalSwingFlat(
            D,
            distVotesAll.subarray(dOff, dOff + D),
            S,
            provEffBaseSim.subarray(sOff, sOff + S),
            provSimSrc.subarray(sOff, sOff + S),
            distEffBaseSimAll.subarray(dOff * S, (dOff + D) * S),
            effAlpha,
            35,
            0.002,
            distMashupBuf,
            work
          );
        }
        let distFinal = distMashupBuf;
        if (setup.uncertaintyDistrict > 0) {
          const distSeed = ((seed >>> 0) ^ Math.imul(pdd.provId + 17, 2654435761)) >>> 0;
          const distRng = mcCreateMulberry32(distSeed);
          for (let s = 0; s < S; s++) distUnitScratch[s] = provSimSrc[sOff + s];
          mcApplyAllianceUncertaintyFlat(
            D,
            distVotesAll.subarray(dOff, dOff + D),
            S,
            distMashupBuf,
            allUnits,
            distUnitScratch,
            setup.uncertaintyDistrict,
            distRng,
            true,
            35,
            0.002,
            distNoisyBuf,
            work
          );
          distFinal = distNoisyBuf;
        }
        for (let j = 0; j < D; j++) {
          const outOff = (dOff + j) * P;
          const inOff = j * S;
          for (let p = 0; p < P; p++) distPreVotesAll[outOff + p] = 0;
          for (let s = 0; s < S; s++) distPreVotesAll[outOff + simPartyIndices[s]] = distFinal[inOff + s] || 0;
        }
      }
    }

    // 87 seçim çevresi oyları (önce pre-6B, sonra 6B)
    for (let u = 0; u < N_CONST; u++) {
      const cu = setup.constituencies[u];
      const uOff = u * P;
      if (!cu.isMultiRegionUnit) {
        const pOff = cu.provIdx * P;
        for (let p = 0; p < P; p++) constVotesMat[uOff + p] = preProvVotes[pOff + p];
      } else {
        for (let p = 0; p < P; p++) constVotesMat[uOff + p] = 0;
        let totV = 0;
        for (const gIdx of cu.districtGlobalIndices) {
          const dv = distVotesAll[gIdx];
          totV += dv;
          const gOff = gIdx * P;
          for (let p = 0; p < P; p++) constVotesMat[uOff + p] += (distPreVotesAll[gOff + p] / 100) * dv;
        }
        if (totV > 1e-9) {
          for (let p = 0; p < P; p++) constVotesMat[uOff + p] = (constVotesMat[uOff + p] / totV) * 100;
        } else {
          const pOff = cu.provIdx * P;
          for (let p = 0; p < P; p++) constVotesMat[uOff + p] = preProvVotes[pOff + p];
        }
      }
      for (const rbm of cu.rbmList) applyRegionalMerge(constVotesMat, uOff, rbm.mainIdx, rbm.memberIndices);
      if (cu.rj) applyRegionalMerge(constVotesMat, uOff, cu.rj.mainIdx, cu.rj.memberIndices);
    }

    // 6B sonrası il & ilçe görünüm oyları
    postProvVotes.set(preProvVotes);
    if (setup.includeDistricts) distPostVotesAll.set(distPreVotesAll);
    if (anyRegionalMerge) {
      for (let i = 0; i < N_PROV; i++) {
        if (!provHasRegMerge[i]) continue;
        const pUnits = unitsByProv[i];
        const isSingle = pUnits.length === 1 && !constIsMulti[pUnits[0]];
        if (setup.includeDistricts && provDistCounts[i] > 0) {
          if (isSingle) {
            const cu = setup.constituencies[pUnits[0]];
            const dOff = provDistOffsets[i];
            for (let j = 0; j < provDistCounts[i]; j++) {
              const gOff = (dOff + j) * P;
              for (const rbm of cu.rbmList) applyRegionalMerge(distPostVotesAll, gOff, rbm.mainIdx, rbm.memberIndices);
              if (cu.rj) applyRegionalMerge(distPostVotesAll, gOff, cu.rj.mainIdx, cu.rj.memberIndices);
            }
          } else {
            for (const u of pUnits) {
              const cu = setup.constituencies[u];
              for (const gIdx of cu.districtGlobalIndices) {
                const gOff = gIdx * P;
                for (const rbm of cu.rbmList) applyRegionalMerge(distPostVotesAll, gOff, rbm.mainIdx, rbm.memberIndices);
                if (cu.rj) applyRegionalMerge(distPostVotesAll, gOff, cu.rj.mainIdx, cu.rj.memberIndices);
              }
            }
          }
        }
        const pOff = i * P;
        if (isSingle) {
          const cu = setup.constituencies[pUnits[0]];
          for (const rbm of cu.rbmList) applyRegionalMerge(postProvVotes, pOff, rbm.mainIdx, rbm.memberIndices);
          if (cu.rj) applyRegionalMerge(postProvVotes, pOff, cu.rj.mainIdx, cu.rj.memberIndices);
        } else {
          for (let p = 0; p < P; p++) postProvVotes[pOff + p] = 0;
          let sumU = 0;
          for (const u of pUnits) {
            const w = constVotes[u];
            sumU += w;
            const uOff = u * P;
            for (let p = 0; p < P; p++) postProvVotes[pOff + p] += (constVotesMat[uOff + p] / 100) * w;
          }
          if (sumU > 1e-9) {
            for (let p = 0; p < P; p++) postProvVotes[pOff + p] = (postProvVotes[pOff + p] / sumU) * 100;
          }
        }
      }
    }

    // Fiili ülke geneli oy oranları (6B sonrası -> baraj & ittifak)
    seatNatVotes.fill(0);
    let totSeatVotes = 0;
    for (let u = 0; u < N_CONST; u++) {
      const w = constVotes[u];
      totSeatVotes += w;
      const uOff = u * P;
      for (let p = 0; p < P; p++) seatNatVotes[p] += (constVotesMat[uOff + p] / 100) * w;
    }
    if (totSeatVotes > 0) {
      for (let p = 0; p < P; p++) seatNatVotes[p] = (seatNatVotes[p] / totSeatVotes) * 100;
    }

    const { activePool, entities, allTotalPct, allPassed, thresholdIgnored } = buildEntities();
    if (setup.seatSystem === 'milliBakiye') {
      runMilliBakiyeAll(entities, activePool);
    } else {
      for (let u = 0; u < N_CONST; u++) runDHondtUnit(u, entities, activePool);
    }

    // 6D Ortak Liste koltuk dağıtımı + il/ülke toplamları
    provSeatsMat.fill(0);
    natSeats.fill(0);
    for (let u = 0; u < N_CONST; u++) {
      const cu = setup.constituencies[u];
      const sOff = u * P;
      const redistributeSlots = (mainIdx, slots) => {
        const won = constSeatsMat[sOff + mainIdx];
        if (won <= 0) return;
        constSeatsMat[sOff + mainIdx] = 0;
        for (let k = 0; k < won && k < slots.length; k++) {
          const sp = slots[k];
          if (sp >= 0 && sp < P) constSeatsMat[sOff + sp]++;
        }
      };
      if (cu.rj) redistributeSlots(cu.rj.mainIdx, cu.rj.slotPartyIndices);
      for (const nj of cu.njlUnitList) redistributeSlots(nj.mainIdx, nj.slotPartyIndices);

      const pOff = cu.provIdx * P;
      for (let p = 0; p < P; p++) {
        const s = constSeatsMat[sOff + p];
        provSeatsMat[pOff + p] += s;
        natSeats[p] += s;
      }
    }

    // Temsil edilen oy & baraj geçen partiler
    const passedParty = new Uint8Array(P);
    let representedVote = 0;
    for (const p of activePool) {
      passedParty[p] = 1;
      representedVote += seatNatVotes[p] || 0;
    }

    const presOut = setup.includePresidential ? runPresidentialFast() : null;

    return {
      natVotes: seatNatVotes,
      preNatVotes,
      natSeats,
      provVotes: postProvVotes,
      provSeats: provSeatsMat,
      constVotes: constVotesMat,
      constSeats: constSeatsMat,
      distVotes: setup.includeDistricts ? distPostVotesAll : null,
      passedParty,
      allianceVotes: allTotalPct,
      alliancePassed: allPassed,
      representedVote,
      thresholdIgnored,
      pres: presOut,
    };
  }

  return { runDraw };
}
