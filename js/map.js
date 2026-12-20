'use strict';

/*************************************************************************
 * 7. TÜRKİYE HARİTASI MOTORU (81 İL, SEÇİLİ İL İLÇELERİ & 973 İLÇE SVG + ZOOM)
 *************************************************************************/
const mapRuntime = {
  viewBox: typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660',
  svg: null,
  zoomBehavior: null,
  rootG: null,
  provincesG: null,
  regionsMergedG: null,
  focusedDistrictsG: null,
  focusedDistrictLabelsG: null,
  nationalDistrictsG: null,
  nationalBordersG: null,
  dotsG: null,
  labelsG: null,
  centroids: {}, // provId -> [x, y]
  regionCentroids: {}, // regionName -> [x, y]
  focusedProvId: null,
  nationalDistrictsBuilt: false,
  initialized: false,
};

// Türkçe karakter normalize yardımcısı (Tablo araması ve eşleştirmeler için)
function normalizeTrName(str) {
  return String(str || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/â/g, 'a')
    .replace(/[^a-z0-9]/g, '');
}

/*************************************************************************
 * 7B. TEK PARTİ OY DAĞILIMI (CHOROPLETH) RENK SKALASI VE İSTATİSTİKLERİ
 *************************************************************************/
function buildPartyColorScale(partyColor, minVal, maxVal) {
  const baseHex = partyColor || '#334155';
  const parsed = d3.color(baseHex);
  const darkHex = parsed ? parsed.darker(0.65).formatHex() : baseHex;
  const lightHex = d3.interpolateRgb('#f8fafc', baseHex)(0.18);
  const interp = d3.interpolateRgbBasis(['#f8fafc', lightHex, baseHex, darkHex]);
  const gradientCss = `linear-gradient(90deg, #f8fafc 0%, ${lightHex} 22%, ${baseHex} 68%, ${darkHex} 100%)`;

  const span = maxVal - minVal;
  const colorFor = (val) => {
    const v = Math.max(0, Number(val) || 0);
    if (maxVal <= 0.001) return '#f1f5f9';
    if (span < 0.05) {
      // Tüm bölgelerde oy eşitse (ör. yer tutucu ilçeler ve 0 belirsizlik) dengeli parti tonu ver
      const uniformT = Math.min(0.82, Math.max(0.24, v / 55));
      return interp(uniformT);
    }
    const t = Math.max(0, Math.min(1, (v - minVal) / span));
    return interp(0.06 + t * 0.94);
  };

  return { colorFor, gradientCss, minVal, maxVal, isUniform: span < 0.05 };
}

function normalizeMapLevel(levelOrIsDist) {
  if (levelOrIsDist === 'region' || levelOrIsDist === 'province' || levelOrIsDist === 'district') {
    return levelOrIsDist;
  }
  return levelOrIsDist ? 'district' : 'province';
}

function computeMainMapPartyStats(sim, partyId, levelOrIsDist) {
  const level = normalizeMapLevel(levelOrIsDist);
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let firstCount = 0;
  let totalCount = 0;

  if (level === 'district') {
    const demos = sim.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const dSim = demos[pk];
      const provShort = dSim.provName || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults[dist.id];
        if (!res) continue;
        totalCount += 1;
        const val = res.simVotes[partyId] || 0;
        if (res.winnerId === partyId) firstCount += 1;
        if (val < minVal) {
          minVal = val;
          minLabel = `${dist.name} (${provShort})`;
        }
        if (val > maxVal) {
          maxVal = val;
          maxLabel = `${dist.name} (${provShort})`;
        }
      }
    }
  } else if (level === 'region') {
    const rStats = computeMainMapRegionStats(sim, null, false);
    for (const rSt of rStats.list) {
      totalCount += 1;
      const val = rSt.simVotes?.[partyId] || 0;
      if (rSt.winnerId === partyId) firstCount += 1;
      if (val < minVal) {
        minVal = val;
        minLabel = rSt.id;
      }
      if (val > maxVal) {
        maxVal = val;
        maxLabel = rSt.id;
      }
    }
  } else {
    for (const prov of PROVINCES) {
      const res = sim.provinceResults[prov.id];
      if (!res) continue;
      totalCount += 1;
      const val = res.simVotes[partyId] || 0;
      if (res.winnerId === partyId) firstCount += 1;
      if (val < minVal) {
        minVal = val;
        minLabel = prov.name;
      }
      if (val > maxVal) {
        maxVal = val;
        maxLabel = prov.name;
      }
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  return {
    partyId,
    party: PARTY_MAP[partyId] || PARTIES[0],
    minVal,
    maxVal,
    minLabel,
    maxLabel,
    firstCount,
    totalCount,
    nationalPct: sim.weightedNational?.[partyId] || 0,
    totalSeats: sim.seatsTotal?.[partyId] || 0,
  };
}

function computeDistrictMapPartyStats(distSim, partyId) {
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let firstCount = 0;
  const totalCount = distSim.districts ? distSim.districts.length : 0;

  for (const dist of distSim.districts || []) {
    const res = distSim.districtResults[dist.id];
    if (!res) continue;
    const val = res.simVotes[partyId] || 0;
    if (res.winnerId === partyId) firstCount += 1;
    if (val < minVal) {
      minVal = val;
      minLabel = dist.name;
    }
    if (val > maxVal) {
      maxVal = val;
      maxLabel = dist.name;
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  return {
    partyId,
    party: PARTY_MAP[partyId] || PARTIES[0],
    minVal,
    maxVal,
    minLabel,
    maxLabel,
    firstCount,
    totalCount,
    provPct: distSim.weightedProvinceCheck?.[partyId] ?? distSim.provTargetVotes?.[partyId] ?? 0,
  };
}

function buildPartyDeltaColorScale(minVal, maxVal) {
  const maxAbs = Math.max(0.25, Math.abs(Number(minVal) || 0), Math.abs(Number(maxVal) || 0));
  const negInterp = d3.interpolateRgbBasis(['#991b1b', '#ef4444', '#fca5a5', '#f8fafc']);
  const posInterp = d3.interpolateRgbBasis(['#f8fafc', '#6ee7b7', '#10b981', '#047857']);
  const gradientCss = 'linear-gradient(90deg, #991b1b 0%, #ef4444 25%, #f8fafc 50%, #10b981 75%, #047857 100%)';

  const colorFor = (deltaVal) => {
    const d = Number(deltaVal) || 0;
    if (Math.abs(d) < 0.01) return '#f8fafc';
    if (d < 0) {
      const t = Math.min(1, Math.abs(d) / maxAbs);
      return negInterp(1 - t);
    }
    const t = Math.min(1, d / maxAbs);
    return posInterp(t);
  };

  return { colorFor, gradientCss, minVal, maxVal, maxAbs };
}

function computeMainMapPartyDeltaStats(sim, partyId, levelOrIsDist) {
  const level = normalizeMapLevel(levelOrIsDist);
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let gainCount = 0;
  let lossCount = 0;
  let totalCount = 0;

  if (level === 'district') {
    const demos = sim.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const dSim = demos[pk];
      const provShort = dSim.provName || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults[dist.id];
        if (!res) continue;
        totalCount += 1;
        const baseVal = res.effBase?.[partyId] ?? dist.base?.[partyId] ?? 0;
        const diff = (res.simVotes[partyId] || 0) - baseVal;
        if (diff > 0.01) gainCount += 1;
        else if (diff < -0.01) lossCount += 1;
        if (diff < minVal) {
          minVal = diff;
          minLabel = `${dist.name} (${provShort})`;
        }
        if (diff > maxVal) {
          maxVal = diff;
          maxLabel = `${dist.name} (${provShort})`;
        }
      }
    }
  } else if (level === 'region') {
    const rStats = computeMainMapRegionStats(sim, null, false);
    for (const rSt of rStats.list) {
      totalCount += 1;
      const baseVal = rSt.baseVotes?.[partyId] || 0;
      const diff = (rSt.simVotes?.[partyId] || 0) - baseVal;
      if (diff > 0.01) gainCount += 1;
      else if (diff < -0.01) lossCount += 1;
      if (diff < minVal) {
        minVal = diff;
        minLabel = rSt.id;
      }
      if (diff > maxVal) {
        maxVal = diff;
        maxLabel = rSt.id;
      }
    }
  } else {
    for (const prov of PROVINCES) {
      const res = sim.provinceResults[prov.id];
      if (!res) continue;
      totalCount += 1;
      const baseVal = res.effBase?.[partyId] ?? prov.base?.[partyId] ?? 0;
      const diff = (res.simVotes[partyId] || 0) - baseVal;
      if (diff > 0.01) gainCount += 1;
      else if (diff < -0.01) lossCount += 1;
      if (diff < minVal) {
        minVal = diff;
        minLabel = prov.name;
      }
      if (diff > maxVal) {
        maxVal = diff;
        maxLabel = prov.name;
      }
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  let natBase = 0;
  if (typeof computeEffectiveNationalBase === 'function') {
    natBase = computeEffectiveNationalBase()[partyId] || 0;
  } else {
    natBase = NATIONAL_2023_BASE?.[partyId] || 0;
  }
  const natSim = sim.weightedNational?.[partyId] || 0;

  return {
    partyId,
    party: PARTY_MAP[partyId] || PARTIES[0],
    minVal,
    maxVal,
    minLabel,
    maxLabel,
    gainCount,
    lossCount,
    totalCount,
    nationalPct: natSim,
    nationalBasePct: natBase,
    nationalDiff: natSim - natBase,
    totalSeats: sim.seatsTotal?.[partyId] || 0,
  };
}

function computeMainMapRegionStats(sim, presSim = null, isPres = false) {
  const regionNames =
    typeof SIM_GEO_REGIONS !== 'undefined'
      ? SIM_GEO_REGIONS
      : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  const regionColors = typeof SIM_GEO_REGION_COLORS !== 'undefined' ? SIM_GEO_REGION_COLORS : {};
  const byId = {};
  const list = [];

  if (isPres && presSim) {
    const cands = presSim.candidates || [];
    for (const rName of regionNames) {
      const rProvs = PROVINCES.filter((p) => (p.region || 'Marmara') === rName);
      let totalValid = 0;
      let totalElectorate = 0;
      let turnoutWeightedSum = 0;
      const candSums = {};
      for (const p of rProvs) {
        const pr = presSim.provinceResults?.[p.id];
        if (!pr) continue;
        const w = Math.max(0, Number(pr.validVotes ?? pr.turnout?.valid ?? p.votes ?? 0));
        totalValid += w;
        const tVal = pr.turnout?.turnout;
        const tWeight = Math.max(0, Number(pr.turnout?.electorate ?? pr.turnout?.registered ?? pr.validVotes ?? p.votes ?? 0));
        if (tVal !== null && tVal !== undefined && Number.isFinite(Number(tVal)) && tWeight > 0) {
          totalElectorate += tWeight;
          turnoutWeightedSum += Number(tVal) * tWeight;
        }
        for (const c of cands) {
          candSums[c.id] = (candSums[c.id] || 0) + (pr.simVotes?.[c.id] || 0) * w;
        }
      }
      const simVotes = {};
      const ranked = cands
        .map((c) => {
          const val = totalValid > 0 ? (candSums[c.id] || 0) / totalValid : 0;
          simVotes[c.id] = val;
          const natVal = presSim.nationalTargets?.[c.id] || 0;
          return { id: c.id, cand: c, val, natVal, diffNat: val - natVal };
        })
        .sort((a, b) => b.val - a.val);
      const item = {
        id: rName,
        color: regionColors[rName] || '#38bdf8',
        provCount: rProvs.length,
        validVotes: totalValid,
        electorate: totalElectorate,
        turnout: totalElectorate > 0 ? turnoutWeightedSum / totalElectorate : null,
        winnerId: ranked[0]?.id || null,
        simVotes,
        ranked,
      };
      byId[rName] = item;
      list.push(item);
    }
    return { isPres: true, byId, list };
  }

  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  for (const rName of regionNames) {
    const rProvs = PROVINCES.filter((p) => (p.region || 'Marmara') === rName);
    let totalValid = 0;
    let totalSeats = 0;
    let totalElectorate = 0;
    let turnoutWeightedSum = 0;
    const simSums = {};
    const baseSums = {};
    const seats = {};
    for (const p of rProvs) {
      totalSeats += Number(p.mv) || 0;
      const pr = sim?.provinceResults?.[p.id];
      if (!pr) continue;
      const w = Math.max(0, Number(pr.validVotes ?? p.votes ?? 0));
      totalValid += w;
      const tVal = pr.turnoutNew;
      const tWeight = Math.max(0, Number(pr.electorate ?? p.votes ?? 0));
      if (tVal !== null && tVal !== undefined && Number.isFinite(Number(tVal)) && tWeight > 0) {
        totalElectorate += tWeight;
        turnoutWeightedSum += Number(tVal) * tWeight;
      }
      for (const party of activeParties) {
        const pid = party.id;
        simSums[pid] = (simSums[pid] || 0) + (pr.simVotes?.[pid] || 0) * w;
        const bPct = pr.effBase?.[pid] ?? p.base?.[pid] ?? 0;
        baseSums[pid] = (baseSums[pid] || 0) + bPct * w;
        seats[pid] = (seats[pid] || 0) + (pr.seats?.[pid] || 0);
      }
    }
    const simVotes = {};
    const baseVotes = {};
    const ranked = activeParties
      .map((party) => {
        const pid = party.id;
        const val = totalValid > 0 ? (simSums[pid] || 0) / totalValid : 0;
        const base = totalValid > 0 ? (baseSums[pid] || 0) / totalValid : 0;
        simVotes[pid] = val;
        baseVotes[pid] = base;
        return {
          id: pid,
          party,
          val,
          base,
          diff: val - base,
          seats: seats[pid] || 0,
        };
      })
      .sort((a, b) => b.val - a.val || b.seats - a.seats);
    const baseRanked = ranked.slice().sort((a, b) => b.base - a.base);
    const winnerId = ranked[0]?.id || null;
    const baseWinnerId = baseRanked[0]?.id || null;
    const seatSorted = ranked.filter((x) => x.seats > 0).sort((a, b) => b.seats - a.seats || b.val - a.val);
    const item = {
      id: rName,
      color: regionColors[rName] || '#38bdf8',
      provCount: rProvs.length,
      totalSeats,
      validVotes: totalValid,
      electorate: totalElectorate,
      turnout: totalElectorate > 0 ? turnoutWeightedSum / totalElectorate : null,
      winnerId,
      baseWinnerId,
      flipped: Boolean(winnerId && baseWinnerId && winnerId !== baseWinnerId),
      simVotes,
      baseVotes,
      seatLeader: seatSorted[0] || null,
      ranked,
      seats,
    };
    byId[rName] = item;
    list.push(item);
  }
  return { isPres: false, byId, list };
}

/*************************************************************************
 * 7C. İTTİFAK BAZLI HARİTA (BLOK KAZANANI & TEK İTTİFAK CHOROPLETH)
 *************************************************************************/
function getActiveAllianceBlocks() {
  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const activeSet = new Set(activeParties.map((p) => p.id));
  const blocks = [];
  const covered = new Set();
  const activeAlliances = [];

  for (const all of state.alliances || []) {
    const members = (all.members || []).filter((pid) => pid !== 'diger' && PARTY_MAP[pid] && activeSet.has(pid) && !covered.has(pid));
    if (members.length === 0) continue;
    for (const pid of members) covered.add(pid);
    const blk = {
      id: all.id,
      name: all.name,
      short: all.name,
      color: all.color,
      members,
      isAlliance: true,
    };
    blocks.push(blk);
    activeAlliances.push(blk);
  }

  for (const p of activeParties) {
    if (covered.has(p.id)) continue;
    blocks.push({
      id: `solo_${p.id}`,
      partyId: p.id,
      name: p.name,
      short: p.short,
      color: p.color,
      members: [p.id],
      isAlliance: false,
    });
  }

  return {
    blocks,
    blockById: Object.fromEntries(blocks.map((b) => [b.id, b])),
    activeAlliances,
    hasActiveAlliances: activeAlliances.length > 0,
  };
}

function evaluateRegionAllianceBlocks(simVotes, baseVotes, seatsObj, blocks) {
  const ranked = blocks
    .map((b) => {
      let val = 0;
      let base = 0;
      let seats = 0;
      for (const m of b.members) {
        val += simVotes?.[m] || 0;
        base += baseVotes?.[m] || 0;
        if (seatsObj) seats += seatsObj[m] || 0;
      }
      return {
        block: b,
        id: b.id,
        val,
        base,
        diff: val - base,
        seats,
      };
    })
    .sort((a, b) => b.val - a.val);

  const baseRanked = ranked.slice().sort((a, b) => b.base - a.base);
  const winner = ranked[0] || null;
  const baseWinner = baseRanked[0] || null;

  return {
    ranked,
    winner,
    baseWinner,
    flipped: Boolean(winner && baseWinner && winner.id !== baseWinner.id),
  };
}

function computeMainMapAllianceStats(sim, levelOrIsDist, focusId = 'all') {
  const level = normalizeMapLevel(levelOrIsDist);
  const ctx = getActiveAllianceBlocks();
  const focusBlock = focusId && focusId !== 'all' ? ctx.blockById[focusId] || null : null;
  const effFocusId = focusBlock ? focusBlock.id : 'all';

  const winnersCount = Object.fromEntries(ctx.blocks.map((b) => [b.id, 0]));
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let firstCount = 0;
  let flippedCount = 0;
  let totalCount = 0;

  if (level === 'district') {
    const demos = sim.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const dSim = demos[pk];
      const provShort = dSim.provName || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults[dist.id];
        if (!res) continue;
        totalCount += 1;
        const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || dist.base, null, ctx.blocks);
        if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
        if (ev.flipped) flippedCount += 1;
        if (focusBlock) {
          const val = focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
          if (ev.winner && ev.winner.id === focusBlock.id) firstCount += 1;
          if (val < minVal) {
            minVal = val;
            minLabel = `${dist.name} (${provShort})`;
          }
          if (val > maxVal) {
            maxVal = val;
            maxLabel = `${dist.name} (${provShort})`;
          }
        }
      }
    }
  } else if (level === 'region') {
    const rStats = computeMainMapRegionStats(sim, null, false);
    for (const rSt of rStats.list) {
      totalCount += 1;
      const ev = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, ctx.blocks);
      if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
      if (ev.flipped) flippedCount += 1;
      if (focusBlock) {
        const val = focusBlock.members.reduce((acc, m) => acc + (rSt.simVotes?.[m] || 0), 0);
        if (ev.winner && ev.winner.id === focusBlock.id) firstCount += 1;
        if (val < minVal) {
          minVal = val;
          minLabel = rSt.id;
        }
        if (val > maxVal) {
          maxVal = val;
          maxLabel = rSt.id;
        }
      }
    }
  } else {
    for (const prov of PROVINCES) {
      const res = sim.provinceResults[prov.id];
      if (!res) continue;
      totalCount += 1;
      const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || prov.base, res.seats, ctx.blocks);
      if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
      if (ev.flipped) flippedCount += 1;
      if (focusBlock) {
        const val = focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
        if (ev.winner && ev.winner.id === focusBlock.id) firstCount += 1;
        if (val < minVal) {
          minVal = val;
          minLabel = prov.name;
        }
        if (val > maxVal) {
          maxVal = val;
          maxLabel = prov.name;
        }
      }
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  const nationalPct = focusBlock
    ? focusBlock.members.reduce((acc, m) => acc + (sim.weightedNational?.[m] || 0), 0)
    : 0;
  const totalSeats = focusBlock
    ? focusBlock.members.reduce((acc, m) => acc + (sim.seatsTotal?.[m] || 0), 0)
    : 0;

  return {
    ctx,
    focusId: effFocusId,
    focusBlock,
    winnersCount,
    flippedCount,
    totalCount,
    minVal,
    maxVal,
    minLabel,
    maxLabel,
    firstCount,
    nationalPct,
    totalSeats,
  };
}

/*************************************************************************
 * 7D. CUMHURBAŞKANLIĞI HARİTA İSTATİSTİKLERİ (7 BÖLGE, 81 İL & 973 İLÇE)
 *************************************************************************/
function computeMainMapPresStats(presSim, candId, levelOrIsDist) {
  const level = normalizeMapLevel(levelOrIsDist);
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let firstCount = 0;
  let totalCount = 0;

  if (level === 'district') {
    const demos = presSim.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const dSim = demos[pk];
      const provShort = dSim.provName || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults[dist.id];
        if (!res) continue;
        totalCount += 1;
        const val = res.simVotes[candId] || 0;
        if (res.winnerId === candId) firstCount += 1;
        if (val < minVal) {
          minVal = val;
          minLabel = `${dist.name} (${provShort})`;
        }
        if (val > maxVal) {
          maxVal = val;
          maxLabel = `${dist.name} (${provShort})`;
        }
      }
    }
  } else if (level === 'region') {
    const rStats = computeMainMapRegionStats(state.sim, presSim, true);
    for (const rSt of rStats.list) {
      totalCount += 1;
      const val = rSt.simVotes?.[candId] || 0;
      if (rSt.winnerId === candId) firstCount += 1;
      if (val < minVal) {
        minVal = val;
        minLabel = rSt.id;
      }
      if (val > maxVal) {
        maxVal = val;
        maxLabel = rSt.id;
      }
    }
  } else {
    for (const prov of PROVINCES) {
      const res = presSim.provinceResults[prov.id];
      if (!res) continue;
      totalCount += 1;
      const val = res.simVotes[candId] || 0;
      if (res.winnerId === candId) firstCount += 1;
      if (val < minVal) {
        minVal = val;
        minLabel = prov.name;
      }
      if (val > maxVal) {
        maxVal = val;
        maxLabel = prov.name;
      }
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  return {
    candId,
    cand: presSim.candById[candId] || presSim.candidates[0],
    minVal,
    maxVal,
    minLabel,
    maxLabel,
    firstCount,
    totalCount,
    nationalPct: presSim.weightedNational?.[candId] || 0,
  };
}

function initMapCanvas() {
  const svg = d3.select('#turkeyMapSvg');
  svg.attr('viewBox', mapRuntime.viewBox).attr('preserveAspectRatio', 'xMidYMid meet');
  svg.selectAll('*').remove();

  const defs = svg.append('defs');
  defs
    .append('filter')
    .attr('id', 'selectedGlow')
    .append('feDropShadow')
    .attr('dx', 0)
    .attr('dy', 1.5)
    .attr('stdDeviation', 3)
    .attr('flood-color', '#0f172a')
    .attr('flood-opacity', 0.45);

  const rootG = svg.append('g').attr('class', 'map-root');
  mapRuntime.svg = svg;
  mapRuntime.rootG = rootG;
  mapRuntime.provincesG = rootG
    .append('g')
    .attr('class', 'provinces-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');
  // Bölgesel Bakış: Aynı coğrafi bölgedeki illeri birleşik gösteren katman
  mapRuntime.regionsMergedG = rootG
    .append('g')
    .attr('class', 'regions-merged-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  // Tıklanan ilin ilçelerini ana harita üzerinde gösteren katman
  mapRuntime.focusedDistrictsG = rootG
    .append('g')
    .attr('class', 'focused-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  mapRuntime.focusedDistrictLabelsG = rootG
    .append('g')
    .attr('class', 'focused-district-labels-layer pointer-events-none')
    .style('display', 'none');
  mapRuntime.nationalDistrictsG = rootG
    .append('g')
    .attr('class', 'national-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  mapRuntime.nationalBordersG = rootG
    .append('g')
    .attr('class', 'national-borders-layer pointer-events-none')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  mapRuntime.dotsG = rootG.append('g').attr('class', 'dots-layer pointer-events-none');
  mapRuntime.labelsG = rootG.append('g').attr('class', 'labels-layer pointer-events-none');

  // Yakınlaştırma & Kaydırma (İl yakınlaştırması ve 973 İlçe Türkiye görünümü için)
  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([
      [-60, -60],
      [1500, 700],
    ])
    .on('zoom', (event) => {
      mapRuntime.rootG.attr('transform', event.transform);
    });

  svg.call(zoomBehavior).on('dblclick.zoom', null);
  mapRuntime.zoomBehavior = zoomBehavior;
  mapRuntime.nationalDistrictsBuilt = false;
  mapRuntime.focusedProvId = null;
  mapRuntime.initialized = true;

  renderLocalSvgMap();
}

function zoomMainMap(factor) {
  if (!mapRuntime.svg || !mapRuntime.zoomBehavior) return;
  mapRuntime.svg.transition().duration(220).call(mapRuntime.zoomBehavior.scaleBy, factor);
}

function resetMainMapZoom(clearFocusedProvince = true) {
  const isRegMode = state.mapLevel === 'region';
  const wasZoomedProv = state.zoomedProvinceId !== null;
  if (clearFocusedProvince && (state.zoomedProvinceId !== null || state.selectedRegionId !== null || state.selectedDistrictId !== null)) {
    state.zoomedProvinceId = null;
    state.selectedRegionId = null;
    state.selectedDistrictId = null;
    mapRuntime.focusedProvId = null;
    if (isRegMode && state.mapRegionFocus && state.mapRegionFocus !== 'all') {
      state.regionSideView = true;
    }
    if (typeof renderSummaryCards === 'function') renderSummaryCards();
    updateMapVisuals();
    if (typeof renderProvinceDetail === 'function') renderProvinceDetail();
    if (typeof renderDistrictDemoPanel === 'function') renderDistrictDemoPanel();
  }
  if (!mapRuntime.svg || !mapRuntime.zoomBehavior) return;
  if (wasZoomedProv && isRegMode && state.mapRegionFocus && state.mapRegionFocus !== 'all') {
    zoomMainMapToGeoRegion(state.mapRegionFocus);
    return;
  }
  mapRuntime.svg.transition().duration(280).call(mapRuntime.zoomBehavior.transform, d3.zoomIdentity);
}

/**
 * Ana haritada belirtilen coğrafi bölgenin sınır kutusuna (bounding box) yumuşak animasyonla yakınlaşır.
 */
function zoomMainMapToGeoRegion(regionName) {
  if (!mapRuntime.svg || !mapRuntime.zoomBehavior || !mapRuntime.initialized || !regionName) return;
  const vbParts = mapRuntime.viewBox.split(/\s+/).map(Number);
  const vbX = vbParts[0] || -15;
  const vbY = vbParts[1] || -15;
  const vbW = vbParts[2] || 1470;
  const vbH = vbParts[3] || 660;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  mapRuntime.provincesG
    .selectAll('path.province-path')
    .filter(function () {
      const pid = Number(this.getAttribute('data-prov-id'));
      return (PROVINCE_MAP[pid]?.region || 'Marmara') === regionName;
    })
    .each(function () {
      if (typeof this.getBBox !== 'function') return;
      try {
        const b = this.getBBox();
        if (b && b.width > 0 && b.height > 0) {
          if (b.x < minX) minX = b.x;
          if (b.y < minY) minY = b.y;
          if (b.x + b.width > maxX) maxX = b.x + b.width;
          if (b.y + b.height > maxY) maxY = b.y + b.height;
        }
      } catch (_) {}
    });

  const w = maxX - minX;
  const h = maxY - minY;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;

  const padFactor = 1.28;
  const k = Math.max(1.45, Math.min(7.5, Math.min(vbW / (w * padFactor), vbH / (h * padFactor))));
  const cx = minX + w / 2;
  const cy = minY + h / 2;
  const tx = vbX + vbW / 2 - k * cx;
  const ty = vbY + vbH / 2 - k * cy;
  const transform = d3.zoomIdentity.translate(tx, ty).scale(k);
  mapRuntime.svg.transition().duration(380).call(mapRuntime.zoomBehavior.transform, transform);
}

/**
 * Ana haritada belirtilen ilin sınır kutusuna (bounding box) yumuşak animasyonla yakınlaşır.
 */
function zoomMainMapToProvince(provId) {
  if (!mapRuntime.svg || !mapRuntime.zoomBehavior || !mapRuntime.initialized) return;
  const vbParts = mapRuntime.viewBox.split(/\s+/).map(Number);
  const vbX = vbParts[0] || -15;
  const vbY = vbParts[1] || -15;
  const vbW = vbParts[2] || 1470;
  const vbH = vbParts[3] || 660;

  let bbox = null;
  const provPathNode = mapRuntime.provincesG
    .selectAll('path.province-path')
    .filter(function () {
      return Number(this.getAttribute('data-prov-id')) === Number(provId);
    })
    .node();

  if (provPathNode && typeof provPathNode.getBBox === 'function') {
    try {
      bbox = provPathNode.getBBox();
    } catch (_) {
      bbox = null;
    }
  }

  if (!bbox || bbox.width <= 0 || bbox.height <= 0) return;

  const padFactor = 1.45;
  const scaleX = vbW / (bbox.width * padFactor);
  const scaleY = vbH / (bbox.height * padFactor);
  const k = Math.max(1.8, Math.min(13, Math.min(scaleX, scaleY)));

  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const tx = vbX + vbW / 2 - k * cx;
  const ty = vbY + vbH / 2 - k * cy;

  const transform = d3.zoomIdentity.translate(tx, ty).scale(k);
  mapRuntime.svg.transition().duration(380).call(mapRuntime.zoomBehavior.transform, transform);
}

function handleMainMapProvinceClick(provId) {
  const isRegMode = state.mapLevel === 'region';
  if (isRegMode) {
    const regName = PROVINCE_MAP[Number(provId)]?.region || 'Marmara';
    if (!state.mapRegionFocus || state.mapRegionFocus === 'all' || regName !== state.mapRegionFocus) {
      if (typeof selectMainGeoRegion === 'function') selectMainGeoRegion(regName, true);
      return;
    }
  }
  selectProvince(provId, null, true);
}

function renderLocalSvgMap() {
  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const mappedProvinces = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    ...p,
    _d: svgData[p.id].d,
    _center: svgData[p.id].center,
  }));

  mapRuntime.centroids = {};
  for (const p of mappedProvinces) {
    if (Array.isArray(p._center) && p._center.length === 2) {
      mapRuntime.centroids[p.id] = p._center;
    }
  }

  mapRuntime.provincesG.selectAll('*').remove();
  mapRuntime.provincesG
    .selectAll('path.province-path')
    .data(mappedProvinces, (d) => d.id)
    .join('path')
    .attr('class', 'province-path cursor-pointer')
    .attr('data-prov-id', (d) => d.id)
    .attr('d', (d) => d._d)
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.35)
    .on('mouseenter', (event, d) => showMapTooltip(event, d.id))
    .on('mousemove', (event) => moveMapTooltip(event))
    .on('mouseleave', () => hideMapTooltip())
    .on('click', (_, d) => handleMainMapProvinceClick(d.id));

  // Bölgesel Bakış birleşik bölge katmanı (aynı bölgedeki iller iç çizgisiz tek gövde olarak çizilir)
  const regionList = typeof SIM_GEO_REGIONS !== 'undefined'
    ? SIM_GEO_REGIONS
    : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  mapRuntime.regionCentroids = {};
  if (mapRuntime.regionsMergedG) {
    mapRuntime.regionsMergedG.selectAll('*').remove();
    for (const rName of regionList) {
      const rProvs = mappedProvinces.filter((p) => (p.region || 'Marmara') === rName);
      if (rProvs.length === 0) continue;
      let sx = 0, sy = 0, sc = 0;
      for (const p of rProvs) {
        if (Array.isArray(p._center)) { sx += p._center[0]; sy += p._center[1]; sc += 1; }
      }
      if (sc > 0) mapRuntime.regionCentroids[rName] = [sx / sc, sy / sc];

      const rg = mapRuntime.regionsMergedG
        .append('g')
        .attr('class', 'region-union-group cursor-pointer')
        .attr('data-geo-region', rName);

      // Geçiş 1: dış sınır çerçevesi (bölge içi kenarlar bir sonraki dolgu geçişinin altında kalır)
      rg.selectAll('path.reg-union-border')
        .data(rProvs, (d) => d.id)
        .join('path')
        .attr('class', 'reg-union-border')
        .attr('d', (d) => d._d)
        .attr('fill', 'none')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 3.2)
        .style('pointer-events', 'none');

      // Geçiş 2: tam opak bölge dolgusu + aynı renk ince kenar (anti-alias dikişleri kapatır)
      rg.selectAll('path.reg-union-fill')
        .data(rProvs, (d) => d.id)
        .join('path')
        .attr('class', 'reg-union-fill')
        .attr('d', (d) => d._d)
        .attr('stroke-width', 0.95);

      rg.on('mouseenter', (event) => showGeoRegionTooltip(event, rName))
        .on('mousemove', (event) => moveMapTooltip(event))
        .on('mouseleave', () => hideMapTooltip())
        .on('click', () => {
          if (typeof selectMainGeoRegion === 'function') selectMainGeoRegion(rName, true);
        });
    }
  }

  if (state.sim) updateMapVisuals();
}

/**
 * Ana haritada yalnızca o an tıklanan/yakınlaşılan tek ilin ilçe poligonlarını oluşturur.
 */
function ensureFocusedProvinceDistrictPaths(provId) {
  if (!mapRuntime.initialized) return null;
  const allDistData =
    typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  const cfg = allDistData ? allDistData[provId] : null;
  if (!cfg || !Array.isArray(cfg.districts)) {
    mapRuntime.focusedDistrictsG.selectAll('*').remove();
    mapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
    mapRuntime.focusedProvId = null;
    return null;
  }

  if (mapRuntime.focusedProvId !== provId) {
    mapRuntime.focusedDistrictsG.selectAll('*').remove();
    mapRuntime.focusedDistrictsG
      .selectAll('path.focused-district-path')
      .data(cfg.districts, (d) => d.id)
      .join('path')
      .attr('class', 'focused-district-path district-path')
      .attr('data-prov-id', cfg.provId)
      .attr('data-dist-id', (d) => d.id)
      .attr('d', (d) => d.d)
      .on('mouseenter', (event, d) => showDistrictTooltip(event, cfg.provId, d.id, true))
      .on('mousemove', (event) => moveMapTooltip(event))
      .on('mouseleave', () => hideMapTooltip())
      .on('click', (event, d) => {
        event.stopPropagation();
        selectDistrict(d.id);
      });

    mapRuntime.focusedProvId = provId;
  }

  return cfg;
}

function buildNationalDistrictsLayerIfNeeded() {
  if (mapRuntime.nationalDistrictsBuilt || !mapRuntime.initialized) return;
  const allDistData =
    typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  if (!allDistData) return;

  const flatDistricts = [];
  for (const provKey of Object.keys(allDistData)) {
    const cfg = allDistData[provKey];
    for (const d of cfg.districts || []) {
      flatDistricts.push({
        id: d.id,
        provId: cfg.provId,
        name: d.name,
        d: d.d,
      });
    }
  }

  mapRuntime.nationalDistrictsG
    .selectAll('path.national-district-path')
    .data(flatDistricts, (d) => d.id)
    .join('path')
    .attr('class', 'national-district-path')
    .attr('data-prov-id', (d) => d.provId)
    .attr('data-dist-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 0.45)
    .on('mouseenter', (event, d) => showDistrictTooltip(event, d.provId, d.id, true))
    .on('mousemove', (event) => moveMapTooltip(event))
    .on('mouseleave', () => hideMapTooltip())
    .on('click', (_, d) => {
      const isRegMode = state.mapLevel === 'region';
      if (isRegMode) {
        const regName = PROVINCE_MAP[Number(d.provId)]?.region || 'Marmara';
        if (!state.mapRegionFocus || state.mapRegionFocus === 'all' || regName !== state.mapRegionFocus) {
          if (typeof selectMainGeoRegion === 'function') selectMainGeoRegion(regName, true);
          return;
        }
      }
      selectProvinceAndDistrict(d.provId, d.id);
    });

  // Üstüne 81 ilin dış sınır çizgilerini ekle
  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const borderItems = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    id: p.id,
    d: svgData[p.id].d,
  }));

  mapRuntime.nationalBordersG
    .selectAll('path.national-province-border')
    .data(borderItems, (d) => d.id)
    .join('path')
    .attr('class', 'national-province-border')
    .attr('data-border-prov-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.35);

  mapRuntime.nationalDistrictsBuilt = true;
}

function updateMapVisualsBase() {
  if (!mapRuntime.initialized || !state.sim) return;
  const sim = state.sim;
  const isDistrictLevel = state.mapLevel === 'district';
  const zoomedPid = !isDistrictLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
  const badge = document.getElementById('mapStatusBadge');

  const activeRegionObj =
    state.selectedRegionId && typeof ELECTORAL_REGION_BY_ID !== 'undefined'
      ? ELECTORAL_REGION_BY_ID[state.selectedRegionId] || null
      : null;
  const activeRegionDistSet =
    activeRegionObj && Number(activeRegionObj.provId) === Number(zoomedPid || state.selectedProvinceId)
      ? new Set(activeRegionObj.districtIds || [])
      : null;

  // Helper: Tek bir yakınlaşılmış ilin ilçelerini ana harita üzerinde renklendir, bölge vurgula ve etiketle
  const renderFocusedProvinceOverlay = (cfg, fillFn, opacityFn) => {
    if (!cfg) {
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      return;
    }

    const vbParts = (cfg.viewBox || '0 0 180 120').split(/\s+/).map(Number);
    const vbScale = Math.max(vbParts[2] || 180, vbParts[3] || 120);
    const baseStroke = Math.max(0.28, Math.min(0.95, vbScale * 0.0042));
    const regStroke = Math.max(0.65, Math.min(1.65, vbScale * 0.0072));
    const selStroke = Math.max(0.85, Math.min(2.3, vbScale * 0.01));
    const regionHighlightSet =
      activeRegionObj && Number(activeRegionObj.provId) === Number(cfg.provId)
        ? new Set(activeRegionObj.districtIds || [])
        : null;

    mapRuntime.focusedDistrictsG.style('display', null);
    mapRuntime.focusedDistrictsG
      .selectAll('path.focused-district-path')
      .attr('fill', function () {
        return fillFn(this.getAttribute('data-dist-id'));
      })
      .attr('fill-opacity', function () {
        const did = this.getAttribute('data-dist-id');
        const baseOp = opacityFn(did);
        if (regionHighlightSet) {
          return regionHighlightSet.has(did) ? Math.max(0.92, baseOp) : 0.2;
        }
        return baseOp;
      })
      .attr('stroke', function () {
        const did = this.getAttribute('data-dist-id');
        if (did === state.selectedDistrictId) return '#0f172a';
        if (regionHighlightSet) {
          return regionHighlightSet.has(did) ? '#0f172a' : 'rgba(255,255,255,0.65)';
        }
        return '#ffffff';
      })
      .attr('stroke-width', function () {
        const did = this.getAttribute('data-dist-id');
        if (did === state.selectedDistrictId) return selStroke;
        if (regionHighlightSet && regionHighlightSet.has(did)) return regStroke;
        return baseStroke;
      });

    if (regionHighlightSet) {
      mapRuntime.focusedDistrictsG
        .selectAll('path.focused-district-path')
        .filter(function () {
          return regionHighlightSet.has(this.getAttribute('data-dist-id'));
        })
        .raise();
    }

    if (state.selectedDistrictId) {
      mapRuntime.focusedDistrictsG
        .selectAll('path.focused-district-path')
        .filter(function () {
          return this.getAttribute('data-dist-id') === state.selectedDistrictId;
        })
        .raise();
    }

    // Yakınlaşılan ilin ilçe isimleri (İlçe Adları seçeneğine göre göster/gizle)
    if (!state.showDistrictLabels) {
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
      return;
    }

    mapRuntime.focusedDistrictLabelsG.style('display', null);
    const count = cfg.districts.length || 1;
    const densityFactor = count >= 28 ? 0.015 : count >= 18 ? 0.019 : 0.024;
    const fontSize = Math.max(1.5, Math.min(5.2, vbScale * densityFactor));
    const haloWidth = Math.max(0.45, fontSize * 0.32);

    mapRuntime.focusedDistrictLabelsG
      .selectAll('text')
      .data(cfg.districts, (d) => d.id)
      .join('text')
      .attr('x', (d) => d.center[0])
      .attr('y', (d) => d.center[1] + fontSize * 0.32)
      .attr('text-anchor', 'middle')
      .attr('font-size', `${fontSize.toFixed(2)}px`)
      .attr('font-weight', '800')
      .attr('fill', '#0f172a')
      .attr('fill-opacity', (d) => (regionHighlightSet && !regionHighlightSet.has(d.id) ? 0.3 : 1))
      .attr('stroke', '#ffffff')
      .attr('stroke-opacity', (d) => (regionHighlightSet && !regionHighlightSet.has(d.id) ? 0.3 : 1))
      .attr('stroke-width', haloWidth.toFixed(2))
      .attr('paint-order', 'stroke')
      .text((d) => d.name);
  };

  if (state.electionView === 'presidential' && getActivePresData()) {
    const presSim = getActivePresData();
    const roundTag = presSim.isRunoff ? '2. Tur' : '1. Tur';
    const isSingleCand = state.presMapMode === 'candidate';
    const isPresRegionMode = state.mapLevel === 'region';
    const presRegionFocus = isPresRegionMode && state.mapRegionFocus && state.mapRegionFocus !== 'all' ? state.mapRegionFocus : null;
    const presRegionStats = isPresRegionMode ? computeMainMapRegionStats(sim, presSim, true) : null;
    const presStatsLevel = isPresRegionMode && !presRegionFocus ? 'region' : isDistrictLevel ? 'district' : 'province';
    const activeCandId = presSim.candById[state.presMapCandId] ? state.presMapCandId : presSim.candIds[0];
    if (state.presMapCandId !== activeCandId) state.presMapCandId = activeCandId;
    const presStats = isSingleCand ? computeMainMapPresStats(presSim, activeCandId, presStatsLevel) : null;
    const presScale = isSingleCand
      ? buildPartyColorScale(presStats.cand.color, presStats.minVal, presStats.maxVal)
      : null;

    if (isDistrictLevel && (!isPresRegionMode || presRegionFocus)) {
      buildNationalDistrictsLayerIfNeeded();
      if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
      mapRuntime.provincesG.style('display', 'none');
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      mapRuntime.dotsG.style('display', 'none');
      mapRuntime.nationalDistrictsG.style('display', null);
      mapRuntime.nationalBordersG.style('display', null);

      mapRuntime.nationalDistrictsG
        .selectAll('path.national-district-path')
        .attr('fill', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          const did = this.getAttribute('data-dist-id');
          if (isPresRegionMode && presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) {
            return '#cbd5e1';
          }
          const res = presSim.districtDemos?.[pid]?.districtResults?.[did];
          if (!res) return '#e2e8f0';
          if (isSingleCand) return presScale.colorFor(res.simVotes[activeCandId] || 0);
          const winC = presSim.candById[res.winnerId];
          return winC ? winC.color : '#94a3b8';
        })
        .attr('fill-opacity', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          const did = this.getAttribute('data-dist-id');
          if (isPresRegionMode && presRegionFocus) {
            if ((PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) return 0.2;
            const res = presSim.districtDemos?.[pid]?.districtResults?.[did];
            const topPct = res?.ranked?.[0]?.val || 40;
            return Math.min(0.96, Math.max(0.62, 0.44 + topPct / 110));
          }
          const res = presSim.districtDemos?.[pid]?.districtResults?.[did];
          if (!res) return 0.5;
          if (isSingleCand) return 0.96;
          const topPct = res.ranked[0]?.val || 40;
          return Math.min(0.95, Math.max(0.56, 0.42 + topPct / 110));
        })
        .attr('stroke', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          const did = this.getAttribute('data-dist-id');
          if (isPresRegionMode && presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) {
            return 'rgba(248,250,252,0.45)';
          }
          if (did === state.selectedDistrictId) return '#0f172a';
          if (activeRegionDistSet && activeRegionDistSet.has(did)) return '#0f172a';
          return 'rgba(255,255,255,0.85)';
        })
        .attr('stroke-width', function () {
          const did = this.getAttribute('data-dist-id');
          if (did === state.selectedDistrictId) return 1.6;
          if (activeRegionDistSet && activeRegionDistSet.has(did)) return 1.15;
          return 0.45;
        });

      mapRuntime.nationalBordersG
        .selectAll('path.national-province-border')
        .attr('stroke', function () {
          const pid = Number(this.getAttribute('data-border-prov-id'));
          if (pid === state.selectedProvinceId) return '#0f172a';
          if (presRegionFocus) {
            return (PROVINCE_MAP[pid]?.region || 'Marmara') === presRegionFocus ? '#ffffff' : 'rgba(248,250,252,0.35)';
          }
          return '#ffffff';
        })
        .attr('stroke-width', function () {
          const pid = Number(this.getAttribute('data-border-prov-id'));
          if (pid === state.selectedProvinceId) return 2.4;
          if (presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') === presRegionFocus) return 1.65;
          return 1.3;
        });

      mapRuntime.nationalBordersG
        .selectAll('path.national-province-border')
        .filter(function () {
          return Number(this.getAttribute('data-border-prov-id')) === state.selectedProvinceId;
        })
        .raise();

      if (badge) {
        if (isPresRegionMode) {
          badge.textContent = `973 İlçe · CB (${roundTag}) · Bölgesel Bakış: ${presRegionFocus} · İl ve ilçeleri görmek için tıklayın`;
        } else {
          badge.textContent = isSingleCand
            ? `973 İlçe · CB (${roundTag}) · ${presStats.cand.name} (%${presStats.minVal.toFixed(1)} – %${presStats.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`
            : `973 İlçe · Cumhurbaşkanlığı ${roundTag} Kazanan Haritası · Yakınlaştırma: Fare Tekerleği`;
        }
      }
    } else if (isPresRegionMode && !presRegionFocus && !zoomedPid && mapRuntime.regionsMergedG) {
      mapRuntime.nationalDistrictsG.style('display', 'none');
      mapRuntime.nationalBordersG.style('display', 'none');
      mapRuntime.provincesG.style('display', 'none');
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      mapRuntime.dotsG.selectAll('*').remove();
      mapRuntime.dotsG.style('display', 'none');
      mapRuntime.regionsMergedG.style('display', null);

      mapRuntime.regionsMergedG.selectAll('g.region-union-group').each(function () {
        const rName = this.getAttribute('data-geo-region');
        const rSt = presRegionStats?.byId?.[rName];
        let fillCol = '#94a3b8';
        let op = 0.85;
        if (isSingleCand && presScale && rSt) {
          fillCol = presScale.colorFor(rSt.simVotes?.[activeCandId] || 0);
          op = 0.96;
        } else {
          const winC = rSt?.winnerId ? presSim.candById[rSt.winnerId] : null;
          fillCol = winC ? winC.color : '#94a3b8';
          const topPct = rSt?.ranked?.[0]?.val || 40;
          op = Math.min(0.96, Math.max(0.72, 0.54 + topPct / 110));
        }
        d3.select(this).attr('opacity', op);
        d3.select(this).selectAll('path.reg-union-fill').attr('fill', fillCol).attr('stroke', fillCol);
      });

      if (badge) {
        badge.textContent = isSingleCand && presStats
          ? `7 Bölge · CB (${roundTag}) · ${presStats.cand.name} (%${presStats.minVal.toFixed(1)} – %${presStats.maxVal.toFixed(1)}) · İller için tıklayın`
          : `7 Bölge · CB (${roundTag}) Kazanan Haritası · İller için bir bölgeye tıklayın`;
      }
    } else {
      if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
      mapRuntime.nationalDistrictsG.style('display', 'none');
      mapRuntime.nationalBordersG.style('display', 'none');
      mapRuntime.provincesG.style('display', null);
      mapRuntime.dotsG.selectAll('*').remove();
      mapRuntime.dotsG.style('display', 'none');

      mapRuntime.provincesG
        .selectAll('path.province-path')
        .attr('fill', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          if (isPresRegionMode && presRegionFocus && !zoomedPid && (PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) {
            return '#cbd5e1';
          }
          const res = presSim.provinceResults[pid];
          if (!res) return '#e2e8f0';
          if (isSingleCand) return presScale.colorFor(res.simVotes[activeCandId] || 0);
          const winC = presSim.candById[res.winnerId];
          return winC ? winC.color : '#94a3b8';
        })
        .attr('fill-opacity', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          if (zoomedPid && pid === zoomedPid) return 0.12;
          if (zoomedPid && pid !== zoomedPid) return 0.32;
          const res = presSim.provinceResults[pid];
          if (!res) return 0.5;
          if (isPresRegionMode && presRegionFocus) {
            const regName = PROVINCE_MAP[pid]?.region || 'Marmara';
            if (regName !== presRegionFocus) return 0.22;
            if (isSingleCand) return 0.96;
            const topPct = res.ranked[0]?.val || 40;
            return Math.min(0.96, Math.max(0.62, 0.44 + topPct / 110));
          }
          if (isSingleCand) return 0.96;
          const topPct = res.ranked[0]?.val || 40;
          return Math.min(0.95, Math.max(0.55, 0.42 + topPct / 110));
        })
        .attr('stroke', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          if (pid === state.selectedProvinceId) return '#0f172a';
          if (isPresRegionMode && presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) {
            return 'rgba(248,250,252,0.55)';
          }
          return '#ffffff';
        })
        .attr('stroke-width', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          if (pid === state.selectedProvinceId) return zoomedPid ? 2.2 : 3.2;
          if (isPresRegionMode && presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') === presRegionFocus) return 1.5;
          return 1.35;
        })
        .attr('filter', function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          if (isPresRegionMode && presRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== presRegionFocus) return null;
          return pid === state.selectedProvinceId && !zoomedPid ? 'url(#selectedGlow)' : null;
        });

      if (isPresRegionMode && presRegionFocus) {
        mapRuntime.provincesG
          .selectAll('path.province-path')
          .filter(function () {
            const pid = Number(this.getAttribute('data-prov-id'));
            return (PROVINCE_MAP[pid]?.region || 'Marmara') === presRegionFocus;
          })
          .raise();
      }
      mapRuntime.provincesG
        .selectAll('path.province-path')
        .filter(function () {
          return Number(this.getAttribute('data-prov-id')) === state.selectedProvinceId;
        })
        .raise();

      // Yalnızca tıklanan ilin ilçelerini ana harita üzerinde göster
      if (zoomedPid && presSim.districtDemos?.[zoomedPid]) {
        const cfg = ensureFocusedProvinceDistrictPaths(zoomedPid);
        const pDistSim = presSim.districtDemos[zoomedPid];
        renderFocusedProvinceOverlay(
          cfg,
          (did) => {
            const dRes = pDistSim.districtResults[did];
            if (!dRes) return '#e2e8f0';
            if (isSingleCand) return presScale.colorFor(dRes.simVotes[activeCandId] || 0);
            const winC = presSim.candById[dRes.winnerId];
            return winC ? winC.color : '#94a3b8';
          },
          (did) => {
            const dRes = pDistSim.districtResults[did];
            if (!dRes) return 0.5;
            if (isSingleCand) return 0.96;
            const topPct = dRes.ranked[0]?.val || 40;
            return Math.min(0.96, Math.max(0.58, 0.44 + topPct / 110));
          }
        );
      } else {
        mapRuntime.focusedDistrictsG.style('display', 'none');
        mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      }

      if (badge) {
        if (zoomedPid && PROVINCE_MAP[zoomedPid]) {
          const zp = PROVINCE_MAP[zoomedPid];
          const dCnt = presSim.districtDemos?.[zoomedPid]?.districts?.length || 0;
          badge.textContent = `${zp.plate} ${zp.name} (${dCnt} İlçe) · CB (${roundTag}) · Başka ile tıklayarak geçiş yapın`;
        } else if (isPresRegionMode && presRegionFocus) {
          const pCnt = presRegionStats?.byId?.[presRegionFocus]?.provCount || 0;
          badge.textContent = `${presRegionFocus} (${pCnt} İl) · CB (${roundTag}) · İlçeleri görmek için ile tıklayın`;
        } else {
          badge.textContent = isSingleCand
            ? `81 İl · CB (${roundTag}) · ${presStats.cand.name} (%${presStats.minVal.toFixed(1)} – %${presStats.maxVal.toFixed(1)})`
            : `81 İl · Cumhurbaşkanlığı ${roundTag} Kazanan Haritası · İlçeleri görmek için bir ile tıklayın`;
        }
      }
    }

    mapRuntime.labelsG.selectAll('*').remove();
    if (isPresRegionMode && !presRegionFocus && !zoomedPid && presRegionStats) {
      const regLabelData = presRegionStats.list
        .filter((rSt) => mapRuntime.regionCentroids[rSt.id])
        .map((rSt) => {
          let sub = '';
          if (isSingleCand && presStats) {
            const cNm = presStats.cand?.name ? presStats.cand.name.split(' ').slice(-1)[0] : '';
            const val = rSt.simVotes?.[activeCandId] || 0;
            sub = `${cNm} %${val.toFixed(1)}`;
          } else {
            const top0 = rSt.ranked?.[0];
            const cNm = top0?.cand?.name ? top0.cand.name.split(' ').slice(-1)[0] : '';
            sub = top0 ? `${cNm} %${top0.val.toFixed(1)}` : '';
          }
          return {
            id: rSt.id,
            x: mapRuntime.regionCentroids[rSt.id][0],
            y: mapRuntime.regionCentroids[rSt.id][1],
            title: rSt.id,
            sub,
          };
        });
      const lg = mapRuntime.labelsG
        .selectAll('g.region-map-label')
        .data(regLabelData, (d) => d.id)
        .join('g')
        .attr('class', 'region-map-label')
        .attr('transform', (d) => `translate(${d.x.toFixed(1)},${d.y.toFixed(1)})`);
      lg.append('text')
        .attr('text-anchor', 'middle')
        .attr('y', -2)
        .attr('font-size', '13.5px')
        .attr('font-weight', '800')
        .attr('fill', '#0f172a')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 3.8)
        .attr('paint-order', 'stroke')
        .text((d) => d.title);
      lg.append('text')
        .attr('text-anchor', 'middle')
        .attr('y', 12)
        .attr('font-size', '11px')
        .attr('font-weight', '800')
        .attr('fill', '#0f172a')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 3.2)
        .attr('paint-order', 'stroke')
        .text((d) => d.sub);
    } else if ((state.showLabels || (isPresRegionMode && presRegionFocus)) && !zoomedPid) {
      const labelData = PROVINCES.filter((p) => {
        if (!mapRuntime.centroids[p.id]) return false;
        if (isPresRegionMode && presRegionFocus) return (p.region || 'Marmara') === presRegionFocus;
        return true;
      }).map((p) => ({
        id: p.id,
        text: `${p.plate} ${p.name}`,
        x: mapRuntime.centroids[p.id][0],
        y: mapRuntime.centroids[p.id][1] + 4,
      }));
      mapRuntime.labelsG
        .selectAll('text')
        .data(labelData)
        .join('text')
        .attr('x', (d) => d.x)
        .attr('y', (d) => d.y)
        .attr('text-anchor', 'middle')
        .attr('font-size', isPresRegionMode && presRegionFocus ? '8.5px' : '11px')
        .attr('font-weight', '700')
        .attr('fill', '#0f172a')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', isPresRegionMode && presRegionFocus ? 2.6 : 3.2)
        .attr('paint-order', 'stroke')
        .text((d) => d.text);
    }
    return;
  }

  const isPartyMode = state.mapMode === 'party';
  const isPartyDeltaMode = state.mapMode === 'partyDelta';
  const isAllianceMode = state.mapMode === 'alliance';
  const isRegionMode = state.mapLevel === 'region';
  const activeRegionFocus = isRegionMode && state.mapRegionFocus && state.mapRegionFocus !== 'all' ? state.mapRegionFocus : null;
  const mvRegionStats = isRegionMode ? computeMainMapRegionStats(sim, null, false) : null;
  const statsLevel = isRegionMode && !activeRegionFocus ? 'region' : isDistrictLevel ? 'district' : 'province';
  const activeList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const activePartyId = PARTY_MAP[state.mapPartyId] && isPartyActive(state.mapPartyId) ? state.mapPartyId : activeList[0].id;
  const partyStats = isPartyMode ? computeMainMapPartyStats(sim, activePartyId, statsLevel) : null;
  const partyScale = isPartyMode
    ? buildPartyColorScale(partyStats.party.color, partyStats.minVal, partyStats.maxVal)
    : null;
  const deltaStats = isPartyDeltaMode ? computeMainMapPartyDeltaStats(sim, activePartyId, statsLevel) : null;
  const deltaScale = isPartyDeltaMode
    ? buildPartyDeltaColorScale(deltaStats.minVal, deltaStats.maxVal)
    : null;

  const allianceStats = isAllianceMode
    ? computeMainMapAllianceStats(sim, statsLevel, state.mapAllianceFocusId)
    : null;
  if (isAllianceMode && allianceStats && state.mapAllianceFocusId !== allianceStats.focusId) {
    state.mapAllianceFocusId = allianceStats.focusId;
  }
  const allianceScale =
    isAllianceMode && allianceStats?.focusBlock
      ? buildPartyColorScale(allianceStats.focusBlock.color, allianceStats.minVal, allianceStats.maxVal)
      : null;

  if (isDistrictLevel && (!isRegionMode || activeRegionFocus)) {
    buildNationalDistrictsLayerIfNeeded();
    if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
    mapRuntime.provincesG.style('display', 'none');
    mapRuntime.focusedDistrictsG.style('display', 'none');
    mapRuntime.focusedDistrictLabelsG.style('display', 'none');
    mapRuntime.dotsG.style('display', 'none');
    mapRuntime.nationalDistrictsG.style('display', null);
    mapRuntime.nationalBordersG.style('display', null);

    // 973 ilçe renklerini güncelle
    mapRuntime.nationalDistrictsG
      .selectAll('path.national-district-path')
      .attr('fill', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        const did = this.getAttribute('data-dist-id');
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) {
          return '#cbd5e1';
        }
        const distSim = sim.districtDemos?.[pid];
        const res = distSim?.districtResults?.[did];
        if (!res) return '#e2e8f0';
        if (isPartyMode) {
          return partyScale.colorFor(res.simVotes[activePartyId] || 0);
        }
        if (isPartyDeltaMode) {
          const baseVal = res.effBase?.[activePartyId] ?? res.district?.base?.[activePartyId] ?? 0;
          return deltaScale.colorFor((res.simVotes[activePartyId] || 0) - baseVal);
        }
        if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) {
            const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
            return allianceScale.colorFor(val);
          }
          const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.district.base, null, allianceStats.ctx.blocks);
          return ev.winner ? ev.winner.block.color : '#94a3b8';
        }
        if (state.mapMode === 'flipped' && !res.flipped) {
          return '#e2e8f0';
        }
        const winP = PARTY_MAP[res.winnerId];
        return winP ? winP.color : '#94a3b8';
      })
      .attr('fill-opacity', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        const did = this.getAttribute('data-dist-id');
        const distSim = sim.districtDemos?.[pid];
        const res = distSim?.districtResults?.[did];
        if (!res) return 0.5;
        if (isRegionMode && activeRegionFocus) {
          if ((PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) return 0.2;
          const topPct = res.ranked[0]?.val || 30;
          return Math.min(0.96, Math.max(0.62, 0.44 + topPct / 100));
        }
        if (isPartyMode || isPartyDeltaMode) {
          return 0.96;
        }
        if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) return 0.96;
          const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.district.base, null, allianceStats.ctx.blocks);
          const topPct = ev.winner?.val || 30;
          return Math.min(0.95, Math.max(0.56, 0.44 + topPct / 100));
        }
        if (state.mapMode === 'flipped') {
          return res.flipped ? 0.94 : 0.42;
        }
        const topPct = res.ranked[0]?.val || 30;
        return Math.min(0.95, Math.max(0.56, 0.44 + topPct / 100));
      })
      .attr('stroke', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        const did = this.getAttribute('data-dist-id');
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) {
          return 'rgba(248,250,252,0.45)';
        }
        return did === state.selectedDistrictId ? '#0f172a' : 'rgba(255,255,255,0.85)';
      })
      .attr('stroke-width', function () {
        const did = this.getAttribute('data-dist-id');
        return did === state.selectedDistrictId ? 1.6 : 0.45;
      });

    // Seçili ilin dış sınırını öne çıkar
    mapRuntime.nationalBordersG
      .selectAll('path.national-province-border')
      .attr('stroke', function () {
        const pid = Number(this.getAttribute('data-border-prov-id'));
        if (pid === state.selectedProvinceId) return '#0f172a';
        if (isRegionMode && activeRegionFocus) {
          return (PROVINCE_MAP[pid]?.region || 'Marmara') === activeRegionFocus ? '#ffffff' : 'rgba(248,250,252,0.35)';
        }
        return '#ffffff';
      })
      .attr('stroke-width', function () {
        const pid = Number(this.getAttribute('data-border-prov-id'));
        if (pid === state.selectedProvinceId) return 2.4;
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') === activeRegionFocus) return 1.65;
        return 1.3;
      });

    mapRuntime.nationalBordersG
      .selectAll('path.national-province-border')
      .filter(function () {
        return Number(this.getAttribute('data-border-prov-id')) === state.selectedProvinceId;
      })
      .raise();

    if (badge) {
      if (isPartyMode) {
        badge.textContent = `973 İlçe · ${partyStats.party.short} Oy Dağılımı (%${partyStats.minVal.toFixed(1)} – %${partyStats.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`;
      } else if (isPartyDeltaMode) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `973 İlçe · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan) · Yakınlaştırma: Fare Tekerleği`;
      } else if (isAllianceMode && allianceStats) {
        badge.textContent = allianceStats.focusBlock
          ? `973 İlçe · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceStats.minVal.toFixed(1)} – %${allianceStats.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`
          : `973 İlçe · İttifak Bazlı Kazanan Haritası · Yakınlaştırma: Fare Tekerleği`;
      } else if (isRegionMode) {
        badge.textContent = `973 İlçe · Bölgesel Bakış: ${activeRegionFocus} · İller ve ilçeler kendi sonuçlarıyla gösteriliyor`;
      } else {
        const ds = sim.districtSummary;
        badge.textContent = `973 İlçe Türkiye Haritası · ${ds ? ds.realDataProvinces : 1}/81 İl Gerçek 2023 · Yakınlaştırma: Fare Tekerleği`;
      }
    }
  } else if (isRegionMode && !activeRegionFocus && !zoomedPid && mapRuntime.regionsMergedG) {
    // Birleşik 7 Coğrafi Bölge (bölge içi il sınırları olmadan tek gövde)
    mapRuntime.nationalDistrictsG.style('display', 'none');
    mapRuntime.nationalBordersG.style('display', 'none');
    mapRuntime.provincesG.style('display', 'none');
    mapRuntime.focusedDistrictsG.style('display', 'none');
    mapRuntime.focusedDistrictLabelsG.style('display', 'none');
    mapRuntime.dotsG.selectAll('*').remove();
    mapRuntime.dotsG.style('display', 'none');
    mapRuntime.regionsMergedG.style('display', null);

    mapRuntime.regionsMergedG.selectAll('g.region-union-group').each(function () {
      const rName = this.getAttribute('data-geo-region');
      const rSt = mvRegionStats?.byId?.[rName];
      let fillCol = '#94a3b8';
      let op = 0.85;
      if (isPartyMode && partyScale && rSt) {
        fillCol = partyScale.colorFor(rSt.simVotes?.[activePartyId] || 0);
        op = 0.96;
      } else if (isPartyDeltaMode && deltaScale && rSt) {
        const diff = (rSt.simVotes?.[activePartyId] || 0) - (rSt.baseVotes?.[activePartyId] || 0);
        fillCol = deltaScale.colorFor(diff);
        op = 0.96;
      } else if (isAllianceMode && allianceStats && rSt) {
        if (allianceStats.focusBlock && allianceScale) {
          const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (rSt.simVotes?.[m] || 0), 0);
          fillCol = allianceScale.colorFor(val);
          op = 0.96;
        } else {
          const ev = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, allianceStats.ctx.blocks);
          fillCol = ev.winner ? ev.winner.block.color : '#94a3b8';
          const topPct = ev.winner?.val || 30;
          op = Math.min(0.96, Math.max(0.72, 0.54 + topPct / 100));
        }
      } else if (state.mapMode === 'flipped' && rSt) {
        if (rSt.flipped) {
          const winParty = rSt.winnerId ? PARTY_MAP[rSt.winnerId] : null;
          fillCol = winParty ? winParty.color : '#94a3b8';
          op = 0.94;
        } else {
          fillCol = '#e2e8f0';
          op = 0.52;
        }
      } else {
        const winParty = rSt?.winnerId ? PARTY_MAP[rSt.winnerId] : null;
        fillCol = winParty ? winParty.color : '#94a3b8';
        const topPct = rSt?.ranked?.[0]?.val || 30;
        op = Math.min(0.96, Math.max(0.72, 0.54 + topPct / 100));
      }
      d3.select(this).attr('opacity', op);
      d3.select(this).selectAll('path.reg-union-fill').attr('fill', fillCol).attr('stroke', fillCol);
    });

    if (badge) {
      if (isPartyMode && partyStats) {
        badge.textContent = `7 Bölge · ${partyStats.party.short} Oy Dağılımı (%${partyStats.minVal.toFixed(1)} – %${partyStats.maxVal.toFixed(1)}) · İller için tıklayın`;
      } else if (isPartyDeltaMode && deltaStats) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `7 Bölge · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan) · İller için tıklayın`;
      } else if (isAllianceMode && allianceStats) {
        badge.textContent = allianceStats.focusBlock
          ? `7 Bölge · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceStats.minVal.toFixed(1)} – %${allianceStats.maxVal.toFixed(1)}) · İller için tıklayın`
          : '7 Bölge · İttifak Bazlı Kazanan Haritası · İller için tıklayın';
      } else if (state.mapMode === 'flipped') {
        const flipCnt = (mvRegionStats?.list || []).filter((r) => r.flipped).length;
        badge.textContent = `7 Bölge · El Değiştiren Bölgeler (${flipCnt}/7) · İller için tıklayın`;
      } else {
        badge.textContent = '7 Bölge · Birleşik Bölgesel Bakış · İller ve bölge sonucu için tıklayın';
      }
    }
  } else {
    if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
    mapRuntime.nationalDistrictsG.style('display', 'none');
    mapRuntime.nationalBordersG.style('display', 'none');
    mapRuntime.provincesG.style('display', null);

    // 1) 81 İl dolgularını güncelle
    mapRuntime.provincesG
      .selectAll('path.province-path')
      .attr('fill', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (isRegionMode && activeRegionFocus && !zoomedPid && (PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) {
          return '#cbd5e1';
        }
        const res = sim.provinceResults[pid];
        if (!res) return '#e2e8f0';
        if (isPartyMode) {
          return partyScale.colorFor(res.simVotes[activePartyId] || 0);
        }
        if (isPartyDeltaMode) {
          const baseVal = res.effBase?.[activePartyId] ?? res.province?.base?.[activePartyId] ?? 0;
          return deltaScale.colorFor((res.simVotes[activePartyId] || 0) - baseVal);
        }
        if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) {
            const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
            return allianceScale.colorFor(val);
          }
          const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.province.base, res.seats, allianceStats.ctx.blocks);
          return ev.winner ? ev.winner.block.color : '#94a3b8';
        }
        if (state.mapMode === 'flipped' && !res.flipped) {
          return '#e2e8f0';
        }
        const winParty = PARTY_MAP[res.winnerId];
        return winParty ? winParty.color : '#94a3b8';
      })
      .attr('fill-opacity', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (zoomedPid && pid === zoomedPid) return 0.12;
        if (zoomedPid && pid !== zoomedPid) return 0.32;
        const res = sim.provinceResults[pid];
        if (!res) return 0.5;
        if (isRegionMode && activeRegionFocus) {
          const regName = PROVINCE_MAP[pid]?.region || 'Marmara';
          if (regName !== activeRegionFocus) return 0.22;
          if (isPartyMode || isPartyDeltaMode || (isAllianceMode && allianceStats?.focusBlock)) return 0.96;
          if (state.mapMode === 'flipped') return res.flipped ? 0.94 : 0.45;
          if (isAllianceMode && allianceStats) {
            const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.province.base, res.seats, allianceStats.ctx.blocks);
            const topPct = ev.winner?.val || 30;
            return Math.min(0.96, Math.max(0.62, 0.45 + topPct / 100));
          }
          const topPct = res.ranked[0]?.val || 30;
          return Math.min(0.96, Math.max(0.62, 0.45 + topPct / 100));
        }
        if (isPartyMode || isPartyDeltaMode) {
          return 0.96;
        }
        if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) return 0.96;
          const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.province.base, res.seats, allianceStats.ctx.blocks);
          const topPct = ev.winner?.val || 30;
          return Math.min(0.95, Math.max(0.55, 0.45 + topPct / 100));
        }
        if (state.mapMode === 'flipped') {
          return res.flipped ? 0.92 : 0.45;
        }
        const topPct = res.ranked[0]?.val || 30;
        return Math.min(0.95, Math.max(0.55, 0.45 + topPct / 100));
      })
      .attr('stroke', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (pid === state.selectedProvinceId) return '#0f172a';
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) {
          return 'rgba(248,250,252,0.55)';
        }
        return '#ffffff';
      })
      .attr('stroke-width', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (pid === state.selectedProvinceId) return zoomedPid ? 2.2 : 3.2;
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') === activeRegionFocus) return 1.5;
        return 1.35;
      })
      .attr('filter', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (isRegionMode && activeRegionFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== activeRegionFocus) return null;
        return pid === state.selectedProvinceId && !zoomedPid ? 'url(#selectedGlow)' : null;
      });

    if (isRegionMode && activeRegionFocus) {
      mapRuntime.provincesG
        .selectAll('path.province-path')
        .filter(function () {
          const pid = Number(this.getAttribute('data-prov-id'));
          return (PROVINCE_MAP[pid]?.region || 'Marmara') === activeRegionFocus;
        })
        .raise();
    }

    // Seçili ili en üste taşı
    mapRuntime.provincesG
      .selectAll('path.province-path')
      .filter(function () {
        return Number(this.getAttribute('data-prov-id')) === state.selectedProvinceId;
      })
      .raise();

    // 2) Yalnızca tıklanan ilin ilçelerini ana harita üzerinde göster
    if (zoomedPid && sim.districtDemos?.[zoomedPid]) {
      const cfg = ensureFocusedProvinceDistrictPaths(zoomedPid);
      const distSim = sim.districtDemos[zoomedPid];
      renderFocusedProvinceOverlay(
        cfg,
        (did) => {
          const dRes = distSim.districtResults[did];
          if (!dRes) return '#e2e8f0';
          if (isPartyMode) {
            return partyScale.colorFor(dRes.simVotes[activePartyId] || 0);
          }
          if (isPartyDeltaMode) {
            const baseVal = dRes.effBase?.[activePartyId] ?? dRes.district?.base?.[activePartyId] ?? 0;
            return deltaScale.colorFor((dRes.simVotes[activePartyId] || 0) - baseVal);
          }
          if (isAllianceMode && allianceStats) {
            if (allianceStats.focusBlock) {
              const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (dRes.simVotes[m] || 0), 0);
              return allianceScale.colorFor(val);
            }
            const ev = evaluateRegionAllianceBlocks(dRes.simVotes, dRes.effBase || dRes.district.base, null, allianceStats.ctx.blocks);
            return ev.winner ? ev.winner.block.color : '#94a3b8';
          }
          if (state.mapMode === 'flipped' && !dRes.flipped) {
            return '#e2e8f0';
          }
          const winP = PARTY_MAP[dRes.winnerId];
          return winP ? winP.color : '#94a3b8';
        },
        (did) => {
          const dRes = distSim.districtResults[did];
          if (!dRes) return 0.5;
          if (isPartyMode || isPartyDeltaMode) return 0.96;
          if (isAllianceMode && allianceStats) {
            if (allianceStats.focusBlock) return 0.96;
            const ev = evaluateRegionAllianceBlocks(dRes.simVotes, dRes.effBase || dRes.district.base, null, allianceStats.ctx.blocks);
            const topPct = ev.winner?.val || 30;
            return Math.min(0.96, Math.max(0.58, 0.45 + topPct / 100));
          }
          if (state.mapMode === 'flipped') {
            return dRes.flipped ? 0.94 : 0.45;
          }
          const topPct = dRes.ranked[0]?.val || 30;
          return Math.min(0.96, Math.max(0.58, 0.45 + topPct / 100));
        }
      );
    } else {
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
    }

    // 3) Vekil Noktaları (Seat Dots - il yakınlaştırması açıkken ilçelerin önünü kapatmamak için gizlenir)
    mapRuntime.dotsG.selectAll('*').remove();
    if (state.seatDotSize !== 'off' && !zoomedPid) {
      mapRuntime.dotsG.style('display', null);
      const r = SEAT_DOT_RADII[state.seatDotSize] || SEAT_DOT_RADII.lg || 4.4;
      const step = r * 2.15;
      const dotItems = [];

      for (const prov of PROVINCES) {
        if (isRegionMode && activeRegionFocus && (prov.region || 'Marmara') !== activeRegionFocus) continue;
        const c = mapRuntime.centroids[prov.id];
        if (!c) continue;
        const off = DOT_CENTROID_OFFSETS[prov.id] || [0, 0];
        const cx = c[0] + off[0];
        const cy = c[1] + off[1];
        const res = sim.provinceResults[prov.id];

        const seatsList = [];
        if (isAllianceMode && allianceStats) {
          const blocksToShow = allianceStats.focusBlock
            ? [allianceStats.focusBlock]
            : allianceStats.ctx.blocks
                .slice()
                .sort((a, b) => {
                  const sa = a.members.reduce((acc, m) => acc + (res.seats[m] || 0), 0);
                  const sb = b.members.reduce((acc, m) => acc + (res.seats[m] || 0), 0);
                  return sb - sa;
                });
          for (const blk of blocksToShow) {
            let s1 = 0;
            let s3 = 0;
            for (const m of blk.members) {
              s1 += res.stage1Seats ? (res.stage1Seats[m] || 0) : (res.seats[m] || 0);
              s3 += res.stage3Seats ? (res.stage3Seats[m] || 0) : 0;
            }
            for (let k = 0; k < s1; k++) seatsList.push({ color: blk.color, isMB: false });
            for (let k = 0; k < s3; k++) seatsList.push({ color: blk.color, isMB: true });
          }
        } else {
          const sortedParties = (isPartyMode || isPartyDeltaMode)
            ? PARTIES.filter((p) => p.id === activePartyId)
            : PARTIES.slice().sort((a, b) => (res.seats[b.id] || 0) - (res.seats[a.id] || 0));
          for (const p of sortedParties) {
            const s1 = res.stage1Seats ? (res.stage1Seats[p.id] || 0) : (res.seats[p.id] || 0);
            const s3 = res.stage3Seats ? (res.stage3Seats[p.id] || 0) : 0;
            for (let k = 0; k < s1; k++) seatsList.push({ color: p.color, isMB: false });
            for (let k = 0; k < s3; k++) seatsList.push({ color: p.color, isMB: true });
          }
        }

        const n = seatsList.length;
        const localStep = n > 25 ? step * 0.72 : n > 12 ? step * 0.85 : step;
        const localR = n > 25 ? r * 0.78 : n > 12 ? r * 0.88 : r;

        for (let idx = 0; idx < n; idx++) {
          const angle = idx * 2.399963;
          const dist = n === 1 ? 0 : localStep * 0.52 * Math.sqrt(idx + 0.5);
          dotItems.push({
            x: cx + Math.cos(angle) * dist,
            y: cy + Math.sin(angle) * dist,
            r: localR,
            color: seatsList[idx].color,
            isMB: seatsList[idx].isMB,
          });
        }
      }

      mapRuntime.dotsG
        .selectAll('circle')
        .data(dotItems)
        .join('circle')
        .attr('cx', (d) => d.x)
        .attr('cy', (d) => d.y)
        .attr('r', (d) => d.r)
        .attr('fill', (d) => d.color)
        .attr('stroke', (d) => (d.isMB ? '#0f172a' : '#ffffff'))
        .attr('stroke-width', (d) => (d.isMB ? 1.65 : isPartyMode || isPartyDeltaMode || (isAllianceMode && allianceStats?.focusBlock) ? 1.3 : 0.95));
    } else {
      mapRuntime.dotsG.style('display', 'none');
    }

    if (badge) {
      if (zoomedPid && PROVINCE_MAP[zoomedPid]) {
        const zp = PROVINCE_MAP[zoomedPid];
        const distSim = sim.districtDemos?.[zoomedPid];
        const dCnt = distSim?.districts?.length || 0;
        const srcTxt = distSim?.isPlaceholder ? 'Yer Tutucu' : '2023 Gerçek';
        badge.textContent = `${zp.plate} ${zp.name} (${dCnt} İlçe · ${srcTxt}) · Başka ile tıklayarak geçiş yapın`;
      } else if (isPartyMode) {
        badge.textContent = `81 İl · ${partyStats.party.short} Oy Dağılımı (%${partyStats.minVal.toFixed(1)} – %${partyStats.maxVal.toFixed(1)})`;
      } else if (isPartyDeltaMode) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `81 İl · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan)`;
      } else if (isAllianceMode && allianceStats) {
        badge.textContent = allianceStats.focusBlock
          ? `81 İl · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceStats.minVal.toFixed(1)} – %${allianceStats.maxVal.toFixed(1)})`
          : '81 İl · İttifak Bazlı Kazanan Haritası';
      } else if (isRegionMode && activeRegionFocus) {
        const pCnt = mvRegionStats?.byId?.[activeRegionFocus]?.provCount || 0;
        badge.textContent = `${activeRegionFocus} (${pCnt} İl) · İlçeleri görmek için ile tıklayın`;
      } else {
        badge.textContent = '81 İl Haritası · İlçeleri görmek için bir ile tıklayın';
      }
    }
  }

  // 4) Etiketler (Birleşik Bölge adları / Odak bölgedeki iller / Genel İl Adları)
  mapRuntime.labelsG.selectAll('*').remove();
  if (isRegionMode && !activeRegionFocus && !zoomedPid && mvRegionStats) {
    const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
    const regLabelData = mvRegionStats.list
      .filter((rSt) => mapRuntime.regionCentroids[rSt.id])
      .map((rSt) => {
        let sub = '';
        if (isPartyMode && partyStats) {
          const val = rSt.simVotes?.[activePartyId] || 0;
          sub = `${partyStats.party.short} %${val.toFixed(1)}`;
        } else if (isPartyDeltaMode && deltaStats) {
          const diff = (rSt.simVotes?.[activePartyId] || 0) - (rSt.baseVotes?.[activePartyId] || 0);
          sub = `${deltaStats.party.short} ${fmtD(diff)} puan`;
        } else if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) {
            const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (rSt.simVotes?.[m] || 0), 0);
            sub = `${allianceStats.focusBlock.short} %${val.toFixed(1)}`;
          } else {
            const ev = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, allianceStats.ctx.blocks);
            sub = ev.winner ? `${ev.winner.block.short} %${ev.winner.val.toFixed(1)} · ${ev.winner.seats} MV` : '';
          }
        } else if (state.mapMode === 'flipped') {
          const top0 = rSt.ranked?.[0];
          const pSh = top0?.party?.short || '';
          sub = rSt.flipped ? `${pSh} ⇄ %${top0.val.toFixed(1)}` : 'Değişmedi';
        } else {
          const top0 = rSt.ranked?.[0];
          const pSh = top0?.party?.short || '';
          sub = top0 ? `${pSh} %${top0.val.toFixed(1)} · ${rSt.totalSeats} MV` : '';
        }
        return {
          id: rSt.id,
          x: mapRuntime.regionCentroids[rSt.id][0],
          y: mapRuntime.regionCentroids[rSt.id][1],
          title: rSt.id,
          sub,
        };
      });
    const lg = mapRuntime.labelsG
      .selectAll('g.region-map-label')
      .data(regLabelData, (d) => d.id)
      .join('g')
      .attr('class', 'region-map-label')
      .attr('transform', (d) => `translate(${d.x.toFixed(1)},${d.y.toFixed(1)})`);
    lg.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', -2)
      .attr('font-size', '13.5px')
      .attr('font-weight', '800')
      .attr('fill', '#0f172a')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 3.8)
      .attr('paint-order', 'stroke')
      .text((d) => d.title);
    lg.append('text')
      .attr('text-anchor', 'middle')
      .attr('y', 12)
      .attr('font-size', '11px')
      .attr('font-weight', '800')
      .attr('fill', '#0f172a')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 3.2)
      .attr('paint-order', 'stroke')
      .text((d) => d.sub);
  } else if ((state.showLabels || (isRegionMode && activeRegionFocus)) && !zoomedPid) {
    const isRegZoomLbl = isRegionMode && activeRegionFocus;
    const labelData = PROVINCES.filter((p) => {
      if (!mapRuntime.centroids[p.id]) return false;
      if (isRegZoomLbl) return (p.region || 'Marmara') === activeRegionFocus;
      return true;
    }).map((p) => ({
      id: p.id,
      text: `${p.plate} ${p.name}`,
      x: mapRuntime.centroids[p.id][0],
      y: mapRuntime.centroids[p.id][1] + (isDistrictLevel || state.seatDotSize === 'off' ? 4 : -14),
    }));

    mapRuntime.labelsG
      .selectAll('text')
      .data(labelData)
      .join('text')
      .attr('x', (d) => d.x)
      .attr('y', (d) => d.y)
      .attr('text-anchor', 'middle')
      .attr('font-size', isRegZoomLbl ? '8.5px' : '11px')
      .attr('font-weight', '700')
      .attr('fill', '#0f172a')
      .attr('stroke', '#ffffff')
      .attr('stroke-width', isRegZoomLbl ? 2.6 : 3.2)
      .attr('paint-order', 'stroke')
      .text((d) => d.text);
  }
}

/*************************************************************************
 * 8. HARİTA TOOLTIP GÖSTERİMİ (İL VE İLÇE)
 *************************************************************************/
/*************************************************************************
 * KATILIM HARİTASI (Meclis / CB 1. tur / CB 2. tur)
 * Normal çizimin ardından il / ilçe yollarını katılım oranına göre boyar.
 * Ölçek, haritada görünen bölgelerin en düşük–en yüksek değerine gerilir.
 *************************************************************************/
const TURNOUT_MAP_COLOR = '#0f766e';

function isTurnoutMapActive() {
  if (!state.sim) return false;
  if (state.electionView === 'presidential' && getActivePresData()) return state.presMapMode === 'turnout';
  return state.electionView !== 'presidential' && state.mapMode === 'turnout';
}

/** Açık görünümün il / ilçe katılım okuyucuları. */
function getTurnoutMapAccessors() {
  const sim = state.sim;
  const isPres = state.electionView === 'presidential' && getActivePresData();
  if (isPres) {
    const presSim = getActivePresData();
    return {
      label: presSim.isRunoff ? 'CB 2. Tur' : 'CB 1. Tur',
      national: presSim.turnoutSummary?.turnout ?? null,
      prov: (pid) => presSim.provinceResults?.[pid]?.turnout?.turnout ?? null,
      dist: (pid, did) => presSim.districtDemos?.[pid]?.districtResults?.[did]?.turnout?.turnout ?? null,
    };
  }
  return {
    label: 'Meclis',
    national: sim.turnoutSummary?.turnoutNew ?? null,
    prov: (pid) => sim.provinceResults?.[pid]?.turnoutNew ?? null,
    dist: (pid, did) => sim.districtDemos?.[pid]?.districtResults?.[did]?.turnoutNew ?? null,
  };
}

function collectTurnoutStats(items) {
  let min = Infinity;
  let max = -Infinity;
  let minLabel = '';
  let maxLabel = '';
  for (const it of items) {
    const v = Number(it.val);
    if (it.val === null || !Number.isFinite(v)) continue;
    if (v < min) { min = v; minLabel = it.label; }
    if (v > max) { max = v; maxLabel = it.label; }
  }
  if (!Number.isFinite(min)) return null;
  return { min, max, minLabel, maxLabel };
}

/** Değerleri ölçeğe sığdıran tek renk tonlu skala (eşit değerlerde orta ton). */
function buildTurnoutScale(stats) {
  const base = buildPartyColorScale(TURNOUT_MAP_COLOR, stats.min, stats.max);
  const span = stats.max - stats.min;
  const colorFor = (v) => {
    if (v === null || !Number.isFinite(Number(v))) return '#e2e8f0';
    if (span < 0.05) return d3.interpolateRgb('#f8fafc', TURNOUT_MAP_COLOR)(0.6);
    return base.colorFor(v);
  };
  return { colorFor, gradientCss: base.gradientCss };
}

function applyTurnoutMapOverlay() {
  const legendEl = document.getElementById('mapTurnoutLegendBar');
  if (!mapRuntime.initialized || !isTurnoutMapActive()) {
    if (legendEl) legendEl.classList.add('hidden');
    return;
  }
  const acc = getTurnoutMapAccessors();
  const isPres = state.electionView === 'presidential' && Boolean(getActivePresData());
  const isDistrictLevel = state.mapLevel === 'district';
  const isRegionLevel = state.mapLevel === 'region';
  const focusedGeoReg = isRegionLevel && state.mapRegionFocus && state.mapRegionFocus !== 'all' ? state.mapRegionFocus : null;
  const isMergedRegionView = isRegionLevel && !focusedGeoReg && !state.zoomedProvinceId && Boolean(mapRuntime.regionsMergedG);
  const zoomedPid = !isDistrictLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
  const distCfgs = getProvinceDistrictsDataMap() || {};
  const regionStatsForTurnout = isRegionLevel
    ? computeMainMapRegionStats(state.sim, isPres ? getActivePresData() : null, isPres)
    : null;

  // Ana ölçek: 7 bölge, 973 ilçe ya da 81 il
  const mainItems = [];
  if (isMergedRegionView && regionStatsForTurnout) {
    for (const rSt of regionStatsForTurnout.list) {
      mainItems.push({ val: rSt.turnout, label: rSt.id });
    }
  } else if (isDistrictLevel) {
    for (const pr of PROVINCES) {
      for (const d of distCfgs[pr.id]?.districts || []) {
        mainItems.push({ val: acc.dist(pr.id, d.id), label: `${d.name} (${pr.name})` });
      }
    }
  } else {
    for (const pr of PROVINCES) mainItems.push({ val: acc.prov(pr.id), label: pr.name });
  }
  const mainStats = collectTurnoutStats(mainItems);
  if (!mainStats) {
    if (legendEl) legendEl.classList.add('hidden');
    return;
  }
  const mainScale = buildTurnoutScale(mainStats);

  // Yakınlaşılmış ilin ilçeleri kendi ölçeğiyle boyanır
  let zoomStats = null;
  let zoomScale = null;
  if (zoomedPid) {
    zoomStats = collectTurnoutStats(
      (distCfgs[zoomedPid]?.districts || []).map((d) => ({ val: acc.dist(zoomedPid, d.id), label: d.name }))
    );
    zoomScale = zoomStats ? buildTurnoutScale(zoomStats) : null;
  }

  mapRuntime.dotsG.style('display', 'none');

  if (isMergedRegionView && regionStatsForTurnout) {
    mapRuntime.regionsMergedG.selectAll('g.region-union-group').each(function () {
      const rName = this.getAttribute('data-geo-region');
      const rSt = regionStatsForTurnout.byId[rName];
      const fillCol = mainScale.colorFor(rSt?.turnout ?? null);
      d3.select(this).attr('opacity', 0.96);
      d3.select(this).selectAll('path.reg-union-fill').attr('fill', fillCol).attr('stroke', fillCol);
    });
    mapRuntime.labelsG.selectAll('g.region-map-label').each(function (d) {
      const rSt = regionStatsForTurnout.byId[d?.id];
      const subTxt = rSt && rSt.turnout !== null && Number.isFinite(Number(rSt.turnout))
        ? `%${Number(rSt.turnout).toFixed(1)} katılım`
        : '—';
      d3.select(this).select('text:nth-of-type(2)').text(subTxt);
    });
  } else if (isDistrictLevel) {
    mapRuntime.nationalDistrictsG
      .selectAll('path.national-district-path')
      .attr('fill', function () {
        return mainScale.colorFor(acc.dist(Number(this.getAttribute('data-prov-id')), this.getAttribute('data-dist-id')));
      })
      .attr('fill-opacity', 0.96);
  } else {
    mapRuntime.provincesG
      .selectAll('path.province-path')
      .attr('fill', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (focusedGeoReg && !zoomedPid && (PROVINCE_MAP[pid]?.region || 'Marmara') !== focusedGeoReg) {
          return '#cbd5e1';
        }
        return mainScale.colorFor(acc.prov(pid));
      })
      .attr('fill-opacity', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (focusedGeoReg && !zoomedPid && (PROVINCE_MAP[pid]?.region || 'Marmara') !== focusedGeoReg) {
          return 0.22;
        }
        return zoomedPid && pid !== zoomedPid ? 0.45 : 0.96;
      });
    if (zoomedPid && zoomScale) {
      mapRuntime.focusedDistrictsG
        .selectAll('path.focused-district-path')
        .attr('fill', function () {
          return zoomScale.colorFor(acc.dist(zoomedPid, this.getAttribute('data-dist-id')));
        })
        .attr('fill-opacity', function () {
          const cur = Number(this.getAttribute('fill-opacity'));
          return Number.isFinite(cur) && cur < 0.5 ? cur : 0.96;
        });
    }
  }

  const badge = document.getElementById('mapStatusBadge');
  if (badge && !zoomedPid) {
    if (isMergedRegionView) {
      badge.textContent = `7 Bölge · ${acc.label} Katılımı (%${mainStats.min.toFixed(1)} – %${mainStats.max.toFixed(1)})`;
    } else if (focusedGeoReg) {
      const pCnt = regionStatsForTurnout?.byId?.[focusedGeoReg]?.provCount || 0;
      badge.textContent = `${focusedGeoReg} (${pCnt} İl) · ${acc.label} Katılımı (%${mainStats.min.toFixed(1)} – %${mainStats.max.toFixed(1)})`;
    } else {
      badge.textContent = `${isDistrictLevel ? '973 İlçe' : '81 İl'} · ${acc.label} Katılımı (%${mainStats.min.toFixed(1)} – %${mainStats.max.toFixed(1)})`;
    }
  }

  if (!legendEl) return;
  const unitName = isMergedRegionView ? 'bölge' : isDistrictLevel ? 'ilçe' : 'il';
  const scaleRow = (stats, scale, title) => `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200/90 font-extrabold text-slate-900">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${TURNOUT_MAP_COLOR}"></span>
            <span>${title}</span>
          </span>
          <span class="text-slate-600">En yüksek: <strong class="text-slate-900">%${stats.max.toFixed(2)}</strong> (${escapeHtml(stats.maxLabel)})</span>
          <span class="text-slate-600">· En düşük: <strong class="text-slate-900">%${stats.min.toFixed(2)}</strong> (${escapeHtml(stats.minLabel)})</span>
        </div>
        <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
          <span class="text-[10px] font-bold text-slate-500">%${stats.min.toFixed(1)}</span>
          <div class="flex-1">
            <div class="party-scale-bar w-full" style="background:${scale.gradientCss}"></div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
              <span>Düşük</span>
              <span>%${((stats.min + stats.max) / 2).toFixed(1)}</span>
              <span>Yüksek</span>
            </div>
          </div>
          <span class="text-[10px] font-bold text-slate-800">%${stats.max.toFixed(1)}</span>
        </div>
      </div>`;
  legendEl.classList.remove('hidden');
  legendEl.innerHTML = `
    ${scaleRow(mainStats, mainScale, `${acc.label} Katılımı · Türkiye %${acc.national !== null ? Number(acc.national).toFixed(2) : '—'}`)}
    ${zoomedPid && zoomStats ? scaleRow(zoomStats, zoomScale, `${escapeHtml(PROVINCE_MAP[zoomedPid]?.name || '')} ilçeleri (ayrı ölçek)`) : ''}
    <div class="text-[10px] text-slate-500 pt-1 border-t border-slate-200/80">
      Katılım = oy kullanan / kayıtlı seçmen (yurt içi, geçersiz oylar dahil). Renk ölçeği haritadaki en düşük ve en yüksek ${unitName} değerine göre gerilir.
    </div>
  `;
}

function updateMapVisuals() {
  updateMapVisualsBase();
  applyTurnoutMapOverlay();
}

function showMapTooltip(event, provId) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || !state.sim) return;

  if (state.electionView === 'presidential' && getActivePresData()) {
    const presSim = getActivePresData();
    const roundTag = presSim.isRunoff ? 'CB 2. Tur' : 'CB 1. Tur';
    const pRes = presSim.provinceResults[provId];
    if (!pRes) return;
    const prov = pRes.province;
    const focusCand =
      state.presMapMode === 'candidate' && presSim.candById[state.presMapCandId]
        ? presSim.candById[state.presMapCandId]
        : null;

    let focusHtml = '';
    if (focusCand) {
      const rIdx = pRes.ranked.findIndex((r) => r.id === focusCand.id);
      const rItem = rIdx >= 0 ? pRes.ranked[rIdx] : { val: 0, natVal: 0, diffNat: 0 };
      const sign = rItem.diffNat > 0.005 ? '+' : '';
      const clr = rItem.diffNat > 0.005 ? 'text-emerald-300' : rItem.diffNat < -0.005 ? 'text-rose-300' : 'text-slate-300';
      focusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-violet-400/50 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 font-extrabold text-white min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${focusCand.color}"></span>
              <span class="truncate">${escapeHtml(focusCand.name)}</span>
            </span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 shrink-0">${rIdx + 1}. Aday</span>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
            <span class="text-[11px] font-semibold ${clr}">Ülke: %${rItem.natVal.toFixed(2)} (${sign}${rItem.diffNat.toFixed(2)})</span>
          </div>
        </div>
      `;
    }

    const listHtml = pRes.ranked
      .slice(0, 5)
      .map((item) => {
        const c = presSim.candById[item.id];
        const sign = item.diffNat > 0.005 ? '+' : '';
        const clr = item.diffNat > 0.005 ? 'text-emerald-400' : item.diffNat < -0.005 ? 'text-rose-400' : 'text-slate-400';
        return `
          <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
              <span class="truncate text-slate-200">${escapeHtml(c.name)}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
              <span class="w-12 text-right text-[10.5px] ${clr}" title="Ülke geneline göre fark">${sign}${item.diffNat.toFixed(1)}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const distCount = presSim.districtDemos?.[provId]?.districts?.length || 0;
    tooltipEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
        <div class="font-extrabold text-sm text-white">${prov.plate} ${prov.name}</div>
        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-200 border border-violet-400/30">${roundTag}</span>
      </div>
      ${focusHtml}
      <div class="mt-2 space-y-0.5">${listHtml}</div>
      <div class="mt-1.5 pt-1.5 border-t border-slate-800 text-[10px] text-slate-400">
        Tıklayarak ${distCount ? `<span class="text-amber-300 font-bold">${distCount} ilçesine yakınlaşın</span> ve ` : ''}CB hesaplama kanıtını inceleyin
      </div>
    `;
    tooltipEl.classList.remove('hidden');
    moveMapTooltip(event);
    return;
  }

  const res = state.sim.provinceResults[provId];
  if (!res) return;
  const prov = res.province;

  const winParty = getPartyMeta(res.winnerId);
  const baseWinParty = getPartyMeta(res.baseWinnerId);
  const changeLine = res.flipped
    ? `<div class="mt-1.5 text-[10.5px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
         El Değiştirdi: ${escapeHtml(baseWinParty.short)} → ${escapeHtml(winParty.short)}
       </div>`
    : '';

  const top4Html = res.ranked
    .slice(0, 4)
    .map((item) => {
      const p = getPartyMeta(item.id);
      const sign = item.diff > 0.005 ? '+' : '';
      const diffColor =
        item.diff > 0.005 ? 'text-emerald-400' : item.diff < -0.005 ? 'text-rose-400' : 'text-slate-400';
      return `
        <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
            <span class="truncate text-slate-200">${escapeHtml(p.short)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
            <span class="w-12 text-right text-[11px] ${diffColor}">${sign}${item.diff.toFixed(2)}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const allianceTipHtml =
    res.allianceBreakdown && res.allianceBreakdown.length > 0
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800 flex flex-wrap gap-1">
           ${res.allianceBreakdown
             .map(
               (ab) => `
               <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200 tabular-nums">
                 <span class="w-2 h-2 rounded-full" style="background:${ab.color}"></span>
                 <span>${escapeHtml(ab.name)}: ${ab.totalSeats} MV (%${ab.votePct.toFixed(1)})</span>
               </span>`
             )
             .join('')}
         </div>`
      : '';

  const jointListTipHtml =
    res.jointListDetails && res.jointListDetails.length > 0
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800 space-y-1">
           ${res.jointListDetails
             .map((det) => {
               const mChips = (det.members || [])
                 .filter((mid) => (det.electedByParty?.[mid] || 0) > 0)
                 .map((mid) => {
                   const p = PARTY_MAP[mid];
                   return p ? `${escapeHtml(p.short)}:${det.electedByParty[mid]}` : '';
                 })
                 .filter(Boolean)
                 .join(' ');
               return `
               <div class="flex flex-wrap items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-400/40 text-[10px] font-bold text-fuchsia-200 tabular-nums">
                 <span>${escapeHtml(det.listName)}${res.regions ? ` (${escapeHtml(det.unitName)})` : ''}</span>
                 <span>${mChips || `${det.wonTotal} MV`}</span>
               </div>`;
             })
             .join('')}
         </div>`
      : '';

  const regionalBaseTipHtml =
    res.regionalBaseMergeDetails && res.regionalBaseMergeDetails.length > 0
      ? `<div class="mt-2 pt-1.5 border-t border-slate-800 space-y-1">
           ${res.regionalBaseMergeDetails
             .map((det) => {
               const mp = PARTY_MAP[det.mainPartyId];
               return `
               <div class="flex flex-wrap items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-400/40 text-[10px] font-bold text-teal-200 tabular-nums">
                 <span>${escapeHtml(det.listName)}${res.regions ? ` (${escapeHtml(det.unitName)})` : ''}</span>
                 <span>→ ${escapeHtml(mp?.short || det.mainPartyId)}: ${det.wonTotal} MV</span>
               </div>`;
             })
             .join('')}
         </div>`
      : '';

  const seatChipsHtml = PARTIES
    .filter((p) => (res.seats[p.id] || 0) > 0)
    .sort((a, b) => (res.seats[b.id] || 0) - (res.seats[a.id] || 0))
    .map((p) => {
      const totalS = res.seats[p.id];
      const mbS = res.stage3Seats ? (res.stage3Seats[p.id] || 0) : 0;
      const mbTag = mbS > 0 ? `<span class="text-indigo-300 text-[9.5px]">+${mbS}MB</span>` : '';
      return `
        <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10.5px] font-bold text-white tabular-nums">
          <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
          <span>${p.short}: ${totalS}</span>${mbTag}
        </span>
      `;
    })
    .join('');

  const distSim = state.sim.districtDemos?.[provId];
  const distHint = distSim
    ? `Tıklayarak <span class="text-amber-300 font-bold">${distSim.districts.length} ilçesine yakınlaşın</span> ve detayları inceleyin`
    : 'Tıklayarak hesaplama kanıtını açın';

  let partyFocusHtml = '';
  if ((state.mapMode === 'party' || state.mapMode === 'partyDelta') && PARTY_MAP[state.mapPartyId]) {
    const isDelta = state.mapMode === 'partyDelta';
    const fp = PARTY_MAP[state.mapPartyId];
    const rankIdx = res.ranked.findIndex((r) => r.id === fp.id);
    const rItem = rankIdx >= 0 ? res.ranked[rankIdx] : { val: 0, base: 0, diff: 0 };
    const fSign = rItem.diff > 0.005 ? '+' : '';
    const fDiffClr =
      rItem.diff > 0.005 ? 'text-emerald-300' : rItem.diff < -0.005 ? 'text-rose-300' : 'text-slate-300';
    const fSeats = res.seats[fp.id] || 0;
    const fMb = res.stage3Seats ? (res.stage3Seats[fp.id] || 0) : 0;
    const seatTxt = fMb > 0 ? `${fSeats} MV (+${fMb}MB)` : `${fSeats} MV`;
    partyFocusHtml = `
      <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-slate-600/80 space-y-1 tabular-nums">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 font-extrabold text-white">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${fp.color}"></span>
            <span>${fp.short}</span>
          </span>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">${rankIdx + 1}. Parti · ${seatTxt}</span>
        </div>
        <div class="flex items-baseline justify-between gap-2">
          ${
            isDelta
              ? `<span class="text-base font-black ${fDiffClr}">${fSign}${rItem.diff.toFixed(2)} puan</span>
                 <span class="text-[11px] font-semibold text-slate-200">%${rItem.base.toFixed(2)} → %${rItem.val.toFixed(2)}</span>`
              : `<span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
                 <span class="text-[11px] font-semibold ${fDiffClr}">2023: %${rItem.base.toFixed(2)} (${fSign}${rItem.diff.toFixed(2)})</span>`
          }
        </div>
      </div>
    `;
  } else if (state.mapMode === 'alliance') {
    const aCtx = getActiveAllianceBlocks();
    const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || prov.base, res.seats, aCtx.blocks);
    const focusBlk =
      state.mapAllianceFocusId && state.mapAllianceFocusId !== 'all'
        ? aCtx.blockById[state.mapAllianceFocusId] || null
        : null;

    if (focusBlk) {
      const rankIdx = ev.ranked.findIndex((r) => r.id === focusBlk.id);
      const rItem = rankIdx >= 0 ? ev.ranked[rankIdx] : { val: 0, base: 0, diff: 0, seats: 0 };
      const fSign = rItem.diff > 0.005 ? '+' : '';
      const fDiffClr =
        rItem.diff > 0.005 ? 'text-emerald-300' : rItem.diff < -0.005 ? 'text-rose-300' : 'text-slate-300';
      partyFocusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-amber-400/50 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 font-extrabold text-white min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${focusBlk.color}"></span>
              <span class="truncate">${escapeHtml(focusBlk.name)}</span>
            </span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 shrink-0">${rankIdx + 1}. Blok · ${rItem.seats} MV</span>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
            <span class="text-[11px] font-semibold ${fDiffClr}">2023: %${rItem.base.toFixed(2)} (${fSign}${rItem.diff.toFixed(2)})</span>
          </div>
        </div>
      `;
    } else {
      const topBlocksHtml = ev.ranked
        .slice(0, 4)
        .map((item) => {
          const sign = item.diff > 0.005 ? '+' : '';
          const diffClr =
            item.diff > 0.005 ? 'text-emerald-400' : item.diff < -0.005 ? 'text-rose-400' : 'text-slate-400';
          return `
            <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.block.color}"></span>
                <span class="truncate text-white font-bold">${escapeHtml(item.block.short)}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="font-bold text-white">%${item.val.toFixed(1)}</span>
                <span class="text-[10px] ${diffClr}">(${sign}${item.diff.toFixed(1)})</span>
                <span class="text-[10px] font-bold px-1 rounded bg-slate-700 text-amber-200">${item.seats} MV</span>
              </div>
            </div>
          `;
        })
        .join('');
      partyFocusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-amber-400/40 space-y-0.5">
          <div class="text-[9.5px] font-extrabold uppercase tracking-wide text-amber-300 mb-0.5">İttifak / Blok Sıralaması</div>
          ${topBlocksHtml}
        </div>
      `;
    }
  }

  tooltipEl.innerHTML = `
    <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
      <div class="font-extrabold text-sm text-white">${prov.plate} ${prov.name}</div>
      <span class="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">${prov.mv} MV</span>
    </div>
    ${changeLine}
    ${partyFocusHtml}
    <div class="mt-2 space-y-0.5">${top4Html}</div>
    ${allianceTipHtml}
    ${jointListTipHtml}
    ${regionalBaseTipHtml}
    ${
      seatChipsHtml
        ? `<div class="mt-2 pt-1.5 border-t border-slate-800 flex flex-wrap gap-1">${seatChipsHtml}</div>`
        : ''
    }
    <div class="mt-1.5 pt-1.5 border-t border-slate-800 text-[10px] text-slate-400">
      ${distHint}
    </div>
  `;

  tooltipEl.classList.remove('hidden');
  moveMapTooltip(event);
}

function moveMapTooltip(event) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || tooltipEl.classList.contains('hidden')) return;
  const pad = 14;
  const rect = tooltipEl.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = event.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = event.clientY - rect.height - pad;
  tooltipEl.style.left = `${Math.max(8, x)}px`;
  tooltipEl.style.top = `${Math.max(8, y)}px`;
}

function showGeoRegionTooltip(event, regionName) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || !state.sim || !regionName) return;
  const isPres = state.electionView === 'presidential' && Boolean(getActivePresData());
  const presSim = isPres ? getActivePresData() : null;
  const stats = computeMainMapRegionStats(state.sim, presSim, isPres);
  const rSt = stats.byId[regionName];
  if (!rSt) return;

  const roundTag = isPres ? (presSim.isRunoff ? 'CB 2. Tur' : 'CB 1. Tur') : `${rSt.totalSeats} MV`;
  const rowsHtml = rSt.ranked.slice(0, 5).map((item) => {
    const lbl = isPres ? item.cand?.name : item.party?.short;
    const col = (isPres ? item.cand?.color : item.party?.color) || '#94a3b8';
    const diff = isPres ? item.diffNat : item.diff;
    const sign = diff > 0.005 ? '+' : '';
    const diffClr = diff > 0.005 ? 'text-emerald-400' : diff < -0.005 ? 'text-rose-400' : 'text-slate-400';
    const mvBadge = !isPres && item.seats > 0
      ? `<span class="w-10 text-right font-bold text-amber-300">${item.seats} MV</span>`
      : '';
    return `
      <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${col}"></span>
          <span class="truncate text-slate-200">${escapeHtml(lbl || item.id)}</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
          <span class="w-11 text-right text-[10.5px] ${diffClr}">${sign}${diff.toFixed(1)}</span>
          ${mvBadge}
        </div>
      </div>
    `;
  }).join('');

  let modeBadgeHtml = '';
  if (isPres && state.presMapMode === 'turnout' && rSt.turnout !== null && Number.isFinite(Number(rSt.turnout))) {
    modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-teal-900/70 border border-teal-400/40 text-[11px] font-extrabold text-teal-100 tabular-nums">Bölge katılımı: %${Number(rSt.turnout).toFixed(2)}</div>`;
  } else if (isPres && state.presMapMode === 'candidate') {
    const cid = presSim.candById[state.presMapCandId] ? state.presMapCandId : presSim.candIds[0];
    const cObj = presSim.candById[cid];
    const val = rSt.simVotes?.[cid] || 0;
    if (cObj) {
      modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-violet-400/45 text-[11px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5 truncate"><span class="w-2 h-2 rounded-full shrink-0" style="background:${cObj.color}"></span><span class="truncate">${escapeHtml(cObj.name)}</span></span><span>%${val.toFixed(2)}</span></div>`;
    }
  } else if (!isPres) {
    if (state.mapMode === 'turnout' && rSt.turnout !== null && Number.isFinite(Number(rSt.turnout))) {
      modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-teal-900/70 border border-teal-400/40 text-[11px] font-extrabold text-teal-100 tabular-nums">Bölge katılımı: %${Number(rSt.turnout).toFixed(2)}</div>`;
    } else if (state.mapMode === 'party' || state.mapMode === 'partyDelta') {
      const activeList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
      const pid = PARTY_MAP[state.mapPartyId] && isPartyActive(state.mapPartyId) ? state.mapPartyId : activeList[0].id;
      const pObj = PARTY_MAP[pid];
      const val = rSt.simVotes?.[pid] || 0;
      const base = rSt.baseVotes?.[pid] || 0;
      const diff = val - base;
      const sign = diff > 0.005 ? '+' : '';
      const diffClr = diff > 0.005 ? 'text-emerald-300' : diff < -0.005 ? 'text-rose-300' : 'text-slate-300';
      if (pObj) {
        modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-slate-600/70 text-[11px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${pObj.color}"></span><span>${escapeHtml(pObj.short)}</span></span><span>%${val.toFixed(2)} <span class="${diffClr} text-[10px]">(${sign}${diff.toFixed(2)})</span></span></div>`;
      }
    } else if (state.mapMode === 'alliance') {
      const ctx = getActiveAllianceBlocks();
      const ev = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, ctx.blocks);
      const focusBlk = state.mapAllianceFocusId && state.mapAllianceFocusId !== 'all' ? ctx.blockById[state.mapAllianceFocusId] : null;
      if (focusBlk) {
        const val = focusBlk.members.reduce((acc, m) => acc + (rSt.simVotes?.[m] || 0), 0);
        const mv = focusBlk.members.reduce((acc, m) => acc + (rSt.seats?.[m] || 0), 0);
        modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-amber-400/45 text-[11px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${focusBlk.color}"></span><span>${escapeHtml(focusBlk.name)}</span></span><span>%${val.toFixed(2)} · ${mv} MV</span></div>`;
      } else if (ev.winner) {
        modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-amber-400/45 text-[11px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${ev.winner.block.color}"></span><span>1. ${escapeHtml(ev.winner.block.short)}</span></span><span>%${ev.winner.val.toFixed(2)} · ${ev.winner.seats} MV</span></div>`;
      }
    } else if (state.mapMode === 'flipped') {
      const wP = PARTY_MAP[rSt.winnerId]?.short || rSt.winnerId;
      const bP = PARTY_MAP[rSt.baseWinnerId]?.short || rSt.baseWinnerId;
      modeBadgeHtml = rSt.flipped
        ? `<div class="mt-1.5 px-2 py-1 rounded-md bg-amber-900/60 border border-amber-400/45 text-[11px] font-bold text-amber-100">El Değiştirdi: ${escapeHtml(bP)} → ${escapeHtml(wP)}</div>`
        : `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/80 border border-slate-600/60 text-[11px] font-semibold text-slate-300">Değişmedi: ${escapeHtml(wP)}</div>`;
    }
  }

  tooltipEl.innerHTML = `
    <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
      <div class="min-w-0">
        <div class="font-extrabold text-sm text-white inline-flex items-center gap-1.5 truncate">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${rSt.color}"></span>
          <span class="truncate">${escapeHtml(regionName)} Bölgesi</span>
        </div>
        <div class="text-[10px] text-slate-400">${rSt.provCount} İl · ~${Math.round(rSt.validVotes || 0).toLocaleString('tr-TR')} geçerli oy</div>
      </div>
      <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/30 shrink-0">${roundTag}</span>
    </div>
    ${modeBadgeHtml}
    <div class="mt-2 space-y-0.5">${rowsHtml}</div>
    <div class="mt-1.5 pt-1.5 border-t border-slate-800 text-[10px] text-sky-300 font-semibold">
      Tıklayarak bu bölgenin illerini ve bölgesel sonucunu açın
    </div>
  `;
  tooltipEl.classList.remove('hidden');
  moveMapTooltip(event);
}

function hideMapTooltip() {
  const tooltipEl = document.getElementById('mapTooltip');
  if (tooltipEl) tooltipEl.classList.add('hidden');
}

function showDistrictTooltip(event, provId, distId, isNational = false) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || !state.sim || !state.sim.districtDemos) return;

  if (state.electionView === 'presidential' && getActivePresData()?.districtDemos?.[provId]) {
    const presSim = getActivePresData();
    const roundTag = presSim.isRunoff ? 'CB 2. Tur' : 'CB 1. Tur';
    const pDistSim = presSim.districtDemos[provId];
    const pRes = pDistSim.districtResults[distId];
    if (!pRes) return;
    const dist = pRes.district;
    const provObj = PROVINCE_MAP[provId];
    const activeMode = state.presMapMode;
    const activeCid = state.presMapCandId;
    const focusCand = activeMode === 'candidate' && presSim.candById[activeCid] ? presSim.candById[activeCid] : null;

    let focusHtml = '';
    if (focusCand) {
      const rIdx = pRes.ranked.findIndex((r) => r.id === focusCand.id);
      const rItem = rIdx >= 0 ? pRes.ranked[rIdx] : { val: 0, provVal: 0, diffProv: 0 };
      const sign = rItem.diffProv > 0.005 ? '+' : '';
      const clr = rItem.diffProv > 0.005 ? 'text-emerald-300' : rItem.diffProv < -0.005 ? 'text-rose-300' : 'text-slate-300';
      focusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-violet-400/50 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 font-extrabold text-white min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${focusCand.color}"></span>
              <span class="truncate">${escapeHtml(focusCand.name)}</span>
            </span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 shrink-0">${rIdx + 1}. Aday</span>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
            <span class="text-[11px] font-semibold ${clr}">İl: %${rItem.provVal.toFixed(2)} (${sign}${rItem.diffProv.toFixed(2)})</span>
          </div>
        </div>
      `;
    }

    const listHtml = pRes.ranked
      .slice(0, 5)
      .map((item) => {
        const c = presSim.candById[item.id];
        const sign = item.diffProv > 0.005 ? '+' : '';
        const clr = item.diffProv > 0.005 ? 'text-emerald-400' : item.diffProv < -0.005 ? 'text-rose-400' : 'text-slate-400';
        return `
          <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
              <span class="truncate text-slate-200">${escapeHtml(c.name)}</span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
              <span class="w-12 text-right text-[10.5px] ${clr}" title="İl CB ortalamasına göre fark">${sign}${item.diffProv.toFixed(1)}</span>
            </div>
          </div>
        `;
      })
      .join('');

    tooltipEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
        <div class="min-w-0">
          <div class="font-extrabold text-sm text-white truncate">${escapeHtml(dist.name)}</div>
          <div class="text-[10px] text-slate-400">${provObj ? `${provObj.plate} ${provObj.name}` : ''}${typeof DISTRICT_TO_ELECTORAL_REGION !== 'undefined' && DISTRICT_TO_ELECTORAL_REGION[dist.id] ? ` · ${DISTRICT_TO_ELECTORAL_REGION[dist.id].shortName}` : ''} · ~${typeof presValidVotesText === 'function' ? presValidVotesText(pRes.turnout, dist.votes) : dist.votes.toLocaleString('tr-TR')} geçerli oy</div>
        </div>
        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-200 border border-violet-400/30">${roundTag}</span>
      </div>
      ${focusHtml}
      <div class="mt-2 space-y-0.5">${listHtml}</div>
      <div class="mt-1.5 pt-1.5 border-t border-slate-800 text-[10px] text-slate-400">
        Tıklayarak yandaki panelde ilçe CB sonuçlarını açın
      </div>
    `;
    tooltipEl.classList.remove('hidden');
    moveMapTooltip(event);
    return;
  }

  const distSim = state.sim.districtDemos[provId];
  if (!distSim) return;
  const res = distSim.districtResults[distId];
  if (!res) return;

  const dist = res.district;
  const winP = getPartyMeta(res.winnerId);
  const baseWinP = getPartyMeta(res.baseWinnerId);
  const provObj = PROVINCE_MAP[provId];
  const sourceBadge = distSim.isPlaceholder
    ? '<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">Yer Tutucu</span>'
    : '<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 border border-emerald-400/30">2023 Gerçek</span>';

  const changeLine = res.flipped
    ? `<div class="mt-1.5 text-[10.5px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">
         El Değiştirdi: ${escapeHtml(baseWinP.short)} → ${escapeHtml(winP.short)}
       </div>`
    : '';

  const top4Html = res.ranked
    .slice(0, 4)
    .map((item) => {
      const p = getPartyMeta(item.id);
      const sign = item.diff > 0.005 ? '+' : '';
      const diffColor =
        item.diff > 0.005 ? 'text-emerald-400' : item.diff < -0.005 ? 'text-rose-400' : 'text-slate-400';
      return `
        <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
            <span class="truncate text-slate-200">${escapeHtml(p.short)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
            <span class="w-12 text-right text-[11px] ${diffColor}">${sign}${item.diff.toFixed(2)}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const activeMode = state.mapMode;
  const activePid = state.mapPartyId;
  let partyFocusHtml = '';
  if ((activeMode === 'party' || activeMode === 'partyDelta') && PARTY_MAP[activePid]) {
    const isDelta = activeMode === 'partyDelta';
    const fp = PARTY_MAP[activePid];
    const rankIdx = res.ranked.findIndex((r) => r.id === fp.id);
    const rItem = rankIdx >= 0 ? res.ranked[rankIdx] : { val: 0, base: 0, diff: 0 };
    const fSign = rItem.diff > 0.005 ? '+' : '';
    const fDiffClr =
      rItem.diff > 0.005 ? 'text-emerald-300' : rItem.diff < -0.005 ? 'text-rose-300' : 'text-slate-300';
    partyFocusHtml = `
      <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-slate-600/80 space-y-1 tabular-nums">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 font-extrabold text-white">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${fp.color}"></span>
            <span>${fp.short}</span>
          </span>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">${rankIdx + 1}. Parti</span>
        </div>
        <div class="flex items-baseline justify-between gap-2">
          ${
            isDelta
              ? `<span class="text-base font-black ${fDiffClr}">${fSign}${rItem.diff.toFixed(2)} puan</span>
                 <span class="text-[11px] font-semibold text-slate-200">%${rItem.base.toFixed(2)} → %${rItem.val.toFixed(2)}</span>`
              : `<span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
                 <span class="text-[11px] font-semibold ${fDiffClr}">Baz: %${rItem.base.toFixed(2)} (${fSign}${rItem.diff.toFixed(2)})</span>`
          }
        </div>
      </div>
    `;
  } else if (activeMode === 'alliance') {
    const aCtx = getActiveAllianceBlocks();
    const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || dist.base, null, aCtx.blocks);
    const activeFocusId = state.mapAllianceFocusId;
    const focusBlk = activeFocusId && activeFocusId !== 'all' ? aCtx.blockById[activeFocusId] || null : null;

    if (focusBlk) {
      const rankIdx = ev.ranked.findIndex((r) => r.id === focusBlk.id);
      const rItem = rankIdx >= 0 ? ev.ranked[rankIdx] : { val: 0, base: 0, diff: 0 };
      const fSign = rItem.diff > 0.005 ? '+' : '';
      const fDiffClr =
        rItem.diff > 0.005 ? 'text-emerald-300' : rItem.diff < -0.005 ? 'text-rose-300' : 'text-slate-300';
      partyFocusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-amber-400/50 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 font-extrabold text-white min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${focusBlk.color}"></span>
              <span class="truncate">${escapeHtml(focusBlk.name)}</span>
            </span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 shrink-0">${rankIdx + 1}. Blok</span>
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-base font-black text-white">%${rItem.val.toFixed(2)}</span>
            <span class="text-[11px] font-semibold ${fDiffClr}">Baz: %${rItem.base.toFixed(2)} (${fSign}${rItem.diff.toFixed(2)})</span>
          </div>
        </div>
      `;
    } else {
      const topBlocksHtml = ev.ranked
        .slice(0, 4)
        .map((item) => {
          const sign = item.diff > 0.005 ? '+' : '';
          const diffClr =
            item.diff > 0.005 ? 'text-emerald-400' : item.diff < -0.005 ? 'text-rose-400' : 'text-slate-400';
          return `
            <div class="flex items-center justify-between gap-2 py-0.5 tabular-nums">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.block.color}"></span>
                <span class="truncate text-white font-bold">${escapeHtml(item.block.short)}</span>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span class="font-bold text-white">%${item.val.toFixed(2)}</span>
                <span class="w-11 text-right text-[10.5px] ${diffClr}">${sign}${item.diff.toFixed(2)}</span>
              </div>
            </div>
          `;
        })
        .join('');
      partyFocusHtml = `
        <div class="mt-2 p-2 rounded-lg bg-slate-800/90 border border-amber-400/40 space-y-0.5">
          <div class="text-[9.5px] font-extrabold uppercase tracking-wide text-amber-300 mb-0.5">İttifak / Blok Sıralaması</div>
          ${topBlocksHtml}
        </div>
      `;
    }
  }

  tooltipEl.innerHTML = `
    <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
      <div class="min-w-0">
        <div class="font-extrabold text-sm text-white truncate">${escapeHtml(dist.name)}</div>
        <div class="text-[10px] text-slate-400">${provObj ? `${provObj.plate} ${provObj.name}` : ''}${typeof DISTRICT_TO_ELECTORAL_REGION !== 'undefined' && DISTRICT_TO_ELECTORAL_REGION[dist.id] ? ` · ${DISTRICT_TO_ELECTORAL_REGION[dist.id].shortName}` : ''} · ~${typeof presValidVotesText === 'function' ? presValidVotesText(null, res.votes ?? dist.votes) : dist.votes.toLocaleString('tr-TR')} geçerli oy</div>
      </div>
      ${sourceBadge}
    </div>
    ${changeLine}
    ${partyFocusHtml}
    <div class="mt-2 space-y-0.5">${top4Html}</div>
    <div class="mt-1.5 pt-1.5 border-t border-slate-800 text-[10px] text-slate-400">
      Tıklayarak yandaki panelde ilçe sonuçlarını açın
    </div>
  `;

  tooltipEl.classList.remove('hidden');
  moveMapTooltip(event);
}

// Katılım ve Bölgesel Bakış haritalarında il / ilçe ipuçlarına ilgili bağlam bloklarını ekler
(function enhanceMapTooltips() {
  const insertTurnoutLine = (label, val) => {
    const el = document.getElementById('mapTooltip');
    if (!el || !el.innerHTML || val === null || val === undefined || !Number.isFinite(Number(val))) return;
    el.insertAdjacentHTML(
      'afterbegin',
      `<div class="mb-1.5 px-2 py-1 rounded-md bg-teal-900/70 border border-teal-400/40 text-[11px] font-extrabold text-teal-100 tabular-nums">${label} katılımı: %${Number(val).toFixed(2)}</div>`
    );
  };
  const insertRegionSummary = (provId) => {
    const el = document.getElementById('mapTooltip');
    if (!el || !el.innerHTML || !state.sim) return;
    const isPres = state.electionView === 'presidential' && getActivePresData();
    const isRegMode = state.mapLevel === 'region';
    if (!isRegMode) return;
    const prov = PROVINCE_MAP[Number(provId)];
    const regName = prov?.region;
    if (!regName) return;
    const stats = computeMainMapRegionStats(state.sim, isPres ? getActivePresData() : null, Boolean(isPres));
    const rSt = stats.byId[regName];
    if (!rSt) return;
    const rows = rSt.ranked.slice(0, 3).map((it) => {
      const lbl = isPres ? it.cand?.name : it.party?.short;
      const col = (isPres ? it.cand?.color : it.party?.color) || '#94a3b8';
      const mvTag = !isPres && it.seats > 0 ? ` <span class="text-amber-300">(${it.seats} MV)</span>` : '';
      return `
        <div class="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
          <span class="inline-flex items-center gap-1 min-w-0 text-slate-200 truncate">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${col}"></span>
            <span class="truncate">${escapeHtml(lbl || it.id)}${mvTag}</span>
          </span>
          <span class="font-bold text-white shrink-0">%${it.val.toFixed(1)}</span>
        </div>
      `;
    }).join('');
    el.insertAdjacentHTML(
      'afterbegin',
      `
        <div class="mb-2 p-2 rounded-lg bg-slate-800/95 border border-sky-400/45 space-y-1">
          <div class="flex items-center justify-between gap-2 text-[10.5px] font-extrabold text-sky-300">
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${rSt.color}"></span>
              <span>Bölgesel Bakış: ${escapeHtml(regName)}</span>
            </span>
            <span class="text-[10px] text-slate-300">${!isPres ? `${rSt.totalSeats} MV` : `${rSt.provCount} İl`}</span>
          </div>
          <div class="space-y-0.5">${rows}</div>
        </div>
      `
    );
  };
  const baseProv = window.showMapTooltip;
  const baseDist = window.showDistrictTooltip;
  if (typeof baseProv === 'function') {
    window.showMapTooltip = function (event, provId, ...rest) {
      const r = baseProv.call(this, event, provId, ...rest);
      insertRegionSummary(provId);
      if (isTurnoutMapActive()) {
        const acc = getTurnoutMapAccessors();
        insertTurnoutLine(acc.label, acc.prov(Number(provId)));
      }
      return r;
    };
  }
  if (typeof baseDist === 'function') {
    window.showDistrictTooltip = function (event, provId, distId, ...rest) {
      const r = baseDist.call(this, event, provId, distId, ...rest);
      insertRegionSummary(provId);
      if (isTurnoutMapActive()) {
        const acc = getTurnoutMapAccessors();
        insertTurnoutLine(acc.label, acc.dist(Number(provId), distId));
      }
      return r;
    };
  }
})();
