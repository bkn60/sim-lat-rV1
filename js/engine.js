'use strict';

/*************************************************************************
 * 5. İTTİFAK BİRİM OLUŞTURUCU, SPFA MIN-COST MAX-FLOW & MİLLİ BAKİYE MOTORU
 *************************************************************************/
function getThresholdPct() {
  const v = Number(state?.thresholdPct);
  return Number.isFinite(v) && v >= 0 ? v : 7;
}

function isDigerEntityId(id) {
  return id === 'diger' || id === 'solo_diger';
}

function pickNonDigerWinner(ranked, fallback = null) {
  if (!Array.isArray(ranked) || ranked.length === 0) return fallback;
  return ranked.find((x) => x && !isDigerEntityId(x.id)) || ranked[0] || fallback;
}

function sortRankedWithDigerLast(arr, valGetter = (x) => x.val) {
  return arr.sort((a, b) => {
    const dCmp = (isDigerEntityId(a?.id) ? 1 : 0) - (isDigerEntityId(b?.id) ? 1 : 0);
    if (dCmp !== 0) return dCmp;
    return valGetter(b) - valGetter(a);
  });
}

function buildElectionEntities(nationalPctObj, thresholdEnabled, alliances, allianceMode, thresholdPctInput = null, activePartiesInput = null) {
  const activeParties = Array.isArray(activePartiesInput) && activePartiesInput.length > 0
    ? activePartiesInput
    : (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const thrPct = thresholdPctInput !== null && Number.isFinite(Number(thresholdPctInput)) ? Math.max(0, Number(thresholdPctInput)) : getThresholdPct();
  const activeSet = new Set(activeParties.map((p) => p.id));
  const memberToAlliance = {};
  const validAlliances = [];

  for (const all of alliances || []) {
    const cleanMembers = [];
    for (const pid of all.members || []) {
      if (pid !== 'diger' && PARTY_MAP[pid] && activeSet.has(pid) && !memberToAlliance[pid]) {
        cleanMembers.push(pid);
        memberToAlliance[pid] = all.id;
      }
    }
    if (cleanMembers.length > 0) {
      const totalPct = cleanMembers.reduce((acc, pid) => acc + (Number(nationalPctObj[pid]) || 0), 0);
      validAlliances.push({
        id: all.id,
        name: all.name,
        color: all.color,
        members: cleanMembers,
        totalPct,
        passedThreshold: !thresholdEnabled || totalPct >= thrPct,
      });
    }
  }

  const allianceById = Object.fromEntries(validAlliances.map((a) => [a.id, a]));

  // Barajı geçen partiler: tek başına >= baraj VEYA üyesi olduğu ittifak >= baraj (yalnızca aktif partiler)
  let eligibleIds = activeParties.filter((p) => {
    if (p.id === 'diger') return false;
    if (!thresholdEnabled) return true;
    const ownPct = Number(nationalPctObj[p.id]) || 0;
    if (ownPct >= thrPct) return true;
    const allId = memberToAlliance[p.id];
    if (allId && allianceById[allId]?.passedThreshold) return true;
    return false;
  }).map((p) => p.id);

  // Hiçbir parti (veya ittifak) barajı geçemezse baraj yok sayılır: tüm aktif partiler (Diğer hariç) açık
  let thresholdIgnored = false;
  if (eligibleIds.length === 0) {
    thresholdIgnored = Boolean(thresholdEnabled);
    eligibleIds = activeParties.filter((p) => p.id !== 'diger').map((p) => p.id);
  }

  const eligibleSet = new Set(eligibleIds);
  const entities = [];
  const seenAlliances = new Set();
  let hasMultiMemberAlliance = false;

  if (allianceMode === 'allianceSeats') {
    for (const pid of eligibleIds) {
      const allId = memberToAlliance[pid];
      if (allId && allianceById[allId]) {
        if (seenAlliances.has(allId)) continue;
        seenAlliances.add(allId);
        const all = allianceById[allId];
        const eligMembers = all.members.filter((m) => eligibleSet.has(m));
        if (eligMembers.length > 1) {
          hasMultiMemberAlliance = true;
          entities.push({
            id: all.id,
            type: 'alliance',
            name: all.name,
            short: all.name,
            color: all.color,
            members: eligMembers,
          });
        } else if (eligMembers.length === 1) {
          const singlePid = eligMembers[0];
          entities.push({
            id: singlePid,
            type: 'party',
            name: PARTY_MAP[singlePid].name,
            short: PARTY_MAP[singlePid].short,
            color: PARTY_MAP[singlePid].color,
            members: [singlePid],
          });
        }
      } else {
        entities.push({
          id: pid,
          type: 'party',
          name: PARTY_MAP[pid].name,
          short: PARTY_MAP[pid].short,
          color: PARTY_MAP[pid].color,
          members: [pid],
        });
      }
    }
  } else {
    // Sadece baraj ittifakı (2023 yasası): Vekil dağıtımı tekil partiler arasında yapılır
    for (const pid of eligibleIds) {
      entities.push({
        id: pid,
        type: 'party',
        name: PARTY_MAP[pid].name,
        short: PARTY_MAP[pid].short,
        color: PARTY_MAP[pid].color,
        members: [pid],
      });
    }
  }

  return {
    validAlliances,
    allianceById,
    memberToAlliance,
    eligibleIds,
    entities,
    hasMultiMemberAlliance,
    thresholdIgnored,
  };
}

/**
 * İttifak içi sıralı D'Hondt dağıtıcı:
 * Belirli bir ilde ittifaka düşen toplam koltukları (direkt + bakiye) ortaklara
 * kendi il oylarıyla D'Hondt sırasına göre paylaştırır; her koltuğun hangi partiye gittiğini döndürür.
 */
function distributeAllianceSeatsOrdered(votesObj, seatCount, memberIds) {
  const seats = Object.fromEntries(memberIds.map((m) => [m, 0]));
  const order = [];
  for (let s = 0; s < seatCount; s++) {
    let bestPid = null;
    let bestQ = -1;
    for (const pid of memberIds) {
      const v = votesObj[pid] || 0;
      const q = v / (seats[pid] + 1);
      if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestPid && v > (votesObj[bestPid] || 0))) {
        bestQ = q;
        bestPid = pid;
      }
    }
    if (bestPid) {
      seats[bestPid]++;
      order.push(bestPid);
    }
  }
  return { seats, order };
}

/**
 * SPFA (Shortest Path Faster Algorithm) tabanlı Minimum Maliyetli Maksimum Akış Çözücü:
 * 4. Aşamada bakiye vekillerini toplam Kota Yakınlığını maksimize edecek şekilde illere atar.
 */
function solveMinCostMaxFlow(nodeCount, source, sink, edges) {
  const adj = Array.from({ length: nodeCount }, () => []);

  for (const e of edges) {
    const fwd = {
      to: e.to,
      rev: adj[e.to].length,
      cap: e.cap,
      flow: 0,
      cost: e.cost,
      meta: e.meta || null,
    };
    const bwd = {
      to: e.from,
      rev: adj[e.from].length,
      cap: 0,
      flow: 0,
      cost: -e.cost,
      meta: null,
    };
    adj[e.from].push(fwd);
    adj[e.to].push(bwd);
  }

  let totalFlow = 0;
  let totalCost = 0;

  const dist = new Float64Array(nodeCount);
  const parentNode = new Int32Array(nodeCount);
  const parentEdge = new Int32Array(nodeCount);
  const inQueue = new Uint8Array(nodeCount);

  while (true) {
    dist.fill(Infinity);
    parentNode.fill(-1);
    parentEdge.fill(-1);
    inQueue.fill(0);

    dist[source] = 0;
    const queue = [source];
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
      push = Math.min(push, edge.cap - edge.flow);
    }

    for (let v = sink; v !== source; v = parentNode[v]) {
      const u = parentNode[v];
      const edge = adj[u][parentEdge[v]];
      edge.flow += push;
      adj[v][edge.rev].flow -= push;
    }

    totalFlow += push;
    totalCost += push * dist[sink];
  }

  return { maxFlow: totalFlow, minCost: totalCost, adj };
}

/**
 * Ülke geneli D'Hondt hesaplayıcı (sandalye kazanım sırasını da kaydeder).
 */
function computeNationalDHondtWithLog(absVotesObj, seatCount, entityIds) {
  const seats = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const awardLog = [];
  for (let s = 0; s < seatCount; s++) {
    let bestId = null;
    let bestQuotient = -1;
    for (const eid of entityIds) {
      const v = absVotesObj[eid] || 0;
      const q = v / (seats[eid] + 1);
      if (q > bestQuotient + 1e-9 || (Math.abs(q - bestQuotient) <= 1e-9 && bestId && v > (absVotesObj[bestId] || 0))) {
        bestQuotient = q;
        bestId = eid;
      }
    }
    if (bestId) {
      seats[bestId]++;
      awardLog.push({ order: s + 1, eid: bestId, seatNo: seats[bestId], quotient: bestQuotient });
    }
  }
  return { seats, awardLog };
}

/**
 * Ülke Geneli D'Hondt Bazlı 4 Aşamalı Milli Bakiye Motoru (Tekil Parti & İki Katmanlı İttifak Bazlı Uyumlu)
 *
 * İttifak Bazlı Mod Akışı:
 * 1-3. Aşama (Makro): İttifaklar tek parti gibi varsayılır -> Ülke hedefleri (F_e), illerde direkt MV (D'_i,e)
 *      ve makro eksiltmeler belirlenir.
 * 4a. Aşama (Makro Boş Kontenjanlar): İttifakların bakiye hakları (B_e) SPFA ile illere atanarak her ilde
 *      hangi ittifakın kaç boş bakiye kontenjanı olduğu (B_i,e) saptanır.
 * 4b. Aşama (İttifak İçi Hesap):
 *      - Her ittifakın ülke kontenjanı F_e, ulusal parti oylarıyla ortaklara iç D'Hondt ile paylaştırılır (f_p).
 *      - Her ildeki ittifak direkt MV'si D'_i,e, il parti oylarıyla ortaklara iç D'Hondt ile paylaştırılır (d_i,p).
 *      - Bir ortağın toplam direkt MV'si kendi ulusal kontenjanını aşarsa (d_p > f_p), korumalı 1. parti
 *        garantisi saklı kalmak üzere en zayıf marjlı ilden eksiltilir ve o ilde ittifak boş kontenjanı +1 açılır.
 * 4c. Aşama (İttifak Kota Yakınlığına Göre Sıralı Yerel Dağıtım):
 *      - İttifakların boş bakiye kontenjanı bulunan illeri 2 MV -> 3 MV -> Diğerleri sırasıyla ve
 *        ittifakın kota yakınlığı en yüksekten küçüğe doğru tek tek gezilir.
 *      - Sırası gelen ilde diğer illere bakılmaksızın, o ittifakta hâlâ bakiye hakkı kalan partilerden
 *        o ildeki kotaya en yakın olana vekil verilir.
 */
/**
 * Milli Bakiye Bölge Öncelik Katmanları:
 * - Sonradan dağıtılan (4. Aşama) sandalyeler: 2 MV (0) -> 3 MV (1) -> Diğerleri (2)
 * - Eksiltme (3. Aşama) gereken sandalyeler:    3 MV (0) -> 2 MV (1) -> Diğerleri (2)
 */
function getMilliBakiyeDistributionTier(mv) {
  if (mv === 2) return 0;
  if (mv === 3) return 1;
  return 2;
}

function getMilliBakiyeDeductionTier(mv) {
  if (mv === 3) return 0;
  if (mv === 2) return 1;
  return 2;
}

function computeMilliBakiye(provincesList, votesPctGetter, eligibleIds, entities, unitElevatedByProv = null, baseEligibleIds = null) {
  const baseEligibleSet = new Set(baseEligibleIds || eligibleIds);
  const rawEntityList = entities && entities.length > 0
    ? entities
    : eligibleIds.map((pid) => ({
        id: pid,
        type: 'party',
        name: PARTY_MAP[pid].name,
        short: PARTY_MAP[pid].short,
        color: PARTY_MAP[pid].color,
        members: [pid],
      }));
  const entityList = rawEntityList
    .filter((e) => e && Array.isArray(e.members) && e.members.length > 0)
    .map((e) => {
      if (e.type === 'alliance' && e.members.length === 1) {
        const singlePid = e.members[0];
        const pMeta = PARTY_MAP[singlePid];
        return {
          id: singlePid,
          type: 'party',
          name: pMeta?.name || e.name,
          short: pMeta?.short || e.short || singlePid,
          color: pMeta?.color || e.color,
          members: [singlePid],
        };
      }
      return e;
    });
  const entityIds = entityList.map((e) => e.id);
  const entityMap = Object.fromEntries(entityList.map((e) => [e.id, e]));
  const isAlliancePoolActive = entityList.some((e) => e.type === 'alliance' && e.members.length > 1);

  const entityStage1Raw = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const entityStage1 = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const entityDeducted = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const entityMB = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const entityOverhang = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const entityOverhangCut = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const totalNationalEntityVotes = Object.fromEntries(entityIds.map((id) => [id, 0]));
  const totalNationalPartyVotes = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  const byProvinceEntity = {};

  let totalSeatsAllProvinces = 0;

  // =====================================================================
  // 1-2. AŞAMA (MAKRO): İttifakları tek parti gibi varsayarak il kotası ve direkt MV
  // =====================================================================
  for (const prov of provincesList) {
    totalSeatsAllProvinces += prov.mv;
    const pctObj = votesPctGetter(prov);
    const partyAbsVotes = {};
    const entityAbsVotes = {};
    let eligibleVotesSum = 0;
    const unitExtra = unitElevatedByProv ? unitElevatedByProv[prov.id] : null;

    for (const pid of eligibleIds) {
      const isPidEligHere = !unitElevatedByProv || baseEligibleSet.has(pid) || Boolean(unitExtra && unitExtra.has(pid));
      const v = isPidEligHere ? ((pctObj[pid] || 0) / 100) * prov.votes : 0;
      partyAbsVotes[pid] = v;
      totalNationalPartyVotes[pid] += v;
      eligibleVotesSum += v;
    }

    for (const ent of entityList) {
      const vSum = ent.members.reduce((acc, m) => acc + (partyAbsVotes[m] || 0), 0);
      entityAbsVotes[ent.id] = vSum;
      totalNationalEntityVotes[ent.id] += vSum;
    }

    let topEntityId = entityIds[0] || null;
    let topEntityVotes = -1;
    for (const eid of entityIds) {
      if (entityAbsVotes[eid] > topEntityVotes) {
        topEntityVotes = entityAbsVotes[eid];
        topEntityId = eid;
      }
    }

    const quota = prov.mv > 0 ? eligibleVotesSum / prov.mv : 0;
    const s1Raw = Object.fromEntries(entityIds.map((id) => [id, 0]));
    const s1 = Object.fromEntries(entityIds.map((id) => [id, 0]));
    const ded = Object.fromEntries(entityIds.map((id) => [id, 0]));
    const macroS3 = Object.fromEntries(entityIds.map((id) => [id, 0]));
    let assigned = 0;

    if (quota > 1e-9) {
      for (const eid of entityIds) {
        const fullSeats = Math.floor(entityAbsVotes[eid] / quota + 1e-9);
        const usedSeats = Math.min(fullSeats, prov.mv - assigned);
        s1Raw[eid] = usedSeats;
        s1[eid] = usedSeats;
        assigned += usedSeats;
      }
    }

    let gotFirstPlaceGuarantee = false;
    if (topEntityId && prov.mv > 0) {
      if (s1[topEntityId] === 0 && assigned < prov.mv) {
        s1Raw[topEntityId] = 1;
        s1[topEntityId] = 1;
        assigned += 1;
        gotFirstPlaceGuarantee = true;
      }
    }

    for (const eid of entityIds) {
      entityStage1Raw[eid] += s1Raw[eid];
      entityStage1[eid] += s1[eid];
    }

    byProvinceEntity[prov.id] = {
      pctObj,
      partyAbsVotes,
      entityAbsVotes,
      s1Raw,
      s1,
      ded,
      macroS3,
      lockedEntityId: topEntityId,
      gotFirstPlaceGuarantee,
      assignedCount: assigned,
      openSeats: Math.max(0, prov.mv - assigned),
      quota,
      remainderVotes: {},
      quotaProximity: {},
      deductionRecords: [],
      mbEntityRecords: [],
    };
  }

  // 1. AŞAMA SONUÇ (MAKRO): 600 MV ülke geneli D'Hondt ile birim hedefleri (T_e)
  const { seats: entityNationalTarget, awardLog } = computeNationalDHondtWithLog(
    totalNationalEntityVotes,
    totalSeatsAllProvinces,
    entityIds
  );

  // =====================================================================
  // 3. AŞAMA (MAKRO): Ülke hedefini aşan birimlerden korumalı birincilik hariç eksiltme
  // =====================================================================
  const rawDeductions = [];
  let deductedTotalSeats = 0;

  for (const eid of entityIds) {
    let excess = entityStage1[eid] - (entityNationalTarget[eid] || 0);
    while (excess > 0) {
      let bestProv = null;
      let bestTier = Infinity;
      let bestMargin = Infinity;
      let bestAbsVote = Infinity;

      for (const prov of provincesList) {
        const pInfo = byProvinceEntity[prov.id];
        const lockedFloor = pInfo.lockedEntityId === eid ? 1 : 0;
        const currentDirect = pInfo.s1[eid] || 0;
        if (currentDirect <= lockedFloor) continue;

        const tier = getMilliBakiyeDeductionTier(prov.mv);
        const quotaUnits = pInfo.quota > 1e-9 ? (pInfo.entityAbsVotes[eid] || 0) / pInfo.quota : 0;
        const lastSeatMargin = quotaUnits - currentDirect;
        const absV = pInfo.entityAbsVotes[eid] || 0;

        if (
          tier < bestTier ||
          (tier === bestTier &&
            (lastSeatMargin < bestMargin - 1e-9 ||
              (Math.abs(lastSeatMargin - bestMargin) <= 1e-9 && absV < bestAbsVote)))
        ) {
          bestTier = tier;
          bestMargin = lastSeatMargin;
          bestAbsVote = absV;
          bestProv = prov;
        }
      }

      if (!bestProv) break;

      const pInfo = byProvinceEntity[bestProv.id];
      const prevDirect = pInfo.s1[eid];
      const quotaUnits = pInfo.quota > 1e-9 ? (pInfo.entityAbsVotes[eid] || 0) / pInfo.quota : 0;

      pInfo.s1[eid] -= 1;
      pInfo.ded[eid] += 1;
      pInfo.assignedCount -= 1;
      pInfo.openSeats += 1;
      entityStage1[eid] -= 1;
      entityDeducted[eid] += 1;
      deductedTotalSeats += 1;
      excess -= 1;

      const ent = entityMap[eid];
      const rec = {
        entityId: eid,
        partyId: ent.type === 'party' ? eid : ent.members[0],
        allianceId: ent.type === 'alliance' ? ent.id : null,
        allianceName: ent.type === 'alliance' ? ent.name : null,
        displayName: ent.short,
        displayColor: ent.color,
        unitId: bestProv.id,
        provId: bestProv.provId ?? bestProv.id,
        regionId: bestProv.regionId || null,
        plate: bestProv.plate,
        provName: bestProv.name,
        provMv: bestProv.mv,
        priorityTier: bestTier,
        prevDirect,
        newDirect: pInfo.s1[eid],
        quotaUnits,
        lastSeatMargin: bestMargin,
        absVote: pInfo.entityAbsVotes[eid] || 0,
        quota: pInfo.quota || 0,
        scope: 'macro',
      };
      pInfo.deductionRecords.push(rec);
      rawDeductions.push(rec);
    }
  }

  // Makro Korumalı Birincilik İstisnası (Overhang) dengelemesi
  const entityFinalTarget = Object.fromEntries(entityIds.map((id) => [id, 0]));
  let totalOverhang = 0;

  for (const eid of entityIds) {
    const directAfter = entityStage1[eid];
    const natTarget = entityNationalTarget[eid] || 0;
    if (directAfter > natTarget) {
      entityOverhang[eid] = directAfter - natTarget;
      totalOverhang += entityOverhang[eid];
      entityFinalTarget[eid] = directAfter;
    } else {
      entityFinalTarget[eid] = natTarget;
    }
  }

  let remainingOverhangToBalance = totalOverhang;
  if (remainingOverhangToBalance > 0) {
    for (let idx = awardLog.length - 1; idx >= 0 && remainingOverhangToBalance > 0; idx--) {
      const eid = awardLog[idx].eid;
      if (entityFinalTarget[eid] > entityStage1[eid]) {
        entityFinalTarget[eid] -= 1;
        entityOverhangCut[eid] += 1;
        remainingOverhangToBalance -= 1;
      }
    }
  }

  let macroRemainderPool = 0;
  for (const eid of entityIds) {
    const directAfter = entityStage1[eid];
    const bakiyeNeed = Math.max(0, entityFinalTarget[eid] - directAfter);
    entityMB[eid] = bakiyeNeed;
    macroRemainderPool += bakiyeNeed;
  }

  for (const prov of provincesList) {
    const pInfo = byProvinceEntity[prov.id];
    for (const eid of entityIds) {
      if (pInfo.quota > 1e-9) {
        const remVote = Math.max(0, (pInfo.entityAbsVotes[eid] || 0) - pInfo.s1[eid] * pInfo.quota);
        pInfo.remainderVotes[eid] = remVote;
        pInfo.quotaProximity[eid] = Math.min(0.999999, remVote / pInfo.quota);
      } else {
        pInfo.remainderVotes[eid] = 0;
        pInfo.quotaProximity[eid] = 0;
      }
    }
  }

  // =====================================================================
  // 4A. AŞAMA (MAKRO SPFA - KADEMELİ ÖNCELİK: 2 MV -> 3 MV -> DİĞERLERİ):
  //     Önce 2 sandalyeli, sonra 3 sandalyeli, en son diğer illerin boş
  //     bakiye kontenjanları Kota Yakınlığını maksimize ederek dağıtılır.
  // =====================================================================
  const macroOpenProvinces = provincesList.filter((prov) => byProvinceEntity[prov.id].openSeats > 0);
  const remainingMacroMB = Object.fromEntries(entityIds.map((eid) => [eid, entityMB[eid] || 0]));

  if (macroOpenProvinces.length > 0 && macroRemainderPool > 0) {
    for (let tier = 0; tier <= 2; tier++) {
      const tierProvs = macroOpenProvinces.filter(
        (prov) => getMilliBakiyeDistributionTier(prov.mv) === tier
      );
      if (tierProvs.length === 0) continue;

      const activeMacroEntities = entityIds.filter((eid) => (remainingMacroMB[eid] || 0) > 0);
      if (activeMacroEntities.length === 0) break;

      const P = activeMacroEntities.length;
      const M = tierProvs.length;
      const source = 0;
      const entOffset = 1;
      const provOffset = 1 + P;
      const sink = 1 + P + M;
      const nodeCount = sink + 1;

      const edges = [];
      for (let pIdx = 0; pIdx < P; pIdx++) {
        const eid = activeMacroEntities[pIdx];
        edges.push({ from: source, to: entOffset + pIdx, cap: remainingMacroMB[eid], cost: 0 });
      }

      for (let pIdx = 0; pIdx < P; pIdx++) {
        const eid = activeMacroEntities[pIdx];
        for (let mIdx = 0; mIdx < M; mIdx++) {
          const prov = tierProvs[mIdx];
          const pInfo = byProvinceEntity[prov.id];
          const prox = pInfo.quotaProximity[eid] || 0;
          const tieBreak =
            pInfo.quota > 1e-9
              ? Math.min(0.99, (pInfo.entityAbsVotes[eid] || 0) / ((pInfo.s1[eid] + 1) * pInfo.quota))
              : 0;
          const primaryCost = -Math.round(prox * 1000000 + tieBreak * 100);

          edges.push({
            from: entOffset + pIdx,
            to: provOffset + mIdx,
            cap: 1,
            cost: primaryCost,
            meta: { type: 'assign', eid, provId: prov.id, isOverflow: false, priorityTier: tier },
          });

          if (pInfo.openSeats > 1) {
            edges.push({
              from: entOffset + pIdx,
              to: provOffset + mIdx,
              cap: pInfo.openSeats - 1,
              cost: 100000000 + primaryCost,
              meta: { type: 'assign', eid, provId: prov.id, isOverflow: true, priorityTier: tier },
            });
          }
        }
      }

      for (let mIdx = 0; mIdx < M; mIdx++) {
        const prov = tierProvs[mIdx];
        edges.push({ from: provOffset + mIdx, to: sink, cap: byProvinceEntity[prov.id].openSeats, cost: 0 });
      }

      const { adj } = solveMinCostMaxFlow(nodeCount, source, sink, edges);

      for (let pIdx = 0; pIdx < P; pIdx++) {
        const u = entOffset + pIdx;
        for (const edge of adj[u]) {
          if (edge.flow > 0 && edge.meta && edge.meta.type === 'assign') {
            const { eid, provId, isOverflow, priorityTier } = edge.meta;
            const pInfo = byProvinceEntity[provId];
            pInfo.macroS3[eid] += edge.flow;
            remainingMacroMB[eid] -= edge.flow;
            for (let k = 0; k < edge.flow; k++) {
              pInfo.mbEntityRecords.push({
                eid,
                remVote: pInfo.remainderVotes[eid] || 0,
                quota: pInfo.quota || 0,
                proximity: pInfo.quotaProximity[eid] || 0,
                isOverflow,
                priorityTier,
              });
            }
          }
        }
      }
    }
  }

  // =====================================================================
  // 4B. AŞAMA (İTTİFAK İÇİ HESAP): Her partinin ülke kontenjanı (f_p) ve
  //     illerdeki direkt MV'leri (d_i,p) + ittifak içi fazla direkt eksiltme
  // =====================================================================
  const partyToEntity = {};
  for (const ent of entityList) {
    for (const m of ent.members) partyToEntity[m] = ent;
  }

  const nationalTargetSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const partyFinalTarget = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  const partyDirectRawTotal = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  const partyDirectTotal = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  const partyInnerDedTotal = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  const overhangByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const overhangCutByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const innerAwardLogs = {};

  // 1) Parti bazlı ülke geneli kontenjanlar (ittifak içi ulusal D'Hondt)
  for (const ent of entityList) {
    if (ent.type === 'party') {
      const pid = ent.id;
      nationalTargetSeats[pid] = entityFinalTarget[pid] || 0;
      partyFinalTarget[pid] = entityFinalTarget[pid] || 0;
      overhangByParty[pid] = entityOverhang[pid] || 0;
      overhangCutByParty[pid] = entityOverhangCut[pid] || 0;
    } else {
      const natMemberVotes = {};
      for (const m of ent.members) natMemberVotes[m] = totalNationalPartyVotes[m] || 0;
      const { seats: innerTargets, awardLog: innerLog } = computeNationalDHondtWithLog(
        natMemberVotes,
        entityFinalTarget[ent.id] || 0,
        ent.members
      );
      innerAwardLogs[ent.id] = innerLog;
      for (const m of ent.members) {
        nationalTargetSeats[m] = innerTargets[m] || 0;
        partyFinalTarget[m] = innerTargets[m] || 0;
      }
    }
  }

  // 2) Her ilde parti bazlı direkt MV'ler (ittifak içi il D'Hondt) ve boş ittifak kontenjanları
  const byProvinceParty = {};
  for (const prov of provincesList) {
    const pInfo = byProvinceEntity[prov.id];
    const dRaw = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    const dCur = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    const dDed = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    const s3Final = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    // Her ilde her birim için boş bakiye kontenjanı (başlangıçta makro 4a SPFA ataması kadar)
    const entityOpenSlots = Object.fromEntries(entityIds.map((eid) => [eid, pInfo.macroS3[eid] || 0]));
    let lockedPartyId = null;

    for (const ent of entityList) {
      const eid = ent.id;
      const eS1Raw = pInfo.s1Raw[eid] || 0;
      const eS1 = pInfo.s1[eid] || 0;

      if (ent.type === 'party') {
        const pid = ent.id;
        dRaw[pid] = eS1Raw;
        dCur[pid] = eS1;
        dDed[pid] = pInfo.ded[eid] || 0;
        if (pInfo.lockedEntityId === eid) lockedPartyId = pid;
      } else {
        const distRaw = distributeAllianceSeatsOrdered(pInfo.partyAbsVotes, eS1Raw, ent.members);
        const distCur = distributeAllianceSeatsOrdered(pInfo.partyAbsVotes, eS1, ent.members);
        for (const m of ent.members) {
          dRaw[m] = distRaw.seats[m] || 0;
          dCur[m] = distCur.seats[m] || 0;
          // Makro 3. aşama eksiltmesinin bu ortağa yansıması
          dDed[m] = Math.max(0, dRaw[m] - dCur[m]);
        }
        if (pInfo.lockedEntityId === eid) {
          // İttifak bu ilin birincisiyse, ittifak içinde o ilde en yüksek oy alan ortak korumalı 1. partidir
          lockedPartyId = distCur.order[0] || ent.members.slice().sort((a, b) => (pInfo.partyAbsVotes[b] || 0) - (pInfo.partyAbsVotes[a] || 0))[0];
        }
      }
    }

    for (const pid of eligibleIds) {
      partyDirectRawTotal[pid] += dRaw[pid];
      partyDirectTotal[pid] += dCur[pid];
    }

    byProvinceParty[prov.id] = {
      dRaw,
      dCur,
      dDed,
      s3Final,
      entityOpenSlots,
      finalOpenSeats: pInfo.openSeats,
      lockedPartyId,
      remainderVotes: {},
      quotaProximity: {},
      mbAssignments: [],
      innerDeductionRecords: [],
    };
  }

  // 3) İttifak İçi 3. Aşama: İllerdeki direkt MV toplamı ulusal iç kontenjanını aşan ortaklardan eksiltme
  //    Eksiltilen her direkt vekil, o ilde kendi ittifakının boş kontenjan havuzuna (+1) eklenir!
  if (isAlliancePoolActive) {
    for (const ent of entityList) {
      if (ent.type !== 'alliance' || ent.members.length <= 1) continue;

      for (const pid of ent.members) {
        let excess = partyDirectTotal[pid] - (partyFinalTarget[pid] || 0);
        while (excess > 0) {
          let bestProv = null;
          let bestTier = Infinity;
          let bestMargin = Infinity;
          let bestAbsVote = Infinity;

          for (const prov of provincesList) {
            const pInfo = byProvinceEntity[prov.id];
            const pp = byProvinceParty[prov.id];
            const lockedFloor = pp.lockedPartyId === pid ? 1 : 0;
            const currentDirect = pp.dCur[pid] || 0;
            if (currentDirect <= lockedFloor) continue;

            const tier = getMilliBakiyeDeductionTier(prov.mv);
            // Son kazanılan direkt vekilin D'Hondt gücünün il kotasına oranı (ne kadar küçükse o kadar zayıf)
            const absV = pInfo.partyAbsVotes[pid] || 0;
            const lastQuotientRatio = pInfo.quota > 1e-9 ? (absV / currentDirect) / pInfo.quota : 0;

            if (
              tier < bestTier ||
              (tier === bestTier &&
                (lastQuotientRatio < bestMargin - 1e-9 ||
                  (Math.abs(lastQuotientRatio - bestMargin) <= 1e-9 && absV < bestAbsVote)))
            ) {
              bestTier = tier;
              bestMargin = lastQuotientRatio;
              bestAbsVote = absV;
              bestProv = prov;
            }
          }

          if (!bestProv) break;

          const pInfo = byProvinceEntity[bestProv.id];
          const pp = byProvinceParty[bestProv.id];
          const prevDirect = pp.dCur[pid];

          pp.dCur[pid] -= 1;
          pp.dDed[pid] += 1;
          // Boşalan koltuk o ilde kendi ittifakının boş kontenjan havuzuna eklenir
          pp.entityOpenSlots[ent.id] = (pp.entityOpenSlots[ent.id] || 0) + 1;
          pp.finalOpenSeats += 1;
          partyDirectTotal[pid] -= 1;
          partyInnerDedTotal[pid] += 1;
          deductedTotalSeats += 1;
          excess -= 1;

          const partyObj = PARTY_MAP[pid];
          const rec = {
            entityId: ent.id,
            partyId: pid,
            allianceId: ent.id,
            allianceName: ent.name,
            displayName: `${partyObj.short} (${ent.name} iç)`,
            displayColor: partyObj.color,
            unitId: bestProv.id,
            provId: bestProv.provId ?? bestProv.id,
            regionId: bestProv.regionId || null,
            plate: bestProv.plate,
            provName: bestProv.name,
            provMv: bestProv.mv,
            priorityTier: bestTier,
            prevDirect,
            newDirect: pp.dCur[pid],
            quotaUnits: pInfo.quota > 1e-9 ? (pInfo.partyAbsVotes[pid] || 0) / pInfo.quota : 0,
            lastSeatMargin: bestMargin,
            absVote: pInfo.partyAbsVotes[pid] || 0,
            quota: pInfo.quota || 0,
            scope: 'innerAlliance',
          };
          pp.innerDeductionRecords.push(rec);
          pInfo.deductionRecords.push(rec);
          rawDeductions.push(rec);
        }
      }

      // İttifak içi korumalı birincilik istisnası (overhang) oluştuysa ittifak içinde dengele
      let innerOverhang = 0;
      for (const pid of ent.members) {
        if (partyDirectTotal[pid] > partyFinalTarget[pid]) {
          const oh = partyDirectTotal[pid] - partyFinalTarget[pid];
          overhangByParty[pid] += oh;
          innerOverhang += oh;
          totalOverhang += oh;
          partyFinalTarget[pid] = partyDirectTotal[pid];
        }
      }
      if (innerOverhang > 0) {
        const innerLog = innerAwardLogs[ent.id] || [];
        for (let idx = innerLog.length - 1; idx >= 0 && innerOverhang > 0; idx--) {
          const cutPid = innerLog[idx].eid;
          if (partyFinalTarget[cutPid] > partyDirectTotal[cutPid]) {
            partyFinalTarget[cutPid] -= 1;
            overhangCutByParty[cutPid] += 1;
            innerOverhang -= 1;
          }
        }
      }
      // Güncel nihai parti hedeflerini raporlamaya yansıt
      for (const pid of ent.members) {
        nationalTargetSeats[pid] = partyFinalTarget[pid];
      }
    }
  }

  // Her partinin nihai bakiye ihtiyacı (b_p = f'_p - d'_p) ve her ildeki bireysel Kota Yakınlığı
  const partyMBNeed = Object.fromEntries(eligibleIds.map((pid) => [pid, 0]));
  let stage1TotalSeats = 0;
  let nationalRemainderPool = 0;

  for (const pid of eligibleIds) {
    stage1TotalSeats += partyDirectTotal[pid];
    const need = Math.max(0, partyFinalTarget[pid] - partyDirectTotal[pid]);
    partyMBNeed[pid] = need;
    nationalRemainderPool += need;
  }

  for (const prov of provincesList) {
    const pInfo = byProvinceEntity[prov.id];
    const pp = byProvinceParty[prov.id];
    for (const pid of eligibleIds) {
      if (pInfo.quota > 1e-9) {
        const absV = pInfo.partyAbsVotes[pid] || 0;
        const remVote = Math.max(0, absV - pp.dCur[pid] * pInfo.quota);
        pp.remainderVotes[pid] = remVote;
        pp.quotaProximity[pid] = Math.min(0.999999, remVote / pInfo.quota);
      } else {
        pp.remainderVotes[pid] = 0;
        pp.quotaProximity[pid] = 0;
      }
    }

    // 4B ittifak içi eksiltme sonrası ittifakların fiili artık oy ve kota yakınlıklarını güncelle
    pp.allianceRemainderVotes = {};
    pp.allianceQuotaProximity = {};
    pp.allianceQuotaProximityRaw = {};
    for (const ent of entityList) {
      if (ent.type !== 'alliance' || ent.members.length <= 1) continue;
      const actualAllDirect = ent.members.reduce((acc, m) => acc + (pp.dCur[m] || 0), 0);
      if (pInfo.quota > 1e-9) {
        const effRem = Math.max(0, (pInfo.entityAbsVotes[ent.id] || 0) - actualAllDirect * pInfo.quota);
        const rawProx = effRem / pInfo.quota;
        pp.allianceRemainderVotes[ent.id] = effRem;
        pp.allianceQuotaProximityRaw[ent.id] = rawProx;
        pp.allianceQuotaProximity[ent.id] = Math.min(1, rawProx);
      } else {
        pp.allianceRemainderVotes[ent.id] = 0;
        pp.allianceQuotaProximityRaw[ent.id] = 0;
        pp.allianceQuotaProximity[ent.id] = 0;
      }
    }
  }

  // =====================================================================
  // 4C. AŞAMA (İTTİFAK KOTA YAKINLIĞINA GÖRE SIRALI YEREL DAĞITIM):
  //     - Çok partili ittifak yoksa makro SPFA sonuçlarını doğrudan kullan.
  //     - Çok partili ittifak aktifse ittifakların boş kontenjanı olan iller
  //       2 MV -> 3 MV -> Diğerleri katmanları içinde ittifak kota yakınlığına
  //       göre yüksekten küçüğe tek tek gezilir; sırası gelen ilde diğer illere
  //       bakılmadan o ittifak içinde o ildeki kotaya en yakın partiye vekil verilir.
  // =====================================================================
  const allAssignments = [];

  if (!isAlliancePoolActive) {
    // İttifak havuzu kapalı: makro SPFA zaten tekil partiler üzerinde 2 MV -> 3 MV -> Diğerleri önceliğiyle optimal sonucu buldu
    for (const prov of provincesList) {
      const pInfo = byProvinceEntity[prov.id];
      const pp = byProvinceParty[prov.id];
      const tier = getMilliBakiyeDistributionTier(prov.mv);
      for (const rec of pInfo.mbEntityRecords) {
        const pid = rec.eid;
        pp.s3Final[pid] += 1;
        const outRec = {
          partyId: pid,
          allianceId: null,
          allianceName: null,
          usedAllianceSlot: false,
          unitId: prov.id,
          provId: prov.provId ?? prov.id,
          regionId: prov.regionId || null,
          plate: prov.plate,
          provName: prov.name,
          provMv: prov.mv,
          priorityTier: rec.priorityTier !== undefined ? rec.priorityTier : tier,
          remVote: rec.remVote,
          quota: rec.quota,
          proximity: rec.proximity,
          allianceRemVote: null,
          allianceProximity: null,
          allianceProximityRaw: null,
          isOverflow: rec.isOverflow,
          assignOrder: allAssignments.length + 1,
        };
        pp.mbAssignments.push(outRec);
        allAssignments.push(outRec);
      }
    }
  } else {
    const remainingPartyMB = Object.fromEntries(eligibleIds.map((pid) => [pid, partyMBNeed[pid] || 0]));
    const provRemainingOpen = Object.fromEntries(
      provincesList.map((prov) => [prov.id, byProvinceParty[prov.id].finalOpenSeats || 0])
    );

    // Sırası gelen ilde diğer illere bakmadan aday partiler arasından o ildeki kotaya en yakın olanı seç
    const pickLocalBestParty = (prov, candidateIds) => {
      const pInfo = byProvinceEntity[prov.id];
      const pp = byProvinceParty[prov.id];
      let bestPid = null;
      let bestProx = -1;
      let bestTie = -1;
      let bestAbs = -1;
      let bestRemVote = 0;

      for (const pid of candidateIds) {
        const curSeats = (pp.dCur[pid] || 0) + (pp.s3Final[pid] || 0);
        const absV = pInfo.partyAbsVotes[pid] || 0;
        const remVote = pInfo.quota > 1e-9 ? Math.max(0, absV - curSeats * pInfo.quota) : 0;
        const prox = pInfo.quota > 1e-9 ? Math.min(0.999999, remVote / pInfo.quota) : 0;
        const dhondtTie = pInfo.quota > 1e-9 ? absV / ((curSeats + 1) * pInfo.quota) : 0;

        if (
          bestPid === null ||
          prox > bestProx + 1e-9 ||
          (Math.abs(prox - bestProx) <= 1e-9 &&
            (dhondtTie > bestTie + 1e-9 ||
              (Math.abs(dhondtTie - bestTie) <= 1e-9 && absV > bestAbs)))
        ) {
          bestPid = pid;
          bestProx = prox;
          bestTie = dhondtTie;
          bestAbs = absV;
          bestRemVote = remVote;
        }
      }

      return bestPid ? { pid: bestPid, remVote: bestRemVote, proximity: bestProx } : null;
    };

    const recordAssignment = (prov, tier, pick, usedAllianceSlot) => {
      const pInfo = byProvinceEntity[prov.id];
      const pp = byProvinceParty[prov.id];
      const pid = pick.pid;
      const ent = partyToEntity[pid];
      const isMultiAll = Boolean(ent && ent.type === 'alliance' && ent.members.length > 1);
      const isOverflow = (pp.s3Final[pid] || 0) > 0;

      pp.s3Final[pid] += 1;
      remainingPartyMB[pid] -= 1;
      provRemainingOpen[prov.id] -= 1;

      const outRec = {
        partyId: pid,
        allianceId: isMultiAll ? ent.id : null,
        allianceName: isMultiAll ? ent.name : null,
        usedAllianceSlot: Boolean(usedAllianceSlot && isMultiAll),
        unitId: prov.id,
        provId: prov.provId ?? prov.id,
        regionId: prov.regionId || null,
        plate: prov.plate,
        provName: prov.name,
        provMv: prov.mv,
        priorityTier: tier,
        remVote: pick.remVote,
        quota: pInfo.quota || 0,
        proximity: pick.proximity,
        allianceRemVote: isMultiAll
          ? (pp.allianceRemainderVotes[ent.id] ?? (pInfo.remainderVotes[ent.id] || 0))
          : null,
        allianceProximity: isMultiAll
          ? (pp.allianceQuotaProximity[ent.id] ?? (pInfo.quotaProximity[ent.id] || 0))
          : null,
        allianceProximityRaw: isMultiAll
          ? (pp.allianceQuotaProximityRaw[ent.id] ?? (pInfo.quotaProximity[ent.id] || 0))
          : null,
        isOverflow,
        assignOrder: allAssignments.length + 1,
      };
      pp.mbAssignments.push(outRec);
      allAssignments.push(outRec);
    };

    // 1. GEÇİŞ: Her birimin (ittifak veya tekil parti) kendi boş bakiye kontenjanlarını
    //           2 MV -> 3 MV -> Diğerleri ve ittifak kota yakınlığı (yüksekten küçüğe) sırasıyla gez
    const slotTasks = [];
    for (const prov of provincesList) {
      const pInfo = byProvinceEntity[prov.id];
      const pp = byProvinceParty[prov.id];
      const tier = getMilliBakiyeDistributionTier(prov.mv);
      for (const ent of entityList) {
        const cap = pp.entityOpenSlots[ent.id] || 0;
        if (cap <= 0) continue;
        const isMultiAll = ent.type === 'alliance' && ent.members.length > 1;
        const allProxRaw = isMultiAll
          ? (pp.allianceQuotaProximityRaw[ent.id] ?? (pInfo.quotaProximity[ent.id] || 0))
          : (pInfo.quotaProximity[ent.id] || 0);
        const allRem = isMultiAll
          ? (pp.allianceRemainderVotes[ent.id] ?? (pInfo.remainderVotes[ent.id] || 0))
          : (pInfo.remainderVotes[ent.id] || 0);

        slotTasks.push({
          tier,
          allProxRaw,
          allRem,
          prov,
          ent,
          cap,
        });
      }
    }

    slotTasks.sort(
      (a, b) =>
        (a.tier - b.tier) ||
        (Math.abs(b.allProxRaw - a.allProxRaw) > 1e-9 ? b.allProxRaw - a.allProxRaw : 0) ||
        (b.allRem - a.allRem) ||
        ((a.prov.sortKey ?? Number(a.prov.id) ?? 0) - (b.prov.sortKey ?? Number(b.prov.id) ?? 0))
    );

    for (const task of slotTasks) {
      const { prov, ent, cap, tier } = task;
      for (let slotIdx = 0; slotIdx < cap; slotIdx++) {
        if ((provRemainingOpen[prov.id] || 0) <= 0) break;
        const candidates = ent.members.filter((m) => (remainingPartyMB[m] || 0) > 0);
        if (candidates.length === 0) break;
        const pick = pickLocalBestParty(prov, candidates);
        if (!pick) break;
        recordAssignment(prov, tier, pick, true);
      }
    }

    // 2. GEÇİŞ (Yedek): Ekstrem overhang durumlarında hâlâ açık koltuk ve kalan parti hakkı varsa
    for (let tier = 0; tier <= 2; tier++) {
      const openInTier = provincesList.filter(
        (prov) => (provRemainingOpen[prov.id] || 0) > 0 && getMilliBakiyeDistributionTier(prov.mv) === tier
      );
      if (openInTier.length === 0) continue;

      for (const prov of openInTier) {
        while ((provRemainingOpen[prov.id] || 0) > 0) {
          const candidates = eligibleIds.filter((pid) => (remainingPartyMB[pid] || 0) > 0);
          if (candidates.length === 0) break;
          const pick = pickLocalBestParty(prov, candidates);
          if (!pick) break;
          recordAssignment(prov, tier, pick, false);
        }
      }
    }
  }

  // =====================================================================
  // 5. AŞAMA: Nihai Parti ve İl Sonuçlarını Paketle
  // =====================================================================
  const seatsTotal = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const stage1RawSeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const stage1SeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const deductedSeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const nationalRemainderSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const byProvince = {};

  for (const prov of provincesList) {
    const pInfo = byProvinceEntity[prov.id];
    const pp = byProvinceParty[prov.id];
    const seats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));

    for (const pid of eligibleIds) {
      seats[pid] = (pp.dCur[pid] || 0) + (pp.s3Final[pid] || 0);
      seatsTotal[pid] += seats[pid];
      stage1RawSeatsByParty[pid] += pp.dRaw[pid] || 0;
      stage1SeatsByParty[pid] += pp.dCur[pid] || 0;
      deductedSeatsByParty[pid] += pp.dDed[pid] || 0;
      nationalRemainderSeats[pid] += pp.s3Final[pid] || 0;
    }

    // İl bazında çok partili ittifak dökümü (direkt + bakiye kırılımıyla)
    const allianceBreakdown = [];
    for (const ent of entityList) {
      if (ent.type !== 'alliance' || ent.members.length <= 1) continue;
      const memberSeatsObj = {};
      const memberDirectObj = {};
      const memberMBObj = {};
      let totalAllSeats = 0;
      let totalAllDirect = 0;
      let totalAllMB = 0;

      for (const m of ent.members) {
        const md = pp.dCur[m] || 0;
        const mmb = pp.s3Final[m] || 0;
        memberDirectObj[m] = md;
        memberMBObj[m] = mmb;
        memberSeatsObj[m] = md + mmb;
        totalAllDirect += md;
        totalAllMB += mmb;
        totalAllSeats += md + mmb;
      }

      const allianceVotePct = ent.members.reduce((acc, m) => acc + (pInfo.pctObj[m] || 0), 0);
      allianceBreakdown.push({
        id: ent.id,
        name: ent.name,
        color: ent.color,
        votePct: allianceVotePct,
        totalSeats: totalAllSeats,
        stage1Seats: totalAllDirect,
        stage3Seats: totalAllMB,
        macroDirectSeats: pInfo.s1[ent.id] || 0,
        macroOpenSlots: pp.entityOpenSlots[ent.id] || 0,
        deductedSeats: pInfo.ded[ent.id] || 0,
        remVote: pp.allianceRemainderVotes
          ? (pp.allianceRemainderVotes[ent.id] ?? (pInfo.remainderVotes[ent.id] || 0))
          : (pInfo.remainderVotes[ent.id] || 0),
        quotaProximity: pp.allianceQuotaProximity
          ? (pp.allianceQuotaProximity[ent.id] ?? (pInfo.quotaProximity[ent.id] || 0))
          : (pInfo.quotaProximity[ent.id] || 0),
        memberSeats: memberSeatsObj,
        memberDirectSeats: memberDirectObj,
        memberMBSeats: memberMBObj,
        members: ent.members,
      });
    }

    const totalDirectInProv = eligibleIds.reduce((acc, pid) => acc + (pp.dCur[pid] || 0), 0);

    byProvince[prov.id] = {
      seats,
      stage1RawSeats: pp.dRaw,
      stage1Seats: pp.dCur,
      deductedSeats: pp.dDed,
      stage3Seats: pp.s3Final,
      lockedPartyId: pp.lockedPartyId,
      gotFirstPlaceGuarantee: pInfo.gotFirstPlaceGuarantee,
      assignedCount: totalDirectInProv,
      openSeats: pp.finalOpenSeats,
      quota: pInfo.quota,
      absVotes: pInfo.partyAbsVotes,
      remainderVotes: pp.remainderVotes,
      quotaProximity: pp.quotaProximity,
      mbAssignments: pp.mbAssignments,
      mbDeductionRecords: pInfo.deductionRecords,
      allianceBreakdown,
    };
  }

  const getPrimaryProx = (rec) =>
    rec.allianceProximity !== null && rec.allianceProximity !== undefined
      ? rec.allianceProximity
      : rec.proximity;

  const getPrimaryProxRaw = (rec) =>
    rec.allianceProximityRaw !== null && rec.allianceProximityRaw !== undefined
      ? rec.allianceProximityRaw
      : getPrimaryProx(rec);

  allAssignments.sort(
    (a, b) =>
      ((a.priorityTier ?? 2) - (b.priorityTier ?? 2)) ||
      (Math.abs(getPrimaryProxRaw(b) - getPrimaryProxRaw(a)) > 1e-9
        ? getPrimaryProxRaw(b) - getPrimaryProxRaw(a)
        : 0) ||
      ((a.assignOrder ?? 0) - (b.assignOrder ?? 0)) ||
      (b.proximity - a.proximity) ||
      (b.remVote - a.remVote)
  );
  rawDeductions.sort(
    (a, b) =>
      ((a.priorityTier ?? 2) - (b.priorityTier ?? 2)) ||
      (a.lastSeatMargin - b.lastSeatMargin) ||
      (a.absVote - b.absVote)
  );

  const avgProximityPct =
    allAssignments.length > 0
      ? (allAssignments.reduce((acc, a) => acc + getPrimaryProx(a), 0) / allAssignments.length) * 100
      : 0;
  const avgPartyProximityPct =
    allAssignments.length > 0
      ? (allAssignments.reduce((acc, a) => acc + a.proximity, 0) / allAssignments.length) * 100
      : 0;

  const nationalCutoffQuotient = awardLog.length > 0 ? awardLog[awardLog.length - 1].quotient : 0;

  return {
    seatsTotal,
    nationalTargetSeats,
    stage1RawSeatsByParty,
    stage1SeatsByParty,
    deductedSeatsByParty,
    deductedTotalSeats,
    nationalRemainderSeats,
    overhangByParty,
    overhangCutByParty,
    totalOverhang,
    entityOverhang,
    isAlliancePoolActive,
    stage1TotalSeats,
    nationalRemainderPool,
    nationalQuota: nationalCutoffQuotient,
    byProvince,
    allAssignments,
    mbDeductions: rawDeductions,
    avgProximityPct,
    avgPartyProximityPct,
  };
}

function computeDHondt(votesObj, seatCount, eligibleIds) {
  const seats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  for (let s = 0; s < seatCount; s++) {
    let bestParty = null;
    let bestQuotient = -1;
    for (const pid of eligibleIds) {
      const v = votesObj[pid] || 0;
      const q = v / (seats[pid] + 1);
      if (q > bestQuotient) {
        bestQuotient = q;
        bestParty = pid;
      }
    }
    if (bestParty) seats[bestParty]++;
  }
  return seats;
}

function computeDHondtWithAlliances(votesObj, seatCount, eligibleIds, entities) {
  const seats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const allianceBreakdown = [];

  const hasMulti = entities && entities.some((e) => e.type === 'alliance' && e.members.length > 1);
  if (!hasMulti) {
    return { seats: computeDHondt(votesObj, seatCount, eligibleIds), allianceBreakdown };
  }

  const entityVotes = {};
  const entitySeats = {};
  for (const ent of entities) {
    entityVotes[ent.id] = ent.members.reduce((acc, m) => acc + (votesObj[m] || 0), 0);
    entitySeats[ent.id] = 0;
  }

  // 1. Aşama: Birimler arasında D'Hondt
  for (let s = 0; s < seatCount; s++) {
    let bestId = null;
    let bestQ = -1;
    for (const ent of entities) {
      const v = entityVotes[ent.id] || 0;
      const q = v / (entitySeats[ent.id] + 1);
      if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestId && v > (entityVotes[bestId] || 0))) {
        bestQ = q;
        bestId = ent.id;
      }
    }
    if (bestId) entitySeats[bestId]++;
  }

  // 2. Aşama: İttifak içi D'Hondt
  for (const ent of entities) {
    const eTotal = entitySeats[ent.id] || 0;
    if (ent.type === 'party') {
      seats[ent.id] = eTotal;
    } else {
      const inner = distributeAllianceSeatsOrdered(votesObj, eTotal, ent.members);
      for (const m of ent.members) {
        seats[m] = inner.seats[m] || 0;
      }
      allianceBreakdown.push({
        id: ent.id,
        name: ent.name,
        color: ent.color,
        votePct: entityVotes[ent.id],
        totalSeats: eTotal,
        stage1Seats: eTotal,
        stage3Seats: 0,
        deductedSeats: 0,
        memberSeats: inner.seats,
        members: ent.members,
      });
    }
  }

  return { seats, allianceBreakdown };
}

/**
 * 87 Seçim Çevresini oluşturur:
 * - İstanbul (3 bölge), Ankara (3 bölge), İzmir (2 bölge) ve Bursa (2 bölge) için
 *   her bölgenin oyu, kapsadığı ilçelerin sonuçlarından (geçerli oy ağırlıklı) hesaplanır.
 * - Diğer 77 il tek seçim çevresi olarak eklenir. Toplam 87 seçim çevresi, 600 MV.
 */
function aggregateDistrictsToRegionVotes(districtsMap, districtIds, useBase = false, fallbackVotesObj = null, fallbackTotalVotes = 0) {
  const activeIds = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  const sums = Object.fromEntries(activeIds.map((pid) => [pid, 0]));
  let totalVotes = 0;
  let foundCount = 0;

  if (districtsMap && Array.isArray(districtIds)) {
    for (const did of districtIds) {
      const entry = districtsMap[did];
      if (!entry) continue;
      const dist = entry.district || entry;
      const pctObj = useBase
        ? (entry.effBase || computeEffectiveRegionBase(dist.base, activeIds))
        : entry.simVotes;
      if (!pctObj) continue;
      const v = Math.max(0, Number(useBase ? dist.votes : entry.votes ?? dist.votes) || 0);
      totalVotes += v;
      foundCount += 1;
      for (const pid of activeIds) {
        sums[pid] += ((pctObj[pid] || 0) / 100) * v;
      }
    }
  }

  if (foundCount === 0 || totalVotes <= 1e-9) {
    return {
      votes: Math.max(1, Math.round(fallbackTotalVotes || 0)),
      pctObj: fallbackVotesObj ? { ...fallbackVotesObj } : Object.fromEntries(activeIds.map((pid) => [pid, 0])),
    };
  }

  const pctObj = {};
  for (const pid of activeIds) {
    pctObj[pid] = (sums[pid] / totalVotes) * 100;
  }
  return { votes: totalVotes, pctObj };
}

function buildElectoralConstituencies(provinceResults, districtDemos, useBase = false) {
  const allDistData = getProvinceDistrictsDataMap();
  const activeIds = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  const units = [];

  for (const prov of PROVINCES) {
    const regConfigs = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(prov.id) : null;
    const provRes = provinceResults ? provinceResults[prov.id] : null;
    const provEffBase = provRes?.effBase || computeEffectiveRegionBase(prov.base, activeIds);
    const provPct = useBase ? provEffBase : (provRes ? provRes.simVotes : provEffBase);

    if (regConfigs && regConfigs.length > 1) {
      const dSim = districtDemos ? districtDemos[prov.id] : null;
      let distLookup = null;
      if (!useBase && dSim && dSim.districtResults) {
        distLookup = dSim.districtResults;
      } else if (allDistData && allDistData[prov.id] && Array.isArray(allDistData[prov.id].districts)) {
        distLookup = Object.fromEntries(allDistData[prov.id].districts.map((d) => [d.id, { district: d, simVotes: d.base }]));
      }

      for (const reg of regConfigs) {
        const fallbackVotes = prov.votes * (reg.mv / Math.max(1, prov.mv));
        const aggSim = aggregateDistrictsToRegionVotes(
          distLookup,
          reg.districtIds,
          useBase,
          provPct,
          fallbackVotes
        );
        const baseLookup = allDistData && allDistData[prov.id]
          ? Object.fromEntries(allDistData[prov.id].districts.map((d) => [d.id, { district: d, simVotes: d.base }]))
          : distLookup;
        const aggBase = aggregateDistrictsToRegionVotes(
          baseLookup,
          reg.districtIds,
          true,
          provEffBase,
          fallbackVotes
        );

        units.push({
          id: reg.id,
          sortKey: prov.id * 10 + reg.regionNo,
          provId: prov.id,
          regionId: reg.id,
          regionNo: reg.regionNo,
          plate: prov.plate,
          name: reg.name,
          shortName: reg.shortName,
          mv: reg.mv,
          votes: aggSim.votes,
          districtIds: reg.districtIds,
          simVotes: aggSim.pctObj,
          baseVotes: aggBase.pctObj,
          isMultiRegionUnit: true,
        });
      }
    } else {
      units.push({
        id: String(prov.id),
        sortKey: prov.id * 10,
        provId: prov.id,
        regionId: null,
        regionNo: 0,
        plate: prov.plate,
        name: prov.name,
        shortName: prov.name,
        mv: prov.mv,
        votes: (!useBase && provRes && provRes.votes) || prov.votes,
        districtIds: null,
        simVotes: provPct,
        baseVotes: provEffBase,
        isMultiRegionUnit: false,
      });
    }
  }

  return units;
}

function aggregateAllianceBreakdowns(regionBreakdowns) {
  const byId = {};
  for (const list of regionBreakdowns) {
    for (const ab of list || []) {
      if (!byId[ab.id]) {
        byId[ab.id] = {
          id: ab.id,
          name: ab.name,
          color: ab.color,
          votePct: 0,
          _weightedVotes: 0,
          _totalVotes: 0,
          totalSeats: 0,
          stage1Seats: 0,
          stage3Seats: 0,
          macroDirectSeats: 0,
          macroOpenSlots: 0,
          deductedSeats: 0,
          remVote: 0,
          quotaProximity: null,
          memberSeats: Object.fromEntries((ab.members || []).map((m) => [m, 0])),
          memberDirectSeats: Object.fromEntries((ab.members || []).map((m) => [m, 0])),
          memberMBSeats: Object.fromEntries((ab.members || []).map((m) => [m, 0])),
          members: ab.members || [],
        };
      }
      const acc = byId[ab.id];
      acc.totalSeats += ab.totalSeats || 0;
      acc.stage1Seats += ab.stage1Seats || 0;
      acc.stage3Seats += ab.stage3Seats || 0;
      acc.macroDirectSeats += ab.macroDirectSeats || 0;
      acc.macroOpenSlots += ab.macroOpenSlots || 0;
      acc.deductedSeats += ab.deductedSeats || 0;
      acc.remVote += ab.remVote || 0;
      for (const m of acc.members) {
        acc.memberSeats[m] = (acc.memberSeats[m] || 0) + (ab.memberSeats?.[m] || 0);
        acc.memberDirectSeats[m] = (acc.memberDirectSeats[m] || 0) + (ab.memberDirectSeats?.[m] ?? ab.memberSeats?.[m] ?? 0);
        acc.memberMBSeats[m] = (acc.memberMBSeats[m] || 0) + (ab.memberMBSeats?.[m] || 0);
      }
    }
  }
  return Object.values(byId);
}

function computeBaselineSeats(thresholdEnabled, seatSystem = 'dhondt', alliances = [], allianceMode = 'thresholdOnly') {
  const activeIds = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  const baseNational = computeEffectiveNationalBase(activeIds);
  const entityCtx = buildElectionEntities(baseNational, thresholdEnabled, alliances, allianceMode);
  const eligible = entityCtx.eligibleIds;
  const entities = entityCtx.entities;
  const constituencies = buildElectoralConstituencies(null, null, true);

  if (seatSystem === 'milliBakiye') {
    return computeMilliBakiye(constituencies, (unit) => unit.baseVotes, eligible, entities).seatsTotal;
  }

  const totals = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  for (const unit of constituencies) {
    const { seats: s } = computeDHondtWithAlliances(unit.baseVotes, unit.mv, eligible, entities);
    for (const pid of Object.keys(s)) totals[pid] += s[pid];
  }
  return totals;
}

/*************************************************************************
 * 6. KAYIP-PAYLAŞIM SWING, OY DAĞITIM GRUPLARI VE ANA SİMÜLASYON MOTORU
 *    (2 AŞAMALI HİYERARŞİK KAYIP-PAYLAŞIM + DİRİCHLET + IPF + İTTİFAK)
 *************************************************************************/

/**
 * Kayıp-Paylaşım Swing Prosedürü (Loss-Redistribution Swing):
 * - Baz oyuna göre düşenler (target < base):
 *     oran r_k = target_k / base_k; ilde yeni oy = provBase_k * r_k
 *     ilde düşen oy = provBase_k - yeni_oy (toplamı: il düşüş havuzu L_i)
 * - Baz oyuna göre sabit kalanlar (target == base):
 *     ilde yeni oy = provBase_k
 * - Baz oyuna göre artanlar (target > base):
 *     ülke geneli toplam artış G = sum(target_k - base_k) (= toplam düşüş D)
 *     artan k'nın payı s_k = (target_k - base_k) / G
 *     ilde yeni oy = provBase_k + L_i * s_k
 */
function applyLossRedistributionSwing(keys, nationalBase, nationalTarget, provBase) {
  let totalDropNat = 0;
  let totalGainNat = 0;
  const diffs = {};
  const ratios = {};

  for (const k of keys) {
    const b = Math.max(0, Number(nationalBase[k]) || 0);
    const t = Math.max(0, Number(nationalTarget[k]) || 0);
    const d = t - b;
    diffs[k] = d;
    if (d < -1e-9) {
      totalDropNat += -d;
      ratios[k] = b > 1e-9 ? t / b : 0;
    } else if (d > 1e-9) {
      totalGainNat += d;
      ratios[k] = 1;
    } else {
      ratios[k] = 1;
    }
  }

  const proj = {};
  let provDropPool = 0;

  // 1) Düşenleri kendi oranıyla (target/base) düşür ve ilin toplam düşüş havuzunu (L_i) topla
  for (const k of keys) {
    const pb = Math.max(0, Number(provBase[k]) || 0);
    if (diffs[k] < -1e-9) {
      const nv = pb * ratios[k];
      proj[k] = nv;
      provDropPool += pb - nv;
    } else {
      proj[k] = pb;
    }
  }

  // 2) Artanlara, ilde düşen toplam oyun (L_i) kendi ulusal artış payı (Δ_k / G) kadarını ekle
  const gainDenom = totalGainNat > 1e-9 ? totalGainNat : totalDropNat;
  if (gainDenom > 1e-9 && provDropPool > 1e-9) {
    for (const k of keys) {
      if (diffs[k] > 1e-9) {
        const share = diffs[k] / gainDenom;
        proj[k] += provDropPool * share;
      }
    }
  }

  // Kayan nokta sapmasına karşı satır toplamını provBase toplamına hizala
  const baseSum = keys.reduce((acc, k) => acc + Math.max(0, Number(provBase[k]) || 0), 0);
  const outSum = keys.reduce((acc, k) => acc + (proj[k] || 0), 0);
  if (baseSum > 1e-9 && outSum > 1e-9 && Math.abs(outSum - baseSum) > 1e-7) {
    const sc = baseSum / outSum;
    for (const k of keys) proj[k] *= sc;
  }

  return { proj, provDropPool, totalDropNat, totalGainNat };
}

/**
 * Keskin Geçiş Prosedürü (Katsayılı / Orantılı Swing):
 * - Her parti veya grup için ülke/üst-birim katsayısı r_k = target_k / base_k hesaplanır.
 *   (Örn. 25 -> 50 için r = 2,00; 20 -> 15 için r = 0,75 -> %25 azalış)
 * - Her il ve ilçede baz oy bu katsayıyla çarpılır: ham_k = regionBase_k * r_k
 * - Ardından bölgedeki tüm katsayılı oylar toplamı baseSum (100) olacak şekilde dengelenir.
 *   (Bölgelerin toplamının üst birim hedefine dengelenmesi ise hemen ardından IPF ile yapılır.)
 */
function applyProportionalSharpSwing(keys, upperBase, upperTarget, regionBase) {
  const baseSum = keys.reduce((acc, k) => acc + Math.max(0, Number(regionBase[k]) || 0), 0);
  const targetScale = baseSum > 1e-9 ? baseSum : 100;
  const raw = {};
  let rawSum = 0;

  for (const k of keys) {
    const b = Math.max(0, Number(upperBase[k]) || 0);
    const t = Math.max(0, Number(upperTarget[k]) || 0);
    const rb = Math.max(0, Number(regionBase[k]) || 0);
    let val = 0;
    if (t <= 1e-9) {
      val = 0;
    } else if (b > 1e-9) {
      val = rb * (t / b);
    } else {
      // Baz oy sıfır iken hedef > 0 ise orantılı giriş ağırlığı olarak hedefi kullan
      val = t;
    }
    raw[k] = val;
    rawSum += val;
  }

  const proj = {};
  if (rawSum > 1e-9) {
    const sc = targetScale / rawSum;
    for (const k of keys) {
      proj[k] = raw[k] * sc;
    }
  } else {
    const tSum = keys.reduce((acc, k) => acc + Math.max(0, Number(upperTarget[k]) || 0), 0);
    for (const k of keys) {
      const t = Math.max(0, Number(upperTarget[k]) || 0);
      proj[k] = tSum > 1e-9 ? (t / tSum) * targetScale : targetScale / keys.length;
    }
  }

  return { proj };
}

/**
 * Yumuşak Geçiş + Keskin Geçiş Karışımı (Mashup) Üreticisi:
 * - Yumuşak Geçiş (Kayıp-Paylaşım) ve Keskin Geçiş (Katsayılı hedef/baz + satır 100 + üst birime IPF)
 *   sonuçlarını ayrı ayrı hesaplar ve slider oranına göre doğrusal olarak birleştirir:
 *     mashup = (1 - alpha) * softBalanced + alpha * sharpBalanced
 * - Her iki bileşen de satır toplamı 100 ve sütun ağırlıklı toplamı upperTarget olduğu için
 *   mashup sonucu da doğrudan üst birime dengeli çıkar; belirsizlik bu mashup üzerinden uygulanır.
 */
function computeBlendedRegionalSwing(
  regionsList,
  keys,
  upperBase,
  upperTarget,
  getRegionBase,
  sharpRatioPct,
  ipfMaxIter = 45,
  ipfTol = 0.002
) {
  const sharpPct = Math.max(0, Math.min(100, Number(sharpRatioPct) || 0));
  const alpha = sharpPct / 100;
  const softWeight = 1 - alpha;
  const sharpWeight = alpha;

  const dropPoolByRegion = {};
  let softMatrix = null;
  let sharpMatrix = null;
  let swingIpfIterations = 0;
  let swingIpfMaxErrPct = 0;

  if (softWeight > 1e-9) {
    const softRaw = {};
    for (const rg of regionsList) {
      const rb = getRegionBase(rg);
      const { proj, provDropPool } = applyLossRedistributionSwing(keys, upperBase, upperTarget, rb);
      softRaw[rg.id] = proj;
      dropPoolByRegion[rg.id] = provDropPool;
    }
    const softIpf = applyIPFMatrixForRegions(softRaw, regionsList, keys, upperTarget, null, ipfMaxIter, ipfTol);
    softMatrix = softIpf.result;
    swingIpfIterations = Math.max(swingIpfIterations, softIpf.iterations);
    swingIpfMaxErrPct = Math.max(swingIpfMaxErrPct, softIpf.maxErrPct);
  } else {
    for (const rg of regionsList) dropPoolByRegion[rg.id] = 0;
  }

  if (sharpWeight > 1e-9) {
    const sharpRaw = {};
    for (const rg of regionsList) {
      const rb = getRegionBase(rg);
      const { proj } = applyProportionalSharpSwing(keys, upperBase, upperTarget, rb);
      sharpRaw[rg.id] = proj;
    }
    const sharpIpf = applyIPFMatrixForRegions(sharpRaw, regionsList, keys, upperTarget, null, ipfMaxIter, ipfTol);
    sharpMatrix = sharpIpf.result;
    swingIpfIterations = Math.max(swingIpfIterations, sharpIpf.iterations);
    swingIpfMaxErrPct = Math.max(swingIpfMaxErrPct, sharpIpf.maxErrPct);
  }

  const mashupMatrix = {};
  for (const rg of regionsList) {
    const row = {};
    for (const k of keys) {
      const sVal = softMatrix ? (softMatrix[rg.id][k] || 0) : 0;
      const hVal = sharpMatrix ? (sharpMatrix[rg.id][k] || 0) : 0;
      row[k] = softWeight * sVal + sharpWeight * hVal;
    }
    mashupMatrix[rg.id] = row;
  }

  return {
    mashupMatrix,
    softMatrix,
    sharpMatrix,
    dropPoolByRegion,
    swingIpfIterations,
    swingIpfMaxErrPct,
  };
}

/**
 * 2. Aşama (Grup İçi) — "Partiler arası hesapla, sonra grup oyuna uydur":
 * - Partiler, gruplardan bağımsız olarak tüm partiler arasında (Partiler arası geçiş ayarıyla)
 *   hesaplanmış bölge matrisinden (partyBlend) gelir.
 * - Her bölgede grubun üyelerinin oyları, grubun o bölgedeki oyuna (rowTotalsByRegion) uyacak
 *   şekilde oranlanır; ardından üst birim parti hedeflerine (upperPartyTarget) IPF ile dengelenir
 *   (satır toplamları = grup oyu sabit kalır).
 * - Dönüş: { mashupSub, softSub, sharpSub, internalDropByRegion, subIpfIterations, subIpfMaxErrPct }.
 */
function computeFittedGroupSubMatrix(
  regionsList,
  members,
  partyBlend,
  upperPartyTarget,
  gTargetVal,
  rowTotalsByRegion,
  getRegionMemberBase,
  getRegionGroupBase,
  ipfMaxIter = 45,
  ipfTol = 0.002
) {
  const internalDropByRegion = {};
  let subIpfIterations = 0;
  let subIpfMaxErrPct = 0;
  const zeroRow = () => Object.fromEntries(members.map((pid) => [pid, 0]));

  if (gTargetVal <= 1e-9) {
    const zeroMat = {};
    for (const rg of regionsList) {
      zeroMat[rg.id] = zeroRow();
      internalDropByRegion[rg.id] = 0;
    }
    return {
      mashupSub: zeroMat,
      softSub: partyBlend.softMatrix ? zeroMat : null,
      sharpSub: partyBlend.sharpMatrix ? zeroMat : null,
      internalDropByRegion,
      subIpfIterations: 0,
      subIpfMaxErrPct: 0,
    };
  }

  const fit = (partyMat) => {
    if (!partyMat) return null;
    const sub = {};
    for (const rg of regionsList) {
      const G = rowTotalsByRegion[rg.id] || 0;
      const row = partyMat[rg.id] || {};
      let sum = 0;
      for (const pid of members) sum += Math.max(0, row[pid] || 0);
      sub[rg.id] = {};
      for (const pid of members) {
        if (G <= 1e-12) sub[rg.id][pid] = 0;
        else if (sum > 1e-12) sub[rg.id][pid] = G * (Math.max(0, row[pid] || 0) / sum);
        else {
          // Parti matrisi bu bölgede grubun üyelerine hiç oy vermediyse: hedef payları
          const tSum = members.reduce((a, m) => a + (upperPartyTarget[m] || 0), 0);
          sub[rg.id][pid] = tSum > 1e-12 ? G * ((upperPartyTarget[pid] || 0) / tSum) : G / members.length;
        }
      }
    }
    const ipf = applyIPFMatrixForRegions(sub, regionsList, members, upperPartyTarget, rowTotalsByRegion, ipfMaxIter, ipfTol);
    subIpfIterations = Math.max(subIpfIterations, ipf.iterations);
    subIpfMaxErrPct = Math.max(subIpfMaxErrPct, ipf.maxErrPct);
    return ipf.result;
  };

  const mashupSub = fit(partyBlend.mashupMatrix);
  const softSub = fit(partyBlend.softMatrix);
  const sharpSub = fit(partyBlend.sharpMatrix);

  // Grup içi düşüş: üyelerin bölgedeki grup içi baz paylarına göre kaybettikleri oy toplamı
  for (const rg of regionsList) {
    const G = rowTotalsByRegion[rg.id] || 0;
    const b = getRegionGroupBase(rg) || 0;
    let drop = 0;
    if (G > 1e-12 && b > 1e-12) {
      for (const pid of members) {
        const expected = G * ((getRegionMemberBase(rg, pid) || 0) / b);
        drop += Math.max(0, expected - (mashupSub[rg.id][pid] || 0));
      }
    }
    internalDropByRegion[rg.id] = drop;
  }

  return { mashupSub, softSub, sharpSub, internalDropByRegion, subIpfIterations, subIpfMaxErrPct };
}

/** Bir katmandaki en fazla küme sayısı ve bir kümedeki en fazla bölme sayısı. */
const MAX_VOTE_CLUSTERS = 3;
const MAX_VOTE_SECTIONS = 3;

/** Kümenin bölmeleri: her kümede en az bir bölme (Bölme 1) vardır; en fazla 3. */
function getVoteClusterSections(c) {
  const list = Array.isArray(c.sections) && c.sections.length > 0 ? c.sections : [{ id: `${c.id}__s1`, name: 'Bölme 1' }];
  return list.slice(0, MAX_VOTE_SECTIONS);
}

/**
 * Katmanın kümeleri (grupların üst seviyesi): en fazla 3 küme, her grup en fazla bir kümede.
 * Kümeye konmayan her grup ve tekil / kalıntı gruplar kendi tekil kümesidir.
 * Her kümenin içinde bölmeler vardır (Bölme 1 + en fazla 2 tane daha); bölmesi seçilmemiş grup
 * Bölme 1'dedir. active: en az bir kümede grup varsa; sectionsActive: en az bir
 * kümede birden fazla dolu bölme varsa (yoksa sonuç bölmesiz hesapla aynıdır).
 */
function buildVoteClusters(clustersInput, allGroups) {
  const ids = new Set(allGroups.map((g) => g.id));
  const groupToCluster = {};
  const clusters = [];
  for (const c of (Array.isArray(clustersInput) ? clustersInput : []).slice(0, MAX_VOTE_CLUSTERS)) {
    const gids = [...new Set(c.groupIds || [])].filter((gid) => ids.has(gid) && !groupToCluster[gid]);
    for (const gid of gids) groupToCluster[gid] = c.id;
    const secs = getVoteClusterSections(c).map((s) => ({ id: s.id, name: s.name, groupIds: [] }));
    const secById = Object.fromEntries(secs.map((s) => [s.id, s]));
    for (const gid of gids) {
      const sid = c.groupSection && c.groupSection[gid];
      (secById[sid] || secs[0]).groupIds.push(gid);
    }
    const sections = secs.filter((s) => s.groupIds.length > 0);
    clusters.push({ id: c.id, name: c.name, color: c.color, groupIds: gids, sections, allSections: secs });
  }
  const units = [];
  for (const c of clusters) if (c.groupIds.length > 0) units.push({ id: c.id, groupIds: c.groupIds, cluster: c });
  for (const g of allGroups) if (!groupToCluster[g.id]) units.push({ id: `cl_${g.id}`, groupIds: [g.id] });
  return {
    clusters,
    groupToCluster,
    units,
    active: clusters.some((c) => c.groupIds.length > 0),
    sectionsActive: clusters.some((c) => c.sections.length > 1),
  };
}

/**
 * Üst seviyenin bölge satırlarına alt birimleri uydurur: tek alt birim üst satırı alır; birden çoksa
 * alt birimlerin bağımsız hesabı (childBlend) üst satıra oranlanıp alt hedeflere IPF ile dengelenir.
 * Sonuçlar out.mashup / out.soft / out.sharp matrislerine yazılır.
 */
function fitVoteLevelRows(regionsList, childIds, childBlend, childTarget, parentTarget, parentRows, getChildBase, getParentBase, out, maxIter, tol) {
  if (childIds.length === 1) {
    const id = childIds[0];
    for (const rg of regionsList) {
      const v = parentRows.mashup[rg.id] || 0;
      out.mashup[rg.id][id] = v;
      if (out.soft) out.soft[rg.id][id] = parentRows.soft ? parentRows.soft[rg.id] || 0 : v;
      if (out.sharp) out.sharp[rg.id][id] = parentRows.sharp ? parentRows.sharp[rg.id] || 0 : v;
    }
    return { it: 0, err: 0 };
  }
  const sub = computeFittedGroupSubMatrix(
    regionsList,
    childIds,
    childBlend,
    childTarget,
    parentTarget,
    parentRows.mashup,
    getChildBase,
    getParentBase,
    maxIter,
    tol
  );
  for (const rg of regionsList) {
    for (const id of childIds) {
      const v = sub.mashupSub[rg.id][id] || 0;
      out.mashup[rg.id][id] = v;
      if (out.soft) out.soft[rg.id][id] = sub.softSub ? sub.softSub[rg.id][id] || 0 : v;
      if (out.sharp) out.sharp[rg.id][id] = sub.sharpSub ? sub.sharpSub[rg.id][id] || 0 : v;
    }
  }
  return { it: sub.subIpfIterations, err: sub.subIpfMaxErrPct };
}

/** Bir matristen tek anahtarın bölge satırları (mashup / soft / sharp). */
function voteLevelRowsOf(regionsList, blend, key) {
  const pick = (mat) => (mat ? Object.fromEntries(regionsList.map((rg) => [rg.id, mat[rg.id][key] || 0])) : null);
  return { mashup: pick(blend.mashupMatrix || blend.mashup), soft: pick(blend.softMatrix || blend.soft), sharp: pick(blend.sharpMatrix || blend.sharp) };
}

/** Konumlar (0 = Sol, 1 = Merkez, 2 = Sağ): kümeler ve bölmeler sıralarına göre. */
const VOTE_CLUSTER_POS = { 1: [0], 2: [0, 2], 3: [0, 1, 2] };
const VOTE_SECTION_POS = { 1: [1], 2: [0, 2], 3: [0, 1, 2] };
const VOTE_POS_NAMES = ['Sol', 'Merkez', 'Sağ'];

/**
 * Yönlü geçiş zinciri: en fazla 9 konum (küme konumu × bölme konumu, soldan sağa). Her dolu bölme
 * bir zincir birimidir; kümesiz gruplar Merkez kümenin Merkez bölmesi konumundadır (orada gerçek bir
 * bölme varsa ona katılır, yoksa gizli bir Merkez birimi olur).
 */
function buildVoteChainUnits(clCtx) {
  const slots = new Map();
  const add = (slot, id, name, groupIds, hidden = false) => {
    if (!slots.has(slot)) slots.set(slot, { slot, ids: [], names: [], groupIds: [], hidden: true });
    const s = slots.get(slot);
    s.ids.push(id);
    if (name) s.names.push(name);
    s.groupIds.push(...groupIds);
    if (!hidden) s.hidden = false;
  };
  const n = Math.min(3, clCtx.clusters.length);
  clCtx.clusters.slice(0, 3).forEach((c, ci) => {
    const cp = VOTE_CLUSTER_POS[n][ci];
    const secs = c.allSections || c.sections || [];
    const m = Math.min(3, secs.length);
    secs.slice(0, 3).forEach((s, si) => {
      if (!s.groupIds || s.groupIds.length === 0) return;
      add(cp * 3 + VOTE_SECTION_POS[m][si], s.id, `${c.name} · ${s.name}`, s.groupIds);
    });
  });
  const free = clCtx.units.filter((u) => !u.cluster).flatMap((u) => u.groupIds);
  if (free.length > 0) add(4, '__free', 'Kümesizler', free, true);
  return [...slots.values()]
    .sort((a, b) => a.slot - b.slot)
    .map((s) => ({
      id: `q${s.slot}`,
      slot: s.slot,
      pos: `${VOTE_POS_NAMES[Math.floor(s.slot / 3)]} · ${VOTE_POS_NAMES[s.slot % 3]}`,
      name: s.names.join(' + '),
      groupIds: s.groupIds,
      hidden: s.hidden,
    }));
}

/**
 * Yönlü Kayıp-Paylaşım (zincir): birimler soldan sağa dizilidir. Ülke genelinde kenar akışı
 * F_i = Σ_{j≤i} (baz_j − hedef_j) (artı: sağa, eksi: sola). Her birim, eldeki oyunun (bazı + komşudan
 * gelen) ülke genelindeki çıkış oranını komşusuna aktarır (karışıp aktarılır):
 *   eldeki_i(bölge) = baz_i + gelen; çıkış = eldeki_i(bölge) × |F| / eldeki_i(ülke).
 * Ülke toplamları kendiliğinden hedefe eşit olur; hiçbir bölgede değer eksiye düşmez.
 */
function computeDirectedChainSoft(regionsList, chain, getRegionVal, upperTarget) {
  const m = chain.length;
  const wOf = (rg) => Math.max(0, Number(rg.votes) || 0);
  const W = regionsList.reduce((a, rg) => a + wOf(rg), 0);
  const natB = chain.map(() => 0);
  for (const rg of regionsList) chain.forEach((q, i) => (natB[i] += (wOf(rg) * Math.max(0, getRegionVal(rg, q) || 0)) / (W || 1)));
  const bSum = natB.reduce((a, v) => a + v, 0);
  const tRaw = chain.map((q) => Math.max(0, Number(upperTarget[q.id]) || 0));
  const tSum = tRaw.reduce((a, v) => a + v, 0);
  const natT = tRaw.map((t) => (tSum > 1e-12 ? (t / tSum) * bSum : 0));
  const F = [];
  let acc = 0;
  for (let i = 0; i < m - 1; i++) {
    acc += natB[i] - natT[i];
    F.push(Math.abs(acc) < 1e-12 ? 0 : acc);
  }
  const availNat = chain.map((_, i) => natB[i] + (i > 0 && F[i - 1] > 0 ? F[i - 1] : 0) + (i < m - 1 && F[i] < 0 ? -F[i] : 0));
  const outL = chain.map((_, i) => (i > 0 && F[i - 1] < 0 && availNat[i] > 1e-12 ? Math.min(1, -F[i - 1] / availNat[i]) : 0));
  const outR = chain.map((_, i) => (i < m - 1 && F[i] > 0 && availNat[i] > 1e-12 ? Math.min(1, F[i] / availNat[i]) : 0));
  const out = {};
  for (const rg of regionsList) {
    const b = chain.map((q) => Math.max(0, getRegionVal(rg, q) || 0));
    const memo = new Array(m).fill(undefined);
    const avail = (i) => {
      if (memo[i] !== undefined) return memo[i];
      let v = b[i];
      if (i > 0 && F[i - 1] > 0) v += avail(i - 1) * outR[i - 1];
      if (i < m - 1 && F[i] < 0) v += avail(i + 1) * outL[i + 1];
      memo[i] = v;
      return v;
    };
    out[rg.id] = Object.fromEntries(chain.map((q, i) => [q.id, avail(i) * Math.max(0, 1 - outL[i] - outR[i])]));
  }
  const flows = F.map((f, i) => ({ from: f >= 0 ? chain[i].id : chain[i + 1].id, to: f >= 0 ? chain[i + 1].id : chain[i].id, pts: Math.abs(f) }));
  return { byRegion: out, flows, natB, natT };
}

/**
 * Küme aşaması (çok aşamalı hesabın üst aşamaları): kümeler arası ve (varsa) bölmeler arası geçişin
 * Yumuşak bileşeni yönlü zincirden gelir: zincir birimlerinin bölge oyu, içindeki gruplara gruplar
 * arası hesaptan (gBlended) uydurulur; kümenin / bölmenin Yumuşak satırı gruplarının toplamıdır.
 * Keskin bileşen eskisi gibi (Katsayılı). Kümeler arası satır = (1 − a)·Yumuşak + a·Keskin; bölmeler
 * bölmeler arası karışımdan kümenin satırına, gruplar da bölmenin (bölme yoksa kümenin) satırına uydurulur.
 */
function applyVoteClusterStage(regionsList, clCtx, gBlended, groupUpperBase, groupUpperTarget, getRegionGroupBaseObj, sharpPct, maxIter, tol, sectionSharpPct = 50) {
  const units = clCtx.units;
  const sumOver = (gids, obj) => gids.reduce((a, gid) => a + ((obj && obj[gid]) || 0), 0);
  const levelBase = (list) => {
    const nat = {};
    const tgt = {};
    const byRegion = {};
    for (const u of list) {
      nat[u.id] = sumOver(u.groupIds, groupUpperBase);
      tgt[u.id] = sumOver(u.groupIds, groupUpperTarget);
    }
    for (const rg of regionsList) {
      const obj = getRegionGroupBaseObj(rg) || {};
      byRegion[rg.id] = Object.fromEntries(list.map((u) => [u.id, sumOver(u.groupIds, obj)]));
    }
    return { nat, tgt, byRegion };
  };
  const newOut = (withSoft, withSharp) => {
    const o = { mashup: {}, soft: withSoft ? {} : null, sharp: withSharp ? {} : null };
    for (const rg of regionsList) {
      o.mashup[rg.id] = {};
      if (o.soft) o.soft[rg.id] = {};
      if (o.sharp) o.sharp[rg.id] = {};
    }
    return o;
  };
  let it = 0;
  let maxErr = 0;

  // Yumuşak bileşen: yönlü zincir → grup düzeyi Yumuşak satırları
  const needSoft = sharpPct < 100 - 1e-9 || (clCtx.sectionsActive && sectionSharpPct < 100 - 1e-9);
  let chain = null;
  let chainRes = null;
  let groupSoft = null;
  if (needSoft) {
    chain = buildVoteChainUnits(clCtx);
    const Q = levelBase(chain);
    chainRes = computeDirectedChainSoft(regionsList, chain, (rg, q) => Q.byRegion[rg.id][q.id], Q.tgt);
    const ipf = applyIPFMatrixForRegions(chainRes.byRegion, regionsList, chain.map((q) => q.id), Q.tgt, null, maxIter, tol);
    it += ipf.iterations;
    maxErr = Math.max(maxErr, ipf.maxErrPct);
    const gOut = newOut(false, false);
    for (const q of chain) {
      const r = fitVoteLevelRows(
        regionsList,
        q.groupIds,
        gBlended,
        groupUpperTarget,
        Q.tgt[q.id],
        { mashup: Object.fromEntries(regionsList.map((rg) => [rg.id, ipf.result[rg.id][q.id] || 0])), soft: null, sharp: null },
        (rg, gid) => (getRegionGroupBaseObj(rg) || {})[gid] || 0,
        (rg) => Q.byRegion[rg.id][q.id] || 0,
        gOut,
        maxIter,
        tol
      );
      it += r.it;
      maxErr = Math.max(maxErr, r.err);
    }
    groupSoft = gOut.mashup;
    chainRes.byRegion = ipf.result;
  }

  // Bir seviyenin karışımı: Yumuşak = zincirden (grupların toplamı), Keskin = Katsayılı
  const blendLevel = (L, list, pct) => {
    const a = Math.max(0, Math.min(100, pct)) / 100;
    const ids = list.map((u) => u.id);
    let sharpM = null;
    if (a > 1e-9) {
      const sh = computeBlendedRegionalSwing(regionsList, ids, L.nat, L.tgt, (rg) => L.byRegion[rg.id], 100, maxIter, tol);
      sharpM = sh.sharpMatrix || sh.mashupMatrix;
      it += sh.swingIpfIterations;
      maxErr = Math.max(maxErr, sh.swingIpfMaxErrPct);
    }
    let softM = null;
    if (a < 1 - 1e-9) {
      softM = {};
      for (const rg of regionsList) softM[rg.id] = Object.fromEntries(list.map((u) => [u.id, sumOver(u.groupIds, groupSoft[rg.id])]));
    }
    const mashupMatrix = {};
    for (const rg of regionsList) {
      mashupMatrix[rg.id] = {};
      for (const id of ids) mashupMatrix[rg.id][id] = (1 - a) * (softM ? softM[rg.id][id] || 0 : 0) + a * (sharpM ? sharpM[rg.id][id] || 0 : 0);
    }
    return { mashupMatrix, softMatrix: softM, sharpMatrix: sharpM };
  };

  // 1) Kümeler arası
  const U = levelBase(units);
  const cBlended = blendLevel(U, units, sharpPct);
  const groupOut = newOut(Boolean(gBlended.softMatrix || cBlended.softMatrix), Boolean(gBlended.sharpMatrix || cBlended.sharpMatrix));

  // 2) Bölmeler (varsa): bölme birimleri = kümelerin dolu bölmeleri + kümesiz gruplar
  let secUnits = null;
  let S = null;
  let secOut = null;
  if (clCtx.sectionsActive) {
    secUnits = [];
    for (const u of units) {
      if (u.cluster) for (const s of u.cluster.sections) secUnits.push({ id: s.id, groupIds: s.groupIds, parent: u.id });
      else secUnits.push({ id: `sx_${u.groupIds[0]}`, groupIds: u.groupIds, parent: u.id });
    }
    S = levelBase(secUnits);
    const sBlended = blendLevel(S, secUnits, sectionSharpPct);
    secOut = newOut(Boolean(sBlended.softMatrix || cBlended.softMatrix), Boolean(sBlended.sharpMatrix || cBlended.sharpMatrix));
    for (const u of units) {
      const children = secUnits.filter((s) => s.parent === u.id).map((s) => s.id);
      const r = fitVoteLevelRows(
        regionsList,
        children,
        sBlended,
        S.tgt,
        U.tgt[u.id],
        voteLevelRowsOf(regionsList, cBlended, u.id),
        (rg, sid) => S.byRegion[rg.id][sid] || 0,
        (rg) => U.byRegion[rg.id][u.id] || 0,
        secOut,
        maxIter,
        tol
      );
      it += r.it;
      maxErr = Math.max(maxErr, r.err);
    }
  }

  // 3) Gruplar: bölmenin (bölme yoksa kümenin) bölge oyuna uydurulur
  const parents = secUnits || units;
  const parentBlend = secOut || cBlended;
  const P = S || U;
  for (const pu of parents) {
    const r = fitVoteLevelRows(
      regionsList,
      pu.groupIds,
      gBlended,
      groupUpperTarget,
      P.tgt[pu.id],
      voteLevelRowsOf(regionsList, parentBlend, pu.id),
      (rg, gid) => (getRegionGroupBaseObj(rg) || {})[gid] || 0,
      (rg) => P.byRegion[rg.id][pu.id] || 0,
      groupOut,
      maxIter,
      tol
    );
    it += r.it;
    maxErr = Math.max(maxErr, r.err);
  }

  return {
    mashupMatrix: groupOut.mashup,
    softMatrix: groupOut.soft,
    sharpMatrix: groupOut.sharp,
    dropPoolByRegion: gBlended.dropPoolByRegion,
    unitBaseByRegion: U.byRegion,
    unitSimByRegion: cBlended.mashupMatrix,
    sectionBaseByRegion: S ? S.byRegion : null,
    sectionSimByRegion: secOut ? secOut.mashup : null,
    chain,
    chainSoftByRegion: chainRes ? chainRes.byRegion : null,
    chainFlows: chainRes ? chainRes.flows : null,
    swingIpfIterations: it,
    swingIpfMaxErrPct: maxErr,
  };
}

/*************************************************************************
 * GRUP BAZLARININ İL / İLÇE DAĞITIMI (CB TARZI)
 * Birden fazla gruba bölünen bir partinin bölge baz oyu düz oranla değil, Cumhurbaşkanlığı
 * dağıtımındaki mantıkla (ana birim + baş parti katsayıları) kümelere, kümenin içinde bölmelere,
 * bölmenin içinde gruplara dağıtılır. Kümesiz gruplar bu dağıtımda tek bir küme sayılır.
 * - Ana birim: partinin baz payı olan birimler içinden (partinin ittifakı + parti) / birim toplamı
 *   + parti / birim toplamı puanı en yüksek olan.
 * - Diğer birimin baş partisi: birimdeki en büyük parti ya da ittifak (ittifaksa ittifakın birimdeki
 *   en büyük partisi); dağıtılan partinin kendisi olamaz.
 * - Pay: a = k_baş × w, b = k_parti × (100 − w), pay = 100·a / (a + b); k = bölge oyu / ülke oyu.
 *   Ana birimde kalan = 100 − diğerleri (en az w_ana / 10).
 * Sonra bölgelerin grup bazları üst toplama (il → ülke, ilçe → il) IPF ile dengelenir; yalnızca
 * bölünen partilerin girdiği gruplar dengelemeye girer, diğer grupların bazı değişmez.
 *************************************************************************/
function buildVoteBaseTree(allGroups, clustersInput, natBase, alliances) {
  const W = {};
  for (const g of allGroups) {
    for (const [pid, w] of Object.entries(g.baseWeights || {})) {
      if (w > 1e-12) (W[pid] = W[pid] || {})[g.id] = w;
    }
  }
  const splitPids = Object.keys(W).filter((pid) => Object.keys(W[pid]).length > 1);
  if (splitPids.length === 0) return null;

  // Yapı: kümeler (kümesizler tek küme) → bölmeler → gruplar
  const gIds = new Set(allGroups.map((g) => g.id));
  const used = new Set();
  const clusters = [];
  for (const c of (Array.isArray(clustersInput) ? clustersInput : []).slice(0, MAX_VOTE_CLUSTERS)) {
    const gids = [...new Set(c.groupIds || [])].filter((gid) => gIds.has(gid) && !used.has(gid));
    for (const gid of gids) used.add(gid);
    if (gids.length === 0) continue;
    const secs = getVoteClusterSections(c).map((s) => ({ id: s.id, groupIds: [] }));
    const byId = Object.fromEntries(secs.map((s) => [s.id, s]));
    for (const gid of gids) (byId[c.groupSection && c.groupSection[gid]] || secs[0]).groupIds.push(gid);
    clusters.push({ id: c.id, groupIds: gids, sections: secs.filter((s) => s.groupIds.length > 0) });
  }
  const rest = allGroups.map((g) => g.id).filter((gid) => !used.has(gid));
  if (rest.length > 0) clusters.push({ id: '__free', groupIds: rest, sections: [{ id: '__free_s', groupIds: rest }] });

  // Ülke geneli birim bileşimi (parti → birimdeki baz oyu)
  const compOf = (groupIds) => {
    const comp = {};
    for (const gid of groupIds) {
      for (const pid of Object.keys(W)) {
        const w = W[pid][gid];
        if (w) comp[pid] = (comp[pid] || 0) + w * (Number(natBase[pid]) || 0);
      }
    }
    return comp;
  };
  const partyAlliance = {};
  for (const all of alliances || []) {
    const mem = (all.members || []).filter((m) => m !== 'diger' && PARTY_MAP[m]);
    for (const m of mem) if (!partyAlliance[m]) partyAlliance[m] = mem;
  }

  // Bir seviyede parti p için birimlerin planı: ağırlık (birim içi %), ana birim, baş partiler
  const planLevel = (pid, units) => {
    const items = units.map((u) => ({ u, w: u.groupIds.reduce((a, gid) => a + (W[pid][gid] || 0), 0) }));
    const tot = items.reduce((a, x) => a + x.w, 0);
    const live = items.filter((x) => x.w > 1e-12);
    if (tot <= 1e-12 || live.length === 0) return null;
    for (const x of live) x.w = (x.w / tot) * 100;
    const ally = partyAlliance[pid] || [pid];
    let home = null;
    let best = -Infinity;
    for (const x of live) {
      const comp = compOf(x.u.groupIds);
      x.comp = comp;
      const T = Object.values(comp).reduce((a, v) => a + v, 0);
      const allyVotes = [...new Set([...ally, pid])].reduce((a, q) => a + (comp[q] || 0), 0);
      const score = T > 1e-12 ? (allyVotes + (comp[pid] || 0)) / T : 0;
      if (score > best + 1e-12 || (Math.abs(score - best) <= 1e-12 && home && x.w > home.w)) {
        best = score;
        home = x;
      }
    }
    for (const x of live) {
      if (x === home) continue;
      // Birimdeki varlıklar: ittifaklar (üyelerin toplamı) ve ittifaksız partiler
      const comp = x.comp;
      const ents = [];
      const seen = new Set();
      for (const q of Object.keys(comp)) {
        if (seen.has(q)) continue;
        const mem = partyAlliance[q];
        if (mem) {
          const inUnit = mem.filter((m) => (comp[m] || 0) > 0);
          for (const m of mem) seen.add(m);
          ents.push({ v: inUnit.reduce((a, m) => a + comp[m], 0), members: inUnit });
        } else {
          seen.add(q);
          ents.push({ v: comp[q] || 0, members: [q] });
        }
      }
      ents.sort((a, b) => b.v - a.v);
      x.head = null;
      for (const e of ents) {
        const cand = e.members.filter((m) => m !== pid && (comp[m] || 0) > 0).sort((a, b) => comp[b] - comp[a]);
        if (cand.length > 0) {
          x.head = cand[0];
          break;
        }
      }
    }
    return { items: live, home };
  };

  const plans = {};
  for (const pid of splitPids) {
    const top = planLevel(pid, clusters);
    if (!top) continue;
    for (const xc of top.items) {
      const secPlan = planLevel(pid, xc.u.sections);
      xc.sub = secPlan;
      if (!secPlan) continue;
      for (const xs of secPlan.items) xs.sub = planLevel(pid, xs.u.groupIds.map((gid) => ({ id: gid, groupIds: [gid] })));
    }
    plans[pid] = top;
  }
  const affected = new Set();
  for (const pid of splitPids) for (const gid of Object.keys(W[pid])) affected.add(gid);
  return { W, splitPids, plans, clusters, affected: [...affected], groupIds: allGroups.map((g) => g.id) };
}

/** Bir seviyede birimlere düşen paylar (toplam 100). */
function voteBaseLevelShares(plan, kOf, pid) {
  const out = new Map();
  if (!plan) return out;
  const { items, home } = plan;
  if (items.length === 1) {
    out.set(items[0], 100);
    return out;
  }
  const kp = kOf(pid);
  let outSum = 0;
  const raw = new Map();
  for (const x of items) {
    if (x === home) continue;
    let v = x.w;
    if (x.head) {
      const a = kOf(x.head) * x.w;
      const b = kp * (100 - x.w);
      v = a + b > 1e-12 ? (a / (a + b)) * 100 : x.w;
    }
    raw.set(x, v);
    outSum += v;
  }
  const minHome = home.w / 10;
  const rem = 100 - outSum;
  if (rem < minHome - 1e-12) {
    out.set(home, minHome);
    const budget = Math.max(0, 100 - minHome);
    for (const [x, v] of raw) out.set(x, outSum > 1e-12 ? v * (budget / outSum) : 0);
  } else {
    out.set(home, Math.max(0, rem));
    for (const [x, v] of raw) out.set(x, v);
  }
  return out;
}

/** Bir bölgenin grup bazları (dengeleme öncesi): bölünmeyen partiler düz oranla, bölünenler CB tarzı. */
function computeVoteBaseTreeRegion(tree, regionBase, natBase) {
  const out = Object.fromEntries(tree.groupIds.map((gid) => [gid, 0]));
  const kOf = (pid) => {
    const n = Number(natBase[pid]) || 0;
    return n > 1e-9 ? (Number(regionBase[pid]) || 0) / n : 1;
  };
  const split = new Set(tree.splitPids);
  for (const pid of Object.keys(tree.W)) {
    const V = Number(regionBase[pid]) || 0;
    if (V <= 0) continue;
    const plan = tree.plans[pid];
    if (!split.has(pid) || !plan) {
      for (const [gid, w] of Object.entries(tree.W[pid])) out[gid] += w * V;
      continue;
    }
    for (const [xc, sc] of voteBaseLevelShares(plan, kOf, pid)) {
      if (sc <= 0) continue;
      for (const [xs, ss] of voteBaseLevelShares(xc.sub, kOf, pid)) {
        if (ss <= 0) continue;
        for (const [xg, sg] of voteBaseLevelShares(xs.sub, kOf, pid)) {
          out[xg.u.id] += V * (sc / 100) * (ss / 100) * (sg / 100);
        }
      }
    }
  }
  return out;
}

/**
 * Bölgelerin grup bazlarını (CB tarzı) hesaplar ve etkilenen grupları üst toplama (targets: üst
 * bölgedeki grup bazları) bölge oy ağırlıklı IPF ile dengeler. Satır toplamı (bölgenin etkilenen
 * gruplardaki toplam bazı) korunur.
 */
function computeDynamicGroupBases(tree, regionsList, getRegionBase, natBase, targets, maxIter = 60, tol = 1e-4) {
  const byRegion = {};
  for (const rg of regionsList) byRegion[rg.id] = computeVoteBaseTreeRegion(tree, getRegionBase(rg) || {}, natBase);
  const aff = tree.affected;
  const wOf = (rg) => Math.max(0, Number(rg.votes) || 0);
  const totW = regionsList.reduce((a, rg) => a + wOf(rg), 0);
  if (totW <= 0 || aff.length < 2) return byRegion;
  const rowTot = {};
  let rowWeighted = 0;
  for (const rg of regionsList) {
    rowTot[rg.id] = aff.reduce((a, gid) => a + byRegion[rg.id][gid], 0);
    rowWeighted += wOf(rg) * rowTot[rg.id];
  }
  const tSum = aff.reduce((a, gid) => a + Math.max(0, Number(targets[gid]) || 0), 0);
  if (tSum <= 1e-12) return byRegion;
  const tgt = Object.fromEntries(aff.map((gid) => [gid, (Math.max(0, Number(targets[gid]) || 0) / tSum) * (rowWeighted / totW)]));
  for (let it = 0; it < maxIter; it++) {
    let err = 0;
    for (const gid of aff) {
      let s = 0;
      for (const rg of regionsList) s += wOf(rg) * byRegion[rg.id][gid];
      s /= totW;
      if (s <= 1e-12) continue;
      err = Math.max(err, Math.abs(s - tgt[gid]));
      const f = tgt[gid] / s;
      for (const rg of regionsList) byRegion[rg.id][gid] *= f;
    }
    for (const rg of regionsList) {
      const s = aff.reduce((a, gid) => a + byRegion[rg.id][gid], 0);
      if (s <= 1e-12) continue;
      const f = rowTot[rg.id] / s;
      for (const gid of aff) byRegion[rg.id][gid] *= f;
    }
    if (err < tol) break;
  }
  return byRegion;
}

/**
 * Katman kartı haritası için illerin grup bazları (hesap bazı ya da 2023): simülasyondaki gibi
 * düz oran + bölünen partiler için CB tarzı dağıtım ve ülke geneline dengeleme.
 * Dönüş: { groups: [{ id, name, color, isCustom }], byProv: { il: { grup: % } } }.
 */
function computeLayerProvinceGroupBases(layer, mode = 'calc') {
  const run = () => {
    const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
    const ids = activeParties.map((p) => p.id);
    const njlActiveMap =
      typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(ids) : {};
    const simActiveParties = activeParties.filter((p) => !njlActiveMap[p.id]);
    const natBase = computeEffectiveNationalBase(ids);
    const calcGroups =
      typeof injectCustomPartiesIntoGroups === 'function' ? injectCustomPartiesIntoGroups(layer.groups || []) : layer.groups || [];
    const ctx = buildVoteGroups(calcGroups, natBase, simActiveParties, natBase, layer.clusters || []);
    const gbOf = {};
    for (const prov of PROVINCES) {
      gbOf[prov.id] = computeGroupRegionBase(
        prov.base,
        computeEffectiveRegionBase(prov.base, ids),
        ctx.groupLevelInactiveIds,
        ctx.groupLevelInactiveFrac || null
      );
    }
    const byProv = {};
    for (const prov of PROVINCES) {
      byProv[prov.id] = Object.fromEntries(ctx.allGroups.map((g) => [g.id, sumWeighted(g.baseWeights, (pid) => gbOf[prov.id][pid] || 0)]));
    }
    const tree = buildVoteBaseTree(ctx.allGroups, layer.clusters, ctx.groupLevelBase, state.alliances);
    if (tree) {
      const targets = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g.base]));
      const dyn = computeDynamicGroupBases(tree, PROVINCES, (prov) => gbOf[prov.id], ctx.groupLevelBase, targets);
      for (const prov of PROVINCES) Object.assign(byProv[prov.id], dyn[prov.id]);
    }
    const nat = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g.base]));
    return { groups: ctx.allGroups.map((g) => ({ id: g.id, name: g.name, color: g.color, isCustom: g.isCustom })), byProv, nat, dynamic: Boolean(tree) };
  };
  return mode === 'calc' ? withCalcProvinceBases(run, true) : run();
}

/**
 * Katman kartı ilçe haritası için 973 ilçenin grup bazları (hesap bazı ya da 2023).
 * İlçeler, bağlı oldukları ilin grup bazlarına (oy ağırlıklı IPF) dengelenir.
 * Dönüş: { groups, byDist: { [distId]: { [gid]: % } }, nat, dynamic }.
 */
function computeLayerDistrictGroupBases(layer, mode = 'calc') {
  const run = () => {
    const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
    if (!allDistData) return { groups: [], byDist: {}, nat: {}, dynamic: false };
    const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
    const ids = activeParties.map((p) => p.id);
    const njlActiveMap =
      typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(ids) : {};
    const simActiveParties = activeParties.filter((p) => !njlActiveMap[p.id]);
    const natBase = computeEffectiveNationalBase(ids);
    const calcGroups =
      typeof injectCustomPartiesIntoGroups === 'function' ? injectCustomPartiesIntoGroups(layer.groups || []) : layer.groups || [];
    const ctx = buildVoteGroups(calcGroups, natBase, simActiveParties, natBase, layer.clusters || []);
    const tree = buildVoteBaseTree(ctx.allGroups, layer.clusters, ctx.groupLevelBase, state.alliances);
    const adjDistMap = mode === 'calc' && calcProvinceBaseCache ? calcProvinceBaseCache.dist || null : null;

    const gbOfProv = {};
    const byProv = {};
    for (const prov of PROVINCES) {
      gbOfProv[prov.id] = computeGroupRegionBase(
        prov.base,
        computeEffectiveRegionBase(prov.base, ids),
        ctx.groupLevelInactiveIds,
        ctx.groupLevelInactiveFrac || null
      );
      byProv[prov.id] = Object.fromEntries(ctx.allGroups.map((g) => [g.id, sumWeighted(g.baseWeights, (pid) => gbOfProv[prov.id][pid] || 0)]));
    }
    if (tree) {
      const targets = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g.base]));
      const dynProv = computeDynamicGroupBases(tree, PROVINCES, (prov) => gbOfProv[prov.id], ctx.groupLevelBase, targets);
      for (const prov of PROVINCES) Object.assign(byProv[prov.id], dynProv[prov.id]);
    }

    const byDist = {};
    for (const prov of PROVINCES) {
      const pCfg = allDistData[prov.id];
      const pDists = pCfg && Array.isArray(pCfg.districts) ? pCfg.districts : [];
      if (pDists.length === 0) continue;
      const distRows = [];
      const gbOfDist = {};
      for (const d of pDists) {
        const adjD = adjDistMap ? adjDistMap[d.id] : null;
        const dRawBase = adjD ? (adjD.basePre || adjD.base) : (d.base || {});
        const dVotes = adjD ? (adjD.votes || 0) : (Number(d.votes) || 0);
        gbOfDist[d.id] = computeGroupRegionBase(
          dRawBase,
          computeEffectiveRegionBase(dRawBase, ids),
          ctx.groupLevelInactiveIds,
          ctx.groupLevelInactiveFrac || null
        );
        byDist[d.id] = Object.fromEntries(ctx.allGroups.map((g) => [g.id, sumWeighted(g.baseWeights, (pid) => gbOfDist[d.id][pid] || 0)]));
        distRows.push({ id: d.id, votes: dVotes });
      }
      if (tree) {
        const dynDist = computeDynamicGroupBases(tree, distRows, (rg) => gbOfDist[rg.id], gbOfProv[prov.id], byProv[prov.id]);
        for (const rg of distRows) Object.assign(byDist[rg.id], dynDist[rg.id]);
      }
    }
    const nat = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g.base]));
    return { groups: ctx.allGroups.map((g) => ({ id: g.id, name: g.name, color: g.color, isCustom: g.isCustom })), byDist, nat, dynamic: Boolean(tree) };
  };
  return mode === 'calc' ? withCalcProvinceBases(run, true) : run();
}

/**
 * Oy Dağıtım Grupları (baz / yeni üyelikli):
 * - Her grubun iki üye listesi vardır: baseMembers (önceki seçim) ve members (bu seçim).
 * - 1. aşamada (gruplar arası) grubun bazı = baz üyelerinin baz oyları (baseWeights ağırlıklı),
 *   hedefi = yeni üyelerin simülasyon hedefleri toplamı.
 * - 2. aşamada partiler tüm partiler arasında hesaplanır; her bölgede grubun yeni üyelerinin oyları
 *   grubun bölge oyuna oranlanıp parti hedeflerine IPF ile dengelenir (computeFittedGroupSubMatrix).
 * - Bazda bir grupta olup yenide grupsuz kalan partinin baz oyunun yarısı eski grubunda,
 *   yarısı kendi tekil grubunda sayılır; hedefinin tamamı tekil grubundadır.
 * - Yenide bir grupta olup bazda grupsuz olan partinin baz oyu, hedefi 0 olan tekil bir
 *   "baz kalıntısı" grubunda sayılır (gruplar arası toplam baz 100 kalsın diye).
 */
function getVoteGroupBaseMembers(grp) {
  return Array.isArray(grp.baseMembers) ? grp.baseMembers : grp.members || [];
}

function sumWeighted(weights, valueOf) {
  let acc = 0;
  for (const pid of Object.keys(weights)) acc += (weights[pid] || 0) * (valueOf(pid) || 0);
  return acc;
}

/**
 * Bir grubun Baz üyeliğine eklenmiş pasif partiler (Diğer hariç)
 * ile Ulusal Ortak Liste ortakları ve Ulusal Taban Birleştirme kaynakları (oluşturulan partiler hariç).
 */
function getAssignedInactiveBaseIds(voteGroupsInput, activeIds) {
  const activeSet = new Set(activeIds);
  const fullActiveIds =
    typeof getActivePartyIds === 'function' ? [...new Set([...activeIds, ...getActivePartyIds()])] : activeIds;
  const baseMerge = typeof getBaseMergeMap === 'function' ? getBaseMergeMap(fullActiveIds) : {};
  const njlAll =
    typeof getNationalJointListAllPartnerMap === 'function' ? getNationalJointListAllPartnerMap(fullActiveIds) : {};
  const out = [];
  for (const grp of voteGroupsInput || []) {
    for (const pid of getVoteGroupBaseMembers(grp)) {
      if (pid === 'diger' || !PARTY_MAP[pid] || PARTY_MAP[pid].isCustom || out.includes(pid)) continue;
      if (njlAll[pid] || baseMerge[pid]) {
        out.push(pid);
        continue;
      }
      if (!activeSet.has(pid)) {
        out.push(pid);
      }
    }
  }
  return out;
}

/**
 * Oy grupları için bölge bazı:
 * - Bir gruba atanmış pasif partilerin baz oyu Diğer'den ayrılıp partinin kendi anahtarına yazılır.
 * - Bir gruba atanmış Ulusal Ortak Liste ortaklarının ve Ulusal Taban Birleştirme partilerinin baz oyu
 *   entegre olduğu hedef/ana partiden (mainPartyId) ayrılıp partinin kendi anahtarına yazılır;
 *   atanmayan pay ana/hedef partide kalır.
 */
function computeGroupRegionBase(rawBase, effBase, inactiveIds, frac = null) {
  if (!inactiveIds || inactiveIds.length === 0) return effBase;
  const rawOf = (pid) => {
    const fallback = PARTY_MAP[pid]?.isCustom ? 0 : 0.01;
    const raw = rawBase && rawBase[pid] !== undefined ? Number(rawBase[pid]) : fallback;
    return Math.max(0, Number.isFinite(raw) ? raw : 0);
  };
  const activeIds = Object.keys(effBase);
  const fullActiveIds =
    typeof getActivePartyIds === 'function' ? [...new Set([...activeIds, ...getActivePartyIds()])] : activeIds;
  const activeSet = new Set(activeIds);
  const baseMerge = typeof getBaseMergeMap === 'function' ? getBaseMergeMap(fullActiveIds) : {};
  const njlAll =
    typeof getNationalJointListAllPartnerMap === 'function' ? getNationalJointListAllPartnerMap(fullActiveIds) : {};
  const resolveMergedMain = (pid) => {
    let mainPid = njlAll[pid] || baseMerge[pid];
    if (mainPid && njlAll[mainPid]) mainPid = njlAll[mainPid];
    return mainPid && activeSet.has(mainPid) ? mainPid : null;
  };

  let digerRaw = Math.max(0, Number(rawBase?.diger) || 0);
  for (const p of PARTIES) {
    if (p.id !== 'diger' && !activeSet.has(p.id) && !baseMerge[p.id] && !njlAll[p.id]) {
      digerRaw += rawOf(p.id);
    }
  }

  // Ulusal Ortak Liste ortakları ve Taban Birleştirme partileri için ana/hedef partilerin ham taban toplamları
  const fMainById = {};
  for (const pid of inactiveIds) {
    const mainPid = resolveMergedMain(pid);
    if (!mainPid || fMainById[mainPid] !== undefined) continue;
    let mainRaw = rawOf(mainPid);
    for (const p of PARTIES) {
      if (p.id === 'diger' || p.id === mainPid) continue;
      if (resolveMergedMain(p.id) === mainPid) {
        mainRaw += rawOf(p.id);
      }
    }
    fMainById[mainPid] = mainRaw > 1e-12 ? (effBase[mainPid] || 0) / mainRaw : 0;
  }

  const out = { ...effBase };
  const fDiger = digerRaw > 1e-12 ? (effBase.diger || 0) / digerRaw : 0;
  let takenDiger = 0;
  const takenMain = {};

  for (const pid of inactiveIds) {
    const fr = frac && frac[pid] !== undefined ? frac[pid] : 1;
    const mainPid = resolveMergedMain(pid);
    if (mainPid) {
      const val = rawOf(pid) * (fMainById[mainPid] || 0) * fr;
      out[pid] = val;
      takenMain[mainPid] = (takenMain[mainPid] || 0) + val;
      continue;
    }
    const val = digerRaw > 1e-12 ? rawOf(pid) * fDiger * fr : 0;
    out[pid] = val;
    takenDiger += val;
  }
  out.diger = Math.max(0, (effBase.diger || 0) - takenDiger);
  for (const [mainPid, t] of Object.entries(takenMain)) {
    out[mainPid] = Math.max(0, (effBase[mainPid] || 0) - t);
  }
  return out;
}

/** Pasif parti listesi + gruplara verilen payları için önbellek anahtarı. */
function inactiveBaseKey(inactiveIds, frac) {
  return (inactiveIds || []).map((pid) => `${pid}:${frac && frac[pid] !== undefined ? frac[pid] : 1}`).join('|');
}

/** Ülke geneli grup bazı (il bazlarının seçmen ağırlıklı ortalaması). */
function computeGroupNationalBase(activeIds, inactiveIds, frac = null) {
  const keys = [...new Set([...(activeIds || []), ...(inactiveIds || [])])];
  const sums = Object.fromEntries(keys.map((pid) => [pid, 0]));
  let totalVotes = 0;
  for (const prov of PROVINCES) {
    const eff = computeGroupRegionBase(prov.base, computeEffectiveRegionBase(prov.base, activeIds), inactiveIds, frac);
    totalVotes += prov.votes;
    for (const pid of keys) sums[pid] += ((eff[pid] || 0) / 100) * prov.votes;
  }
  return Object.fromEntries(keys.map((pid) => [pid, totalVotes > 0 ? (sums[pid] / totalVotes) * 100 : 0]));
}

/** Grubun bir taraftaki ('new' | 'base') parti payı (0-1). Pay girilmemişse %100. */
function getVoteGroupShare(grp, side, pid) {
  const useBase = side === 'base' && Array.isArray(grp.baseMembers);
  const map = useBase ? grp.baseShares : grp.memberShares;
  const raw = map && map[pid] !== undefined && map[pid] !== null && map[pid] !== '' ? Number(map[pid]) : 100;
  return Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) / 100 : 1;
}

/** Bölünmüş parti parçalarının (birim anahtarlarının) bölge değerlerini partinin değerinden türetir. */
function expandVoteGroupUnits(baseObj, unitMap) {
  if (!unitMap || !baseObj) return baseObj;
  const keys = Object.keys(unitMap);
  if (keys.length === 0) return baseObj;
  const out = { ...baseObj };
  for (const key of keys) out[key] = unitMap[key].share * (Number(baseObj[unitMap[key].pid]) || 0);
  return out;
}

/** Partiler arası geçiş matrislerine parça anahtarlarını ekler (parça = pay × parti, her bölgede aynı oran). */
function augmentBlendWithUnits(blend, regionsList, unitMap) {
  const keys = Object.keys(unitMap || {});
  if (keys.length === 0) return;
  for (const mat of [blend.mashupMatrix, blend.softMatrix, blend.sharpMatrix]) {
    if (!mat) continue;
    for (const rg of regionsList) {
      const row = mat[rg.id];
      if (!row) continue;
      for (const key of keys) row[key] = unitMap[key].share * (row[unitMap[key].pid] || 0);
    }
  }
}

/**
 * Parça anahtarlarını partiye toplar. Dönüş: ana matristeki parça değerleri ({ bölge: { anahtar: değer } })
 * ve her parçanın bölgedeki parti oyu içindeki payı.
 */
function foldVoteGroupUnits(regionsList, mainMatrix, otherMatrices, unitMap) {
  const keys = Object.keys(unitMap || {});
  const unitVals = {};
  const unitShare = {};
  if (keys.length === 0) return { unitVals, unitShare };
  for (const mat of [mainMatrix, ...otherMatrices]) {
    if (!mat) continue;
    for (const rg of regionsList) {
      const row = mat[rg.id];
      if (!row) continue;
      if (mat === mainMatrix) unitVals[rg.id] = {};
      for (const key of keys) {
        if (row[key] === undefined) continue;
        const pid = unitMap[key].pid;
        if (mat === mainMatrix) unitVals[rg.id][key] = row[key] || 0;
        row[pid] = (row[pid] || 0) + (row[key] || 0);
        delete row[key];
      }
    }
  }
  for (const rg of regionsList) {
    const row = mainMatrix[rg.id] || {};
    const uv = unitVals[rg.id] || {};
    unitShare[rg.id] = {};
    for (const key of keys) {
      const tot = row[unitMap[key].pid] || 0;
      unitShare[rg.id][key] = tot > 1e-12 ? (uv[key] || 0) / tot : unitMap[key].share;
    }
  }
  return { unitVals, unitShare };
}

function buildVoteGroups(voteGroupsInput, sampledNational, activePartiesInput = null, effNatBaseInput = null, clustersInput = null) {
  // Pasif partilerin tekil birimleri yalnızca grup / küme aşaması zaten çalışıyorsa kurulur
  const plain = buildVoteGroupsCore(voteGroupsInput, sampledNational, activePartiesInput, effNatBaseInput, false, clustersInput);
  if (!plain.hasMultiMemberVoteGroup) return plain;
  return buildVoteGroupsCore(voteGroupsInput, sampledNational, activePartiesInput, effNatBaseInput, true, clustersInput);
}

function buildVoteGroupsCore(voteGroupsInput, sampledNational, activePartiesInput, effNatBaseInput, splitInactive, clustersInput = null) {
  const activeParties = activePartiesInput || (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const activeSet = new Set(activeParties.map((p) => p.id));
  const activeIdList = activeParties.map((p) => p.id);
  // Bir grubun bazına atanmış pasif partiler: baz oylarının gruplara verilen payı Diğer'den ayrılıp
  // grupların bazına sayılır. Pasif partinin hedefi yoktur (Diğer'in hedefi bölünmez; Diğer'in yeni oyu
  // gruplara Diğer'i bölerek verilir). Gruplara verilmeyen pay Diğer'in bazında kalır.
  const inactiveBaseIdList = getAssignedInactiveBaseIds(voteGroupsInput, activeIdList);
  const inactSharesByPid = {};
  for (const grp of voteGroupsInput || []) {
    for (const pid of new Set(getVoteGroupBaseMembers(grp))) {
      if (!inactiveBaseIdList.includes(pid)) continue;
      const sh = getVoteGroupShare(grp, 'base', pid);
      if (sh > 1e-9) (inactSharesByPid[pid] = inactSharesByPid[pid] || []).push({ gid: grp.id, s: sh });
    }
  }
  const inactiveBaseFrac = {};
  for (const pid of inactiveBaseIdList) {
    const list = inactSharesByPid[pid] || [];
    const tot = list.reduce((a, x) => a + x.s, 0);
    if (tot > 1 + 1e-9) for (const x of list) x.s /= tot;
    inactiveBaseFrac[pid] = Math.min(1, tot);
  }
  const fullActiveIds =
    typeof getActivePartyIds === 'function' ? [...new Set([...activeIdList, ...getActivePartyIds()])] : activeIdList;
  const fullActiveSet = new Set(fullActiveIds);
  const effNatBase = {
    ...(inactiveBaseIdList.length > 0
      ? computeGroupNationalBase(fullActiveIds, inactiveBaseIdList, inactiveBaseFrac)
      : effNatBaseInput || computeEffectiveNationalBase(fullActiveIds)),
  };
  const targetNational = { ...sampledNational };
  // Grup seviyesi (gruplar / bölmeler / kümeler arası):
  // - Tüm pasif partiler (Diğer havuzundan), Ulusal Ortak Liste ortakları ve Taban Birleştirme
  //   partileri birleşme öncesi kendi bazlarıyla hesaplanır; ana/hedef partinin bazı da kendi
  //   birleşme öncesi bazıdır. Gruplara atanmayan pay her partinin kendi tekil biriminde kalır.
  const baseMergeMap = typeof getBaseMergeMap === 'function' ? getBaseMergeMap(fullActiveIds) : {};
  const baseMergeSet = new Set(Object.keys(baseMergeMap));
  const njlAllMap = typeof getNationalJointListAllPartnerMap === 'function' ? getNationalJointListAllPartnerMap(fullActiveIds) : {};
  const resolveMergedMain = (pid) => {
    let m = njlAllMap[pid] || baseMergeMap[pid];
    if (m && njlAllMap[m]) m = njlAllMap[m];
    return m || null;
  };
  const nonOlsPassiveIds =
    splitInactive && (voteGroupsInput || []).length > 0
      ? PARTIES.filter(
          (p) => p.id !== 'diger' && !p.isCustom && !fullActiveSet.has(p.id) && !baseMergeSet.has(p.id) && !njlAllMap[p.id]
        ).map((p) => p.id)
      : [];
  const mergedGroupIds =
    splitInactive && (voteGroupsInput || []).length > 0
      ? PARTIES.filter(
          (p) => p.id !== 'diger' && !p.isCustom && (Boolean(njlAllMap[p.id]) || Boolean(baseMergeSet.has(p.id)))
        ).map((p) => p.id)
      : [];
  const groupLevelInactiveIds =
    splitInactive && (voteGroupsInput || []).length > 0 ? [...nonOlsPassiveIds, ...mergedGroupIds] : [];
  const groupLevelInactiveFrac = {};
  for (const pid of groupLevelInactiveIds) groupLevelInactiveFrac[pid] = 1;
  const groupLevelInactiveSet = new Set(groupLevelInactiveIds);
  const groupLevelBase = {
    ...(groupLevelInactiveIds.length > 0
      ? computeGroupNationalBase(fullActiveIds, groupLevelInactiveIds, groupLevelInactiveFrac)
      : effNatBase),
  };

  // Aktif partilerin grup payları: bir parti her tarafta birden fazla gruba bölünebilir
  // (toplam %100'ü aşarsa %100'e oranlanır; %100'den azsa kalan pay partinin tekil grubundadır)
  const newSharesByPid = {};
  const baseSharesByPid = {};
  for (const grp of voteGroupsInput || []) {
    for (const pid of new Set(grp.members || [])) {
      if (!activeSet.has(pid)) continue;
      const s = getVoteGroupShare(grp, 'new', pid);
      if (s > 1e-9) (newSharesByPid[pid] = newSharesByPid[pid] || []).push({ gid: grp.id, s });
    }
    for (const pid of new Set(getVoteGroupBaseMembers(grp))) {
      if (!activeSet.has(pid)) continue;
      const s = getVoteGroupShare(grp, 'base', pid);
      if (s > 1e-9) (baseSharesByPid[pid] = baseSharesByPid[pid] || []).push({ gid: grp.id, s });
    }
  }
  for (const lists of [newSharesByPid, baseSharesByPid]) {
    for (const pid of Object.keys(lists)) {
      const tot = lists[pid].reduce((a, x) => a + x.s, 0);
      if (tot > 1 + 1e-9) for (const x of lists[pid]) x.s /= tot;
    }
  }
  // Oluşturulan partilerin grupsuz kısmı: kaynağın tekil biriminin yeni tarafında (sg_kaynak)
  const customSingular = computeCustomPartyMembershipPlan(voteGroupsInput).singular;
  for (const [cid, bySrc] of Object.entries(customSingular)) {
    if (!activeSet.has(cid)) continue;
    for (const [src, sh] of Object.entries(bySrc)) {
      if (sh > 1e-9 && (activeSet.has(src) || groupLevelInactiveSet.has(src)))
        (newSharesByPid[cid] = newSharesByPid[cid] || []).push({ gid: `sg_${src}`, s: sh });
    }
  }

  // Ana/hedef partilerin (Diğer dahil) yenide grupsuz payı: kendi kalıntısı ile grup bazında
  // ayrılan kaynak/pasif partilerin tekilleri arasında birleşme öncesi bazlarına göre bölünür;
  // oy partide yine ana/hedef partidedir (yeni taraf bölünmez)
  const inactiveRestShare = {};
  if (groupLevelInactiveIds.length > 0) {
    const byOwner = {};
    for (const pid of groupLevelInactiveIds) {
      const rest = Math.max(0, 1 - (inactiveBaseFrac[pid] || 0));
      inactiveRestShare[pid] = rest;
      const owner = resolveMergedMain(pid) || 'diger';
      if (!activeSet.has(owner)) continue;
      (byOwner[owner] = byOwner[owner] || []).push({ pid, rest });
    }
    for (const [owner, entries] of Object.entries(byOwner)) {
      const dl = newSharesByPid[owner] || [];
      const rOwner = Math.max(0, 1 - Math.min(1, dl.reduce((a, x) => a + x.s, 0)));
      const w = {};
      let W = Math.max(0, Number(groupLevelBase[owner]) || 0);
      for (const { pid, rest } of entries) {
        w[pid] = rest * Math.max(0, Number(groupLevelBase[pid]) || 0);
        W += w[pid];
      }
      if (rOwner > 1e-9 && W > 1e-12) {
        const list = [...dl];
        for (const { pid } of entries) {
          const sh = (rOwner * w[pid]) / W;
          if (sh > 1e-9) list.push({ gid: `sg_${pid}`, s: sh });
        }
        if (list.length > 0) newSharesByPid[owner] = list;
      }
    }
  }

  // Üyelikler (ilk grup; arayüz ve eski çağrılar için)
  const memberToVoteGroup = {};
  const baseMemberToVoteGroup = {};
  for (const pid of Object.keys(newSharesByPid)) memberToVoteGroup[pid] = newSharesByPid[pid][0].gid;
  for (const pid of Object.keys(baseSharesByPid)) baseMemberToVoteGroup[pid] = baseSharesByPid[pid][0].gid;

  // Bölünmüş partiler için parça anahtarları (parti~grup); tam tek üyelikte anahtar partinin kendisidir
  const unitMap = {};
  const memberKeyOf = {};
  const partInfo = {};
  for (const pid of activeIdList) {
    const nl = newSharesByPid[pid] || [];
    const bl = baseSharesByPid[pid] || [];
    const N = Math.min(1, nl.reduce((a, x) => a + x.s, 0));
    const B = Math.min(1, bl.reduce((a, x) => a + x.s, 0));
    const rN = N >= 1 - 1e-9 ? 0 : 1 - N;
    const rB = B >= 1 - 1e-9 ? 0 : 1 - B;
    const whole = nl.length === 1 && rN === 0;
    if (whole) {
      memberKeyOf[`${nl[0].gid}|${pid}`] = pid;
    } else {
      for (const x of nl) {
        const key = `${pid}~${x.gid}`;
        unitMap[key] = { pid, share: x.s, groupId: x.gid };
        memberKeyOf[`${x.gid}|${pid}`] = key;
      }
    }
    // Tekil kalan pay (yeni) ve baz payı: yenide kalan pay varken bazda pay kalmadıysa, tekil grup
    // kalan yeni payının yarısı kadar baz alır (grupların baz ağırlıkları orantılı küçülür)
    let singleKey = null;
    let sBase = rB;
    let scale = 1;
    let half = false;
    if (rN > 1e-9) {
      singleKey = nl.length > 0 ? `${pid}~sg` : pid;
      if (nl.length > 0) unitMap[singleKey] = { pid, share: rN, groupId: `sg_${pid}` };
      sBase = Math.max(rB, rN / 2);
      if (sBase > rB + 1e-12 && B > 1e-12) {
        scale = (1 - sBase) / B;
        half = true;
      }
    }
    partInfo[pid] = { N, B, rN, rB, sBase, scale, half, singleKey };
  }
  const unitIds = Object.keys(unitMap);
  for (const key of unitIds) {
    const u = unitMap[key];
    targetNational[key] = u.share * (Number(targetNational[u.pid]) || 0);
    effNatBase[key] = u.share * (Number(effNatBase[u.pid]) || 0);
    groupLevelBase[key] = u.share * (Number(groupLevelBase[u.pid]) || 0);
  }

  const customGroups = [];
  const allGroups = [];
  const makeGroup = (obj) => {
    const base = sumWeighted(obj.baseWeights, (pid) => groupLevelBase[pid]);
    const target = obj.members.reduce((acc, pid) => acc + (targetNational[pid] || 0), 0);
    const memberBase = obj.members.reduce((acc, pid) => acc + (effNatBase[pid] || 0), 0);
    const bwKeys = Object.keys(obj.baseWeights);
    const simple =
      bwKeys.length === obj.members.length &&
      obj.members.every((pid) => obj.baseWeights[pid] === 1);
    return {
      ...obj,
      isMulti: obj.members.length > 1,
      simple,
      base,
      target,
      memberBase,
      diff: target - base,
      ratio: base > 0.01 ? target / base : 1,
    };
  };
  const memberPartyOf = (key) => (unitMap[key] ? unitMap[key].pid : key);
  const memberShareOf = (key) => (unitMap[key] ? unitMap[key].share : 1);

  for (const grp of voteGroupsInput || []) {
    // Yeni üyeler: aktif üyeler (bölünmüşse parça anahtarı)
    const pseudoMembers = [];
    const activeMembers = [];
    for (const pid of new Set(grp.members || [])) {
      const key = memberKeyOf[`${grp.id}|${pid}`];
      if (key && !activeMembers.includes(key)) activeMembers.push(key);
    }
    const members = [...activeMembers, ...pseudoMembers];
    const baseMembers = (baseSharesByPid ? [...new Set(getVoteGroupBaseMembers(grp))] : []).filter((pid) =>
      (baseSharesByPid[pid] || []).some((x) => x.gid === grp.id)
    );
    // Baz tarafındaki pasif partiler: baz oyunun bu gruba verilen payı (Diğer'e değil) bu grubun bazına sayılır
    const inactiveBaseMembers = [...new Set(getVoteGroupBaseMembers(grp))].filter((pid) =>
      (inactSharesByPid[pid] || []).some((x) => x.gid === grp.id)
    );
    const inactiveMembers = inactiveBaseMembers;
    if (members.length === 0 && baseMembers.length === 0 && inactiveBaseMembers.length === 0) continue;
    const baseWeights = {};
    for (const pid of inactiveBaseMembers) {
      const x = inactSharesByPid[pid].find((y) => y.gid === grp.id);
      baseWeights[pid] = x.s; // grup seviyesinde tüm pasif/OL/TB partilerin birleşme öncesi bazları ayrıdır; kalan pay kendi tekilinde
    }
    const halfBaseMembers = [];
    const splitBaseMembers = [];
    for (const pid of baseMembers) {
      const info = partInfo[pid];
      const x = baseSharesByPid[pid].find((y) => y.gid === grp.id);
      baseWeights[pid] = x.s * info.scale;
      if (info.half) halfBaseMembers.push(pid);
      if (x.s < 1 - 1e-9) splitBaseMembers.push(pid);
    }
    const gObj = makeGroup({
      id: grp.id,
      name: grp.name,
      color: grp.color,
      members,
      memberParty: Object.fromEntries(members.map((k) => [k, memberPartyOf(k)])),
      memberShare: Object.fromEntries(members.map((k) => [k, memberShareOf(k)])),
      baseMembers,
      halfBaseMembers,
      splitBaseMembers,
      baseWeights,
      inactiveMembers,
      inactiveBaseMembers,
      pseudoMembers,
      isCustom: true,
    });
    customGroups.push(gObj);
    allGroups.push(gObj);
  }

  for (const p of activeParties) {
    const info = partInfo[p.id];
    if (info.rN > 1e-9) {
      // Yenide (tamamen ya da kısmen) grupsuz pay: tekil grup (oluşturulan partilerin bu kaynaktan gelen grupsuz kısmı da yeni tarafında)
      const key = info.singleKey;
      const cpKeys = [];
      for (const cid of Object.keys(customSingular)) {
        const k = memberKeyOf[`sg_${p.id}|${cid}`];
        if (k) cpKeys.push(k);
      }
      const sgMembers = [key, ...cpKeys];
      allGroups.push(
        makeGroup({
          id: `sg_${p.id}`,
          name: p.short,
          color: p.color,
          members: sgMembers,
          memberParty: Object.fromEntries(sgMembers.map((k) => [k, memberPartyOf(k)])),
          memberShare: Object.fromEntries(sgMembers.map((k) => [k, memberShareOf(k)])),
          baseMembers: [p.id],
          halfBaseMembers: info.half ? [p.id] : [],
          baseWeights: { [p.id]: info.sBase },
          inactiveMembers: [],
          isCustom: false,
        })
      );
    } else if (info.sBase > 1e-9 && !p.isCustom) {
      // Yenide tamamen gruplarda, bazda (kısmen) grupsuz: baz oyu hedefi 0 olan kalıntı grupta sayılır
      // (oluşturulan partilerin grup seviyesinde bazı yoktur)
      allGroups.push(
        makeGroup({
          id: `sr_${p.id}`,
          name: `${p.short} (baz)`,
          color: p.color,
          members: [],
          baseMembers: [p.id],
          halfBaseMembers: [],
          baseWeights: { [p.id]: info.sBase },
          inactiveMembers: [],
          isCustom: false,
          isBaseRemnant: true,
        })
      );
    }
  }

  // Pasif / OL / TB partilerinin grupsuz kısmı: kendi tekil birimi (bazı gruplara verilmeyen pay;
  // hedefi ana/hedef partinin grupsuz payından bu partiye düşen parça + bu kaynaktan gelen oluşturulan parti parçaları)
  for (const pid of groupLevelInactiveIds) {
    const p = PARTY_MAP[pid];
    if (!p) continue;
    const rest = Math.max(0, 1 - (inactiveBaseFrac[pid] || 0));
    const cpKeys = [];
    const owner = resolveMergedMain(pid) || 'diger';
    const ownerKey = memberKeyOf[`sg_${pid}|${owner}`];
    if (ownerKey) cpKeys.push(ownerKey);
    for (const cid of Object.keys(customSingular)) {
      const k = memberKeyOf[`sg_${pid}|${cid}`];
      if (k) cpKeys.push(k);
    }
    if (rest <= 1e-9 && cpKeys.length === 0) continue;
    const kindTag = njlAllMap[pid] ? 'OL' : baseMergeSet.has(pid) ? 'TB' : 'pasif';
    allGroups.push(
      makeGroup({
        id: `sg_${pid}`,
        name: `${p.short} (${kindTag})`,
        color: p.color,
        members: cpKeys,
        memberParty: Object.fromEntries(cpKeys.map((k) => [k, memberPartyOf(k)])),
        memberShare: Object.fromEntries(cpKeys.map((k) => [k, memberShareOf(k)])),
        baseMembers: [],
        halfBaseMembers: [],
        baseWeights: { [pid]: rest },
        inactiveMembers: [pid],
        inactiveBaseMembers: [pid],
        isCustom: false,
        isInactiveSingle: true,
        isBaseRemnant: cpKeys.length === 0,
      })
    );
  }

  const mergeTargetSet = new Set();
  for (const p of PARTIES) {
    if (p.id === 'diger' || p.isCustom) continue;
    const mainPid = resolveMergedMain(p.id);
    if (mainPid) mergeTargetSet.add(mainPid);
  }
  const touchesMergedTarget = customGroups.some(
    (g) =>
      g.members.some((m) => mergeTargetSet.has(memberPartyOf(m))) ||
      (g.baseMembers || []).some((pid) => mergeTargetSet.has(pid))
  );
  const hasActiveClusters =
    Array.isArray(clustersInput) &&
    clustersInput.length > 0 &&
    buildVoteClusters(clustersInput, allGroups).active;
  const hasMultiMemberVoteGroup =
    unitIds.length > 0 ||
    hasActiveClusters ||
    touchesMergedTarget ||
    allGroups.some(
      (g) => !(g.isInactiveSingle && g.members.length === 0) && (g.isMulti || !g.simple || (g.inactiveBaseMembers || []).length > 0)
    );
  return {
    allGroups,
    customGroups,
    memberToVoteGroup,
    baseMemberToVoteGroup,
    newSharesByPid,
    baseSharesByPid,
    partInfo,
    unitMap,
    unitIds,
    inactiveBaseIds: inactiveBaseIdList,
    inactiveBaseFrac,
    groupLevelInactiveIds,
    groupLevelInactiveFrac,
    groupLevelBase,
    inactiveRestShare,
    pseudoIds: [],
    targetNational,
    groupNationalBase: effNatBase,
    provPseudoShare: {},
    provUnitShare: {},
    hasMultiMemberVoteGroup,
  };
}


/*************************************************************************
 * 6B. İLÇE SİMÜLASYON MOTORU (81 İL · 973 İLÇE)
 *     - İllerin tamamı hesaplandıktan sonra çalışır.
 *     - İl bazlı prosedürün birebir aynısını uygular:
 *       (1) Yumuşak Geçiş + Keskin Geçiş Mashup (gruplar arası ve grup içi dahil)
 *       (2) Mashup sonucu üzerinden İlçe Bazlı Dirichlet Belirsizlik (0-100)
 *       (3) İlçe sonuçlarını il sonucuna uyumlamak için IPF (RAS) dengeleme
 *************************************************************************/
function getProvinceDistrictsDataMap() {
  if (typeof PROVINCE_DISTRICTS_DATA !== 'undefined' && PROVINCE_DISTRICTS_DATA) {
    return PROVINCE_DISTRICTS_DATA;
  }
  if (typeof window !== 'undefined' && window.PROVINCE_DISTRICTS_DATA) {
    return window.PROVINCE_DISTRICTS_DATA;
  }
  return null;
}

/*************************************************************************
 * KATILIM KATMANI (SİMÜLASYON ÖNCESİ BAZ DÜZELTMESİ)
 * - Ülke geneli hedef oylar DEĞİŞMEZ; katılım yalnızca bazları ve oy ağırlıklarını değiştirir,
 *   simülasyon bu yeni bazlardan ulusal hedefe (IPF) gider.
 * - Katılım oranı ve geçerli oy (ağırlık): 2023 verisinden. Parti katılımı (m, %0-100) ilçenin 2023
 *   parti oyunu m ile çarpar; listedeki 9 parti kendi ayarını, diğerleri 'diger' ayarını kullanır.
 *   İl ve ülke oy/katılımı ilçelerin toplamıdır.
 * - 2023'te oy vermeyenler (r, %0-100): (seçmen − oy kullanan) kitlesinin r kadarı sandığa gelir;
 *   tabanı değiştirmez, oy sayısını artırır.
 * - Taban değişimi: il ve ilçe HESAP bazları (CALC_BASE_DATA) her partinin katılım etki listesindeki
 *   ayarıyla çarpılıp 100'e dengelenir. Grafiklerdeki karşılaştırmalar her zaman 2023 bazıdır.
 *************************************************************************/
function getTurnoutSettings() {
  const tp = state.turnoutParty || {};
  const m = {};
  for (const id of [...TURNOUT_PARTY_IDS, 'diger']) {
    const v = Number(tp[id]);
    m[id] = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) / 100 : 1;
  }
  const r = Math.max(0, Math.min(100, Number(state.turnoutNonVoters) || 0)) / 100;
  const neutral = r === 0 && Object.values(m).every((x) => x === 1);
  return { m, r, neutral };
}

/** Hesap bazları (CALC_BASE_DATA): yoksa 2023 bazına düşer. */
function getCalcProvinceBase(pr) {
  const c = typeof CALC_BASE_DATA !== 'undefined' ? CALC_BASE_DATA.provinces[String(pr.id)] : null;
  return c || pr.base;
}
function getCalcDistrictBase(d) {
  const c = typeof CALC_BASE_DATA !== 'undefined' ? CALC_BASE_DATA.districts[d.id] : null;
  return c || d.base;
}
/** Bir partinin hesap bazını etkileyen katılım ayarı (katılım etki listesi). */
function getTurnoutEffectId(pid) {
  const map = typeof CALC_BASE_DATA !== 'undefined' ? CALC_BASE_DATA.turnoutEffect : null;
  if (map && map[pid]) return map[pid];
  return TURNOUT_PARTY_IDS.includes(pid) ? pid : 'diger';
}
/** Hesap bazı × etki listesindeki katılım ayarı, toplam 100'e dengelenir. */
function calcBaseWithTurnout(rawBase, m) {
  const out = {};
  let sum = 0;
  for (const pid of Object.keys(rawBase || {})) {
    const v = Math.max(0, Number(rawBase[pid]) || 0) * m[getTurnoutEffectId(pid)];
    out[pid] = v;
    sum += v;
  }
  if (sum <= 1e-12) return { ...rawBase };
  for (const pid of Object.keys(out)) out[pid] = (out[pid] / sum) * 100;
  return out;
}

/**
 * Oluşturulan partilerin hesap tabanı (katılım düzeltmesinden SONRA, o anki hesap bazlarından):
 * - Kaynak s'nin payı w_s (%), partinin tabanı T ise s'den gelen kısım T·w_s; bu kısım s'nin ülke geneli
 *   hesap oyunun (T·w_s / N_s) kadarıdır ve her il/ilçede s'nin yerel bazının o kadarı partiye yazılır.
 * - Kaynakların bazından düşülmez: eklenen oylar "artı"dır, satır sonra 100'e ölçeklenir; ölçeklemede
 *   oluşturulan partiler de dahil bölgedeki tüm partiler aynı oranda küçülür (ülke geneli taban T'nin
 *   biraz altında kalır). Pasif/aktif ayrımı yoktur: kaynakların ham hesap bazı kullanılır.
 * - İl ve ilçeler aynı ülke geneli oranları kullanır.
 */
function getCustomPartySourceWeights(cp) {
  const out = {};
  let sum = 0;
  for (const [pid, w] of Object.entries((cp && cp.sources) || {})) {
    const v = Math.max(0, Number(w) || 0);
    if (v <= 0 || !PARTY_MAP[pid] || PARTY_MAP[pid].isCustom) continue;
    out[pid] = v;
    sum += v;
  }
  // Kaynak seçilmemişse Diğer kaynak sayılır
  if (sum <= 0) return PARTY_MAP.diger ? { diger: 1 } : {};
  for (const pid of Object.keys(out)) out[pid] /= sum;
  return out;
}

function applyCustomPartyBases(prov, dist) {
  const cps = (typeof getCustomParties === 'function' ? getCustomParties() : []).filter((c) => PARTY_MAP[c.id]);
  if (cps.length === 0) return null;
  const provIds = Object.keys(prov);
  let tv = 0;
  const natSrc = {};
  for (const id of provIds) {
    const a = prov[id];
    tv += a.votes;
    for (const [pid, v] of Object.entries(a.base || {})) natSrc[pid] = (natSrc[pid] || 0) + a.votes * (Number(v) || 0);
  }
  if (tv <= 0) return null;
  for (const pid of Object.keys(natSrc)) natSrc[pid] /= tv;
  const plans = cps.map((c) => {
    const T = Math.max(0, Math.min(99, Number(c.base) || 0));
    const w = getCustomPartySourceWeights(c);
    const coef = {};
    for (const [pid, f] of Object.entries(w)) if ((natSrc[pid] || 0) > 1e-9) coef[pid] = (T * f) / natSrc[pid];
    return { id: c.id, T, coef };
  });
  const addOf = (base, pl) => {
    let a = 0;
    for (const [pid, cf] of Object.entries(pl.coef)) a += cf * Math.max(0, Number(base[pid]) || 0);
    return a;
  };
  const inject = (b) => {
    const adds = plans.map((pl) => addOf(b, pl));
    const A = adds.reduce((x, y) => x + y, 0);
    const sc = 100 / (100 + A);
    const out = {};
    for (const [pid, v] of Object.entries(b)) out[pid] = (Number(v) || 0) * sc;
    plans.forEach((pl, i) => (out[pl.id] = adds[i] * sc));
    return out;
  };
  const natCustom = {};
  for (const id of provIds) {
    prov[id].basePre = prov[id].base; // grup / bölme / küme seviyesi: oluşturulan partiler yokmuş gibi
    prov[id].base = inject(prov[id].base || {});
    for (const pl of plans) natCustom[pl.id] = (natCustom[pl.id] || 0) + (prov[id].votes * (prov[id].base[pl.id] || 0)) / tv;
  }
  for (const id of Object.keys(dist)) {
    dist[id].basePre = dist[id].base;
    dist[id].base = inject(dist[id].base || {});
  }
  return { natSrc, natCustom };
}

function computeTurnoutAdjustedData(settings) {
  const allDistData = getProvinceDistrictsDataMap();
  const { m, r } = settings;
  const multOf = (pid) => (pid === 'diger' ? m.diger : TURNOUT_PARTY_IDS.includes(pid) ? m[pid] : m.diger);
  const dist = {};
  const prov = {};
  let natE = 0, natKBase = 0, natKNew = 0, natVBase = 0, natVNew = 0;

  for (const pr of PROVINCES) {
    const cfg = allDistData ? allDistData[pr.id] : null;
    let pE = 0, pKBase = 0, pKNew = 0, pVBase = 0, pVNew = 0;
    for (const d of (cfg && cfg.districts) || []) {
      const raw = d.base || {};
      const V = Math.max(0, Number(d.votes) || 0);
      const E = Math.max(0, Number(d.secmen) || 0);
      const K = Math.max(V, Number(d.kullanan) || 0);
      let sumRaw = 0;
      let sumAdj = 0;
      const adj = {};
      for (const pid of Object.keys(raw)) {
        const val = Math.max(0, Number(raw[pid]) || 0);
        sumRaw += val;
        adj[pid] = val * multOf(pid);
        sumAdj += adj[pid];
      }
      const f = sumRaw > 0 ? sumAdj / sumRaw : 1;
      const validRatio = K > 0 ? V / K : 1;
      const inflowUsed = Math.max(0, E - K) * r;
      const usedNew = K * f + inflowUsed;
      const validNew = Math.max(1, V * f + inflowUsed * validRatio);
      dist[d.id] = {
        base: calcBaseWithTurnout(getCalcDistrictBase(d), m),
        votes: validNew,
        votesBase: V,
        electorate: E,
        turnoutBase: E > 0 ? (K / E) * 100 : null,
        turnoutMain: E > 0 ? (usedNew / E) * 100 : null,
        turnoutNew: E > 0 ? (usedNew / E) * 100 : null,
        turnoutRuleDelta: 0,
        _usedMain: usedNew,
        _validRatio: validRatio,
      };
      pE += E; pKBase += K; pKNew += usedNew; pVBase += V; pVNew += validNew;
    }
    prov[pr.id] = {
      base: calcBaseWithTurnout(getCalcProvinceBase(pr), m),
      votes: pVNew > 0 ? pVNew : pr.votes,
      votesBase: pVBase > 0 ? pVBase : pr.votes,
      electorate: pE,
      turnoutBase: pE > 0 ? (pKBase / pE) * 100 : null,
      turnoutMain: pE > 0 ? (pKNew / pE) * 100 : null,
      turnoutNew: pE > 0 ? (pKNew / pE) * 100 : null,
      turnoutRuleDelta: 0,
    };
    natE += pE; natKBase += pKBase; natKNew += pKNew; natVBase += pVBase; natVNew += pVNew;
  }

  // Bölge & Demografi katılım kuralları: ana katılım ayarının verdiği ülke geneli katılım oranına
  // (natKNew / natE) bağlı olarak dengelenir; özel parti tabanları ve seçim sonucu hesabı bundan sonra çalışır.
  const turnoutRuleMeta = applyRegionalTurnoutRulesToAdjustedData({
    allDistData,
    prov,
    dist,
    natE,
    natKMain: natKNew,
  });
  if (turnoutRuleMeta.active) {
    natKNew = turnoutRuleMeta.usedNew;
    natVNew = turnoutRuleMeta.validNew;
  }
  for (const id of Object.keys(dist)) {
    delete dist[id]._usedMain;
    delete dist[id]._validRatio;
  }

  const customInfo = applyCustomPartyBases(prov, dist);

  return {
    dist,
    prov,
    summary: {
      electorate: natE,
      usedBase: natKBase,
      usedNew: natKNew,
      validBase: natVBase,
      validNew: natVNew,
      turnoutBase: natE > 0 ? (natKBase / natE) * 100 : null,
      turnoutNew: natE > 0 ? (natKNew / natE) * 100 : null,
      turnoutTargetNat: turnoutRuleMeta.targetNatTurnout,
      turnoutRulesActive: turnoutRuleMeta.active,
      turnoutRulesRawNat: turnoutRuleMeta.rawNatTurnout,
      turnoutRulesCount: turnoutRuleMeta.ruleCount,
      turnoutRulesAffectedDistricts: turnoutRuleMeta.affectedDistricts,
      turnoutRulesAffectedProvinces: turnoutRuleMeta.affectedProvinces,
      turnoutRuleStats: turnoutRuleMeta.byRule,
      settings: { party: { ...(state.turnoutParty || {}) }, nonVoters: Number(state.turnoutNonVoters) || 0 },
      customNatSrc: customInfo ? customInfo.natSrc : null, // kaynakların ülke geneli hesap bazları (ekleme öncesi)
      customNatBase: customInfo ? customInfo.natCustom : null, // oluşturulan partilerin 100'e dengeleme sonrası ülke geneli tabanı
    },
  };
}

/**
 * Katılım düzeltmesi yalnızca arka plandaki hesap bazlarını değiştirir. Simülasyondan sonra
 * sonuçlardaki karşılaştırma alanları (baz oran, fark, 2023 birincisi, el değiştirme) orijinal
 * 2023 bazlarıyla yeniden hesaplanır. Hesapta kullanılan bazlar *Calc alanlarında saklanır.
 */
/** Grup üyesinin (bölünmüşse parçanın) baz oyu: parça = pay × partinin baz oyu. */
function voteGroupMemberBaseOf(memberParty, memberShare, key, baseObj) {
  const pid = (memberParty && memberParty[key]) || key;
  const sh = memberShare && memberShare[key] !== undefined ? memberShare[key] : 1;
  return sh * (Number(baseObj[pid]) || 0);
}

function applyDisplayBases2023(sim) {
  const ids = sim.activePartyIds || getActivePartyIds();
  // Katmanların gruba atanmış pasif partileri farklı olabilir: grup bazları her girdinin kendi listesiyle
  // CB tarzı dağıtılan grup bazlarının 2023 karşılığı (katman ağacı başına önbellek)
  const dyn2023Cache = new Map();
  const dyn2023For = (tree, inact, frac) => {
    if (!dyn2023Cache.has(tree)) {
      const natG = inact && inact.length ? computeGroupNationalBase(ids, inact, frac) : computeEffectiveNationalBase(ids);
      const targets = {};
      for (const [pid, ws] of Object.entries(tree.W)) for (const [gid, w] of Object.entries(ws)) targets[gid] = (targets[gid] || 0) + w * (natG[pid] || 0);
      const getBase = (prov) => {
        const eb = computeEffectiveRegionBase(prov.base, ids);
        return inact && inact.length ? computeGroupRegionBase(prov.base, eb, inact, frac) : eb;
      };
      dyn2023Cache.set(tree, computeDynamicGroupBases(tree, PROVINCES, getBase, natG, targets));
    }
    return dyn2023Cache.get(tree);
  };
  const rerank = (res, eb, rawBase = null, provId = null) => {
    res.effBaseCalc = res.effBase;
    res.effBase = eb;
    for (const item of res.ranked || []) {
      item.base = eb[item.id] || 0;
      item.diff = item.val - item.base;
    }
    const candIds = ids.filter((id) => !isDigerEntityId(id));
    const poolIds = candIds.length > 0 ? candIds : ids;
    let best = poolIds[0];
    for (const pid of poolIds) if ((eb[pid] || 0) > (eb[best] || 0)) best = pid;
    res.baseWinnerId = best;
    res.flipped = res.winnerId !== best;
    const ebGCache = new Map();
    const ebGFor = (inact, frac) => {
      if (!rawBase || !inact || inact.length === 0) return eb;
      const key = inactiveBaseKey(inact, frac);
      if (!ebGCache.has(key)) ebGCache.set(key, computeGroupRegionBase(rawBase, eb, inact, frac));
      return ebGCache.get(key);
    };
    for (const g of res.voteGroupBreakdown || []) {
      // Hesapta kullanılan baz değerleri ayrıca saklanır (gösterimde seçilebilir)
      if (g.basePctCalc === undefined) {
        g.basePctCalc = g.basePct;
        g.memberBaseCalc = g.memberBase ? { ...g.memberBase } : null;
      }
      const stat = (sim.voteGroupStats || []).find((x) => x.id === g.id && x.layerId === g.layerId);
      const members = g.members || stat?.members || [];
      const bw = g.baseWeights || stat?.baseWeights || Object.fromEntries(members.map((pid) => [pid, 1]));
      const ebG = ebGFor(g.inactIds || stat?.inactIds || [], g.inactFrac || stat?.inactFrac || null);
      const glIds = g.glInactIds || stat?.glInactIds;
      const glFrac = g.glInactFrac || stat?.glInactFrac || null;
      const ebGL = glIds ? ebGFor(glIds, glFrac) : ebG;
      g.basePct = sumWeighted(bw, (pid) => ebGL[pid] || 0);
      if (provId !== null && g.baseTree && g.dynGroupIds) {
        const row = (glIds ? dyn2023For(g.baseTree, glIds, glFrac) : dyn2023For(g.baseTree, g.inactIds || [], g.inactFrac || null))[provId] || {};
        g.basePct = g.dynGroupIds.reduce((a, gid) => a + (row[gid] || 0), 0);
      }
      g.diffPct = g.simPct - g.basePct;
      if (g.memberBase) for (const pid of members) g.memberBase[pid] = voteGroupMemberBaseOf(g.memberParty || stat?.memberParty, g.memberShare || stat?.memberShare, pid, ebG);
    }
  };

  // Ülke geneli baz
  sim.effectiveNationalBaseCalc = sim.effectiveNationalBase;
  sim.effectiveNationalBase = computeEffectiveNationalBase(ids);
  const natGCache = new Map();
  for (const g of sim.voteGroupStats || []) {
    const inact = g.inactIds || [];
    const key = inactiveBaseKey(inact, g.inactFrac);
    if (!natGCache.has(key))
      natGCache.set(key, inact.length ? computeGroupNationalBase(ids, inact, g.inactFrac || null) : sim.effectiveNationalBase);
    const natG = natGCache.get(key);
    if (g.baseCalc === undefined) {
      g.baseCalc = g.base;
      g.memberBaseCalc = g.memberBase;
    }
    let natGL = natG;
    if (g.glInactIds) {
      const glFrac = g.glInactFrac || null;
      const keyL = 'GL|' + inactiveBaseKey(g.glInactIds, glFrac);
      if (!natGCache.has(keyL))
        natGCache.set(keyL, g.glInactIds.length ? computeGroupNationalBase(ids, g.glInactIds, glFrac) : sim.effectiveNationalBase);
      natGL = natGCache.get(keyL);
    }
    g.base = g.baseWeights
      ? sumWeighted(g.baseWeights, (pid) => natGL[pid] || 0)
      : (g.members || []).reduce((a, pid) => a + (natG[pid] || 0), 0);
    g.memberBase = (g.members || []).reduce((a, pid) => a + voteGroupMemberBaseOf(g.memberParty, g.memberShare, pid, natG), 0);
  }

  // İller
  const baseWinnersCount = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  const flippedProvinces = [];
  for (const prov of PROVINCES) {
    const res = sim.provinceResults[prov.id];
    if (!res) continue;
    rerank(res, computeEffectiveRegionBase(prov.base, ids), prov.base, prov.id);
    baseWinnersCount[res.baseWinnerId] = (baseWinnersCount[res.baseWinnerId] || 0) + 1;
    if (res.flipped) flippedProvinces.push(prov.id);

    // İlçeler
    const dSim = sim.districtDemos ? sim.districtDemos[prov.id] : null;
    if (dSim && dSim.districtResults) {
      const flippedDistricts = [];
      for (const d of dSim.districts || []) {
        const dr = dSim.districtResults[d.id];
        if (!dr) continue;
        rerank(dr, computeEffectiveRegionBase(d.base, ids), d.base);
        if (dr.flipped) flippedDistricts.push(d.id);
      }
      dSim.flippedDistricts = flippedDistricts;
    }
  }
  sim.baseWinnersCount = baseWinnersCount;
  sim.flippedProvinces = flippedProvinces;
  if (sim.districtSummary) {
    sim.districtSummary.flippedDistrictsTotal = Object.values(sim.districtDemos || {})
      .reduce((a, d) => a + (d.flippedDistricts ? d.flippedDistricts.length : 0), 0);
  }

  // Çok bölgeli illerin seçim bölgeleri (computeEffectiveRegionBase zaten Ulusal OL tabanlarını birleştirir)
  const baseUnits = buildElectoralConstituencies(null, null, true);
  for (const unit of baseUnits) {
    if (!unit.isMultiRegionUnit) continue;
    const reg = sim.regionsById ? sim.regionsById[unit.regionId] : null;
    if (!reg) continue;
    reg.baseVotesCalc = reg.baseVotes;
    reg.baseVotes = unit.baseVotes;
    rerank(reg, unit.baseVotes);
    delete reg.effBase;
    delete reg.effBaseCalc;
  }
}

/*************************************************************************
 * 6D. ORTAK LİSTE MOTORU (ULUSAL MİLLİ BAKİYE KONTENJAN + BÖLGESEL)
 *************************************************************************/
/** 87 seçim çevresinin ham (birleştirilmemiş) HESAP bazlarını ve seçmen ağırlıklarını döndürür. */
function buildRawCalcConstituencies(adj) {
  const allDistData = getProvinceDistrictsDataMap();
  const units = [];
  for (const prov of PROVINCES) {
    const pAdj = adj.prov[prov.id] || { base: getCalcProvinceBase(prov), votes: prov.votes };
    const regConfigs = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(prov.id) : null;
    if (regConfigs && regConfigs.length > 1) {
      for (const reg of regConfigs) {
        let regVotes = 0;
        const sums = {};
        const dIds = reg.districtIds || [];
        for (const did of dIds) {
          const dAdj = adj.dist[did];
          const cfgDist = allDistData?.[prov.id]?.districts?.find((x) => x.id === did);
          const dBase = dAdj ? dAdj.base : cfgDist ? getCalcDistrictBase(cfgDist) : pAdj.base;
          const v = Math.max(0, Number(dAdj ? dAdj.votes : cfgDist?.votes) || 0);
          regVotes += v;
          for (const [pid, val] of Object.entries(dBase || {})) {
            sums[pid] = (sums[pid] || 0) + (Math.max(0, Number(val) || 0) / 100) * v;
          }
        }
        const calcBase = {};
        if (regVotes > 1e-9) {
          for (const pid of Object.keys(sums)) calcBase[pid] = (sums[pid] / regVotes) * 100;
        } else {
          Object.assign(calcBase, pAdj.base || {});
          regVotes = (pAdj.votes || prov.votes) * (reg.mv / Math.max(1, prov.mv));
        }
        units.push({
          id: reg.id,
          sortKey: prov.id * 10 + reg.regionNo,
          provId: prov.id,
          regionId: reg.id,
          plate: prov.plate,
          name: reg.name,
          shortName: reg.shortName,
          mv: reg.mv,
          votes: regVotes,
          calcBase,
        });
      }
    } else {
      units.push({
        id: String(prov.id),
        sortKey: prov.id * 10,
        provId: prov.id,
        regionId: null,
        plate: prov.plate,
        name: prov.name,
        shortName: prov.name,
        mv: prov.mv,
        votes: pAdj.votes || prov.votes,
        calcBase: { ...(pAdj.base || {}) },
      });
    }
  }
  return units;
}

/** Verilen ondalık ağırlıkları tam olarak targetSum (600) tamsayı koltuğa yuvarlar (Hamilton). */
function allocateIntegerQuotas600(rawQuotasByPid, memberIds, targetSum = 600) {
  const sum = memberIds.reduce((a, pid) => a + Math.max(0, Number(rawQuotasByPid[pid]) || 0), 0);
  const out = {};
  if (sum <= 1e-9) {
    const base = Math.floor(targetSum / Math.max(1, memberIds.length));
    let rem = targetSum - base * memberIds.length;
    for (const pid of memberIds) {
      out[pid] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    }
    return out;
  }
  const exact = memberIds.map((pid) => {
    const ex = (Math.max(0, Number(rawQuotasByPid[pid]) || 0) / sum) * targetSum;
    const fl = Math.floor(ex + 1e-9);
    return { pid, fl, frac: ex - fl };
  });
  let used = 0;
  for (const x of exact) {
    out[x.pid] = x.fl;
    used += x.fl;
  }
  exact.sort((a, b) => b.frac - a.frac);
  let i = 0;
  while (used < targetSum && exact.length > 0) {
    out[exact[i % exact.length].pid] += 1;
    used += 1;
    i += 1;
  }
  return out;
}

/**
 * Ulusal Ortak Liste il/bölge kontenjan & liste sırası dağıtıcı:
 * 1) Verilen kontenjanların oranı (örn. YEP %90, TİP %10)
 * 2) Gerçek ülke geneli HESAP baz oylarının kendi içlerindeki oranı (örn. YEP %96, TİP %4)
 * 3) Katsayı çarpanı: factor_p = quotaPct_p / basePct_p (örn. 90/96 ve 10/4)
 * 4) Her seçim çevresindeki HESAP baz oyu × factor_p -> katsayılar ve kota
 * 5) Kotayı geçenler (direkt) listenin üst sıralarını kendi içinde D'Hondt ile doldurur
 * 6) Eksiltme (3 MV -> 2 MV -> Diğerleri) + Kota yakınlığıyla bakiye dağıtımı (2 MV -> 3 MV -> Diğerleri)
 */
function computeNationalJointListPlans(adjInput = null) {
  const lists = Array.isArray(state.nationalJointLists) ? state.nationalJointLists : [];
  if (lists.length === 0) return {};

  const adj = adjInput || computeTurnoutAdjustedData(getTurnoutSettings());
  const activeIds = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  const activeSet = new Set(activeIds);
  const { byParty } =
    typeof getActiveAllianceRegistry === 'function'
      ? getActiveAllianceRegistry(activeIds)
      : { byParty: {} };
  const rawUnits = buildRawCalcConstituencies(adj);

  // Gerçek ülke geneli baz HESAP oyları (tüm partiler, aktif+pasif+özel)
  const natCalcSums = {};
  let totalCalcVotes = 0;
  for (const pr of PROVINCES) {
    const pa = adj.prov[pr.id];
    if (!pa) continue;
    totalCalcVotes += pa.votes;
    for (const [pid, val] of Object.entries(pa.base || {})) {
      natCalcSums[pid] = (natCalcSums[pid] || 0) + (Math.max(0, Number(val) || 0) / 100) * pa.votes;
    }
  }
  const natCalcBase = {};
  for (const p of PARTIES) {
    natCalcBase[p.id] = totalCalcVotes > 0 ? (natCalcSums[p.id] || 0) / totalCalcVotes * 100 : 0;
  }

  const plans = {};

  for (const list of lists) {
    const mainPid = list?.mainPartyId;
    if (!mainPid || mainPid === 'diger' || !PARTY_MAP[mainPid] || !activeSet.has(mainPid)) continue;
    const mainAll = byParty[mainPid];
    if (!mainAll || mainAll.members.length < 2) continue;
    const rawMembers = (list.members || []).filter(
      (m) =>
        m &&
        m.partyId &&
        PARTY_MAP[m.partyId] &&
        m.partyId !== 'diger' &&
        activeSet.has(m.partyId) &&
        byParty[m.partyId]?.id === mainAll.id
    );
    // Üyeleri tekilleştir
    const seen = new Set();
    const members = [];
    for (const m of rawMembers) {
      if (seen.has(m.partyId)) continue;
      seen.add(m.partyId);
      members.push({ partyId: m.partyId, quota: Math.max(0, Number(m.quota) || 0) });
    }
    if (!seen.has(mainPid)) members.unshift({ partyId: mainPid, quota: 0 });
    if (members.length < 2) continue;

    const memberIds = members.map((m) => m.partyId);
    const rawQuotaMap = Object.fromEntries(members.map((m) => [m.partyId, m.quota]));
    const targetSeats600 = allocateIntegerQuotas600(rawQuotaMap, memberIds, 600);
    const quotaPctByParty = {};
    for (const pid of memberIds) quotaPctByParty[pid] = (targetSeats600[pid] / 600) * 100;

    // Gerçek ülke geneli baz HESAP oylarının kendi içlerindeki oranı
    const effNatMember = {};
    let memberNatSum = 0;
    for (const pid of memberIds) {
      const v = Math.max(1e-6, natCalcBase[pid] || 0);
      effNatMember[pid] = v;
      memberNatSum += v;
    }
    const basePctByParty = {};
    const factorByParty = {};
    for (const pid of memberIds) {
      basePctByParty[pid] = memberNatSum > 0 ? (effNatMember[pid] / memberNatSum) * 100 : 100 / memberIds.length;
      factorByParty[pid] = basePctByParty[pid] > 1e-9 ? quotaPctByParty[pid] / basePctByParty[pid] : 1;
    }

    // 1-2. Aşama: Her seçim çevresinde katsayılar, kota ve direkt koltuklar + 1. parti garantisi
    const byUnitState = {};
    const directTotal = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
    const deductedByParty = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
    const remainderByParty = Object.fromEntries(memberIds.map((pid) => [pid, 0]));

    for (const unit of rawUnits) {
      const coefByParty = {};
      const absScoreByParty = {};
      let scoreSum = 0;
      for (const pid of memberIds) {
        const cb = Math.max(0, Number(unit.calcBase[pid]) || 0);
        const cf = cb * factorByParty[pid];
        const absSc = (cf / 100) * unit.votes;
        coefByParty[pid] = cf;
        absScoreByParty[pid] = absSc;
        scoreSum += absSc;
      }

      let topPid = mainPid;
      let topScore = -1;
      for (const pid of memberIds) {
        if (absScoreByParty[pid] > topScore + 1e-12) {
          topScore = absScoreByParty[pid];
          topPid = pid;
        }
      }

      const quota = unit.mv > 0 ? scoreSum / unit.mv : 0;
      const dRaw = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
      const dCur = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
      const dDed = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
      const s3Final = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
      let assigned = 0;

      if (quota > 1e-9) {
        for (const pid of memberIds) {
          const full = Math.floor(absScoreByParty[pid] / quota + 1e-9);
          const used = Math.min(full, unit.mv - assigned);
          dRaw[pid] = used;
          dCur[pid] = used;
          assigned += used;
        }
      } else if (unit.mv > 0) {
        dRaw[topPid] = 1;
        dCur[topPid] = 1;
        assigned = 1;
      }

      let gotFirstPlaceGuarantee = false;
      if (topPid && unit.mv > 0 && dCur[topPid] === 0 && assigned < unit.mv) {
        dRaw[topPid] = 1;
        dCur[topPid] = 1;
        assigned += 1;
        gotFirstPlaceGuarantee = true;
      }

      for (const pid of memberIds) directTotal[pid] += dCur[pid];

      byUnitState[unit.id] = {
        unit,
        coefByParty,
        absScoreByParty,
        scoreSum,
        quota,
        lockedPartyId: topPid,
        gotFirstPlaceGuarantee,
        dRaw,
        dCur,
        dDed,
        s3Final,
        openSeats: Math.max(0, unit.mv - assigned),
        deductionRecords: [],
        remainderRecords: [],
      };
    }

    // 3. Aşama: Fazlalıkların eksiltilmesi (önce 3 MV -> sonra 2 MV -> Diğerleri)
    const deductionRecordsAll = [];
    for (const pid of memberIds) {
      let excess = directTotal[pid] - targetSeats600[pid];
      while (excess > 0) {
        let bestUnit = null;
        let bestTier = 99;
        let bestMargin = Infinity;
        let bestAbs = Infinity;

        for (const unit of rawUnits) {
          const st = byUnitState[unit.id];
          const cur = st.dCur[pid] || 0;
          const floor = st.lockedPartyId === pid ? 1 : 0;
          if (cur <= floor) continue;
          const tier = getMilliBakiyeDeductionTier(unit.mv);
          const qUnits = st.quota > 1e-9 ? st.absScoreByParty[pid] / st.quota : 0;
          const margin = qUnits - cur;
          const absV = st.absScoreByParty[pid] || 0;

          if (
            tier < bestTier ||
            (tier === bestTier &&
              (margin < bestMargin - 1e-9 ||
                (Math.abs(margin - bestMargin) <= 1e-9 && absV < bestAbs)))
          ) {
            bestUnit = unit;
            bestTier = tier;
            bestMargin = margin;
            bestAbs = absV;
          }
        }
        if (!bestUnit) break;
        const st = byUnitState[bestUnit.id];
        const prevDirect = st.dCur[pid];
        st.dCur[pid] -= 1;
        st.dDed[pid] += 1;
        st.openSeats += 1;
        directTotal[pid] -= 1;
        deductedByParty[pid] += 1;
        excess -= 1;

        const rec = {
          partyId: pid,
          unitId: bestUnit.id,
          provName: bestUnit.name,
          mv: bestUnit.mv,
          tier: bestTier,
          prevDirect,
          newDirect: st.dCur[pid],
          margin: bestMargin,
        };
        st.deductionRecords.push(rec);
        deductionRecordsAll.push(rec);
      }
    }

    // Korumalı 1. parti nedeniyle tavan aşımı (overhang) oluşursa toplamı 600'de tut
    const finalTarget600 = { ...targetSeats600 };
    let overhang = 0;
    for (const pid of memberIds) {
      if (directTotal[pid] > finalTarget600[pid]) {
        overhang += directTotal[pid] - finalTarget600[pid];
        finalTarget600[pid] = directTotal[pid];
      }
    }
    while (overhang > 0) {
      const donor = memberIds
        .filter((pid) => finalTarget600[pid] > directTotal[pid])
        .sort((a, b) => (finalTarget600[b] - directTotal[b]) - (finalTarget600[a] - directTotal[a]))[0];
      if (!donor) break;
      finalTarget600[donor] -= 1;
      overhang -= 1;
    }

    // 4. Aşama: Kota yakınlığı üzerinden sıra sıra dağıtım (önce 2 MV -> sonra 3 MV -> Diğerleri)
    const remNeed = {};
    let totalOpen = 0;
    for (const pid of memberIds) {
      remNeed[pid] = Math.max(0, finalTarget600[pid] - directTotal[pid]);
      totalOpen += remNeed[pid];
    }

    let assignSeq = 0;
    while (totalOpen > 0) {
      let bestUnit = null;
      let bestPid = null;
      let bestTier = 99;
      let bestProx = -1;
      let bestDhondt = -1;
      let bestAbs = -1;
      let bestRemScore = 0;

      for (const unit of rawUnits) {
        const st = byUnitState[unit.id];
        if (st.openSeats <= 0) continue;
        const tier = getMilliBakiyeDistributionTier(unit.mv);
        for (const pid of memberIds) {
          if (remNeed[pid] <= 0) continue;
          const curSeats = (st.dCur[pid] || 0) + (st.s3Final[pid] || 0);
          const absSc = st.absScoreByParty[pid] || 0;
          const remSc = st.quota > 1e-9 ? Math.max(0, absSc - curSeats * st.quota) : absSc;
          const prox = st.quota > 1e-9 ? Math.min(0.999999, remSc / st.quota) : 0;
          const dhondtTie = st.quota > 1e-9 ? absSc / ((curSeats + 1) * st.quota) : absSc / (curSeats + 1);

          if (
            bestUnit === null ||
            tier < bestTier ||
            (tier === bestTier &&
              (prox > bestProx + 1e-9 ||
                (Math.abs(prox - bestProx) <= 1e-9 &&
                  (dhondtTie > bestDhondt + 1e-9 ||
                    (Math.abs(dhondtTie - bestDhondt) <= 1e-9 && absSc > bestAbs)))))
          ) {
            bestUnit = unit;
            bestPid = pid;
            bestTier = tier;
            bestProx = prox;
            bestDhondt = dhondtTie;
            bestAbs = absSc;
            bestRemScore = remSc;
          }
        }
      }

      if (!bestUnit || !bestPid) break;
      assignSeq += 1;
      const st = byUnitState[bestUnit.id];
      st.s3Final[bestPid] += 1;
      st.openSeats -= 1;
      remNeed[bestPid] -= 1;
      remainderByParty[bestPid] += 1;
      totalOpen -= 1;

      st.remainderRecords.push({
        partyId: bestPid,
        assignOrder: assignSeq,
        tier: bestTier,
        proximity: bestProx,
        remScore: bestRemScore,
      });
    }

    // 5. Aşama: Her seçim çevresinde liste sırasını oluştur (direktler en üstte D'Hondt ile, sonra bakiyeler)
    const byUnit = {};
    for (const unit of rawUnits) {
      const st = byUnitState[unit.id];
      const slots = [];

      // Kotayı geçen direkt koltuklar listenin en üstünde D'Hondt sırasıyla yer alır
      const placedDirect = Object.fromEntries(memberIds.map((pid) => [pid, 0]));
      const totalDirectInUnit = memberIds.reduce((a, pid) => a + (st.dCur[pid] || 0), 0);
      for (let k = 0; k < totalDirectInUnit; k++) {
        let pickPid = null;
        let pickQ = -1;
        let pickAbs = -1;
        for (const pid of memberIds) {
          if (placedDirect[pid] >= (st.dCur[pid] || 0)) continue;
          const absSc = st.absScoreByParty[pid] || 0;
          const q = absSc / (placedDirect[pid] + 1);
          if (q > pickQ + 1e-9 || (Math.abs(q - pickQ) <= 1e-9 && absSc > pickAbs)) {
            pickQ = q;
            pickAbs = absSc;
            pickPid = pid;
          }
        }
        if (pickPid) {
          placedDirect[pickPid] += 1;
          slots.push({
            slotNo: slots.length + 1,
            partyId: pickPid,
            isDirect: true,
            quotient: pickQ,
            proximity: null,
          });
        }
      }

      // Bakiye (4. aşama) koltukları: dağıtım sırası (yüksek kota yakınlığı önce)
      const remSorted = st.remainderRecords.slice().sort((a, b) => a.assignOrder - b.assignOrder);
      for (const rr of remSorted) {
        slots.push({
          slotNo: slots.length + 1,
          partyId: rr.partyId,
          isDirect: false,
          quotient: null,
          proximity: rr.proximity,
          assignOrder: rr.assignOrder,
        });
      }

      byUnit[unit.id] = {
        unitId: unit.id,
        unitName: unit.name,
        mv: unit.mv,
        quota: st.quota,
        coefByParty: st.coefByParty,
        absScoreByParty: st.absScoreByParty,
        lockedPartyId: st.lockedPartyId,
        gotFirstPlaceGuarantee: st.gotFirstPlaceGuarantee,
        directSeats: { ...st.dCur },
        remainderSeats: { ...st.s3Final },
        deductedSeats: { ...st.dDed },
        deductionRecords: st.deductionRecords,
        slots,
      };
    }

    plans[list.id] = {
      id: list.id,
      name: list.name || 'Ulusal Ortak Liste',
      mainPartyId: mainPid,
      memberIds,
      natCalcBase: Object.fromEntries(memberIds.map((pid) => [pid, natCalcBase[pid] || 0])),
      quotaPctByParty,
      basePctByParty,
      factorByParty,
      targetSeats600: finalTarget600,
      requestedQuotas: rawQuotaMap,
      directTotal,
      deductedByParty,
      remainderByParty,
      deductionRecordsAll,
      byUnit,
    };
  }

  return plans;
}

/**
 * Bölgesel Ortak Liste haritasını döndürür: { [unitId]: { listId, listName, mainPartyId, members, slots, quotas } }
 * Kural: Sadece aktif partiler olabilir, oluşturulan (isCustom) partiler kullanılabilir.
 */
function buildRegionalJointListMap(activePartyIds, constituencies) {
  const activeSet = new Set(activePartyIds || []);
  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(activePartyIds) : {})
  );
  const { byParty, multiById } =
    typeof getActiveAllianceRegistry === 'function'
      ? getActiveAllianceRegistry(activePartyIds)
      : { byParty: {}, multiById: {} };
  const unitById = Object.fromEntries((constituencies || []).map((u) => [u.id, u]));
  const out = {};

  for (const rj of state.regionalJointLists || []) {
    const candMembers = [];
    for (const pid of rj.members || []) {
      if (!pid || pid === 'diger' || !PARTY_MAP[pid]) continue;
      if (!activeSet.has(pid) || njlPartners.has(pid)) continue;
      if (!byParty[pid] || !multiById[byParty[pid].id]) continue;
      if (!candMembers.includes(pid)) candMembers.push(pid);
    }
    const anchorAllId =
      rj.allianceId && multiById[rj.allianceId] ? rj.allianceId : byParty[candMembers[0]]?.id || null;
    if (!anchorAllId || !multiById[anchorAllId]) continue;
    const cleanMembers = candMembers.filter((pid) => byParty[pid]?.id === anchorAllId);
    if (cleanMembers.length < 2) continue;

    for (const unitId of rj.regions || []) {
      const unit = unitById[unitId];
      if (!unit || out[unitId]) continue;
      const cfg = (rj.perRegion && rj.perRegion[unitId]) || {};
      const mainPartyId = cleanMembers.includes(cfg.mainPartyId) ? cfg.mainPartyId : cleanMembers[0];

      // Manuel kontenjan/sıra: eksikse ana partiyle tamamlanır
      const slots = [];
      const rawSlots = Array.isArray(cfg.slots) ? cfg.slots : [];
      for (let i = 0; i < unit.mv; i++) {
        const sp = rawSlots[i];
        slots.push({
          slotNo: i + 1,
          partyId: cleanMembers.includes(sp) ? sp : mainPartyId,
          isDirect: true,
        });
      }
      const quotas = Object.fromEntries(cleanMembers.map((m) => [m, 0]));
      for (const s of slots) quotas[s.partyId] = (quotas[s.partyId] || 0) + 1;

      out[unitId] = {
        listId: rj.id,
        listName: rj.name || 'Bölgesel Ortak Liste',
        mainPartyId,
        members: cleanMembers,
        slots,
        quotas,
      };
    }
  }

  return out;
}

/**
 * Bölgesel Taban Birleştirme haritasını döndürür: { [unitId]: [ { listId, listName, mainPartyId, members } ] }
 * Kural: Sadece aktif partiler olabilir (custom dahil), ittifak şartı yoktur, kontenjan verilmez.
 * Aynı bölgede Bölgesel Ortak Liste veya başka bir Bölgesel Taban Birleştirme'deki partilerle çakışmaz.
 */
function buildRegionalBaseMergeMap(activePartyIds, constituencies, regionalJointMap = null) {
  const activeSet = new Set(activePartyIds || []);
  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(activePartyIds) : {})
  );
  const unitById = Object.fromEntries((constituencies || []).map((u) => [u.id, u]));
  const rjMap = regionalJointMap || {};
  const usedPartyByUnit = {};
  for (const [uid, rj] of Object.entries(rjMap)) {
    usedPartyByUnit[uid] = new Set(rj.members || []);
  }
  const out = {};

  for (const rbm of state.regionalBaseMerges || []) {
    if (!rbm) continue;
    const cleanMembers = [];
    for (const pid of rbm.members || []) {
      if (!pid || pid === 'diger' || !PARTY_MAP[pid]) continue;
      if (!activeSet.has(pid) || njlPartners.has(pid)) continue;
      if (!cleanMembers.includes(pid)) cleanMembers.push(pid);
    }
    if (cleanMembers.length < 2) continue;

    for (const unitId of rbm.regions || []) {
      const unit = unitById[unitId];
      if (!unit) continue;
      if (!usedPartyByUnit[unitId]) usedPartyByUnit[unitId] = new Set();
      if (cleanMembers.some((m) => usedPartyByUnit[unitId].has(m))) continue;

      const cfg = (rbm.perRegion && rbm.perRegion[unitId]) || {};
      const mainPartyId = cleanMembers.includes(cfg.mainPartyId) ? cfg.mainPartyId : cleanMembers[0];
      for (const m of cleanMembers) usedPartyByUnit[unitId].add(m);

      if (!out[unitId]) out[unitId] = [];
      out[unitId].push({
        listId: rbm.id,
        listName: rbm.name || 'Bölgesel Taban Birleştirme',
        mainPartyId,
        members: cleanMembers,
      });
    }
  }

  return out;
}

// Canlı gösterimler için il hesap bazları önbelleği (katılım ayarlarına göre)
let calcProvinceBaseCache = null;

/**
 * fn'i illerin hesap bazlarıyla (simülasyonun kullandığı il verileri + katılım düzeltmesi) çalıştırır;
 * bitince 2023 bazları geri yüklenir. Grup kartlarındaki "hesap bazı" gösterimi için.
 */
function withCalcProvinceBases(fn, groupLevel = false) {
  const settings = getTurnoutSettings();
  const key = JSON.stringify([
    settings,
    typeof getCustomParties === 'function' ? getCustomParties() : [],
    getTurnoutSwingRuleCacheKey(),
  ]);
  if (!calcProvinceBaseCache || calcProvinceBaseCache.key !== key) {
    const adj = computeTurnoutAdjustedData(settings);
    calcProvinceBaseCache = { key, prov: adj.prov, dist: adj.dist };
  }
  const saved = [];
  for (const pr of PROVINCES) {
    const a = calcProvinceBaseCache.prov[pr.id];
    if (!a) continue;
    saved.push([pr, pr.base, pr.votes]);
    pr.base = groupLevel && a.basePre ? a.basePre : a.base;
    pr.votes = a.votes;
  }
  try {
    return fn();
  } finally {
    for (const [obj, base, votes] of saved) {
      obj.base = base;
      obj.votes = votes;
    }
  }
}

/**
 * Simülasyonu hesap bazlarıyla (yeni il verileri, üretilmiş ilçe bazları, katılım düzeltmesi)
 * çalıştırır: il/ilçe base ve votes alanları geçici olarak değiştirilir, simülasyon bitince 2023
 * değerleri geri yüklenir ve gösterilen karşılaştırma alanları 2023 bazlarıyla yeniden yazılır.
 */
function runSimulation() {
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
      saved.push([d, d.base, d.votes, d.basePre, d.votesBase]);
      d.base = ad.base;
      d.votes = ad.votes;
      d.basePre = ad.basePre;
      d.votesBase = ad.votesBase;
    }
  }
  const njlPlans = computeNationalJointListPlans(adj);
  let sim;
  try {
    sim = runSimulationCore(njlPlans, adj.summary);
  } finally {
    for (const [obj, base, votes, basePre, votesBase] of saved) {
      obj.base = base;
      obj.votes = votes;
      if (basePre === undefined) delete obj.basePre;
      else obj.basePre = basePre;
      if (votesBase === undefined) delete obj.votesBase;
      else obj.votesBase = votesBase;
    }
  }

  // Grafiklerdeki karşılaştırma değerleri her zaman 2023 bazlarını göstersin
  applyDisplayBases2023(sim);

  // Katılım göstergelerini sonuçlara ekle
  sim.turnoutSummary = adj.summary;
  for (const pr of PROVINCES) {
    const res = sim.provinceResults[pr.id];
    const a = adj.prov[pr.id];
    if (res && a) {
      res.votes = a.votes;
      res.votesBase = a.votesBase;
      res.electorate = a.electorate;
      res.turnoutBase = a.turnoutBase;
      res.turnoutMain = a.turnoutMain;
      res.turnoutNew = a.turnoutNew;
      res.turnoutRuleDelta = a.turnoutRuleDelta || 0;
    }
    const dSim = sim.districtDemos ? sim.districtDemos[pr.id] : null;
    if (dSim) {
      dSim.turnoutBase = a ? a.turnoutBase : null;
      dSim.turnoutMain = a ? a.turnoutMain : null;
      dSim.turnoutNew = a ? a.turnoutNew : null;
      dSim.turnoutRuleDelta = a ? (a.turnoutRuleDelta || 0) : 0;
      for (const id of Object.keys(dSim.districtResults || {})) {
        const ad = adj.dist[id];
        const dr = dSim.districtResults[id];
        if (!ad || !dr) continue;
        dr.votes = ad.votes;
        dr.votesBase = ad.votesBase;
        dr.electorate = ad.electorate;
        dr.turnoutBase = ad.turnoutBase;
        dr.turnoutMain = ad.turnoutMain;
        dr.turnoutNew = ad.turnoutNew;
        dr.turnoutRuleDelta = ad.turnoutRuleDelta || 0;
      }
    }
  }
  return sim;
}

/**
 * Bir oy katmanının ilçe hesabı (deterministik, belirsizliksiz): il sonucu hedef alınarak katmanın
 * grupları ve geçiş ayarlarıyla ilçe parti payları. Gruplarda hesaplanan pasif partiler Diğer'e yazılır.
 */
function computeDistrictLayer(lr, env) {
  const { districts, provId, provObj, provBase, distEffBaseById, provBasePre, distEffBasePreById, provSimVotes, allPartyIds } = env;
  const voteGroupCtx = lr.voteGroupCtx;
  const out = {
    lr,
    share: lr.share,
    matrix: {},
    dropPoolByDist: {},
    groupBaseByDist: {},
    groupSimByDist: null,
    ipfStage1Iterations: 0,
    ipfStage2Iterations: 0,
    ipfMaxErrPct: 0,
  };

  if (!voteGroupCtx || !voteGroupCtx.hasMultiMemberVoteGroup) {
    // Tek aşamalı Yumuşak + Keskin Geçiş Mashup (her biri il sonucuna IPF ile dengeli)
    const blended = computeBlendedRegionalSwing(
      districts,
      allPartyIds,
      provBase,
      provSimVotes,
      (dist) => distEffBaseById[dist.id],
      lr.swingSharpPct,
      35,
      0.002
    );
    out.matrix = blended.mashupMatrix;
    out.dropPoolByDist = blended.dropPoolByRegion;
    out.ipfStage1Iterations = blended.swingIpfIterations;
    out.ipfMaxErrPct = blended.swingIpfMaxErrPct;
    return out;
  }

  // 2 Aşamalı Hiyerarşik Dağıtım (Gruplar Arası -> Grup İçi)
  const allGroups = voteGroupCtx.allGroups;
  const allGroupIds = allGroups.map((g) => g.id);
  // Gruba atanmış pasif partiler Diğer'den ayrılmış il / ilçe bazları
  const inactIds = voteGroupCtx.inactiveBaseIds || [];
  const unitMap = voteGroupCtx.unitMap || {};
  const unitIds = voteGroupCtx.unitIds || [];
  const inactFrac = voteGroupCtx.inactiveBaseFrac || null;
  const provGroupBase = expandVoteGroupUnits(computeGroupRegionBase(provObj.base, provBase, inactIds, inactFrac), unitMap);
  // İl sonucundaki Diğer, katmanın gruplarında hesaplanan pasif partilerin paylarına ayrılır
  const pseudoIds = voteGroupCtx.pseudoIds || [];
  const pShare = (voteGroupCtx.provPseudoShare && voteGroupCtx.provPseudoShare[provId]) || {};
  const provSimG = { ...provSimVotes };
  if (pseudoIds.length > 0) {
    const d = Number(provSimVotes.diger) || 0;
    let taken = 0;
    for (const pid of pseudoIds) {
      provSimG[pid] = d * (pShare[pid] || 0);
      taken += provSimG[pid];
    }
    provSimG.diger = Math.max(0, d - taken);
  }
  // Bölünmüş partilerin il sonucu, katmanın il hesabındaki parça paylarıyla parçalara ayrılır
  const uShare = (voteGroupCtx.provUnitShare && voteGroupCtx.provUnitShare[provId]) || {};
  for (const key of unitIds) {
    const u = unitMap[key];
    provSimG[key] = (Number(provSimVotes[u.pid]) || 0) * (uShare[key] !== undefined ? uShare[key] : u.share);
  }
  const distGroupBaseById = {};
  for (const dist of districts) {
    distGroupBaseById[dist.id] = expandVoteGroupUnits(
      computeGroupRegionBase(dist.base, distEffBaseById[dist.id], inactIds, inactFrac),
      unitMap
    );
  }
  // Grup / bölme / küme seviyesi bazları: oluşturulan partiler yokmuş gibi
  // (her pasif parti Diğer'den ayrı, gruplara verilmeyen payı kendi tekilinde)
  const glInact = voteGroupCtx.groupLevelInactiveIds || [];
  const glFrac = voteGroupCtx.groupLevelInactiveFrac || null;
  const usePre = Boolean(distEffBasePreById);
  const provGroupLevelBase =
    usePre || glInact.length > 0
      ? expandVoteGroupUnits(
          computeGroupRegionBase(usePre ? provObj.basePre || provObj.base : provObj.base, usePre ? provBasePre : provBase, glInact, glFrac),
          unitMap
        )
      : provGroupBase;
  const distGroupLevelBaseById = {};
  for (const dist of districts) {
    distGroupLevelBaseById[dist.id] =
      usePre || glInact.length > 0
        ? expandVoteGroupUnits(
            computeGroupRegionBase(
              usePre ? dist.basePre || dist.base : dist.base,
              usePre ? distEffBasePreById[dist.id] : distEffBaseById[dist.id],
              glInact,
              glFrac
            ),
            unitMap
          )
        : distGroupBaseById[dist.id];
  }

  const groupProvBase = {};
  const groupProvTarget = {};
  const provDyn = voteGroupCtx.baseTree && lr.groupBaseByProv ? lr.groupBaseByProv[provId] : null;
  for (const g of allGroups) {
    groupProvBase[g.id] = provDyn ? provDyn[g.id] || 0 : sumWeighted(g.baseWeights, (pid) => provGroupLevelBase[pid]);
    groupProvTarget[g.id] = g.members.reduce((acc, pid) => acc + (provSimG[pid] || 0), 0);
  }

  const groupMemberBaseByDist = {};
  for (const dist of districts) {
    const gBase = {};
    const gMemBase = {};
    for (const g of allGroups) {
      gBase[g.id] = sumWeighted(g.baseWeights, (pid) => distGroupLevelBaseById[dist.id][pid]);
      gMemBase[g.id] = g.members.reduce((acc, pid) => acc + (distGroupBaseById[dist.id][pid] || 0), 0);
    }
    out.groupBaseByDist[dist.id] = gBase;
    groupMemberBaseByDist[dist.id] = gMemBase;
  }
  // Bölünen partilerin ilçe bazları CB tarzı dağıtılır ve ilin grup bazlarına dengelenir
  if (voteGroupCtx.baseTree) {
    const dyn = computeDynamicGroupBases(
      voteGroupCtx.baseTree,
      districts,
      (dist) => distGroupLevelBaseById[dist.id],
      voteGroupCtx.groupLevelNationalBase || voteGroupCtx.groupNationalBase,
      groupProvBase
    );
    for (const dist of districts) Object.assign(out.groupBaseByDist[dist.id], dyn[dist.id]);
  }

  // AŞAMA 1: Gruplar arası Yumuşak + Keskin Mashup (il grup sonuçlarına IPF ile dengeli)
  const gBlended = computeBlendedRegionalSwing(
    districts,
    allGroupIds,
    groupProvBase,
    groupProvTarget,
    (dist) => out.groupBaseByDist[dist.id],
    lr.swingSharpGroupPct,
    35,
    0.002
  );
  out.dropPoolByDist = gBlended.dropPoolByRegion;
  out.ipfStage1Iterations = gBlended.swingIpfIterations;
  out.ipfMaxErrPct = Math.max(out.ipfMaxErrPct, gBlended.swingIpfMaxErrPct);
  // Kümeler (varsa): kümeler arası geçiş, sonra kümenin grupları kümenin ilçe oyuna uydurulur
  let groupStage = gBlended;
  if (lr.hasClusters && voteGroupCtx.clusterCtx) {
    groupStage = applyVoteClusterStage(
      districts,
      voteGroupCtx.clusterCtx,
      gBlended,
      groupProvBase,
      groupProvTarget,
      (dist) => out.groupBaseByDist[dist.id],
      lr.swingSharpClusterPct,
      35,
      0.002,
      lr.swingSharpSectionPct
    );
    out.ipfStage1Iterations += groupStage.swingIpfIterations;
    out.ipfMaxErrPct = Math.max(out.ipfMaxErrPct, groupStage.swingIpfMaxErrPct);
  }
  const groupMatrix = groupStage.mashupMatrix;
  out.groupSimByDist = groupMatrix;

  // Partiler arası hesap (il sonucu hedef; gruba atanmış pasif partiler ayrı anahtar olarak)
  const partyBlendDist = computeBlendedRegionalSwing(
    districts,
    [...allPartyIds, ...pseudoIds],
    provGroupBase,
    provSimG,
    (dist) => distGroupBaseById[dist.id],
    lr.swingSharpPct,
    35,
    0.002
  );
  augmentBlendWithUnits(partyBlendDist, districts, unitMap);

  // AŞAMA 2: Grubun partileri, partiler arası sonuçtan grubun ilçe oyuna uydurulur
  const matrix = out.matrix;
  for (const dist of districts) matrix[dist.id] = {};

  for (const g of allGroups) {
    if (g.members.length === 0) continue; // baz kalıntısı
    if (g.members.length === 1) {
      const pid = g.members[0];
      for (const dist of districts) matrix[dist.id][pid] = groupMatrix[dist.id][g.id] || 0;
      continue;
    }
    const rowTotalsByDist = {};
    for (const dist of districts) rowTotalsByDist[dist.id] = groupMatrix[dist.id][g.id] || 0;

    const subBlended = computeFittedGroupSubMatrix(
      districts,
      g.members,
      partyBlendDist,
      provSimG,
      groupProvTarget[g.id] || 0,
      rowTotalsByDist,
      (dist, pid) => distGroupBaseById[dist.id][pid] || 0,
      (dist) => groupMemberBaseByDist[dist.id][g.id] || 0,
      35,
      0.002
    );
    out.ipfStage2Iterations = Math.max(out.ipfStage2Iterations, subBlended.subIpfIterations);
    out.ipfMaxErrPct = Math.max(out.ipfMaxErrPct, subBlended.subIpfMaxErrPct);
    for (const dist of districts) {
      for (const pid of g.members) matrix[dist.id][pid] = subBlended.mashupSub[dist.id][pid] || 0;
    }
  }

  // Bölünmüş partilerin parçaları partiye toplanır
  if (unitIds.length > 0) out.unitValByDist = foldVoteGroupUnits(districts, matrix, [], unitMap).unitVals;

  // Gruplarda hesaplanan pasif partilerin ilçe oyları Diğer'e yazılır
  if (pseudoIds.length > 0) {
    for (const dist of districts) {
      const row = matrix[dist.id];
      for (const pid of pseudoIds) {
        if (row[pid] === undefined) continue;
        row.diger = (row.diger || 0) + (row[pid] || 0);
        delete row[pid];
      }
    }
  }
  return out;
}

function computeDistrictSimulation(provId, provSimVotes, layerResults, districtUncertainty, simSeed, activePartiesInput = null, allianceUnitsInput = null, basePartyIdsInput = null) {
  const allDistData = getProvinceDistrictsDataMap();
  if (!allDistData || !allDistData[provId]) {
    return null;
  }

  const demoCfg = allDistData[provId];
  const districts = demoCfg.districts || [];
  if (districts.length === 0) return null;

  const activeParties = activePartiesInput || (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES);
  const allPartyIds = activeParties.map((p) => p.id);
  const basePartyIds =
    Array.isArray(basePartyIdsInput) && basePartyIdsInput.length > 0
      ? basePartyIdsInput
      : typeof getActivePartyIds === 'function'
        ? [...new Set([...allPartyIds, ...getActivePartyIds()])]
        : allPartyIds;
  const provObj = PROVINCE_MAP[provId];
  const provBase = computeEffectiveRegionBase(provObj.base, basePartyIds);
  const distEffBaseById = {};
  for (const dist of districts) {
    distEffBaseById[dist.id] = computeEffectiveRegionBase(dist.base, basePartyIds);
  }
  // Oluşturulan partiler varsa grup seviyesi için eklenme öncesi bazlar
  let distEffBasePreById = null;
  let provBasePre = null;
  if (provObj.basePre || districts.some((d) => d.basePre)) {
    provBasePre = computeEffectiveRegionBase(provObj.basePre || provObj.base, basePartyIds);
    distEffBasePreById = {};
    for (const dist of districts) distEffBasePreById[dist.id] = computeEffectiveRegionBase(dist.basePre || dist.base, basePartyIds);
  }
  const layers = Array.isArray(layerResults) ? layerResults : [];
  const hasMultiMemberVoteGroup = layers.some((lr) => lr.hasGroups);

  let rawDistrictMatrix = {};
  let ipfStage1Iterations = 0;
  let ipfStage2Iterations = 0;
  let ipfMaxErrPct = 0;
  let distDropPoolByDist = {};
  let distLayers = [];

  // Hızlı kısa yol: Yer tutucu (tüm ilçeleri il bazına eşit) illerde ilçe belirsizliği 0 ise
  // her katmanda ve her geçişte her ilçe tam olarak il simülasyon sonucunu taşır.
  const isUniformPlaceholderFastPath = Boolean(demoCfg.isPlaceholder) && districtUncertainty === 0;

  if (isUniformPlaceholderFastPath) {
    for (const dist of districts) {
      rawDistrictMatrix[dist.id] = { ...provSimVotes };
      distDropPoolByDist[dist.id] = 0;
    }
  } else {
    // 1) Her katman ayrı hesaplanır (belirsizliksiz)
    const env = { districts, provId, provObj, provBase, distEffBaseById, provBasePre, distEffBasePreById, provSimVotes, allPartyIds };
    distLayers = layers.map((lr) => computeDistrictLayer(lr, env));
    for (const dl of distLayers) {
      ipfStage1Iterations = Math.max(ipfStage1Iterations, dl.ipfStage1Iterations);
      ipfStage2Iterations = Math.max(ipfStage2Iterations, dl.ipfStage2Iterations);
      ipfMaxErrPct = Math.max(ipfMaxErrPct, dl.ipfMaxErrPct);
    }

    // 2) Katman sonuçlarının ağırlıklı birleşimi
    const mashup =
      distLayers.length === 1 ? distLayers[0].matrix : mashupLayerMatrices(districts, distLayers, 'matrix', allPartyIds);
    for (const dist of districts) {
      distDropPoolByDist[dist.id] = distLayers.reduce((a, dl) => a + dl.share * (dl.dropPoolByDist[dist.id] || 0), 0);
    }

    // 3) İlçe belirsizliği birleşik sonuca: ittifaklar arası -> ittifak içi, il sonucuna IPF ile
    if (districtUncertainty > 0) {
      const distSeed = ((simSeed >>> 0) ^ Math.imul(provId + 17, 2654435761)) >>> 0;
      const distRng = createMulberry32(distSeed);
      const units = allianceUnitsInput || buildAllianceUncertaintyUnits(allPartyIds, state.alliances);
      const unc = applyAllianceUncertainty(districts, mashup, units, provSimVotes, districtUncertainty, distRng, true, 35, 0.002);
      rawDistrictMatrix = unc.result;
      ipfStage1Iterations = Math.max(ipfStage1Iterations, unc.stage1Iterations);
      ipfStage2Iterations = Math.max(ipfStage2Iterations, unc.stage2Iterations);
      ipfMaxErrPct = Math.max(ipfMaxErrPct, unc.maxErrPct);
    } else {
      rawDistrictMatrix = mashup;
    }
  }
  const ipfIterations = ipfStage1Iterations + ipfStage2Iterations;

  // İlçe bazlı kazananlar, değişimler ve ağırlıklı il doğrulaması
  const districtResults = {};
  const districtWinnersCount = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
  const weightedVoteSums = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
  const flippedDistricts = [];
  let totalVotes = 0;

  for (const dist of districts) {
    const simVotes = rawDistrictMatrix[dist.id];
    totalVotes += dist.votes;
    for (const p of activeParties) {
      weightedVoteSums[p.id] += ((simVotes[p.id] || 0) / 100) * dist.votes;
    }

    const ranked = sortRankedWithDigerLast(
      activeParties.map((p) => ({
        id: p.id,
        val: simVotes[p.id] || 0,
        base: distEffBaseById[dist.id][p.id] || 0,
        diff: (simVotes[p.id] || 0) - (distEffBaseById[dist.id][p.id] || 0),
      }))
    );

    const baseRanked = sortRankedWithDigerLast(
      activeParties.map((p) => ({
        id: p.id,
        val: distEffBaseById[dist.id][p.id] || 0,
      }))
    );

    const winnerId = pickNonDigerWinner(ranked)?.id;
    const baseWinnerId = pickNonDigerWinner(baseRanked)?.id;
    const flipped = winnerId !== baseWinnerId;

    districtWinnersCount[winnerId] = (districtWinnersCount[winnerId] || 0) + 1;
    if (flipped) flippedDistricts.push(dist.id);

    const voteGroupBreakdown = [];
    for (const dl of distLayers) {
      const ctx = dl.lr.voteGroupCtx;
      if (!ctx.hasMultiMemberVoteGroup || !dl.groupSimByDist) continue;
      for (const g of ctx.customGroups) {
        if (!g.isMulti && g.simple) continue;
        const basePct = dl.groupBaseByDist[dist.id] ? dl.groupBaseByDist[dist.id][g.id] || 0 : 0;
        const simPct = dl.groupSimByDist[dist.id][g.id] || 0;
        voteGroupBreakdown.push({
          id: g.id,
          layerId: dl.lr.layerId,
          layerName: dl.lr.layerName,
          inactIds: ctx.inactiveBaseIds || [],
          inactFrac: ctx.inactiveBaseFrac || null,
          glInactIds: ctx.groupLevelInactiveIds || null,
          glInactFrac: ctx.groupLevelInactiveFrac || null,
          name: g.name,
          color: g.color,
          members: g.members,
          memberParty: g.memberParty || null,
          memberShare: g.memberShare || null,
          baseWeights: g.baseWeights,
          simple: g.simple,
          basePct,
          simPct,
          diffPct: simPct - basePct,
        });
      }
    }

    districtResults[dist.id] = {
      district: dist,
      effBase: distEffBaseById[dist.id],
      simVotes,
      ranked,
      winnerId,
      baseWinnerId,
      flipped,
      dropPool: distDropPoolByDist[dist.id] || 0,
      voteGroupBreakdown,
    };
  }

  const weightedProvinceCheck = {};
  for (const p of activeParties) {
    weightedProvinceCheck[p.id] = totalVotes > 0 ? (weightedVoteSums[p.id] / totalVotes) * 100 : 0;
  }

  return {
    provId,
    provName: demoCfg.provName || provObj.name,
    isPlaceholder: Boolean(demoCfg.isPlaceholder),
    dataSource: demoCfg.dataSource || (demoCfg.isPlaceholder ? 'placeholder' : '2023'),
    viewBox: demoCfg.viewBox,
    defaultDistrictId: demoCfg.defaultDistrictId,
    districts,
    districtResults,
    districtWinnersCount,
    flippedDistricts,
    totalVotes,
    weightedProvinceCheck,
    provTargetVotes: provSimVotes,
    districtUncertainty,
    ipfIterations,
    ipfStage1Iterations,
    ipfStage2Iterations,
    ipfMaxErrPct,
    hasMultiMemberVoteGroup,
  };
}

/*************************************************************************
 * 6C. OY KATMANLARI & İTTİFAK BELİRSİZLİĞİ
 *     - Her katman kendi oy gruplarıyla ve kendi geçiş (Yumuşak ↔ Keskin) ayarlarıyla
 *       deterministik olarak hesaplanır (belirsizlik yok).
 *     - Katman sonuçları katman ağırlıklarına göre birleştirilir (mashup).
 *     - Belirsizlik ve son IPF dengelemesi yalnızca birleşik sonuca, ittifaklar arası →
 *       ittifak içi olmak üzere iki aşamada uygulanır.
 *************************************************************************/
function clampSwingPct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 50;
}

/** Katmanları ağırlıklarıyla döndürür (share: 0-1, toplamı 1). En az bir katman garanti edilir. */
/**
 * Oluşturulan partilerin grup üyelikleri (yalnızca "yeni" taraf, otomatik): parti, kaynaklarının YENİ
 * taraftaki gruplarına kaynak paylarıyla (parçalı) girer; kaynağın yeni tarafta grubu yoksa o kısım tekil kalır.
 * Dönüş: { [grupId]: { [partiId]: pay % } }
 */
function computeCustomPartyMembershipPlan(groups) {
  const groupShares = {};
  const singular = {};
  const cps = typeof getCustomParties === 'function' ? getCustomParties() : [];
  if (!Array.isArray(groups) || groups.length === 0 || cps.length === 0) return { groupShares, singular };
  const cache = {};
  // Kaynağın yeni taraftaki grup payları ve grupsuz kalan payı (pasif kaynakta yeni taraftaki pasif kaydı)
  const sharesOf = (pid) => {
    if (cache[pid]) return cache[pid];
    const res = {};
    let tot = 0;
    for (const g of groups) {
      if (!(g.members || []).includes(pid)) continue;
      const sh = getVoteGroupShare(g, 'new', pid);
      if (sh <= 0) continue;
      res[g.id] = sh;
      tot += sh;
    }
    if (tot > 1) for (const gid of Object.keys(res)) res[gid] /= tot;
    cache[pid] = { groups: res, rest: tot >= 1 - 1e-9 ? 0 : 1 - tot };
    return cache[pid];
  };
  const addGroup = (cid, gid, v) => {
    groupShares[gid] = groupShares[gid] || {};
    groupShares[gid][cid] = (groupShares[gid][cid] || 0) + v * 100;
  };
  const addSingular = (cid, src, v) => {
    singular[cid] = singular[cid] || {};
    singular[cid][src] = (singular[cid][src] || 0) + v;
  };
  const njlPartners =
    typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
  for (const c of cps) {
    if (!PARTY_MAP[c.id] || njlPartners[c.id]) continue;
    for (const [src, f] of Object.entries(getCustomPartySourceWeights(c))) {
      const pl = sharesOf(src);
      for (const [gid, sh] of Object.entries(pl.groups)) addGroup(c.id, gid, f * sh);
      if (pl.rest <= 1e-9) continue;
      // Kaynağın tekil biriminde (pasif kaynakta da grup seviyesinde kendi tekili vardır)
      addSingular(c.id, src, f * pl.rest);
    }
  }
  return { groupShares, singular };
}

/**
 * Oluşturulan partilerin grup üyelikleri (yalnızca "yeni" taraf, otomatik): parti, kaynaklarının YENİ
 * taraftaki gruplarına kaynak paylarıyla (parçalı) girer. Kaynağın yeni tarafta grubu olmayan kısmı,
 * kaynağın tekil biriminde (yeni tarafında) sayılır. Dönüş: { [grupId]: { [partiId]: pay % } }
 */
function computeCustomPartyGroupShares(groups) {
  return computeCustomPartyMembershipPlan(groups).groupShares;
}

/** Grupların kopyalarına oluşturulan partileri (yeni taraf, otomatik) ekler; state değişmez. */
function injectCustomPartiesIntoGroups(groups) {
  if (!Array.isArray(groups) || groups.length === 0) return groups;
  const cpIds = new Set((typeof getCustomParties === 'function' ? getCustomParties() : []).map((c) => c.id));
  const hasManual = groups.some((g) => (g.members || []).some((m) => isCustomParty(m)) || (g.baseMembers || []).some((m) => isCustomParty(m)));
  if (cpIds.size === 0 && !hasManual) return groups;
  const shares = computeCustomPartyGroupShares(groups);
  return groups.map((g) => {
    const add = shares[g.id] || {};
    const members = (g.members || []).filter((m) => !isCustomParty(m));
    const memberShares = { ...(g.memberShares || {}) };
    for (const k of Object.keys(memberShares)) if (isCustomParty(k)) delete memberShares[k];
    const out = { ...g, members, memberShares, autoCustom: {} };
    if (Array.isArray(g.baseMembers)) out.baseMembers = g.baseMembers.filter((m) => !isCustomParty(m));
    else out.baseMembers = [...(g.members || [])].filter((m) => !isCustomParty(m));
    if (!Array.isArray(g.baseMembers)) out.baseShares = { ...(g.memberShares || {}) };
    for (const [cid, sh] of Object.entries(add)) {
      if (sh <= 1e-9) continue;
      members.push(cid);
      memberShares[cid] = Math.min(100, sh);
      out.autoCustom[cid] = Math.min(100, sh);
    }
    return out;
  });
}

function getNormalizedVoteLayers(layersInput, injectCustom = true) {
  const layers =
    Array.isArray(layersInput) && layersInput.length > 0
      ? layersInput
      : [{ id: 'vl_1', name: 'Katman 1', weight: 100, swingSharpRatio: 50, swingSharpRatioGroups: 50, swingSharpRatioClusters: 50, swingSharpRatioSections: 50, groups: [], clusters: [] }];
  const w = layers.map((l) => {
    const n = Number(l.weight);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const sum = w.reduce((a, b) => a + b, 0);
  return layers.map((l, i) => ({
    ...l,
    groups: injectCustom ? injectCustomPartiesIntoGroups(Array.isArray(l.groups) ? l.groups : []) : Array.isArray(l.groups) ? l.groups : [],
    clusters: Array.isArray(l.clusters) ? l.clusters : [],
    share: sum > 0 ? w[i] / sum : 1 / layers.length,
  }));
}

/** Satır matrislerini katman paylarıyla birleştirir. */
function mashupLayerMatrices(regionsList, layerResults, field, keys) {
  const out = {};
  for (const rg of regionsList) {
    const row = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const lr of layerResults) {
      const src = lr[field] && lr[field][rg.id];
      if (!src) continue;
      for (const k of keys) row[k] += lr.share * (src[k] || 0);
    }
    out[rg.id] = row;
  }
  return out;
}

/**
 * Belirsizlik birimleri: çok üyeli ittifaklar (aktif üyeleriyle) + ittifaksız partiler (tekil).
 * Parti sırası korunur (ittifak yoksa birimler = partiler).
 */
function buildAllianceUncertaintyUnits(allPartyIds, alliances) {
  const activeSet = new Set(allPartyIds);
  const memberTo = {};
  const unitByAlliance = {};
  for (const all of alliances || []) {
    const mem = [];
    for (const pid of all.members || []) {
      if (pid === 'diger' || !activeSet.has(pid) || memberTo[pid]) continue;
      memberTo[pid] = all.id;
      mem.push(pid);
    }
    unitByAlliance[all.id] = { id: `au_${all.id}`, name: all.name, color: all.color, members: mem };
  }
  const units = [];
  const seen = new Set();
  for (const pid of allPartyIds) {
    const aid = memberTo[pid];
    const u = aid ? unitByAlliance[aid] : null;
    if (u && u.members.length > 1) {
      if (!seen.has(aid)) {
        seen.add(aid);
        units.push(u);
      }
    } else {
      units.push({ id: pid, members: [pid] });
    }
  }
  return units;
}

/**
 * İki aşamalı belirsizlik: (1) ittifaklar (ve ittifaksız partiler) arası Dirichlet → IPF,
 * (2) her ittifakın içinde partiler arası Dirichlet (ittifak toplamı sabit) → IPF.
 * upperTarget: üst düzey (ülke ya da il) parti hedefleri.
 */
function applyAllianceUncertainty(regionsList, matrix, units, upperTarget, level, rng, ipfOn, maxIter, tol) {
  const unitIds = units.map((u) => u.id);
  const unitMat = {};
  for (const rg of regionsList) {
    const row = matrix[rg.id] || {};
    const u = {};
    for (const un of units) u[un.id] = un.members.reduce((a, pid) => a + (row[pid] || 0), 0);
    unitMat[rg.id] = u;
  }

  let stage1Iterations = 0;
  let stage2Iterations = 0;
  let maxErrPct = 0;

  // AŞAMA 1: İttifaklar arası
  let noisy = {};
  for (const rg of regionsList) noisy[rg.id] = sampleDirichletFromKeys(unitMat[rg.id], unitIds, level, rng);
  if (ipfOn) {
    const unitTarget = {};
    for (const un of units) unitTarget[un.id] = un.members.reduce((a, pid) => a + (Number(upperTarget[pid]) || 0), 0);
    const o = applyIPFMatrixForRegions(noisy, regionsList, unitIds, unitTarget, null, maxIter, tol);
    noisy = o.result;
    stage1Iterations = o.iterations;
    maxErrPct = Math.max(maxErrPct, o.maxErrPct);
  }

  // AŞAMA 2: İttifak içi
  const result = {};
  for (const rg of regionsList) result[rg.id] = {};
  for (const un of units) {
    if (un.members.length === 1) {
      const pid = un.members[0];
      for (const rg of regionsList) result[rg.id][pid] = noisy[rg.id][un.id] || 0;
      continue;
    }
    const rowTotals = {};
    let sub = {};
    for (const rg of regionsList) {
      const G = noisy[rg.id][un.id] || 0;
      rowTotals[rg.id] = G;
      const orig = unitMat[rg.id][un.id] || 0;
      const row = matrix[rg.id] || {};
      sub[rg.id] = {};
      if (G <= 1e-9) {
        for (const pid of un.members) sub[rg.id][pid] = 0;
        continue;
      }
      const inPct = {};
      for (const pid of un.members) {
        inPct[pid] = orig > 1e-9 ? ((row[pid] || 0) / orig) * 100 : 100 / un.members.length;
      }
      const sampledIn = sampleDirichletFromKeys(inPct, un.members, level, rng);
      for (const pid of un.members) sub[rg.id][pid] = G * ((sampledIn[pid] || 0) / 100);
    }
    const tgtSum = un.members.reduce((a, pid) => a + (Number(upperTarget[pid]) || 0), 0);
    if (ipfOn && tgtSum > 1e-9) {
      const o = applyIPFMatrixForRegions(sub, regionsList, un.members, upperTarget, rowTotals, maxIter, tol);
      sub = o.result;
      stage2Iterations = Math.max(stage2Iterations, o.iterations);
      maxErrPct = Math.max(maxErrPct, o.maxErrPct);
    }
    for (const rg of regionsList) {
      for (const pid of un.members) result[rg.id][pid] = sub[rg.id][pid] || 0;
    }
  }

  return { result, unitMatrix: noisy, stage1Iterations, stage2Iterations, maxErrPct };
}

/**
 * Bir oy katmanının il hesabı (deterministik, belirsizliksiz): katmanın oy grupları ve kendi
 * Partiler arası / Gruplar arası geçiş oranlarıyla il parti payları. Her geçiş sonucu ulusal
 * hedefe IPF ile dengelidir; gruplarda hesaplanan pasif partiler sonuçta Diğer'e yazılır.
 */
function computeProvinceLayer(layer, env) {
  const { activeParties, allPartyIds, provEffBaseById, provEffBasePreById, nationalBaseByParty, sampledNational } = env;
  const swingSharpPct = clampSwingPct(layer.swingSharpRatio);
  const swingSoftPct = 100 - swingSharpPct;
  const swingSharpGroupPct = clampSwingPct(layer.swingSharpRatioGroups ?? layer.swingSharpRatio);
  const swingSoftGroupPct = 100 - swingSharpGroupPct;
  const swingSharpClusterPct = clampSwingPct(layer.swingSharpRatioClusters ?? 50);
  const swingSharpSectionPct = clampSwingPct(layer.swingSharpRatioSections ?? 50);

  // Katmanın oy grupları (pasif partiler Diğer'in bağlı olduğu grupta kalır)
  const voteGroupCtx = buildVoteGroups(layer.groups || [], sampledNational, activeParties, nationalBaseByParty, layer.clusters || []);
  const provGroupBaseById = {};
  for (const prov of PROVINCES) {
    provGroupBaseById[prov.id] = expandVoteGroupUnits(
      computeGroupRegionBase(prov.base, provEffBaseById[prov.id], voteGroupCtx.inactiveBaseIds, voteGroupCtx.inactiveBaseFrac),
      voteGroupCtx.unitMap
    );
  }
  // Grup / bölme / küme seviyesi bazları: oluşturulan partiler yokmuş gibi (bazları ezilmez)
  // ve her pasif parti Diğer'den ayrı (gruplara verilmeyen payı kendi tekilinde)
  const glInact = voteGroupCtx.groupLevelInactiveIds || [];
  const glFrac = voteGroupCtx.groupLevelInactiveFrac || null;
  let provGroupLevelBaseById = provGroupBaseById;
  if (provEffBasePreById || glInact.length > 0) {
    provGroupLevelBaseById = {};
    for (const prov of PROVINCES) {
      provGroupLevelBaseById[prov.id] = expandVoteGroupUnits(
        computeGroupRegionBase(
          provEffBasePreById ? prov.basePre || prov.base : prov.base,
          provEffBasePreById ? provEffBasePreById[prov.id] : provEffBaseById[prov.id],
          glInact,
          glFrac
        ),
        voteGroupCtx.unitMap
      );
    }
  }
  let unitValByProv = {};

  let matrix = {};
  let softMatrix = null;
  let sharpMatrix = null;
  let mashupMatrix = null;
  let dropPoolByProv = {};
  let ipfStage1Iterations = 0;
  let ipfStage2Iterations = 0;
  let ipfMaxErrPct = 0;
  const groupBaseByProv = {};
  const groupMemberBaseByProv = {};
  const groupInternalDropByProv = {};
  let groupSimByProv = null;
  let clusterCtx = null;
  let clusterBaseByProv = null;
  let clusterSimByProv = null;
  let sectionBaseByProv = null;
  let sectionSimByProv = null;
  let chainUnits = null;
  let chainFlows = null;
  let swingIpf = swingSharpPct > 0;

  if (!voteGroupCtx.hasMultiMemberVoteGroup) {
    // Tek aşamalı Yumuşak + Keskin Mashup (her biri ulusal hedefe IPF ile dengeli)
    const blended = computeBlendedRegionalSwing(
      PROVINCES,
      allPartyIds,
      nationalBaseByParty,
      sampledNational,
      (prov) => provEffBaseById[prov.id],
      swingSharpPct,
      45,
      0.002
    );
    softMatrix = blended.softMatrix;
    sharpMatrix = blended.sharpMatrix;
    mashupMatrix = blended.mashupMatrix;
    matrix = mashupMatrix;
    dropPoolByProv = blended.dropPoolByRegion;
    ipfStage1Iterations = blended.swingIpfIterations;
    ipfMaxErrPct = blended.swingIpfMaxErrPct;
  } else {
    // 2 AŞAMALI HİYERARŞİK DAĞITIM (GRUPLAR ARASI -> GRUP İÇİ)
    const allGroups = voteGroupCtx.allGroups;
    const allGroupIds = allGroups.map((g) => g.id);
    const groupTargetNational = Object.fromEntries(allGroups.map((g) => [g.id, g.target]));
    swingIpf = swingSharpPct > 0 || swingSharpGroupPct > 0;

    for (const prov of PROVINCES) {
      const gBase = {};
      const gMemBase = {};
      const gEff = provGroupBaseById[prov.id];
      const gLev = provGroupLevelBaseById[prov.id];
      for (const g of allGroups) {
        gBase[g.id] = sumWeighted(g.baseWeights, (pid) => gLev[pid]);
        gMemBase[g.id] = g.members.reduce((acc, pid) => acc + (gEff[pid] || 0), 0);
      }
      groupBaseByProv[prov.id] = gBase;
      groupMemberBaseByProv[prov.id] = gMemBase;
      groupInternalDropByProv[prov.id] = {};
    }
    // Grup seviyesinin ülke geneli bazları (oluşturulan partiler varsa onlar yokmuş gibi)
    let levelNatBase = voteGroupCtx.groupLevelBase || voteGroupCtx.groupNationalBase;
    if (provEffBasePreById) {
      levelNatBase = {};
      let tv = 0;
      for (const prov of PROVINCES) {
        tv += prov.votes;
        for (const [k, v] of Object.entries(provGroupLevelBaseById[prov.id])) levelNatBase[k] = (levelNatBase[k] || 0) + prov.votes * (Number(v) || 0);
      }
      for (const k of Object.keys(levelNatBase)) levelNatBase[k] = tv > 0 ? levelNatBase[k] / tv : 0;
      for (const g of allGroups) {
        g.base = sumWeighted(g.baseWeights, (pid) => levelNatBase[pid]);
        g.diff = g.target - g.base;
        g.ratio = g.base > 0.01 ? g.target / g.base : 1;
      }
    }
    voteGroupCtx.groupLevelNationalBase = levelNatBase;
    const groupBaseNational = Object.fromEntries(allGroups.map((g) => [g.id, g.base]));
    // Bölünen partilerin il bazları CB tarzı dağıtılır ve ülke geneli grup bazlarına dengelenir
    const baseTree = buildVoteBaseTree(allGroups, layer.clusters, levelNatBase, state.alliances);
    voteGroupCtx.baseTree = baseTree;
    if (baseTree) {
      const dyn = computeDynamicGroupBases(baseTree, PROVINCES, (prov) => provGroupLevelBaseById[prov.id], levelNatBase, groupBaseNational);
      for (const prov of PROVINCES) Object.assign(groupBaseByProv[prov.id], dyn[prov.id]);
    }

    // AŞAMA 1: Gruplar arası Yumuşak + Keskin Mashup (IPF ile ulusal grup hedeflerine dengeli)
    const gBlended = computeBlendedRegionalSwing(
      PROVINCES,
      allGroupIds,
      groupBaseNational,
      groupTargetNational,
      (prov) => groupBaseByProv[prov.id],
      swingSharpGroupPct,
      45,
      0.002
    );
    dropPoolByProv = gBlended.dropPoolByRegion;
    ipfStage1Iterations = gBlended.swingIpfIterations;
    ipfMaxErrPct = Math.max(ipfMaxErrPct, gBlended.swingIpfMaxErrPct);

    // Kümeler (varsa): kümeler arası geçiş, sonra her kümenin grupları kümenin il oyuna uydurulur
    clusterCtx = buildVoteClusters(layer.clusters, allGroups);
    voteGroupCtx.clusterCtx = clusterCtx;
    let groupStage = gBlended;
    if (clusterCtx.active) {
      groupStage = applyVoteClusterStage(
        PROVINCES,
        clusterCtx,
        gBlended,
        groupBaseNational,
        groupTargetNational,
        (prov) => groupBaseByProv[prov.id],
        swingSharpClusterPct,
        45,
        0.002,
        swingSharpSectionPct
      );
      clusterBaseByProv = groupStage.unitBaseByRegion;
      clusterSimByProv = groupStage.unitSimByRegion;
      chainUnits = groupStage.chain;
      chainFlows = groupStage.chainFlows;
      sectionBaseByProv = groupStage.sectionBaseByRegion;
      sectionSimByProv = groupStage.sectionSimByRegion;
      if (clusterCtx.sectionsActive) swingIpf = swingIpf || swingSharpSectionPct > 0;
      ipfStage1Iterations += groupStage.swingIpfIterations;
      ipfMaxErrPct = Math.max(ipfMaxErrPct, groupStage.swingIpfMaxErrPct);
      swingIpf = swingIpf || swingSharpClusterPct > 0;
    }
    const groupMatrix = groupStage.mashupMatrix;
    groupSimByProv = groupMatrix;

    // Partiler arası hesap (gruplardan bağımsız, gruba atanmış pasif partiler ayrı anahtar olarak)
    const partyKeysProv = [...allPartyIds, ...(voteGroupCtx.pseudoIds || [])];
    const partyBlendProv = computeBlendedRegionalSwing(
      PROVINCES,
      partyKeysProv,
      voteGroupCtx.groupNationalBase,
      voteGroupCtx.targetNational,
      (prov) => provGroupBaseById[prov.id],
      swingSharpPct,
      45,
      0.002
    );
    // Bölünmüş partilerin parçaları: partinin sonucundan her yerde aynı oranla
    augmentBlendWithUnits(partyBlendProv, PROVINCES, voteGroupCtx.unitMap);

    // AŞAMA 2: Her çok üyeli grubun partileri, partiler arası sonuçtan grubun il oyuna uydurulur
    softMatrix = swingSoftPct > 0 || swingSoftGroupPct > 0 ? {} : null;
    sharpMatrix = swingSharpPct > 0 || swingSharpGroupPct > 0 ? {} : null;
    mashupMatrix = {};
    for (const prov of PROVINCES) {
      matrix[prov.id] = {};
      mashupMatrix[prov.id] = {};
      if (softMatrix) softMatrix[prov.id] = {};
      if (sharpMatrix) sharpMatrix[prov.id] = {};
    }

    for (const g of allGroups) {
      if (g.members.length === 0) continue; // baz kalıntısı: partiye oy yazılmaz
      if (g.members.length === 1) {
        const pid = g.members[0];
        for (const prov of PROVINCES) {
          matrix[prov.id][pid] = groupMatrix[prov.id][g.id] || 0;
          mashupMatrix[prov.id][pid] = groupMatrix[prov.id][g.id] || 0;
          if (softMatrix && groupStage.softMatrix) softMatrix[prov.id][pid] = groupStage.softMatrix[prov.id][g.id] || 0;
          if (sharpMatrix && groupStage.sharpMatrix) sharpMatrix[prov.id][pid] = groupStage.sharpMatrix[prov.id][g.id] || 0;
        }
      } else {
        const rowTotalsByProv = {};
        for (const prov of PROVINCES) rowTotalsByProv[prov.id] = groupMatrix[prov.id][g.id] || 0;

        const subBlended = computeFittedGroupSubMatrix(
          PROVINCES,
          g.members,
          partyBlendProv,
          voteGroupCtx.targetNational,
          g.target,
          rowTotalsByProv,
          (prov, pid) => provGroupBaseById[prov.id][pid] || 0,
          (prov) => groupMemberBaseByProv[prov.id][g.id] || 0,
          45,
          0.002
        );
        ipfStage2Iterations = Math.max(ipfStage2Iterations, subBlended.subIpfIterations);
        ipfMaxErrPct = Math.max(ipfMaxErrPct, subBlended.subIpfMaxErrPct);

        for (const prov of PROVINCES) {
          groupInternalDropByProv[prov.id][g.id] = subBlended.internalDropByRegion[prov.id] || 0;
          for (const pid of g.members) {
            matrix[prov.id][pid] = subBlended.mashupSub[prov.id][pid] || 0;
            mashupMatrix[prov.id][pid] = subBlended.mashupSub[prov.id][pid] || 0;
            if (softMatrix && subBlended.softSub) softMatrix[prov.id][pid] = subBlended.softSub[prov.id][pid] || 0;
            if (sharpMatrix && subBlended.sharpSub) sharpMatrix[prov.id][pid] = subBlended.sharpSub[prov.id][pid] || 0;
          }
        }
      }
    }

    // Bölünmüş partilerin parçaları partiye toplanır (parçaların il payları ilçe hesabı ve döküm için saklanır)
    if ((voteGroupCtx.unitIds || []).length > 0) {
      const folded = foldVoteGroupUnits(PROVINCES, matrix, [mashupMatrix, softMatrix, sharpMatrix], voteGroupCtx.unitMap);
      unitValByProv = folded.unitVals;
      voteGroupCtx.provUnitShare = folded.unitShare;
    }

    // Gruplarda hesaplanan pasif partilerin oyları Diğer'e yazılır (il payları ilçe hesabı ve döküm için saklanır)
    const pseudoIds = voteGroupCtx.pseudoIds || [];
    if (pseudoIds.length > 0) {
      for (const prov of PROVINCES) {
        const share = {};
        for (const mat of [matrix, mashupMatrix, softMatrix, sharpMatrix]) {
          if (!mat || !mat[prov.id]) continue;
          const row = mat[prov.id];
          for (const pid of pseudoIds) {
            if (row[pid] === undefined) continue;
            if (mat === matrix) share[pid] = row[pid] || 0;
            row.diger = (row.diger || 0) + (row[pid] || 0);
            delete row[pid];
          }
        }
        const dTot = matrix[prov.id].diger || 0;
        voteGroupCtx.provPseudoShare[prov.id] = Object.fromEntries(
          pseudoIds.map((pid) => [pid, dTot > 1e-12 ? (share[pid] || 0) / dTot : 0])
        );
      }
    }
  }

  return {
    layerId: layer.id,
    layerName: layer.name,
    share: layer.share,
    voteGroupCtx,
    swingSharpPct,
    swingSoftPct,
    swingSharpGroupPct,
    swingSoftGroupPct,
    swingSharpClusterPct,
    swingSharpSectionPct,
    hasClusters: Boolean(clusterCtx && clusterCtx.active),
    hasSections: Boolean(clusterCtx && clusterCtx.active && clusterCtx.sectionsActive),
    clusterCtx,
    clusterBaseByProv,
    clusterSimByProv,
    sectionBaseByProv,
    sectionSimByProv,
    chainUnits,
    chainFlows,
    swingIpf,
    hasGroups: voteGroupCtx.hasMultiMemberVoteGroup,
    matrix,
    softMatrix,
    sharpMatrix,
    mashupMatrix,
    dropPoolByProv,
    groupBaseByProv,
    groupSimByProv,
    groupInternalDropByProv,
    provGroupBaseById,
    unitValByProv,
    ipfStage1Iterations,
    ipfStage2Iterations,
    ipfMaxErrPct,
  };
}

/** Katmanın il dökümü: çok üyeli / farklı bazlı grupların il bazı, katman sonucu ve üye payları. */
function buildLayerProvinceGroupBreakdown(lr, provId) {
  const out = [];
  const ctx = lr.voteGroupCtx;
  if (!ctx.hasMultiMemberVoteGroup) return out;
  const row = lr.matrix[provId] || {};
  const pShare = ctx.provPseudoShare[provId] || {};
  // Kümeler (3 aşamalı hesapta): kümenin il bazı ve sonucu
  if (lr.hasClusters && lr.clusterBaseByProv) {
    const gById = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g]));
    for (const c of lr.clusterCtx.clusters) {
      if (c.groupIds.length === 0) continue;
      const bw = {};
      for (const gid of c.groupIds) {
        for (const [pid, w] of Object.entries(gById[gid].baseWeights || {})) bw[pid] = (bw[pid] || 0) + w;
      }
      const basePct = lr.clusterBaseByProv[provId][c.id] || 0;
      const simPct = lr.clusterSimByProv[provId][c.id] || 0;
      const hasSec = lr.hasSections && lr.sectionBaseByProv && c.sections.length > 1;
      const sectionEntries = hasSec
        ? c.sections.map((sec) => {
            const sbw = {};
            for (const gid of sec.groupIds) {
              for (const [pid, w] of Object.entries(gById[gid].baseWeights || {})) sbw[pid] = (sbw[pid] || 0) + w;
            }
            const sb = lr.sectionBaseByProv[provId][sec.id] || 0;
            const ss = lr.sectionSimByProv[provId][sec.id] || 0;
            return {
              id: sec.id,
              isSection: true,
              baseTree: ctx.baseTree || null,
              dynGroupIds: sec.groupIds,
              clusterId: c.id,
              clusterName: c.name,
              layerId: lr.layerId,
              layerName: lr.layerName,
              layerShare: lr.share,
              inactIds: ctx.inactiveBaseIds || [],
              inactFrac: ctx.inactiveBaseFrac || null,
              glInactIds: ctx.groupLevelInactiveIds || null,
              glInactFrac: ctx.groupLevelInactiveFrac || null,
              name: sec.name,
              color: c.color,
              members: [],
              groupIds: sec.groupIds,
              groupNames: sec.groupIds.map((gid) => gById[gid].name),
              groupSim: Object.fromEntries(sec.groupIds.map((gid) => [gid, lr.groupSimByProv ? lr.groupSimByProv[provId][gid] || 0 : 0])),
              baseWeights: sbw,
              simple: false,
              basePct: sb,
              simPct: ss,
              diffPct: ss - sb,
              memberBase: null,
              memberSim: {},
            };
          })
        : [];
      out.push({
        id: c.id,
        isCluster: true,
        baseTree: ctx.baseTree || null,
        dynGroupIds: c.groupIds,
        layerId: lr.layerId,
        layerName: lr.layerName,
        layerShare: lr.share,
        inactIds: ctx.inactiveBaseIds || [],
        inactFrac: ctx.inactiveBaseFrac || null,
        glInactIds: ctx.groupLevelInactiveIds || null,
        glInactFrac: ctx.groupLevelInactiveFrac || null,
        name: c.name,
        color: c.color,
        members: [],
        groupIds: c.groupIds,
        groupNames: c.groupIds.map((gid) => gById[gid].name),
        groupSim: Object.fromEntries(c.groupIds.map((gid) => [gid, lr.groupSimByProv ? lr.groupSimByProv[provId][gid] || 0 : 0])),
        sectionIds: sectionEntries.map((x) => x.id),
        sectionNames: sectionEntries.map((x) => x.name),
        sectionSim: Object.fromEntries(sectionEntries.map((x) => [x.id, x.simPct])),
        baseWeights: bw,
        simple: false,
        basePct,
        simPct,
        diffPct: simPct - basePct,
        memberBase: null,
        memberSim: {},
      });
      out.push(...sectionEntries);
    }
  }
  for (const g of ctx.customGroups) {
    if (!g.isMulti && g.simple) continue;
    const basePct = lr.groupBaseByProv[provId] ? lr.groupBaseByProv[provId][g.id] || 0 : 0;
    const simPct = lr.groupSimByProv ? lr.groupSimByProv[provId][g.id] || 0 : 0;
    const memberBase = {};
    const memberSim = {};
    for (const pid of g.members) {
      memberBase[pid] = lr.provGroupBaseById[provId][pid] || 0;
      // Bölünmüş partinin parçası: katmanın il sonucundaki parça oyu
      if (ctx.unitMap && ctx.unitMap[pid]) {
        memberSim[pid] = (lr.unitValByProv[provId] && lr.unitValByProv[provId][pid]) || 0;
        continue;
      }
      // Pasif parti (sonuçta Diğer'in içinde): il payı oranında gösterilir
      memberSim[pid] = row[pid] !== undefined ? row[pid] || 0 : (row.diger || 0) * (pShare[pid] || 0);
    }
    out.push({
      id: g.id,
      baseTree: ctx.baseTree || null,
      dynGroupIds: [g.id],
      layerId: lr.layerId,
      layerName: lr.layerName,
      layerShare: lr.share,
      inactIds: ctx.inactiveBaseIds || [],
      inactFrac: ctx.inactiveBaseFrac || null,
      glInactIds: ctx.groupLevelInactiveIds || null,
      glInactFrac: ctx.groupLevelInactiveFrac || null,
      name: g.name,
      color: g.color,
      members: g.members,
      memberParty: g.memberParty || null,
      memberShare: g.memberShare || null,
      baseWeights: g.baseWeights,
      simple: g.simple,
      basePct,
      simPct,
      diffPct: simPct - basePct,
      internalDropPts: lr.groupInternalDropByProv[provId] ? lr.groupInternalDropByProv[provId][g.id] || 0 : 0,
      memberBase,
      memberSim,
    });
  }
  return out;
}

const METRO_PROVINCE_IDS = new Set([
  1, 6, 7, 9, 10, 16, 20, 21, 25, 26, 27, 31, 33, 34, 35, 38,
  41, 42, 44, 45, 46, 47, 48, 52, 54, 55, 59, 61, 63, 65,
]);

// 13 büyükşehirin en yoğun çekirdek metropol ilçeleri (80 ilçe · toplam seçmenin ~%43'ü)
const METRO_CORE_DISTRICT_IDS = new Set([
  // İstanbul (35 çekirdek; Silivri, Çatalca, Şile, Adalar hariç)
  '34-kadıköy', '34-beşiktaş', '34-şişli', '34-beyoğlu', '34-fatih', '34-bakırköy', '34-zeytinburnu', '34-bayrampaşa',
  '34-gaziosmanpaşa', '34-eyüpsultan', '34-kağıthane', '34-sarıyer', '34-üsküdar', '34-ümraniye', '34-ataşehir', '34-maltepe',
  '34-kartal', '34-pendik', '34-tuzla', '34-sultanbeyli', '34-sancaktepe', '34-çekmeköy', '34-beykoz', '34-bağcılar',
  '34-bahçelievler', '34-güngören', '34-esenler', '34-küçükçekmece', '34-avcılar', '34-beylikdüzü', '34-esenyurt',
  '34-başakşehir', '34-sultangazi', '34-büyükçekmece', '34-arnavutköy',
  // Ankara (8 merkez)
  '06-çankaya', '06-keçiören', '06-yenimahalle', '06-mamak', '06-etimesgut', '06-sincan', '06-altındağ', '06-pursaklar',
  // İzmir (10 iç çekirdek; Güzelbahçe -> Küçük Şehir)
  '35-konak', '35-karşıyaka', '35-bornova', '35-buca', '35-bayraklı', '35-karabağlar', '35-çiğli', '35-balçova',
  '35-narlıdere', '35-gaziemir',
  // Bursa, Adana, Antalya, Konya (3'er çekirdek)
  '16-osmangazi', '16-yıldırım', '16-nilüfer',
  '01-seyhan', '01-çukurova', '01-yüreğir',
  '07-muratpaşa', '07-kepez', '07-konyaaltı',
  '42-selçuklu', '42-meram', '42-karatay',
  // Mersin (4 çekirdek)
  '33-toroslar', '33-yenişehir', '33-mezitli', '33-akdeniz',
  // Gaziantep, Kayseri, Eskişehir, Diyarbakır çekirdek (2'şer)
  '27-şahinbey', '27-şehitkamil',
  '38-melikgazi', '38-kocasinan',
  '26-odunpazarı', '26-tepebaşı',
  '21-bağlar', '21-kayapınar',
  // Kocaeli çekirdek (3)
  '41-izmit', '41-gebze', '41-darıca',
]);

// Diğer büyükşehir il merkezleri ve yoğun sanayi/kentsel ilçeleri (yeterli ölçekte Şehir, aksi halde Küçük Şehir)
const METRO_SECONDARY_CORE_IDS = new Set([
  '01-sarıçam', '09-efeler', '10-altıeylül', '10-karesi', '20-pamukkale', '20-merkezefendi',
  '21-yenişehir', '25-yakutiye', '25-palandöken', '31-antakya', '31-defne', '31-iskenderun',
  '38-talas', '41-çayırova', '41-körfez', '41-derince', '41-gölcük', '41-başiskele', '41-kartepe',
  '44-battalgazi', '44-yeşilyurt', '45-yunusemre', '45-şehzadeler', '46-onikişubat', '46-dulkadiroğlu',
  '47-artuklu', '48-menteşe', '52-altınordu', '54-adapazarı', '54-serdivan', '54-erenler',
  '55-ilkadım', '55-atakum', '55-canik', '59-çorlu', '59-çerkezköy', '59-süleymanpaşa',
  '61-ortahisar', '63-haliliye', '63-eyyübiye', '63-karaköprü', '65-ipekyolu', '65-edremit',
]);

// Seçmen sayısı görece düşük olsa da ada/turizm/kıyı/tarihi/banliyö kimliğiyle kentsel karakter taşıyan ilçeler
const URBAN_TOURISM_DISTRICT_IDS = new Set([
  '34-adalar', '17-bozcaada', '17-gökçeada', '74-amasra', '35-çeşme', '35-foça', '35-urla', '35-seferihisar',
  '07-kemer', '07-kaş', '48-bodrum', '48-marmaris', '48-datça', '48-fethiye', '09-kuşadası', '09-didim',
  '10-ayvalık', '78-safranbolu', '59-şarköy', '54-sapanca', '17-gelibolu', '35-dikili', '10-burhaniye',
  '81-akçakoca', '57-gerze', '53-ardeşen', '08-hopa', '50-ürgüp', '50-avanos', '16-mudanya',
  '16-gemlik', '16-iznik', '77-termal', '77-çınarcık', '77-çiftlikköy', '77-armutlu', '41-karamürsel',
]);

// Kompakt ada / kaplıca / tarihi yerleşimler (düşük oyla bile Küçük Şehir karakterinde)
const COMPACT_ISLAND_OR_RESORT_IDS = new Set(['34-adalar', '17-bozcaada', '74-amasra', '77-termal']);

const VALID_DEMO_TIER_IDS = new Set(['metropol', 'sehir', 'kucukSehir', 'karma', 'kirsal']);
const _districtSvgAreaCache = Object.create(null);
let _provVoteTotalsCache = null;

function normalizeDemoTierId(tierId) {
  if (tierId === 'ortaSehir') return 'sehir';
  return VALID_DEMO_TIER_IDS.has(tierId) ? tierId : null;
}

function computeDistrictSvgArea(dist) {
  const id = dist?.id;
  if (id && id in _districtSvgAreaCache) return _districtSvgAreaCache[id];
  const d = dist?.d;
  let total = 0;
  if (typeof d === 'string' && d.length > 0) {
    const subpaths = d.split(/[Mm]/);
    for (let s = 0; s < subpaths.length; s++) {
      const sp = subpaths[s];
      if (!sp) continue;
      const nums = sp.match(/-?\d*\.?\d+/g);
      if (!nums || nums.length < 6) continue;
      let a = 0;
      const n = Math.floor(nums.length / 2);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        a += Number(nums[2 * i]) * Number(nums[2 * j + 1]) - Number(nums[2 * j]) * Number(nums[2 * i + 1]);
      }
      total += Math.abs(a) * 0.5;
    }
  }
  if (id) _districtSvgAreaCache[id] = total;
  return total;
}

function getProvinceBaseVoteTotalForDemo(provId) {
  if (!_provVoteTotalsCache) {
    _provVoteTotalsCache = Object.create(null);
    const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
    if (allDistData && typeof PROVINCES !== 'undefined') {
      for (const p of PROVINCES) {
        const pd = allDistData[p.id]?.districts || [];
        let sum = 0;
        for (const d of pd) sum += Number(d?.votesBase ?? d?.votes) || 0;
        _provVoteTotalsCache[p.id] = sum;
      }
    }
  }
  return _provVoteTotalsCache[Number(provId)] || 0;
}

function getDistrictDemographicMetrics(dist) {
  const provId = Number(dist?.provId) || (typeof dist?.id === 'string' ? Number(dist.id.split('-')[0]) : 0);
  const votes = Number(dist?.votesBase ?? dist?.votes) || 0;
  const secmen = Number(dist?.secmen) || votes;
  const area = computeDistrictSvgArea(dist);
  const density = area > 0 ? Math.round(secmen / area) : 0;
  const provTotal = getProvinceBaseVoteTotalForDemo(provId);
  const sharePct = provTotal > 0 ? (votes / provTotal) * 100 : 0;
  const prov = typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[provId] : null;
  const isMetroProv = METRO_PROVINCE_IDS.has(provId);
  const nameLc = String(dist?.name || '').toLocaleLowerCase('tr-TR');
  const provNameLc = String(prov?.name || '').toLocaleLowerCase('tr-TR');
  const isNonMetroCenter = !isMetroProv && Boolean(nameLc) && (nameLc === provNameLc || nameLc === 'merkez');
  const isCore = Boolean(dist?.id && METRO_CORE_DISTRICT_IDS.has(dist.id));
  const isSecCore = Boolean(dist?.id && METRO_SECONDARY_CORE_IDS.has(dist.id));
  const isProvCenter = isNonMetroCenter || isSecCore;
  const hasUrbanBonus = Boolean(dist?.id && URBAN_TOURISM_DISTRICT_IDS.has(dist.id));
  const isCompactIsland = Boolean(dist?.id && COMPACT_ISLAND_OR_RESORT_IDS.has(dist.id));
  return { provId, votes, secmen, area, density, sharePct, isMetroProv, isNonMetroCenter, isProvCenter, isCore, isSecCore, hasUrbanBonus, isCompactIsland };
}

function getBaseDefaultDistrictDemographicTierInfo(dist) {
  const m = getDistrictDemographicMetrics(dist);
  // 1) Metropol (80 ilçe · ~%43 seçmen): 13 büyükşehirin en yoğun çekirdek ilçeleri
  if (m.isCore) {
    return {
      id: 'metropol',
      reason: 'Büyükşehir çekirdek ilçesi',
      metrics: m,
    };
  }

  // 2) Şehir (103 ilçe · ~%26 seçmen): Diğer büyükşehir merkezleri, büyük il merkezleri ve yoğun sanayi/turizm şehirleri
  if (
    (m.isSecCore && (m.votes >= 70000 || m.density >= 350)) ||
    (m.isNonMetroCenter && m.votes >= 75000) ||
    (m.votes >= 100000 && m.density >= 95) ||
    (m.votes >= 75000 && m.density >= 220) ||
    (m.votes >= 45000 && m.density >= 320)
  ) {
    const reason = m.isSecCore
      ? 'Büyükşehir il merkezi/ilçesi'
      : m.isNonMetroCenter
        ? 'Büyük il merkezi'
        : m.hasUrbanBonus
          ? 'Büyük turizm/kıyı şehri'
          : 'Büyük kentsel/sanayi şehri';
    return { id: 'sehir', reason, metrics: m };
  }

  // 3) Küçük Şehir (147 ilçe · ~%14,2 seçmen): Küçük il merkezleri, kompakt ilçe/kıyı/ada merkezleri
  if (
    m.isSecCore ||
    m.isNonMetroCenter ||
    (m.votes >= 40000 && m.density >= 50) ||
    m.votes >= 70000 ||
    (m.votes >= 25000 && m.density >= 80) ||
    m.isCompactIsland ||
    (m.hasUrbanBonus && m.votes >= 18000 && m.density >= 65) ||
    (m.votes >= 16000 && m.density >= 140)
  ) {
    const reason = (m.isSecCore || m.isNonMetroCenter)
      ? 'İl merkezi / büyükşehir ilçesi'
      : m.isCompactIsland
        ? 'Ada / kompakt turizm merkezi'
        : m.hasUrbanBonus
          ? 'Turizm / kıyı merkezi'
          : 'Kompakt ilçe merkezi';
    return { id: 'kucukSehir', reason, metrics: m };
  }

  // 4) Karma (taban 243 ilçe, metropol komşuluğu sonrası 268 ilçe · ~%11,4 seçmen)
  if (
    m.votes >= 17000 ||
    (m.votes >= 11500 && m.density >= 32) ||
    (m.votes >= 8500 && m.density >= 60) ||
    (m.hasUrbanBonus && m.votes >= 2000)
  ) {
    const reason = m.hasUrbanBonus
      ? 'Kıyı/turizm geçiş ilçesi'
      : m.isMetroProv
        ? 'Büyükşehir çeper/geçiş'
        : 'Kent–kır geçiş ilçesi';
    return { id: 'karma', reason, metrics: m };
  }

  // 5) Kırsal (taban 400 ilçe, metropol komşuluğu sonrası 375 ilçe · ~%5,5 seçmen)
  return { id: 'kirsal', reason: 'Düşük yoğunluklu kırsal', metrics: m };
}

let _districtDemoAdjCache = null;
let _resolvedDefaultDemoTierMapCache = null;
let _resolvedDefaultDemoTierMapRef = null;
let _resolvedDefaultDemoTierMapCount = 0;

function formatDemoNeighborLabel(nbrId, distById) {
  const nbr = distById.get(nbrId);
  if (!nbr) return nbrId;
  const prov = typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[Number(nbr.provId)] : null;
  return prov?.name ? `${nbr.name} (${prov.name})` : nbr.name;
}

function buildDistrictDemoAdjacencyAndResolvedMap() {
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  if (!allDistData) return null;

  if (_resolvedDefaultDemoTierMapCache && _resolvedDefaultDemoTierMapRef === allDistData) {
    return _resolvedDefaultDemoTierMapCache;
  }

  const allDistricts = [];
  const distById = new Map();
  for (const provKey of Object.keys(allDistData)) {
    const pd = allDistData[provKey]?.districts;
    if (!Array.isArray(pd)) continue;
    for (const d of pd) {
      if (!d?.id) continue;
      const item = d.provId ? d : { ...d, provId: Number(provKey) };
      allDistricts.push(item);
      distById.set(item.id, item);
    }
  }
  const distCount = allDistricts.length;
  if (!distCount) return null;

  // Tüm ilçeler arası sınır komşuluğu (il içi ve iller arası, en az 2 ortak poligon köşesi)
  const vertexToDistIdxs = new Map();
  const reNum = /-?\d*\.?\d+/g;
  for (let di = 0; di < distCount; di++) {
    const dStr = allDistricts[di]?.d;
    if (typeof dStr !== 'string' || !dStr.length) continue;
    reNum.lastIndex = 0;
    let mx, my;
    while ((mx = reNum.exec(dStr)) !== null && (my = reNum.exec(dStr)) !== null) {
      const xi = Math.round(Number(mx[0]) * 10) + 10000;
      const yi = Math.round(Number(my[0]) * 10) + 10000;
      const key = xi * 65536 + yi;
      const arr = vertexToDistIdxs.get(key);
      if (!arr) {
        vertexToDistIdxs.set(key, [di]);
      } else if (arr[arr.length - 1] !== di && arr.indexOf(di) === -1) {
        arr.push(di);
      }
    }
  }

  const pairSharedCount = new Map();
  for (const arr of vertexToDistIdxs.values()) {
    const len = arr.length;
    if (len < 2) continue;
    for (let i = 0; i < len; i++) {
      const ai = arr[i];
      for (let j = i + 1; j < len; j++) {
        const bi = arr[j];
        const pairKey = ai < bi ? ai * 2048 + bi : bi * 2048 + ai;
        pairSharedCount.set(pairKey, (pairSharedCount.get(pairKey) || 0) + 1);
      }
    }
  }

  const adj = new Map(allDistricts.map((d) => [d.id, []]));
  for (const [pairKey, count] of pairSharedCount.entries()) {
    if (count < 2) continue;
    const ai = Math.floor(pairKey / 2048);
    const bi = pairKey - ai * 2048;
    const aId = allDistricts[ai].id;
    const bId = allDistricts[bi].id;
    adj.get(aId).push(bId);
    adj.get(bId).push(aId);
  }
  _districtDemoAdjCache = adj;

  const resolved = new Map();
  for (const d of allDistricts) {
    resolved.set(d.id, getBaseDefaultDistrictDemographicTierInfo(d));
  }

  // Metropol ilçelerin komşusu olan kırsal ilçeleri karmaya çevir (il içi ve iller arası)
  const promotions = [];
  for (const d of allDistricts) {
    const info = resolved.get(d.id);
    if (info.id !== 'kirsal') continue;
    const metroNbrs = (adj.get(d.id) || []).filter((nid) => resolved.get(nid)?.id === 'metropol');
    if (metroNbrs.length > 0) {
      promotions.push({ id: d.id, nbrs: metroNbrs });
    }
  }
  for (const p of promotions) {
    const info = resolved.get(p.id);
    const labelList = p.nbrs.slice(0, 2).map((nid) => formatDemoNeighborLabel(nid, distById));
    const suffix = p.nbrs.length > 2 ? ` +${p.nbrs.length - 2}` : '';
    resolved.set(p.id, {
      id: 'karma',
      reason: `Metropol komşusu: ${labelList.join(', ')}${suffix}`,
      metrics: info.metrics,
      baseTier: 'kirsal',
    });
  }

  if (distCount >= 900) {
    _resolvedDefaultDemoTierMapCache = resolved;
    _resolvedDefaultDemoTierMapRef = allDistData;
    _resolvedDefaultDemoTierMapCount = distCount;
  }
  return resolved;
}

function getDefaultDistrictDemographicTierInfo(dist) {
  const id = dist?.id;
  if (id) {
    const resolved = buildDistrictDemoAdjacencyAndResolvedMap();
    const hit = resolved?.get(id);
    if (hit) return hit;
  }
  return getBaseDefaultDistrictDemographicTierInfo(dist);
}

function getDefaultDistrictDemographicTierId(dist) {
  return getDefaultDistrictDemographicTierInfo(dist).id;
}

function getDistrictDemographicTierId(dist) {
  const id = dist?.id;
  const rawOv = id && typeof state !== 'undefined' && state.simDemoTierOverrides ? state.simDemoTierOverrides[id] : null;
  const ov = normalizeDemoTierId(rawOv);
  if (ov) return ov;
  return getDefaultDistrictDemographicTierId(dist);
}

/**
 * Bölge (7 coğrafi bölge) ve Demografi (5 çok kriterli ilçe kademesi) kayma stüdyosu:
 * Aktif kurallar önce dengeleme öncesi ilçe sonuçlarına uygulanır (satır %100'de tutularak),
 * ardından il ham ortalamaları hesaplanır; belirsizlik ve IPF dengelemesi bu sonuçlar üzerinden
 * (81 il → ulusal hedef, 973 ilçe → dengelenmiş il sonucu) çalıştırılır.
 */
function getSwingGeoRegionsAndTiers() {
  const regions = typeof SIM_GEO_REGIONS !== 'undefined'
    ? SIM_GEO_REGIONS
    : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  const tiers = typeof SIM_DEMO_TIERS !== 'undefined'
    ? SIM_DEMO_TIERS
    : [
        { id: 'metropol', label: 'Metropol', desc: 'Büyükşehir çekirdek & yoğun metropol ilçeleri' },
        { id: 'sehir', label: 'Şehir', desc: 'İl merkezleri, büyük sanayi/turizm ve yoğun kentsel ilçeler' },
        { id: 'kucukSehir', label: 'Küçük Şehir', desc: 'Küçük il merkezleri, kompakt ilçe/kıyı/ada merkezleri' },
        { id: 'karma', label: 'Karma', desc: 'Kent–kır geçiş, büyükşehir çeper ve geniş alanlı ilçeler' },
        { id: 'kirsal', label: 'Kırsal', desc: 'Düşük yoğunluklu ve küçük seçmenli kırsal ilçeler' },
      ];
  return { regions, tiers };
}

function normalizeSwingRuleScope(r, regions, tiers) {
  const rawScope = r.scope;
  const scope = rawScope === 'province' || rawScope === 'district' ? rawScope : 'regionDemo';
  if (scope === 'province') {
    const provinceId = Number(r.provinceId);
    const validBaseProv = Number.isFinite(provinceId) && provinceId > 0 && (typeof PROVINCE_MAP === 'undefined' || Boolean(PROVINCE_MAP[provinceId]));
    const exDistList = Array.isArray(r.excludedDistrictIds)
      ? r.excludedDistrictIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const inDistList = Array.isArray(r.includedDistrictIds)
      ? r.includedDistrictIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (!validBaseProv && inDistList.length === 0) return null;
    return {
      scope: 'province',
      provinceId: validBaseProv ? provinceId : null,
      districtId: null,
      regionSet: null,
      tierSet: null,
      excludedProvinceSet: null,
      includedProvinceSet: null,
      excludedDistrictSet: new Set(exDistList),
      includedDistrictSet: new Set(inDistList),
    };
  }
  if (scope === 'district') {
    const districtId = typeof r.districtId === 'string' ? r.districtId.trim() : '';
    if (!districtId) return null;
    return {
      scope: 'district',
      provinceId: Number(r.provinceId) || null,
      districtId,
      regionSet: null,
      tierSet: null,
      excludedProvinceSet: null,
      includedProvinceSet: null,
      excludedDistrictSet: null,
      includedDistrictSet: null,
    };
  }
  const regList = Array.isArray(r.regions) ? r.regions.filter((x) => regions.includes(x)) : [];
  const tierList = Array.isArray(r.tiers)
    ? Array.from(new Set(r.tiers.map((x) => normalizeDemoTierId(x)).filter((x) => x && tiers.some((t) => t.id === x))))
    : [];
  const exProvList = Array.isArray(r.excludedProvinceIds)
    ? r.excludedProvinceIds.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)
    : [];
  const inProvList = Array.isArray(r.includedProvinceIds)
    ? r.includedProvinceIds.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0 && (typeof PROVINCE_MAP === 'undefined' || Boolean(PROVINCE_MAP[x])))
    : [];
  if (tierList.length === 0 || (regList.length === 0 && inProvList.length === 0)) return null;
  return {
    scope: 'regionDemo',
    provinceId: null,
    districtId: null,
    regionSet: new Set(regList),
    tierSet: new Set(tierList),
    excludedProvinceSet: new Set(exProvList),
    includedProvinceSet: new Set(inProvList),
    excludedDistrictSet: null,
    includedDistrictSet: null,
  };
}

function doesSwingRuleMatchDistrict(rule, prov, dist, tierId) {
  if (rule.scope === 'province') {
    const inExtra = rule.includedDistrictSet && rule.includedDistrictSet.has(dist.id);
    const inBaseProv = rule.provinceId !== null && Number(prov.id) === rule.provinceId && !(rule.excludedDistrictSet && rule.excludedDistrictSet.has(dist.id));
    return Boolean(inExtra || inBaseProv);
  }
  if (rule.scope === 'district') {
    return dist.id === rule.districtId;
  }
  if (!rule.tierSet || !rule.tierSet.has(tierId)) return false;
  const pidNum = Number(prov.id);
  const regName = prov.region || 'Marmara';
  const inExtraProv = rule.includedProvinceSet && rule.includedProvinceSet.has(pidNum);
  const inBaseRegion = rule.regionSet && rule.regionSet.has(regName) && !(rule.excludedProvinceSet && rule.excludedProvinceSet.has(pidNum));
  return Boolean(inExtraProv || inBaseRegion);
}

function getActiveTurnoutSwingRules() {
  const { regions, tiers } = getSwingGeoRegionsAndTiers();
  const rawRules = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
  const activeRules = [];
  for (const r of rawRules) {
    if (!r || r.enabled === false || r.kind !== 'turnout') continue;
    const delta = Number(r.delta) || 0;
    if (Math.abs(delta) <= 1e-6) continue;
    const scopeObj = normalizeSwingRuleScope(r, regions, tiers);
    if (!scopeObj) continue;
    activeRules.push({ id: r.id, kind: 'turnout', delta, ...scopeObj });
  }
  return activeRules;
}

function getTurnoutSwingRuleCacheKey() {
  const rules = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
  const relevant = [];
  for (const r of rules) {
    if (!r || r.enabled === false || r.kind !== 'turnout') continue;
    if (Math.abs(Number(r.delta) || 0) <= 1e-6) continue;
    relevant.push([
      r.id, r.scope, r.delta, r.provinceId, r.districtId,
      r.regions, r.tiers, r.excludedProvinceIds, r.includedProvinceIds,
      r.excludedDistrictIds, r.includedDistrictIds,
    ]);
  }
  return relevant.length > 0 ? [relevant, state.simDemoTierOverrides || {}] : null;
}

/**
 * Bölge & Demografi katılım kurallarını ilçe katılım oranlarına uygular, ardından toplam
 * oy kullanan seçmeni ana katılım ayarının verdiği hedefe (natKMain) göre sınırlı toplamsal
 * kaydırma (clamp(tRaw + c, 0, 100)) ile bisection kullanarak tam olarak dengeler.
 */
function applyRegionalTurnoutRulesToAdjustedData({ allDistData, prov, dist, natE, natKMain }) {
  const activeRules = getActiveTurnoutSwingRules();
  const targetNatTurnout = natE > 0 ? (natKMain / natE) * 100 : null;
  if (activeRules.length === 0 || !allDistData || natE <= 0) {
    return {
      active: false,
      targetNatTurnout,
      rawNatTurnout: targetNatTurnout,
      usedNew: natKMain,
      validNew: 0,
      ruleCount: 0,
      affectedDistricts: 0,
      affectedProvinces: 0,
      byRule: [],
    };
  }

  const ruleAcc = Object.fromEntries(
    activeRules.map((r) => [r.id, { dists: 0, provs: new Set(), elecSum: 0, preWeighted: 0, rawWeighted: 0, postWeighted: 0 }])
  );
  const items = [];
  let affectedDistricts = 0;
  let affectedProvinces = 0;
  let rawTotalK = 0;

  for (const pr of PROVINCES) {
    const cfg = allDistData[pr.id];
    let provTouched = false;
    for (const d of (cfg && cfg.districts) || []) {
      const ad = dist[d.id];
      if (!ad) continue;
      const E = Math.max(0, Number(ad.electorate) || 0);
      if (E <= 0) continue;
      const tMain = Math.max(0, Math.min(100, Number(ad.turnoutMain) || 0));
      const tierId = typeof getDistrictDemographicTierId === 'function' ? getDistrictDemographicTierId(d) : 'kirsal';

      let deltaSum = 0;
      const matchedRuleIds = [];
      for (const rule of activeRules) {
        if (!doesSwingRuleMatchDistrict(rule, pr, d, tierId)) continue;
        deltaSum += rule.delta;
        matchedRuleIds.push(rule.id);
      }

      const tRaw = Math.max(0, Math.min(100, tMain + deltaSum));
      if (matchedRuleIds.length > 0 && Math.abs(tRaw - tMain) > 1e-6) {
        affectedDistricts += 1;
        provTouched = true;
      }
      rawTotalK += E * (tRaw / 100);
      items.push({ prId: pr.id, dId: d.id, E, tMain, tRaw, validRatio: ad._validRatio, matchedRuleIds });
    }
    if (provTouched) affectedProvinces += 1;
  }

  if (affectedDistricts === 0 || items.length === 0) {
    return {
      active: false,
      targetNatTurnout,
      rawNatTurnout: targetNatTurnout,
      usedNew: natKMain,
      validNew: 0,
      ruleCount: activeRules.length,
      affectedDistricts: 0,
      affectedProvinces: 0,
      byRule: activeRules.map((r) => ({
        id: r.id,
        kind: 'turnout',
        delta: r.delta,
        affectedDistricts: 0,
        affectedProvinces: 0,
        avgPrePct: 0,
        avgRawPct: 0,
        avgPostPct: 0,
        netAvgDelta: 0,
      })),
    };
  }

  const totalItemE = items.reduce((acc, it) => acc + it.E, 0);
  const targetK = Math.max(0, Math.min(totalItemE, natKMain));
  const rawNatTurnout = totalItemE > 0 ? (rawTotalK / totalItemE) * 100 : targetNatTurnout;

  // Sınırlı toplamsal kaydırma ile tam ülke geneli katılım dengelemesi: sum(E * clamp(tRaw + c, 0, 100) / 100) = targetK
  let shiftC = 0;
  if (targetK <= 1e-9) {
    shiftC = -100;
  } else if (targetK >= totalItemE - 1e-9) {
    shiftC = 100;
  } else if (Math.abs(rawTotalK - targetK) > 1e-6) {
    const evalK = (c) => {
      let s = 0;
      for (let i = 0; i < items.length; i++) {
        const t = items[i].tRaw + c;
        const cl = t <= 0 ? 0 : t >= 100 ? 100 : t;
        s += items[i].E * (cl / 100);
      }
      return s;
    };
    let lo = -100;
    let hi = 100;
    for (let iter = 0; iter < 54; iter++) {
      const mid = (lo + hi) * 0.5;
      if (evalK(mid) < targetK) lo = mid;
      else hi = mid;
    }
    shiftC = (lo + hi) * 0.5;
  }

  const provAgg = {};
  let finalNatK = 0;
  let finalNatV = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const tFinal = Math.max(0, Math.min(100, it.tRaw + shiftC));
    const usedNew = it.E * (tFinal / 100);
    const validNew = Math.max(1, usedNew * it.validRatio);

    const ad = dist[it.dId];
    if (ad) {
      ad.votes = validNew;
      ad.turnoutNew = tFinal;
      ad.turnoutRuleRaw = it.tRaw;
      ad.turnoutRuleDelta = tFinal - it.tMain;
    }

    if (!provAgg[it.prId]) provAgg[it.prId] = { pE: 0, pK: 0, pV: 0 };
    provAgg[it.prId].pE += it.E;
    provAgg[it.prId].pK += usedNew;
    provAgg[it.prId].pV += validNew;
    finalNatK += usedNew;
    finalNatV += validNew;

    for (let j = 0; j < it.matchedRuleIds.length; j++) {
      const ra = ruleAcc[it.matchedRuleIds[j]];
      if (!ra) continue;
      ra.dists += 1;
      ra.provs.add(it.prId);
      ra.elecSum += it.E;
      ra.preWeighted += it.E * it.tMain;
      ra.rawWeighted += it.E * it.tRaw;
      ra.postWeighted += it.E * tFinal;
    }
  }

  for (const pr of PROVINCES) {
    const pa = prov[pr.id];
    const agg = provAgg[pr.id];
    if (!pa || !agg) continue;
    const tProvNew = agg.pE > 0 ? (agg.pK / agg.pE) * 100 : pa.turnoutNew;
    pa.votes = agg.pV > 0 ? agg.pV : pa.votes;
    pa.turnoutNew = tProvNew;
    pa.turnoutRuleDelta = pa.turnoutMain !== null && tProvNew !== null ? tProvNew - pa.turnoutMain : 0;
  }

  return {
    active: true,
    targetNatTurnout,
    rawNatTurnout,
    usedNew: finalNatK,
    validNew: finalNatV,
    ruleCount: activeRules.length,
    affectedDistricts,
    affectedProvinces,
    byRule: activeRules.map((r) => {
      const ra = ruleAcc[r.id];
      const avgPrePct = ra.elecSum > 0 ? ra.preWeighted / ra.elecSum : 0;
      const avgRawPct = ra.elecSum > 0 ? ra.rawWeighted / ra.elecSum : 0;
      const avgPostPct = ra.elecSum > 0 ? ra.postWeighted / ra.elecSum : 0;
      return {
        id: r.id,
        kind: 'turnout',
        delta: r.delta,
        affectedDistricts: ra.dists,
        affectedProvinces: ra.provs.size,
        avgPrePct,
        avgRawPct,
        avgPostPct,
        netAvgDelta: avgPostPct - avgPrePct,
      };
    }),
  };
}

function getActiveSimSwingRules(simPartyIds, njlActivePartnerMap) {
  const { regions, tiers } = getSwingGeoRegionsAndTiers();
  const rawRules = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
  const activeRules = [];
  for (const r of rawRules) {
    if (!r || r.enabled === false || r.kind === 'turnout' || r.kind === 'cb') continue;
    const delta = Number(r.delta) || 0;
    if (Math.abs(delta) <= 1e-6) continue;
    let tPid = r.partyId;
    if (njlActivePartnerMap && njlActivePartnerMap[tPid]) tPid = njlActivePartnerMap[tPid];
    if (!tPid || !simPartyIds.includes(tPid)) continue;

    const scopeObj = normalizeSwingRuleScope(r, regions, tiers);
    if (!scopeObj) continue;
    activeRules.push({
      id: r.id,
      kind: 'party',
      partyId: tPid,
      delta,
      ...scopeObj,
    });
  }

  const active = activeRules.length > 0;
  const primaryPartyId = active ? activeRules[0].partyId : (simPartyIds.find((id) => id !== 'diger') || simPartyIds[0] || null);
  return { regions, tiers, activeRules, active, primaryPartyId };
}

function applySwingRuleDeltasToDistrictRow(row, simPartyIds, partyDeltas) {
  const touchedIds = Object.keys(partyDeltas).filter((id) => Math.abs(partyDeltas[id]) > 1e-6);
  if (touchedIds.length === 0) return false;

  const touchedSet = new Set(touchedIds);
  const nextMap = {};
  let touchedActualSum = 0;

  for (const pid of touchedIds) {
    const cur = Math.max(0, Number(row[pid]) || 0);
    const nxt = Math.max(0, Math.min(100, cur + partyDeltas[pid]));
    nextMap[pid] = nxt;
    touchedActualSum += (nxt - cur);
  }

  const untouchedIds = simPartyIds.filter((id) => !touchedSet.has(id));
  if (untouchedIds.length > 0) {
    const untouchedSum = untouchedIds.reduce((a, id) => a + Math.max(0, Number(row[id]) || 0), 0);
    if (touchedActualSum > 0) {
      if (untouchedSum > 1e-9) {
        const remain = Math.max(0, untouchedSum - touchedActualSum);
        const factor = remain / untouchedSum;
        for (const oid of untouchedIds) row[oid] = Math.max(0, (row[oid] || 0) * factor);
      } else {
        for (const oid of untouchedIds) row[oid] = 0;
      }
    } else if (touchedActualSum < 0) {
      const addAmt = -touchedActualSum;
      if (untouchedSum > 1e-9) {
        for (const oid of untouchedIds) {
          row[oid] = Math.max(0, (row[oid] || 0) + addAmt * ((row[oid] || 0) / untouchedSum));
        }
      } else {
        const eq = addAmt / untouchedIds.length;
        for (const oid of untouchedIds) row[oid] = eq;
      }
    }
  }

  for (const pid of touchedIds) {
    row[pid] = nextMap[pid];
  }

  const totalRow = simPartyIds.reduce((a, id) => a + Math.max(0, Number(row[id]) || 0), 0);
  if (totalRow > 1e-9 && Math.abs(totalRow - 100) > 1e-5) {
    const norm = 100 / totalRow;
    for (const id of simPartyIds) row[id] = Math.max(0, (row[id] || 0) * norm);
  }
  return true;
}

function applyRegionalSwingsPreBalance({
  ruleMeta,
  simParties,
  simPartyIds,
  provMashupMatrix,
  districtDemos,
  njlPartnerIds,
}) {
  const { activeRules, primaryPartyId } = ruleMeta;
  const ruleStats = Object.fromEntries(activeRules.map((r) => [r.id, { affectedDistricts: 0, affectedProvs: new Set() }]));
  const preBalProvMatrix = {};
  const preBalDistMatrixByProv = {};
  const preDistVotesByProv = {};
  const preProvVotesById = {};
  const preNatSums = Object.fromEntries(simPartyIds.map((id) => [id, 0]));
  const preBalNatSums = Object.fromEntries(simPartyIds.map((id) => [id, 0]));
  let totalPreVotes = 0;
  let totalPreBalVotes = 0;
  let affectedDistricts = 0;
  let affectedProvinces = 0;

  for (const prov of PROVINCES) {
    const baseProvRow = provMashupMatrix[prov.id] || {};
    preProvVotesById[prov.id] = { ...baseProvRow };
    totalPreVotes += prov.votes;
    for (const pid of simPartyIds) {
      preNatSums[pid] += ((baseProvRow[pid] || 0) / 100) * prov.votes;
    }

    const regName = prov.region || 'Marmara';
    const dSim = districtDemos[prov.id];
    let provTouched = false;

    if (dSim && Array.isArray(dSim.districts) && dSim.districtResults) {
      const distMatrix = {};
      const preDistMap = {};
      const weightedSums = Object.fromEntries(simPartyIds.map((id) => [id, 0]));
      let distVoteTotal = 0;

      for (const dist of dSim.districts) {
        const dr = dSim.districtResults[dist.id];
        if (!dr) continue;
        const dv = Math.max(1, Number(dr.votes ?? dist.votes) || 1);
        const origRow = { ...dr.simVotes };
        for (const pid of njlPartnerIds) origRow[pid] = 0;
        preDistMap[dist.id] = origRow;

        const row = { ...origRow };
        const tierId = getDistrictDemographicTierId(dist);
        const partyDeltas = {};
        let hasDelta = false;
        for (const rule of activeRules) {
          if (!doesSwingRuleMatchDistrict(rule, prov, dist, tierId)) continue;
          partyDeltas[rule.partyId] = (partyDeltas[rule.partyId] || 0) + rule.delta;
          hasDelta = true;
          if (ruleStats[rule.id]) {
            ruleStats[rule.id].affectedDistricts += 1;
            ruleStats[rule.id].affectedProvs.add(prov.id);
          }
        }

        if (hasDelta && applySwingRuleDeltasToDistrictRow(row, simPartyIds, partyDeltas)) {
          affectedDistricts += 1;
          provTouched = true;
        }

        distMatrix[dist.id] = row;
        distVoteTotal += dv;
        for (const pid of simPartyIds) {
          weightedSums[pid] += ((row[pid] || 0) / 100) * dv;
        }
      }

      preBalDistMatrixByProv[prov.id] = distMatrix;
      preDistVotesByProv[prov.id] = preDistMap;

      const provRawRow = {};
      if (distVoteTotal > 1e-9) {
        for (const p of simParties) provRawRow[p.id] = (weightedSums[p.id] / distVoteTotal) * 100;
      } else {
        for (const p of simParties) provRawRow[p.id] = baseProvRow[p.id] || 0;
      }
      for (const pid of njlPartnerIds) provRawRow[pid] = 0;
      preBalProvMatrix[prov.id] = provRawRow;
    } else {
      const provRawRow = { ...baseProvRow };
      for (const pid of njlPartnerIds) provRawRow[pid] = 0;
      preBalProvMatrix[prov.id] = provRawRow;
    }

    totalPreBalVotes += prov.votes;
    for (const pid of simPartyIds) {
      preBalNatSums[pid] += ((preBalProvMatrix[prov.id][pid] || 0) / 100) * prov.votes;
    }

    if (provTouched) affectedProvinces += 1;
  }

  const preNationalByParty = Object.fromEntries(
    simPartyIds.map((id) => [id, totalPreVotes > 0 ? (preNatSums[id] / totalPreVotes) * 100 : 0])
  );
  const preBalanceNationalByParty = Object.fromEntries(
    simPartyIds.map((id) => [id, totalPreBalVotes > 0 ? (preBalNatSums[id] / totalPreBalVotes) * 100 : 0])
  );

  return {
    hasShifts: affectedDistricts > 0,
    preBalProvMatrix,
    preBalDistMatrixByProv,
    preDistVotesByProv,
    preProvVotesById,
    preNationalByParty,
    preBalanceNationalByParty,
    affectedDistricts,
    affectedProvinces,
    ruleStats,
    primaryPartyId,
  };
}

function rebalanceDistrictSimToProvince(
  dSim,
  preBalDistMatrix,
  preDistVotes,
  provSimVotes,
  primaryPartyId,
  districtUncertainty,
  simSeed,
  simParties,
  activeParties,
  allianceUnits,
  simPartyIds,
  njlPartnerIds
) {
  if (!dSim || !Array.isArray(dSim.districts) || !dSim.districtResults) return;
  const districts = dSim.districts;
  let balancedMatrix = {};
  let ipfStage1Iterations = dSim.ipfStage1Iterations || 0;
  let ipfStage2Iterations = dSim.ipfStage2Iterations || 0;
  let ipfMaxErrPct = dSim.ipfMaxErrPct || 0;

  if (dSim.isPlaceholder && districtUncertainty === 0) {
    for (const dist of districts) {
      balancedMatrix[dist.id] = { ...provSimVotes };
    }
  } else if (districtUncertainty > 0) {
    const distSeed = ((simSeed >>> 0) ^ Math.imul(dSim.provId + 17, 2654435761)) >>> 0;
    const distRng = createMulberry32(distSeed);
    const unc = applyAllianceUncertainty(districts, preBalDistMatrix, allianceUnits, provSimVotes, districtUncertainty, distRng, true, 35, 0.002);
    balancedMatrix = unc.result;
    ipfStage1Iterations = Math.max(ipfStage1Iterations, unc.stage1Iterations);
    ipfStage2Iterations = Math.max(ipfStage2Iterations, unc.stage2Iterations);
    ipfMaxErrPct = Math.max(ipfMaxErrPct, unc.maxErrPct);
  } else {
    const dIpf = applyIPFMatrixForRegions(preBalDistMatrix, districts, simPartyIds, provSimVotes, null, 35, 0.002);
    balancedMatrix = dIpf.result;
    ipfStage1Iterations = Math.max(ipfStage1Iterations, dIpf.iterations);
    ipfMaxErrPct = Math.max(ipfMaxErrPct, dIpf.maxErrPct);
  }

  const districtWinnersCount = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
  const weightedVoteSums = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
  const flippedDistricts = [];
  let totalVotes = 0;

  for (const dist of districts) {
    const dr = dSim.districtResults[dist.id];
    if (!dr) continue;
    const simVotes = balancedMatrix[dist.id] || { ...provSimVotes };
    for (const pid of njlPartnerIds) simVotes[pid] = 0;
    const preVotes = preDistVotes ? preDistVotes[dist.id] : null;
    if (preVotes) dr.preSwingSimVotes = preVotes;
    dr.simVotes = simVotes;
    dr.swingStudioDelta =
      primaryPartyId && preVotes ? (simVotes[primaryPartyId] || 0) - (preVotes[primaryPartyId] || 0) : 0;

    totalVotes += dist.votes;
    for (const p of simParties) {
      weightedVoteSums[p.id] += ((simVotes[p.id] || 0) / 100) * dist.votes;
    }

    dr.ranked = sortRankedWithDigerLast(
      activeParties.map((p) => ({
        id: p.id,
        val: simVotes[p.id] || 0,
        base: dr.effBase[p.id] || 0,
        diff: (simVotes[p.id] || 0) - (dr.effBase[p.id] || 0),
      }))
    );
    dr.winnerId = pickNonDigerWinner(dr.ranked)?.id;
    dr.flipped = dr.winnerId !== dr.baseWinnerId;

    districtWinnersCount[dr.winnerId] = (districtWinnersCount[dr.winnerId] || 0) + 1;
    if (dr.flipped) flippedDistricts.push(dist.id);
  }

  const weightedProvinceCheck = {};
  for (const p of activeParties) {
    weightedProvinceCheck[p.id] = totalVotes > 0 ? (weightedVoteSums[p.id] / totalVotes) * 100 : 0;
  }
  for (const pid of njlPartnerIds) {
    districtWinnersCount[pid] = 0;
    weightedProvinceCheck[pid] = 0;
  }

  dSim.districtWinnersCount = districtWinnersCount;
  dSim.flippedDistricts = flippedDistricts;
  dSim.weightedProvinceCheck = weightedProvinceCheck;
  dSim.ipfStage1Iterations = ipfStage1Iterations;
  dSim.ipfStage2Iterations = ipfStage2Iterations;
  dSim.ipfIterations = ipfStage1Iterations + ipfStage2Iterations;
  dSim.ipfMaxErrPct = ipfMaxErrPct;
}

function buildSwingStudioSummary({ ruleMeta, preSwing, districtDemos, weightedNational, turnoutSummary = null }) {
  const { regions, tiers, activeRules, active, primaryPartyId } = ruleMeta;
  const regAccum = Object.fromEntries(regions.map((r) => [r, { distCount: 0, provCount: 0, votes: 0, preSum: 0, postSum: 0 }]));
  const tierAccum = Object.fromEntries(tiers.map((t) => [t.id, { distCount: 0, votes: 0, preSum: 0, postSum: 0 }]));

  for (const prov of PROVINCES) {
    const regName = prov.region || 'Marmara';
    const regAcc = regAccum[regName];
    if (regAcc) regAcc.provCount += 1;
    const dSim = districtDemos[prov.id];
    if (!dSim || !Array.isArray(dSim.districts) || !dSim.districtResults) continue;

    for (const dist of dSim.districts) {
      const dr = dSim.districtResults[dist.id];
      if (!dr) continue;
      const dv = Math.max(1, Number(dr.votes ?? dist.votes) || 1);
      const tierId = getDistrictDemographicTierId(dist);
      const preVal = primaryPartyId
        ? ((dr.preSwingSimVotes ? dr.preSwingSimVotes[primaryPartyId] : dr.simVotes[primaryPartyId]) || 0)
        : 0;
      const postVal = primaryPartyId ? (dr.simVotes[primaryPartyId] || 0) : 0;

      if (regAcc) {
        regAcc.distCount += 1;
        regAcc.votes += dv;
        regAcc.preSum += (preVal / 100) * dv;
        regAcc.postSum += (postVal / 100) * dv;
      }
      if (tierAccum[tierId]) {
        tierAccum[tierId].distCount += 1;
        tierAccum[tierId].votes += dv;
        tierAccum[tierId].preSum += (preVal / 100) * dv;
        tierAccum[tierId].postSum += (postVal / 100) * dv;
      }
    }
  }

  const preByParty = preSwing ? preSwing.preNationalByParty : weightedNational;
  const preBalByParty = preSwing ? preSwing.preBalanceNationalByParty : weightedNational;
  const touchedParties = [...new Set(activeRules.map((r) => r.partyId))];
  const byParty = touchedParties.map((pid) => {
    const prePct = preByParty[pid] || 0;
    const preBalPct = preBalByParty[pid] || prePct;
    const postPct = weightedNational[pid] || 0;
    return {
      partyId: pid,
      prePct,
      preBalPct,
      postPct,
      preBalanceDeltaPct: preBalPct - prePct,
      deltaPct: postPct - prePct,
    };
  });
  const preSwingNationalPct = primaryPartyId ? (preByParty[primaryPartyId] || 0) : 0;
  const postSwingNationalPct = primaryPartyId ? (weightedNational[primaryPartyId] || 0) : 0;

  const turnoutActive = Boolean(turnoutSummary && turnoutSummary.turnoutRulesActive);
  const turnoutRuleList = turnoutActive && Array.isArray(turnoutSummary.turnoutRuleStats)
    ? turnoutSummary.turnoutRuleStats
    : [];
  const partyRuleStats = activeRules.map((r) => ({
    id: r.id,
    kind: 'party',
    partyId: r.partyId,
    delta: r.delta,
    affectedDistricts: preSwing?.ruleStats?.[r.id]?.affectedDistricts || 0,
    affectedProvinces: preSwing?.ruleStats?.[r.id]?.affectedProvs?.size || 0,
  }));
  const turnoutInfo = turnoutActive
    ? {
        active: true,
        ruleCount: turnoutSummary.turnoutRulesCount || 0,
        affectedDistricts: turnoutSummary.turnoutRulesAffectedDistricts || 0,
        affectedProvinces: turnoutSummary.turnoutRulesAffectedProvinces || 0,
        targetNatTurnout: turnoutSummary.turnoutTargetNat,
        rawNatTurnout: turnoutSummary.turnoutRulesRawNat,
        finalNatTurnout: turnoutSummary.turnoutNew,
      }
    : null;

  return {
    active: (active && Boolean(preSwing?.hasShifts)) || turnoutActive,
    balancedAfterRules: Boolean(preSwing?.hasShifts && state.ipfEnabled),
    ruleCount: activeRules.length + (turnoutActive ? (turnoutSummary.turnoutRulesCount || 0) : 0),
    targetPartyId: primaryPartyId,
    affectedDistricts: Math.max(preSwing ? preSwing.affectedDistricts : 0, turnoutActive ? (turnoutSummary.turnoutRulesAffectedDistricts || 0) : 0),
    affectedProvinces: Math.max(preSwing ? preSwing.affectedProvinces : 0, turnoutActive ? (turnoutSummary.turnoutRulesAffectedProvinces || 0) : 0),
    preSwingNationalPct,
    postSwingNationalPct,
    deltaNationalPct: postSwingNationalPct - preSwingNationalPct,
    byParty,
    turnoutInfo,
    byRule: [...partyRuleStats, ...turnoutRuleList],
    byRegion: regions.map((r) => {
      const a = regAccum[r];
      const pre = a.votes > 0 ? (a.preSum / a.votes) * 100 : 0;
      const post = a.votes > 0 ? (a.postSum / a.votes) * 100 : 0;
      return {
        region: r,
        swingPct: 0,
        distCount: a.distCount,
        provCount: a.provCount,
        votes: a.votes,
        prePct: pre,
        postPct: post,
        netDelta: post - pre,
      };
    }),
    byTier: tiers.map((t) => {
      const a = tierAccum[t.id];
      const pre = a.votes > 0 ? (a.preSum / a.votes) * 100 : 0;
      const post = a.votes > 0 ? (a.postSum / a.votes) * 100 : 0;
      return {
        id: t.id,
        label: t.label,
        desc: t.desc,
        swingPct: 0,
        distCount: a.distCount,
        votes: a.votes,
        prePct: pre,
        postPct: post,
        netDelta: post - pre,
      };
    }),
  };
}

/**
 * 87 Seçim Çevresinde (81 İl + 973 İlçe etkisiyle) D'Hondt son koltuk yarışları ve çevirme marjları.
 * İttifak havuzu (allianceSeats), tekil baraj ve ortak liste slotlarını dikkate alır.
 */
function computeDHondtSeatBattles({ constituencies, unitOutputs, entities, provinceResults, districtDemos, seatSystem }) {
  const unitsList = Array.isArray(constituencies) ? constituencies : [];
  const battles = [];
  const byProvince = {};

  const resolveJointListSlotParty = (uOut, compPartyId, slotIndexZeroBased) => {
    const details = uOut && Array.isArray(uOut.jointListDetails) ? uOut.jointListDetails : [];
    const jl = details.find((d) => d.mainPartyId === compPartyId);
    if (!jl || !Array.isArray(jl.slots) || !jl.slots[slotIndexZeroBased]) {
      return { partyId: compPartyId, jointListName: null };
    }
    return {
      partyId: jl.slots[slotIndexZeroBased].partyId || compPartyId,
      jointListName: jl.listName || null,
    };
  };

  for (const unit of unitsList) {
    const uOut = unitOutputs[unit.id] || {};
    const uVotes = unit.seatSimVotes || unit.simVotes || {};
    const uVotesTotal = Math.max(1, Number(unit.votes) || 1);
    const prov = PROVINCE_MAP[unit.provId];
    const provName = prov ? prov.name : unit.name;
    const regionName = prov ? prov.region : 'Marmara';

    const entityVotes = {};
    const entitySeats = {};
    for (const ent of entities) {
      entityVotes[ent.id] = ent.members.reduce((acc, m) => acc + (uVotes[m] || 0), 0);
      entitySeats[ent.id] = 0;
    }

    let lastWinnerEnt = null;
    let lastQuotient = 0;

    for (let s = 0; s < unit.mv; s++) {
      let bestEnt = null;
      let bestQ = -1;
      for (const ent of entities) {
        const v = entityVotes[ent.id] || 0;
        const q = v / (entitySeats[ent.id] + 1);
        if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestEnt && v > (entityVotes[bestEnt.id] || 0))) {
          bestQ = q;
          bestEnt = ent;
        }
      }
      if (!bestEnt) break;
      entitySeats[bestEnt.id] += 1;
      if (s === unit.mv - 1) {
        lastWinnerEnt = bestEnt;
        lastQuotient = bestQ;
      }
    }

    let lastPartyId = null;
    let lastEntSeats = 0;
    let lastEntVotePct = 0;
    let lastInnerSeats = {};
    if (lastWinnerEnt) {
      lastEntSeats = entitySeats[lastWinnerEnt.id] || 0;
      lastEntVotePct = entityVotes[lastWinnerEnt.id] || 0;
      if (lastWinnerEnt.type === 'party') {
        lastPartyId = lastWinnerEnt.id;
        lastInnerSeats = { [lastPartyId]: lastEntSeats };
      } else {
        const inner = distributeAllianceSeatsOrdered(uVotes, lastEntSeats, lastWinnerEnt.members);
        lastInnerSeats = inner.seats;
        lastPartyId = inner.order[lastEntSeats - 1] || lastWinnerEnt.members[0];
      }
    }

    const lastCompPartySeats = lastPartyId ? (lastInnerSeats[lastPartyId] || 0) : 0;
    const lastResolved = lastPartyId
      ? resolveJointListSlotParty(uOut, lastPartyId, Math.max(0, lastCompPartySeats - 1))
      : { partyId: null, jointListName: null };

    const challengers = [];
    if (lastWinnerEnt && lastEntSeats > 0 && lastEntVotePct > 1e-9) {
      for (const chEnt of entities) {
        if (chEnt.id === lastWinnerEnt.id) continue;
        const sC = entitySeats[chEnt.id] || 0;
        const vC = entityVotes[chEnt.id] || 0;
        const vW = lastEntVotePct;
        const sW = lastEntSeats;
        const nextQ = vC / (sC + 1);
        const gainPct = Math.max(0, lastQuotient * (sC + 1) - vC);
        const swapPct = Math.max(0, (vW * (sC + 1) - vC * sW) / (sW + sC + 1));
        const gainVotes = Math.max(1, Math.ceil((gainPct / 100) * uVotesTotal));
        const swapVotes = Math.max(1, Math.ceil((swapPct / 100) * uVotesTotal));

        let chPartyId = chEnt.id;
        let chInnerSeats = { [chEnt.id]: sC };
        if (chEnt.type === 'alliance') {
          const nextInner = distributeAllianceSeatsOrdered(uVotes, sC + 1, chEnt.members);
          chPartyId = nextInner.order[sC] || chEnt.members[0];
          const curInner = distributeAllianceSeatsOrdered(uVotes, sC, chEnt.members);
          chInnerSeats = curInner.seats;
        }
        const chCompSeatsBefore = chInnerSeats[chPartyId] || 0;
        const chResolved = resolveJointListSlotParty(uOut, chPartyId, chCompSeatsBefore);

        challengers.push({
          entId: chEnt.id,
          entType: chEnt.type,
          entName: chEnt.name,
          entShort: chEnt.short || chEnt.name,
          entColor: chEnt.color,
          members: chEnt.members,
          partyId: chPartyId,
          actualMpPartyId: chResolved.partyId,
          jointListName: chResolved.jointListName,
          currentEntSeats: sC,
          currentPartySeats: chCompSeatsBefore,
          votePct: vC,
          nextQuotient: nextQ,
          quotientGap: Math.max(0, lastQuotient - nextQ),
          gainPct,
          gainVotes,
          swapPct,
          swapVotes,
        });
      }
    }
    challengers.sort((a, b) => (a.swapPct - b.swapPct) || (a.gainVotes - b.gainVotes));
    const closest = challengers[0] || null;

    // 973-İlçe etki dökümü: bu seçim çevresine bağlı ilçeler
    const dSim = districtDemos ? districtDemos[unit.provId] : null;
    const districtImpacts = [];
    if (dSim && dSim.districtResults) {
      const targetIds = unit.isMultiRegionUnit && Array.isArray(unit.districtIds)
        ? unit.districtIds
        : (dSim.districts || []).map((d) => d.id);
      for (const did of targetIds) {
        const dr = dSim.districtResults[did];
        if (!dr || !dr.district) continue;
        const dist = dr.district;
        const dVotes = Math.max(1, Number(dr.votes ?? dist.votes) || 1);
        const weightPct = (dVotes / uVotesTotal) * 100;
        const tierId = getDistrictDemographicTierId(dist);
        const lastDistPct = lastPartyId ? (dr.simVotes[lastPartyId] || 0) : 0;
        const challDistPct = closest ? (dr.simVotes[closest.partyId] || 0) : 0;
        const proportionalSwapVotes = closest ? Math.round((closest.swapPct / 100) * dVotes) : 0;
        const localConcentratedPct = closest ? (closest.swapVotes / dVotes) * 100 : 0;
        districtImpacts.push({
          id: dist.id,
          name: dist.name,
          provId: unit.provId,
          votes: dVotes,
          weightPct,
          tierId,
          winnerId: dr.winnerId,
          flipped: Boolean(dr.flipped),
          lastDistPct,
          challDistPct,
          localGapPct: challDistPct - lastDistPct,
          proportionalSwapVotes,
          localConcentratedPct,
          swingStudioDelta: dr.swingStudioDelta || 0,
        });
      }
      districtImpacts.sort((a, b) => b.votes - a.votes);
    }

    const battle = {
      unitId: unit.id,
      provId: unit.provId,
      provName,
      plate: unit.plate,
      region: regionName,
      unitName: unit.name,
      shortName: unit.shortName || unit.name,
      isMultiRegionUnit: Boolean(unit.isMultiRegionUnit),
      mv: unit.mv,
      votes: uVotesTotal,
      lastEntId: lastWinnerEnt ? lastWinnerEnt.id : null,
      lastEntType: lastWinnerEnt ? lastWinnerEnt.type : null,
      lastEntName: lastWinnerEnt ? lastWinnerEnt.name : '—',
      lastEntShort: lastWinnerEnt ? (lastWinnerEnt.short || lastWinnerEnt.name) : '—',
      lastEntColor: lastWinnerEnt ? lastWinnerEnt.color : '#64748B',
      lastPartyId,
      lastActualMpPartyId: lastResolved.partyId,
      lastJointListName: lastResolved.jointListName,
      lastEntSeats,
      lastEntVotePct,
      lastQuotient,
      closest,
      challengers: challengers.slice(0, 4),
      allChallengers: challengers,
      swapPct: closest ? closest.swapPct : Infinity,
      swapVotes: closest ? closest.swapVotes : Infinity,
      gainPct: closest ? closest.gainPct : Infinity,
      gainVotes: closest ? closest.gainVotes : Infinity,
      districtImpacts,
      districtCount: districtImpacts.length,
    };
    battles.push(battle);

    if (!byProvince[unit.provId]) {
      byProvince[unit.provId] = {
        provId: unit.provId,
        provName,
        plate: unit.plate,
        region: regionName,
        mv: 0,
        units: [],
        tightestBattle: battle,
      };
    }
    const pb = byProvince[unit.provId];
    pb.mv += unit.mv;
    pb.units.push(battle);
    if (battle.swapPct < pb.tightestBattle.swapPct) {
      pb.tightestBattle = battle;
    }
  }

  const ranked = battles.slice().sort((a, b) => (a.swapPct - b.swapPct) || (a.swapVotes - b.swapVotes));
  const razorThinCount = ranked.filter((b) => b.swapPct < 0.5).length;
  const battlegroundCount = ranked.filter((b) => b.swapPct < 1.5).length;
  const totalDistrictsCovered = battles.reduce((acc, b) => acc + b.districtCount, 0);

  return {
    seatSystem,
    isStage1Note: seatSystem === 'milliBakiye',
    totalUnits: battles.length,
    totalProvinces: Object.keys(byProvince).length,
    totalDistrictsCovered,
    razorThinCount,
    battlegroundCount,
    closestUnit: ranked[0] || null,
    battles,
    ranked,
    byUnitId: Object.fromEntries(battles.map((b) => [b.unitId, b])),
    byProvince,
  };
}

function runSimulationCore(njlPlansInput = null, turnoutSummaryInput = null) {
  const t0 = performance.now();

  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const allPartyIds = activeParties.map((p) => p.id);
  const njlActivePartnerInfo =
    typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo(allPartyIds) : {};
  const njlActivePartnerMap = {};
  for (const [pid, info] of Object.entries(njlActivePartnerInfo)) njlActivePartnerMap[pid] = info.mainPartyId;
  const njlPartnerIds = Object.keys(njlActivePartnerMap);
  const hasNjlActivePartners = njlPartnerIds.length > 0;
  const simParties = hasNjlActivePartners ? activeParties.filter((p) => !njlActivePartnerMap[p.id]) : activeParties;
  const simPartyIds = simParties.map((p) => p.id);

  // Her ilin aktif partilere göre etkin baz oylarını ve seçmen ağırlıklı ulusal etkin bazını hesapla
  // (Taban Birleştirme + Ulusal Ortak Liste ortakları ana partinin bazına entegre edilir)
  const provEffBaseById = {};
  for (const prov of PROVINCES) {
    provEffBaseById[prov.id] = computeEffectiveRegionBase(prov.base, allPartyIds);
  }
  const nationalBaseByParty = computeEffectiveNationalBase(allPartyIds);

  // 1. Yalnızca simülasyona doğrudan katılan aktif partilerin hedef oylarını topla ve normalize et
  const totalTarget = simParties.reduce((acc, p) => acc + Math.max(0, Number(state.targetVotes[p.id]) || 0), 0);
  const normTarget = {};
  for (const p of simParties) {
    const raw = Math.max(0, Number(state.targetVotes[p.id]) || 0);
    normTarget[p.id] = totalTarget > 0 ? (raw / totalTarget) * 100 : (nationalBaseByParty[p.id] || 0);
  }
  for (const pid of njlPartnerIds) normTarget[pid] = 0;

  // 2. Stokastik Dirichlet Ulusal Örnekleme (Ulusal OL ortakları taban birleştirmedeki gibi hariç tutulur)
  const isStochastic = state.uncertaintyNational > 0 || state.uncertaintyProvince > 0 || state.uncertaintyDistrict > 0;
  const rng = createMulberry32(state.simSeed);
  const sampledNational =
    state.uncertaintyNational > 0
      ? sampleDirichletFromKeys(normTarget, simPartyIds, state.uncertaintyNational, rng, true)
      : { ...normTarget };
  for (const pid of njlPartnerIds) sampledNational[pid] = 0;

  // Parti bazında ulusal artış/azalış meta bilgileri
  const partyMeta = {};
  let totalNationalDrop = 0;
  let totalNationalGain = 0;
  for (const p of activeParties) {
    if (njlActivePartnerMap[p.id]) {
      partyMeta[p.id] = { base: 0, target: 0, diff: 0, ratio: 1, gainShare: 0 };
      continue;
    }
    const bVal = nationalBaseByParty[p.id] || 0;
    const diff = sampledNational[p.id] - bVal;
    const ratio = bVal > 1e-9 ? sampledNational[p.id] / bVal : 1;
    if (diff < -1e-9) totalNationalDrop += -diff;
    if (diff > 1e-9) totalNationalGain += diff;
    partyMeta[p.id] = { base: bVal, target: sampledNational[p.id], diff, ratio, gainShare: 0 };
  }
  const natGainDenom = totalNationalGain > 1e-9 ? totalNationalGain : totalNationalDrop;
  if (natGainDenom > 1e-9) {
    for (const p of simParties) {
      if (partyMeta[p.id].diff > 1e-9) {
        partyMeta[p.id].gainShare = partyMeta[p.id].diff / natGainDenom;
      }
    }
  }

  // 3. Oy katmanları: her katman kendi grupları ve geçiş ayarlarıyla deterministik olarak hesaplanır
  const voteLayers = getNormalizedVoteLayers(state.voteLayers).filter((l) => l.share > 0);
  // Oluşturulan partiler varsa grup seviyesi için eklenme öncesi bazlar
  let provEffBasePreById = null;
  if (PROVINCES.some((prov) => prov.basePre)) {
    provEffBasePreById = {};
    for (const prov of PROVINCES) provEffBasePreById[prov.id] = computeEffectiveRegionBase(prov.basePre || prov.base, allPartyIds);
  }
  const layerEnv = {
    activeParties: simParties,
    allPartyIds: simPartyIds,
    provEffBaseById,
    provEffBasePreById,
    nationalBaseByParty,
    sampledNational,
  };
  const layerResults = voteLayers.map((layer) => computeProvinceLayer(layer, layerEnv));
  const singleLayer = layerResults.length === 1 ? layerResults[0] : null;
  const hasMultiMemberVoteGroup = layerResults.some((lr) => lr.hasGroups);

  const ipfApplied = layerResults.some((lr) => lr.swingIpf) || state.ipfEnabled;
  let ipfStage1Iterations = Math.max(0, ...layerResults.map((lr) => lr.ipfStage1Iterations));
  let ipfStage2Iterations = Math.max(0, ...layerResults.map((lr) => lr.ipfStage2Iterations));
  let ipfMaxErrPct = Math.max(0, ...layerResults.map((lr) => lr.ipfMaxErrPct));

  // 4. Katman sonuçlarının ağırlıklı birleşimi (mashup)
  const provMashupMatrix = singleLayer ? singleLayer.matrix : mashupLayerMatrices(PROVINCES, layerResults, 'matrix', simPartyIds);
  const provSoftMatrix = singleLayer ? singleLayer.softMatrix : null;
  const provSharpMatrix = singleLayer ? singleLayer.sharpMatrix : null;
  const provDropPoolByProv = {};
  for (const prov of PROVINCES) {
    provDropPoolByProv[prov.id] = layerResults.reduce((a, lr) => a + lr.share * (lr.dropPoolByProv[prov.id] || 0), 0);
  }

  // 5. Bölge & Demografi Kuralları (Dengeleme Öncesi) -> İl Belirsizliği + IPF -> İlçe Belirsizliği + IPF
  const allianceUnits = buildAllianceUncertaintyUnits(simPartyIds, state.alliances);
  const allDistData = getProvinceDistrictsDataMap();
  const swingRuleMeta = getActiveSimSwingRules(simPartyIds, njlActivePartnerMap);

  // 5A. Eğer Bölge & Demografi kuralları aktifse, önce dengeleme öncesi ilçe sonuçlarını üret,
  //     kuralları bu sonuçlara uygula ve ham il ortalamalarını hesapla (dengeleme hemen ardından yapılır).
  const districtDemos = {};
  let preSwing = null;
  let provMatrixForBalance = provMashupMatrix;

  if (swingRuleMeta.active && allDistData) {
    for (const provKey of Object.keys(allDistData)) {
      const pidNum = Number(provKey);
      const baseProvVotes = provMashupMatrix[pidNum];
      if (!baseProvVotes) continue;
      const dSim = computeDistrictSimulation(
        pidNum,
        baseProvVotes,
        layerResults,
        0,
        state.simSeed,
        simParties,
        allianceUnits,
        allPartyIds
      );
      if (dSim) {
        if (hasNjlActivePartners) {
          for (const pid of njlPartnerIds) {
            dSim.districtWinnersCount[pid] = 0;
            if (dSim.weightedProvinceCheck) dSim.weightedProvinceCheck[pid] = 0;
          }
          for (const d of dSim.districts || []) {
            const dr = dSim.districtResults[d.id];
            if (!dr) continue;
            for (const pid of njlPartnerIds) {
              dr.simVotes[pid] = 0;
              dr.effBase[pid] = 0;
              if (!dr.ranked.some((r) => r.id === pid)) {
                dr.ranked.push({ id: pid, val: 0, base: 0, diff: 0 });
              }
            }
          }
        }
        districtDemos[pidNum] = dSim;
      }
    }

    preSwing = applyRegionalSwingsPreBalance({
      ruleMeta: swingRuleMeta,
      simParties,
      simPartyIds,
      provMashupMatrix,
      districtDemos,
      njlPartnerIds,
    });
    if (preSwing.hasShifts) {
      provMatrixForBalance = preSwing.preBalProvMatrix;
    }
  }
  const swingPreApplied = Boolean(preSwing && preSwing.hasShifts);

  // 5B. İl belirsizliği ve ulusal IPF dengelemesi (Bölge & Demografi kuralları eklendikten sonra)
  let rawProvinceMatrix = provMatrixForBalance;
  if (state.uncertaintyProvince > 0) {
    const unc = applyAllianceUncertainty(
      PROVINCES,
      provMatrixForBalance,
      allianceUnits,
      sampledNational,
      state.uncertaintyProvince,
      rng,
      state.ipfEnabled,
      45,
      0.002
    );
    rawProvinceMatrix = unc.result;
    ipfStage1Iterations = Math.max(ipfStage1Iterations, unc.stage1Iterations);
    ipfStage2Iterations = Math.max(ipfStage2Iterations, unc.stage2Iterations);
    ipfMaxErrPct = Math.max(ipfMaxErrPct, unc.maxErrPct);
  } else if (swingPreApplied && state.ipfEnabled) {
    const swingIpf = applyIPFMatrixForRegions(
      provMatrixForBalance,
      PROVINCES,
      simPartyIds,
      sampledNational,
      null,
      45,
      0.002
    );
    rawProvinceMatrix = swingIpf.result;
    for (const prov of PROVINCES) {
      for (const pid of njlPartnerIds) rawProvinceMatrix[prov.id][pid] = 0;
    }
    ipfStage1Iterations = Math.max(ipfStage1Iterations, swingIpf.iterations);
    ipfMaxErrPct = Math.max(ipfMaxErrPct, swingIpf.maxErrPct);
  }
  const ipfIterations = ipfStage1Iterations + ipfStage2Iterations;

  // İl bazlı kazananlar, sıralama ve ağırlıklı ulusal toplamlar
  const provinceResults = {};
  let provinceWinnersCount = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let baseWinnersCount = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let weightedVoteSums = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let flippedProvinces = [];

  for (const prov of PROVINCES) {
    const simVotes = rawProvinceMatrix[prov.id];
    const softRow = provSoftMatrix ? provSoftMatrix[prov.id] : null;
    const sharpRow = provSharpMatrix ? provSharpMatrix[prov.id] : null;
    const mashupRow = provMashupMatrix[prov.id];
    for (const pid of njlPartnerIds) {
      simVotes[pid] = 0;
      if (mashupRow) mashupRow[pid] = 0;
      if (softRow) softRow[pid] = 0;
      if (sharpRow) sharpRow[pid] = 0;
    }

    for (const p of activeParties) {
      weightedVoteSums[p.id] += ((simVotes[p.id] || 0) / 100) * prov.votes;
    }

    const ranked = sortRankedWithDigerLast(
      activeParties.map((p) => ({
        id: p.id,
        val: simVotes[p.id] || 0,
        base: provEffBaseById[prov.id][p.id] || 0,
        diff: (simVotes[p.id] || 0) - (provEffBaseById[prov.id][p.id] || 0),
      }))
    );

    const baseRanked = sortRankedWithDigerLast(
      activeParties.map((p) => ({
        id: p.id,
        val: provEffBaseById[prov.id][p.id] || 0,
      }))
    );

    const winnerId = pickNonDigerWinner(ranked)?.id;
    const baseWinnerId = pickNonDigerWinner(baseRanked)?.id;
    const flipped = winnerId !== baseWinnerId;

    provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;
    baseWinnersCount[baseWinnerId] = (baseWinnersCount[baseWinnerId] || 0) + 1;
    if (flipped) flippedProvinces.push(prov.id);

    // Katmanların çok partili oy gruplarının il bazlı dökümü (şeffaf kanıt için)
    const voteGroupBreakdown = [];
    for (const lr of layerResults) voteGroupBreakdown.push(...buildLayerProvinceGroupBreakdown(lr, prov.id));

    provinceResults[prov.id] = {
      province: prov,
      effBase: provEffBaseById[prov.id],
      simVotes,
      preSwingSimVotes: swingPreApplied ? preSwing.preProvVotesById[prov.id] : null,
      softVotes: softRow,
      sharpVotes: sharpRow,
      mashupVotes: mashupRow,
      ranked,
      winnerId,
      baseWinnerId,
      flipped,
      seats: null,
      rawSeats: null,
      stage1RawSeats: null,
      stage1Seats: null,
      deductedSeats: null,
      stage3Seats: null,
      lockedPartyId: null,
      gotFirstPlaceGuarantee: false,
      stage1SeatsCount: 0,
      openSeats: 0,
      provQuota: 0,
      mbAbsVotes: null,
      mbRemainderVotes: null,
      mbQuotaProximity: null,
      mbAssignments: [],
      mbDeductionRecords: [],
      provDropPool: provDropPoolByProv[prov.id] || 0,
      allianceBreakdown: [],
      voteGroupBreakdown,
      jointListDetails: [],
      regionalBaseMergeDetails: [],
    };
  }

  let weightedNational = {};
  let totalWeightedSum = Object.values(weightedVoteSums).reduce((a, b) => a + b, 0);
  for (const p of activeParties) {
    weightedNational[p.id] = totalWeightedSum > 0 ? (weightedVoteSums[p.id] / totalWeightedSum) * 100 : 0;
  }

  // 5C. Tüm Türkiye İlçe Simülasyonu (81 İl · 973 İlçe · Dengelenmiş il sonucuna IPF ile uyumlu)
  let nationalDistWinners = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let totalDistrictsCount = 0;
  let totalFlippedDistricts = 0;
  let realDataProvincesCount = 0;
  let placeholderProvincesCount = 0;

  if (allDistData) {
    for (const provKey of Object.keys(allDistData)) {
      const pidNum = Number(provKey);
      const provRes = provinceResults[pidNum];
      if (!provRes) continue;

      let dSim = districtDemos[pidNum] || null;
      if (swingRuleMeta.active && dSim) {
        if (swingPreApplied && preSwing.preBalDistMatrixByProv[pidNum]) {
          rebalanceDistrictSimToProvince(
            dSim,
            preSwing.preBalDistMatrixByProv[pidNum],
            preSwing.preDistVotesByProv[pidNum],
            provRes.simVotes,
            swingRuleMeta.primaryPartyId,
            state.uncertaintyDistrict,
            state.simSeed,
            simParties,
            activeParties,
            allianceUnits,
            simPartyIds,
            njlPartnerIds
          );
        }
      } else {
        dSim = computeDistrictSimulation(
          pidNum,
          provRes.simVotes,
          layerResults,
          state.uncertaintyDistrict,
          state.simSeed,
          simParties,
          allianceUnits,
          allPartyIds
        );
        if (dSim && hasNjlActivePartners) {
          for (const pid of njlPartnerIds) {
            dSim.districtWinnersCount[pid] = 0;
            if (dSim.weightedProvinceCheck) dSim.weightedProvinceCheck[pid] = 0;
          }
          for (const d of dSim.districts || []) {
            const dr = dSim.districtResults[d.id];
            if (!dr) continue;
            for (const pid of njlPartnerIds) {
              dr.simVotes[pid] = 0;
              dr.effBase[pid] = 0;
              if (!dr.ranked.some((r) => r.id === pid)) {
                dr.ranked.push({ id: pid, val: 0, base: 0, diff: 0 });
              }
            }
            sortRankedWithDigerLast(dr.ranked);
          }
        }
      }

      if (dSim) {
        districtDemos[pidNum] = dSim;
        totalDistrictsCount += dSim.districts.length;
        totalFlippedDistricts += dSim.flippedDistricts.length;
        if (dSim.isPlaceholder) placeholderProvincesCount += 1;
        else realDataProvincesCount += 1;
        for (const p of PARTIES) {
          nationalDistWinners[p.id] += dSim.districtWinnersCount[p.id] || 0;
        }
      }
    }
  }

  const swingStudioSummary = buildSwingStudioSummary({
    ruleMeta: swingRuleMeta,
    preSwing,
    districtDemos,
    weightedNational,
    turnoutSummary: turnoutSummaryInput,
  });

  const nationalJointPlans = njlPlansInput || computeNationalJointListPlans();

  // 6. 87 Seçim Çevresi (İstanbul 3, Ankara 3, İzmir 2, Bursa 2 + 77 İl), Baraj ve Vekil Hesabı
  const constituencies = buildElectoralConstituencies(provinceResults, districtDemos, false);

  // 6B. Bölgesel Taban Birleştirme & Bölgesel Ortak Liste:
  //     Sadece seçilen bölgelerde, normal uyumlanmış simülasyon sonrasında o bölgenin illerinde,
  //     seçim çevrelerinde ve ilçelerinde oylar ana parti nezdinde birleştirilir (ülke geneli ve diğer
  //     bölgeler sonradan yeniden uyumlanmaz). Bölgesel Taban Birleştirme kontenjan dağıtmaz.
  const regionalJointMap = buildRegionalJointListMap(allPartyIds, constituencies);
  const regionalBaseMergeMap = buildRegionalBaseMergeMap(allPartyIds, constituencies, regionalJointMap);
  const applyRegionalMergeToVoteObj = (obj, rj) => {
    if (!obj || !rj) return 0;
    const mergedPct = rj.members.reduce((acc, m) => acc + (obj[m] || 0), 0);
    for (const m of rj.members) obj[m] = 0;
    obj[rj.mainPartyId] = mergedPct;
    return mergedPct;
  };

  for (const unit of constituencies) {
    const rbmList = regionalBaseMergeMap[unit.id] || [];
    const rj = regionalJointMap[unit.id];
    if (rbmList.length > 0 || rj) {
      const pRes = provinceResults[unit.provId];
      if (pRes && !pRes.preRegionalSimVotes) {
        pRes.preRegionalSimVotes = { ...pRes.simVotes };
      }
    }
    if (rbmList.length > 0) {
      unit.regionalBaseMerges = rbmList.map((rbm) => {
        const mergedPct = applyRegionalMergeToVoteObj(unit.simVotes, rbm);
        return { ...rbm, mergedPct };
      });
    } else {
      unit.regionalBaseMerges = [];
    }
    if (rj) {
      const mergedPct = applyRegionalMergeToVoteObj(unit.simVotes, rj);
      unit.seatSimVotes = { ...unit.simVotes };
      unit.regionalJointInfo = { ...rj, mergedPct };
    } else {
      unit.seatSimVotes = { ...unit.simVotes };
      unit.regionalJointInfo = null;
    }
  }

  if (Object.keys(regionalJointMap).length > 0 || Object.keys(regionalBaseMergeMap).length > 0) {
    const rjUnitsByProvId = {};
    for (const unit of constituencies) {
      if (!rjUnitsByProvId[unit.provId]) rjUnitsByProvId[unit.provId] = [];
      rjUnitsByProvId[unit.provId].push(unit);
    }

    for (const prov of PROVINCES) {
      const pUnits = rjUnitsByProvId[prov.id] || [];
      if (!pUnits.some((u) => Boolean(regionalJointMap[u.id]) || (regionalBaseMergeMap[u.id] && regionalBaseMergeMap[u.id].length > 0))) continue;

      const res = provinceResults[prov.id];
      const dSim = districtDemos[prov.id];
      const isSingleProvUnit = pUnits.length === 1 && !pUnits[0].isMultiRegionUnit;

      // İlçeler: birleştirme yapılan seçim bölgesine düşen tüm ilçelerde oyları ana partide birleştir
      if (dSim && dSim.districtResults) {
        const rbmByDistId = {};
        const rjByDistId = {};
        if (isSingleProvUnit) {
          const singleRbm = regionalBaseMergeMap[pUnits[0].id] || [];
          const singleRj = regionalJointMap[pUnits[0].id];
          for (const d of dSim.districts || []) {
            if (singleRbm.length > 0) rbmByDistId[d.id] = singleRbm;
            if (singleRj) rjByDistId[d.id] = singleRj;
          }
        } else {
          for (const u of pUnits) {
            const uRbm = regionalBaseMergeMap[u.id] || [];
            const uRj = regionalJointMap[u.id];
            for (const did of u.districtIds || []) {
              if (uRbm.length > 0) rbmByDistId[did] = uRbm;
              if (uRj) rjByDistId[did] = uRj;
            }
          }
        }

        dSim.districtWinnersCount = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
        dSim.flippedDistricts = [];
        const distWeightedSums = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
        let distTotalVotes = 0;

        for (const d of dSim.districts || []) {
          const dr = dSim.districtResults[d.id];
          if (!dr) continue;
          const drRbms = rbmByDistId[d.id] || [];
          const drRj = rjByDistId[d.id];
          if (drRbms.length > 0 || drRj) {
            if (!dr.preRegionalSimVotes) dr.preRegionalSimVotes = { ...dr.simVotes };
            for (const rbm of drRbms) applyRegionalMergeToVoteObj(dr.simVotes, rbm);
            if (drRj) applyRegionalMergeToVoteObj(dr.simVotes, drRj);
            dr.ranked = sortRankedWithDigerLast(
              activeParties.map((p) => ({
                id: p.id,
                val: dr.simVotes[p.id] || 0,
                base: dr.effBase[p.id] || 0,
                diff: (dr.simVotes[p.id] || 0) - (dr.effBase[p.id] || 0),
              }))
            );
            dr.winnerId = pickNonDigerWinner(dr.ranked)?.id;
            dr.flipped = dr.winnerId !== dr.baseWinnerId;
          }
          dSim.districtWinnersCount[dr.winnerId] = (dSim.districtWinnersCount[dr.winnerId] || 0) + 1;
          if (dr.flipped) dSim.flippedDistricts.push(d.id);
          distTotalVotes += d.votes;
          for (const p of activeParties) {
            distWeightedSums[p.id] += ((dr.simVotes[p.id] || 0) / 100) * d.votes;
          }
        }
        if (dSim.weightedProvinceCheck && distTotalVotes > 0) {
          for (const p of activeParties) {
            dSim.weightedProvinceCheck[p.id] = (distWeightedSums[p.id] / distTotalVotes) * 100;
          }
        }
      }

      // İl sonucu: tek bölgeli ilde doğrudan birleştir; çok bölgeli ilde bölgelerden seçmen ağırlıklı topla
      if (res) {
        if (isSingleProvUnit) {
          const singleRbms = regionalBaseMergeMap[pUnits[0].id] || [];
          const singleRj = regionalJointMap[pUnits[0].id];
          for (const rbm of singleRbms) {
            applyRegionalMergeToVoteObj(res.simVotes, rbm);
            applyRegionalMergeToVoteObj(res.softVotes, rbm);
            applyRegionalMergeToVoteObj(res.sharpVotes, rbm);
            applyRegionalMergeToVoteObj(res.mashupVotes, rbm);
          }
          if (singleRj) {
            applyRegionalMergeToVoteObj(res.simVotes, singleRj);
            applyRegionalMergeToVoteObj(res.softVotes, singleRj);
            applyRegionalMergeToVoteObj(res.sharpVotes, singleRj);
            applyRegionalMergeToVoteObj(res.mashupVotes, singleRj);
          }
        } else {
          const sums = Object.fromEntries(activeParties.map((p) => [p.id, 0]));
          let sumU = 0;
          for (const u of pUnits) {
            const w = Math.max(0, Number(u.votes) || 0);
            sumU += w;
            for (const p of activeParties) {
              sums[p.id] += ((u.simVotes[p.id] || 0) / 100) * w;
            }
          }
          if (sumU > 1e-9) {
            for (const p of activeParties) {
              res.simVotes[p.id] = (sums[p.id] / sumU) * 100;
            }
          }
        }
        res.ranked = sortRankedWithDigerLast(
          activeParties.map((p) => ({
            id: p.id,
            val: res.simVotes[p.id] || 0,
            base: res.effBase[p.id] || 0,
            diff: (res.simVotes[p.id] || 0) - (res.effBase[p.id] || 0),
          }))
        );
        res.winnerId = pickNonDigerWinner(res.ranked)?.id;
        res.flipped = res.winnerId !== res.baseWinnerId;
      }
    }

    provinceWinnersCount = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    flippedProvinces = [];
    for (const prov of PROVINCES) {
      const r = provinceResults[prov.id];
      if (!r) continue;
      provinceWinnersCount[r.winnerId] = (provinceWinnersCount[r.winnerId] || 0) + 1;
      if (r.flipped) flippedProvinces.push(prov.id);
    }

    nationalDistWinners = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    totalFlippedDistricts = 0;
    for (const dSim of Object.values(districtDemos)) {
      if (!dSim) continue;
      totalFlippedDistricts += dSim.flippedDistricts ? dSim.flippedDistricts.length : 0;
      for (const p of PARTIES) {
        nationalDistWinners[p.id] += dSim.districtWinnersCount?.[p.id] || 0;
      }
    }
  }

  const districtSummary = {
    totalDistricts: totalDistrictsCount,
    flippedDistrictsTotal: totalFlippedDistricts,
    winnersCount: nationalDistWinners,
    realDataProvinces: realDataProvincesCount,
    placeholderProvinces: placeholderProvincesCount,
  };

  // 6B sonrası fiili ülke geneli oy oranları (baraj ve ittifak barajı hesabı bu fiili sonuç üzerinden yapılır)
  const seatWeightedSums = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let totalSeatWeightedVotes = 0;
  for (const unit of constituencies) {
    const w = Math.max(0, Number(unit.votes) || 0);
    totalSeatWeightedVotes += w;
    const uVotes = unit.seatSimVotes || unit.simVotes;
    for (const p of activeParties) {
      seatWeightedSums[p.id] += ((uVotes[p.id] || 0) / 100) * w;
    }
  }
  const seatWeightedNational = {};
  for (const p of activeParties) {
    seatWeightedNational[p.id] = totalSeatWeightedVotes > 0 ? (seatWeightedSums[p.id] / totalSeatWeightedVotes) * 100 : 0;
  }

  // İttifak & baraj birimleri (fiili sonuç üzerinden hesaplanır; Ulusal Ortak Liste ile ana partiye entegre edilen ortaklar ayrı kalmaz)
  const entityCtx = buildElectionEntities(
    seatWeightedNational,
    state.thresholdEnabled,
    state.alliances,
    state.allianceMode
  );
  const activePool = entityCtx.eligibleIds.filter((pid) => !njlActivePartnerMap[pid]);
  const entities = entityCtx.entities
    .map((e) => {
      if (e.type === 'alliance') {
        const mems = e.members.filter((m) => !njlActivePartnerMap[m]);
        if (mems.length === 0) return null;
        if (mems.length === 1) {
          const singlePid = mems[0];
          const pMeta = PARTY_MAP[singlePid];
          return {
            id: singlePid,
            type: 'party',
            name: pMeta?.name || e.name,
            short: pMeta?.short || e.short || singlePid,
            color: pMeta?.color || e.color,
            members: [singlePid],
          };
        }
        return { ...e, members: mems };
      }
      return njlActivePartnerMap[e.id] ? null : e;
    })
    .filter(Boolean);
  const hasMultiMemberAlliance = entities.some((e) => e.type === 'alliance' && e.members.length > 1);

  let seatsTotal = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let rawSeatsTotal = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let nationalTargetSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let stage1RawSeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let stage1SeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let deductedSeatsByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let deductedTotalSeats = 0;
  let nationalRemainderSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let overhangByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let overhangCutByParty = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
  let totalOverhang = 0;
  let stage1TotalSeats = 600;
  let nationalRemainderPool = 0;
  let nationalQuota = 0;
  let mbAllAssignments = [];
  let mbDeductions = [];
  let mbAvgProximityPct = 0;
  let mbAvgPartyProximityPct = 0;

  const unitOutputs = {};

  if (state.seatSystem === 'milliBakiye') {
    const mb = computeMilliBakiye(
      constituencies,
      (unit) => unit.seatSimVotes || unit.simVotes,
      activePool,
      entities
    );
    nationalTargetSeats = mb.nationalTargetSeats;
    stage1RawSeatsByParty = mb.stage1RawSeatsByParty;
    deductedSeatsByParty = mb.deductedSeatsByParty;
    deductedTotalSeats = mb.deductedTotalSeats;
    overhangByParty = mb.overhangByParty;
    overhangCutByParty = mb.overhangCutByParty;
    totalOverhang = mb.totalOverhang;
    stage1TotalSeats = mb.stage1TotalSeats;
    nationalRemainderPool = mb.nationalRemainderPool;
    nationalQuota = mb.nationalQuota;
    mbAllAssignments = mb.allAssignments;
    mbDeductions = mb.mbDeductions;
    mbAvgProximityPct = mb.avgProximityPct;
    mbAvgPartyProximityPct = mb.avgPartyProximityPct;

    for (const unit of constituencies) {
      unitOutputs[unit.id] = mb.byProvince[unit.id];
    }
  } else {
    for (const unit of constituencies) {
      const { seats: unitSeats, allianceBreakdown } = computeDHondtWithAlliances(
        unit.seatSimVotes || unit.simVotes,
        unit.mv,
        activePool,
        entities
      );
      unitOutputs[unit.id] = {
        seats: unitSeats,
        stage1RawSeats: { ...unitSeats },
        stage1Seats: { ...unitSeats },
        deductedSeats: Object.fromEntries(PARTIES.map((p) => [p.id, 0])),
        stage3Seats: Object.fromEntries(PARTIES.map((p) => [p.id, 0])),
        lockedPartyId: null,
        gotFirstPlaceGuarantee: false,
        assignedCount: unit.mv,
        openSeats: 0,
        quota: 0,
        absVotes: null,
        remainderVotes: null,
        quotaProximity: null,
        mbAssignments: [],
        mbDeductionRecords: [],
        allianceBreakdown: allianceBreakdown || [],
      };
      for (const pid of Object.keys(unitSeats)) {
        stage1RawSeatsByParty[pid] += unitSeats[pid];
      }
    }
  }

  // 6D. Ortak Liste Koltuk Dağıtımı (Ulusal + Bölgesel liste sırasına göre koltukları üyelere paylaştır)
  const njlPlansByMainPid = {};
  for (const plan of Object.values(nationalJointPlans)) {
    if (plan && plan.mainPartyId) njlPlansByMainPid[plan.mainPartyId] = plan;
  }
  const jointListElectedSummary = {}; // listId -> { id, name, kind, mainPartyId, totalWon, electedByParty }

  for (const unit of constituencies) {
    const uOut = unitOutputs[unit.id];
    uOut.rawSeats = { ...uOut.seats };
    for (const p of PARTIES) rawSeatsTotal[p.id] += uOut.rawSeats[p.id] || 0;
    uOut.jointListDetails = [];
    uOut.regionalBaseMergeDetails = [];

    // Bu seçim çevresinde aktif olabilecek ortak listeler (bölgesel liste o ana partide ulusalın önüne geçer veya farklı partilerse ikisi de çalışır)
    const activeListsInUnit = [];
    if (unit.regionalJointInfo) {
      const rj = unit.regionalJointInfo;
      activeListsInUnit.push({
        listId: rj.listId,
        listName: rj.listName,
        kind: 'regional',
        mainPartyId: rj.mainPartyId,
        members: rj.members,
        mergedPct: rj.mergedPct,
        slots: rj.slots,
        quotas: rj.quotas,
      });
    }
    for (const plan of Object.values(nationalJointPlans)) {
      if (unit.regionalJointInfo && unit.regionalJointInfo.mainPartyId === plan.mainPartyId) continue;
      const uPlan = plan.byUnit[unit.id];
      if (!uPlan) continue;
      activeListsInUnit.push({
        listId: plan.id,
        listName: plan.name,
        kind: 'national',
        mainPartyId: plan.mainPartyId,
        members: plan.memberIds,
        mergedPct: (unit.seatSimVotes || unit.simVotes)[plan.mainPartyId] || 0,
        slots: uPlan.slots,
        quota: uPlan.quota,
        directSeats: uPlan.directSeats,
        remainderSeats: uPlan.remainderSeats,
      });
    }

    for (const jl of activeListsInUnit) {
      const mainPid = jl.mainPartyId;
      const wonTotal = uOut.seats[mainPid] || 0;
      const wonDirect = uOut.stage1Seats ? (uOut.stage1Seats[mainPid] || 0) : wonTotal;
      const wonMB = uOut.stage3Seats ? (uOut.stage3Seats[mainPid] || 0) : 0;

      const slotsWithStatus = jl.slots.map((s, idx) => ({
        ...s,
        slotNo: idx + 1,
        elected: idx < wonTotal,
        seatKind: idx < wonTotal ? (idx < wonDirect ? 'direct' : 'mb') : null,
      }));
      const electedByParty = {};

      if (wonTotal > 0) {
        uOut.seats[mainPid] = 0;
        if (uOut.stage1Seats) uOut.stage1Seats[mainPid] = 0;
        if (uOut.stage3Seats) uOut.stage3Seats[mainPid] = 0;

        for (let idx = 0; idx < wonTotal && idx < slotsWithStatus.length; idx++) {
          const slotPid = slotsWithStatus[idx].partyId;
          uOut.seats[slotPid] = (uOut.seats[slotPid] || 0) + 1;
          electedByParty[slotPid] = (electedByParty[slotPid] || 0) + 1;
          if (idx < wonDirect) {
            if (uOut.stage1Seats) uOut.stage1Seats[slotPid] = (uOut.stage1Seats[slotPid] || 0) + 1;
          } else if (uOut.stage3Seats) {
            uOut.stage3Seats[slotPid] = (uOut.stage3Seats[slotPid] || 0) + 1;
          }
        }
      }

      const detail = {
        listId: jl.listId,
        listName: jl.listName,
        kind: jl.kind,
        unitId: unit.id,
        unitName: unit.name,
        mainPartyId: mainPid,
        members: jl.members,
        wonTotal,
        wonDirect,
        wonMB,
        mergedPct: jl.mergedPct,
        quota: jl.quota ?? null,
        slots: slotsWithStatus,
        electedByParty,
      };
      uOut.jointListDetails.push(detail);

      if (!jointListElectedSummary[jl.listId]) {
        jointListElectedSummary[jl.listId] = {
          id: jl.listId,
          name: jl.listName,
          kind: jl.kind,
          mainPartyId: mainPid,
          members: jl.members,
          totalWon: 0,
          electedByParty: Object.fromEntries(jl.members.map((m) => [m, 0])),
        };
      }
      const sumObj = jointListElectedSummary[jl.listId];
      sumObj.totalWon += wonTotal;
      for (const [spid, cnt] of Object.entries(electedByParty)) {
        sumObj.electedByParty[spid] = (sumObj.electedByParty[spid] || 0) + cnt;
      }
    }

    for (const rbm of unit.regionalBaseMerges || []) {
      uOut.regionalBaseMergeDetails.push({
        listId: rbm.listId,
        listName: rbm.listName,
        unitId: unit.id,
        unitName: unit.name,
        mainPartyId: rbm.mainPartyId,
        members: rbm.members,
        mergedPct: rbm.mergedPct,
        wonTotal: (uOut.rawSeats ? uOut.rawSeats[rbm.mainPartyId] : uOut.seats[rbm.mainPartyId]) || 0,
      });
    }

    for (const p of PARTIES) {
      seatsTotal[p.id] += uOut.seats[p.id] || 0;
      stage1SeatsByParty[p.id] += uOut.stage1Seats ? (uOut.stage1Seats[p.id] || 0) : (uOut.seats[p.id] || 0);
      nationalRemainderSeats[p.id] += uOut.stage3Seats ? (uOut.stage3Seats[p.id] || 0) : 0;
    }
  }

  // Seçim çevresi sonuçlarını 81 ile yerleştir (çoklu bölgeli 4 ilde bölgeleri topla + res.regions doldur)
  const unitsByProvId = {};
  for (const unit of constituencies) {
    if (!unitsByProvId[unit.provId]) unitsByProvId[unit.provId] = [];
    unitsByProvId[unit.provId].push(unit);
  }

  const regionsById = {};

  for (const prov of PROVINCES) {
    const res = provinceResults[prov.id];
    const pUnits = unitsByProvId[prov.id] || [];

    if (pUnits.length === 1 && !pUnits[0].isMultiRegionUnit) {
      const uOut = unitOutputs[pUnits[0].id];
      res.regions = null;
      res.regionById = null;
      res.seats = uOut.seats;
      res.rawSeats = uOut.rawSeats;
      res.stage1RawSeats = uOut.stage1RawSeats;
      res.stage1Seats = uOut.stage1Seats;
      res.deductedSeats = uOut.deductedSeats;
      res.stage3Seats = uOut.stage3Seats;
      res.lockedPartyId = uOut.lockedPartyId;
      res.gotFirstPlaceGuarantee = uOut.gotFirstPlaceGuarantee;
      res.stage1SeatsCount = uOut.assignedCount;
      res.openSeats = uOut.openSeats;
      res.provQuota = uOut.quota;
      res.mbAbsVotes = uOut.absVotes;
      res.mbRemainderVotes = uOut.remainderVotes;
      res.mbQuotaProximity = uOut.quotaProximity;
      res.mbAssignments = uOut.mbAssignments;
      res.mbDeductionRecords = uOut.mbDeductionRecords;
      res.allianceBreakdown = uOut.allianceBreakdown || [];
      res.jointListDetails = uOut.jointListDetails || [];
      res.regionalBaseMergeDetails = uOut.regionalBaseMergeDetails || [];
      res.regionalJointInfo = pUnits[0].regionalJointInfo || null;
      res.seatSimVotes = pUnits[0].seatSimVotes || pUnits[0].simVotes;
      if (Array.isArray(res.ranked)) {
        const presentInRanked = new Set(res.ranked.map((x) => x.id));
        const extraPassive = PARTIES.filter((p) => !presentInRanked.has(p.id) && (uOut.seats[p.id] || 0) > 0).map((p) => ({
          id: p.id,
          val: 0,
          base: 0,
          diff: 0,
        }));
        if (extraPassive.length > 0) {
          res.ranked = sortRankedWithDigerLast([...res.ranked, ...extraPassive]);
        }
      }
    } else {
      // Çoklu seçim bölgeli il (İstanbul, Ankara, İzmir, Bursa)
      const aggSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      const aggRawSeats = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      const aggS1Raw = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      const aggS1 = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      const aggDed = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      const aggS3 = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
      let aggS1Count = 0;
      let aggOpen = 0;
      const aggMbAssign = [];
      const aggMbDed = [];
      const regBreakdowns = [];
      const aggJlDetails = [];
      const aggRbmDetails = [];
      const regionList = [];

      for (const unit of pUnits) {
        const uOut = unitOutputs[unit.id];
        const regRanked = sortRankedWithDigerLast(
          activeParties.map((p) => ({
            id: p.id,
            val: unit.simVotes[p.id] || 0,
            base: unit.baseVotes[p.id] || 0,
            diff: (unit.simVotes[p.id] || 0) - (unit.baseVotes[p.id] || 0),
          }))
        );

        const regBaseRanked = sortRankedWithDigerLast(
          activeParties.map((p) => ({
            id: p.id,
            val: unit.baseVotes[p.id] || 0,
          }))
        );

        const regWinnerId = pickNonDigerWinner(regRanked)?.id;
        const regBaseWinnerId = pickNonDigerWinner(regBaseRanked)?.id;
        const presentRegIds = new Set(regRanked.map((x) => x.id));
        const extraRegPassive = PARTIES.filter((p) => !presentRegIds.has(p.id) && (uOut.seats[p.id] || 0) > 0).map((p) => ({
          id: p.id,
          val: 0,
          base: 0,
          diff: 0,
        }));
        const regRankedFull = extraRegPassive.length > 0 ? sortRankedWithDigerLast([...regRanked, ...extraRegPassive]) : regRanked;

        const regObj = {
          id: unit.regionId,
          provId: prov.id,
          regionNo: unit.regionNo,
          name: unit.name,
          shortName: unit.shortName,
          mv: unit.mv,
          votes: unit.votes,
          districtIds: unit.districtIds,
          simVotes: unit.simVotes,
          seatSimVotes: unit.seatSimVotes || unit.simVotes,
          baseVotes: unit.baseVotes,
          ranked: regRankedFull,
          winnerId: regWinnerId,
          baseWinnerId: regBaseWinnerId,
          flipped: regWinnerId !== regBaseWinnerId,
          seats: uOut.seats,
          rawSeats: uOut.rawSeats,
          stage1RawSeats: uOut.stage1RawSeats,
          stage1Seats: uOut.stage1Seats,
          deductedSeats: uOut.deductedSeats,
          stage3Seats: uOut.stage3Seats,
          lockedPartyId: uOut.lockedPartyId,
          gotFirstPlaceGuarantee: uOut.gotFirstPlaceGuarantee,
          stage1SeatsCount: uOut.assignedCount,
          openSeats: uOut.openSeats,
          provQuota: uOut.quota,
          mbAbsVotes: uOut.absVotes,
          mbRemainderVotes: uOut.remainderVotes,
          mbQuotaProximity: uOut.quotaProximity,
          mbAssignments: uOut.mbAssignments || [],
          mbDeductionRecords: uOut.mbDeductionRecords || [],
          allianceBreakdown: uOut.allianceBreakdown || [],
          jointListDetails: uOut.jointListDetails || [],
          regionalBaseMergeDetails: uOut.regionalBaseMergeDetails || [],
          regionalJointInfo: unit.regionalJointInfo || null,
        };

        regionList.push(regObj);
        regionsById[regObj.id] = regObj;

        for (const p of PARTIES) {
          aggSeats[p.id] += uOut.seats[p.id] || 0;
          aggRawSeats[p.id] += (uOut.rawSeats || uOut.seats)[p.id] || 0;
          aggS1Raw[p.id] += uOut.stage1RawSeats[p.id] || 0;
          aggS1[p.id] += uOut.stage1Seats[p.id] || 0;
          aggDed[p.id] += uOut.deductedSeats[p.id] || 0;
          aggS3[p.id] += uOut.stage3Seats[p.id] || 0;
        }
        aggS1Count += uOut.assignedCount || 0;
        aggOpen += uOut.openSeats || 0;
        if (uOut.mbAssignments) aggMbAssign.push(...uOut.mbAssignments);
        if (uOut.mbDeductionRecords) aggMbDed.push(...uOut.mbDeductionRecords);
        if (uOut.jointListDetails) aggJlDetails.push(...uOut.jointListDetails);
        if (uOut.regionalBaseMergeDetails) aggRbmDetails.push(...uOut.regionalBaseMergeDetails);
        regBreakdowns.push(uOut.allianceBreakdown || []);
      }

      const combinedAlliance = aggregateAllianceBreakdowns(regBreakdowns);
      for (const ab of combinedAlliance) {
        ab.votePct = ab.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
      }

      res.regions = regionList;
      res.regionById = Object.fromEntries(regionList.map((r) => [r.id, r]));
      res.seats = aggSeats;
      res.rawSeats = aggRawSeats;
      res.stage1RawSeats = aggS1Raw;
      res.stage1Seats = aggS1;
      res.deductedSeats = aggDed;
      res.stage3Seats = aggS3;
      res.lockedPartyId = null;
      res.gotFirstPlaceGuarantee = regionList.some((r) => r.gotFirstPlaceGuarantee);
      res.stage1SeatsCount = aggS1Count;
      res.openSeats = aggOpen;
      res.provQuota = 0;
      res.mbAbsVotes = null;
      res.mbRemainderVotes = null;
      res.mbQuotaProximity = null;
      res.mbAssignments = aggMbAssign;
      res.mbDeductionRecords = aggMbDed;
      res.allianceBreakdown = combinedAlliance;
      res.jointListDetails = aggJlDetails;
      res.regionalBaseMergeDetails = aggRbmDetails;
      if (Array.isArray(res.ranked)) {
        const presentInRanked = new Set(res.ranked.map((x) => x.id));
        const extraPassive = PARTIES.filter((p) => !presentInRanked.has(p.id) && (aggSeats[p.id] || 0) > 0).map((p) => ({
          id: p.id,
          val: 0,
          base: 0,
          diff: 0,
        }));
        if (extraPassive.length > 0) {
          res.ranked = sortRankedWithDigerLast([...res.ranked, ...extraPassive]);
        }
      }
    }
  }

  // Aktif ittifakların toplam ulusal oy ve sandalye özetleri
  const allianceStats = entityCtx.validAlliances.map((all) => {
    const totalSeats = all.members.reduce((acc, m) => acc + (seatsTotal[m] || 0), 0);
    return {
      ...all,
      totalSeats,
    };
  });

  // Katmanların oy dağıtım gruplarının ulusal özetleri
  const voteGroupStats = [];
  for (const lr of layerResults) {
    const ctx = lr.voteGroupCtx;
    for (const g of ctx.customGroups) {
      voteGroupStats.push({
        ...g,
        layerId: lr.layerId,
        layerName: lr.layerName,
        layerShare: lr.share,
        inactIds: ctx.inactiveBaseIds || [],
        inactFrac: ctx.inactiveBaseFrac || null,
        glInactIds: ctx.groupLevelInactiveIds || null,
        glInactFrac: ctx.groupLevelInactiveFrac || null,
        simTotalPct: g.members.reduce((acc, m) => {
          const u = ctx.unitMap && ctx.unitMap[m];
          if (u) return acc + (weightedNational[u.pid] || 0) * u.share;
          return acc + (weightedNational[m] !== undefined ? weightedNational[m] || 0 : ctx.targetNational[m] || 0);
        }, 0),
      });
    }
  }
  const layerSummary = layerResults.map((lr) => ({
    id: lr.layerId,
    name: lr.layerName,
    share: lr.share,
    swingSharpPct: lr.swingSharpPct,
    swingSoftPct: lr.swingSoftPct,
    swingSharpGroupPct: lr.swingSharpGroupPct,
    swingSoftGroupPct: lr.swingSoftGroupPct,
    swingSharpClusterPct: lr.swingSharpClusterPct,
    swingSharpSectionPct: lr.swingSharpSectionPct,
    hasClusters: lr.hasClusters,
    hasSections: lr.hasSections,
    chainUnits: lr.chainUnits || null,
    chainFlows: lr.chainFlows || null,
    hasGroups: lr.hasGroups,
    groupCount: lr.voteGroupCtx.customGroups.length,
  }));
  const voteGroupInactiveBaseIds = [...new Set(layerResults.flatMap((lr) => lr.voteGroupCtx.inactiveBaseIds || []))];
  const swingRef = layerResults[0];

  // 6E. 87 Seçim Çevresi En Yakın D'Hondt Vekil Yarışları & Oy Çevirme Marjları (81 İl · 973 İlçe)
  const seatBattles = computeDHondtSeatBattles({
    constituencies,
    unitOutputs,
    entities,
    provinceResults,
    districtDemos,
    seatSystem: state.seatSystem,
  });

  const elapsedMs = performance.now() - t0;

  return {
    districtDemos,
    districtSummary,
    activePartyIds: allPartyIds,
    effectiveNationalBase: nationalBaseByParty,
    constituenciesCount: constituencies.length,
    regionsById,
    swingSoftPct: swingRef.swingSoftPct,
    swingSharpPct: swingRef.swingSharpPct,
    swingSoftGroupPct: swingRef.swingSoftGroupPct,
    swingSharpGroupPct: swingRef.swingSharpGroupPct,
    voteLayers: layerSummary,
    allianceUncertaintyUnits: allianceUnits,
    totalTarget,
    normTarget,
    totalWeightedVotes: totalWeightedSum,
    totalNationalDrop,
    totalNationalGain,
    partyMeta,
    isStochastic,
    sampledNational,
    ipfApplied,
    ipfIterations,
    ipfStage1Iterations,
    ipfStage2Iterations,
    ipfMaxErrPct,
    elapsedMs,
    provinceResults,
    provinceWinnersCount,
    baseWinnersCount,
    flippedProvinces,
    weightedNational,
    seatWeightedNational,
    seatSystem: state.seatSystem,
    allianceMode: state.allianceMode,
    allianceStats,
    hasMultiMemberAlliance,
    memberToAlliance: entityCtx.memberToAlliance,
    voteGroupStats,
    hasMultiMemberVoteGroup,
    voteGroupInactiveBaseIds,
    seatsTotal,
    rawSeatsTotal,
    nationalTargetSeats,
    stage1RawSeatsByParty,
    stage1SeatsByParty,
    deductedSeatsByParty,
    deductedTotalSeats,
    nationalRemainderSeats,
    overhangByParty,
    overhangCutByParty,
    totalOverhang,
    stage1TotalSeats,
    nationalRemainderPool,
    nationalQuota,
    mbAllAssignments,
    mbDeductions,
    mbAvgProximityPct,
    mbAvgPartyProximityPct,
    eligibleParties: activePool,
    thresholdIgnored: Boolean(entityCtx.thresholdIgnored),
    nationalJointPlans,
    njlActivePartnerMap,
    njlActivePartnerInfo,
    regionalJointMap,
    regionalBaseMergeMap,
    jointListElectedSummary,
    swingStudioSummary,
    seatBattles,
  };
}
