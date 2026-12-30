'use strict';

function mapIsDigerId(id) {
  return id === 'diger' || id === 'solo_diger';
}

function mapDigerLastCmpById(aId, bId) {
  return (mapIsDigerId(aId) ? 1 : 0) - (mapIsDigerId(bId) ? 1 : 0);
}

function mapPickNonDigerRanked(ranked) {
  if (!Array.isArray(ranked) || ranked.length === 0) return null;
  for (let i = 0; i < ranked.length; i++) {
    const item = ranked[i];
    if (item && !mapIsDigerId(item.id)) return item;
  }
  return ranked[0] || null;
}

function mapBlendOnLightBase(hexColor, alpha) {
  const base = hexColor || '#94a3b8';
  const op = Math.max(0, Math.min(1, Number(alpha)));
  if (!Number.isFinite(op) || typeof d3 === 'undefined' || !d3.interpolateRgb) return base;
  return d3.interpolateRgb('#f1f5f9', base)(op);
}

function mapWinnerDefaultFill(hexColor, topPct, isMv, layer) {
  const fallback = isMv ? 30 : 40;
  const pct = Number.isFinite(Number(topPct)) ? Number(topPct) : fallback;
  const div = isMv ? 100 : 110;
  let op;
  if (layer === 'region') {
    op = Math.min(0.96, Math.max(0.72, 0.54 + pct / div));
  } else if (layer === 'focused') {
    op = Math.min(0.96, Math.max(0.58, (isMv ? 0.45 : 0.44) + pct / div));
  } else if (layer === 'district') {
    op = Math.min(0.95, Math.max(0.56, (isMv ? 0.44 : 0.42) + pct / div));
  } else {
    op = Math.min(0.95, Math.max(0.55, (isMv ? 0.45 : 0.42) + pct / div));
  }
  return mapBlendOnLightBase(hexColor, op);
}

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
  lastLayerKey: null,
  lastModeSig: null,
  lastSimRef: null,
  provPathItems: [],
  provPathById: {},
  regUnionItems: [],
  focusedDistItems: [],
  nationalDistItems: [],
  nationalBorderItems: [],
  lastProvRaiseKey: null,
  lastNatBorderRaiseKey: null,
  lastFocusedRaiseKey: null,
  lastDotsSimRef: null,
  lastDotsSig: null,
  lastLabelsSig: null,
  lastLabelsSimRef: null,
};

/**
 * Harita katmanı, görünüm veya simülasyon güncellemelerinde yumuşak fade animasyonunu yeniden tetikler.
 */
function triggerMapFade(elOrSel, className = 'map-layer-fade') {
  if (!elOrSel) return;
  const el = typeof elOrSel.node === 'function' ? elOrSel.node() : elOrSel;
  if (!el || !el.classList) return;
  el.classList.remove('map-layer-fade', 'map-data-fade', 'map-stage-enter');
  if (typeof el.getBoundingClientRect === 'function') {
    void el.getBoundingClientRect();
  }
  el.classList.add(className);
}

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
const INTENSITY_CURVE_GAMMA = { soft: 0.65, linear: 1, strong: 1.6 };

function normalizeIntensityScaleConfig(cfg) {
  const mode = cfg?.mode === 'custom' ? 'custom' : 'auto';
  const curve = cfg?.curve === 'linear' || cfg?.curve === 'strong' ? cfg.curve : 'soft';
  const minRaw = cfg?.min !== null && cfg?.min !== undefined && cfg?.min !== '' ? Number(cfg.min) : null;
  const maxRaw = cfg?.max !== null && cfg?.max !== undefined && cfg?.max !== '' ? Number(cfg.max) : null;
  const min = minRaw !== null && Number.isFinite(minRaw) ? Math.max(0, Math.min(100, minRaw)) : null;
  const max = maxRaw !== null && Number.isFinite(maxRaw) ? Math.max(0, Math.min(100, maxRaw)) : null;
  return { mode, min, max, curve, gamma: INTENSITY_CURVE_GAMMA[curve] };
}

function resolveIntensityScaleBounds(autoMin, autoMax, cfg) {
  const autoMinVal = Number.isFinite(Number(autoMin)) ? Number(autoMin) : 0;
  const autoMaxVal = Number.isFinite(Number(autoMax)) ? Number(autoMax) : 0;
  const norm = normalizeIntensityScaleConfig(cfg);
  let minVal = autoMinVal;
  let maxVal = autoMaxVal;
  if (norm.mode === 'custom') {
    if (norm.min !== null) minVal = norm.min;
    if (norm.max !== null) maxVal = norm.max;
    if (maxVal < minVal + 0.05) {
      if (minVal + 0.1 <= 100) maxVal = minVal + 0.1;
      else minVal = Math.max(0, maxVal - 0.1);
    }
  }
  const isCustom = norm.mode === 'custom' || norm.curve !== 'soft';
  return {
    minVal,
    maxVal,
    autoMinVal,
    autoMaxVal,
    mode: norm.mode,
    curve: norm.curve,
    gamma: norm.gamma,
    isCustom,
  };
}

function buildCurvedGradientCss(interpFn, gamma = 1, stops = [0, 0.25, 0.5, 0.75, 1]) {
  const g = Number.isFinite(Number(gamma)) && Number(gamma) > 0 ? Number(gamma) : 1;
  const parts = stops.map((s) => `${interpFn(Math.pow(s, g))} ${Math.round(s * 100)}%`);
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

function buildNeutralIntensityGradient(gamma = 1) {
  const interp = d3.interpolateRgbBasis(['#f8fafc', '#cbd5e1', '#64748b', '#0f172a']);
  return buildCurvedGradientCss((u) => interp(u), gamma);
}

function getMainMapIntensityScaleConfig(isPres) {
  if (typeof state === 'undefined' || !state) return null;
  return isPres ? state.presMapIntensityScale : state.mapIntensityScale;
}

function buildPartyColorScale(partyColor, minVal, maxVal, gammaOrOpts) {
  const baseHex = partyColor || '#334155';
  const parsed = d3.color(baseHex);
  const darkHex = parsed ? parsed.darker(0.65).formatHex() : baseHex;
  const lightHex = d3.interpolateRgb('#f8fafc', baseHex)(0.18);
  const interp = d3.interpolateRgbBasis(['#f8fafc', lightHex, baseHex, darkHex]);
  const rawGamma =
    typeof gammaOrOpts === 'number'
      ? gammaOrOpts
      : gammaOrOpts && typeof gammaOrOpts === 'object'
        ? gammaOrOpts.gamma ?? INTENSITY_CURVE_GAMMA[gammaOrOpts.curve]
        : 1;
  const gamma = Number.isFinite(Number(rawGamma)) && Number(rawGamma) > 0 ? Number(rawGamma) : 1;
  const gradientCss = Math.abs(gamma - 1) < 1e-4
    ? `linear-gradient(90deg, #f8fafc 0%, ${lightHex} 22%, ${baseHex} 68%, ${darkHex} 100%)`
    : buildCurvedGradientCss((u) => interp(0.06 + u * 0.94), gamma);

  const span = maxVal - minVal;
  const colorFor = (val) => {
    const v = Math.max(0, Number(val) || 0);
    if (maxVal <= 0.001) return '#f1f5f9';
    if (span < 0.05) {
      // Tüm bölgelerde oy eşitse (ör. yer tutucu ilçeler ve 0 belirsizlik) dengeli parti tonu ver
      const uniformT = Math.min(0.82, Math.max(0.24, v / 55));
      return interp(uniformT);
    }
    const rawT = Math.max(0, Math.min(1, (v - minVal) / span));
    const t = Math.abs(gamma - 1) < 1e-4 ? rawT : Math.pow(rawT, gamma);
    return interp(0.06 + t * 0.94);
  };

  return { colorFor, gradientCss, minVal, maxVal, gamma, isUniform: span < 0.05 };
}

function normalizeMapLevel(levelOrIsDist) {
  if (levelOrIsDist === 'region' || levelOrIsDist === 'province' || levelOrIsDist === 'district') {
    return levelOrIsDist;
  }
  return levelOrIsDist ? 'district' : 'province';
}

function computeMainMapWinnerIntensityStats(sim, levelOrIsDist, activeRegionFocus, zoomedPid, precomputedRegionStats) {
  const level = normalizeMapLevel(levelOrIsDist);
  const regFocus = activeRegionFocus && activeRegionFocus !== 'all' ? activeRegionFocus : null;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let minPartyId = null;
  let maxPartyId = null;
  let totalCount = 0;

  const visit = (res, label) => {
    const top0 = mapPickNonDigerRanked(res?.ranked);
    if (!top0) return;
    const val = Number(top0.val);
    if (!Number.isFinite(val)) return;
    const wId = (res.winnerId && !mapIsDigerId(res.winnerId)) ? res.winnerId : top0.id;
    totalCount += 1;
    if (val < minVal) {
      minVal = val;
      minLabel = label;
      minPartyId = wId;
    }
    if (val > maxVal) {
      maxVal = val;
      maxLabel = label;
      maxPartyId = wId;
    }
  };

  if (zoomedPid && sim?.districtDemos?.[zoomedPid]) {
    const dSim = sim.districtDemos[zoomedPid];
    const provName = dSim.provName || PROVINCE_MAP[zoomedPid]?.name || '';
    for (const dist of dSim.districts || []) {
      const res = dSim.districtResults?.[dist.id];
      visit(res, provName ? `${provName} · ${dist.name}` : dist.name);
    }
  } else if (level === 'region' && !regFocus) {
    const rStats = precomputedRegionStats || computeMainMapRegionStats(sim, null, false);
    for (const rSt of rStats?.list || []) {
      visit(rSt, rSt.id);
    }
  } else if (level === 'district') {
    const demos = sim?.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const pid = Number(pk);
      if (regFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== regFocus) continue;
      const dSim = demos[pk];
      const provShort = dSim.provName || PROVINCE_MAP[pid]?.name || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults?.[dist.id];
        visit(res, provShort ? `${provShort} · ${dist.name}` : dist.name);
      }
    }
  } else {
    for (const prov of PROVINCES) {
      if (regFocus && (prov.region || 'Marmara') !== regFocus) continue;
      const res = sim?.provinceResults?.[prov.id];
      visit(res, prov.name);
    }
  }

  if (totalCount === 0 || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    minVal = 0;
    maxVal = 0;
  }

  const resolved = resolveIntensityScaleBounds(minVal, maxVal, getMainMapIntensityScaleConfig(false));
  const scaleCache = {};
  const colorFor = (partyId, val) => {
    const baseColor = PARTY_MAP[partyId]?.color || '#94a3b8';
    if (!scaleCache[partyId || '_default']) {
      scaleCache[partyId || '_default'] = buildPartyColorScale(baseColor, resolved.minVal, resolved.maxVal, resolved.gamma);
    }
    return scaleCache[partyId || '_default'].colorFor(val);
  };

  return {
    minVal: resolved.minVal,
    maxVal: resolved.maxVal,
    autoMinVal: resolved.autoMinVal,
    autoMaxVal: resolved.autoMaxVal,
    curve: resolved.curve,
    gamma: resolved.gamma,
    isCustom: resolved.isCustom,
    gradientCss: buildNeutralIntensityGradient(resolved.gamma),
    minLabel,
    maxLabel,
    minPartyId,
    maxPartyId,
    totalCount,
    colorFor,
    isUniform: resolved.maxVal - resolved.minVal < 0.05,
  };
}

function computeMainMapPresWinnerIntensityStats(presSim, levelOrIsDist, activeRegionFocus, zoomedPid, precomputedRegionStats) {
  const level = normalizeMapLevel(levelOrIsDist);
  const regFocus = activeRegionFocus && activeRegionFocus !== 'all' ? activeRegionFocus : null;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let minCandId = null;
  let maxCandId = null;
  let totalCount = 0;

  const visit = (res, label) => {
    const top0 = res?.ranked?.[0];
    if (!top0) return;
    const val = Number(top0.val);
    if (!Number.isFinite(val)) return;
    const wId = res.winnerId || top0.id;
    totalCount += 1;
    if (val < minVal) {
      minVal = val;
      minLabel = label;
      minCandId = wId;
    }
    if (val > maxVal) {
      maxVal = val;
      maxLabel = label;
      maxCandId = wId;
    }
  };

  if (zoomedPid && presSim?.districtDemos?.[zoomedPid]) {
    const dSim = presSim.districtDemos[zoomedPid];
    const provName = dSim.provName || PROVINCE_MAP[zoomedPid]?.name || '';
    for (const dist of dSim.districts || []) {
      const res = dSim.districtResults?.[dist.id];
      visit(res, provName ? `${provName} · ${dist.name}` : dist.name);
    }
  } else if (level === 'region' && !regFocus) {
    const rStats = precomputedRegionStats || computeMainMapRegionStats(state.sim, presSim, true);
    for (const rSt of rStats?.list || []) {
      visit(rSt, rSt.id);
    }
  } else if (level === 'district') {
    const demos = presSim?.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const pid = Number(pk);
      if (regFocus && (PROVINCE_MAP[pid]?.region || 'Marmara') !== regFocus) continue;
      const dSim = demos[pk];
      const provShort = dSim.provName || PROVINCE_MAP[pid]?.name || '';
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults?.[dist.id];
        visit(res, provShort ? `${provShort} · ${dist.name}` : dist.name);
      }
    }
  } else {
    for (const prov of PROVINCES) {
      if (regFocus && (prov.region || 'Marmara') !== regFocus) continue;
      const res = presSim?.provinceResults?.[prov.id];
      visit(res, prov.name);
    }
  }

  if (totalCount === 0 || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    minVal = 0;
    maxVal = 0;
  }

  const resolved = resolveIntensityScaleBounds(minVal, maxVal, getMainMapIntensityScaleConfig(true));
  const scaleCache = {};
  const colorFor = (candId, val) => {
    const baseColor = presSim?.candById?.[candId]?.color || '#94a3b8';
    const key = candId || '_default';
    if (!scaleCache[key]) {
      scaleCache[key] = buildPartyColorScale(baseColor, resolved.minVal, resolved.maxVal, resolved.gamma);
    }
    return scaleCache[key].colorFor(val);
  };

  return {
    minVal: resolved.minVal,
    maxVal: resolved.maxVal,
    autoMinVal: resolved.autoMinVal,
    autoMaxVal: resolved.autoMaxVal,
    curve: resolved.curve,
    gamma: resolved.gamma,
    isCustom: resolved.isCustom,
    gradientCss: buildNeutralIntensityGradient(resolved.gamma),
    minLabel,
    maxLabel,
    minCandId,
    maxCandId,
    totalCount,
    colorFor,
    isUniform: resolved.maxVal - resolved.minVal < 0.05,
  };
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
    totalSeats: getEffectiveSeatsTotal(sim)?.[partyId] || 0,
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
    totalSeats: getEffectiveSeatsTotal(sim)?.[partyId] || 0,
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
      const effPrSeats = getEffectiveUnitSeats(pr);
      for (const party of activeParties) {
        const pid = party.id;
        simSums[pid] = (simSums[pid] || 0) + (pr.simVotes?.[pid] || 0) * w;
        const bPct = pr.effBase?.[pid] ?? p.base?.[pid] ?? 0;
        baseSums[pid] = (baseSums[pid] || 0) + bPct * w;
      }
      for (const party of PARTIES) {
        const pid = party.id;
        const sVal = effPrSeats[pid] || 0;
        if (sVal > 0) seats[pid] = (seats[pid] || 0) + sVal;
      }
    }
    const activePartySet = new Set(activeParties.map((party) => party.id));
    const simVotes = {};
    const baseVotes = {};
    const ranked = PARTIES
      .filter((party) => activePartySet.has(party.id) || (seats[party.id] || 0) > 0)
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
      .sort((a, b) => mapDigerLastCmpById(a.id, b.id) || b.val - a.val || b.seats - a.seats);
    const baseRanked = ranked.slice().sort((a, b) => mapDigerLastCmpById(a.id, b.id) || b.base - a.base);
    const winnerId = mapPickNonDigerRanked(ranked)?.id || null;
    const baseWinnerId = mapPickNonDigerRanked(baseRanked)?.id || null;
    const seatSorted = ranked
      .filter((x) => x.seats > 0 && !mapIsDigerId(x.id))
      .sort((a, b) => b.seats - a.seats || b.val - a.val);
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
    .sort((a, b) => mapDigerLastCmpById(a.id, b.id) || b.val - a.val);

  const baseRanked = ranked.slice().sort((a, b) => mapDigerLastCmpById(a.id, b.id) || b.base - a.base);
  const winner = mapPickNonDigerRanked(ranked);
  const baseWinner = mapPickNonDigerRanked(baseRanked);

  return {
    ranked,
    winner,
    baseWinner,
    flipped: Boolean(winner && baseWinner && winner.id !== baseWinner.id),
  };
}

function computeMainMapAllianceStats(
  sim,
  levelOrIsDist,
  focusId = 'all',
  activeRegionFocus = null,
  zoomedPid = null,
  precomputedRegionStats = null
) {
  const level = normalizeMapLevel(levelOrIsDist);
  const regFocus = activeRegionFocus && activeRegionFocus !== 'all' ? activeRegionFocus : null;
  const ctx = getActiveAllianceBlocks();
  const focusBlock = focusId && focusId !== 'all' && !mapIsDigerId(focusId) ? ctx.blockById[focusId] || null : null;
  const effFocusId = focusBlock ? focusBlock.id : 'all';

  const winnersCount = Object.fromEntries(ctx.blocks.map((b) => [b.id, 0]));
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let firstCount = 0;
  let flippedCount = 0;
  let totalCount = 0;

  let winMinVal = Infinity;
  let winMaxVal = -Infinity;
  let winMinLabel = '—';
  let winMaxLabel = '—';
  let winMinBlockId = null;
  let winMaxBlockId = null;
  let winTotalCount = 0;

  const visitWinIntensity = (ev, label) => {
    const w = ev?.winner;
    if (!w || mapIsDigerId(w.id)) return;
    const val = Number(w.val);
    if (!Number.isFinite(val)) return;
    winTotalCount += 1;
    if (val < winMinVal) {
      winMinVal = val;
      winMinLabel = label;
      winMinBlockId = w.id;
    }
    if (val > winMaxVal) {
      winMaxVal = val;
      winMaxLabel = label;
      winMaxBlockId = w.id;
    }
  };

  if (level === 'district') {
    const demos = sim.districtDemos || {};
    for (const pk of Object.keys(demos)) {
      const pid = Number(pk);
      const dSim = demos[pk];
      const provShort = dSim.provName || PROVINCE_MAP[pid]?.name || '';
      const inRegScope = !regFocus || (PROVINCE_MAP[pid]?.region || 'Marmara') === regFocus;
      for (const dist of dSim.districts || []) {
        const res = dSim.districtResults[dist.id];
        if (!res) continue;
        totalCount += 1;
        const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || dist.base, null, ctx.blocks);
        if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
        if (ev.flipped) flippedCount += 1;
        if (!focusBlock && !zoomedPid && inRegScope) {
          visitWinIntensity(ev, provShort ? `${provShort} · ${dist.name}` : dist.name);
        }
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
    const rStats = precomputedRegionStats || computeMainMapRegionStats(sim, null, false);
    for (const rSt of rStats.list) {
      totalCount += 1;
      const ev = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, ctx.blocks);
      if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
      if (ev.flipped) flippedCount += 1;
      if (!focusBlock && !zoomedPid && (!regFocus || rSt.id === regFocus)) {
        visitWinIntensity(ev, rSt.id);
      }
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
      const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || prov.base, getEffectiveUnitSeats(res), ctx.blocks);
      if (ev.winner) winnersCount[ev.winner.id] = (winnersCount[ev.winner.id] || 0) + 1;
      if (ev.flipped) flippedCount += 1;
      if (!focusBlock && !zoomedPid && (!regFocus || (prov.region || 'Marmara') === regFocus)) {
        visitWinIntensity(ev, prov.name);
      }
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

  if (!focusBlock && zoomedPid && sim?.districtDemos?.[zoomedPid]) {
    const dSim = sim.districtDemos[zoomedPid];
    const provName = dSim.provName || PROVINCE_MAP[zoomedPid]?.name || '';
    for (const dist of dSim.districts || []) {
      const res = dSim.districtResults?.[dist.id];
      if (!res) continue;
      const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || dist.base, null, ctx.blocks);
      visitWinIntensity(ev, provName ? `${provName} · ${dist.name}` : dist.name);
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  let winnerIntensity = null;
  if (!focusBlock) {
    if (winTotalCount === 0 || !Number.isFinite(winMinVal) || !Number.isFinite(winMaxVal)) {
      winMinVal = 0;
      winMaxVal = 0;
    }
    const resolvedWin = resolveIntensityScaleBounds(winMinVal, winMaxVal, getMainMapIntensityScaleConfig(false));
    const scaleCache = {};
    const colorFor = (blockId, val) => {
      const blk = blockId ? ctx.blockById[blockId] : null;
      const baseColor = blk?.color || '#94a3b8';
      const cacheKey = blockId || '_default';
      if (!scaleCache[cacheKey]) {
        scaleCache[cacheKey] = buildPartyColorScale(baseColor, resolvedWin.minVal, resolvedWin.maxVal, resolvedWin.gamma);
      }
      return scaleCache[cacheKey].colorFor(val);
    };
    winnerIntensity = {
      minVal: resolvedWin.minVal,
      maxVal: resolvedWin.maxVal,
      autoMinVal: resolvedWin.autoMinVal,
      autoMaxVal: resolvedWin.autoMaxVal,
      curve: resolvedWin.curve,
      gamma: resolvedWin.gamma,
      isCustom: resolvedWin.isCustom,
      gradientCss: buildNeutralIntensityGradient(resolvedWin.gamma),
      minLabel: winMinLabel,
      maxLabel: winMaxLabel,
      minBlockId: winMinBlockId,
      maxBlockId: winMaxBlockId,
      totalCount: winTotalCount,
      colorFor,
      isUniform: resolvedWin.maxVal - resolvedWin.minVal < 0.05,
    };
  }

  const nationalPct = focusBlock
    ? focusBlock.members.reduce((acc, m) => acc + (sim.weightedNational?.[m] || 0), 0)
    : 0;
  const effNatSeats = getEffectiveSeatsTotal(sim);
  const totalSeats = focusBlock
    ? focusBlock.members.reduce((acc, m) => acc + (effNatSeats[m] || 0), 0)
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
    winnerIntensity,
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
    ]);

  configureSmoothMapZoom(svg, mapRuntime.rootG, zoomBehavior);
  attachMapTouchLongPressTooltips(svg.node(), {
    onRegion: (ev, rName) => showGeoRegionTooltip(ev, rName),
    onDistrict: (ev, provId, distId) => showDistrictTooltip(ev, provId, distId, true),
    onProvince: (ev, provId) => showMapTooltip(ev, provId),
  });
  mapRuntime.zoomBehavior = zoomBehavior;
  mapRuntime.nationalDistrictsBuilt = false;
  mapRuntime.focusedProvId = null;
  mapRuntime.initialized = true;

  renderLocalSvgMap();
}

/* ========================================================================= */
/* DOKUNMATİK PAN/ZOOM VE AKICI TOOLTIP YARDIMCILARI                         */
/* ========================================================================= */
let _lastMapTouchTs = 0;
let _suppressMapClickUntil = 0;
let _tooltipRafId = null;
let _tooltipPendingEvent = null;
let _tooltipPendingTouch = false;
let _activeTouchTipTimer = null;
let _globalTooltipGuardsReady = false;

function isTouchTooltipBlocked() {
  return Date.now() - _lastMapTouchTs < 550;
}

function isTouchLikeEvent(event) {
  if (!event) return false;
  if (event._fromLongPress) return true;
  if (event.touches || event.changedTouches) return true;
  if (event.pointerType === 'touch') return true;
  if (event.sourceCapabilities && event.sourceCapabilities.firesTouchEvents) return true;
  return false;
}

function cancelActiveTouchTooltipTimer() {
  if (_activeTouchTipTimer) {
    clearTimeout(_activeTouchTipTimer);
    _activeTouchTipTimer = null;
  }
}

function ensureGlobalMapTooltipTouchGuards() {
  if (_globalTooltipGuardsReady || typeof document === 'undefined') return;
  _globalTooltipGuardsReady = true;

  document.addEventListener(
    'touchstart',
    () => {
      _lastMapTouchTs = Date.now();
    },
    { capture: true, passive: true }
  );

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') _lastMapTouchTs = Date.now();
      const target = e.target;
      const tip = document.getElementById('mapTooltip');
      if (!tip || tip.classList.contains('hidden')) return;
      if (tip.contains(target)) return;
      if (target && typeof target.closest === 'function' && target.closest('.map-zoom-svg')) return;
      hideMapTooltip();
    },
    { capture: true, passive: true }
  );

  if (typeof window !== 'undefined') {
    window.addEventListener(
      'scroll',
      () => {
        if (window.innerWidth < 1024 || Date.now() - _lastMapTouchTs < 1200) {
          hideMapTooltip();
        }
      },
      { passive: true }
    );
  }
}

function configureSmoothMapZoom(svg, rootG, zoomBehavior, opts = {}) {
  if (!svg || !rootG || !zoomBehavior) return zoomBehavior;
  ensureGlobalMapTooltipTouchGuards();

  const onTransform = typeof opts.onTransform === 'function' ? opts.onTransform : null;
  const svgNode = svg.node ? svg.node() : null;
  let rafId = null;
  let pendingTransform = null;
  let startTransform = null;
  let panActivated = false;

  const flushTransform = () => {
    rafId = null;
    if (!pendingTransform) return;
    const t = pendingTransform;
    pendingTransform = null;
    rootG.attr('transform', t);
  };

  if (svgNode) {
    svg.classed('map-zoom-svg', true);
  }
  rootG.classed('map-zoom-root', true);

  zoomBehavior
    .clickDistance(8)
    .filter((event) => {
      // Sağ tık ve ikincil fare düğmelerini yok say; dokunmatik/tekerlek/sol tık akıcı çalışsın
      if (event.type === 'mousedown' || event.type === 'pointerdown') {
        if (event.button && event.button !== 0) return false;
      }
      if (event.type === 'touchstart' && event.touches && event.touches.length > 0) {
        _lastMapTouchTs = Date.now();
        if (event.touches.length >= 2) {
          cancelActiveTouchTooltipTimer();
          hideMapTooltip();
        }
      }
      return !event.ctrlKey || event.type === 'wheel';
    })
    .on('start', (event) => {
      const t = event && event.transform;
      startTransform = t ? { k: t.k, x: t.x, y: t.y } : null;
      panActivated = false;
      if (event && event.sourceEvent) {
        if (event.sourceEvent.type === 'touchstart' || event.sourceEvent.pointerType === 'touch') {
          _lastMapTouchTs = Date.now();
        }
      }
    })
    .on('zoom', (event) => {
      const t = event.transform;
      pendingTransform = t;
      if (onTransform) onTransform(pendingTransform);
      if (!panActivated) {
        const moved =
          !startTransform ||
          Math.abs(t.x - startTransform.x) > 3 ||
          Math.abs(t.y - startTransform.y) > 3 ||
          Math.abs(t.k - startTransform.k) > 0.001;
        if (moved) {
          panActivated = true;
          hideMapTooltip();
          if (svgNode) svgNode.classList.add('is-map-panning');
        }
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(flushTransform);
      }
    })
    .on('end', () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      flushTransform();
      panActivated = false;
      startTransform = null;
      if (svgNode) svgNode.classList.remove('is-map-panning');
    });

  svg.call(zoomBehavior).on('dblclick.zoom', null);
  return zoomBehavior;
}

function attachMapTouchLongPressTooltips(svgNode, handlers = {}) {
  if (!svgNode || svgNode._touchLongPressBound) return;
  svgNode._touchLongPressBound = true;
  ensureGlobalMapTooltipTouchGuards();

  let startX = 0;
  let startY = 0;
  let activeTarget = null;
  let triggered = false;

  const cancel = () => {
    cancelActiveTouchTooltipTimer();
    activeTarget = null;
  };

  svgNode.addEventListener(
    'touchstart',
    (e) => {
      _lastMapTouchTs = Date.now();
      triggered = false;
      if (!e.touches || e.touches.length !== 1) {
        cancel();
        hideMapTooltip();
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      activeTarget = e.target;

      cancelActiveTouchTooltipTimer();
      _activeTouchTipTimer = setTimeout(() => {
        _activeTouchTipTimer = null;
        if (!activeTarget || typeof activeTarget.closest !== 'function') return;
        const synthEvent = {
          clientX: startX,
          clientY: startY,
          pointerType: 'touch',
          _fromLongPress: true,
        };
        let shown = false;

        if (typeof handlers.onLongPressTarget === 'function') {
          shown = Boolean(handlers.onLongPressTarget(synthEvent, activeTarget));
        } else {
          const distEl = activeTarget.closest('[data-dist-id]');
          const provEl = activeTarget.closest('[data-prov-id]');
          const regEl = activeTarget.closest('[data-geo-region]');

          if (distEl && handlers.onDistrict) {
            const pId = Number(distEl.getAttribute('data-prov-id') || (provEl && provEl.getAttribute('data-prov-id')));
            const dId = distEl.getAttribute('data-dist-id');
            if (Number.isFinite(pId) && dId) {
              handlers.onDistrict(synthEvent, pId, dId);
              shown = true;
            }
          } else if (regEl && handlers.onRegion) {
            const rName = regEl.getAttribute('data-geo-region');
            if (rName) {
              handlers.onRegion(synthEvent, rName);
              shown = true;
            }
          } else if (provEl && handlers.onProvince) {
            const pId = Number(provEl.getAttribute('data-prov-id'));
            if (Number.isFinite(pId)) {
              handlers.onProvince(synthEvent, pId);
              shown = true;
            }
          }
        }

        if (shown) {
          triggered = true;
          _suppressMapClickUntil = Date.now() + 500;
        }
      }, 280);
    },
    { passive: true }
  );

  svgNode.addEventListener(
    'touchmove',
    (e) => {
      if (!e.touches || e.touches.length !== 1) {
        cancel();
        return;
      }
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (dx * dx + dy * dy > 64) {
        cancel();
        if (triggered) {
          hideMapTooltip();
          triggered = false;
        }
      }
    },
    { passive: true }
  );

  svgNode.addEventListener('touchend', cancel, { passive: true });
  svgNode.addEventListener('touchcancel', cancel, { passive: true });
  svgNode.addEventListener(
    'click',
    (e) => {
      if (Date.now() < _suppressMapClickUntil) {
        _suppressMapClickUntil = 0;
        e.stopPropagation();
        e.preventDefault();
      } else if (isTouchTooltipBlocked()) {
        hideMapTooltip();
      }
    },
    true
  );
}

if (typeof window !== 'undefined') {
  window.configureSmoothMapZoom = configureSmoothMapZoom;
  window.attachMapTouchLongPressTooltips = attachMapTouchLongPressTooltips;
  window.isTouchTooltipBlocked = isTouchTooltipBlocked;
}

function zoomMainMap(factor) {
  if (!mapRuntime.svg || !mapRuntime.zoomBehavior) return;
  mapRuntime.svg.transition().duration(220).call(mapRuntime.zoomBehavior.scaleBy, factor);
}

function resetMainMapZoom(clearFocusedProvince = true) {
  const isRegMode = state.mapLevel === 'region';
  const wasZoomedProv = state.zoomedProvinceId !== null;
  if (
    clearFocusedProvince &&
    (state.selectedProvinceId !== null || state.zoomedProvinceId !== null || state.selectedRegionId !== null || state.selectedDistrictId !== null)
  ) {
    state.selectedProvinceId = null;
    state.zoomedProvinceId = null;
    state.selectedRegionId = null;
    state.selectedDistrictId = null;
    mapRuntime.focusedProvId = null;
    if (isRegMode && state.mapRegionFocus && state.mapRegionFocus !== 'all') {
      state.regionSideView = true;
    } else {
      state.regionSideView = false;
    }
    if (typeof renderSummaryCards === 'function') renderSummaryCards();
    updateMapVisuals();
    if (typeof renderProvinceDetail === 'function') renderProvinceDetail();
    if (typeof renderDistrictDemoPanel === 'function') renderDistrictDemoPanel();
    if (typeof renderTableBody === 'function') renderTableBody();
    if (typeof renderMilliBakiyeInspector === 'function') renderMilliBakiyeInspector();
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
  hideMapTooltip();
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

function setMapAttrCached(el, prop, attr, val) {
  const s = val === null || val === undefined ? null : String(val);
  if (el[prop] === s) return;
  el[prop] = s;
  if (s === null) el.removeAttribute(attr);
  else el.setAttribute(attr, s);
}

function raiseElementIfNeeded(parentEl, el) {
  if (parentEl && el && parentEl.lastElementChild !== el) {
    parentEl.appendChild(el);
  }
}

function invalidateMainMapAttrCache() {
  for (const list of [
    mapRuntime.provPathItems,
    mapRuntime.focusedDistItems,
    mapRuntime.nationalDistItems,
    mapRuntime.nationalBorderItems,
  ]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const el = item.el;
      if (!el) continue;
      el._cFill = undefined;
      el._cFillOp = undefined;
      el._cStroke = undefined;
      el._cStrokeW = undefined;
      el._cFilter = undefined;
    }
  }
  if (Array.isArray(mapRuntime.regUnionItems)) {
    for (const reg of mapRuntime.regUnionItems) {
      if (reg.el) reg.el._cOp = undefined;
      for (const fEl of reg.fills || []) {
        fEl._cFill = undefined;
      }
    }
  }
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
  const provSel = mapRuntime.provincesG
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

  mapRuntime.provPathItems = [];
  mapRuntime.provPathById = {};
  provSel.each(function (d) {
    const item = { el: this, pid: d.id, region: d.region || 'Marmara' };
    mapRuntime.provPathItems.push(item);
    mapRuntime.provPathById[d.id] = item;
  });
  mapRuntime.lastProvRaiseKey = null;
  mapRuntime.lastDotsSig = null;
  mapRuntime.lastLabelsSig = null;

  // Bölgesel Bakış birleşik bölge katmanı (aynı bölgedeki iller iç çizgisiz tek gövde olarak çizilir)
  const regionList = typeof SIM_GEO_REGIONS !== 'undefined'
    ? SIM_GEO_REGIONS
    : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  mapRuntime.regionCentroids = {};
  mapRuntime.regUnionItems = [];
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
      const fillNodes = rg.selectAll('path.reg-union-fill')
        .data(rProvs, (d) => d.id)
        .join('path')
        .attr('class', 'reg-union-fill')
        .attr('d', (d) => d._d)
        .attr('stroke-width', 0.95)
        .nodes();

      mapRuntime.regUnionItems.push({ el: rg.node(), region: rName, fills: fillNodes });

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
    mapRuntime.focusedDistItems = [];
    mapRuntime.focusedProvId = null;
    mapRuntime.lastFocusedRaiseKey = null;
    return null;
  }

  if (mapRuntime.focusedProvId !== provId) {
    mapRuntime.focusedDistrictsG.selectAll('*').remove();
    const fSel = mapRuntime.focusedDistrictsG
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

    mapRuntime.focusedDistItems = [];
    fSel.each(function (d) {
      mapRuntime.focusedDistItems.push({ el: this, did: d.id, pid: cfg.provId });
    });
    mapRuntime.focusedProvId = provId;
    mapRuntime.lastFocusedRaiseKey = null;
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

  const natSel = mapRuntime.nationalDistrictsG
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
    .on('click', (event, d) => {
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

  mapRuntime.nationalDistItems = [];
  natSel.each(function (d) {
    const pid = Number(d.provId);
    mapRuntime.nationalDistItems.push({
      el: this,
      pid,
      did: d.id,
      region: PROVINCE_MAP[pid]?.region || 'Marmara',
    });
  });

  // Üstüne 81 ilin dış sınır çizgilerini ekle
  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const borderItems = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    id: p.id,
    d: svgData[p.id].d,
  }));

  const borderSel = mapRuntime.nationalBordersG
    .selectAll('path.national-province-border')
    .data(borderItems, (d) => d.id)
    .join('path')
    .attr('class', 'national-province-border')
    .attr('data-border-prov-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.35);

  mapRuntime.nationalBorderItems = [];
  borderSel.each(function (d) {
    const pid = Number(d.id);
    mapRuntime.nationalBorderItems.push({
      el: this,
      pid,
      region: PROVINCE_MAP[pid]?.region || 'Marmara',
    });
  });
  mapRuntime.lastNatBorderRaiseKey = null;

  mapRuntime.nationalDistrictsBuilt = true;
}

function updateMapVisualsBase() {
  if (!mapRuntime.initialized || !state.sim) return;
  if (state.electionView !== 'presidential' && state.mapMode === 'parliament') return;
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
    const parentEl = mapRuntime.focusedDistrictsG.node();
    const selDid = state.selectedDistrictId;
    let selEl = null;
    const fRaiseKey = `${cfg.provId}|${activeRegionObj ? activeRegionObj.id : ''}|${selDid || ''}`;
    const needRaise = mapRuntime.lastFocusedRaiseKey !== fRaiseKey;

    for (const item of mapRuntime.focusedDistItems) {
      const { el, did } = item;
      const baseOp = opacityFn(did);
      const inReg = regionHighlightSet ? regionHighlightSet.has(did) : false;
      const op = regionHighlightSet ? (inReg ? Math.max(0.92, baseOp) : 0.2) : baseOp;
      const stroke = did === selDid ? '#0f172a' : regionHighlightSet ? (inReg ? '#0f172a' : 'rgba(255,255,255,0.65)') : '#ffffff';
      const sw = did === selDid ? selStroke : inReg ? regStroke : baseStroke;

      setMapAttrCached(el, '_cFill', 'fill', fillFn(did));
      setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
      setMapAttrCached(el, '_cStroke', 'stroke', stroke);
      setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
      if (needRaise && regionHighlightSet && inReg && did !== selDid && parentEl) {
        parentEl.appendChild(el);
      }
      if (did === selDid) selEl = el;
    }
    if (needRaise) {
      if (selEl) raiseElementIfNeeded(parentEl, selEl);
      mapRuntime.lastFocusedRaiseKey = fRaiseKey;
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
    const presResolvedScale = isSingleCand
      ? resolveIntensityScaleBounds(presStats.minVal, presStats.maxVal, getMainMapIntensityScaleConfig(true))
      : null;
    const presScale = isSingleCand && presResolvedScale
      ? buildPartyColorScale(presStats.cand.color, presResolvedScale.minVal, presResolvedScale.maxVal, presResolvedScale.gamma)
      : null;
    const isPresWinnerMode = state.presMapMode === 'winner';
    const presWinnerStyle =
      state.presMapWinnerStyle === 'solid' || state.presMapWinnerStyle === 'intensity'
        ? state.presMapWinnerStyle
        : 'default';
    const isPresWinnerSolid = isPresWinnerMode && presWinnerStyle === 'solid';
    const isPresWinnerIntensity = isPresWinnerMode && presWinnerStyle === 'intensity';
    const presWinnerIntensityStats = isPresWinnerIntensity
      ? computeMainMapPresWinnerIntensityStats(presSim, presStatsLevel, presRegionFocus, zoomedPid, presRegionStats)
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

      const selDid = state.selectedDistrictId;
      for (const item of mapRuntime.nationalDistItems) {
        const { el, pid, did, region } = item;
        const outsideFocus = isPresRegionMode && presRegionFocus && region !== presRegionFocus;
        let fill = '#e2e8f0';
        let op = 0.5;
        if (outsideFocus) {
          fill = '#cbd5e1';
          op = 0.2;
        } else {
          const res = presSim.districtDemos?.[pid]?.districtResults?.[did];
          if (res) {
            if (isSingleCand) fill = presScale.colorFor(res.simVotes[activeCandId] || 0);
            else if (isPresWinnerIntensity && presWinnerIntensityStats) {
              fill = presWinnerIntensityStats.colorFor(res.winnerId, res.ranked?.[0]?.val ?? 0);
            } else {
              const winC = presSim.candById[res.winnerId];
              const baseCol = winC ? winC.color : '#94a3b8';
              fill = isPresWinnerSolid ? baseCol : mapWinnerDefaultFill(baseCol, res.ranked?.[0]?.val, false, 'district');
            }
            op = isPresWinnerSolid ? 0.94 : 0.96;
          }
        }
        const isSel = did === selDid;
        const inRegD = !outsideFocus && Boolean(activeRegionDistSet && activeRegionDistSet.has(did));
        const stroke = outsideFocus ? 'rgba(248,250,252,0.45)' : (isSel || inRegD) ? '#0f172a' : 'rgba(255,255,255,0.85)';
        const sw = isSel ? 1.6 : inRegD ? 1.15 : 0.45;
        setMapAttrCached(el, '_cFill', 'fill', fill);
        setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
        setMapAttrCached(el, '_cStroke', 'stroke', stroke);
        setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
      }

      const selPid = state.selectedProvinceId;
      const borderParent = mapRuntime.nationalBordersG.node();
      const natRaiseKey = `${selPid || ''}`;
      let selBorderEl = null;
      for (const bItem of mapRuntime.nationalBorderItems) {
        const { el, pid, region } = bItem;
        const isSelP = pid === selPid;
        const stroke = isSelP ? '#0f172a' : (presRegionFocus ? (region === presRegionFocus ? '#ffffff' : 'rgba(248,250,252,0.35)') : '#ffffff');
        const sw = isSelP ? 2.4 : (presRegionFocus && region === presRegionFocus ? 1.65 : 1.3);
        setMapAttrCached(el, '_cStroke', 'stroke', stroke);
        setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
        if (isSelP) selBorderEl = el;
      }
      if (mapRuntime.lastNatBorderRaiseKey !== natRaiseKey) {
        if (selBorderEl) raiseElementIfNeeded(borderParent, selBorderEl);
        mapRuntime.lastNatBorderRaiseKey = natRaiseKey;
      }

      if (badge) {
        const styleSfx = isPresWinnerIntensity && presWinnerIntensityStats
          ? ` · Yoğunluk (%${presWinnerIntensityStats.minVal.toFixed(1)} – %${presWinnerIntensityStats.maxVal.toFixed(1)})`
          : isPresWinnerSolid ? ' · Klasik' : '';
        if (isPresRegionMode) {
          badge.textContent = `973 İlçe · CB (${roundTag}) · Bölgesel Bakış: ${presRegionFocus}${styleSfx}`;
        } else {
          badge.textContent = isSingleCand && presScale
            ? `973 İlçe · CB (${roundTag}) · ${presStats.cand.name} (%${presScale.minVal.toFixed(1)} – %${presScale.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`
            : `973 İlçe · Cumhurbaşkanlığı ${roundTag} Kazanan${styleSfx} · Yakınlaştırma: Fare Tekerleği`;
        }
      }
    } else if (isPresRegionMode && !presRegionFocus && !zoomedPid && mapRuntime.regionsMergedG) {
      mapRuntime.nationalDistrictsG.style('display', 'none');
      mapRuntime.nationalBordersG.style('display', 'none');
      mapRuntime.provincesG.style('display', 'none');
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      mapRuntime.dotsG.style('display', 'none');
      mapRuntime.regionsMergedG.style('display', null);

      for (const reg of mapRuntime.regUnionItems) {
        const rSt = presRegionStats?.byId?.[reg.region];
        let fillCol = '#94a3b8';
        let op = 0.85;
        if (isSingleCand && presScale && rSt) {
          fillCol = presScale.colorFor(rSt.simVotes?.[activeCandId] || 0);
          op = 0.96;
        } else if (isPresWinnerIntensity && presWinnerIntensityStats && rSt) {
          const topPct = rSt.ranked?.[0]?.val ?? 0;
          fillCol = presWinnerIntensityStats.colorFor(rSt.winnerId, topPct);
          op = 0.96;
        } else if (isPresWinnerSolid) {
          const winC = rSt?.winnerId ? presSim.candById[rSt.winnerId] : null;
          fillCol = winC ? winC.color : '#94a3b8';
          op = 0.94;
        } else {
          const winC = rSt?.winnerId ? presSim.candById[rSt.winnerId] : null;
          const baseCol = winC ? winC.color : '#94a3b8';
          const topPct = rSt?.ranked?.[0]?.val;
          fillCol = mapWinnerDefaultFill(baseCol, topPct, false, 'region');
          op = 0.96;
        }
        setMapAttrCached(reg.el, '_cOp', 'opacity', op);
        for (const fEl of reg.fills) {
          setMapAttrCached(fEl, '_cFill', 'fill', fillCol);
          setMapAttrCached(fEl, '_cStroke', 'stroke', fillCol);
        }
      }

      if (badge) {
        const styleSfx = isPresWinnerIntensity && presWinnerIntensityStats
          ? ` · Yoğunluk (%${presWinnerIntensityStats.minVal.toFixed(1)} – %${presWinnerIntensityStats.maxVal.toFixed(1)})`
          : isPresWinnerSolid ? ' · Klasik' : '';
        badge.textContent = isSingleCand && presScale
          ? `7 Bölge · CB (${roundTag}) · ${presStats.cand.name} (%${presScale.minVal.toFixed(1)} – %${presScale.maxVal.toFixed(1)}) · İller için tıklayın`
          : `7 Bölge · CB (${roundTag}) Kazanan${styleSfx} · İller için tıklayın`;
      }
    } else {
      if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
      mapRuntime.nationalDistrictsG.style('display', 'none');
      mapRuntime.nationalBordersG.style('display', 'none');
      mapRuntime.provincesG.style('display', null);
      mapRuntime.dotsG.style('display', 'none');

      const selPid = state.selectedProvinceId;
      const provParent = mapRuntime.provincesG.node();
      const raiseKey = `cb|${isPresRegionMode ? presRegionFocus || '' : ''}|${selPid || ''}`;
      const needRaise = mapRuntime.lastProvRaiseKey !== raiseKey;
      let selProvEl = null;

      for (const item of mapRuntime.provPathItems) {
        const { el, pid, region } = item;
        const outsideFocus = isPresRegionMode && presRegionFocus && region !== presRegionFocus;
        const res = presSim.provinceResults[pid];
        let fill = '#e2e8f0';
        if (outsideFocus && !zoomedPid) {
          fill = '#cbd5e1';
        } else if (res) {
          if (isSingleCand) fill = presScale.colorFor(res.simVotes[activeCandId] || 0);
          else if (isPresWinnerIntensity && presWinnerIntensityStats) {
            fill = presWinnerIntensityStats.colorFor(res.winnerId, res.ranked?.[0]?.val ?? 0);
          } else {
            const winC = presSim.candById[res.winnerId];
            const baseCol = winC ? winC.color : '#94a3b8';
            fill = isPresWinnerSolid ? baseCol : mapWinnerDefaultFill(baseCol, res.ranked?.[0]?.val, false, 'province');
          }
        }

        let op = 0.96;
        if (zoomedPid) op = pid === zoomedPid ? 0.12 : 0.32;
        else if (!res) op = 0.5;
        else if (outsideFocus) op = 0.22;
        else if (isPresWinnerSolid) op = 0.94;

        const isSel = pid === selPid;
        const inReg = !outsideFocus && Boolean(isPresRegionMode && presRegionFocus && region === presRegionFocus);
        const stroke = isSel ? '#0f172a' : outsideFocus ? 'rgba(248,250,252,0.55)' : '#ffffff';
        const sw = isSel ? (zoomedPid ? 2.2 : 3.2) : inReg ? 1.5 : 1.35;
        const flt = !outsideFocus && isSel && !zoomedPid ? 'url(#selectedGlow)' : null;

        setMapAttrCached(el, '_cFill', 'fill', fill);
        setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
        setMapAttrCached(el, '_cStroke', 'stroke', stroke);
        setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
        setMapAttrCached(el, '_cFilter', 'filter', flt);
        if (needRaise && inReg && !isSel && provParent) provParent.appendChild(el);
        if (isSel) selProvEl = el;
      }
      if (needRaise) {
        if (selProvEl) raiseElementIfNeeded(provParent, selProvEl);
        mapRuntime.lastProvRaiseKey = raiseKey;
      }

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
            if (isPresWinnerIntensity && presWinnerIntensityStats) {
              const topPct = dRes.ranked?.[0]?.val ?? 0;
              return presWinnerIntensityStats.colorFor(dRes.winnerId, topPct);
            }
            const winC = presSim.candById[dRes.winnerId];
            const baseCol = winC ? winC.color : '#94a3b8';
            if (isPresWinnerSolid) return baseCol;
            const topPct = dRes.ranked?.[0]?.val;
            return mapWinnerDefaultFill(baseCol, topPct, false, 'focused');
          },
          (did) => {
            const dRes = pDistSim.districtResults[did];
            if (!dRes) return 0.5;
            if (isPresWinnerSolid) return 0.94;
            return 0.96;
          }
        );
      } else {
        mapRuntime.focusedDistrictsG.style('display', 'none');
        mapRuntime.focusedDistrictLabelsG.style('display', 'none');
      }

      if (badge) {
        const styleSfx = isPresWinnerIntensity && presWinnerIntensityStats
          ? ` · Yoğunluk (%${presWinnerIntensityStats.minVal.toFixed(1)} – %${presWinnerIntensityStats.maxVal.toFixed(1)})`
          : isPresWinnerSolid ? ' · Klasik' : '';
        if (zoomedPid && PROVINCE_MAP[zoomedPid]) {
          const zp = PROVINCE_MAP[zoomedPid];
          const dCnt = presSim.districtDemos?.[zoomedPid]?.districts?.length || 0;
          badge.textContent = `${zp.plate} ${zp.name} (${dCnt} İlçe) · CB (${roundTag})${styleSfx} · Başka ile tıklayarak geçiş yapın`;
        } else if (isPresRegionMode && presRegionFocus) {
          const pCnt = presRegionStats?.byId?.[presRegionFocus]?.provCount || 0;
          badge.textContent = `${presRegionFocus} (${pCnt} İl) · CB (${roundTag})${styleSfx} · İlçeleri görmek için ile tıklayın`;
        } else {
          badge.textContent = isSingleCand && presScale
            ? `81 İl · CB (${roundTag}) · ${presStats.cand.name} (%${presScale.minVal.toFixed(1)} – %${presScale.maxVal.toFixed(1)})`
            : `81 İl · Cumhurbaşkanlığı ${roundTag} Kazanan${styleSfx} · İlçeler için tıklayın`;
        }
      }
    }

    const presLblSig = isPresRegionMode && !presRegionFocus && !zoomedPid && presRegionStats
      ? `cb-reg|${state.presRoundView}|${state.presMapMode}|${state.presMapWinnerStyle}|${state.presMapCandId}`
      : ((state.showLabels || (isPresRegionMode && presRegionFocus)) && !zoomedPid)
        ? `cb-prov|${state.showLabels ? '1' : '0'}|${isPresRegionMode ? presRegionFocus || 'all' : 'tr'}`
        : 'cb-none';
    if (mapRuntime.lastLabelsSig !== presLblSig || (presLblSig.startsWith('cb-reg|') && mapRuntime.lastLabelsSimRef !== sim)) {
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
      mapRuntime.lastLabelsSig = presLblSig;
      mapRuntime.lastLabelsSimRef = sim;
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
  const rawActiveList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const nonDigerActive = rawActiveList.filter((p) => !mapIsDigerId(p.id));
  const activeList = nonDigerActive.length > 0 ? nonDigerActive : rawActiveList;
  const activePartyId =
    PARTY_MAP[state.mapPartyId] && isPartyActive(state.mapPartyId) && !mapIsDigerId(state.mapPartyId)
      ? state.mapPartyId
      : activeList[0].id;
  const partyStats = isPartyMode ? computeMainMapPartyStats(sim, activePartyId, statsLevel) : null;
  const mvScaleCfg = getMainMapIntensityScaleConfig(false);
  const partyResolvedScale = isPartyMode
    ? resolveIntensityScaleBounds(partyStats.minVal, partyStats.maxVal, mvScaleCfg)
    : null;
  const partyScale = isPartyMode && partyResolvedScale
    ? buildPartyColorScale(partyStats.party.color, partyResolvedScale.minVal, partyResolvedScale.maxVal, partyResolvedScale.gamma)
    : null;
  const deltaStats = isPartyDeltaMode ? computeMainMapPartyDeltaStats(sim, activePartyId, statsLevel) : null;
  const deltaScale = isPartyDeltaMode
    ? buildPartyDeltaColorScale(deltaStats.minVal, deltaStats.maxVal)
    : null;

  const allianceStats = isAllianceMode
    ? computeMainMapAllianceStats(sim, statsLevel, state.mapAllianceFocusId, activeRegionFocus, zoomedPid, mvRegionStats)
    : null;
  if (isAllianceMode && allianceStats && state.mapAllianceFocusId !== allianceStats.focusId) {
    state.mapAllianceFocusId = allianceStats.focusId;
  }
  const allianceStyle =
    state.mapAllianceStyle === 'solid' || state.mapAllianceStyle === 'intensity'
      ? state.mapAllianceStyle
      : 'default';
  const isAllianceSolid = isAllianceMode && !allianceStats?.focusBlock && allianceStyle === 'solid';
  const isAllianceIntensity = isAllianceMode && !allianceStats?.focusBlock && allianceStyle === 'intensity';
  const allianceWinIntensity = isAllianceIntensity ? allianceStats?.winnerIntensity || null : null;
  const allianceResolvedScale =
    isAllianceMode && allianceStats?.focusBlock
      ? resolveIntensityScaleBounds(allianceStats.minVal, allianceStats.maxVal, mvScaleCfg)
      : null;
  const allianceScale =
    isAllianceMode && allianceStats?.focusBlock && allianceResolvedScale
      ? buildPartyColorScale(allianceStats.focusBlock.color, allianceResolvedScale.minVal, allianceResolvedScale.maxVal, allianceResolvedScale.gamma)
      : null;

  const isWinnerMode = state.mapMode === 'winner';
  const winnerStyle =
    state.mapWinnerStyle === 'solid' || state.mapWinnerStyle === 'intensity'
      ? state.mapWinnerStyle
      : 'default';
  const isWinnerSolid = isWinnerMode && winnerStyle === 'solid';
  const isWinnerIntensity = isWinnerMode && winnerStyle === 'intensity';
  const winnerIntensityStats = isWinnerIntensity
    ? computeMainMapWinnerIntensityStats(sim, statsLevel, activeRegionFocus, zoomedPid, mvRegionStats)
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

    // 973 ilçe renklerini tek geçişte güncelle
    const selDid = state.selectedDistrictId;
    for (const item of mapRuntime.nationalDistItems) {
      const { el, pid, did, region } = item;
      const outsideFocus = isRegionMode && activeRegionFocus && region !== activeRegionFocus;
      let fill = '#e2e8f0';
      let op = 0.5;
      if (outsideFocus) {
        fill = '#cbd5e1';
        op = 0.2;
      } else {
        const res = sim.districtDemos?.[pid]?.districtResults?.[did];
        if (res) {
          if (isPartyMode) {
            fill = partyScale.colorFor(res.simVotes[activePartyId] || 0);
          } else if (isPartyDeltaMode) {
            const baseVal = res.effBase?.[activePartyId] ?? res.district?.base?.[activePartyId] ?? 0;
            fill = deltaScale.colorFor((res.simVotes[activePartyId] || 0) - baseVal);
          } else if (isAllianceMode && allianceStats) {
            if (allianceStats.focusBlock) {
              const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
              fill = allianceScale.colorFor(val);
            } else {
              const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.district.base, null, allianceStats.ctx.blocks);
              if (isAllianceIntensity && allianceWinIntensity) {
                fill = allianceWinIntensity.colorFor(ev.winner?.id, ev.winner?.val ?? 0);
              } else {
                const baseCol = ev.winner ? ev.winner.block.color : '#94a3b8';
                fill = isAllianceSolid ? baseCol : mapWinnerDefaultFill(baseCol, ev.winner?.val, true, 'district');
              }
            }
          } else if (state.mapMode === 'flipped' && !res.flipped) {
            fill = '#e2e8f0';
          } else if (isWinnerIntensity && winnerIntensityStats) {
            const topPct = mapPickNonDigerRanked(res.ranked)?.val ?? 0;
            fill = winnerIntensityStats.colorFor(res.winnerId, topPct);
          } else {
            const winP = PARTY_MAP[res.winnerId];
            const baseCol = winP ? winP.color : '#94a3b8';
            fill = isWinnerSolid || state.mapMode === 'flipped'
              ? baseCol
              : mapWinnerDefaultFill(baseCol, mapPickNonDigerRanked(res.ranked)?.val, true, 'district');
          }
          op = state.mapMode === 'flipped'
            ? (res.flipped ? 0.94 : 0.42)
            : (isWinnerSolid || isAllianceSolid ? 0.94 : 0.96);
        }
      }

      const isSel = !outsideFocus && did === selDid;
      const stroke = outsideFocus ? 'rgba(248,250,252,0.45)' : isSel ? '#0f172a' : 'rgba(255,255,255,0.85)';
      const sw = isSel ? 1.6 : 0.45;
      setMapAttrCached(el, '_cFill', 'fill', fill);
      setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
      setMapAttrCached(el, '_cStroke', 'stroke', stroke);
      setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
    }

    // Seçili ilin dış sınırını öne çıkar
    const selPid = state.selectedProvinceId;
    const borderParent = mapRuntime.nationalBordersG.node();
    const natRaiseKey = `${selPid || ''}`;
    let selBorderEl = null;
    for (const bItem of mapRuntime.nationalBorderItems) {
      const { el, pid, region } = bItem;
      const isSelP = pid === selPid;
      const stroke = isSelP ? '#0f172a' : (isRegionMode && activeRegionFocus ? (region === activeRegionFocus ? '#ffffff' : 'rgba(248,250,252,0.35)') : '#ffffff');
      const sw = isSelP ? 2.4 : (isRegionMode && activeRegionFocus && region === activeRegionFocus ? 1.65 : 1.3);
      setMapAttrCached(el, '_cStroke', 'stroke', stroke);
      setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
      if (isSelP) selBorderEl = el;
    }
    if (mapRuntime.lastNatBorderRaiseKey !== natRaiseKey) {
      if (selBorderEl) raiseElementIfNeeded(borderParent, selBorderEl);
      mapRuntime.lastNatBorderRaiseKey = natRaiseKey;
    }

    if (badge) {
      if (isPartyMode && partyScale) {
        badge.textContent = `973 İlçe · ${partyStats.party.short} Oy Dağılımı (%${partyScale.minVal.toFixed(1)} – %${partyScale.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`;
      } else if (isPartyDeltaMode) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `973 İlçe · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan) · Yakınlaştırma: Fare Tekerleği`;
      } else if (isAllianceMode && allianceStats) {
        if (allianceStats.focusBlock && allianceScale) {
          badge.textContent = `973 İlçe · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceScale.minVal.toFixed(1)} – %${allianceScale.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`;
        } else if (isAllianceIntensity && allianceWinIntensity) {
          badge.textContent = `973 İlçe · İttifak Kazanan Yoğunluk (%${allianceWinIntensity.minVal.toFixed(1)} – %${allianceWinIntensity.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`;
        } else if (isAllianceSolid) {
          badge.textContent = '973 İlçe · İttifak Kazanan Klasik · Yakınlaştırma: Fare Tekerleği';
        } else {
          badge.textContent = '973 İlçe · İttifak Bazlı Kazanan Haritası · Yakınlaştırma: Fare Tekerleği';
        }
      } else if (isRegionMode) {
        const styleSfx = isWinnerIntensity && winnerIntensityStats
          ? ` · Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)})`
          : isWinnerSolid ? ' · Klasik' : '';
        badge.textContent = `973 İlçe · Bölgesel Bakış: ${activeRegionFocus}${styleSfx}`;
      } else if (isWinnerIntensity && winnerIntensityStats) {
        badge.textContent = `973 İlçe · Kazanan Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)}) · Yakınlaştırma: Fare Tekerleği`;
      } else if (isWinnerSolid) {
        badge.textContent = '973 İlçe · Kazanan Klasik · Yakınlaştırma: Fare Tekerleği';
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
    mapRuntime.dotsG.style('display', 'none');
    mapRuntime.regionsMergedG.style('display', null);

    for (const reg of mapRuntime.regUnionItems) {
      const rSt = mvRegionStats?.byId?.[reg.region];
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
          if (isAllianceIntensity && allianceWinIntensity) {
            fillCol = allianceWinIntensity.colorFor(ev.winner?.id, ev.winner?.val ?? 0);
            op = 0.96;
          } else if (isAllianceSolid) {
            fillCol = ev.winner ? ev.winner.block.color : '#94a3b8';
            op = 0.94;
          } else {
            const baseCol = ev.winner ? ev.winner.block.color : '#94a3b8';
            fillCol = mapWinnerDefaultFill(baseCol, ev.winner?.val, true, 'region');
            op = 0.96;
          }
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
      } else if (isWinnerIntensity && winnerIntensityStats && rSt) {
        const topPct = mapPickNonDigerRanked(rSt.ranked)?.val ?? 0;
        fillCol = winnerIntensityStats.colorFor(rSt.winnerId, topPct);
        op = 0.96;
      } else if (isWinnerSolid) {
        const winParty = rSt?.winnerId ? PARTY_MAP[rSt.winnerId] : null;
        fillCol = winParty ? winParty.color : '#94a3b8';
        op = 0.94;
      } else {
        const winParty = rSt?.winnerId ? PARTY_MAP[rSt.winnerId] : null;
        const baseCol = winParty ? winParty.color : '#94a3b8';
        const topPct = mapPickNonDigerRanked(rSt?.ranked)?.val;
        fillCol = mapWinnerDefaultFill(baseCol, topPct, true, 'region');
        op = 0.96;
      }
      setMapAttrCached(reg.el, '_cOp', 'opacity', op);
      for (const fEl of reg.fills) {
        setMapAttrCached(fEl, '_cFill', 'fill', fillCol);
        setMapAttrCached(fEl, '_cStroke', 'stroke', fillCol);
      }
    }

    if (badge) {
      if (isPartyMode && partyStats && partyScale) {
        badge.textContent = `7 Bölge · ${partyStats.party.short} Oy Dağılımı (%${partyScale.minVal.toFixed(1)} – %${partyScale.maxVal.toFixed(1)}) · İller için tıklayın`;
      } else if (isPartyDeltaMode && deltaStats) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `7 Bölge · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan) · İller için tıklayın`;
      } else if (isAllianceMode && allianceStats) {
        if (allianceStats.focusBlock && allianceScale) {
          badge.textContent = `7 Bölge · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceScale.minVal.toFixed(1)} – %${allianceScale.maxVal.toFixed(1)}) · İller için tıklayın`;
        } else if (isAllianceIntensity && allianceWinIntensity) {
          badge.textContent = `7 Bölge · İttifak Kazanan Yoğunluk (%${allianceWinIntensity.minVal.toFixed(1)} – %${allianceWinIntensity.maxVal.toFixed(1)}) · İller için tıklayın`;
        } else if (isAllianceSolid) {
          badge.textContent = '7 Bölge · İttifak Kazanan Klasik · İller için tıklayın';
        } else {
          badge.textContent = '7 Bölge · İttifak Bazlı Kazanan Haritası · İller için tıklayın';
        }
      } else if (state.mapMode === 'flipped') {
        const flipCnt = (mvRegionStats?.list || []).filter((r) => r.flipped).length;
        badge.textContent = `7 Bölge · El Değiştiren Bölgeler (${flipCnt}/7) · İller için tıklayın`;
      } else if (isWinnerIntensity && winnerIntensityStats) {
        badge.textContent = `7 Bölge · Kazanan Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)}) · İller için tıklayın`;
      } else if (isWinnerSolid) {
        badge.textContent = '7 Bölge · Kazanan Klasik · İller için tıklayın';
      } else {
        badge.textContent = '7 Bölge · Birleşik Bölgesel Bakış · İller ve bölge sonucu için tıklayın';
      }
    }
  } else {
    if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
    mapRuntime.nationalDistrictsG.style('display', 'none');
    mapRuntime.nationalBordersG.style('display', 'none');
    mapRuntime.provincesG.style('display', null);

    // 1) 81 İl dolgularını tek geçişte güncelle
    const selPid = state.selectedProvinceId;
    const provParent = mapRuntime.provincesG.node();
    const raiseKey = `mv|${isRegionMode ? activeRegionFocus || '' : ''}|${selPid || ''}`;
    const needRaise = mapRuntime.lastProvRaiseKey !== raiseKey;
    let selProvEl = null;

    for (const item of mapRuntime.provPathItems) {
      const { el, pid, region } = item;
      const outsideFocus = isRegionMode && activeRegionFocus && region !== activeRegionFocus;
      const res = sim.provinceResults[pid];
      let fill = '#e2e8f0';
      if (outsideFocus && !zoomedPid) {
        fill = '#cbd5e1';
      } else if (res) {
        if (isPartyMode) {
          fill = partyScale.colorFor(res.simVotes[activePartyId] || 0);
        } else if (isPartyDeltaMode) {
          const baseVal = res.effBase?.[activePartyId] ?? res.province?.base?.[activePartyId] ?? 0;
          fill = deltaScale.colorFor((res.simVotes[activePartyId] || 0) - baseVal);
        } else if (isAllianceMode && allianceStats) {
          if (allianceStats.focusBlock) {
            const val = allianceStats.focusBlock.members.reduce((acc, m) => acc + (res.simVotes[m] || 0), 0);
            fill = allianceScale.colorFor(val);
          } else {
            const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || res.province.base, getEffectiveUnitSeats(res), allianceStats.ctx.blocks);
            if (isAllianceIntensity && allianceWinIntensity) {
              fill = allianceWinIntensity.colorFor(ev.winner?.id, ev.winner?.val ?? 0);
            } else {
              const baseCol = ev.winner ? ev.winner.block.color : '#94a3b8';
              fill = isAllianceSolid ? baseCol : mapWinnerDefaultFill(baseCol, ev.winner?.val, true, 'province');
            }
          }
        } else if (state.mapMode === 'flipped' && !res.flipped) {
          fill = '#e2e8f0';
        } else if (isWinnerIntensity && winnerIntensityStats) {
          const topPct = mapPickNonDigerRanked(res.ranked)?.val ?? 0;
          fill = winnerIntensityStats.colorFor(res.winnerId, topPct);
        } else {
          const winParty = PARTY_MAP[res.winnerId];
          const baseCol = winParty ? winParty.color : '#94a3b8';
          fill = isWinnerSolid || state.mapMode === 'flipped'
            ? baseCol
            : mapWinnerDefaultFill(baseCol, mapPickNonDigerRanked(res.ranked)?.val, true, 'province');
        }
      }

      let op = 0.96;
      if (zoomedPid) op = pid === zoomedPid ? 0.12 : 0.32;
      else if (!res) op = 0.5;
      else if (outsideFocus) op = 0.22;
      else if (state.mapMode === 'flipped') op = res.flipped ? 0.92 : 0.45;
      else if (isWinnerSolid || isAllianceSolid) op = 0.94;

      const isSel = pid === selPid;
      const inReg = !outsideFocus && Boolean(isRegionMode && activeRegionFocus && region === activeRegionFocus);
      const stroke = isSel ? '#0f172a' : outsideFocus ? 'rgba(248,250,252,0.55)' : '#ffffff';
      const sw = isSel ? (zoomedPid ? 2.2 : 3.2) : inReg ? 1.5 : 1.35;
      const flt = !outsideFocus && isSel && !zoomedPid ? 'url(#selectedGlow)' : null;

      setMapAttrCached(el, '_cFill', 'fill', fill);
      setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
      setMapAttrCached(el, '_cStroke', 'stroke', stroke);
      setMapAttrCached(el, '_cStrokeW', 'stroke-width', sw);
      setMapAttrCached(el, '_cFilter', 'filter', flt);
      if (needRaise && inReg && !isSel && provParent) provParent.appendChild(el);
      if (isSel) selProvEl = el;
    }
    if (needRaise) {
      if (selProvEl) raiseElementIfNeeded(provParent, selProvEl);
      mapRuntime.lastProvRaiseKey = raiseKey;
    }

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
            if (isAllianceIntensity && allianceWinIntensity) {
              return allianceWinIntensity.colorFor(ev.winner?.id, ev.winner?.val ?? 0);
            }
            const baseCol = ev.winner ? ev.winner.block.color : '#94a3b8';
            if (isAllianceSolid) return baseCol;
            return mapWinnerDefaultFill(baseCol, ev.winner?.val, true, 'focused');
          }
          if (state.mapMode === 'flipped' && !dRes.flipped) {
            return '#e2e8f0';
          }
          if (isWinnerIntensity && winnerIntensityStats) {
            const topPct = mapPickNonDigerRanked(dRes.ranked)?.val ?? 0;
            return winnerIntensityStats.colorFor(dRes.winnerId, topPct);
          }
          const winP = PARTY_MAP[dRes.winnerId];
          const baseCol = winP ? winP.color : '#94a3b8';
          if (isWinnerSolid || state.mapMode === 'flipped') return baseCol;
          const topPct = mapPickNonDigerRanked(dRes.ranked)?.val;
          return mapWinnerDefaultFill(baseCol, topPct, true, 'focused');
        },
        (did) => {
          const dRes = distSim.districtResults[did];
          if (!dRes) return 0.5;
          if (state.mapMode === 'flipped') {
            return dRes.flipped ? 0.94 : 0.45;
          }
          if (isWinnerSolid || isAllianceSolid) return 0.94;
          return 0.96;
        }
      );
    } else {
      mapRuntime.focusedDistrictsG.style('display', 'none');
      mapRuntime.focusedDistrictLabelsG.style('display', 'none');
    }

    // 3) Vekil Noktaları (Seat Dots - il yakınlaştırması açıkken ilçelerin önünü kapatmamak için gizlenir)
    if (state.seatDotSize !== 'off' && !zoomedPid) {
      mapRuntime.dotsG.style('display', null);
      const dotsSig = `${state.seatDotSize}|${isRegionMode ? activeRegionFocus || 'all' : 'tr'}|${isAllianceMode ? `a:${allianceStats?.focusBlock?.id || 'all'}:${allianceStyle}` : (isPartyMode || isPartyDeltaMode) ? `p:${activePartyId}` : 'w'}|${state.jointListMode}`;
      if (mapRuntime.lastDotsSimRef !== sim || mapRuntime.lastDotsSig !== dotsSig) {
        mapRuntime.dotsG.selectAll('*').remove();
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

          const effSeats = getEffectiveUnitSeats(res);
          const { stage1Seats: effS1, stage3Seats: effS3 } = getEffectiveUnitStageSeats(res);
          const seatsList = [];
          if (isAllianceMode && allianceStats) {
            const blocksToShow = allianceStats.focusBlock
              ? [allianceStats.focusBlock]
              : allianceStats.ctx.blocks
                  .slice()
                  .sort((a, b) => {
                    const sa = a.members.reduce((acc, m) => acc + (effSeats[m] || 0), 0);
                    const sb = b.members.reduce((acc, m) => acc + (effSeats[m] || 0), 0);
                    return mapDigerLastCmpById(a.id, b.id) || sb - sa;
                  });
            for (const blk of blocksToShow) {
              let s1 = 0;
              let s3 = 0;
              for (const m of blk.members) {
                s1 += res.stage1Seats ? (effS1[m] || 0) : (effSeats[m] || 0);
                s3 += res.stage3Seats ? (effS3[m] || 0) : 0;
              }
              for (let k = 0; k < s1; k++) seatsList.push({ color: blk.color, isMB: false });
              for (let k = 0; k < s3; k++) seatsList.push({ color: blk.color, isMB: true });
            }
          } else {
            const sortedParties = (isPartyMode || isPartyDeltaMode)
              ? PARTIES.filter((p) => p.id === activePartyId)
              : PARTIES.slice().sort((a, b) => mapDigerLastCmpById(a.id, b.id) || (effSeats[b.id] || 0) - (effSeats[a.id] || 0));
            for (const p of sortedParties) {
              const s1 = res.stage1Seats ? (effS1[p.id] || 0) : (effSeats[p.id] || 0);
              const s3 = res.stage3Seats ? (effS3[p.id] || 0) : 0;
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
          .attr('stroke-width', (d) => (d.isMB ? 1.65 : isPartyMode || isPartyDeltaMode || (isAllianceMode && (allianceStats?.focusBlock || isAllianceIntensity)) ? 1.3 : 0.95));
        mapRuntime.lastDotsSimRef = sim;
        mapRuntime.lastDotsSig = dotsSig;
      }
    } else {
      mapRuntime.dotsG.style('display', 'none');
    }

    if (badge) {
      if (zoomedPid && PROVINCE_MAP[zoomedPid]) {
        const zp = PROVINCE_MAP[zoomedPid];
        const distSim = sim.districtDemos?.[zoomedPid];
        const dCnt = distSim?.districts?.length || 0;
        const srcTxt = distSim?.isPlaceholder ? 'Yer Tutucu' : '2023 Gerçek';
        const styleSfx = isWinnerIntensity && winnerIntensityStats
          ? ` · Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)})`
          : isWinnerSolid
            ? ' · Klasik'
            : isAllianceIntensity && allianceWinIntensity
              ? ` · İttifak Yoğunluk (%${allianceWinIntensity.minVal.toFixed(1)} – %${allianceWinIntensity.maxVal.toFixed(1)})`
              : isAllianceSolid
                ? ' · İttifak Klasik'
                : '';
        badge.textContent = `${zp.plate} ${zp.name} (${dCnt} İlçe · ${srcTxt})${styleSfx} · Başka ile tıklayarak geçiş yapın`;
      } else if (isPartyMode && partyScale) {
        badge.textContent = `81 İl · ${partyStats.party.short} Oy Dağılımı (%${partyScale.minVal.toFixed(1)} – %${partyScale.maxVal.toFixed(1)})`;
      } else if (isPartyDeltaMode) {
        const fmtD = (v) => `${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
        badge.textContent = `81 İl · ${deltaStats.party.short} Oy Değişimi (${fmtD(deltaStats.minVal)} / ${fmtD(deltaStats.maxVal)} puan)`;
      } else if (isAllianceMode && allianceStats) {
        if (allianceStats.focusBlock && allianceScale) {
          badge.textContent = `81 İl · ${allianceStats.focusBlock.name} Oy Dağılımı (%${allianceScale.minVal.toFixed(1)} – %${allianceScale.maxVal.toFixed(1)})`;
        } else if (isAllianceIntensity && allianceWinIntensity) {
          badge.textContent = `81 İl · İttifak Kazanan Yoğunluk (%${allianceWinIntensity.minVal.toFixed(1)} – %${allianceWinIntensity.maxVal.toFixed(1)}) · İlçeler için tıklayın`;
        } else if (isAllianceSolid) {
          badge.textContent = '81 İl · İttifak Kazanan Klasik · İlçeler için tıklayın';
        } else {
          badge.textContent = '81 İl · İttifak Bazlı Kazanan Haritası';
        }
      } else if (isRegionMode && activeRegionFocus) {
        const pCnt = mvRegionStats?.byId?.[activeRegionFocus]?.provCount || 0;
        const styleSfx = isWinnerIntensity && winnerIntensityStats
          ? ` · Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)})`
          : isWinnerSolid ? ' · Klasik' : '';
        badge.textContent = `${activeRegionFocus} (${pCnt} İl)${styleSfx} · İlçeleri görmek için ile tıklayın`;
      } else if (isWinnerIntensity && winnerIntensityStats) {
        badge.textContent = `81 İl · Kazanan Yoğunluk (%${winnerIntensityStats.minVal.toFixed(1)} – %${winnerIntensityStats.maxVal.toFixed(1)}) · İlçeler için tıklayın`;
      } else if (isWinnerSolid) {
        badge.textContent = '81 İl · Kazanan Klasik · İlçeler için tıklayın';
      } else {
        badge.textContent = '81 İl Haritası · İlçeleri görmek için bir ile tıklayın';
      }
    }
  }

  // 4) Etiketler (Birleşik Bölge adları / Odak bölgedeki iller / Genel İl Adları)
  const mvLblSig = isRegionMode && !activeRegionFocus && !zoomedPid && mvRegionStats
    ? `mv-reg|${state.mapMode}|${state.mapPartyId}|${state.mapAllianceFocusId || 'all'}|${state.jointListMode}`
    : ((state.showLabels || (isRegionMode && activeRegionFocus)) && !zoomedPid)
      ? `mv-prov|${state.showLabels ? '1' : '0'}|${isRegionMode ? activeRegionFocus || 'all' : 'tr'}|${isDistrictLevel ? '1' : '0'}|${state.seatDotSize}`
      : 'mv-none';

  if (mapRuntime.lastLabelsSig !== mvLblSig || (mvLblSig.startsWith('mv-reg|') && mapRuntime.lastLabelsSimRef !== sim)) {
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
    mapRuntime.lastLabelsSig = mvLblSig;
    mapRuntime.lastLabelsSimRef = sim;
  }

  // Yumuşak geçiş fade efekti: katman değişimi vs mod/simülasyon güncellemesi
  const nextLayerKey = isDistrictLevel
    ? 'district'
    : zoomedPid
      ? `focused:${zoomedPid}`
      : state.mapLevel === 'region' && !(state.mapRegionFocus && state.mapRegionFocus !== 'all')
        ? 'region'
        : 'province';
  const isPresNow = state.electionView === 'presidential' && Boolean(getActivePresData());
  const nextModeSig = isPresNow
    ? `cb|${state.presRoundView}|${state.presMapMode}|${state.presMapWinnerStyle}|${state.presMapCandId}|${state.mapRegionFocus || 'all'}`
    : `mv|${state.mapMode}|${state.mapWinnerStyle}|${state.mapAllianceStyle}|${state.mapPartyId}|${state.mapAllianceFocusId || 'all'}|${state.mapRegionFocus || 'all'}|${state.jointListMode}`;
  const isFirstPaint = mapRuntime.lastLayerKey === null;
  const layerChanged = !isFirstPaint && mapRuntime.lastLayerKey !== nextLayerKey;
  const modeChanged = !isFirstPaint && mapRuntime.lastModeSig !== nextModeSig;
  const simChanged = !isFirstPaint && mapRuntime.lastSimRef !== sim;
  mapRuntime.lastLayerKey = nextLayerKey;
  mapRuntime.lastModeSig = nextModeSig;
  mapRuntime.lastSimRef = sim;

  if (layerChanged || modeChanged || simChanged) {
    const fadeCls = layerChanged ? 'map-layer-fade' : 'map-data-fade';
    if (nextLayerKey === 'district') {
      triggerMapFade(mapRuntime.nationalDistrictsG, fadeCls);
      if (layerChanged) triggerMapFade(mapRuntime.nationalBordersG, fadeCls);
    } else if (nextLayerKey === 'region') {
      triggerMapFade(mapRuntime.regionsMergedG, fadeCls);
      if (layerChanged) triggerMapFade(mapRuntime.labelsG, fadeCls);
    } else if (nextLayerKey.startsWith('focused:')) {
      triggerMapFade(mapRuntime.focusedDistrictsG, fadeCls);
      if (layerChanged) {
        triggerMapFade(mapRuntime.provincesG, 'map-data-fade');
        triggerMapFade(mapRuntime.focusedDistrictLabelsG, fadeCls);
      }
    } else {
      triggerMapFade(mapRuntime.provincesG, fadeCls);
      if (layerChanged) triggerMapFade(mapRuntime.dotsG, fadeCls);
    }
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
    for (const reg of mapRuntime.regUnionItems) {
      const rSt = regionStatsForTurnout.byId[reg.region];
      const fillCol = mainScale.colorFor(rSt?.turnout ?? null);
      setMapAttrCached(reg.el, '_cOp', 'opacity', 0.96);
      for (const fEl of reg.fills) {
        setMapAttrCached(fEl, '_cFill', 'fill', fillCol);
        setMapAttrCached(fEl, '_cStroke', 'stroke', fillCol);
      }
    }
    mapRuntime.labelsG.selectAll('g.region-map-label').each(function (d) {
      const rSt = regionStatsForTurnout.byId[d?.id];
      const subTxt = rSt && rSt.turnout !== null && Number.isFinite(Number(rSt.turnout))
        ? `%${Number(rSt.turnout).toFixed(1)} katılım`
        : '—';
      d3.select(this).select('text:nth-of-type(2)').text(subTxt);
    });
  } else if (isDistrictLevel) {
    for (const item of mapRuntime.nationalDistItems) {
      const { el, pid, did } = item;
      setMapAttrCached(el, '_cFill', 'fill', mainScale.colorFor(acc.dist(pid, did)));
      setMapAttrCached(el, '_cFillOp', 'fill-opacity', 0.96);
    }
  } else {
    for (const item of mapRuntime.provPathItems) {
      const { el, pid, region } = item;
      const outside = focusedGeoReg && !zoomedPid && region !== focusedGeoReg;
      const fill = outside ? '#cbd5e1' : mainScale.colorFor(acc.prov(pid));
      const op = outside ? 0.22 : (zoomedPid && pid !== zoomedPid ? 0.45 : 0.96);
      setMapAttrCached(el, '_cFill', 'fill', fill);
      setMapAttrCached(el, '_cFillOp', 'fill-opacity', op);
    }
    if (zoomedPid && zoomScale) {
      for (const item of mapRuntime.focusedDistItems) {
        const { el, did } = item;
        setMapAttrCached(el, '_cFill', 'fill', zoomScale.colorFor(acc.dist(zoomedPid, did)));
        const cur = Number(el._cFillOp ?? el.getAttribute('fill-opacity'));
        setMapAttrCached(el, '_cFillOp', 'fill-opacity', Number.isFinite(cur) && cur < 0.5 ? cur : 0.96);
      }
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

const DEMO_TIER_MAP_COLORS = {
  metropol: '#4338ca',   // indigo-700
  sehir: '#0284c7',      // sky-600
  kucukSehir: '#0d9488', // teal-600
  karma: '#9333ea',      // purple-600
  kirsal: '#f59e0b',     // amber-500
};
const DEMO_TIER_CYCLE_ORDER = ['metropol', 'sehir', 'kucukSehir', 'karma', 'kirsal'];
const DEMO_TIER_MAP_LABELS = {
  metropol: 'Metropol',
  sehir: 'Şehir',
  kucukSehir: 'Küçük Şehir',
  karma: 'Karma',
  kirsal: 'Kırsal',
};

const demoTierModalMapRuntime = {
  initialized: false,
  svg: null,
  rootG: null,
  districtsG: null,
  bordersG: null,
  zoomBehavior: null,
  viewBox: typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660',
  currentTransform: null,
};

function lookupDistrictMetaForTier(provId, distId) {
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  if (!allDistData) return null;
  const pCfg = allDistData[Number(provId)];
  if (!pCfg || !Array.isArray(pCfg.districts)) return null;
  return pCfg.districts.find((d) => d.id === distId) || null;
}

function getDemoTierBrushNextTier(dist) {
  const brush = state.demoTierMapBrush || 'cycle';
  const cur = typeof getDistrictDemographicTierId === 'function' ? getDistrictDemographicTierId(dist) : 'kirsal';
  const def = typeof getDefaultDistrictDemographicTierId === 'function' ? getDefaultDistrictDemographicTierId(dist) : cur;
  if (brush === 'metropol' || brush === 'sehir' || brush === 'kucukSehir' || brush === 'karma' || brush === 'kirsal') return brush;
  if (brush === 'reset') return def;
  const idx = DEMO_TIER_CYCLE_ORDER.indexOf(cur);
  return DEMO_TIER_CYCLE_ORDER[(idx + 1) % DEMO_TIER_CYCLE_ORDER.length];
}

function renderDemoTierModalBrushBar(counts) {
  const barEl = document.getElementById('demoTierModalBrushBar');
  if (!barEl) return;
  const brush = state.demoTierMapBrush || 'cycle';
  const brushes = [
    { id: 'cycle', label: '↻ Döngü', title: 'Tıklanan ilçeyi sırayla değiştirir (Metropol → Şehir → Küçük Şehir → Karma → Kırsal)', activeCls: 'bg-slate-900 text-white border-slate-900' },
    { id: 'metropol', label: `Metropol (${counts.metropol})`, dot: DEMO_TIER_MAP_COLORS.metropol, title: 'Tıklanan ilçeyi Metropol yapar', activeCls: 'bg-indigo-700 text-white border-indigo-700' },
    { id: 'sehir', label: `Şehir (${counts.sehir})`, dot: DEMO_TIER_MAP_COLORS.sehir, title: 'Tıklanan ilçeyi Şehir yapar', activeCls: 'bg-sky-700 text-white border-sky-700' },
    { id: 'kucukSehir', label: `Küçük Şehir (${counts.kucukSehir})`, dot: DEMO_TIER_MAP_COLORS.kucukSehir, title: 'Tıklanan ilçeyi Küçük Şehir yapar', activeCls: 'bg-teal-600 text-white border-teal-600' },
    { id: 'karma', label: `Karma (${counts.karma})`, dot: DEMO_TIER_MAP_COLORS.karma, title: 'Tıklanan ilçeyi Karma (kent–kır geçiş) yapar', activeCls: 'bg-purple-600 text-white border-purple-600' },
    { id: 'kirsal', label: `Kırsal (${counts.kirsal})`, dot: DEMO_TIER_MAP_COLORS.kirsal, title: 'Tıklanan ilçeyi Kırsal yapar', activeCls: 'bg-amber-600 text-white border-amber-600' },
    { id: 'reset', label: '↺ Varsayılan', title: 'Tıklanan ilçeyi otomatik çok kriterli kategorisine döndürür', activeCls: 'bg-slate-700 text-white border-slate-700' },
  ];
  barEl.innerHTML = `
    <span class="text-[10px] font-extrabold text-slate-600 uppercase tracking-wide mr-0.5 shrink-0">Tıklama Modu:</span>
    ${brushes
      .map((b) => {
        const on = brush === b.id;
        const dotHtml = b.dot ? `<span class="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15" style="background:${on ? '#ffffff' : b.dot}"></span>` : '';
        return `
          <button
            type="button"
            data-dt-map-brush="${b.id}"
            title="${escapeHtml(b.title)}"
            class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10.5px] font-extrabold transition ${
              on ? b.activeCls + ' shadow-xs' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }"
          >${dotHtml}<span>${escapeHtml(b.label)}</span></button>
        `;
      })
      .join('')}
  `;
}

function initDemoTierModalMapIfNeeded() {
  const svgEl = document.getElementById('demoTierModalMapSvg');
  if (!svgEl || typeof d3 === 'undefined') return false;
  if (demoTierModalMapRuntime.initialized && demoTierModalMapRuntime.svg && demoTierModalMapRuntime.svg.node() === svgEl) {
    return true;
  }

  const allDistData =
    typeof getProvinceDistrictsDataMap === 'function'
      ? getProvinceDistrictsDataMap()
      : (typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA);
  if (!allDistData) return false;

  const svg = d3.select(svgEl);
  const vb = typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660';
  demoTierModalMapRuntime.viewBox = vb;
  svg.attr('viewBox', vb).attr('preserveAspectRatio', 'xMidYMid meet');
  svg.selectAll('*').remove();

  const rootG = svg.append('g').attr('class', 'dt-modal-map-root');
  const districtsG = rootG
    .append('g')
    .attr('class', 'dt-modal-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');
  const bordersG = rootG
    .append('g')
    .attr('class', 'dt-modal-borders-layer pointer-events-none')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');

  const flatDistricts = [];
  for (const provKey of Object.keys(allDistData)) {
    const cfg = allDistData[provKey];
    if (!cfg || !Array.isArray(cfg.districts)) continue;
    for (const d of cfg.districts) {
      flatDistricts.push({
        id: d.id,
        provId: cfg.provId,
        name: d.name,
        d: d.d,
      });
    }
  }

  districtsG
    .selectAll('path.dt-modal-district-path')
    .data(flatDistricts, (d) => d.id)
    .join('path')
    .attr('class', 'dt-modal-district-path')
    .attr('data-prov-id', (d) => d.provId)
    .attr('data-dist-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .style('cursor', 'pointer')
    .on('mouseenter', (event, d) => showDemoTierDistrictTooltip(event, d.provId, d.id))
    .on('mousemove', (event) => moveMapTooltip(event))
    .on('mouseleave', () => hideMapTooltip())
    .on('click', (event, d) => {
      event.stopPropagation();
      if (typeof window.handleDemoTierModalMapClick === 'function') {
        window.handleDemoTierModalMapClick(d.provId, d.id, event);
      }
    });

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const borderItems = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    id: p.id,
    d: svgData[p.id].d,
  }));

  bordersG
    .selectAll('path.dt-modal-province-border')
    .data(borderItems, (d) => d.id)
    .join('path')
    .attr('class', 'dt-modal-province-border')
    .attr('data-border-prov-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.25);

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([
      [-80, -80],
      [1540, 720],
    ]);

  configureSmoothMapZoom(svg, rootG, zoomBehavior, {
    onTransform: (t) => {
      demoTierModalMapRuntime.currentTransform = t;
    },
  });
  attachMapTouchLongPressTooltips(svg.node(), {
    onDistrict: (ev, provId, distId) => showDemoTierDistrictTooltip(ev, provId, distId),
  });

  demoTierModalMapRuntime.svg = svg;
  demoTierModalMapRuntime.rootG = rootG;
  demoTierModalMapRuntime.districtsG = districtsG;
  demoTierModalMapRuntime.bordersG = bordersG;
  demoTierModalMapRuntime.zoomBehavior = zoomBehavior;
  demoTierModalMapRuntime.currentTransform = d3.zoomIdentity;
  demoTierModalMapRuntime.initialized = true;
  return true;
}

function zoomDemoTierModalMapBy(factor) {
  if (!demoTierModalMapRuntime.initialized || !demoTierModalMapRuntime.svg || !demoTierModalMapRuntime.zoomBehavior) return;
  demoTierModalMapRuntime.svg.transition().duration(180).call(demoTierModalMapRuntime.zoomBehavior.scaleBy, factor);
}

function resetDemoTierModalMapZoom() {
  if (!demoTierModalMapRuntime.initialized || !demoTierModalMapRuntime.svg || !demoTierModalMapRuntime.zoomBehavior) return;
  demoTierModalMapRuntime.svg.transition().duration(240).call(demoTierModalMapRuntime.zoomBehavior.transform, d3.zoomIdentity);
}

function zoomDemoTierModalMapToFilter(provFilter, regionFilter) {
  if (!demoTierModalMapRuntime.initialized || !demoTierModalMapRuntime.svg || !demoTierModalMapRuntime.zoomBehavior) return;
  const provId = provFilter && provFilter !== 'all' ? Number(provFilter) : null;
  const region = !provId && regionFilter && regionFilter !== 'all' ? String(regionFilter) : null;

  if (!provId && !region) {
    resetDemoTierModalMapZoom();
    return;
  }

  const targetProvIds = new Set(
    provId
      ? [provId]
      : PROVINCES.filter((p) => (p.region || 'Marmara') === region).map((p) => p.id)
  );
  if (targetProvIds.size === 0) {
    resetDemoTierModalMapZoom();
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  demoTierModalMapRuntime.bordersG.selectAll('path.dt-modal-province-border').each(function (d) {
    if (!targetProvIds.has(Number(d.id))) return;
    try {
      const bb = this.getBBox();
      if (!bb || bb.width === 0 || bb.height === 0) return;
      if (bb.x < minX) minX = bb.x;
      if (bb.y < minY) minY = bb.y;
      if (bb.x + bb.width > maxX) maxX = bb.x + bb.width;
      if (bb.y + bb.height > maxY) maxY = bb.y + bb.height;
    } catch (_) {
      // ignore detached svg measurement errors
    }
  });

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    resetDemoTierModalMapZoom();
    return;
  }

  const vbParts = String(demoTierModalMapRuntime.viewBox || '-15 -15 1470 660').trim().split(/\s+/).map(Number);
  const vbX = Number.isFinite(vbParts[0]) ? vbParts[0] : -15;
  const vbY = Number.isFinite(vbParts[1]) ? vbParts[1] : -15;
  const vbW = Number.isFinite(vbParts[2]) && vbParts[2] > 0 ? vbParts[2] : 1470;
  const vbH = Number.isFinite(vbParts[3]) && vbParts[3] > 0 ? vbParts[3] : 660;

  const boxW = maxX - minX;
  const boxH = maxY - minY;
  const padFactor = provId ? 0.8 : 0.88;
  const scale = Math.max(1, Math.min(12, padFactor / Math.max(boxW / vbW, boxH / vbH)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = vbX + vbW / 2 - scale * cx;
  const ty = vbY + vbH / 2 - scale * cy;
  const nextTransform = d3.zoomIdentity.translate(tx, ty).scale(scale);
  demoTierModalMapRuntime.svg.transition().duration(300).call(demoTierModalMapRuntime.zoomBehavior.transform, nextTransform);
}

function renderDemoTierModalMap(allRows, filteredRows, counts) {
  if (!initDemoTierModalMapIfNeeded()) return;

  const metaById = {};
  for (const r of allRows || []) {
    metaById[r.id] = r;
  }
  const hasAnyFilter = Array.isArray(filteredRows) && Array.isArray(allRows) && filteredRows.length < allRows.length;
  const matchSet = hasAnyFilter ? new Set(filteredRows.map((r) => r.id)) : null;

  demoTierModalMapRuntime.districtsG
    .selectAll('path.dt-modal-district-path')
    .attr('fill', function () {
      const m = metaById[this.getAttribute('data-dist-id')];
      return DEMO_TIER_MAP_COLORS[m?.tierId || 'kirsal'] || '#f59e0b';
    })
    .attr('fill-opacity', function () {
      const id = this.getAttribute('data-dist-id');
      const m = metaById[id];
      if (matchSet && !matchSet.has(id)) return 0.14;
      return m?.isOverridden ? 0.98 : 0.88;
    })
    .attr('stroke', function () {
      const id = this.getAttribute('data-dist-id');
      const m = metaById[id];
      if (matchSet && !matchSet.has(id)) return '#e2e8f0';
      return m?.isOverridden ? '#0f172a' : '#ffffff';
    })
    .attr('stroke-width', function () {
      const id = this.getAttribute('data-dist-id');
      const m = metaById[id];
      if (matchSet && !matchSet.has(id)) return 0.3;
      return m?.isOverridden ? 1.5 : 0.45;
    });

  demoTierModalMapRuntime.districtsG
    .selectAll('path.dt-modal-district-path')
    .filter(function () {
      const id = this.getAttribute('data-dist-id');
      return (!matchSet || matchSet.has(id)) && metaById[id]?.isOverridden;
    })
    .raise();

  renderDemoTierModalBrushBar(counts);

  const dtFilterSig = hasAnyFilter ? `f:${filteredRows.length}:${filteredRows.slice(0, 5).map((r) => r.id).join(',')}` : 'all';
  if (demoTierModalMapRuntime.lastFilterSig !== undefined && demoTierModalMapRuntime.lastFilterSig !== dtFilterSig) {
    triggerMapFade(demoTierModalMapRuntime.districtsG, 'map-data-fade');
  }
  demoTierModalMapRuntime.lastFilterSig = dtFilterSig;

  const badge = document.getElementById('demoTierModalMapStatus');
  if (badge) {
    const shownPart = matchSet ? `Vurgulanan: ${matchSet.size} / ${counts.total} · ` : '';
    badge.textContent = `${shownPart}Metropol: ${counts.metropol} · Şehir: ${counts.sehir} · Küçük Şehir: ${counts.kucukSehir} · Karma: ${counts.karma} · Kırsal: ${counts.kirsal}${counts.overridden > 0 ? ` · ${counts.overridden} özel` : ''}`;
  }
}

function showDemoTierDistrictTooltip(event, provId, distId) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl) return;
  const dist = lookupDistrictMetaForTier(provId, distId);
  const prov = PROVINCE_MAP[Number(provId)];
  if (!dist) return;
  const votes = Number(dist.votesBase ?? dist.votes) || 0;
  const defInfo = typeof getDefaultDistrictDemographicTierInfo === 'function'
    ? getDefaultDistrictDemographicTierInfo(dist)
    : { id: 'kirsal', reason: '', metrics: { density: 0 } };
  const def = defInfo.id;
  const cur = typeof getDistrictDemographicTierId === 'function' ? getDistrictDemographicTierId(dist) : def;
  const next = getDemoTierBrushNextTier(dist);
  const isOv = cur !== def;
  const curCol = DEMO_TIER_MAP_COLORS[cur] || '#f59e0b';
  const nextCol = DEMO_TIER_MAP_COLORS[next] || '#f59e0b';
  const dens = Number(defInfo.metrics?.density) || 0;
  const reasonText = defInfo.reason ? ` · ${escapeHtml(defInfo.reason)}` : '';
  const ovLine = isOv
    ? `<div class="text-[10px] text-amber-300 font-semibold">Özel kategori · Varsayılan: ${escapeHtml(DEMO_TIER_MAP_LABELS[def] || def)}${reasonText}</div>`
    : `<div class="text-[10px] text-slate-300">Varsayılan${reasonText}</div>`;
  const actionLine = next === cur
    ? `<div class="text-[10px] text-slate-400 pt-1 border-t border-slate-700/80">Zaten <strong>${escapeHtml(DEMO_TIER_MAP_LABELS[cur])}</strong> kategorisinde</div>`
    : `<div class="text-[10.5px] font-bold text-white pt-1 border-t border-slate-700/80 flex items-center gap-1.5"><span>Tıkla →</span><span class="w-2 h-2 rounded-full shrink-0" style="background:${nextCol}"></span><span>${escapeHtml(DEMO_TIER_MAP_LABELS[next])} yap</span></div>`;

  tooltipEl.innerHTML = `
    <div class="space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-white truncate">${escapeHtml(dist.name || dist.id)}</div>
          <div class="text-[10px] text-slate-300 truncate">${prov ? `${prov.plate} ${escapeHtml(prov.name)} · ${escapeHtml(prov.region || '')}` : ''}</div>
        </div>
        <div class="text-right shrink-0 tabular-nums">
          <div class="text-[10px] font-bold text-slate-200">${votes.toLocaleString('tr-TR')} oy</div>
          ${dens > 0 ? `<div class="text-[9.5px] text-slate-400">Yoğ. ${dens.toLocaleString('tr-TR')}</div>` : ''}
        </div>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-extrabold text-white" style="background:${curCol}">
          ${escapeHtml(DEMO_TIER_MAP_LABELS[cur] || cur)}
        </span>
      </div>
      ${ovLine}
      ${actionLine}
    </div>
  `;
  tooltipEl.classList.remove('hidden');
  tooltipEl._cachedW = 0;
  tooltipEl._cachedH = 0;
  moveMapTooltip(event);
}

function updateMapVisuals() {
  updateMapVisualsBase();
  applyTurnoutMapOverlay();
  if (mapRuntime?.svg && mapRuntime.nationalDistrictsG) {
    const isDense = mapRuntime.nationalDistrictsG.style('display') !== 'none';
    mapRuntime.svg.classed('map-dense-districts', isDense);
  }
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
    tooltipEl._cachedW = 0;
    tooltipEl._cachedH = 0;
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

  const effTipSeats = getEffectiveUnitSeats(res);
  const { stage3Seats: effTipS3 } = getEffectiveUnitStageSeats(res);
  const seatChipsHtml = PARTIES
    .filter((p) => (effTipSeats[p.id] || 0) > 0)
    .sort((a, b) => (effTipSeats[b.id] || 0) - (effTipSeats[a.id] || 0))
    .map((p) => {
      const totalS = effTipSeats[p.id];
      const mbS = res.stage3Seats ? (effTipS3[p.id] || 0) : 0;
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
    const fSeats = effTipSeats[fp.id] || 0;
    const fMb = res.stage3Seats ? (effTipS3[fp.id] || 0) : 0;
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
    const ev = evaluateRegionAllianceBlocks(res.simVotes, res.effBase || prov.base, effTipSeats, aCtx.blocks);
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
  tooltipEl._cachedW = 0;
  tooltipEl._cachedH = 0;
  moveMapTooltip(event);
}

function applyTooltipPosition(tooltipEl, event, touchMode) {
  if (!tooltipEl || tooltipEl.classList.contains('hidden') || !event) return;
  const src =
    (event.touches && event.touches[0]) ||
    (event.changedTouches && event.changedTouches[0]) ||
    event;
  const cx = Number.isFinite(src.clientX) ? src.clientX : 16;
  const cy = Number.isFinite(src.clientY) ? src.clientY : 16;
  const pad = touchMode ? 18 : 14;
  let w = tooltipEl._cachedW;
  let h = tooltipEl._cachedH;
  if (!(w > 0 && h > 0)) {
    w = tooltipEl.offsetWidth;
    h = tooltipEl.offsetHeight;
    tooltipEl._cachedW = w;
    tooltipEl._cachedH = h;
  }
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const stickyBar = vw < 1024 ? document.getElementById('mobileStickySimBar') : null;
  const bottomSafe =
    stickyBar && getComputedStyle(stickyBar).display !== 'none'
      ? Math.max(8, (stickyBar.offsetHeight || 56) + 10)
      : 8;
  const effW = Math.min(w, Math.max(120, vw - 16));

  let x = touchMode ? cx - effW / 2 : cx + pad;
  let y = touchMode ? cy - h - pad : cy + pad;

  if (!touchMode && x + effW > vw - 8) x = cx - effW - pad;
  if (touchMode && y < 8) y = cy + pad + 8;
  else if (!touchMode && y + h > vh - bottomSafe) y = cy - h - pad;

  x = Math.max(8, Math.min(x, vw - effW - 8));
  y = Math.max(8, Math.min(y, Math.max(8, vh - bottomSafe - h)));
  tooltipEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function moveMapTooltip(event) {
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || tooltipEl.classList.contains('hidden') || !event) return;
  if (!event._fromLongPress && isTouchTooltipBlocked()) return;
  _tooltipPendingEvent = event;
  _tooltipPendingTouch = isTouchLikeEvent(event);
  if (_tooltipRafId !== null) return;
  _tooltipRafId = requestAnimationFrame(() => {
    _tooltipRafId = null;
    const ev = _tooltipPendingEvent;
    const touchMode = _tooltipPendingTouch;
    _tooltipPendingEvent = null;
    const el = document.getElementById('mapTooltip');
    if (el && ev) applyTooltipPosition(el, ev, touchMode);
  });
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
      const rawActiveList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
      const nonDigerActive = rawActiveList.filter((p) => !mapIsDigerId(p.id));
      const activeList = nonDigerActive.length > 0 ? nonDigerActive : rawActiveList;
      const pid = PARTY_MAP[state.mapPartyId] && isPartyActive(state.mapPartyId) && !mapIsDigerId(state.mapPartyId) ? state.mapPartyId : activeList[0].id;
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
  tooltipEl._cachedW = 0;
  tooltipEl._cachedH = 0;
  moveMapTooltip(event);
}

function hideMapTooltip() {
  if (_tooltipRafId !== null) {
    cancelAnimationFrame(_tooltipRafId);
    _tooltipRafId = null;
  }
  _tooltipPendingEvent = null;
  const tooltipEl = document.getElementById('mapTooltip');
  if (tooltipEl) {
    tooltipEl.classList.add('hidden');
    tooltipEl._cachedW = 0;
    tooltipEl._cachedH = 0;
    tooltipEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
  }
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
    tooltipEl._cachedW = 0;
    tooltipEl._cachedH = 0;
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
  tooltipEl._cachedW = 0;
  tooltipEl._cachedH = 0;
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
  const refreshEnhancedPos = (event) => {
    const el = document.getElementById('mapTooltip');
    if (el) {
      el._cachedW = 0;
      el._cachedH = 0;
    }
    if (event) moveMapTooltip(event);
  };
  if (typeof baseProv === 'function') {
    window.showMapTooltip = function (event, provId, ...rest) {
      if (!event?._fromLongPress && isTouchTooltipBlocked()) return;
      const r = baseProv.call(this, event, provId, ...rest);
      let modified = false;
      const el = document.getElementById('mapTooltip');
      const beforeLen = el ? el.innerHTML.length : 0;
      insertRegionSummary(provId);
      if (isTurnoutMapActive()) {
        const acc = getTurnoutMapAccessors();
        insertTurnoutLine(acc.label, acc.prov(Number(provId)));
      }
      if (el && el.innerHTML.length !== beforeLen) modified = true;
      if (modified) refreshEnhancedPos(event);
      return r;
    };
  }
  if (typeof baseDist === 'function') {
    window.showDistrictTooltip = function (event, provId, distId, ...rest) {
      if (!event?._fromLongPress && isTouchTooltipBlocked()) return;
      const r = baseDist.call(this, event, provId, distId, ...rest);
      let modified = false;
      const el = document.getElementById('mapTooltip');
      const beforeLen = el ? el.innerHTML.length : 0;
      insertRegionSummary(provId);
      if (isTurnoutMapActive()) {
        const acc = getTurnoutMapAccessors();
        insertTurnoutLine(acc.label, acc.dist(Number(provId), distId));
      }
      if (el && el.innerHTML.length !== beforeLen) modified = true;
      if (modified) refreshEnhancedPos(event);
      return r;
    };
  }
  const baseGeo = window.showGeoRegionTooltip;
  if (typeof baseGeo === 'function') {
    window.showGeoRegionTooltip = function (event, regionName, ...rest) {
      if (!event?._fromLongPress && isTouchTooltipBlocked()) return;
      return baseGeo.call(this, event, regionName, ...rest);
    };
  }
  const baseDemoTier = window.showDemoTierDistrictTooltip;
  if (typeof baseDemoTier === 'function') {
    window.showDemoTierDistrictTooltip = function (event, provId, distId, ...rest) {
      if (!event?._fromLongPress && isTouchTooltipBlocked()) return;
      return baseDemoTier.call(this, event, provId, distId, ...rest);
    };
  }
})();
