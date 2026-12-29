'use strict';

/*************************************************************************
 * MONTE CARLO HAZIRLIK MODÜLÜ (mc-setup.js)
 * Mevcut simülasyon ayarlarından salt-okunur, worker'a aktarılabilir
 * statik kurulum (turnout, taban birleştirme, ortak liste, seçim çevresi,
 * CB transfer matrisi) üretir.
 *************************************************************************/

function clonePlainJson(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function captureMcStateSnapshot() {
  return {
    activePartyIds: clonePlainJson(state.activePartyIds),
    customParties: clonePlainJson(state.customParties),
    targetVotes: clonePlainJson(state.targetVotes),
    baseMerges: clonePlainJson(state.baseMerges),
    regionalBaseMerges: clonePlainJson(state.regionalBaseMerges),
    nationalJointLists: clonePlainJson(state.nationalJointLists),
    regionalJointLists: clonePlainJson(state.regionalJointLists),
    seatSystem: state.seatSystem,
    thresholdEnabled: Boolean(state.thresholdEnabled),
    thresholdPct: Number(state.thresholdPct),
    turnoutParty: clonePlainJson(state.turnoutParty),
    turnoutNonVoters: Number(state.turnoutNonVoters) || 0,
    alliances: clonePlainJson(state.alliances),
    allianceMode: state.allianceMode,
    voteLayers: clonePlainJson(state.voteLayers),
    uncertaintyNational: Number(state.mcUncertaintyNational) || 0,
    uncertaintyProvince: Number(state.mcUncertaintyProvince) || 0,
    uncertaintyDistrict: Number(state.mcUncertaintyDistrict) || 0,
    ipfEnabled: Boolean(state.mcIpfEnabled),
    presCandidates: clonePlainJson(state.presCandidates),
    presTransfers: clonePlainJson(state.presTransfers),
    presRunoffShares: clonePlainJson(state.presRunoffShares),
    presRunoffNone: clonePlainJson(state.presRunoffNone),
    presNonVoterTransfers: clonePlainJson(state.presNonVoterTransfers),
  };
}

function buildMcSetup(options = {}) {
  if (typeof syncDigerRemainder === 'function') syncDigerRemainder();
  const snap = captureMcStateSnapshot();
  const includeDistricts = options.includeDistricts !== false;
  const includePresidential = options.includePresidential !== false;

  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const baseActivePartyIds = activeParties.map((p) => p.id);
  const mcParties = activeParties.map((p) => ({ ...p }));
  const mcPartyIdSet = new Set(baseActivePartyIds);
  const passiveJlMap = {};

  const njlActivePartnerInfo =
    typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo(baseActivePartyIds) : {};
  const njlPartnerMap = {};
  for (const [pid, info] of Object.entries(njlActivePartnerInfo)) njlPartnerMap[pid] = info.mainPartyId;

  const ensurePassiveJlParty = (pid, mainPid) => {
    if (!pid || pid === 'diger' || !PARTY_MAP?.[pid]) return;
    if (!mcPartyIdSet.has(pid)) {
      mcPartyIdSet.add(pid);
      mcParties.push({ ...PARTY_MAP[pid], isPassiveJlOnly: true });
      passiveJlMap[pid] = mainPid || true;
      if (mainPid && !njlPartnerMap[pid]) njlPartnerMap[pid] = mainPid;
    }
  };
  for (const nl of (snap.nationalJointLists || [])) {
    if (!nl || nl.enabled === false) continue;
    const mainPid = nl.mainPartyId;
    for (const m of (nl.members || [])) {
      if (m?.partyId && m.partyId !== mainPid) ensurePassiveJlParty(m.partyId, mainPid);
    }
  }
  for (const rl of (snap.regionalJointLists || [])) {
    if (!rl || rl.enabled === false) continue;
    const mainPid = rl.mainPartyId;
    for (const m of (rl.members || [])) {
      if (m?.partyId && m.partyId !== mainPid) ensurePassiveJlParty(m.partyId, mainPid);
    }
  }

  const allPartyIds = mcParties.map((p) => p.id);
  const partyIdxById = Object.fromEntries(allPartyIds.map((id, i) => [id, i]));
  const P = allPartyIds.length;
  const digerIdx = partyIdxById.diger !== undefined ? partyIdxById.diger : -1;

  const simParties = activeParties.filter((p) => !njlPartnerMap[p.id] && !passiveJlMap[p.id]);
  const simPartyIds = simParties.map((p) => p.id);
  const simPartyIndices = simPartyIds.map((id) => partyIdxById[id]);
  const S = simPartyIds.length;

  // Tablolar için İttifak + Tekil Parti blokları
  const blocks = [];
  const blockCovered = new Set();
  for (const a of (snap.alliances || [])) {
    const memberIndices = [];
    for (const m of (a.members || [])) {
      if (m === 'diger') continue;
      const pIdx = partyIdxById[m];
      if (pIdx === undefined || blockCovered.has(pIdx)) continue;
      blockCovered.add(pIdx);
      memberIndices.push(pIdx);
    }
    if (memberIndices.length === 0) continue;
    blocks.push({
      idx: blocks.length,
      id: a.id,
      name: a.name,
      short: a.name,
      color: a.color,
      isAlliance: true,
      partyIdx: -1,
      memberIndices,
    });
  }
  for (let pIdx = 0; pIdx < P; pIdx++) {
    if (blockCovered.has(pIdx) || njlPartnerMap[allPartyIds[pIdx]] || passiveJlMap[allPartyIds[pIdx]]) continue;
    const pm = mcParties[pIdx];
    blocks.push({
      idx: blocks.length,
      id: `solo_${pm.id}`,
      name: pm.name,
      short: pm.short || pm.name,
      color: pm.color,
      isAlliance: false,
      partyIdx: pIdx,
      memberIndices: [pIdx],
    });
  }
  const B = blocks.length;
  const soloDigerBlockIdx = blocks.findIndex((b) => b.id === 'solo_diger' || (digerIdx >= 0 && b.partyIdx === digerIdx));

  // 2023 karşılaştırma bazları (el değiştirme oranı için)
  const prov2023Winners = new Int16Array(PROVINCES.length);
  const prov2023BlockWinners = new Int16Array(PROVINCES.length);
  const prov2023EffBase = [];
  for (let i = 0; i < PROVINCES.length; i++) {
    const eb = computeEffectiveRegionBase(PROVINCES[i].base, baseActivePartyIds);
    prov2023EffBase.push(eb);
    let best = digerIdx === 0 && P > 1 ? 1 : 0;
    for (let p = 0; p < P; p++) {
      if (p === digerIdx && P > 1) continue;
      if ((eb[allPartyIds[p]] || 0) > (eb[allPartyIds[best]] || 0)) best = p;
    }
    prov2023Winners[i] = best;

    let bestB = soloDigerBlockIdx === 0 && B > 1 ? 1 : 0;
    let bestBV = -1;
    for (let b = 0; b < B; b++) {
      if (b === soloDigerBlockIdx && B > 1) continue;
      let bv = 0;
      const mis = blocks[b].memberIndices;
      for (let k = 0; k < mis.length; k++) bv += eb[allPartyIds[mis[k]]] || 0;
      if (bv > bestBV) {
        bestBV = bv;
        bestB = b;
      }
    }
    prov2023BlockWinners[i] = bestB;
  }

  // Katılım ve özel parti hesap bazları
  const settings = getTurnoutSettings();
  const adj = computeTurnoutAdjustedData(settings);
  const allDistData = getProvinceDistrictsDataMap();
  const saved = [];
  for (const pr of PROVINCES) {
    const a = adj.prov[pr.id];
    if (!a) continue;
    saved.push([pr, pr.base, pr.votes, pr.basePre]);
    pr.base = a.base;
    pr.votes = a.votes;
    pr.basePre = a.basePre;
    const cfg = allDistData ? allDistData[pr.id] : null;
    for (const d of (cfg && cfg.districts) || []) {
      const ad = adj.dist[d.id];
      if (!ad) continue;
      saved.push([d, d.base, d.votes, d.basePre]);
      d.base = ad.base;
      d.votes = ad.votes;
      d.basePre = ad.basePre;
    }
  }

  let njlPlans = {};
  let voteLayers = [];
  let hasMultiMemberVoteGroup = false;
  let nationalBaseByParty = {};
  let normTarget = {};
  let provEffBaseArr = [];
  let staticProvMashup = null;
  let staticDistMashupByProv = null;
  let constituenciesMeta = [];
  let provDistrictData = [];

  try {
    njlPlans = computeNationalJointListPlans(adj);
    nationalBaseByParty = computeEffectiveNationalBase(baseActivePartyIds);

    const totalTarget = simParties.reduce((acc, p) => acc + Math.max(0, Number(snap.targetVotes[p.id]) || 0), 0);
    for (const p of simParties) {
      const raw = Math.max(0, Number(snap.targetVotes[p.id]) || 0);
      normTarget[p.id] = totalTarget > 0 ? (raw / totalTarget) * 100 : (nationalBaseByParty[p.id] || 0);
    }

    voteLayers = getNormalizedVoteLayers(snap.voteLayers).filter((l) => l.share > 0);
    for (const prov of PROVINCES) {
      provEffBaseArr.push(computeEffectiveRegionBase(prov.base, baseActivePartyIds));
    }

    // Katmanlarda çok üyeli oy grubu / küme / bölme var mı?
    const testLayerRes = voteLayers.map((layer) => {
      const ctx = buildVoteGroups(layer.groups || [], normTarget, simParties, nationalBaseByParty, layer.clusters || []);
      return ctx.hasMultiMemberVoteGroup;
    });
    hasMultiMemberVoteGroup = testLayerRes.some(Boolean);

    // Ulusal belirsizlik 0 ise, katman sonuçları tüm çekilişlerde birebir aynıdır!
    // (Çok üyeli oy grupları olsa bile bir kez hesaplayıp fast kernel'a verebiliriz.)
    if (snap.uncertaintyNational === 0) {
      let provEffBasePreById = null;
      if (PROVINCES.some((prov) => prov.basePre)) {
        provEffBasePreById = {};
        for (const prov of PROVINCES) provEffBasePreById[prov.id] = computeEffectiveRegionBase(prov.basePre || prov.base, baseActivePartyIds);
      }
      const provEffBaseById = {};
      PROVINCES.forEach((pr, idx) => { provEffBaseById[pr.id] = provEffBaseArr[idx]; });
      const layerEnv = {
        activeParties: simParties,
        allPartyIds: simPartyIds,
        provEffBaseById,
        provEffBasePreById,
        nationalBaseByParty,
        sampledNational: normTarget,
      };
      const layerResults = voteLayers.map((layer) => computeProvinceLayer(layer, layerEnv));
      const singleLayer = layerResults.length === 1 ? layerResults[0] : null;
      const provMashup = singleLayer
        ? singleLayer.matrix
        : mashupLayerMatrices(PROVINCES, layerResults, 'matrix', simPartyIds);
      staticProvMashup = PROVINCES.map((pr) => simPartyIds.map((pid) => provMashup[pr.id]?.[pid] || 0));

      // İl belirsizliği de 0 ise, gerçek veri ilçe mashup'ları da sabittir
      if (snap.uncertaintyProvince === 0 && hasMultiMemberVoteGroup && allDistData) {
        staticDistMashupByProv = {};
        const units = buildAllianceUncertaintyUnits(simPartyIds, snap.alliances);
        for (const pr of PROVINCES) {
          const cfg = allDistData[pr.id];
          if (!cfg || (cfg.isPlaceholder && snap.uncertaintyDistrict === 0)) continue;
          const dSim = computeDistrictSimulation(pr.id, provMashup[pr.id], layerResults, 0, 1, simParties, units, allPartyIds);
          if (dSim) {
            staticDistMashupByProv[pr.id] = (cfg.districts || []).map((d) =>
              simPartyIds.map((pid) => dSim.districtResults[d.id]?.simVotes[pid] || 0)
            );
          }
        }
      }
    }

    // 87 Seçim Çevresi meta verisi & bölgesel birleştirmeler
    const rawConstituencies = buildElectoralConstituencies(null, null, false);
    const regionalJointMap = buildRegionalJointListMap(allPartyIds, rawConstituencies);
    const regionalBaseMergeMap = buildRegionalBaseMergeMap(allPartyIds, rawConstituencies, regionalJointMap);
    const provIdxById = Object.fromEntries(PROVINCES.map((p, i) => [p.id, i]));

    // İlçe meta verisi (tüm 81 il, 973 ilçe; fast kernel hangilerinin hesaplanacağına karar verir)
    const distIdxById = {};
    let globalDistCounter = 0;
    for (let pIdx = 0; pIdx < PROVINCES.length; pIdx++) {
      const pr = PROVINCES[pIdx];
      const cfg = allDistData ? allDistData[pr.id] : null;
      const districts = (cfg && cfg.districts) || [];
      const isPlaceholder = Boolean(cfg && cfg.isPlaceholder);
      const isMultiRegion = Boolean(typeof getProvinceElectoralRegions === 'function' && (getProvinceElectoralRegions(pr.id) || []).length > 1);
      const dMetaList = [];
      for (const d of districts) {
        const eb = computeEffectiveRegionBase(d.base, baseActivePartyIds);
        const orig2023 = cfg?.districts?.find((x) => x.id === d.id);
        // 2023 karşılaştırma baz birincisi
        const dSaved = saved.find((s) => s[0] === d);
        const origBase2023 = dSaved ? dSaved[1] : d.base;
        const eb2023 = computeEffectiveRegionBase(origBase2023, baseActivePartyIds);
        let win2023 = digerIdx === 0 && P > 1 ? 1 : 0;
        for (let p = 0; p < P; p++) {
          if (p === digerIdx && P > 1) continue;
          if ((eb2023[allPartyIds[p]] || 0) > (eb2023[allPartyIds[win2023]] || 0)) win2023 = p;
        }
        let blockWin2023 = soloDigerBlockIdx === 0 && B > 1 ? 1 : 0;
        let bestDistBV = -1;
        for (let b = 0; b < B; b++) {
          if (b === soloDigerBlockIdx && B > 1) continue;
          let bv = 0;
          const mis = blocks[b].memberIndices;
          for (let k = 0; k < mis.length; k++) bv += eb2023[allPartyIds[mis[k]]] || 0;
          if (bv > bestDistBV) {
            bestDistBV = bv;
            blockWin2023 = b;
          }
        }
        const ad = adj.dist[d.id] || {};
        const idx = globalDistCounter++;
        distIdxById[d.id] = idx;
        dMetaList.push({
          globalIdx: idx,
          id: d.id,
          name: d.name,
          provId: pr.id,
          provIdx: pIdx,
          votes: Number(d.votes) || 1,
          electorate: Number(ad.electorate) || 0,
          turnoutNew: ad.turnoutNew ?? null,
          win2023,
          blockWin2023,
          effBase: allPartyIds.map((pid) => eb[pid] || 0),
        });
      }
      provDistrictData.push({
        provId: pr.id,
        provIdx: pIdx,
        isPlaceholder,
        isMultiRegion,
        districts: dMetaList,
      });
    }

    constituenciesMeta = rawConstituencies.map((u) => {
      const rbmList = (regionalBaseMergeMap[u.id] || []).map((rbm) => ({
        mainIdx: partyIdxById[rbm.mainPartyId],
        memberIndices: rbm.members.map((m) => partyIdxById[m]).filter((x) => x !== undefined),
      }));
      const rj = regionalJointMap[u.id]
        ? {
            mainIdx: partyIdxById[regionalJointMap[u.id].mainPartyId],
            memberIndices: regionalJointMap[u.id].members.map((m) => partyIdxById[m]).filter((x) => x !== undefined),
            slotPartyIndices: regionalJointMap[u.id].slots.map((s) => partyIdxById[s.partyId] ?? -1),
          }
        : null;

      // Ulusal ortak liste (bölgesel liste aynı ana partide öne geçer)
      const njlUnitList = [];
      const unitJlMainByParty = {};
      if (regionalJointMap[u.id]) {
        const rMain = regionalJointMap[u.id].mainPartyId;
        for (const s of regionalJointMap[u.id].slots || []) {
          if (s?.partyId && s.partyId !== rMain) unitJlMainByParty[s.partyId] = rMain;
        }
      }
      for (const plan of Object.values(njlPlans)) {
        if (rj && rj.mainIdx === partyIdxById[plan.mainPartyId]) continue;
        const uPlan = plan.byUnit?.[u.id];
        if (!uPlan) continue;
        njlUnitList.push({
          mainIdx: partyIdxById[plan.mainPartyId],
          slotPartyIndices: uPlan.slots.map((s) => partyIdxById[s.partyId] ?? -1),
        });
        for (const s of uPlan.slots || []) {
          if (s?.partyId && s.partyId !== plan.mainPartyId) unitJlMainByParty[s.partyId] = plan.mainPartyId;
        }
      }

      return {
        id: u.id,
        sortKey: u.sortKey,
        provId: u.provId,
        provIdx: provIdxById[u.provId],
        regionId: u.regionId || null,
        plate: u.plate,
        name: u.name,
        shortName: u.shortName,
        mv: u.mv,
        votes: u.votes,
        isMultiRegionUnit: Boolean(u.isMultiRegionUnit),
        districtGlobalIndices: (u.districtIds || []).map((did) => distIdxById[did]).filter((x) => x !== undefined),
        rbmList,
        rj,
        njlUnitList,
        jlMainByParty: unitJlMainByParty,
      };
    });
  } finally {
    for (const [obj, base, votes, basePre] of saved) {
      obj.base = base;
      obj.votes = votes;
      if (basePre === undefined) delete obj.basePre;
      else obj.basePre = basePre;
    }
  }

  // İttifak & belirsizlik birimleri
  const alliancesMeta = (snap.alliances || [])
    .map((a) => ({
      id: a.id,
      name: a.name,
      color: a.color,
      memberIndices: (a.members || [])
        .map((m) => partyIdxById[m])
        .filter((idx) => idx !== undefined && allPartyIds[idx] !== 'diger'),
    }))
    .filter((a) => a.memberIndices.length > 0);

  const allianceUncertaintyUnits = buildAllianceUncertaintyUnits(simPartyIds, snap.alliances).map((u) => ({
    memberSimIndices: u.members.map((pid) => simPartyIds.indexOf(pid)).filter((i) => i >= 0),
  }));

  // Cumhurbaşkanlığı statik tabloları
  const presCands = includePresidential && Array.isArray(snap.presCandidates) ? snap.presCandidates : [];
  let presSetup = null;
  if (presCands.length > 0) {
    const activeSet = new Set(allPartyIds);
    const cleanCands = presCands.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      directPartyId: c.directPartyId && activeSet.has(c.directPartyId) ? c.directPartyId : null,
      directPartyIdx: c.directPartyId && partyIdxById[c.directPartyId] !== undefined ? partyIdxById[c.directPartyId] : -1,
    }));
    const extCands = cleanCands.concat([{ id: PRES_NONE_ID, name: 'Hiçbiri', color: PRES_NONE_COLOR, directPartyId: null }]);
    const { norm: normTransfers } = getNormalizedPartyTransfers(extCands, snap.presTransfers, activeParties);
    const { norm: nonVoterNorm } = getPresNonVoterShares(cleanCands);

    const C = cleanCands.length;
    const extCount = C + 1;
    // normTransfersMatrix[p * extCount + c]
    const normTransfersFlat = new Float64Array(P * extCount);
    for (let p = 0; p < P; p++) {
      const pid = allPartyIds[p];
      for (let c = 0; c < extCount; c++) {
        normTransfersFlat[p * extCount + c] = normTransfers[pid]?.[extCands[c].id] || 0;
      }
    }
    const nonVoterArr = new Float64Array(extCount);
    for (let c = 0; c < extCount; c++) nonVoterArr[c] = nonVoterNorm[extCands[c].id] || 0;

    // Tüm olası ordered (a, b) çiftleri için 2. Tur pay tabloları
    const runoffPairs = {};
    for (let a = 0; a < C; a++) {
      for (let b = 0; b < C; b++) {
        if (a === b) continue;
        const idA = cleanCands[a].id;
        const idB = cleanCands[b].id;
        const rowIds = cleanCands.map((x) => x.id).concat([PRES_NONPART_ID]);
        const shareToA = new Float64Array(C + 1);
        const shareToB = new Float64Array(C + 1);
        for (let r = 0; r < C + 1; r++) {
          const rid = rowIds[r];
          const split = getRunoffShareToFinalistA(rid, idA, idB);
          const n = getRunoffNoneShare(rid, idA, idB);
          shareToA[r] = ((100 - n) * split) / 100;
          shareToB[r] = ((100 - n) * (100 - split)) / 100;
        }
        runoffPairs[`${a}_${b}`] = { shareToA: Array.from(shareToA), shareToB: Array.from(shareToB) };
      }
    }

    const provTb = PROVINCES.map((pr, idx) => {
      const ap = adj.prov[pr.id];
      return presRegionTurnoutBase({ votes: ap?.votes ?? pr.votes, electorate: ap?.electorate || 0, turnoutNew: ap?.turnoutNew ?? null }, pr.votes);
    });
    const distTb = [];
    for (const pdd of provDistrictData) {
      for (const dm of pdd.districts) {
        distTb.push(presRegionTurnoutBase({ votes: dm.votes, electorate: dm.electorate, turnoutNew: dm.turnoutNew }, dm.votes));
      }
    }

    presSetup = {
      candidates: cleanCands,
      C,
      extCount,
      normTransfersFlat: Array.from(normTransfersFlat),
      nonVoterArr: Array.from(nonVoterArr),
      runoffPairs,
      provTb,
      distTb,
    };
  }

  // Fast kernel modu: eğer çok üyeli grup yoksa VEYA uncertaintyNational===0 (staticProvMashup mevcut) ve (uncertaintyProvince===0 veya !hasMultiMemberVoteGroup)
  const canUseFastKernel =
    !hasMultiMemberVoteGroup ||
    (snap.uncertaintyNational === 0 && Boolean(staticProvMashup) && (!hasMultiMemberVoteGroup || snap.uncertaintyProvince === 0 || (!includeDistricts && !constituenciesMeta.some((c) => c.isMultiRegionUnit))));

  return {
    stateSnapshot: snap,
    includeDistricts,
    includePresidential: Boolean(presSetup),
    canUseFastKernel,
    hasMultiMemberVoteGroup,
    parties: mcParties.map((p) => ({
      id: p.id,
      name: p.name,
      short: p.short,
      color: p.color,
      base: p.base,
      isPassiveJlOnly: Boolean(p.isPassiveJlOnly),
    })),
    allPartyIds,
    simPartyIds,
    simPartyIndices,
    njlPartnerIndices: Object.keys(njlPartnerMap).map((pid) => partyIdxById[pid]).filter((x) => x !== undefined),
    passiveJlIndices: Object.keys(passiveJlMap).map((pid) => partyIdxById[pid]).filter((x) => x !== undefined),
    jlMainByParty: (() => {
      const m = { ...njlPartnerMap };
      for (const cu of constituenciesMeta) {
        for (const [spid, mpid] of Object.entries(cu.jlMainByParty || {})) {
          if (spid && mpid && spid !== mpid && !m[spid]) m[spid] = mpid;
        }
      }
      return m;
    })(),
    P,
    S,
    B,
    digerIdx,
    soloDigerBlockIdx,
    blocks,
    provinces: PROVINCES.map((pr, i) => {
      const provJl = {};
      for (const cu of constituenciesMeta) {
        if (cu.provId !== pr.id) continue;
        for (const [spid, mpid] of Object.entries(cu.jlMainByParty || {})) {
          if (spid && mpid && spid !== mpid && !provJl[spid]) provJl[spid] = mpid;
        }
      }
      return {
        id: pr.id,
        plate: pr.plate,
        name: pr.name,
        region: pr.region,
        mv: pr.mv,
        votes: adj.prov[pr.id]?.votes ?? pr.votes,
        turnoutNew: adj.prov[pr.id]?.turnoutNew ?? null,
        win2023: prov2023Winners[i],
        blockWin2023: prov2023BlockWinners[i],
        effBase: allPartyIds.map((pid) => provEffBaseArr[i][pid] || 0),
        jlMainByParty: provJl,
      };
    }),
    provDistrictData,
    totalDistricts: provDistrictData.reduce((a, x) => a + x.districts.length, 0),
    constituencies: constituenciesMeta,
    alliances: alliancesMeta,
    allianceUncertaintyUnits,
    nationalBaseBySimParty: simPartyIds.map((pid) => nationalBaseByParty[pid] || 0),
    normTargetBySimParty: simPartyIds.map((pid) => normTarget[pid] || 0),
    swingSharpPct: voteLayers[0]?.swingSharpRatio ?? 50,
    voteLayersSimple: voteLayers.map((l) => {
      const rawRatio = Number(l.swingSharpRatio);
      const pct = l.swingSharpRatio !== null && l.swingSharpRatio !== undefined && Number.isFinite(rawRatio)
        ? Math.max(0, Math.min(100, Math.round(rawRatio)))
        : 50;
      return { share: l.share, swingSharpPct: pct };
    }),
    setupSignature: JSON.stringify(snap),
    staticProvMashup,
    staticDistMashupByProv,
    seatSystem: snap.seatSystem,
    thresholdEnabled: snap.thresholdEnabled,
    thresholdPct: Number.isFinite(snap.thresholdPct) && snap.thresholdPct >= 0 ? snap.thresholdPct : 7,
    allianceMode: snap.allianceMode,
    uncertaintyNational: snap.uncertaintyNational,
    uncertaintyProvince: snap.uncertaintyProvince,
    uncertaintyDistrict: snap.uncertaintyDistrict,
    ipfEnabled: snap.ipfEnabled,
    pres: presSetup,
  };
}
