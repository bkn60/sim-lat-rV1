'use strict';

/*************************************************************************
 * 6C. CUMHURBAŞKANLIĞI SEÇİMİ ŞABLONLARI VE HESAPLAMA MOTORU
 * - Aday tanımları (ana parti veya partisiz, özelleştirilebilir renk)
 * - Direkt / Dolaylı (ittifak öncelikli) parti -> aday ataması
 * - Ulusal düz taban dağıtımı -> aday ülke geneli hedefleri
 * - İl & ilçe bazlı katsayılı (V_r,q / N_q) olasılık/oran dönüşümü,
 *   partisiz adayda düz oran, kendi adayında min %10 taban koruması
 * - İl oylarının ulusal hedeflere, ilçe oylarının il sonuçlarına IPF
 *   (RAS) ile tam dengelenmesi
 *************************************************************************/
const PRESIDENTIAL_COLOR_PALETTE = [
  '#F59E0B',
  '#E11D48',
  '#7E22CE',
  '#0EA5E9',
  '#059669',
  '#334155',
  '#EA580C',
  '#4F46E5',
];

const PRESIDENTIAL_PRESETS = {
  preset2023: {
    label: '2023 CB (3 Aday)',
    candidates: [
      { id: 'cand_1', name: 'Cumhur Adayı', color: '#F59E0B', directPartyId: 'akp' },
      { id: 'cand_2', name: 'Millet Adayı', color: '#E11D48', directPartyId: 'chp' },
      { id: 'cand_3', name: 'ATA / 3. Aday', color: '#334155', directPartyId: 'zp' },
    ],
    transfers: {
      akp:   { cand_1: 96, cand_2: 2,  cand_3: 2 },
      chp:   { cand_1: 2,  cand_2: 95, cand_3: 3 },
      mhp:   { cand_1: 86, cand_2: 4,  cand_3: 10 },
      iyi:   { cand_1: 6,  cand_2: 78, cand_3: 16 },
      dem:   { cand_1: 4,  cand_2: 94, cand_3: 2 },
      yrp:   { cand_1: 88, cand_2: 5,  cand_3: 7 },
      zp:    { cand_1: 12, cand_2: 18, cand_3: 70 },
      tip:   { cand_1: 1,  cand_2: 96, cand_3: 3 },
      bbp:   { cand_1: 86, cand_2: 4,  cand_3: 10 },
      diger: { cand_1: 40, cand_2: 40, cand_3: 20 },
    },
  },
  presetFourWay: {
    label: '4 Adaylı (DEM + Partisiz)',
    candidates: [
      { id: 'cand_1', name: 'AKP Adayı', color: '#F59E0B', directPartyId: 'akp' },
      { id: 'cand_2', name: 'YEP Adayı', color: '#E11D48', directPartyId: 'chp' },
      { id: 'cand_3', name: 'DEM Adayı', color: '#7E22CE', directPartyId: 'dem' },
      { id: 'cand_4', name: 'Bağımsız Aday', color: '#0EA5E9', directPartyId: null },
    ],
    transfers: {
      akp:   { cand_1: 92, cand_2: 3,  cand_3: 1,  cand_4: 4 },
      chp:   { cand_1: 2,  cand_2: 92, cand_3: 2,  cand_4: 4 },
      mhp:   { cand_1: 82, cand_2: 4,  cand_3: 0,  cand_4: 14 },
      iyi:   { cand_1: 8,  cand_2: 68, cand_3: 0,  cand_4: 24 },
      dem:   { cand_1: 5,  cand_2: 40, cand_3: 50, cand_4: 5 },
      yrp:   { cand_1: 78, cand_2: 6,  cand_3: 1,  cand_4: 15 },
      zp:    { cand_1: 10, cand_2: 20, cand_3: 0,  cand_4: 70 },
      tip:   { cand_1: 1,  cand_2: 80, cand_3: 15, cand_4: 4 },
      bbp:   { cand_1: 80, cand_2: 5,  cand_3: 0,  cand_4: 15 },
      diger: { cand_1: 30, cand_2: 35, cand_3: 5,  cand_4: 30 },
    },
  },
  presetRunoff: {
    label: '2. Tur (2 Aday)',
    candidates: [
      { id: 'cand_1', name: '1. Aday (AKP)', color: '#F59E0B', directPartyId: 'akp' },
      { id: 'cand_2', name: '2. Aday (YEP)', color: '#E11D48', directPartyId: 'chp' },
    ],
    transfers: {
      akp:   { cand_1: 97, cand_2: 3 },
      chp:   { cand_1: 3,  cand_2: 97 },
      mhp:   { cand_1: 92, cand_2: 8 },
      iyi:   { cand_1: 14, cand_2: 86 },
      dem:   { cand_1: 6,  cand_2: 94 },
      yrp:   { cand_1: 90, cand_2: 10 },
      zp:    { cand_1: 45, cand_2: 55 },
      tip:   { cand_1: 2,  cand_2: 98 },
      bbp:   { cand_1: 90, cand_2: 10 },
      diger: { cand_1: 50, cand_2: 50 },
    },
  },
};

function clonePresidentialPreset(presetKey, activeIdSet = null) {
  const src = PRESIDENTIAL_PRESETS[presetKey] || PRESIDENTIAL_PRESETS.preset2023;
  let candidates = src.candidates.map((c) => ({ ...c }));

  if (activeIdSet) {
    const validCands = candidates.filter((c) => !c.directPartyId || activeIdSet.has(c.directPartyId));
    if (validCands.length >= 2) {
      candidates = validCands;
    } else {
      candidates = candidates.map((c) =>
        c.directPartyId && !activeIdSet.has(c.directPartyId) ? { ...c, directPartyId: null } : c
      );
    }
  }

  const transfers = {};
  const firstId = candidates[0]?.id || null;
  for (const p of PARTIES) {
    transfers[p.id] = {};
    const row = src.transfers[p.id] || src.transfers.diger || {};
    let rowSum = 0;
    for (const c of candidates) {
      const val = Number(row[c.id]) || 0;
      transfers[p.id][c.id] = val;
      rowSum += val;
    }
    if (rowSum <= 1e-9 && firstId) {
      transfers[p.id][firstId] = 100;
    }
  }
  return {
    candidates,
    transfers,
    nextCandSeq: candidates.length + 1,
  };
}

/**
 * Her parti için aday dağıtım satırını %100'e normalize eder.
 * Satır toplamı 0 ise ilk adaya %100 verir (sıfır bölünmesini engeller).
 */
function getNormalizedPartyTransfers(candidates, rawTransfers, activePartiesInput = null) {
  const activeParties = activePartiesInput || (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const norm = {};
  const rowSums = {};
  const firstId = candidates[0]?.id || null;

  for (const p of activeParties) {
    const rawRow = rawTransfers?.[p.id] || {};
    let sum = 0;
    for (const c of candidates) {
      sum += Math.max(0, Number(rawRow[c.id]) || 0);
    }
    rowSums[p.id] = sum;
    norm[p.id] = {};
    if (sum > 1e-9) {
      for (const c of candidates) {
        norm[p.id][c.id] = (Math.max(0, Number(rawRow[c.id]) || 0) / sum) * 100;
      }
    } else {
      // Satır tamamen sıfırsa: direkt adayı varsa ona, yoksa ilk adaya %100
      const directC = candidates.find((c) => c.directPartyId === p.id);
      const fallbackId = directC ? directC.id : firstId;
      for (const c of candidates) {
        norm[p.id][c.id] = c.id === fallbackId ? 100 : 0;
      }
    }
  }

  return { norm, rowSums };
}

/**
 * Her parti için TEK bir aday belirler (Direkt veya Dolaylı):
 * 1) Adaya direkt parti atanmışsa -> Direkt Aday
 * 2) Aksi halde parti bir ittifaktaysa ve ittifak ortaklarından en az birinin
 *    direkt adayı varsa -> o ittifak ortaklarının direkt adayları içinde
 *    partinin en çok oy verdiği aday (İttifak Öncelikli Dolaylı Aday)
 * 3) Aksi halde tüm adaylar içinde partinin en çok oy verdiği aday (Dolaylı Aday)
 */
function resolvePartyCandidateAssignments(candidates, normTransfers, alliances, weightedNational, activePartiesInput = null) {
  const activeParties = activePartiesInput || (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const activeSet = new Set(activeParties.map((p) => p.id));
  const directByParty = {};
  for (const c of candidates) {
    if (c.directPartyId && PARTY_MAP[c.directPartyId] && activeSet.has(c.directPartyId) && !directByParty[c.directPartyId]) {
      directByParty[c.directPartyId] = c;
    }
  }

  // Parti -> İttifak haritası
  const partyToAlliance = {};
  for (const all of alliances || []) {
    const cleanMembers = (all.members || []).filter((m) => m !== 'diger' && PARTY_MAP[m] && activeSet.has(m));
    if (cleanMembers.length === 0) continue;
    for (const m of cleanMembers) {
      if (!partyToAlliance[m]) {
        partyToAlliance[m] = { id: all.id, name: all.name, color: all.color, members: cleanMembers };
      }
    }
  }

  const partyAssignment = {};
  const candidateIndirectParties = Object.fromEntries(candidates.map((c) => [c.id, []]));

  for (const p of activeParties) {
    // 1) Direkt aday kontrolü
    if (directByParty[p.id]) {
      const dc = directByParty[p.id];
      partyAssignment[p.id] = {
        partyId: p.id,
        candId: dc.id,
        type: 'direct',
        viaAlliance: false,
        allianceName: null,
      };
      continue;
    }

    const row = normTransfers[p.id] || {};
    const allObj = partyToAlliance[p.id];
    let chosen = null;
    let viaAlliance = false;

    // 2) Öncelik: İttifak ortağı olan partilerin direkt adayları
    if (allObj) {
      const partnerDirectCandidates = [];
      for (const m of allObj.members) {
        if (m !== p.id && directByParty[m]) {
          partnerDirectCandidates.push(directByParty[m]);
        }
      }
      if (partnerDirectCandidates.length > 0) {
        partnerDirectCandidates.sort((a, b) => {
          const diffW = (row[b.id] || 0) - (row[a.id] || 0);
          if (Math.abs(diffW) > 1e-9) return diffW;
          const na = weightedNational?.[a.directPartyId] || 0;
          const nb = weightedNational?.[b.directPartyId] || 0;
          if (Math.abs(nb - na) > 1e-9) return nb - na;
          return candidates.indexOf(a) - candidates.indexOf(b);
        });
        chosen = partnerDirectCandidates[0];
        viaAlliance = true;
      }
    }

    // 3) Genel dolaylı atama: Partinin en çok oy verdiği aday
    if (!chosen && candidates.length > 0) {
      const rankedCands = candidates.slice().sort((a, b) => {
        const diffW = (row[b.id] || 0) - (row[a.id] || 0);
        if (Math.abs(diffW) > 1e-9) return diffW;
        return candidates.indexOf(a) - candidates.indexOf(b);
      });
      chosen = rankedCands[0];
    }

    if (chosen) {
      partyAssignment[p.id] = {
        partyId: p.id,
        candId: chosen.id,
        type: 'indirect',
        viaAlliance,
        allianceName: viaAlliance && allObj ? allObj.name : null,
      };
      candidateIndirectParties[chosen.id].push(p.id);
    }
  }

  return { partyAssignment, candidateIndirectParties, directByParty };
}

/**
 * Tek bir bölge (il veya ilçe) için ham CB oy dağılımını hesaplar:
 * - Her kaynak parti p için:
 *   - Kendi adayı h = partyAssignment[p].candId (direkt veya dolaylı)
 *   - Diğer her aday c != h:
 *     - c.directPartyId == null (partisiz; başka bir partinin dolaylı adayı olsa bile burada partisiz sayılır):
 *       oran = w_{p->c} (düz oran)
 *     - c.directPartyId == q (direkt partili aday):
 *       k_p = V_{r,p} / N_p, k_q = V_{r,q} / N_q
 *       a = k_q * w, b = k_p * (100 - w), oran = 100 * a / (a + b)
 *   - Kendi adayında kalan pay = 100 - sum_{c != h} oran_c
 *   - Minimum taban koruması: minHome = w_{p->h} / 10
 *     Eğer kalan < minHome ise: kendi adayı = minHome sabitlenir,
 *     diğer adaylara dağıtılan paylar toplamları (100 - minHome) olacak şekilde orantılı dengelenir.
 */
function computeRawPresidentialRegion(
  regionPartyVotes,
  nationalPartyVotes,
  candidates,
  normTransfers,
  partyAssignment,
  includeProof = false,
  activePartiesInput = null
) {
  const activeParties = activePartiesInput || (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const activeSet = new Set(activeParties.map((p) => p.id));
  const candTotals = Object.fromEntries(candidates.map((c) => [c.id, 0]));
  const partyProofs = includeProof ? [] : null;

  // Bölgedeki her partinin katsayısı k_{r,p} = V_{r,p} / N_p
  const ratios = {};
  for (const p of activeParties) {
    const nat = nationalPartyVotes[p.id] || 0;
    const loc = regionPartyVotes[p.id] || 0;
    ratios[p.id] = nat > 1e-9 ? loc / nat : 1;
  }

  for (const p of activeParties) {
    const locVote = regionPartyVotes[p.id] || 0;
    const assign = partyAssignment[p.id];
    if (!assign) continue;
    const homeCandId = assign.candId;
    const wRow = normTransfers[p.id] || {};
    const kSrc = ratios[p.id];

    const rawShares = {};
    let outSum = 0;

    for (const c of candidates) {
      if (c.id === homeCandId) continue;
      const w = wRow[c.id] || 0;
      if (w <= 1e-9) {
        rawShares[c.id] = 0;
        continue;
      }
      if (!c.directPartyId || !PARTY_MAP[c.directPartyId] || !activeSet.has(c.directPartyId)) {
        // Partisiz aday -> düz girilmiş oran
        rawShares[c.id] = w;
      } else {
        const kTgt = ratios[c.directPartyId];
        const a = kTgt * w;
        const b = kSrc * (100 - w);
        rawShares[c.id] = a + b > 1e-12 ? (a / (a + b)) * 100 : w;
      }
      outSum += rawShares[c.id];
    }

    const wHome = wRow[homeCandId] || 0;
    const minHome = wHome / 10;
    const remHome = 100 - outSum;
    let floorTriggered = false;
    const finalShares = {};

    if (remHome < minHome - 1e-12) {
      floorTriggered = true;
      finalShares[homeCandId] = minHome;
      const budget = Math.max(0, 100 - minHome);
      for (const c of candidates) {
        if (c.id === homeCandId) continue;
        finalShares[c.id] = outSum > 1e-12 ? rawShares[c.id] * (budget / outSum) : 0;
      }
    } else {
      finalShares[homeCandId] = Math.max(0, remHome);
      for (const c of candidates) {
        if (c.id === homeCandId) continue;
        finalShares[c.id] = rawShares[c.id];
      }
    }

    const contributions = {};
    for (const c of candidates) {
      const pts = locVote * ((finalShares[c.id] || 0) / 100);
      candTotals[c.id] += pts;
      if (includeProof) contributions[c.id] = pts;
    }

    if (includeProof) {
      partyProofs.push({
        partyId: p.id,
        locVote,
        natVote: nationalPartyVotes[p.id] || 0,
        ratio: kSrc,
        homeCandId,
        assignType: assign.type,
        viaAlliance: assign.viaAlliance,
        allianceName: assign.allianceName,
        minHome,
        floorTriggered,
        rawOutSum: outSum,
        finalShares,
        contributions,
      });
    }
  }

  return { candTotals, partyProofs };
}

/*************************************************************************
 * HİÇBİRİ / KATILMAYANLAR KATMANI
 * - "Hiçbiri" (PRES_NONE_ID): sandığa gitmeyen seçmen. Parti satırlarında
 *   partisiz sahte bir aday gibi dağıtıma girer, ama adaylara oy saymaz.
 * - Katılmayanlar: seçmen − meclis simülasyonunda oy kullanan. Ayrı bir
 *   satırla adaylara / Hiçbiri'ne düz oranla dağıtılır (varsayılan %100 Hiçbiri).
 * - Geçersiz oy oranı her bölgede meclis simülasyonundakiyle aynı kabul edilir:
 *   CB oy kullanan = CB geçerli oy / (MV geçerli / MV oy kullanan).
 *************************************************************************/
const PRES_NONE_ID = '__none';
const PRES_NONPART_ID = '__nonpart';
const PRES_NONE_COLOR = '#94a3b8';
const PRES_NONE_PSEUDO = { id: PRES_NONE_ID, name: 'Hiçbiri', color: PRES_NONE_COLOR, directPartyId: null };

/** Katılmayanlar satırını (adaylar + Hiçbiri) %100'e normalize eder. */
function getPresNonVoterShares(candidates) {
  const raw = state.presNonVoterTransfers || {};
  const ids = candidates.map((c) => c.id).concat([PRES_NONE_ID]);
  const vals = {};
  let sum = 0;
  for (const id of ids) {
    const v = Math.max(0, Number(raw[id]) || 0);
    vals[id] = v;
    sum += v;
  }
  const norm = {};
  for (const id of ids) {
    norm[id] = sum > 1e-9 ? (vals[id] / sum) * 100 : id === PRES_NONE_ID ? 100 : 0;
  }
  return { norm, rowSum: sum };
}

/** Bir bölgenin meclis simülasyonundaki seçmen / oy kullanan / geçerli oy bilgisi. */
function presRegionTurnoutBase(res, fallbackVotes) {
  const V = Math.max(0, Number(res?.votes) || Number(fallbackVotes) || 0);
  const E0 = Math.max(0, Number(res?.electorate) || 0);
  const tn = Number(res?.turnoutNew);
  let U = E0 > 0 && Number.isFinite(tn) ? (E0 * tn) / 100 : V;
  if (U < V) U = V;
  const E = E0 > 0 ? Math.max(E0, U) : U;
  return { V, E, U, vr: U > 1e-9 ? V / U : 1, N: Math.max(0, E - U) };
}

/**
 * Parti kısmı yüzdeleri (MV geçerli oyunun adaylara + Hiçbiri'ne dağılımı) ile
 * katılmayanların dağılımını birleştirip bölgenin CB oy sayılarını ve katılımını üretir.
 */
function composePresRegion(extPct, tb, candIds, nonVoterNorm) {
  const counts = {};
  let valid = 0;
  for (const cid of candIds) {
    const v = (tb.V * (extPct[cid] || 0)) / 100 + (tb.N * (nonVoterNorm[cid] || 0)) / 100;
    counts[cid] = v;
    valid += v;
  }
  const nonePartyVotes = (tb.V * (extPct[PRES_NONE_ID] || 0)) / 100;
  const noneNonVoter = (tb.N * (nonVoterNorm[PRES_NONE_ID] || 0)) / 100;
  let used = valid / (tb.vr || 1);
  if (tb.E > 0) used = Math.min(tb.E, used);
  const pct = {};
  for (const cid of candIds) {
    pct[cid] = valid > 1e-9 ? (counts[cid] / valid) * 100 : 100 / candIds.length;
  }
  return {
    pct,
    turnout: {
      electorate: tb.E,
      valid,
      used,
      invalid: Math.max(0, used - valid),
      turnout: tb.E > 0 ? (used / tb.E) * 100 : null,
      mvValid: tb.V,
      mvUsed: tb.U,
      mvTurnout: tb.E > 0 ? (tb.U / tb.E) * 100 : null,
      nonVoterPool: tb.N,
      nonVoterJoined: Math.max(0, tb.N - noneNonVoter),
      nonePartyVotes,
      noneTotal: nonePartyVotes + noneNonVoter,
      vr: tb.vr,
      counts,
    },
  };
}

function sumPresTurnouts(list) {
  const out = { electorate: 0, valid: 0, used: 0, invalid: 0, mvValid: 0, mvUsed: 0, nonVoterPool: 0, nonVoterJoined: 0, nonePartyVotes: 0, noneTotal: 0 };
  for (const t of list) {
    if (!t) continue;
    for (const k of Object.keys(out)) out[k] += Number(t[k]) || 0;
  }
  out.turnout = out.electorate > 0 ? (out.used / out.electorate) * 100 : null;
  out.mvTurnout = out.electorate > 0 ? (out.mvUsed / out.electorate) * 100 : null;
  return out;
}

function getActivePresSwingRules(candIds) {
  if (typeof getSwingGeoRegionsAndTiers !== 'function' || typeof normalizeSwingRuleScope !== 'function') {
    return [];
  }
  const { regions, tiers } = getSwingGeoRegionsAndTiers();
  const rawRules = typeof state !== 'undefined' && Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
  const candSet = new Set(candIds || []);
  const activeRules = [];
  for (const r of rawRules) {
    if (!r || r.enabled === false || r.kind !== 'cb') continue;
    const delta = Number(r.delta) || 0;
    if (Math.abs(delta) <= 1e-6) continue;
    const cid = r.candidateId;
    if (!cid || !candSet.has(cid)) continue;
    const scopeObj = normalizeSwingRuleScope(r, regions, tiers);
    if (!scopeObj) continue;
    activeRules.push({
      id: r.id,
      kind: 'cb',
      candidateId: cid,
      delta,
      ...scopeObj,
    });
  }
  return activeRules;
}

function runPresidentialSimulation(sim) {
  if (!sim || !state.presCandidates || state.presCandidates.length === 0) {
    return null;
  }

  const t0 = performance.now();
  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const activeSet = new Set(activeParties.map((p) => p.id));
  for (const c of state.presCandidates) {
    if (c.directPartyId && !activeSet.has(c.directPartyId)) {
      c.directPartyId = null;
    }
  }
  const candidates = state.presCandidates;
  const candIds = candidates.map((c) => c.id);
  const candById = Object.fromEntries(candidates.map((c) => [c.id, c]));
  const extCands = candidates.concat([PRES_NONE_PSEUDO]);
  const extIds = extCands.map((c) => c.id);
  const natParty = sim.weightedNational;

  // 1) Normalize edilmiş parti -> aday (+ Hiçbiri) dağılımları ve Direkt/Dolaylı atamalar
  const { norm: normTransfers, rowSums: transferRowSums } = getNormalizedPartyTransfers(
    extCands,
    state.presTransfers,
    activeParties
  );
  const { partyAssignment, candidateIndirectParties, directByParty } = resolvePartyCandidateAssignments(
    candidates,
    normTransfers,
    state.alliances,
    natParty,
    activeParties
  );
  const { norm: nonVoterNorm, rowSum: nonVoterRowSum } = getPresNonVoterShares(candidates);

  // 2) Ülke geneli parti kısmı hedefleri (MV geçerli oyunun aday + Hiçbiri dağılımı)
  const partyTargets = Object.fromEntries(extIds.map((id) => [id, 0]));
  const nationalBreakdownByCand = Object.fromEntries(extIds.map((id) => [id, {}]));
  for (const p of activeParties) {
    const np = natParty[p.id] || 0;
    for (const c of extCands) {
      const contrib = np * ((normTransfers[p.id][c.id] || 0) / 100);
      partyTargets[c.id] += contrib;
      nationalBreakdownByCand[c.id][p.id] = contrib;
    }
  }

  // 3) 81 İl ham dağılımları (parti kısmı)
  const rawProvMatrix = {};
  const provProofs = {};
  const provTb = {};
  for (const prov of PROVINCES) {
    const provRes = sim.provinceResults[prov.id];
    const { candTotals, partyProofs } = computeRawPresidentialRegion(
      provRes.preRegionalSimVotes || provRes.simVotes,
      natParty,
      extCands,
      normTransfers,
      partyAssignment,
      true,
      activeParties
    );
    rawProvMatrix[prov.id] = candTotals;
    provProofs[prov.id] = partyProofs;
    provTb[prov.id] = presRegionTurnoutBase(provRes, prov.votes);
  }

  // 4) İl parti kısmını ülke geneli hedeflere IPF ile dengele (ağırlık: simülasyondaki MV geçerli oyu)
  const provWeightList = PROVINCES.map((pr) => ({ id: pr.id, votes: provTb[pr.id].V }));
  const provIpf = applyIPFMatrixForRegions(rawProvMatrix, provWeightList, extIds, partyTargets, null, 45, 0.001);
  const balancedProvMatrix = provIpf.result;

  // Katılmayanları ekle, oy sayılarını ve katılımı üret
  const provComp = {};
  const natCounts = Object.fromEntries(candIds.map((id) => [id, 0]));
  for (const prov of PROVINCES) {
    const comp = composePresRegion(balancedProvMatrix[prov.id], provTb[prov.id], candIds, nonVoterNorm);
    comp.rawPct = composePresRegion(rawProvMatrix[prov.id], provTb[prov.id], candIds, nonVoterNorm).pct;
    provComp[prov.id] = comp;
    for (const cid of candIds) natCounts[cid] += comp.turnout.counts[cid];
  }
  const turnoutSummary = sumPresTurnouts(PROVINCES.map((pr) => provComp[pr.id].turnout));
  const totalValidVotes = turnoutSummary.valid;

  const weightedNational = {};
  for (const cid of candIds) {
    weightedNational[cid] = totalValidVotes > 0 ? (natCounts[cid] / totalValidVotes) * 100 : 100 / candIds.length;
  }
  const nationalTargets = { ...weightedNational };

  const provinceResults = {};
  const provinceWinnersCount = Object.fromEntries(candIds.map((id) => [id, 0]));
  for (const prov of PROVINCES) {
    const comp = provComp[prov.id];
    const finalVotes = comp.pct;
    const rawVotes = comp.rawPct;
    const ranked = candidates
      .map((c) => ({
        id: c.id,
        val: finalVotes[c.id] || 0,
        rawVal: rawVotes[c.id] || 0,
        natVal: nationalTargets[c.id] || 0,
        diffNat: (finalVotes[c.id] || 0) - (nationalTargets[c.id] || 0),
      }))
      .sort((a, b) => b.val - a.val);

    const winnerId = ranked[0]?.id || candIds[0];
    provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;

    provinceResults[prov.id] = {
      province: prov,
      simVotes: finalVotes,
      rawVotes,
      partyPartVotes: balancedProvMatrix[prov.id],
      turnout: comp.turnout,
      ranked,
      winnerId,
      partyProofs: provProofs[prov.id],
    };
  }

  const nationalRanked = candidates
    .map((c) => ({
      id: c.id,
      cand: c,
      targetPct: nationalTargets[c.id] || 0,
      pct: weightedNational[c.id] || 0,
      votes: natCounts[c.id] || 0,
      provinceWins: provinceWinnersCount[c.id] || 0,
      indirectParties: candidateIndirectParties[c.id] || [],
    }))
    .sort((a, b) => b.pct - a.pct);

  const top1 = nationalRanked[0] || null;
  const top2 = nationalRanked[1] || null;
  const firstRoundWinner = totalValidVotes > 0.5 && top1 && top1.pct > 50.0 ? top1 : null;

  // 5) 973 İlçe: parti kısmı il sonucuna IPF ile dengelenir, katılmayanlar sonra eklenir
  const activeCbRules = getActivePresSwingRules(candIds);
  const canApplyCbRules =
    activeCbRules.length > 0 &&
    Boolean(sim.districtDemos) &&
    typeof doesSwingRuleMatchDistrict === 'function' &&
    typeof applySwingRuleDeltasToDistrictRow === 'function' &&
    typeof getDistrictDemographicTierId === 'function';

  const baseDistCompByProv = canApplyCbRules ? {} : null;
  const baseDistRawByProv = canApplyCbRules ? {} : null;
  const districtResultsByProv = {};
  const nationalDistWinners = Object.fromEntries(candIds.map((id) => [id, 0]));
  let totalDistrictsCount = 0;

  if (sim.districtDemos) {
    for (const provKey of Object.keys(sim.districtDemos)) {
      const pid = Number(provKey);
      const dSim = sim.districtDemos[pid];
      const provExt = balancedProvMatrix[pid];
      const provPresVotes = provinceResults[pid]?.simVotes;
      if (!dSim || !provExt || !provPresVotes) continue;

      const districts = dSim.districts || [];
      const isUniformFastPath = Boolean(dSim.isPlaceholder) && (dSim.districtUncertainty || 0) === 0;
      let balancedDistMatrix = {};
      const rawDistMatrix = {};
      const distTb = {};
      let ipfIterations = 0;
      let ipfMaxErrPct = 0;

      for (const dist of districts) {
        distTb[dist.id] = presRegionTurnoutBase(dSim.districtResults?.[dist.id], dist.votes);
      }

      if (isUniformFastPath) {
        for (const dist of districts) {
          rawDistMatrix[dist.id] = { ...provExt };
          balancedDistMatrix[dist.id] = { ...provExt };
        }
      } else {
        for (const dist of districts) {
          const dRes = dSim.districtResults[dist.id];
          const { candTotals } = computeRawPresidentialRegion(
            dRes.preRegionalSimVotes || dRes.simVotes,
            natParty,
            extCands,
            normTransfers,
            partyAssignment,
            false,
            activeParties
          );
          rawDistMatrix[dist.id] = candTotals;
        }
        const distWeightList = districts.map((d) => ({ id: d.id, votes: distTb[d.id].V }));
        const dIpf = applyIPFMatrixForRegions(rawDistMatrix, distWeightList, extIds, provExt, null, 35, 0.002);
        balancedDistMatrix = dIpf.result;
        ipfIterations = dIpf.iterations;
        ipfMaxErrPct = dIpf.maxErrPct;
      }

      const distResults = {};
      const distWinnersCount = Object.fromEntries(candIds.map((id) => [id, 0]));
      const provCountSums = Object.fromEntries(candIds.map((id) => [id, 0]));
      const distTurnouts = [];
      if (canApplyCbRules) {
        baseDistCompByProv[pid] = {};
        baseDistRawByProv[pid] = {};
      }

      for (const dist of districts) {
        const comp = composePresRegion(balancedDistMatrix[dist.id], distTb[dist.id], candIds, nonVoterNorm);
        const rawD = composePresRegion(rawDistMatrix[dist.id], distTb[dist.id], candIds, nonVoterNorm).pct;
        const finalD = comp.pct;
        if (canApplyCbRules) {
          baseDistCompByProv[pid][dist.id] = comp;
          baseDistRawByProv[pid][dist.id] = rawD;
        }
        distTurnouts.push(comp.turnout);
        for (const cid of candIds) provCountSums[cid] += comp.turnout.counts[cid];

        const ranked = candidates
          .map((c) => ({
            id: c.id,
            val: finalD[c.id] || 0,
            rawVal: rawD[c.id] || 0,
            provVal: provPresVotes[c.id] || 0,
            diffProv: (finalD[c.id] || 0) - (provPresVotes[c.id] || 0),
          }))
          .sort((a, b) => b.val - a.val);

        const winId = ranked[0]?.id || candIds[0];
        distWinnersCount[winId] = (distWinnersCount[winId] || 0) + 1;
        nationalDistWinners[winId] = (nationalDistWinners[winId] || 0) + 1;
        totalDistrictsCount += 1;

        distResults[dist.id] = {
          district: dist,
          simVotes: finalD,
          rawVotes: rawD,
          turnout: comp.turnout,
          ranked,
          winnerId: winId,
        };
      }

      const provTurnoutFromDists = sumPresTurnouts(distTurnouts);
      const weightedProvinceCheck = {};
      for (const cid of candIds) {
        weightedProvinceCheck[cid] =
          provTurnoutFromDists.valid > 0 ? (provCountSums[cid] / provTurnoutFromDists.valid) * 100 : 0;
      }

      districtResultsByProv[pid] = {
        provId: pid,
        provName: dSim.provName,
        isPlaceholder: dSim.isPlaceholder,
        viewBox: dSim.viewBox,
        defaultDistrictId: dSim.defaultDistrictId,
        districts,
        districtResults: distResults,
        districtWinnersCount: distWinnersCount,
        totalVotes: provTurnoutFromDists.valid,
        weightedProvinceCheck,
        provTargetVotes: provPresVotes,
        districtUncertainty: dSim.districtUncertainty || 0,
        ipfIterations,
        ipfMaxErrPct,
      };
    }
  }

  // 5B) CB Bölge & Demografi Kuralları: ilçelere uygula -> il ortalaması -> ülke geneli IPF dengelemesi -> ilçe IPF dengelemesi
  let cbSwingSummary = null;
  let finalProvIpfIterations = provIpf.iterations;
  let finalProvIpfMaxErrPct = provIpf.maxErrPct;
  let finalTop1 = top1;
  let finalTop2 = top2;
  let finalFirstRoundWinner = firstRoundWinner;
  let finalNationalRanked = nationalRanked;
  let finalNationalTargets = nationalTargets;

  if (canApplyCbRules) {
    const baseNationalTargets = { ...nationalTargets };
    const ruleStats = Object.fromEntries(activeCbRules.map((r) => [r.id, { affectedDistricts: 0, affectedProvs: new Set() }]));
    const preBalProvMatrix = {};
    const preBalDistMatrixByProv = {};
    const provValidWeightList = [];
    const preBalNatSums = Object.fromEntries(candIds.map((id) => [id, 0]));
    let totalPreBalValid = 0;
    let affectedDistricts = 0;
    let affectedProvinces = 0;

    for (const prov of PROVINCES) {
      const pid = prov.id;
      const pRes = provinceResults[pid];
      const dDemo = districtResultsByProv[pid];
      const compMap = baseDistCompByProv[pid];
      const baseProvPct = pRes ? pRes.simVotes : {};
      const provValid = Math.max(1, Number(pRes?.turnout?.valid) || Number(prov.votes) || 1);
      let provTouched = false;

      if (dDemo && Array.isArray(dDemo.districts) && compMap) {
        const distMatrix = {};
        const distWeightedSums = Object.fromEntries(candIds.map((id) => [id, 0]));
        let distValidSum = 0;

        for (const dist of dDemo.districts) {
          const dComp = compMap[dist.id];
          if (!dComp) continue;
          const dv = Math.max(1, Number(dComp.turnout?.valid) || Number(dist.votes) || 1);
          const row = { ...dComp.pct };
          const tierId = getDistrictDemographicTierId(dist);
          const candDeltas = {};
          let hasDelta = false;
          for (const rule of activeCbRules) {
            if (!doesSwingRuleMatchDistrict(rule, prov, dist, tierId)) continue;
            candDeltas[rule.candidateId] = (candDeltas[rule.candidateId] || 0) + rule.delta;
            hasDelta = true;
            if (ruleStats[rule.id]) {
              ruleStats[rule.id].affectedDistricts += 1;
              ruleStats[rule.id].affectedProvs.add(pid);
            }
          }
          if (hasDelta && applySwingRuleDeltasToDistrictRow(row, candIds, candDeltas)) {
            affectedDistricts += 1;
            provTouched = true;
          }
          distMatrix[dist.id] = row;
          distValidSum += dv;
          for (const cid of candIds) {
            distWeightedSums[cid] += ((row[cid] || 0) / 100) * dv;
          }
        }

        preBalDistMatrixByProv[pid] = distMatrix;
        const provRawRow = {};
        if (distValidSum > 1e-9) {
          for (const cid of candIds) provRawRow[cid] = (distWeightedSums[cid] / distValidSum) * 100;
        } else {
          for (const cid of candIds) provRawRow[cid] = baseProvPct[cid] || 0;
        }
        preBalProvMatrix[pid] = provRawRow;
      } else {
        preBalProvMatrix[pid] = { ...baseProvPct };
      }

      provValidWeightList.push({ id: pid, votes: provValid });
      totalPreBalValid += provValid;
      for (const cid of candIds) {
        preBalNatSums[cid] += ((preBalProvMatrix[pid][cid] || 0) / 100) * provValid;
      }
      if (provTouched) affectedProvinces += 1;
    }

    if (affectedDistricts > 0) {
      const preBalanceNationalByCand = Object.fromEntries(
        candIds.map((id) => [id, totalPreBalValid > 0 ? (preBalNatSums[id] / totalPreBalValid) * 100 : 0])
      );
      const useIpf = typeof state === 'undefined' || state.ipfEnabled !== false;
      let balancedCbProvMatrix = preBalProvMatrix;
      if (useIpf) {
        const cbProvIpf = applyIPFMatrixForRegions(
          preBalProvMatrix,
          provValidWeightList,
          candIds,
          baseNationalTargets,
          null,
          45,
          0.001
        );
        balancedCbProvMatrix = cbProvIpf.result;
        finalProvIpfIterations = Math.max(finalProvIpfIterations, cbProvIpf.iterations);
        finalProvIpfMaxErrPct = Math.max(finalProvIpfMaxErrPct, cbProvIpf.maxErrPct);
      }

      // İl sonuçlarını ve oy sayılarını güncelle (ulusal toplamları yeniden hesapla)
      for (const cid of candIds) {
        natCounts[cid] = 0;
        provinceWinnersCount[cid] = 0;
        nationalDistWinners[cid] = 0;
      }
      for (const prov of PROVINCES) {
        const pid = prov.id;
        const pRes = provinceResults[pid];
        if (!pRes) continue;
        const finalVotes = balancedCbProvMatrix[pid] || pRes.simVotes;
        const preBalVotes = preBalProvMatrix[pid] || finalVotes;
        const pValid = Math.max(0, Number(pRes.turnout?.valid) || 0);
        const updatedCounts = {};
        for (const cid of candIds) {
          const cVal = pValid * ((finalVotes[cid] || 0) / 100);
          updatedCounts[cid] = cVal;
          natCounts[cid] += cVal;
        }
        pRes.turnout.counts = updatedCounts;
        pRes.simVotes = finalVotes;
        pRes.rawVotes = preBalVotes;
      }

      for (const cid of candIds) {
        weightedNational[cid] = totalValidVotes > 0 ? (natCounts[cid] / totalValidVotes) * 100 : 100 / candIds.length;
      }
      finalNationalTargets = { ...weightedNational };

      for (const prov of PROVINCES) {
        const pid = prov.id;
        const pRes = provinceResults[pid];
        if (!pRes) continue;
        const ranked = candidates
          .map((c) => ({
            id: c.id,
            val: pRes.simVotes[c.id] || 0,
            rawVal: pRes.rawVotes[c.id] || 0,
            natVal: finalNationalTargets[c.id] || 0,
            diffNat: (pRes.simVotes[c.id] || 0) - (finalNationalTargets[c.id] || 0),
          }))
          .sort((a, b) => b.val - a.val);
        const winnerId = ranked[0]?.id || candIds[0];
        pRes.ranked = ranked;
        pRes.winnerId = winnerId;
        provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;
      }

      // İlçeleri her ilin dengelenmiş CB sonucuna IPF ile kilitle ve oy sayılarını güncelle
      for (const provKey of Object.keys(districtResultsByProv)) {
        const pid = Number(provKey);
        const dDemo = districtResultsByProv[pid];
        const pRes = provinceResults[pid];
        const distMatrix = preBalDistMatrixByProv[pid];
        const compMap = baseDistCompByProv[pid];
        if (!dDemo || !pRes || !distMatrix || !compMap) continue;

        const districts = dDemo.districts || [];
        const distWeightList = districts.map((d) => ({
          id: d.id,
          votes: Math.max(1, Number(compMap[d.id]?.turnout?.valid) || Number(d.votes) || 1),
        }));
        const dIpf = applyIPFMatrixForRegions(distMatrix, distWeightList, candIds, pRes.simVotes, null, 35, 0.002);
        const balancedDist = dIpf.result;

        const distWinnersCount = Object.fromEntries(candIds.map((id) => [id, 0]));
        const provCountSums = Object.fromEntries(candIds.map((id) => [id, 0]));
        let totalDValid = 0;

        for (const dist of districts) {
          const dRes = dDemo.districtResults?.[dist.id];
          if (!dRes) continue;
          const finalD = balancedDist[dist.id] || distMatrix[dist.id] || dRes.simVotes;
          const rawD = distMatrix[dist.id] || dRes.rawVotes;
          const dValid = Math.max(0, Number(dRes.turnout?.valid) || 0);
          totalDValid += dValid;
          const updatedDCounts = {};
          for (const cid of candIds) {
            const cVal = dValid * ((finalD[cid] || 0) / 100);
            updatedDCounts[cid] = cVal;
            provCountSums[cid] += cVal;
          }
          dRes.turnout.counts = updatedDCounts;
          dRes.simVotes = finalD;
          dRes.rawVotes = rawD;
          const ranked = candidates
            .map((c) => ({
              id: c.id,
              val: finalD[c.id] || 0,
              rawVal: rawD[c.id] || 0,
              provVal: pRes.simVotes[c.id] || 0,
              diffProv: (finalD[c.id] || 0) - (pRes.simVotes[c.id] || 0),
            }))
            .sort((a, b) => b.val - a.val);
          const winId = ranked[0]?.id || candIds[0];
          dRes.ranked = ranked;
          dRes.winnerId = winId;
          distWinnersCount[winId] = (distWinnersCount[winId] || 0) + 1;
          nationalDistWinners[winId] = (nationalDistWinners[winId] || 0) + 1;
        }

        dDemo.districtWinnersCount = distWinnersCount;
        dDemo.provTargetVotes = pRes.simVotes;
        dDemo.ipfIterations = Math.max(dDemo.ipfIterations || 0, dIpf.iterations);
        dDemo.ipfMaxErrPct = Math.max(dDemo.ipfMaxErrPct || 0, dIpf.maxErrPct);
        const wCheck = {};
        for (const cid of candIds) {
          wCheck[cid] = totalDValid > 0 ? (provCountSums[cid] / totalDValid) * 100 : 0;
        }
        dDemo.weightedProvinceCheck = wCheck;
      }

      finalNationalRanked = candidates
        .map((c) => ({
          id: c.id,
          cand: c,
          targetPct: finalNationalTargets[c.id] || 0,
          pct: weightedNational[c.id] || 0,
          votes: natCounts[c.id] || 0,
          provinceWins: provinceWinnersCount[c.id] || 0,
          indirectParties: candidateIndirectParties[c.id] || [],
        }))
        .sort((a, b) => b.pct - a.pct);
      finalTop1 = finalNationalRanked[0] || null;
      finalTop2 = finalNationalRanked[1] || null;
      finalFirstRoundWinner = totalValidVotes > 0.5 && finalTop1 && finalTop1.pct > 50.0 ? finalTop1 : null;

      cbSwingSummary = {
        active: true,
        balancedAfterRules: useIpf,
        ruleCount: activeCbRules.length,
        affectedProvinces,
        affectedDistricts,
        byCand: candIds.map((cid) => ({
          candId: cid,
          prePct: baseNationalTargets[cid] || 0,
          preBalancePct: preBalanceNationalByCand[cid] || 0,
          postPct: weightedNational[cid] || 0,
          preBalanceDeltaPct: (preBalanceNationalByCand[cid] || 0) - (baseNationalTargets[cid] || 0),
          deltaPct: (weightedNational[cid] || 0) - (baseNationalTargets[cid] || 0),
        })),
        byRule: activeCbRules.map((r) => ({
          id: r.id,
          kind: 'cb',
          candidateId: r.candidateId,
          delta: r.delta,
          affectedDistricts: ruleStats[r.id]?.affectedDistricts || 0,
          affectedProvinces: ruleStats[r.id]?.affectedProvs?.size || 0,
        })),
      };
    }
  }

  attachPresidentialRegions(provinceResults, districtResultsByProv, candidates, finalNationalTargets);

  const presResult = {
    isRunoff: false,
    candidates,
    candIds,
    candById,
    normTransfers,
    transferRowSums,
    nonVoterNorm,
    nonVoterRowSum,
    partyTargets,
    partyAssignment,
    candidateIndirectParties,
    directByParty,
    nationalTargets: finalNationalTargets,
    nationalBreakdownByCand,
    weightedNational,
    nationalRanked: finalNationalRanked,
    top1: finalTop1,
    top2: finalTop2,
    firstRoundWinner: finalFirstRoundWinner,
    totalValidVotes,
    turnoutSummary,
    provinceResults,
    provinceWinnersCount,
    provIpfIterations: finalProvIpfIterations,
    provIpfMaxErrPct: finalProvIpfMaxErrPct,
    swingStudioSummary: cbSwingSummary,
    districtDemos: districtResultsByProv,
    districtSummary: {
      totalDistricts: totalDistrictsCount,
      winnersCount: nationalDistWinners,
      realDataProvinces: sim.districtSummary?.realDataProvinces || 2,
      placeholderProvinces: sim.districtSummary?.placeholderProvinces || 79,
    },
    elapsedMs: performance.now() - t0,
  };
  presResult.runoff = computePresidentialRunoff(presResult);
  return presResult;
}


/*************************************************************************
 * 6D. CUMHURBAŞKANLIĞI 2. TUR HESAPLAMA MOTORU (OY SAYISI ÜZERİNDEN)
 * - İlk turdaki 1. ve 2. adayı kapsar (1. turda %50 geçilse dahi hesaplanır)
 * - Her 1. tur adayının seçmeni ve 1. tura katılmayanlar (sandığa gitmeyen
 *   seçmen + 1. turda Hiçbiri diyenler) A / B / Hiçbiri olarak dağıtılır.
 * - Satır payı iki parçada saklanır: Hiçbiri yüzdesi ve kalan oyların
 *   finalistler arasındaki bölüşümü (kanonik ilk finaliste giden %).
 *************************************************************************/
function getRunoffCanonicalPair(idA, idB) {
  const sorted = [String(idA), String(idB)].sort();
  return {
    pairKey: `${sorted[0]}__${sorted[1]}`,
    firstId: sorted[0],
    secondId: sorted[1],
  };
}

/** Satırın (Hiçbiri hariç) katılan kısmının A finalistine giden yüzdesi. */
function getRunoffShareToFinalistA(candId, finalistAId, finalistBId) {
  const { pairKey, firstId } = getRunoffCanonicalPair(finalistAId, finalistBId);
  const store = state.presRunoffShares?.[pairKey];
  let pctToFirst;
  if (store && store[candId] !== undefined && Number.isFinite(Number(store[candId]))) {
    pctToFirst = Math.max(0, Math.min(100, Number(store[candId])));
  } else if (candId === firstId) {
    pctToFirst = 100;
  } else if (candId === finalistAId || candId === finalistBId) {
    pctToFirst = 0;
  } else {
    pctToFirst = 50;
  }
  return finalistAId === firstId ? pctToFirst : 100 - pctToFirst;
}

/** Satırın 2. turda Hiçbiri (sandığa gitmeme) yüzdesi. */
function getRunoffNoneShare(rowId, finalistAId, finalistBId) {
  const { pairKey } = getRunoffCanonicalPair(finalistAId, finalistBId);
  const store = state.presRunoffNone?.[pairKey];
  if (store && store[rowId] !== undefined && Number.isFinite(Number(store[rowId]))) {
    return Math.max(0, Math.min(100, Number(store[rowId])));
  }
  return rowId === PRES_NONPART_ID ? 100 : 0;
}

function computePresidentialRunoff(presSim) {
  if (!presSim || !presSim.nationalRanked || presSim.nationalRanked.length < 2) {
    return null;
  }

  const top1 = presSim.nationalRanked[0];
  const top2 = presSim.nationalRanked[1];
  const candA = top1.cand;
  const candB = top2.cand;
  const idA = candA.id;
  const idB = candB.id;
  const { pairKey } = getRunoffCanonicalPair(idA, idB);

  const finalists = [candA, candB];
  const candIds = [idA, idB];
  const candById = { [idA]: candA, [idB]: candB };
  const nonPartCand = { id: PRES_NONPART_ID, name: '1. Tura Katılmayanlar', color: PRES_NONE_COLOR, directPartyId: null };

  // Satır payları (A / B / Hiçbiri, satırın tamamına göre %)
  const rowIds = presSim.nationalRanked.map((it) => it.id).concat([PRES_NONPART_ID]);
  const shareToA = {};
  const shareToB = {};
  const shareNone = {};
  const splitA = {};
  for (const rid of rowIds) {
    const split = getRunoffShareToFinalistA(rid, idA, idB);
    const n = getRunoffNoneShare(rid, idA, idB);
    splitA[rid] = split;
    shareNone[rid] = n;
    shareToA[rid] = ((100 - n) * split) / 100;
    shareToB[rid] = ((100 - n) * (100 - split)) / 100;
  }

  const r1CandIds = presSim.candIds || presSim.nationalRanked.map((it) => it.id);
  const extIds = [idA, idB, PRES_NONE_ID];

  const extractRowVotes = (t1) => {
    const rowVotes = {};
    for (const cid of r1CandIds) rowVotes[cid] = Math.max(0, Number(t1?.counts?.[cid]) || 0);
    rowVotes[PRES_NONPART_ID] = Math.max(0, (Number(t1?.electorate) || 0) - (Number(t1?.used) || 0));
    return rowVotes;
  };

  // Ülke geneli 1. tur satır oyları ve 2. tur hedef oranları (düz tablo üzerinden; 81 il toplamı)
  const natRowVotes = Object.fromEntries(rowIds.map((rid) => [rid, 0]));
  for (const prov of PROVINCES) {
    const t1 = presSim.provinceResults[prov.id]?.turnout;
    if (!t1) continue;
    const rv = extractRowVotes(t1);
    for (const rid of rowIds) natRowVotes[rid] += rv[rid] || 0;
  }
  const natElectorate = Math.max(
    0,
    rowIds.reduce((acc, rid) => acc + (natRowVotes[rid] || 0), 0)
  );
  const natRowPct = {};
  for (const rid of rowIds) {
    natRowPct[rid] = natElectorate > 1e-9 ? (natRowVotes[rid] / natElectorate) * 100 : 0;
  }
  const natRowPts = Object.fromEntries(rowIds.map((rid) => [rid, { votes: 0, a: 0, b: 0, none: 0 }]));
  let natTargetA = 0;
  let natTargetB = 0;
  let natTargetNone = 0;
  for (const rid of rowIds) {
    const v = natRowVotes[rid] || 0;
    const a = (v * shareToA[rid]) / 100;
    const b = (v * shareToB[rid]) / 100;
    const none = Math.max(0, v - a - b);
    natRowPts[rid] = { votes: v, a, b, none };
    natTargetA += a;
    natTargetB += b;
    natTargetNone += none;
  }
  const natTargetPct = {
    [idA]: natElectorate > 1e-9 ? (natTargetA / natElectorate) * 100 : 50,
    [idB]: natElectorate > 1e-9 ? (natTargetB / natElectorate) * 100 : 50,
    [PRES_NONE_ID]: natElectorate > 1e-9 ? (natTargetNone / natElectorate) * 100 : 0,
  };

  /**
   * 1. turdaki ağırlıklı bölge hesabının 2. tur karşılığı:
   * - Finalistlerin yerel göreli gücü: k_A = (loc_A / N_A), k_B = (loc_B / N_B)
   * - Katılan kısım (100 - shareNone) finalistler arasında (k_A * splitA) vs (k_B * splitB) oranıyla dağılır
   *   (finalistlerin kendi satırlarında 1. turdaki k_hedef * w / (k_hedef * w + k_kaynak * (100 - w)) formülüyle birebir aynıdır).
   * - Ana finalist için %10 minimum taban koruması uygulanır.
   */
  const computeRawRunoffRegion = (t1, includeProof = false) => {
    const rowVotes = extractRowVotes(t1);
    const elec = Math.max(
      0,
      rowIds.reduce((acc, rid) => acc + (rowVotes[rid] || 0), 0)
    );
    const locRowPct = {};
    for (const rid of rowIds) {
      locRowPct[rid] = elec > 1e-9 ? (rowVotes[rid] / elec) * 100 : 0;
    }
    const kA = natRowPct[idA] > 1e-9 ? locRowPct[idA] / natRowPct[idA] : 1;
    const kB = natRowPct[idB] > 1e-9 ? locRowPct[idB] / natRowPct[idB] : 1;

    let A = 0;
    let B = 0;
    let noneVotes = 0;
    const rowPts = includeProof ? {} : null;

    for (const rid of rowIds) {
      const v = rowVotes[rid] || 0;
      const sNone = shareNone[rid];
      const participating = Math.max(0, 100 - sNone);
      let sA = 0;
      let sB = 0;

      if (participating > 1e-9) {
        const wA = shareToA[rid];
        const wB = shareToB[rid];
        if (wA <= 1e-9) {
          sA = 0;
          sB = participating;
        } else if (wB <= 1e-9) {
          sA = participating;
          sB = 0;
        } else {
          const aScore = kA * wA;
          const bScore = kB * wB;
          sA = aScore + bScore > 1e-12 ? participating * (aScore / (aScore + bScore)) : wA;
          sB = participating - sA;

          // Ana finalist için minimum %10 taban koruması
          if (wA >= wB) {
            const minHome = wA / 10;
            if (sA < minHome) {
              sA = minHome;
              sB = Math.max(0, participating - minHome);
            }
          } else {
            const minHome = wB / 10;
            if (sB < minHome) {
              sB = minHome;
              sA = Math.max(0, participating - minHome);
            }
          }
        }
      }

      const a = (v * sA) / 100;
      const b = (v * sB) / 100;
      const n = Math.max(0, v - a - b);
      A += a;
      B += b;
      noneVotes += n;
      if (includeProof) {
        rowPts[rid] = { votes: v, a, b, none: n, shareA: sA, shareB: sB, shareNone: sNone };
      }
    }

    const extPct = {
      [idA]: elec > 1e-9 ? (A / elec) * 100 : natTargetPct[idA],
      [idB]: elec > 1e-9 ? (B / elec) * 100 : natTargetPct[idB],
      [PRES_NONE_ID]: elec > 1e-9 ? (noneVotes / elec) * 100 : natTargetPct[PRES_NONE_ID],
    };
    return { extPct, rowPts, electorate: elec };
  };

  const composeR2FromExt = (extPct, t1) => {
    if (!t1 || !extPct) return null;
    const elec = Math.max(0, Number(t1.electorate) || 0);
    const A = (elec * Math.max(0, extPct[idA] || 0)) / 100;
    const B = (elec * Math.max(0, extPct[idB] || 0)) / 100;
    const valid = A + B;
    const vr = t1.vr || 1;
    let used = valid / vr;
    if (elec > 0) used = Math.min(elec, used);
    const valA = valid > 1e-9 ? (A / valid) * 100 : 50;
    const r1NonPart = Math.max(0, elec - (Number(t1.used) || 0));
    const nonPartNone = (r1NonPart * shareNone[PRES_NONPART_ID]) / 100;
    return {
      valA,
      valB: 100 - valA,
      turnout: {
        electorate: elec,
        valid,
        used,
        invalid: Math.max(0, used - valid),
        turnout: elec > 0 ? (used / elec) * 100 : null,
        mvValid: t1.mvValid,
        mvUsed: t1.mvUsed,
        mvTurnout: t1.mvTurnout,
        r1Turnout: t1.turnout,
        r1Used: t1.used,
        r1Valid: t1.valid,
        nonVoterPool: r1NonPart,
        nonVoterJoined: Math.max(0, r1NonPart - nonPartNone),
        noneTotal: Math.max(0, elec - used),
        vr,
        counts: { [idA]: A, [idB]: B },
      },
    };
  };

  // 81 İl ham ağırlıklı 2. Tur sonuçları -> ülke hedefine IPF ile dengele
  const rawProvMatrix = {};
  const provProofs = {};
  const provWeightList = [];
  for (const prov of PROVINCES) {
    const r1Prov = presSim.provinceResults[prov.id];
    const t1 = r1Prov?.turnout;
    if (!t1) continue;
    const raw = computeRawRunoffRegion(t1, true);
    rawProvMatrix[prov.id] = raw.extPct;
    provProofs[prov.id] = raw.rowPts;
    provWeightList.push({ id: prov.id, votes: raw.electorate });
  }
  const provIpf = applyIPFMatrixForRegions(rawProvMatrix, provWeightList, extIds, natTargetPct, null, 45, 0.001);
  const balancedProvMatrix = provIpf.result;

  const provinceResults = {};
  const provinceWinnersCount = { [idA]: 0, [idB]: 0 };
  const provComps = {};
  const provRawComps = {};
  let natA = 0;
  let natB = 0;
  for (const prov of PROVINCES) {
    const r1Prov = presSim.provinceResults[prov.id];
    const t1 = r1Prov?.turnout;
    if (!t1 || !balancedProvMatrix[prov.id]) continue;
    const comp = composeR2FromExt(balancedProvMatrix[prov.id], t1);
    const rawComp = composeR2FromExt(rawProvMatrix[prov.id], t1);
    if (!comp) continue;
    provComps[prov.id] = comp;
    provRawComps[prov.id] = rawComp || comp;
    natA += comp.turnout.counts[idA];
    natB += comp.turnout.counts[idB];
  }
  const natValid = natA + natB;
  const natPctA = natValid > 1e-9 ? (natA / natValid) * 100 : 50;
  const natPctB = 100 - natPctA;
  const nationalTargets = { [idA]: natPctA, [idB]: natPctB };
  const weightedNational = { ...nationalTargets };

  for (const prov of PROVINCES) {
    const r1Prov = presSim.provinceResults[prov.id];
    const comp = provComps[prov.id];
    const rawComp = provRawComps[prov.id];
    const pProof = provProofs[prov.id];
    if (!comp || !pProof) continue;
    const simVotes = { [idA]: comp.valA, [idB]: comp.valB };
    const rawVotes = { [idA]: rawComp.valA, [idB]: rawComp.valB };
    const provTransfers = rowIds.map((rid) => ({
      id: rid,
      cand: rid === PRES_NONPART_ID ? nonPartCand : presSim.candById[rid],
      r1Val: rid === PRES_NONPART_ID ? null : r1Prov.simVotes[rid] || 0,
      r1Votes: pProof[rid].votes,
      shareA: pProof[rid].shareA,
      shareB: pProof[rid].shareB,
      shareNone: pProof[rid].shareNone,
      ptsToA: pProof[rid].a,
      ptsToB: pProof[rid].b,
      isFinalist: rid === idA || rid === idB,
      isNonPart: rid === PRES_NONPART_ID,
    }));

    const ranked = [
      { id: idA, val: comp.valA, rawVal: rawVotes[idA], natVal: natPctA, diffNat: comp.valA - natPctA },
      { id: idB, val: comp.valB, rawVal: rawVotes[idB], natVal: natPctB, diffNat: comp.valB - natPctB },
    ].sort((a, b) => b.val - a.val);

    const winnerId = ranked[0].id;
    provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;

    provinceResults[prov.id] = {
      province: prov,
      simVotes,
      rawVotes,
      extVotes: balancedProvMatrix[prov.id],
      turnout: comp.turnout,
      ranked,
      winnerId,
      runoffTransfers: provTransfers,
    };
  }

  const turnoutSummary = sumPresTurnouts(PROVINCES.map((pr) => provinceResults[pr.id]?.turnout));
  turnoutSummary.r1Turnout = presSim.turnoutSummary?.turnout ?? null;
  const totalValidVotes = turnoutSummary.valid;

  // 973 İlçe ham ağırlıklı 2. Tur sonuçları -> il 2. tur hedefine IPF ile dengele
  const districtDemos = {};
  const nationalDistWinners = { [idA]: 0, [idB]: 0 };
  let totalDistrictsCount = 0;

  if (presSim.districtDemos) {
    for (const pk of Object.keys(presSim.districtDemos)) {
      const pid = Number(pk);
      const r1DistSim = presSim.districtDemos[pid];
      const provR2Votes = provinceResults[pid]?.simVotes;
      const provExt = balancedProvMatrix[pid];
      if (!r1DistSim || !provR2Votes || !provExt) continue;

      const districts = r1DistSim.districts || [];
      const isUniformFastPath = Boolean(r1DistSim.isPlaceholder) && (r1DistSim.districtUncertainty || 0) === 0;
      const rawDistMatrix = {};
      let balancedDistMatrix = {};
      let ipfIterations = 0;
      let ipfMaxErrPct = 0;

      if (isUniformFastPath) {
        for (const dist of districts) {
          rawDistMatrix[dist.id] = { ...provExt };
          balancedDistMatrix[dist.id] = { ...provExt };
        }
      } else {
        const distWeightList = [];
        for (const dist of districts) {
          const r1Dist = r1DistSim.districtResults?.[dist.id];
          if (!r1Dist?.turnout) continue;
          const raw = computeRawRunoffRegion(r1Dist.turnout, false);
          rawDistMatrix[dist.id] = raw.extPct;
          distWeightList.push({ id: dist.id, votes: raw.electorate });
        }
        const dIpf = applyIPFMatrixForRegions(rawDistMatrix, distWeightList, extIds, provExt, null, 35, 0.002);
        balancedDistMatrix = dIpf.result;
        ipfIterations = dIpf.iterations;
        ipfMaxErrPct = dIpf.maxErrPct;
      }

      const distResults = {};
      const distWinnersCount = { [idA]: 0, [idB]: 0 };
      let sumA = 0;
      let sumB = 0;

      for (const dist of districts) {
        const r1Dist = r1DistSim.districtResults?.[dist.id];
        if (!r1Dist?.turnout || !balancedDistMatrix[dist.id]) continue;
        const comp = composeR2FromExt(balancedDistMatrix[dist.id], r1Dist.turnout);
        const rawComp = composeR2FromExt(rawDistMatrix[dist.id], r1Dist.turnout) || comp;
        if (!comp) continue;
        sumA += comp.turnout.counts[idA];
        sumB += comp.turnout.counts[idB];
        const simVotes = { [idA]: comp.valA, [idB]: comp.valB };
        const rawVotes = { [idA]: rawComp.valA, [idB]: rawComp.valB };

        const ranked = [
          { id: idA, val: comp.valA, rawVal: rawVotes[idA], provVal: provR2Votes[idA], diffProv: comp.valA - provR2Votes[idA] },
          { id: idB, val: comp.valB, rawVal: rawVotes[idB], provVal: provR2Votes[idB], diffProv: comp.valB - provR2Votes[idB] },
        ].sort((a, b) => b.val - a.val);

        const winId = ranked[0].id;
        distWinnersCount[winId] = (distWinnersCount[winId] || 0) + 1;
        nationalDistWinners[winId] = (nationalDistWinners[winId] || 0) + 1;
        totalDistrictsCount += 1;

        distResults[dist.id] = {
          district: dist,
          simVotes,
          rawVotes,
          turnout: comp.turnout,
          ranked,
          winnerId: winId,
        };
      }

      const dTot = sumA + sumB;
      const weightedProvinceCheck = {
        [idA]: dTot > 0 ? (sumA / dTot) * 100 : provR2Votes[idA],
        [idB]: dTot > 0 ? (sumB / dTot) * 100 : provR2Votes[idB],
      };

      districtDemos[pid] = {
        provId: pid,
        provName: r1DistSim.provName,
        isPlaceholder: r1DistSim.isPlaceholder,
        viewBox: r1DistSim.viewBox,
        defaultDistrictId: r1DistSim.defaultDistrictId,
        districts: r1DistSim.districts,
        districtResults: distResults,
        districtWinnersCount: distWinnersCount,
        totalVotes: dTot,
        weightedProvinceCheck,
        provTargetVotes: provR2Votes,
        districtUncertainty: r1DistSim.districtUncertainty || 0,
        ipfIterations,
        ipfMaxErrPct,
        isRunoff: true,
      };
    }
  }

  // Ülke geneli satır listesi (2. tur dağıtım paneli)
  const r1Valid = presSim.totalValidVotes || 0;
  const transfersList = rowIds.map((rid) => {
    const isNonPart = rid === PRES_NONPART_ID;
    const item = isNonPart ? null : presSim.nationalRanked.find((it) => it.id === rid);
    const pts = natRowPts[rid];
    return {
      id: rid,
      cand: isNonPart ? nonPartCand : item.cand,
      r1Pct: isNonPart ? null : item.pct || 0,
      r1Votes: pts.votes,
      isFinalist: rid === idA || rid === idB,
      isNonPart,
      finalistSlot: rid === idA ? 1 : rid === idB ? 2 : 0,
      shareA: shareToA[rid],
      shareB: shareToB[rid],
      shareNone: shareNone[rid],
      splitA: splitA[rid],
      votesToA: pts.a,
      votesToB: pts.b,
      votesToNone: pts.none,
      ptsToA: r1Valid > 0 ? (pts.a / r1Valid) * 100 : 0,
      ptsToB: r1Valid > 0 ? (pts.b / r1Valid) * 100 : 0,
    };
  });

  const finalistEntryA = {
    id: idA,
    cand: candA,
    pct: weightedNational[idA],
    targetPct: natPctA,
    votes: natA,
    r1Pct: top1.pct,
    gain: weightedNational[idA] - top1.pct,
    provinceWins: provinceWinnersCount[idA] || 0,
    districtWins: nationalDistWinners[idA] || 0,
  };
  const finalistEntryB = {
    id: idB,
    cand: candB,
    pct: weightedNational[idB],
    targetPct: natPctB,
    votes: natB,
    r1Pct: top2.pct,
    gain: weightedNational[idB] - top2.pct,
    provinceWins: provinceWinnersCount[idB] || 0,
    districtWins: nationalDistWinners[idB] || 0,
  };

  const nationalRanked = [finalistEntryA, finalistEntryB].sort((a, b) => b.pct - a.pct);
  const r2Winner = nationalRanked[0];
  const r2RunnerUp = nationalRanked[1];
  const wonInFirstRound = Boolean(presSim.firstRoundWinner);
  const decidedRound = wonInFirstRound ? 1 : 2;
  const overallWinner = wonInFirstRound ? presSim.firstRoundWinner : r2Winner;

  attachPresidentialRegions(provinceResults, districtDemos, finalists, nationalTargets);

  return {
    isRunoff: true,
    pairKey,
    finalistA: finalistEntryA,
    finalistB: finalistEntryB,
    candidates: finalists,
    candIds,
    candById,
    shareToA,
    shareToB,
    shareNone,
    transfersList,
    nationalTargets,
    weightedNational,
    nationalRanked,
    top1: r2Winner,
    top2: r2RunnerUp,
    winner: r2Winner,
    runnerUp: r2RunnerUp,
    firstRoundWinner: presSim.firstRoundWinner,
    wonInFirstRound,
    decidedRound,
    overallWinner,
    totalValidVotes,
    turnoutSummary,
    provinceResults,
    provinceWinnersCount,
    provIpfIterations: provIpf.iterations,
    provIpfMaxErrPct: provIpf.maxErrPct,
    districtDemos,
    districtSummary: {
      totalDistricts: totalDistrictsCount,
      winnersCount: nationalDistWinners,
      realDataProvinces: presSim.districtSummary?.realDataProvinces || 2,
      placeholderProvinces: presSim.districtSummary?.placeholderProvinces || 79,
    },
  };
}

function getActivePresData() {
  if (!state.presSim) return null;
  if (state.presRoundView === 2 && state.presSim.runoff) {
    return state.presSim.runoff;
  }
  return state.presSim;
}

/**
 * Çoklu seçim bölgeli illerde (İstanbul, Ankara, İzmir, Bursa) her seçim bölgesinin
 * CB oy oranlarını o bölgedeki ilçelerin CB sonuçlarından (oy ağırlıklı) hesaplar.
 */
function attachPresidentialRegions(provinceResults, districtDemos, candidates, nationalTargets) {
  if (typeof getProvinceElectoralRegions !== 'function') return;
  for (const prov of PROVINCES) {
    const regConfigs = getProvinceElectoralRegions(prov.id);
    const pRes = provinceResults[prov.id];
    const pDist = districtDemos?.[prov.id];
    if (!regConfigs || !pRes || !pDist) continue;

    const regionList = [];
    for (const reg of regConfigs) {
      const sums = Object.fromEntries(candidates.map((c) => [c.id, 0]));
      let totalV = 0;
      const regTurnouts = [];
      for (const did of reg.districtIds) {
        const dRes = pDist.districtResults?.[did];
        if (!dRes) continue;
        const v = dRes.turnout ? Math.max(0, Number(dRes.turnout.valid) || 0) : Math.max(0, Number(dRes.district?.votes) || 0);
        totalV += v;
        if (dRes.turnout) regTurnouts.push(dRes.turnout);
        for (const c of candidates) {
          sums[c.id] += ((dRes.simVotes[c.id] || 0) / 100) * v;
        }
      }
      const simVotes = {};
      for (const c of candidates) {
        simVotes[c.id] = totalV > 0 ? (sums[c.id] / totalV) * 100 : (pRes.simVotes[c.id] || 0);
      }
      const ranked = candidates
        .map((c) => ({
          id: c.id,
          val: simVotes[c.id] || 0,
          provVal: pRes.simVotes[c.id] || 0,
          natVal: nationalTargets[c.id] || 0,
          diffProv: (simVotes[c.id] || 0) - (pRes.simVotes[c.id] || 0),
          diffNat: (simVotes[c.id] || 0) - (nationalTargets[c.id] || 0),
        }))
        .sort((a, b) => b.val - a.val);

      regionList.push({
        id: reg.id,
        provId: prov.id,
        regionNo: reg.regionNo,
        name: reg.name,
        shortName: reg.shortName,
        mv: reg.mv,
        votes: totalV || Math.round(prov.votes * (reg.mv / Math.max(1, prov.mv))),
        districtIds: reg.districtIds,
        simVotes,
        turnout: regTurnouts.length ? sumPresTurnouts(regTurnouts) : null,
        ranked,
        winnerId: ranked[0]?.id || candidates[0].id,
      });
    }
    pRes.regions = regionList;
    pRes.regionById = Object.fromEntries(regionList.map((r) => [r.id, r]));
  }
}
