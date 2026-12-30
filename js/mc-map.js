'use strict';

function mcIsDigerMeta(meta) {
  return Boolean(meta && (meta.id === 'diger' || meta.id === 'solo_diger'));
}

function mcDigerLastCmp(a, b) {
  return (mcIsDigerMeta(a) ? 1 : 0) - (mcIsDigerMeta(b) ? 1 : 0);
}

/*************************************************************************
 * MONTE CARLO OLASILIK HARİTASI & YAN İSTATİSTİK PANELİ (mc-map.js)
 * - 81 İl & 973 İlçe olasılık katmanları
 * - İle tıklayınca il sınırına yakınlaşma ve o ilin ilçelerini haritada gösterme
 * - Haritanın hemen yanında İl / Seçim Çevresi / İlçe olasılık detay paneli
 *************************************************************************/

const mcMapRuntime = {
  viewBox: typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660',
  svg: null,
  rootG: null,
  provincesG: null,
  focusedDistrictsG: null,
  focusedDistrictLabelsG: null,
  districtsG: null,
  bordersG: null,
  zoomBehavior: null,
  focusedProvId: null,
  districtsBuilt: false,
  initialized: false,
  shellBuilt: false,
  lastLayerKey: null,
  lastModeSig: null,
  lastResultsRef: null,
};

function mcTriggerFade(elOrSel, className = 'map-layer-fade') {
  if (typeof triggerMapFade === 'function') {
    triggerMapFade(elOrSel, className);
    return;
  }
  if (!elOrSel) return;
  const el = typeof elOrSel.node === 'function' ? elOrSel.node() : elOrSel;
  if (!el || !el.classList) return;
  el.classList.remove('map-layer-fade', 'map-data-fade', 'map-stage-enter');
  if (typeof el.getBoundingClientRect === 'function') {
    void el.getBoundingClientRect();
  }
  el.classList.add(className);
}

function getMcPartyShade(hexColor, t) {
  const c = d3.color(hexColor || '#4f46e5');
  if (!c) return '#cbd5e1';
  const clamped = Math.max(0, Math.min(1, t));
  return d3.interpolateRgb('#f1f5f9', c.formatHex())(0.18 + clamped * 0.82);
}

function getMcHeatColor(t, palette = 'rose') {
  const clamped = Math.max(0, Math.min(1, t));
  if (palette === 'rose') {
    return d3.interpolateRgbBasis(['#f8fafc', '#fde68a', '#f97316', '#be123c'])(clamped);
  }
  if (palette === 'competitive') {
    return d3.interpolateRgbBasis(['#f8fafc', '#ddd6fe', '#7c3aed', '#4c1d95'])(clamped);
  }
  return d3.interpolateRgbBasis(['#f8fafc', '#93c5fd', '#2563eb', '#1e3a8a'])(clamped);
}

function getMcDistGIdxById(results) {
  const map = new Map();
  for (const d of results?.districts || []) {
    map.set(d.id, d.globalIdx);
  }
  return map;
}

function ensureMcMapShell(slotEl) {
  if (!slotEl) return;
  if (mcMapRuntime.shellBuilt && document.getElementById('mcTurkeyMapSvg')) return;

  slotEl.innerHTML = `
    <div class="ui-card p-3.5 sm:p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0"></span>
          <h3 class="text-sm font-extrabold text-slate-900">Türkiye Olasılık Haritası</h3>
          <div class="ui-segmented inline-flex text-[11px] font-bold">
            <button type="button" id="mcMapLevelProvBtn" data-mc-map-level="province" class="px-2.5 py-1 rounded-[7px] transition">81 İl</button>
            <button type="button" id="mcMapLevelDistBtn" data-mc-map-level="district" class="px-2.5 py-1 rounded-[7px] transition">973 İlçe</button>
          </div>
          <div id="mcMapElectionGroup" class="ui-segmented inline-flex text-[11px] font-bold">
            <button type="button" id="mcMapElectionMvBtn" data-mc-map-election="mv" class="px-2.5 py-1 rounded-[7px] transition">🏛️ MV</button>
            <button type="button" id="mcMapElectionCbBtn" data-mc-map-election="cb" class="px-2.5 py-1 rounded-[7px] transition">🗳️ CB</button>
          </div>
          <button type="button" id="mcMapBackTurkeyBtn" class="hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/90 transition">
            ← Tüm Türkiye (81 İl)
          </button>
          <span id="mcMapFocusedProvBadge" class="hidden px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-900 text-white"></span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 w-full sm:w-auto max-w-full">
          <select id="mcMapModeSel" class="w-full sm:w-auto max-w-full px-2.5 py-1.5 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600">
            <option value="winProb">MV: En Olası 1. Parti (Kesinlik Tonlu)</option>
            <option value="flipProb">MV: 2023'ten El Değiştirme İhtimali (%)</option>
            <option value="margin">MV: Çekişme Haritası (Beklenen Fark)</option>
            <option value="partySeat">MV: Parti Vekil Çıkarma İhtimali P(≥1)</option>
            <option value="partyVote">MV: Parti Beklenen Oy Oranı (%)</option>
            <option value="cbR1">CB: 1. Tur En Olası Lider</option>
            <option value="cbR2">CB: 2. Tur En Olası Lider</option>
            <option value="cbCandR1">CB: Aday Beklenen Oy Oranı (1. Tur %)</option>
            <option value="cbCandR2">CB: Aday Beklenen Oy Oranı (2. Tur %)</option>
            <option value="cbMargin">CB: Çekişme Haritası (1. Tur Fark)</option>
          </select>

          <select id="mcMapPartySel" class="hidden w-full sm:w-auto max-w-full px-2.5 py-1.5 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600"></select>
          <select id="mcMapCandSel" class="hidden w-full sm:w-auto max-w-full px-2.5 py-1.5 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600"></select>

          <div class="map-glass-control inline-flex items-center rounded-lg overflow-hidden">
            <button type="button" id="mcMapZoomInBtn" title="Yakınlaş" class="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-white/70 border-r border-slate-200/80 transition">+</button>
            <button type="button" id="mcMapZoomOutBtn" title="Uzaklaş" class="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-white/70 border-r border-slate-200/80 transition">−</button>
            <button type="button" id="mcMapZoomResetBtn" title="Haritayı Sıfırla" class="px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-white/70 transition">Sıfırla</button>
          </div>

          <button type="button" id="mcMapToggleCollapseBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition">
            Gizle
          </button>
        </div>
      </div>

      <div id="mcMapCanvasWrap" class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div class="xl:col-span-7 space-y-2.5">
          <div class="map-stage-light relative border border-slate-200/90 rounded-xl overflow-hidden">
            <svg id="mcTurkeyMapSvg" class="map-svg-elevated w-full h-auto max-h-[460px] block select-none cursor-grab active:cursor-grabbing"></svg>
          </div>
          <div id="mcMapLegend" class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-0.5"></div>
        </div>

        <div id="mcMapSidePanel" class="xl:col-span-5 ui-inner-card p-3.5 space-y-3"></div>
      </div>

      <div id="mcMapBottomSection" class="hidden pt-3 border-t border-slate-200/80"></div>
    </div>
  `;

  mcMapRuntime.shellBuilt = true;
  mcMapRuntime.initialized = false;
  mcMapRuntime.districtsBuilt = false;
  mcMapRuntime.focusedProvId = null;

  initMcMapSvg();
  bindMcMapControls();
}

function initMcMapSvg() {
  if (typeof d3 === 'undefined') return;
  const svgNode = document.getElementById('mcTurkeyMapSvg');
  if (!svgNode) return;

  const svg = d3.select(svgNode);
  svg.attr('viewBox', mcMapRuntime.viewBox).attr('preserveAspectRatio', 'xMidYMid meet');
  svg.selectAll('*').remove();

  const rootG = svg.append('g').attr('class', 'mc-map-root');
  const provincesG = rootG
    .append('g')
    .attr('class', 'mc-provinces-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');
  const focusedDistrictsG = rootG
    .append('g')
    .attr('class', 'mc-focused-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  const focusedDistrictLabelsG = rootG
    .append('g')
    .attr('class', 'mc-focused-district-labels pointer-events-none')
    .style('display', 'none');
  const districtsG = rootG
    .append('g')
    .attr('class', 'mc-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  const bordersG = rootG
    .append('g')
    .attr('class', 'mc-borders-layer pointer-events-none')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const mappedProvs = PROVINCES.map((p, idx) => ({
    idx,
    id: p.id,
    plate: p.plate,
    name: p.name,
    d: svgData[p.id]?.d || '',
  })).filter((p) => p.d);

  provincesG
    .selectAll('path.mc-prov-path')
    .data(mappedProvs, (d) => d.id)
    .join('path')
    .attr('class', 'mc-prov-path province-path')
    .attr('data-prov-idx', (d) => d.idx)
    .attr('data-prov-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', '#e2e8f0')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.3)
    .on('mouseenter', (event, d) => showMcProvinceTooltip(event, d.idx))
    .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
    .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
    .on('click', (_, d) => handleMcMapProvinceClick(d.idx));

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 14])
    .translateExtent([
      [-60, -60],
      [1500, 700],
    ]);

  if (typeof window.configureSmoothMapZoom === 'function') {
    window.configureSmoothMapZoom(svg, rootG, zoomBehavior);
  } else {
    zoomBehavior.on('zoom', (event) => {
      rootG.attr('transform', event.transform);
    });
    svg.call(zoomBehavior).on('dblclick.zoom', null);
  }

  if (typeof window.attachMapTouchLongPressTooltips === 'function') {
    window.attachMapTouchLongPressTooltips(svg.node(), {
      onLongPressTarget: (ev, target) => {
        const distEl = target.closest('[data-dist-gidx]');
        if (distEl) {
          const gIdx = Number(distEl.getAttribute('data-dist-gidx'));
          if (Number.isFinite(gIdx) && gIdx >= 0) {
            showMcDistrictTooltip(ev, gIdx);
            return true;
          }
        }
        const provEl = target.closest('[data-prov-idx]');
        if (provEl) {
          const pIdx = Number(provEl.getAttribute('data-prov-idx'));
          if (Number.isFinite(pIdx) && pIdx >= 0) {
            showMcProvinceTooltip(ev, pIdx);
            return true;
          }
        }
        return false;
      },
    });
  }

  mcMapRuntime.svg = svg;
  mcMapRuntime.rootG = rootG;
  mcMapRuntime.provincesG = provincesG;
  mcMapRuntime.focusedDistrictsG = focusedDistrictsG;
  mcMapRuntime.focusedDistrictLabelsG = focusedDistrictLabelsG;
  mcMapRuntime.districtsG = districtsG;
  mcMapRuntime.bordersG = bordersG;
  mcMapRuntime.zoomBehavior = zoomBehavior;
  mcMapRuntime.initialized = true;
}

function zoomMcMapToProvince(provId) {
  if (!mcMapRuntime.svg || !mcMapRuntime.zoomBehavior || !mcMapRuntime.initialized) return;
  const vbParts = mcMapRuntime.viewBox.split(/\s+/).map(Number);
  const vbX = vbParts[0] || -15;
  const vbY = vbParts[1] || -15;
  const vbW = vbParts[2] || 1470;
  const vbH = vbParts[3] || 660;

  let bbox = null;
  const provPathNode = mcMapRuntime.provincesG
    .selectAll('path.mc-prov-path')
    .filter(function () {
      return Number(this.getAttribute('data-prov-id')) === Number(provId);
    })
    .nodes()[0];

  if (provPathNode && typeof provPathNode.getBBox === 'function') {
    try {
      bbox = provPathNode.getBBox();
    } catch (_e) {
      bbox = null;
    }
  }
  if (!bbox || bbox.width <= 0 || bbox.height <= 0) {
    const allDistData =
      typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
    const cfg = allDistData ? allDistData[provId] : null;
    if (cfg && cfg.viewBox) {
      const p = cfg.viewBox.split(/\s+/).map(Number);
      if (p.length === 4 && p[2] > 0 && p[3] > 0) {
        bbox = { x: p[0], y: p[1], width: p[2], height: p[3] };
      }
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
  mcMapRuntime.svg.transition().duration(360).call(mcMapRuntime.zoomBehavior.transform, transform);
}

function resetMcMapZoom(clearFocused = true) {
  if (clearFocused) {
    mcUiState.zoomedProvId = null;
    mcUiState.selectedRegionIdx = null;
    mcUiState.selectedDistrictIdx = null;
    mcUiState.mapSideKind = mcUiState.mapLevel === 'district' ? 'district' : 'province';
    mcMapRuntime.focusedProvId = null;
    if (mcMapRuntime.focusedDistrictsG) {
      mcMapRuntime.focusedDistrictsG.selectAll('*').remove();
      mcMapRuntime.focusedDistrictsG.style('display', 'none');
    }
    if (mcMapRuntime.focusedDistrictLabelsG) {
      mcMapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
      mcMapRuntime.focusedDistrictLabelsG.style('display', 'none');
    }
  }
  if (mcMapRuntime.svg && mcMapRuntime.zoomBehavior) {
    mcMapRuntime.svg.transition().duration(280).call(mcMapRuntime.zoomBehavior.transform, d3.zoomIdentity);
  }
  updateMcMapPanel();
  if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
    renderMcTabsOnly();
  }
}

function ensureMcFocusedProvinceDistrictPaths(provId, results) {
  if (!mcMapRuntime.initialized) return null;
  const allDistData =
    typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  const cfg = allDistData ? allDistData[provId] : null;
  if (!cfg || !Array.isArray(cfg.districts)) {
    mcMapRuntime.focusedDistrictsG.selectAll('*').remove();
    mcMapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
    mcMapRuntime.focusedProvId = null;
    return null;
  }

  const gIdxById = getMcDistGIdxById(results);
  const distItems = cfg.districts
    .filter((d) => d.d)
    .map((d) => ({
      ...d,
      globalIdx: gIdxById.get(d.id) ?? -1,
    }));

  if (mcMapRuntime.focusedProvId !== provId) {
    mcMapRuntime.focusedDistrictsG.selectAll('*').remove();
    mcMapRuntime.focusedDistrictsG
      .selectAll('path.mc-focused-dist-path')
      .data(distItems, (d) => d.id)
      .join('path')
      .attr('class', 'mc-focused-dist-path district-path')
      .attr('data-prov-id', cfg.provId)
      .attr('data-dist-id', (d) => d.id)
      .attr('data-dist-gidx', (d) => d.globalIdx)
      .attr('d', (d) => d.d)
      .on('mouseenter', (event, d) => {
        if (d.globalIdx >= 0) showMcDistrictTooltip(event, d.globalIdx);
      })
      .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
      .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
      .on('click', (event, d) => {
        if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
        if (d.globalIdx >= 0) handleMcMapDistrictClick(d.globalIdx);
      });

    mcMapRuntime.focusedProvId = provId;
  }

  return cfg;
}

function buildMcMapDistrictPathsIfNeeded(results) {
  if (!mcMapRuntime.initialized || mcMapRuntime.districtsBuilt) return;
  const allDistData =
    typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  if (!allDistData) return;

  const gIdxById = getMcDistGIdxById(results);
  const flat = [];
  let seqIdx = 0;
  for (let i = 0; i < PROVINCES.length; i++) {
    const pr = PROVINCES[i];
    const cfg = allDistData[pr.id];
    for (const d of (cfg && cfg.districts) || []) {
      const gIdx = gIdxById.has(d.id) ? gIdxById.get(d.id) : seqIdx;
      if (d.d) {
        flat.push({
          globalIdx: gIdx,
          id: d.id,
          provId: pr.id,
          provIdx: i,
          name: d.name,
          d: d.d,
        });
      }
      seqIdx++;
    }
  }

  mcMapRuntime.districtsG
    .selectAll('path.mc-dist-path')
    .data(flat, (d) => d.id)
    .join('path')
    .attr('class', 'mc-dist-path national-district-path')
    .attr('data-dist-gidx', (d) => d.globalIdx)
    .attr('d', (d) => d.d)
    .attr('fill', '#e2e8f0')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 0.45)
    .on('mouseenter', (event, d) => showMcDistrictTooltip(event, d.globalIdx))
    .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
    .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
    .on('click', (_, d) => handleMcMapDistrictClick(d.globalIdx));

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const borders = PROVINCES.filter((p) => svgData[p.id]?.d).map((p) => ({
    id: p.id,
    d: svgData[p.id].d,
  }));
  mcMapRuntime.bordersG
    .selectAll('path.mc-border-path')
    .data(borders, (d) => d.id)
    .join('path')
    .attr('class', 'mc-border-path national-province-border')
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.25);

  mcMapRuntime.districtsBuilt = true;
}

function bindMcMapControls() {
  document.querySelectorAll('[data-mc-map-level]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lvl = btn.getAttribute('data-mc-map-level');
      mcUiState.mapLevel = lvl;
      if (lvl === 'district') {
        mcUiState.zoomedProvId = null;
        mcUiState.mapSideKind = 'district';
        mcMapRuntime.focusedProvId = null;
        if (mcMapRuntime.svg && mcMapRuntime.zoomBehavior) {
          mcMapRuntime.svg.transition().duration(260).call(mcMapRuntime.zoomBehavior.transform, d3.zoomIdentity);
        }
      } else {
        mcUiState.mapSideKind = 'province';
      }
      updateMcMapPanel();
    });
  });

  document.querySelectorAll('[data-mc-map-election]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mc-map-election') === 'cb' ? 'cb' : 'mv';
      if (next === 'cb' && !MC_GLOBAL_RUN_STATE.lastResults?.presidential) return;
      mcUiState.electionFocus = next;
      if (next === 'cb') {
        if (!String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = mcUiState.cbRound === 2 ? 'cbR2' : 'cbR1';
        }
      } else {
        if (String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = 'winProb';
        }
      }
      updateMcMapPanel(false);
      if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
        renderMcTabsOnly();
      }
    });
  });

  document.getElementById('mcMapBackTurkeyBtn')?.addEventListener('click', () => {
    resetMcMapZoom(true);
  });

  document.getElementById('mcMapModeSel')?.addEventListener('change', (e) => {
    mcUiState.mapMode = e.target.value;
    const isCbMode = String(mcUiState.mapMode).startsWith('cb');
    mcUiState.electionFocus = isCbMode ? 'cb' : 'mv';
    if (mcUiState.mapMode === 'cbR2' || mcUiState.mapMode === 'cbCandR2') {
      mcUiState.cbRound = 2;
      mcUiState.sideCbRound = 2;
    } else if (isCbMode) {
      mcUiState.cbRound = 1;
      mcUiState.sideCbRound = 1;
    }
    updateMcMapPanel();
    if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
      renderMcTabsOnly();
    }
  });

  document.getElementById('mcMapPartySel')?.addEventListener('change', (e) => {
    mcUiState.mapPartyIdx = Number(e.target.value) || 0;
    updateMcMapPanel();
  });

  document.getElementById('mcMapCandSel')?.addEventListener('change', (e) => {
    const cIdx = Number(e.target.value) || 0;
    mcUiState.mapCandIdx = cIdx;
    mcUiState.sideCbCandIdx = cIdx;
    updateMcMapPanel();
  });

  document.getElementById('mcMapZoomInBtn')?.addEventListener('click', () => {
    if (mcMapRuntime.svg && mcMapRuntime.zoomBehavior) {
      mcMapRuntime.svg.transition().duration(200).call(mcMapRuntime.zoomBehavior.scaleBy, 1.45);
    }
  });
  document.getElementById('mcMapZoomOutBtn')?.addEventListener('click', () => {
    if (mcMapRuntime.svg && mcMapRuntime.zoomBehavior) {
      mcMapRuntime.svg.transition().duration(200).call(mcMapRuntime.zoomBehavior.scaleBy, 1 / 1.45);
    }
  });
  document.getElementById('mcMapZoomResetBtn')?.addEventListener('click', () => {
    resetMcMapZoom(true);
  });

  document.getElementById('mcMapToggleCollapseBtn')?.addEventListener('click', () => {
    mcUiState.mapCollapsed = !mcUiState.mapCollapsed;
    updateMcMapPanel();
  });
}

function handleMcMapProvinceClick(provIdx) {
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  const prov = results?.provinces?.[provIdx] || PROVINCES[provIdx];
  if (!prov) return;

  mcUiState.mapLevel = 'province';
  mcUiState.regionScope = 'province';
  mcUiState.selectedRegionIdx = provIdx;
  mcUiState.mapSideKind = 'province';
  mcUiState.zoomedProvId = prov.id;

  updateMcMapPanel(true);
  if (mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') {
    renderMcTabsOnly();
  }
}

function handleMcMapDistrictClick(globalIdx) {
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  const dist = results?.districts?.[globalIdx];
  if (!dist) return;

  mcUiState.selectedDistrictIdx = globalIdx;
  mcUiState.mapSideKind = 'district';
  mcUiState.regionScope = 'province';
  mcUiState.selectedRegionIdx = dist.provIdx;
  if (mcUiState.mapLevel === 'province') {
    mcUiState.zoomedProvId = dist.provId;
  }

  updateMcMapPanel();
  if (mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') {
    renderMcTabsOnly();
  }
}

function showMcProvinceTooltip(event, provIdx) {
  if (event && event.type === 'mouseenter' && !event._fromLongPress && typeof window.isTouchTooltipBlocked === 'function' && window.isTouchTooltipBlocked()) {
    return;
  }
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || !results || !results.provinces[provIdx]) return;

  const pr = results.provinces[provIdx];
  const isCbFocus = (mcUiState.electionFocus === 'cb' || String(mcUiState.mapMode).startsWith('cb')) && Boolean(results.presidential);
  const presRow = results.presidential ? results.presidential.provPres[provIdx] : null;

  if (isCbFocus && presRow) {
    const cands = results.presidential.candidates;
    const isR2 = mcUiState.mapMode === 'cbR2' || mcUiState.mapMode === 'cbCandR2' || mcUiState.cbRound === 2;
    const rows = cands
      .map((c, cIdx) => {
        const st = isR2 ? presRow.r2VoteStats?.[cIdx] : presRow.r1VoteStats?.[cIdx];
        const firstP = isR2 ? presRow.r2FirstProb[cIdx] : presRow.r1FirstProb[cIdx];
        return { c, cIdx, st, firstP };
      })
      .filter((x) => (isR2 ? (x.st || x.firstP >= 0.1) : true))
      .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.firstP - a.firstP)
      .slice(0, 4);
    const mvTop = results.parties[pr.topWinnerIdx];
    const margin = isR2 ? presRow.r2ExpectedMargin : presRow.r1ExpectedMargin;

    tooltipEl.innerHTML = `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1">
          <span class="font-extrabold text-white">${pr.plate} ${mcEsc(pr.name)}</span>
          <span class="px-1.5 py-0.5 rounded bg-indigo-900/90 text-indigo-100 font-bold text-[10px]">CB ${isR2 ? '2. Tur' : '1. Tur'}</span>
        </div>
        <div class="space-y-1">
          ${rows.map((x) => `
            <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span class="inline-flex items-center gap-1.5 font-bold">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.c.color)}"></span>
                <span>${mcEsc(x.c.name)}</span>
              </span>
              <span class="text-slate-300">Oy: <strong class="text-sky-300">${x.st ? mcPct(x.st.mean) : '—'}</strong> · 1.: <strong class="text-white">${mcProb(x.firstP)}</strong></span>
            </div>
          `).join('')}
        </div>
        <div class="pt-1 border-t border-slate-700/80 flex items-center justify-between text-[10.5px] text-slate-300 tabular-nums">
          <span>CB Ort. Fark: <strong class="text-white">${mcNum(margin, 1)}p</strong></span>
          <span>MV: <strong class="text-emerald-300">${mcEsc(mvTop?.short)} (${mcProb(pr.firstVoteProb[pr.topWinnerIdx])})</strong></span>
        </div>
        <div class="text-[10px] text-indigo-300 font-semibold">İlçeleri görmek ve detay için tıklayın</div>
      </div>
    `;
    tooltipEl.classList.remove('hidden');
    if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
    return;
  }

  const tipJlP2M = typeof mcBuildActiveJlP2M === 'function'
    ? mcBuildActiveJlP2M(results.parties, pr.partyStats, pr.jlMainByParty, true)
    : {};
  const topWinRaw = pr.firstVoteProb
    .map((prob, pIdx) => ({ p: results.parties[pIdx], prob, st: pr.partyStats[pIdx] }))
    .filter((x) => x.p && !mcIsDigerMeta(x.p) && (x.prob >= 0.1 || x.st.probAtLeast1 >= 0.5))
    .sort((a, b) => b.prob - a.prob || b.st.voteStats.mean - a.st.voteStats.mean);
  const topWinOrdered = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(topWinRaw, tipJlP2M, {
        getId: (x) => x.p.id,
        getSeats: (x) => x.st?.seatMean || 0,
        getVal: (x) => x.st?.voteStats?.mean || 0,
        isDiger: (x) => mcIsDigerMeta(x.p),
      })
    : topWinRaw;
  const topWin = typeof slicePreservingJointListPartners === 'function'
    ? slicePreservingJointListPartners(topWinOrdered, 4, tipJlP2M, (x) => x.p.id)
    : topWinOrdered.slice(0, 4);

  let presHtml = '';
  if (presRow) {
    const cands = results.presidential.candidates;
    let b1 = 0;
    let b2 = 0;
    for (let c = 1; c < cands.length; c++) {
      if (presRow.r1FirstProb[c] > presRow.r1FirstProb[b1]) b1 = c;
      if (presRow.r2FirstProb[c] > presRow.r2FirstProb[b2]) b2 = c;
    }
    presHtml = `
      <div class="pt-1.5 mt-1.5 border-t border-slate-700/80 text-[10.5px] flex items-center justify-between gap-2">
        <span class="text-slate-300">CB 1T / 2T:</span>
        <span class="font-bold text-white">${mcEsc(cands[b1]?.name?.split(' ').pop())} ${mcProb(presRow.r1FirstProb[b1])} · ${mcEsc(cands[b2]?.name?.split(' ').pop())} ${mcProb(presRow.r2FirstProb[b2])}</span>
      </div>
    `;
  }

  tooltipEl.innerHTML = `
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1">
        <span class="font-extrabold text-white">${pr.plate} ${mcEsc(pr.name)}</span>
        <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-bold text-[10px]">${pr.mv} MV</span>
      </div>
      <div class="space-y-1">
        ${topWin.map((x) => `
          <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span class="inline-flex items-center gap-1.5 font-bold">
              <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.p.color)}"></span>
              <span>${mcEsc(x.p.short)}</span>
            </span>
            <span class="text-slate-300">1.: <strong class="text-white">${mcProb(x.prob)}</strong> · ≥1 MV: <strong class="text-emerald-300">${mcProb(x.st.probAtLeast1)}</strong></span>
          </div>
        `).join('')}
      </div>
      <div class="pt-1 border-t border-slate-700/80 flex items-center justify-between text-[10.5px] text-slate-300 tabular-nums">
        <span>Değişim: <strong class="text-amber-300">${mcProb(pr.flipProb)}</strong></span>
        <span>Ort. Fark: <strong class="text-white">${mcNum(pr.expectedMargin, 1)}p</strong></span>
      </div>
      ${presHtml}
      <div class="text-[10px] text-indigo-300 font-semibold">İlçeleri görmek ve detay için tıklayın</div>
    </div>
  `;
  tooltipEl.classList.remove('hidden');
  if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
}

function showMcDistrictTooltip(event, globalIdx) {
  if (event && event.type === 'mouseenter' && !event._fromLongPress && typeof window.isTouchTooltipBlocked === 'function' && window.isTouchTooltipBlocked()) {
    return;
  }
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  const tooltipEl = document.getElementById('mapTooltip');
  if (!tooltipEl || !results || !results.districts || !results.districts[globalIdx]) return;

  const d = results.districts[globalIdx];
  const isCbFocus = (mcUiState.electionFocus === 'cb' || String(mcUiState.mapMode).startsWith('cb')) && Boolean(results.presidential);

  if (isCbFocus && results.presidential && d.presR1FirstProb) {
    const cands = results.presidential.candidates;
    const isR2 = mcUiState.mapMode === 'cbR2' || mcUiState.mapMode === 'cbCandR2' || mcUiState.cbRound === 2;
    const rows = cands
      .map((c, cIdx) => {
        const st = isR2 ? d.presR2VoteStats?.[cIdx] : d.presR1VoteStats?.[cIdx];
        const firstP = isR2 ? d.presR2FirstProb?.[cIdx] : d.presR1FirstProb?.[cIdx];
        return { c, cIdx, st, firstP };
      })
      .filter((x) => (isR2 ? (x.st || (x.firstP || 0) >= 0.1) : true))
      .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || (b.firstP || 0) - (a.firstP || 0))
      .slice(0, 4);
    const mvTop = results.parties[d.topWinnerIdx];
    const margin = isR2 ? d.presR2ExpectedMargin : d.presR1ExpectedMargin;

    tooltipEl.innerHTML = `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1">
          <div>
            <div class="font-extrabold text-white">${mcEsc(d.name)}</div>
            <div class="text-[10px] text-slate-400">${d.plate} ${mcEsc(d.provName)}</div>
          </div>
          <span class="px-1.5 py-0.5 rounded bg-indigo-900/90 text-indigo-100 font-bold text-[10px]">CB ${isR2 ? '2. Tur' : '1. Tur'}</span>
        </div>
        <div class="space-y-1">
          ${rows.map((x) => `
            <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span class="inline-flex items-center gap-1.5 font-bold">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.c.color)}"></span>
                <span>${mcEsc(x.c.name)}</span>
              </span>
              <span class="text-slate-300">Oy: <strong class="text-sky-300">${x.st ? mcPct(x.st.mean) : '—'}</strong> · 1.: <strong class="text-white">${mcProb(x.firstP)}</strong></span>
            </div>
          `).join('')}
        </div>
        <div class="pt-1 border-t border-slate-700/80 flex items-center justify-between text-[10.5px] text-slate-300 tabular-nums">
          <span>CB Ort. Fark: <strong class="text-white">${mcNum(margin, 1)}p</strong></span>
          <span>MV: <strong class="text-emerald-300">${mcEsc(mvTop?.short)} (${mcProb(d.firstVoteProb[d.topWinnerIdx])})</strong></span>
        </div>
      </div>
    `;
    tooltipEl.classList.remove('hidden');
    if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
    return;
  }

  const topWin = d.firstVoteProb
    .map((prob, pIdx) => ({ p: results.parties[pIdx], prob, st: d.partyStats[pIdx] }))
    .filter((x) => x.p && !mcIsDigerMeta(x.p) && (x.prob >= 0.1 || x.st.mean >= 3))
    .sort((a, b) => b.prob - a.prob || b.st.mean - a.st.mean)
    .slice(0, 3);

  let presHtml = '';
  if (results.presidential && d.presR1FirstProb) {
    const cands = results.presidential.candidates;
    let b1 = 0;
    let b2 = 0;
    for (let c = 1; c < cands.length; c++) {
      if (d.presR1FirstProb[c] > d.presR1FirstProb[b1]) b1 = c;
      if (d.presR2FirstProb[c] > d.presR2FirstProb[b2]) b2 = c;
    }
    presHtml = `
      <div class="pt-1.5 mt-1.5 border-t border-slate-700/80 text-[10.5px] flex items-center justify-between gap-2">
        <span class="text-slate-300">CB 1T / 2T:</span>
        <span class="font-bold text-white">${mcEsc(cands[b1]?.name?.split(' ').pop())} ${mcProb(d.presR1FirstProb[b1])} · ${mcEsc(cands[b2]?.name?.split(' ').pop())} ${mcProb(d.presR2FirstProb[b2])}</span>
      </div>
    `;
  }

  tooltipEl.innerHTML = `
    <div class="space-y-1.5">
      <div class="border-b border-slate-700/80 pb-1">
        <div class="font-extrabold text-white">${mcEsc(d.name)}</div>
        <div class="text-[10px] text-slate-400">${d.plate} ${mcEsc(d.provName)}</div>
      </div>
      <div class="space-y-1">
        ${topWin.map((x) => `
          <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span class="inline-flex items-center gap-1.5 font-bold">
              <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.p.color)}"></span>
              <span>${mcEsc(x.p.short)}</span>
            </span>
            <span class="text-slate-300">1.: <strong class="text-white">${mcProb(x.prob)}</strong> · Oy: <strong class="text-sky-300">${mcPct(x.st.mean)}</strong></span>
          </div>
        `).join('')}
      </div>
      <div class="pt-1 border-t border-slate-700/80 flex items-center justify-between text-[10.5px] text-slate-300 tabular-nums">
        <span>Değişim: <strong class="text-amber-300">${mcProb(d.flipProb)}</strong></span>
        <span>Ort. Fark: <strong class="text-white">${mcNum(d.expectedMargin, 1)}p</strong></span>
      </div>
      ${presHtml}
    </div>
  `;
  tooltipEl.classList.remove('hidden');
  if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
}

function renderMcMapSidePanel(results) {
  const panel = document.getElementById('mcMapSidePanel');
  if (!panel || !results) return;

  const hasDists = Boolean(results.districts && results.districts.length > 0);
  const showDist = mcUiState.mapSideKind === 'district' && hasDists && mcUiState.selectedDistrictIdx !== null && mcUiState.selectedDistrictIdx >= 0;
  const hasPres = Boolean(results.presidential);
  const isCbSide = mcUiState.electionFocus === 'cb' && hasPres;

  const renderSideElectionBar = () => {
    if (!hasPres) return '';
    return `
      <div class="ui-segmented inline-flex text-[11px] font-bold">
        <button type="button" data-mc-side-election="mv" class="px-2.5 py-1 rounded-[7px] transition ${!isCbSide ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🏛️ MV Dağılımı</button>
        <button type="button" data-mc-side-election="cb" class="px-2.5 py-1 rounded-[7px] transition ${isCbSide ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🗳️ Cumhurbaşkanlığı</button>
      </div>
    `;
  };

  const bindSideElectionAndCbEvents = (scope) => {
    panel.querySelectorAll('[data-mc-side-election]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-mc-side-election') === 'cb' ? 'cb' : 'mv';
        if (next === 'cb' && !hasPres) return;
        mcUiState.electionFocus = next;
        if (next === 'cb') {
          if (!String(mcUiState.mapMode).startsWith('cb')) {
            mcUiState.mapMode = mcUiState.sideCbRound === 2 ? 'cbR2' : 'cbR1';
          }
        } else if (String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = 'winProb';
        }
        updateMcMapPanel(false);
        if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
          renderMcTabsOnly();
        }
      });
    });

    panel.querySelectorAll('[data-mc-side-cb-round]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = Number(btn.getAttribute('data-mc-side-cb-round')) === 2 ? 2 : 1;
        mcUiState.sideCbRound = r;
        mcUiState.cbRound = r;
        if (mcUiState.mapMode === 'cbR1' || mcUiState.mapMode === 'cbR2') {
          mcUiState.mapMode = r === 2 ? 'cbR2' : 'cbR1';
        } else if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
          mcUiState.mapMode = r === 2 ? 'cbCandR2' : 'cbCandR1';
        }
        updateMcMapPanel(false);
        if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
          renderMcTabsOnly();
        }
      });
    });

    panel.querySelectorAll('[data-mc-side-entity-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mcUiState.entityViewMode = btn.getAttribute('data-mc-side-entity-view') === 'alliance' ? 'alliance' : 'party';
        renderMcMapSidePanel(results);
        renderMcMapBottomSection(results);
        if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
          renderMcTabsOnly();
        }
      });
    });

    const rowAttr = scope === 'district' ? 'data-mc-side-dist-cb-cand' : 'data-mc-side-prov-cb-cand';
    panel.querySelectorAll(`[${rowAttr}]`).forEach((tr) => {
      tr.addEventListener('click', () => {
        const cIdx = Number(tr.getAttribute(rowAttr)) || 0;
        mcUiState.sideCbCandIdx = cIdx;
        if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
          mcUiState.mapCandIdx = cIdx;
          updateMcMapPanel(false);
        } else {
          renderMcMapSidePanel(results);
          renderMcMapBottomSection(results);
        }
      });
    });
  };

  if (showDist) {
    if (mcUiState.selectedDistrictIdx >= results.districts.length) mcUiState.selectedDistrictIdx = 0;
    const sel = results.districts[mcUiState.selectedDistrictIdx] || results.districts[0];
    const distEv = typeof getMcEntityViewForItem === 'function'
      ? getMcEntityViewForItem(results, sel, 'district')
      : {
          isAllianceMode: false,
          entities: results.parties,
          stats: sel.partyStats,
          firstVoteProb: sel.firstVoteProb,
          flipProb: sel.flipProb,
          expectedMargin: sel.expectedMargin,
        };
    const isAllMode = distEv.isAllianceMode;
    if (isAllMode) {
      if (mcUiState.selectedDistBlockIdx >= distEv.entities.length) mcUiState.selectedDistBlockIdx = 0;
    } else if (mcUiState.selectedDistPartyIdx >= results.parties.length) {
      mcUiState.selectedDistPartyIdx = 0;
    }
    const activeDistEntityIdx = isAllMode ? mcUiState.selectedDistBlockIdx : mcUiState.selectedDistPartyIdx;
    const selEntities = distEv.stats
      .map((st, eIdx) => ({ meta: distEv.entities[eIdx], st, firstProb: distEv.firstVoteProb[eIdx] || 0 }))
      .filter((x) => x.meta && x.st && x.st.max > 0.05)
      .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || (b.st.mean - a.st.mean));
    const selParties = sel.partyStats
      .map((st, pIdx) => ({ meta: results.parties[pIdx], st, firstProb: sel.firstVoteProb[pIdx] }))
      .filter((x) => x.st.max > 0.05)
      .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || (b.st.mean - a.st.mean));

    const provDists = results.districts.filter((d) => d.provIdx === sel.provIdx);

    if (isCbSide) {
      const cands = results.presidential.candidates;
      if (mcUiState.sideCbCandIdx >= cands.length) mcUiState.sideCbCandIdx = 0;
      const round = mcUiState.sideCbRound === 2 ? 2 : 1;
      const selCandIdx = mcUiState.sideCbCandIdx;
      const cbDistMargin = round === 2 ? sel.presR2ExpectedMargin : sel.presR1ExpectedMargin;
      const candRows = cands
        .map((c, cIdx) => ({
          c,
          cIdx,
          st: round === 2 ? sel.presR2VoteStats?.[cIdx] : sel.presR1VoteStats?.[cIdx],
          firstProb: (round === 2 ? sel.presR2FirstProb?.[cIdx] : sel.presR1FirstProb?.[cIdx]) || 0,
          appearProb: round === 2 ? (sel.presR2AppearProb?.[cIdx] || 0) : 100,
        }))
        .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.firstProb - a.firstProb);

      const topMvParties = selParties.filter((x) => !mcIsDigerMeta(x.meta)).slice(0, 3);

      panel.innerHTML = `
        <div class="space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[10px] font-bold">İlçe</span>
                <h4 class="text-sm font-extrabold text-slate-900">${mcEsc(sel.name)}</h4>
                <span class="text-xs font-semibold text-slate-500">(${sel.plate} ${mcEsc(sel.provName)})</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Seçmen ağırlığı: ${mcInt(sel.votes)} · CB ${round}. Tur ort. fark: ${mcNum(cbDistMargin, 1)} puan
              </p>
            </div>
            <button type="button" id="mcSideBackToProvBtn" data-prov-idx="${sel.provIdx}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition shrink-0">
              ← ${sel.plate} ${mcEsc(sel.provName)}
            </button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            ${renderSideElectionBar()}
            <div class="ui-segmented inline-flex text-[11px] font-bold">
              <button type="button" data-mc-side-cb-round="1" class="px-2.5 py-1 rounded-[7px] transition ${round === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
              <button type="button" data-mc-side-cb-round="2" class="px-2.5 py-1 rounded-[7px] transition ${round === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
            </div>
          </div>

          ${provDists.length > 1 ? `
            <div class="flex items-center gap-2 text-[11px]">
              <span class="font-bold text-slate-600 shrink-0">İlçe Değiştir:</span>
              <select id="mcSideDistQuickSel" class="flex-1 px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                ${provDists.map((d) => `<option value="${d.globalIdx}" ${d.globalIdx === sel.globalIdx ? 'selected' : ''}>${mcEsc(d.name)}</option>`).join('')}
              </select>
            </div>
          ` : ''}

          <div class="overflow-x-auto max-h-[300px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-1.5 px-2.5">Aday</th>
                  <th class="py-1.5 px-2 text-right">Oy Ort ± SS</th>
                  <th class="py-1.5 px-2 text-right">Medyan (P5–P95)</th>
                  ${round === 2 ? '<th class="py-1.5 px-2 text-center">2T %</th>' : ''}
                  <th class="py-1.5 px-2 text-center">1. %</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${candRows.map(({ c, cIdx, st, firstProb, appearProb }) => `
                  <tr data-mc-side-dist-cb-cand="${cIdx}" class="cursor-pointer ${cIdx === selCandIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                    <td class="py-1.5 px-2.5 font-bold text-slate-900">
                      <span class="inline-flex items-center gap-1.5">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(c.color)}"></span>
                        <span>${mcEsc(c.name)}</span>
                      </span>
                    </td>
                    <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.mean)} <span class="text-slate-400">±${mcNum(st.sd, 1)}</span>` : '—'}</td>
                    <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.p50)} <span class="text-slate-400">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</span>` : '—'}</td>
                    ${round === 2 ? `<td class="py-1.5 px-2 text-center text-slate-600">${mcProb(appearProb)}</td>` : ''}
                    <td class="py-1.5 px-2 text-center font-bold">${mcProb(firstProb)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div class="pt-2 border-t border-slate-100 space-y-1">
            <div class="text-xs font-extrabold text-slate-900">Milletvekili İlçe Özeti</div>
            <div class="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
              ${topMvParties.map((x) => `
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200/80">
                  <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.meta.color)}"></span>
                  <span class="font-bold text-slate-800">${mcEsc(x.meta.short)}</span>
                  <span class="text-slate-600">${mcPct(x.st.mean)} (1.: ${mcProb(x.firstProb)})</span>
                </span>
              `).join('')}
            </div>
          </div>
        </div>
      `;

      document.getElementById('mcSideBackToProvBtn')?.addEventListener('click', (e) => {
        const pIdx = Number(e.currentTarget.getAttribute('data-prov-idx')) || 0;
        handleMcMapProvinceClick(pIdx);
      });
      document.getElementById('mcSideDistQuickSel')?.addEventListener('change', (e) => {
        handleMcMapDistrictClick(Number(e.target.value) || 0);
      });
      bindSideElectionAndCbEvents('district');
      return;
    }

    const entitySwitchHtml = typeof renderMcEntityViewSwitch === 'function'
      ? renderMcEntityViewSwitch(true, 'data-mc-side-entity-view')
      : '';

    panel.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[10px] font-bold">İlçe</span>
              <h4 class="text-sm font-extrabold text-slate-900">${mcEsc(sel.name)}</h4>
              <span class="text-xs font-semibold text-slate-500">(${sel.plate} ${mcEsc(sel.provName)})</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Seçmen ağırlığı: ${mcInt(sel.votes)} · 2023'ten değişim: ${mcProb(distEv.flipProb)} · Ort. fark: ${mcNum(distEv.expectedMargin, 1)}p
            </p>
          </div>
          <button type="button" id="mcSideBackToProvBtn" data-prov-idx="${sel.provIdx}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition shrink-0">
            ← ${sel.plate} ${mcEsc(sel.provName)}
          </button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          ${renderSideElectionBar() || '<span></span>'}
          ${entitySwitchHtml}
        </div>

        ${provDists.length > 1 ? `
          <div class="flex items-center gap-2 text-[11px]">
            <span class="font-bold text-slate-600 shrink-0">İlçe Değiştir:</span>
            <select id="mcSideDistQuickSel" class="flex-1 px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
              ${provDists.map((d) => `<option value="${d.globalIdx}" ${d.globalIdx === sel.globalIdx ? 'selected' : ''}>${mcEsc(d.name)}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        <div class="overflow-x-auto max-h-[330px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-1.5 px-2.5">${isAllMode ? 'İttifak' : 'Parti'}</th>
                <th class="py-1.5 px-2 text-right">Oy Ort ± SS</th>
                <th class="py-1.5 px-2 text-right">Medyan (P5–P95)</th>
                <th class="py-1.5 px-2 text-center">1. %</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${selEntities.map(({ meta, st, firstProb }) => {
                const tip = typeof getMcEntityTooltip === 'function' ? getMcEntityTooltip(results, meta) : meta.short;
                return `
                  <tr data-mc-side-dist-entity="${meta.idx}" title="${mcEsc(tip)}" class="cursor-pointer ${meta.idx === activeDistEntityIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                    <td class="py-1.5 px-2.5 font-bold text-slate-900">
                      <span class="inline-flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(meta.color)}"></span>
                        <span>${mcEsc(meta.short)}</span>
                      </span>
                    </td>
                    <td class="py-1.5 px-2 text-right">${mcPct(st.mean)} <span class="text-slate-400">±${mcNum(st.sd, 1)}</span></td>
                    <td class="py-1.5 px-2 text-right">${mcPct(st.p50)} <span class="text-slate-400">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</span></td>
                    <td class="py-1.5 px-2 text-center font-bold">${mcProb(firstProb)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('mcSideBackToProvBtn')?.addEventListener('click', (e) => {
      const pIdx = Number(e.currentTarget.getAttribute('data-prov-idx')) || 0;
      handleMcMapProvinceClick(pIdx);
    });
    document.getElementById('mcSideDistQuickSel')?.addEventListener('change', (e) => {
      handleMcMapDistrictClick(Number(e.target.value) || 0);
    });
    panel.querySelectorAll('[data-mc-side-dist-entity]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.getAttribute('data-mc-side-dist-entity')) || 0;
        if (isAllMode) mcUiState.selectedDistBlockIdx = idx;
        else mcUiState.selectedDistPartyIdx = idx;
        renderMcMapSidePanel(results);
        renderMcMapBottomSection(results);
      });
    });
    bindSideElectionAndCbEvents('district');
    return;
  }

  // İl / Seçim Çevresi Görünümü (veya il seçilmemişse Türkiye Geneli)
  const isConst = mcUiState.regionScope === 'constituency';
  const list = isConst ? results.constituencies : results.provinces;
  if (mcUiState.selectedRegionIdx !== null && (mcUiState.selectedRegionIdx < 0 || mcUiState.selectedRegionIdx >= list.length)) {
    mcUiState.selectedRegionIdx = null;
  }
  const hasSelRegion = mcUiState.selectedRegionIdx !== null && mcUiState.selectedRegionIdx >= 0 && Boolean(list[mcUiState.selectedRegionIdx]);

  if (!hasSelRegion) {
    if (isCbSide && results.presidential) {
      const pres = results.presidential;
      const cands = pres.candidates;
      if (mcUiState.sideCbCandIdx >= cands.length) mcUiState.sideCbCandIdx = 0;
      const round = mcUiState.sideCbRound === 2 ? 2 : 1;
      const selCandIdx = mcUiState.sideCbCandIdx;
      const candRows = cands
        .map((c, cIdx) => {
          const st = round === 2 ? c.r2VoteStats : c.r1VoteStats;
          const winProb = round === 2 ? (c.r2WinOverallProb || 0) : (c.r1WinOver50Prob || 0);
          return {
            c,
            cIdx,
            st,
            winProb,
            top1R1Prob: c.top1R1Prob || 0,
            advanceR2Prob: c.advanceR2Prob || 0,
          };
        })
        .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.winProb - a.winProb);

      const topMvParties = results.parties
        .slice()
        .filter((p) => !mcIsDigerMeta(p) && ((p.voteStats?.max || 0) > 0.05 || (p.seatStats?.max || 0) > 0))
        .sort((a, b) => (b.seatStats?.mean || 0) - (a.seatStats?.mean || 0) || (b.voteStats?.mean || 0) - (a.voteStats?.mean || 0))
        .slice(0, 3);

      panel.innerHTML = `
        <div class="space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <h4 class="text-sm font-extrabold text-slate-900">🇹🇷 Türkiye Geneli</h4>
                <span class="px-1.5 py-0.5 rounded bg-indigo-700 text-white text-[10px] font-bold">CB Türkiye Geneli</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                1. turda bitme: ${mcProb(pres.decidedInR1Prob)} · 2. tura kalma: ${mcProb(pres.wentToR2Prob)}
              </p>
            </div>
            <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200/80 shrink-0">81 İl</span>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            ${renderSideElectionBar()}
            <div class="ui-segmented inline-flex text-[11px] font-bold">
              <button type="button" data-mc-side-cb-round="1" class="px-2.5 py-1 rounded-[7px] transition ${round === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
              <button type="button" data-mc-side-cb-round="2" class="px-2.5 py-1 rounded-[7px] transition ${round === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[300px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-1.5 px-2.5">Aday</th>
                  <th class="py-1.5 px-2 text-right">Oy Ort ± SS</th>
                  <th class="py-1.5 px-2 text-right">Medyan (P5–P95)</th>
                  ${round === 2 ? '<th class="py-1.5 px-2 text-center">2T %</th>' : ''}
                  <th class="py-1.5 px-2 text-center">${round === 2 ? '2T Kaz. %' : '>%50 %'}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${candRows.map(({ c, cIdx, st, winProb, advanceR2Prob }) => `
                  <tr data-mc-side-prov-cb-cand="${cIdx}" class="cursor-pointer ${cIdx === selCandIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                    <td class="py-1.5 px-2.5 font-bold text-slate-900">
                      <span class="inline-flex items-center gap-1.5">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(c.color)}"></span>
                        <span>${mcEsc(c.name)}</span>
                      </span>
                    </td>
                    <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.mean)} <span class="text-slate-400">±${mcNum(st.sd, 1)}</span>` : '—'}</td>
                    <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.p50)} <span class="text-slate-400">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</span>` : '—'}</td>
                    ${round === 2 ? `<td class="py-1.5 px-2 text-center text-slate-600">${mcProb(advanceR2Prob)}</td>` : ''}
                    <td class="py-1.5 px-2 text-center font-bold">${mcProb(winProb)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div class="pt-2 border-t border-slate-100 space-y-1">
            <div class="text-xs font-extrabold text-slate-900">Milletvekili Türkiye Özeti (600 MV)</div>
            <div class="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
              ${topMvParties.map((p) => `
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200/80">
                  <span class="w-2 h-2 rounded-full" style="background:${mcEsc(p.color)}"></span>
                  <span class="font-bold text-slate-800">${mcEsc(p.short)}</span>
                  <span class="text-slate-600">${mcNum(p.seatStats?.mean || 0, 1)} MV (1.: ${mcProb(p.firstSeatProb || 0)})</span>
                </span>
              `).join('')}
            </div>
            <p class="text-[10.5px] text-slate-500">İl ve ilçe sonuçlarını görmek için haritadan bir ile tıklayın.</p>
          </div>
        </div>
      `;
      bindSideElectionAndCbEvents('province');
      return;
    }

    const isAllNat = mcUiState.entityViewMode === 'alliance' && Array.isArray(results.blocks) && Array.isArray(results.nationalBlockStats) && results.blocks.length > 0;
    const natEntities = isAllNat ? results.blocks : results.parties;
    const natStats = isAllNat ? results.nationalBlockStats : results.parties;
    if (isAllNat) {
      if (mcUiState.selectedRegionBlockIdx >= natEntities.length) mcUiState.selectedRegionBlockIdx = 0;
    } else if (mcUiState.selectedRegionPartyIdx >= natEntities.length) {
      mcUiState.selectedRegionPartyIdx = 0;
    }
    const activeNatEntityIdx = isAllNat ? mcUiState.selectedRegionBlockIdx : mcUiState.selectedRegionPartyIdx;
    const natJlP2M = !isAllNat && typeof mcBuildActiveJlP2M === 'function'
      ? mcBuildActiveJlP2M(natEntities, natStats, results.jlMainByParty, false, results.provinces)
      : {};
    const natSideSortBy = mcUiState.natSideSortBy === 'vote' ? 'vote' : 'seats';
    const natRowsRawBase = natEntities
      .map((meta, eIdx) => {
        const st = natStats[eIdx];
        return { meta, st, eIdx };
      })
      .filter((x) => x.meta && x.st && ((x.st.voteStats?.max || 0) > 0.05 || (x.st.seatStats?.max || 0) > 0));
    const natRowsRaw = typeof sortElectionResultRows === 'function'
      ? sortElectionResultRows(natRowsRawBase, natSideSortBy, {
          getId: (x) => x.meta.id,
          getSeats: (x) => x.st?.seatStats?.mean || 0,
          getVal: (x) => x.st?.voteStats?.mean || 0,
          isDiger: (x) => mcIsDigerMeta(x.meta),
        })
      : natRowsRawBase.sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || (natSideSortBy === 'vote' ? (((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0)) || ((b.st.seatStats?.mean || 0) - (a.st.seatStats?.mean || 0))) : (((b.st.seatStats?.mean || 0) - (a.st.seatStats?.mean || 0)) || ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0)))));
    const natRows = !isAllNat && typeof orderItemsWithJointListPartners === 'function'
      ? orderItemsWithJointListPartners(natRowsRaw, natJlP2M, {
          getId: (x) => x.meta.id,
          getSeats: (x) => x.st?.seatStats?.mean || 0,
          getVal: (x) => x.st?.voteStats?.mean || 0,
          isDiger: (x) => mcIsDigerMeta(x.meta),
          sortBy: natSideSortBy,
        })
      : natRowsRaw;

    const natEntitySwitchHtml = typeof renderMcEntityViewSwitch === 'function'
      ? renderMcEntityViewSwitch(true, 'data-mc-side-entity-view')
      : '';
    const natSortSwitchHtml = typeof renderMcSortSwitch === 'function'
      ? renderMcSortSwitch(natSideSortBy, 'data-mc-nat-side-sort', true)
      : '';

    const mcNatSideSnap = typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(panel, 'mcNatSide', `mcSide:nat:${isAllNat ? 'all' : 'pty'}`, '#mcNatSideBody')
      : null;
    panel.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h4 class="text-sm font-extrabold text-slate-900">🇹🇷 Türkiye Geneli</h4>
              <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">600 MV</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Koalisyon (&lt;301): ${mcProb(results.parliament?.hungParliamentProb || 0)} · Temsil Edilen Oy: ${mcPct(results.parliament?.representedVoteMean || 0)}
            </p>
          </div>
          <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200/80 shrink-0">81 İl</span>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          ${renderSideElectionBar() || '<span></span>'}
          <div class="flex items-center gap-1.5 flex-wrap">
            ${natSortSwitchHtml}
            ${natEntitySwitchHtml}
          </div>
        </div>

        <div class="overflow-x-auto max-h-[340px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-1.5 px-2">${isAllNat ? 'İttifak' : 'Parti'}</th>
                <th data-mc-nat-side-sort="vote" class="py-1.5 px-1.5 text-right cursor-pointer select-none hover:text-slate-950 ${natSideSortBy === 'vote' ? 'text-slate-950' : ''}">Oy Med. (P5–P95)${natSideSortBy === 'vote' ? ' ↓' : ''}</th>
                <th class="py-1.5 px-1.5 text-center">1. %</th>
                <th data-mc-nat-side-sort="seats" class="py-1.5 px-1.5 text-right cursor-pointer select-none hover:text-slate-950 ${natSideSortBy === 'seats' ? 'text-slate-950' : ''}">Ort. MV${natSideSortBy === 'seats' ? ' ↓' : ''}</th>
                <th class="py-1.5 px-1.5 text-center">Baraj %</th>
                <th class="py-1.5 px-1.5 text-center">≥301</th>
              </tr>
            </thead>
            <tbody id="mcNatSideBody" class="divide-y divide-slate-100">
              ${natRows.map(({ meta, st, eIdx }) => {
                const tip = typeof getMcEntityTooltip === 'function' ? getMcEntityTooltip(results, meta) : meta.short;
                return `
                  <tr data-rank-id="${mcEsc(meta.id || meta.short)}" data-mc-side-reg-entity="${eIdx}" title="${mcEsc(tip)}" class="rank-flip-item cursor-pointer ${eIdx === activeNatEntityIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                    <td class="py-1.5 px-2 font-bold text-slate-900">
                      <span class="inline-flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(meta.color)}"></span>
                        <span>${mcEsc(meta.short)}</span>
                      </span>
                    </td>
                    <td class="py-1.5 px-1.5 text-right">${mcPct(st.voteStats.p50)} <span class="text-slate-400">(${st.voteStats.p5.toFixed(1)}–${st.voteStats.p95.toFixed(1)})</span></td>
                    <td class="py-1.5 px-1.5 text-center font-semibold">${mcProb(st.firstSeatProb || 0)}</td>
                    <td class="py-1.5 px-1.5 text-right font-bold">${mcNum(st.seatStats.mean, 1)}</td>
                    <td class="py-1.5 px-1.5 text-center"><span class="px-1.5 py-0.5 rounded border text-[10px] font-bold ${mcToneBadgeClass(st.passThresholdProb || 0)}">${mcProb(st.passThresholdProb || 0)}</span></td>
                    <td class="py-1.5 px-1.5 text-center text-slate-600">${mcProb(st.maj301Prob || 0)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <p class="text-[10.5px] text-slate-500">
          Bir ilin vekil ihtimallerini ve ilçelerini görmek için haritadan bir ile tıklayın.
        </p>
      </div>
    `;

    if (typeof playRankSnapshot === 'function') playRankSnapshot(mcNatSideSnap);

    panel.querySelectorAll('[data-mc-side-reg-entity]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.getAttribute('data-mc-side-reg-entity')) || 0;
        if (isAllNat) mcUiState.selectedRegionBlockIdx = idx;
        else mcUiState.selectedRegionPartyIdx = idx;
        renderMcMapSidePanel(results);
        renderMcMapBottomSection(results);
      });
    });
    panel.querySelectorAll('[data-mc-nat-side-sort]').forEach((el) => {
      el.addEventListener('click', () => {
        const nextSort = el.getAttribute('data-mc-nat-side-sort') === 'vote' ? 'vote' : 'seats';
        if (mcUiState.natSideSortBy === nextSort) return;
        mcUiState.natSideSortBy = nextSort;
        renderMcMapSidePanel(results);
      });
    });
    bindSideElectionAndCbEvents('province');
    return;
  }

  const sel = list[mcUiState.selectedRegionIdx];
  const provObj = isConst ? results.provinces.find((p) => p.id === sel.provId) || results.provinces[0] : sel;
  const provConsts = results.constituencies.filter((c) => c.provId === provObj.id);
  const provDists = hasDists ? results.districts.filter((d) => d.provId === provObj.id) : [];

  const regEv = typeof getMcEntityViewForItem === 'function'
    ? getMcEntityViewForItem(results, sel, isConst ? 'constituency' : 'province')
    : {
        isAllianceMode: false,
        entities: results.parties,
        stats: sel.partyStats,
        firstVoteProb: sel.firstVoteProb,
        flipProb: sel.flipProb,
        expectedMargin: sel.expectedMargin,
      };
  const isAllModeReg = regEv.isAllianceMode;
  if (isAllModeReg) {
    if (mcUiState.selectedRegionBlockIdx >= regEv.entities.length) mcUiState.selectedRegionBlockIdx = 0;
  } else if (mcUiState.selectedRegionPartyIdx >= results.parties.length) {
    mcUiState.selectedRegionPartyIdx = 0;
  }
  const activeRegEntityIdx = isAllModeReg ? mcUiState.selectedRegionBlockIdx : mcUiState.selectedRegionPartyIdx;
  const selJlP2M = !isAllModeReg && typeof mcBuildActiveJlP2M === 'function'
    ? mcBuildActiveJlP2M(regEv.entities, regEv.stats, sel.jlMainByParty, true)
    : {};
  const regSideSortBy = mcUiState.regSideSortBy === 'vote' ? 'vote' : 'seats';
  const selEntitiesRawBase = regEv.stats
    .map((st, eIdx) => ({ meta: regEv.entities[eIdx], st, firstProb: regEv.firstVoteProb[eIdx] || 0 }))
    .filter((x) => x.meta && x.st && ((x.st.voteStats?.max || 0) > 0.05 || (x.st.probAtLeast1 || 0) > 0.05));
  const selEntitiesRaw = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(selEntitiesRawBase, regSideSortBy, {
        getId: (x) => x.meta.id,
        getSeats: (x) => x.st?.seatMean || 0,
        getVal: (x) => x.st?.voteStats?.mean || 0,
        isDiger: (x) => mcIsDigerMeta(x.meta),
      })
    : selEntitiesRawBase.sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || (regSideSortBy === 'seats' ? (((b.st.seatMean || 0) - (a.st.seatMean || 0)) || ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0))) : ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0))));
  const selEntities = !isAllModeReg && typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(selEntitiesRaw, selJlP2M, {
        getId: (x) => x.meta.id,
        getSeats: (x) => x.st?.seatMean || 0,
        getVal: (x) => x.st?.voteStats?.mean || 0,
        isDiger: (x) => mcIsDigerMeta(x.meta),
        sortBy: regSideSortBy,
      })
    : selEntitiesRaw;

  const provPresRow = results.presidential ? results.presidential.provPres[provObj.idx] : null;
  const isZoomedOnThisProv = mcUiState.zoomedProvId === provObj.id && mcUiState.mapLevel === 'province';

  if (isCbSide && provPresRow) {
    const cands = results.presidential.candidates;
    if (mcUiState.sideCbCandIdx >= cands.length) mcUiState.sideCbCandIdx = 0;
    const round = mcUiState.sideCbRound === 2 ? 2 : 1;
    const selCandIdx = mcUiState.sideCbCandIdx;
    const cbProvMargin = round === 2 ? provPresRow.r2ExpectedMargin : provPresRow.r1ExpectedMargin;
    const candRows = cands
      .map((c, cIdx) => ({
        c,
        cIdx,
        st: round === 2 ? provPresRow.r2VoteStats?.[cIdx] : provPresRow.r1VoteStats?.[cIdx],
        firstProb: (round === 2 ? provPresRow.r2FirstProb?.[cIdx] : provPresRow.r1FirstProb?.[cIdx]) || 0,
        appearProb: round === 2 ? (provPresRow.r2AppearProb?.[cIdx] || 0) : 100,
      }))
      .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.firstProb - a.firstProb);

    const topMvParties = provObj.partyStats
      .map((st, pIdx) => ({ meta: results.parties[pIdx], st, firstProb: provObj.firstVoteProb[pIdx] }))
      .filter((x) => x.meta && !mcIsDigerMeta(x.meta) && (x.st.voteStats.max > 0.05 || x.st.probAtLeast1 > 0.05))
      .sort((a, b) => b.st.voteStats.mean - a.st.voteStats.mean)
      .slice(0, 3);

    panel.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h4 class="text-sm font-extrabold text-slate-900">${provObj.plate} ${mcEsc(provObj.name)}</h4>
              <span class="px-1.5 py-0.5 rounded bg-indigo-700 text-white text-[10px] font-bold">CB İl Geneli</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              CB ${round}. Tur ort. fark: ${mcNum(cbProvMargin, 1)} puan${isConst ? ' · (CB sonuçları il genelindedir)' : ''}
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${!isZoomedOnThisProv ? `
              <button type="button" id="mcSideZoomProvBtn" data-prov-idx="${provObj.idx}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/80 transition shrink-0">
                🔍 İlçelerini Göster
              </button>
            ` : ''}
            <button type="button" id="mcSideUnzoomBtn" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition shrink-0">
              ← Tüm Türkiye
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          ${renderSideElectionBar()}
          <div class="ui-segmented inline-flex text-[11px] font-bold">
            <button type="button" data-mc-side-cb-round="1" class="px-2.5 py-1 rounded-[7px] transition ${round === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
            <button type="button" data-mc-side-cb-round="2" class="px-2.5 py-1 rounded-[7px] transition ${round === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
          </div>
        </div>

        ${provDists.length > 0 ? `
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-slate-600">İlçeye Git:</span>
            <select id="mcSideJumpDistSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-[11px] font-semibold bg-white flex-1 max-w-[220px]">
              <option value="">İlçe detayı seçin (${provDists.length})...</option>
              ${provDists.map((d) => `<option value="${d.globalIdx}">${mcEsc(d.name)}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        <div class="overflow-x-auto max-h-[300px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-1.5 px-2.5">Aday</th>
                <th class="py-1.5 px-2 text-right">Oy Ort ± SS</th>
                <th class="py-1.5 px-2 text-right">Medyan (P5–P95)</th>
                ${round === 2 ? '<th class="py-1.5 px-2 text-center">2T %</th>' : ''}
                <th class="py-1.5 px-2 text-center">1. %</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${candRows.map(({ c, cIdx, st, firstProb, appearProb }) => `
                <tr data-mc-side-prov-cb-cand="${cIdx}" class="cursor-pointer ${cIdx === selCandIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                  <td class="py-1.5 px-2.5 font-bold text-slate-900">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2 h-2 rounded-full" style="background:${mcEsc(c.color)}"></span>
                      <span>${mcEsc(c.name)}</span>
                    </span>
                  </td>
                  <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.mean)} <span class="text-slate-400">±${mcNum(st.sd, 1)}</span>` : '—'}</td>
                  <td class="py-1.5 px-2 text-right">${st ? `${mcPct(st.p50)} <span class="text-slate-400">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</span>` : '—'}</td>
                  ${round === 2 ? `<td class="py-1.5 px-2 text-center text-slate-600">${mcProb(appearProb)}</td>` : ''}
                  <td class="py-1.5 px-2 text-center font-bold">${mcProb(firstProb)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="pt-2 border-t border-slate-100 space-y-1">
          <div class="text-xs font-extrabold text-slate-900">Milletvekili İl Özeti (${provObj.mv} MV)</div>
          <div class="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
            ${topMvParties.map((x) => `
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200/80">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(x.meta.color)}"></span>
                <span class="font-bold text-slate-800">${mcEsc(x.meta.short)}</span>
                <span class="text-slate-600">${mcNum(x.st.seatMean, 1)} MV (1.: ${mcProb(x.firstProb)})</span>
              </span>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    document.getElementById('mcSideUnzoomBtn')?.addEventListener('click', () => resetMcMapZoom(true));
    document.getElementById('mcSideZoomProvBtn')?.addEventListener('click', (e) => {
      const pIdx = Number(e.currentTarget.getAttribute('data-prov-idx')) || 0;
      handleMcMapProvinceClick(pIdx);
    });
    document.getElementById('mcSideJumpDistSel')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === '') return;
      handleMcMapDistrictClick(Number(val) || 0);
    });
    bindSideElectionAndCbEvents('province');
    return;
  }

  const regEntitySwitchHtml = typeof renderMcEntityViewSwitch === 'function'
    ? renderMcEntityViewSwitch(true, 'data-mc-side-entity-view')
    : '';
  const regSortSwitchHtml = typeof renderMcSortSwitch === 'function'
    ? renderMcSortSwitch(regSideSortBy, 'data-mc-reg-side-sort', true)
    : '';

  const mcRegSideSnap = typeof captureRankSnapshot === 'function'
    ? captureRankSnapshot(panel, 'mcRegSide', `mcSide:reg:${isConst ? 'c' : 'p'}:${sel.id ?? sel.idx}:${isAllModeReg ? 'all' : 'pty'}`, '#mcRegSideBody')
    : null;
  panel.innerHTML = `
    <div class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <h4 class="text-sm font-extrabold text-slate-900">${sel.plate} ${mcEsc(sel.name)}</h4>
            <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">${sel.mv} MV</span>
          </div>
          <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Beklenen 1.–2. farkı: ${mcNum(regEv.expectedMargin, 1)} puan${!isConst ? ` · 2023'ten değişim: ${mcProb(regEv.flipProb)}` : ''}
          </p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${!isZoomedOnThisProv ? `
            <button type="button" id="mcSideZoomProvBtn" data-prov-idx="${provObj.idx}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/80 transition shrink-0">
              🔍 İlçelerini Göster
            </button>
          ` : ''}
          <button type="button" id="mcSideUnzoomBtn" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80 transition shrink-0">
            ← Tüm Türkiye
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        ${renderSideElectionBar() || '<span></span>'}
        <div class="flex items-center gap-1.5 flex-wrap">
          ${regSortSwitchHtml}
          ${regEntitySwitchHtml}
        </div>
      </div>

      ${(provConsts.length > 1 || provDists.length > 0) ? `
        <div class="flex flex-wrap items-center justify-between gap-2">
          ${provConsts.length > 1 ? `
            <div class="flex flex-wrap items-center gap-1">
              <button type="button" data-mc-side-prov-gen="${provObj.idx}" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${!isConst ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'}">İl Geneli</button>
              ${provConsts.map((cu, rIdx) => `
                <button type="button" data-mc-side-const="${cu.idx}" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${isConst && sel.idx === cu.idx ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'}">${rIdx + 1}. Bölge</button>
              `).join('')}
            </div>
          ` : '<span></span>'}
          ${provDists.length > 0 ? `
            <select id="mcSideJumpDistSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-[11px] font-semibold bg-white max-w-[180px]">
              <option value="">İlçe detayına git (${provDists.length})...</option>
              ${provDists.map((d) => `<option value="${d.globalIdx}">${mcEsc(d.name)}</option>`).join('')}
            </select>
          ` : ''}
        </div>
      ` : ''}

      <div class="overflow-x-auto max-h-[340px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
        <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
          <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
            <tr>
              <th class="py-1.5 px-2">${isAllModeReg ? 'İttifak' : 'Parti'}</th>
              <th data-mc-reg-side-sort="vote" class="py-1.5 px-1.5 text-right cursor-pointer select-none hover:text-slate-950 ${regSideSortBy === 'vote' ? 'text-slate-950' : ''}">Oy Med. (P5–P95)${regSideSortBy === 'vote' ? ' ↓' : ''}</th>
              <th class="py-1.5 px-1.5 text-center">1. %</th>
              <th data-mc-reg-side-sort="seats" class="py-1.5 px-1.5 text-right cursor-pointer select-none hover:text-slate-950 ${regSideSortBy === 'seats' ? 'text-slate-950' : ''}">Ort. MV${regSideSortBy === 'seats' ? ' ↓' : ''}</th>
              <th class="py-1.5 px-1.5 text-center">≥1 MV</th>
              <th class="py-1.5 px-1.5 text-center">≥2 MV</th>
              <th class="py-1.5 px-1.5 text-center">≥3 MV</th>
            </tr>
          </thead>
          <tbody id="mcRegSideBody" class="divide-y divide-slate-100">
            ${selEntities.map(({ meta, st, firstProb }) => {
              const tip = typeof getMcEntityTooltip === 'function' ? getMcEntityTooltip(results, meta) : meta.short;
              return `
                <tr data-rank-id="${mcEsc(meta.id || meta.short)}" data-mc-side-reg-entity="${meta.idx}" title="${mcEsc(tip)}" class="rank-flip-item cursor-pointer ${meta.idx === activeRegEntityIdx ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}">
                  <td class="py-1.5 px-2 font-bold text-slate-900">
                    <span class="inline-flex items-center gap-1">
                      <span class="w-2 h-2 rounded-full" style="background:${mcEsc(meta.color)}"></span>
                      <span>${mcEsc(meta.short)}</span>
                    </span>
                  </td>
                  <td class="py-1.5 px-1.5 text-right">${mcPct(st.voteStats.p50)} <span class="text-slate-400">(${st.voteStats.p5.toFixed(1)}–${st.voteStats.p95.toFixed(1)})</span></td>
                  <td class="py-1.5 px-1.5 text-center font-semibold">${mcProb(firstProb)}</td>
                  <td class="py-1.5 px-1.5 text-right font-bold">${mcNum(st.seatMean, 2)}</td>
                  <td class="py-1.5 px-1.5 text-center"><span class="px-1.5 py-0.5 rounded border text-[10px] font-bold ${mcToneBadgeClass(st.probAtLeast1)}">${mcProb(st.probAtLeast1)}</span></td>
                  <td class="py-1.5 px-1.5 text-center text-slate-600">${sel.mv >= 2 ? mcProb(st.probAtLeast2) : '—'}</td>
                  <td class="py-1.5 px-1.5 text-center text-slate-600">${sel.mv >= 3 ? mcProb(st.probAtLeast3) : '—'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (typeof playRankSnapshot === 'function') playRankSnapshot(mcRegSideSnap);

  document.getElementById('mcSideUnzoomBtn')?.addEventListener('click', () => resetMcMapZoom(true));
  document.getElementById('mcSideZoomProvBtn')?.addEventListener('click', (e) => {
    const pIdx = Number(e.currentTarget.getAttribute('data-prov-idx')) || 0;
    handleMcMapProvinceClick(pIdx);
  });
  panel.querySelectorAll('[data-mc-side-prov-gen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.regionScope = 'province';
      mcUiState.selectedRegionIdx = Number(btn.getAttribute('data-mc-side-prov-gen')) || 0;
      mcUiState.mapSideKind = 'province';
      updateMcMapPanel(false);
      if (mcUiState.activeTab === 'provinces') renderMcTabsOnly();
    });
  });
  panel.querySelectorAll('[data-mc-side-const]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cIdx = Number(btn.getAttribute('data-mc-side-const')) || 0;
      const cu = results.constituencies[cIdx];
      const needZoom = Boolean(cu && (mcUiState.mapLevel !== 'province' || mcUiState.zoomedProvId !== cu.provId));
      mcUiState.regionScope = 'constituency';
      mcUiState.selectedRegionIdx = cIdx;
      mcUiState.mapLevel = 'province';
      mcUiState.mapSideKind = 'province';
      if (cu) mcUiState.zoomedProvId = cu.provId;
      updateMcMapPanel(needZoom);
      if (mcUiState.activeTab === 'provinces') renderMcTabsOnly();
    });
  });
  document.getElementById('mcSideJumpDistSel')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === '') return;
    handleMcMapDistrictClick(Number(val) || 0);
  });
  panel.querySelectorAll('[data-mc-side-reg-entity]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const idx = Number(tr.getAttribute('data-mc-side-reg-entity')) || 0;
      if (isAllModeReg) mcUiState.selectedRegionBlockIdx = idx;
      else mcUiState.selectedRegionPartyIdx = idx;
      renderMcMapSidePanel(results);
      renderMcMapBottomSection(results);
    });
  });
  panel.querySelectorAll('[data-mc-reg-side-sort]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextSort = el.getAttribute('data-mc-reg-side-sort') === 'seats' ? 'seats' : 'vote';
      if (mcUiState.regSideSortBy === nextSort) return;
      mcUiState.regSideSortBy = nextSort;
      renderMcMapSidePanel(results);
    });
  });
  bindSideElectionAndCbEvents('province');
}

function renderMcProvinceSeatPmfChart(regionItem, partyMeta, partyStat, height = 136) {
  const pmf = Array.isArray(partyStat?.seatPmf) ? partyStat.seatPmf : [];
  if (pmf.length === 0) {
    return `<div class="text-xs text-slate-400 py-6 text-center">Vekil olasılığı verisi yok.</div>`;
  }
  const mv = regionItem?.mv || Math.max(0, pmf.length - 1);
  let firstNz = -1;
  let lastNz = -1;
  let modalK = 0;
  let modalP = -1;
  for (let k = 0; k < pmf.length; k++) {
    const p = pmf[k] || 0;
    if (p > 0.01) {
      if (firstNz < 0) firstNz = k;
      lastNz = k;
    }
    if (p > modalP) {
      modalP = p;
      modalK = k;
    }
  }
  let minK = 0;
  let maxK = mv;
  if (mv > 12) {
    if (lastNz < 0) {
      minK = 0;
      maxK = Math.min(mv, 4);
    } else {
      minK = Math.max(0, firstNz - 1);
      maxK = Math.min(mv, lastNz + 1);
    }
  }
  const barsData = [];
  for (let k = minK; k <= maxK; k++) {
    barsData.push({ k, prob: pmf[k] || 0 });
  }
  const maxProb = Math.max(1e-6, ...barsData.map((b) => b.prob));
  const color = partyMeta?.color || '#4f46e5';
  const showTopLabels = barsData.length <= 16;

  return `
    <div class="w-full bg-slate-50/90 border border-slate-200/80 rounded-lg p-2.5">
      <div class="flex items-end gap-1.5" style="height:${height}px">
        ${barsData.map((b) => {
          const hPct = b.prob > 0 ? Math.max(3, (b.prob / maxProb) * 100) : 0;
          const isModal = b.k === modalK;
          const topLbl = showTopLabels && b.prob >= 0.2 ? `%${b.prob >= 10 ? b.prob.toFixed(0) : b.prob.toFixed(1)}` : '';
          return `
            <div class="flex-1 min-w-[10px] flex flex-col items-center justify-end h-full group" title="${b.k} MV: %${b.prob.toFixed(2)}">
              ${topLbl ? `<span class="text-[9.5px] font-bold tabular-nums mb-0.5 ${isModal ? 'text-slate-900' : 'text-slate-500'}">${topLbl}</span>` : ''}
              <div class="w-full rounded-t-[4px] transition-opacity group-hover:opacity-80 ${isModal ? 'ring-1 ring-slate-900/20' : ''}" style="height:${hPct.toFixed(1)}%;background:${mcEsc(color)};opacity:${b.prob > 0 ? (isModal ? '1' : '0.78') : '0.12'};min-height:${b.prob > 0 ? '4px' : '2px'}"></div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="flex items-center gap-1.5 mt-1.5 tabular-nums">
        ${barsData.map((b) => {
          const isModal = b.k === modalK;
          return `<div class="flex-1 min-w-[10px] text-center text-[10px] ${isModal ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-500'}">${b.k}</div>`;
        }).join('')}
      </div>
      <div class="text-center text-[10px] font-semibold text-slate-400 mt-0.5">Milletvekili Sayısı (MV)</div>
    </div>
  `;
}

function renderMcMapBottomSection(results) {
  const bottomEl = document.getElementById('mcMapBottomSection');
  if (!bottomEl) return;

  if (!results || mcUiState.mapCollapsed) {
    bottomEl.classList.add('hidden');
    bottomEl.innerHTML = '';
    return;
  }

  const hasDists = Boolean(results.districts && results.districts.length > 0);
  const showDist = mcUiState.mapSideKind === 'district' && hasDists;
  const hasPres = Boolean(results.presidential);
  const isCb = mcUiState.electionFocus === 'cb' && hasPres;

  let isConst = mcUiState.regionScope === 'constituency';
  let regionItem = null;
  let provObj = null;
  let distObj = null;

  if (showDist) {
    if (mcUiState.selectedDistrictIdx >= results.districts.length) mcUiState.selectedDistrictIdx = null;
    distObj = mcUiState.selectedDistrictIdx !== null ? results.districts[mcUiState.selectedDistrictIdx] : null;
    if (distObj) {
      provObj = results.provinces[distObj.provIdx] || results.provinces[0];
      const activeConst = isConst && mcUiState.selectedRegionIdx !== null ? results.constituencies[mcUiState.selectedRegionIdx] : null;
      if (activeConst && Number(activeConst.provId) === Number(provObj.id)) {
        regionItem = activeConst;
      } else {
        isConst = false;
        regionItem = provObj;
      }
    }
  } else {
    const list = isConst ? results.constituencies : results.provinces;
    if (mcUiState.selectedRegionIdx !== null && (mcUiState.selectedRegionIdx < 0 || mcUiState.selectedRegionIdx >= list.length)) {
      mcUiState.selectedRegionIdx = null;
    }
    regionItem = mcUiState.selectedRegionIdx !== null ? (list[mcUiState.selectedRegionIdx] || null) : null;
    provObj = regionItem
      ? (isConst ? results.provinces.find((p) => p.id === regionItem.provId) || results.provinces[0] : regionItem)
      : null;
  }

  if (!regionItem || !provObj) {
    bottomEl.classList.remove('hidden');

    if (isCb && results.presidential) {
      const cands = results.presidential.candidates;
      if (mcUiState.sideCbCandIdx >= cands.length) mcUiState.sideCbCandIdx = 0;
      const round = mcUiState.sideCbRound === 2 ? 2 : 1;
      const selCandIdx = mcUiState.sideCbCandIdx;
      const selCand = cands[selCandIdx] || cands[0];
      const selCbStat = round === 2 ? selCand?.r2VoteStats : selCand?.r1VoteStats;
      const selWinProb = round === 2 ? (selCand?.r2WinOverallProb || 0) : (selCand?.r1WinOver50Prob || 0);
      const selCbHist = typeof buildMcNationalHistogram === 'function'
        ? buildMcNationalHistogram(results, round === 2 ? 'presR2' : 'pres', selCandIdx, 'votes')
        : { bins: [] };
      const cbCompareCands = cands
        .map((c, cIdx) => ({
          c,
          cIdx,
          st: round === 2 ? c.r2VoteStats : c.r1VoteStats,
          winProb: round === 2 ? (c.r2WinOverallProb || 0) : (c.r1WinOver50Prob || 0),
        }))
        .filter((x) => Boolean(x.st) && (x.st.mean >= 0.05 || x.winProb >= 0.05))
        .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.winProb - a.winProb);

      bottomEl.innerHTML = `
        <div class="bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div class="min-w-0">
              <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">🇹🇷 Türkiye Geneli · CB ${round}. Tur Ulusal Oy Oranı Dağılımı</h4>
              <p class="text-[11px] text-slate-500 mt-0.5">Seçili adayın olasılık simülasyonlarındaki Türkiye geneli oy dağılımı (il detayı için haritadan il seçin)</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <div class="ui-segmented inline-flex text-[11px] font-bold">
                <button type="button" data-mc-bottom-cb-round="1" class="px-2.5 py-1 rounded-[7px] transition ${round === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
                <button type="button" data-mc-bottom-cb-round="2" class="px-2.5 py-1 rounded-[7px] transition ${round === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
              </div>
              <select id="mcBottomCbCandSel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
                ${cands.map((c, cIdx) => `<option value="${cIdx}" ${cIdx === selCandIdx ? 'selected' : ''}>${mcEsc(c.name)}</option>`).join('')}
              </select>
            </div>
          </div>

          ${selCbStat ? `
            <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
              <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(selCand?.color)}"></span>
                <span>${mcEsc(selCand?.name)}</span>
              </span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Ort.: <strong>${mcPct(selCbStat.mean)}</strong> ±${mcNum(selCbStat.sd, 1)}</span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(selWinProb)}">${round === 2 ? '2T Kaz.' : '>%50 %'}: ${mcProb(selWinProb)}</span>
            </div>
          ` : ''}

          ${selCbStat && selCbHist.bins?.length > 0 ? renderMcHistogramSvg(selCbHist, selCand?.color || '#4f46e5', [
            { label: 'P5', val: selCbStat.p5, text: mcPct(selCbStat.p5) },
            { label: 'Medyan', val: selCbStat.p50, text: mcPct(selCbStat.p50) },
            { label: 'Ort.', val: selCbStat.mean, text: mcPct(selCbStat.mean) },
            { label: 'P95', val: selCbStat.p95, text: mcPct(selCbStat.p95) },
          ], 150) : `<div class="text-xs text-slate-400 py-6 text-center border border-slate-200/70 rounded-lg bg-slate-50">Bu aday 2. tura kalmadığı için oy dağılımı oluşmadı.</div>`}

          ${cbCompareCands.length > 0 ? `
            <div class="space-y-1.5 pt-1">
              <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">Adaylara Göre Beklenen Türkiye Oy &amp; Kazanma İhtimali</div>
              <div class="space-y-1.5 tabular-nums">
                ${cbCompareCands.map(({ c, cIdx, st, winProb }) => {
                  const barW = Math.min(100, Math.max(0, st.mean || 0));
                  const active = cIdx === selCandIdx;
                  return `
                    <button type="button" data-mc-bottom-cb-cand="${cIdx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                      <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                        <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                          <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(c.color)}"></span>
                          <span>${mcEsc(c.name)}</span>
                        </span>
                        <span class="text-slate-700">
                          <strong>${mcPct(st.mean)}</strong>
                          <span class="text-slate-400 mx-1">·</span>
                          <span>${round === 2 ? '2T Kaz.' : '>%50'}: <strong class="text-indigo-700">${mcProb(winProb)}</strong></span>
                        </span>
                      </div>
                      <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                        <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(c.color)}"></div>
                      </div>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      `;

      bottomEl.querySelectorAll('[data-mc-bottom-cb-round]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = Number(btn.getAttribute('data-mc-bottom-cb-round')) === 2 ? 2 : 1;
          mcUiState.sideCbRound = r;
          mcUiState.cbRound = r;
          if (mcUiState.mapMode === 'cbR1' || mcUiState.mapMode === 'cbR2') mcUiState.mapMode = r === 2 ? 'cbR2' : 'cbR1';
          else if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') mcUiState.mapMode = r === 2 ? 'cbCandR2' : 'cbCandR1';
          updateMcMapPanel(false);
          if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') renderMcTabsOnly();
        });
      });
      const selectBottomCbCand = (cIdx) => {
        mcUiState.sideCbCandIdx = cIdx;
        if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
          mcUiState.mapCandIdx = cIdx;
          updateMcMapPanel(false);
        } else {
          renderMcMapSidePanel(results);
          renderMcMapBottomSection(results);
        }
      };
      document.getElementById('mcBottomCbCandSel')?.addEventListener('change', (e) => selectBottomCbCand(Number(e.target.value) || 0));
      bottomEl.querySelectorAll('[data-mc-bottom-cb-cand]').forEach((el) => {
        el.addEventListener('click', () => selectBottomCbCand(Number(el.getAttribute('data-mc-bottom-cb-cand')) || 0));
      });
      return;
    }

    const isAllNat = mcUiState.entityViewMode === 'alliance' && Array.isArray(results.blocks) && Array.isArray(results.nationalBlockStats) && results.blocks.length > 0;
    const natEntities = isAllNat ? results.blocks : results.parties;
    const natStats = isAllNat ? results.nationalBlockStats : results.parties;
    if (isAllNat) {
      if (mcUiState.selectedRegionBlockIdx >= natEntities.length) mcUiState.selectedRegionBlockIdx = 0;
    } else if (mcUiState.selectedRegionPartyIdx >= natEntities.length) {
      mcUiState.selectedRegionPartyIdx = 0;
    }
    const selIdx = isAllNat ? mcUiState.selectedRegionBlockIdx : mcUiState.selectedRegionPartyIdx;
    const selMeta = natEntities[selIdx] || natEntities[0];
    const selStat = natStats[selIdx];
    const histKind = isAllNat ? 'block' : 'party';
    const seatHist = typeof buildMcNationalHistogram === 'function'
      ? buildMcNationalHistogram(results, histKind, selIdx, 'seats')
      : { bins: [] };
    const voteHist = typeof buildMcNationalHistogram === 'function'
      ? buildMcNationalHistogram(results, histKind, selIdx, 'votes')
      : { bins: [] };

    const natBottomJlP2M = !isAllNat && typeof mcBuildActiveJlP2M === 'function'
      ? mcBuildActiveJlP2M(natEntities, natStats, results.jlMainByParty, false, results.provinces)
      : {};
    const mvCompareRaw = natStats
      .map((st, eIdx) => ({ meta: natEntities[eIdx], st, eIdx }))
      .filter((x) => x.meta && x.st && ((x.st.seatStats?.mean || 0) >= 0.05 || (x.st.seatStats?.max || 0) > 0))
      .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || ((b.st.seatStats?.mean || 0) - (a.st.seatStats?.mean || 0)) || ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0)));
    const mvCompare = !isAllNat && typeof orderItemsWithJointListPartners === 'function'
      ? orderItemsWithJointListPartners(mvCompareRaw, natBottomJlP2M, {
          getId: (x) => x.meta.id,
          getSeats: (x) => x.st?.seatStats?.mean || 0,
          getVal: (x) => x.st?.voteStats?.mean || 0,
          isDiger: (x) => mcIsDigerMeta(x.meta),
        })
      : mvCompareRaw;
    const voteCompareRaw = natStats
      .map((st, eIdx) => ({ meta: natEntities[eIdx], st, eIdx }))
      .filter((x) => x.meta && x.st && ((x.st.voteStats?.max || 0) > 0.05 || (x.st.voteStats?.mean || 0) >= 0.05))
      .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0)));
    const voteCompare = !isAllNat && typeof orderItemsWithJointListPartners === 'function'
      ? orderItemsWithJointListPartners(voteCompareRaw, natBottomJlP2M, {
          getId: (x) => x.meta.id,
          getSeats: (x) => x.st?.seatStats?.mean || 0,
          getVal: (x) => x.st?.voteStats?.mean || 0,
          isDiger: (x) => mcIsDigerMeta(x.meta),
        })
      : voteCompareRaw;

    bottomEl.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div class="lg:col-span-6 bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">🇹🇷 Türkiye Geneli · Ulusal MV Dağılımı Grafiği</h4>
                <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">600 MV</span>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5">Seçili ${isAllNat ? 'ittifakın' : 'partinin'} TBMM genelinde kazanabileceği vekil dağılımı</p>
            </div>
            <select id="mcBottomMvPartySel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
              ${natEntities.map((p, eIdx) => `<option value="${eIdx}" ${eIdx === selIdx ? 'selected' : ''}>${mcEsc(p.short || p.name)}</option>`).join('')}
            </select>
          </div>
          ${selStat ? `
            <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
              <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(selMeta?.color)}"></span>
                <span>${mcEsc(selMeta?.short)}</span>
              </span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Ort. MV: <strong>${mcNum(selStat.seatStats.mean, 1)}</strong> ±${mcNum(selStat.seatStats.sd, 1)}</span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(selStat.passThresholdProb || 0)}">Baraj: ${mcProb(selStat.passThresholdProb || 0)}</span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">≥301: ${mcProb(selStat.maj301Prob || 0)}</span>
            </div>
            ${seatHist.bins?.length > 0 ? renderMcHistogramSvg(seatHist, selMeta?.color || '#4f46e5', [
              { label: 'P5', val: selStat.seatStats.p5, text: String(Math.round(selStat.seatStats.p5)) },
              { label: 'Medyan', val: selStat.seatStats.p50, text: String(Math.round(selStat.seatStats.p50)) },
              { label: 'Ort.', val: selStat.seatStats.mean, text: mcNum(selStat.seatStats.mean, 1) },
              { label: 'P95', val: selStat.seatStats.p95, text: String(Math.round(selStat.seatStats.p95)) },
            ], 150) : '<div class="text-xs text-slate-400 py-6 text-center">Vekil dağılımı verisi yok.</div>'}
          ` : ''}
          ${mvCompare.length > 0 ? `
            <div class="space-y-1.5 pt-1">
              <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">${isAllNat ? 'İttifaklara' : 'Partilere'} Göre Beklenen MV &amp; ≥301 İhtimali</div>
              <div class="space-y-1.5 tabular-nums">
                ${mvCompare.map(({ meta, st, eIdx }) => {
                  const barW = Math.min(100, ((st.seatStats?.mean || 0) / 600) * 100);
                  const active = eIdx === selIdx;
                  return `
                    <button type="button" data-mc-bottom-party="${eIdx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                      <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                        <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                          <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(meta.color)}"></span>
                          <span>${mcEsc(meta.short)}</span>
                        </span>
                        <span class="text-slate-700">
                          <strong>${mcNum(st.seatStats.mean, 1)} MV</strong>
                          <span class="text-slate-400 mx-1">·</span>
                          <span>≥301: <strong class="text-indigo-700">${mcProb(st.maj301Prob || 0)}</strong></span>
                        </span>
                      </div>
                      <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                        <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(meta.color)}"></div>
                      </div>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <div class="lg:col-span-6 bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[10px] font-bold">81 İl</span>
                <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">🇹🇷 Türkiye Geneli · Ulusal Oy Oranı Dağılımı</h4>
              </div>
              <p class="text-[11px] text-slate-500 mt-0.5">Seçili ${isAllNat ? 'ittifakın' : 'partinin'} Türkiye geneli oy olasılık dağılımı · P5–P95</p>
            </div>
            <select id="mcBottomVotePartySel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
              ${natEntities.map((p, eIdx) => `<option value="${eIdx}" ${eIdx === selIdx ? 'selected' : ''}>${mcEsc(p.short || p.name)}</option>`).join('')}
            </select>
          </div>
          ${selStat ? `
            <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
              <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(selMeta?.color)}"></span>
                <span>${mcEsc(selMeta?.short)}</span>
              </span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Oy Ort.: <strong>${mcPct(selStat.voteStats.mean)}</strong> ±${mcNum(selStat.voteStats.sd, 1)}</span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Min–Max: <strong>${selStat.voteStats.min.toFixed(1)}–${selStat.voteStats.max.toFixed(1)}%</strong></span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(selStat.firstVoteProb || 0)}">1. %: ${mcProb(selStat.firstVoteProb || 0)}</span>
            </div>
            ${voteHist.bins?.length > 0 ? renderMcHistogramSvg(voteHist, selMeta?.color || '#4f46e5', [
              { label: 'P5', val: selStat.voteStats.p5, text: mcPct(selStat.voteStats.p5) },
              { label: 'Medyan', val: selStat.voteStats.p50, text: mcPct(selStat.voteStats.p50) },
              { label: 'Ort.', val: selStat.voteStats.mean, text: mcPct(selStat.voteStats.mean) },
              { label: 'P95', val: selStat.voteStats.p95, text: mcPct(selStat.voteStats.p95) },
            ], 165) : '<div class="text-xs text-slate-400 py-8 text-center">Oy oranı dağılımı verisi yok.</div>'}
          ` : ''}
          ${voteCompare.length > 0 ? `
            <div class="space-y-1.5 pt-1">
              <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">${isAllNat ? 'İttifaklara' : 'Partilere'} Göre Beklenen Türkiye Oy &amp; 1.lik İhtimali</div>
              <div class="space-y-1.5 tabular-nums">
                ${voteCompare.map(({ meta, st, eIdx }) => {
                  const barW = Math.min(100, Math.max(0, st.voteStats.mean || 0));
                  const active = eIdx === selIdx;
                  return `
                    <button type="button" data-mc-bottom-vote-party="${eIdx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                      <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                        <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                          <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(meta.color)}"></span>
                          <span>${mcEsc(meta.short)}</span>
                        </span>
                        <span class="text-slate-700">
                          <strong>${mcPct(st.voteStats.mean)}</strong>
                          <span class="text-slate-400 mx-1">·</span>
                          <span>1.lik: <strong class="text-indigo-700">${mcProb(st.firstVoteProb || 0)}</strong></span>
                        </span>
                      </div>
                      <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                        <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(meta.color)}"></div>
                      </div>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const selectNatEntity = (idx) => {
      if (isAllNat) mcUiState.selectedRegionBlockIdx = idx;
      else mcUiState.selectedRegionPartyIdx = idx;
      renderMcMapSidePanel(results);
      renderMcMapBottomSection(results);
    };
    document.getElementById('mcBottomMvPartySel')?.addEventListener('change', (e) => selectNatEntity(Number(e.target.value) || 0));
    document.getElementById('mcBottomVotePartySel')?.addEventListener('change', (e) => selectNatEntity(Number(e.target.value) || 0));
    bottomEl.querySelectorAll('[data-mc-bottom-party]').forEach((el) => {
      el.addEventListener('click', () => selectNatEntity(Number(el.getAttribute('data-mc-bottom-party')) || 0));
    });
    bottomEl.querySelectorAll('[data-mc-bottom-vote-party]').forEach((el) => {
      el.addEventListener('click', () => selectNatEntity(Number(el.getAttribute('data-mc-bottom-vote-party')) || 0));
    });
    return;
  }

  bottomEl.classList.remove('hidden');

  if (isCb) {
    const cands = results.presidential.candidates;
    if (mcUiState.sideCbCandIdx >= cands.length) mcUiState.sideCbCandIdx = 0;
    const round = mcUiState.sideCbRound === 2 ? 2 : 1;
    const selCandIdx = mcUiState.sideCbCandIdx;
    const selCand = cands[selCandIdx] || cands[0];

    const scopeLabel = showDist
      ? `${distObj.name} (${distObj.plate} ${distObj.provName}) · İlçe CB ${round}. Tur Oy Oranı Dağılımı`
      : `${provObj.plate} ${provObj.name} · İl Geneli CB ${round}. Tur Oy Oranı Dağılımı`;

    const provPresRow = results.presidential.provPres[provObj.idx];
    const selCbStat = showDist
      ? (round === 2 ? distObj.presR2VoteStats?.[selCandIdx] : distObj.presR1VoteStats?.[selCandIdx])
      : (round === 2 ? provPresRow?.r2VoteStats?.[selCandIdx] : provPresRow?.r1VoteStats?.[selCandIdx]);
    const selFirstProb = showDist
      ? ((round === 2 ? distObj.presR2FirstProb?.[selCandIdx] : distObj.presR1FirstProb?.[selCandIdx]) || 0)
      : ((round === 2 ? provPresRow?.r2FirstProb?.[selCandIdx] : provPresRow?.r1FirstProb?.[selCandIdx]) || 0);
    const selCbHist = typeof buildMcRegionPresVoteHistogram === 'function'
      ? buildMcRegionPresVoteHistogram(
          results,
          showDist ? 'district' : 'province',
          showDist ? distObj.globalIdx : provObj.idx,
          selCandIdx,
          round,
          22
        )
      : { bins: [] };

    const cbCompareCands = cands
      .map((c, cIdx) => {
        const st = showDist
          ? (round === 2 ? distObj.presR2VoteStats?.[cIdx] : distObj.presR1VoteStats?.[cIdx])
          : (round === 2 ? provPresRow?.r2VoteStats?.[cIdx] : provPresRow?.r1VoteStats?.[cIdx]);
        const firstProb = showDist
          ? ((round === 2 ? distObj.presR2FirstProb?.[cIdx] : distObj.presR1FirstProb?.[cIdx]) || 0)
          : ((round === 2 ? provPresRow?.r2FirstProb?.[cIdx] : provPresRow?.r1FirstProb?.[cIdx]) || 0);
        return { c, cIdx, st, firstProb };
      })
      .filter((x) => Boolean(x.st) && (x.st.mean >= 0.05 || x.firstProb >= 0.05))
      .sort((a, b) => (b.st?.mean ?? -1) - (a.st?.mean ?? -1) || b.firstProb - a.firstProb);

    bottomEl.innerHTML = `
      <div class="bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">${mcEsc(scopeLabel)}</h4>
            <p class="text-[11px] text-slate-500 mt-0.5">Seçili adayın olasılık simülasyonlarındaki oy oranı dağılımı (yan panelden veya aşağıdan aday seçebilirsiniz)</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <div class="ui-segmented inline-flex text-[11px] font-bold">
              <button type="button" data-mc-bottom-cb-round="1" class="px-2.5 py-1 rounded-[7px] transition ${round === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
              <button type="button" data-mc-bottom-cb-round="2" class="px-2.5 py-1 rounded-[7px] transition ${round === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
            </div>
            <select id="mcBottomCbCandSel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
              ${cands.map((c, cIdx) => `<option value="${cIdx}" ${cIdx === selCandIdx ? 'selected' : ''}>${mcEsc(c.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${selCbStat ? `
          <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
              <span class="w-2 h-2 rounded-full" style="background:${mcEsc(selCand?.color)}"></span>
              <span>${mcEsc(selCand?.name)}</span>
            </span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Ort.: <strong>${mcPct(selCbStat.mean)}</strong> ±${mcNum(selCbStat.sd, 1)}</span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(selFirstProb)}">1.lik %: ${mcProb(selFirstProb)}</span>
          </div>
        ` : ''}

        ${selCbStat && selCbHist.bins?.length > 0 ? renderMcHistogramSvg(selCbHist, selCand?.color || '#4f46e5', [
          { label: 'P5', val: selCbStat.p5, text: mcPct(selCbStat.p5) },
          { label: 'Medyan', val: selCbStat.p50, text: mcPct(selCbStat.p50) },
          { label: 'Ort.', val: selCbStat.mean, text: mcPct(selCbStat.mean) },
          { label: 'P95', val: selCbStat.p95, text: mcPct(selCbStat.p95) },
        ], 150) : `<div class="text-xs text-slate-400 py-6 text-center border border-slate-200/70 rounded-lg bg-slate-50">Bu aday 2. tura kalmadığı için oy dağılımı oluşmadı.</div>`}

        ${cbCompareCands.length > 0 ? `
          <div class="space-y-1.5 pt-1">
            <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">Adaylara Göre Beklenen Ortalama Oy &amp; 1.lik İhtimali</div>
            <div class="space-y-1.5 tabular-nums">
              ${cbCompareCands.map(({ c, cIdx, st, firstProb }) => {
                const barW = Math.min(100, Math.max(0, st.mean || 0));
                const active = cIdx === selCandIdx;
                return `
                  <button type="button" data-mc-bottom-cb-cand="${cIdx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                    <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                      <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(c.color)}"></span>
                        <span>${mcEsc(c.name)}</span>
                      </span>
                      <span class="text-slate-700">
                        <strong>${mcPct(st.mean)}</strong>
                        <span class="text-slate-400 mx-1">·</span>
                        <span>1.lik: <strong class="text-indigo-700">${mcProb(firstProb)}</strong></span>
                      </span>
                    </div>
                    <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                      <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(c.color)}"></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    bottomEl.querySelectorAll('[data-mc-bottom-cb-round]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = Number(btn.getAttribute('data-mc-bottom-cb-round')) === 2 ? 2 : 1;
        mcUiState.sideCbRound = r;
        mcUiState.cbRound = r;
        if (mcUiState.mapMode === 'cbR1' || mcUiState.mapMode === 'cbR2') {
          mcUiState.mapMode = r === 2 ? 'cbR2' : 'cbR1';
        } else if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
          mcUiState.mapMode = r === 2 ? 'cbCandR2' : 'cbCandR1';
        }
        updateMcMapPanel(false);
        if ((mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts') && typeof renderMcTabsOnly === 'function') {
          renderMcTabsOnly();
        }
      });
    });

    const selectBottomCbCand = (cIdx) => {
      mcUiState.sideCbCandIdx = cIdx;
      if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
        mcUiState.mapCandIdx = cIdx;
        updateMcMapPanel(false);
      } else {
        renderMcMapSidePanel(results);
        renderMcMapBottomSection(results);
      }
    };

    document.getElementById('mcBottomCbCandSel')?.addEventListener('change', (e) => {
      selectBottomCbCand(Number(e.target.value) || 0);
    });
    bottomEl.querySelectorAll('[data-mc-bottom-cb-cand]').forEach((el) => {
      el.addEventListener('click', () => {
        selectBottomCbCand(Number(el.getAttribute('data-mc-bottom-cb-cand')) || 0);
      });
    });
    return;
  }

  // MV Modu: Sol = İl Bazlı MV İhtimalleri Grafiği | Sağ = İl veya İlçe Oy Oranı Olasılık Dağılım Grafiği
  const provConsts = results.constituencies.filter((c) => c.provId === provObj.id);
  const regEv = typeof getMcEntityViewForItem === 'function'
    ? getMcEntityViewForItem(results, regionItem, isConst ? 'constituency' : 'province')
    : {
        isAllianceMode: false,
        entities: results.parties,
        stats: regionItem.partyStats,
        firstVoteProb: regionItem.firstVoteProb,
      };
  const isAllMode = regEv.isAllianceMode;
  const mvEntities = regEv.entities;
  if (isAllMode) {
    if (mcUiState.selectedRegionBlockIdx >= mvEntities.length) mcUiState.selectedRegionBlockIdx = 0;
  } else if (mcUiState.selectedRegionPartyIdx >= mvEntities.length) {
    mcUiState.selectedRegionPartyIdx = 0;
  }
  const selPartyIdx = isAllMode ? mcUiState.selectedRegionBlockIdx : mcUiState.selectedRegionPartyIdx;
  const selPartyMeta = mvEntities[selPartyIdx] || mvEntities[0];
  const selPartyStat = regEv.stats[selPartyIdx];

  const regBottomJlP2M = !isAllMode && typeof mcBuildActiveJlP2M === 'function'
    ? mcBuildActiveJlP2M(mvEntities, regEv.stats, regionItem.jlMainByParty, true)
    : {};
  const mvComparePartiesRaw = regEv.stats
    .map((st, eIdx) => ({ meta: mvEntities[eIdx], st }))
    .filter((x) => x.meta && x.st && ((x.st.seatMean || 0) >= 0.01 || (x.st.probAtLeast1 || 0) >= 0.5))
    .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || ((b.st.seatMean || 0) - (a.st.seatMean || 0)) || ((b.st.voteStats?.mean || 0) - (a.st.voteStats?.mean || 0)));
  const mvCompareParties = !isAllMode && typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(mvComparePartiesRaw, regBottomJlP2M, {
        getId: (x) => x.meta.id,
        getSeats: (x) => x.st?.seatMean || 0,
        getVal: (x) => x.st?.voteStats?.mean || 0,
        isDiger: (x) => mcIsDigerMeta(x.meta),
      })
    : mvComparePartiesRaw;

  const distEv = showDist && typeof getMcEntityViewForItem === 'function'
    ? getMcEntityViewForItem(results, distObj, 'district')
    : (showDist ? {
        isAllianceMode: false,
        entities: results.parties,
        stats: distObj.partyStats,
        firstVoteProb: distObj.firstVoteProb,
      } : null);
  const voteEntities = showDist ? distEv.entities : mvEntities;
  if (showDist) {
    if (isAllMode) {
      if (mcUiState.selectedDistBlockIdx >= voteEntities.length) mcUiState.selectedDistBlockIdx = 0;
    } else if (mcUiState.selectedDistPartyIdx >= voteEntities.length) {
      mcUiState.selectedDistPartyIdx = 0;
    }
  }
  const votePartyIdx = showDist ? (isAllMode ? mcUiState.selectedDistBlockIdx : mcUiState.selectedDistPartyIdx) : selPartyIdx;
  const votePartyMeta = voteEntities[votePartyIdx] || voteEntities[0];
  const voteHist = isAllMode && typeof buildMcBlockVoteHistogram === 'function'
    ? (showDist
        ? buildMcBlockVoteHistogram(results, 'district', distObj.globalIdx, votePartyIdx, 22)
        : buildMcBlockVoteHistogram(results, isConst ? 'constituency' : 'province', regionItem.idx, votePartyIdx, 22))
    : (showDist
        ? buildMcRegionVoteHistogram(results, 'district', distObj.globalIdx, votePartyIdx, 22)
        : buildMcRegionVoteHistogram(results, isConst ? 'constituency' : 'province', regionItem.idx, votePartyIdx, 22));
  const voteStat = showDist ? distEv.stats[votePartyIdx] : regEv.stats[votePartyIdx]?.voteStats;
  const voteFirstProb = showDist ? (distEv.firstVoteProb[votePartyIdx] || 0) : (regEv.firstVoteProb[votePartyIdx] || 0);
  const voteCardTitle = showDist
    ? `${distObj.name} (${distObj.plate} ${distObj.provName}) · İlçe Oy Oranı Dağılımı`
    : `${regionItem.plate} ${regionItem.name} · ${isConst ? 'Seçim Çevresi' : 'İl'} Oy Oranı Dağılımı`;

  const voteComparePartiesRaw = (showDist ? distEv.stats : regEv.stats)
    .map((st, eIdx) => ({
      meta: voteEntities[eIdx],
      vStat: showDist ? st : st?.voteStats,
      seatMean: showDist ? 0 : (st?.seatMean || 0),
      seatProb: showDist ? 0 : (st?.probAtLeast1 || 0),
      firstProb: showDist ? (distEv.firstVoteProb[eIdx] || 0) : (regEv.firstVoteProb[eIdx] || 0),
    }))
    .filter((x) => x.meta && x.vStat && (x.vStat.max > 0.05 || x.vStat.mean >= 0.05 || x.seatProb > 0.05))
    .sort((a, b) => mcDigerLastCmp(a.meta, b.meta) || ((b.vStat?.mean ?? -1) - (a.vStat?.mean ?? -1)) || (b.firstProb - a.firstProb));
  const voteCompareParties = !showDist && !isAllMode && typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(voteComparePartiesRaw, regBottomJlP2M, {
        getId: (x) => x.meta.id,
        getSeats: (x) => x.seatMean,
        getVal: (x) => x.vStat?.mean || 0,
        isDiger: (x) => mcIsDigerMeta(x.meta),
      })
    : voteComparePartiesRaw;

  bottomEl.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <!-- Sol: İl Bazlı MV İhtimalleri Grafiği -->
      <div class="lg:col-span-6 bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">
                ${regionItem.plate} ${mcEsc(regionItem.name)} · İl Bazlı MV İhtimalleri Grafiği
              </h4>
              <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">${regionItem.mv} MV</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5">Seçili ${isAllMode ? 'ittifakın' : 'partinin'} kazanabileceği vekil sayılarının olasılık dağılımı ve ${isAllMode ? 'ittifaklar' : 'partiler'} arası kıyas</p>
          </div>
          <select id="mcBottomMvPartySel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
            ${mvEntities.map((p) => `<option value="${p.idx}" ${p.idx === selPartyIdx ? 'selected' : ''}>${mcEsc(p.short || p.name)}</option>`).join('')}
          </select>
        </div>

        ${provConsts.length > 1 ? `
          <div class="flex flex-wrap items-center gap-1">
            <button type="button" data-mc-bottom-prov-gen="${provObj.idx}" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${!isConst ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'}">İl Geneli</button>
            ${provConsts.map((cu, rIdx) => `
              <button type="button" data-mc-bottom-const="${cu.idx}" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${isConst && regionItem.idx === cu.idx ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'}">${rIdx + 1}. Bölge</button>
            `).join('')}
          </div>
        ` : ''}

        ${selPartyStat ? `
          <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
              <span class="w-2 h-2 rounded-full" style="background:${mcEsc(selPartyMeta?.color)}"></span>
              <span>${mcEsc(selPartyMeta?.short)}</span>
            </span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Ort. MV: <strong>${mcNum(selPartyStat.seatMean, 2)}</strong> ±${mcNum(selPartyStat.seatSd, 2)}</span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(selPartyStat.probAtLeast1)}">≥1 MV: ${mcProb(selPartyStat.probAtLeast1)}</span>
            ${regionItem.mv >= 2 ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">≥2 MV: ${mcProb(selPartyStat.probAtLeast2)}</span>` : ''}
            ${regionItem.mv >= 3 ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">≥3 MV: ${mcProb(selPartyStat.probAtLeast3)}</span>` : ''}
          </div>
          ${renderMcProvinceSeatPmfChart(regionItem, selPartyMeta, selPartyStat, 134)}
        ` : ''}

        ${mvCompareParties.length > 0 ? `
          <div class="space-y-1.5 pt-1">
            <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">${isAllMode ? 'İttifaklara' : 'Partilere'} Göre Beklenen MV &amp; ≥1 Vekil İhtimali</div>
            <div class="space-y-1.5 tabular-nums">
              ${mvCompareParties.map(({ meta, st }) => {
                const barW = regionItem.mv > 0 ? Math.min(100, (st.seatMean / regionItem.mv) * 100) : 0;
                const active = meta.idx === selPartyIdx;
                return `
                  <button type="button" data-mc-bottom-party="${meta.idx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                    <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                      <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(meta.color)}"></span>
                        <span>${mcEsc(meta.short)}</span>
                      </span>
                      <span class="text-slate-700">
                        <strong>${mcNum(st.seatMean, 2)} MV</strong>
                        <span class="text-slate-400 mx-1">·</span>
                        <span>≥1 MV: <strong class="text-indigo-700">${mcProb(st.probAtLeast1)}</strong></span>
                      </span>
                    </div>
                    <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                      <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(meta.color)}"></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- Sağ: İl veya İlçe Oy Oranı Olasılık Dağılım Grafiği -->
      <div class="lg:col-span-6 bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[10px] font-bold">${showDist ? 'İlçe' : (isConst ? 'Seçim Çevresi' : 'İl')}</span>
              <h4 class="text-xs sm:text-sm font-extrabold text-slate-900">${mcEsc(voteCardTitle)}</h4>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5">Seçili ${isAllMode ? 'ittifakın' : 'partinin'} oy oranı olasılık dağılımı · P5–P95 %90 olasılık bandı</p>
          </div>
          <select id="mcBottomVotePartySel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold bg-white text-slate-800">
            ${voteEntities.map((p) => `<option value="${p.idx}" ${p.idx === votePartyIdx ? 'selected' : ''}>${mcEsc(p.short || p.name)}</option>`).join('')}
          </select>
        </div>

        ${voteStat ? `
          <div class="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-100 text-slate-900 border border-slate-200/80">
              <span class="w-2 h-2 rounded-full" style="background:${mcEsc(votePartyMeta?.color)}"></span>
              <span>${mcEsc(votePartyMeta?.short)}</span>
            </span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Oy Ort.: <strong>${mcPct(voteStat.mean)}</strong> ±${mcNum(voteStat.sd, 1)}</span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-50 text-slate-700 border border-slate-200/80">Min–Max: <strong>${voteStat.min.toFixed(1)}–${voteStat.max.toFixed(1)}%</strong></span>
            <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${mcToneBadgeClass(voteFirstProb)}">1. %: ${mcProb(voteFirstProb)}</span>
          </div>
          ${renderMcHistogramSvg(voteHist, votePartyMeta?.color || '#4f46e5', [
            { label: 'P5', val: voteStat.p5, text: mcPct(voteStat.p5) },
            { label: 'Medyan', val: voteStat.p50, text: mcPct(voteStat.p50) },
            { label: 'Ort.', val: voteStat.mean, text: mcPct(voteStat.mean) },
            { label: 'P95', val: voteStat.p95, text: mcPct(voteStat.p95) },
          ], 165)}
        ` : `<div class="text-xs text-slate-400 py-8 text-center">Oy oranı dağılımı verisi yok.</div>`}

        ${voteCompareParties.length > 0 ? `
          <div class="space-y-1.5 pt-1">
            <div class="text-[11px] font-extrabold text-slate-700 uppercase tracking-wide">${isAllMode ? 'İttifaklara' : 'Partilere'} Göre Beklenen Ortalama Oy &amp; 1.lik İhtimali</div>
            <div class="space-y-1.5 tabular-nums">
              ${voteCompareParties.map(({ meta, vStat, firstProb }) => {
                const barW = Math.min(100, Math.max(0, vStat.mean || 0));
                const active = meta.idx === votePartyIdx;
                return `
                  <button type="button" data-mc-bottom-vote-party="${meta.idx}" class="w-full text-left px-2 py-1 rounded-lg border transition ${active ? 'bg-indigo-50/75 border-indigo-200' : 'bg-slate-50/50 border-slate-200/60 hover:bg-slate-50'}">
                    <div class="flex items-center justify-between gap-2 text-[11px] mb-1">
                      <span class="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <span class="w-2 h-2 rounded-full shrink-0" style="background:${mcEsc(meta.color)}"></span>
                        <span>${mcEsc(meta.short)}</span>
                      </span>
                      <span class="text-slate-700">
                        <strong>${mcPct(vStat.mean)}</strong>
                        <span class="text-slate-400 mx-1">·</span>
                        <span>1.lik: <strong class="text-indigo-700">${mcProb(firstProb)}</strong></span>
                      </span>
                    </div>
                    <div class="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                      <div class="h-full rounded-full transition-all" style="width:${Math.max(1.5, barW).toFixed(1)}%;background:${mcEsc(meta.color)}"></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    </div>
  `;

  document.getElementById('mcBottomMvPartySel')?.addEventListener('change', (e) => {
    const idx = Number(e.target.value) || 0;
    if (isAllMode) mcUiState.selectedRegionBlockIdx = idx;
    else mcUiState.selectedRegionPartyIdx = idx;
    renderMcMapSidePanel(results);
    renderMcMapBottomSection(results);
  });
  document.getElementById('mcBottomVotePartySel')?.addEventListener('change', (e) => {
    const idx = Number(e.target.value) || 0;
    if (showDist) {
      if (isAllMode) mcUiState.selectedDistBlockIdx = idx;
      else mcUiState.selectedDistPartyIdx = idx;
    } else if (isAllMode) {
      mcUiState.selectedRegionBlockIdx = idx;
    } else {
      mcUiState.selectedRegionPartyIdx = idx;
    }
    renderMcMapSidePanel(results);
    renderMcMapBottomSection(results);
  });
  bottomEl.querySelectorAll('[data-mc-bottom-party]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.getAttribute('data-mc-bottom-party')) || 0;
      if (isAllMode) mcUiState.selectedRegionBlockIdx = idx;
      else mcUiState.selectedRegionPartyIdx = idx;
      renderMcMapSidePanel(results);
      renderMcMapBottomSection(results);
    });
  });
  bottomEl.querySelectorAll('[data-mc-bottom-vote-party]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.getAttribute('data-mc-bottom-vote-party')) || 0;
      if (showDist) {
        if (isAllMode) mcUiState.selectedDistBlockIdx = idx;
        else mcUiState.selectedDistPartyIdx = idx;
      } else if (isAllMode) {
        mcUiState.selectedRegionBlockIdx = idx;
      } else {
        mcUiState.selectedRegionPartyIdx = idx;
      }
      renderMcMapSidePanel(results);
      renderMcMapBottomSection(results);
    });
  });
  bottomEl.querySelectorAll('[data-mc-bottom-prov-gen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.regionScope = 'province';
      mcUiState.selectedRegionIdx = Number(btn.getAttribute('data-mc-bottom-prov-gen')) || 0;
      mcUiState.mapSideKind = 'province';
      updateMcMapPanel(false);
      if (mcUiState.activeTab === 'provinces') renderMcTabsOnly();
    });
  });
  bottomEl.querySelectorAll('[data-mc-bottom-const]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cIdx = Number(btn.getAttribute('data-mc-bottom-const')) || 0;
      const cu = results.constituencies[cIdx];
      const needZoom = Boolean(cu && (mcUiState.mapLevel !== 'province' || mcUiState.zoomedProvId !== cu.provId));
      mcUiState.regionScope = 'constituency';
      mcUiState.selectedRegionIdx = cIdx;
      mcUiState.mapLevel = 'province';
      mcUiState.mapSideKind = 'province';
      if (cu) mcUiState.zoomedProvId = cu.provId;
      updateMcMapPanel(needZoom);
      if (mcUiState.activeTab === 'provinces') renderMcTabsOnly();
    });
  });
}

function updateMcMapPanel(shouldZoom = false) {
  const slot = document.getElementById('mcMapSectionSlot');
  if (!slot) return;
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  if (!results || mcUiState.activeTab === 'compare') {
    slot.classList.add('hidden');
    return;
  }
  slot.classList.remove('hidden');
  ensureMcMapShell(slot);

  const hasDists = Boolean(results.districts && results.districts.length > 0);
  if (mcUiState.mapLevel === 'district' && !hasDists) {
    mcUiState.mapLevel = 'province';
  }
  const isDist = mcUiState.mapLevel === 'district' && hasDists;
  const hasPres = Boolean(results.presidential);
  if (String(mcUiState.mapMode).startsWith('cb') && !hasPres) {
    mcUiState.mapMode = 'winProb';
    mcUiState.electionFocus = 'mv';
  }
  if (isDist && mcUiState.mapMode === 'partySeat') {
    mcUiState.mapMode = 'partyVote';
  }

  const zoomedPid = !isDist && mcUiState.zoomedProvId ? Number(mcUiState.zoomedProvId) : null;
  const zoomedProvObj = zoomedPid ? results.provinces.find((p) => p.id === zoomedPid) : null;

  const provBtn = document.getElementById('mcMapLevelProvBtn');
  const distBtn = document.getElementById('mcMapLevelDistBtn');
  if (provBtn && distBtn) {
    provBtn.className = `px-2.5 py-1 rounded-[7px] transition ${!isDist ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`;
    distBtn.className = `px-2.5 py-1 rounded-[7px] transition ${isDist ? 'bg-white text-slate-900 shadow-xs' : hasDists ? 'text-slate-600' : 'text-slate-400'}`;
  }

  const mvElBtn = document.getElementById('mcMapElectionMvBtn');
  const cbElBtn = document.getElementById('mcMapElectionCbBtn');
  if (mvElBtn && cbElBtn) {
    const isCbActive = mcUiState.electionFocus === 'cb' && hasPres;
    mvElBtn.className = `px-2.5 py-1 rounded-[7px] transition ${!isCbActive ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`;
    cbElBtn.className = `px-2.5 py-1 rounded-[7px] transition ${isCbActive ? 'bg-white text-slate-900 shadow-xs' : hasPres ? 'text-slate-600' : 'text-slate-400 cursor-not-allowed'}`;
    cbElBtn.disabled = !hasPres;
  }

  const activeConstObj =
    mcUiState.regionScope === 'constituency' && mcUiState.selectedRegionIdx !== null && mcUiState.selectedRegionIdx >= 0
      ? results.constituencies[mcUiState.selectedRegionIdx] || null
      : null;
  const activeRegionDistSet =
    activeConstObj && zoomedPid && Number(activeConstObj.provId) === Number(zoomedPid)
      ? new Set(activeConstObj.districtGlobalIndices || [])
      : null;

  const hasAnySel = Boolean(
    zoomedProvObj ||
    (!isDist && mcUiState.selectedRegionIdx !== null && mcUiState.selectedRegionIdx >= 0) ||
    (isDist && mcUiState.selectedDistrictIdx !== null && mcUiState.selectedDistrictIdx >= 0)
  );
  const backBtn = document.getElementById('mcMapBackTurkeyBtn');
  const focusBadge = document.getElementById('mcMapFocusedProvBadge');
  if (backBtn) backBtn.classList.toggle('hidden', !hasAnySel);
  if (focusBadge) {
    focusBadge.classList.toggle('hidden', !zoomedProvObj);
    if (zoomedProvObj) {
      focusBadge.textContent = activeRegionDistSet
        ? `${activeConstObj.plate} ${activeConstObj.name} İlçeleri`
        : `${zoomedProvObj.plate} ${zoomedProvObj.name} İlçeleri`;
    }
  }

  const modeSel = document.getElementById('mcMapModeSel');
  if (modeSel) {
    const seatOpt = modeSel.querySelector('option[value="partySeat"]');
    if (seatOpt) seatOpt.disabled = isDist;
    ['cbR1', 'cbR2', 'cbCandR1', 'cbCandR2', 'cbMargin'].forEach((val) => {
      const opt = modeSel.querySelector(`option[value="${val}"]`);
      if (opt) opt.disabled = !hasPres;
    });
    modeSel.value = mcUiState.mapMode;
  }

  const mapSelectableParties = results.parties.filter((p) => !mcIsDigerMeta(p));
  const mapPartyPool = mapSelectableParties.length > 0 ? mapSelectableParties : results.parties;
  if (mcUiState.mapPartyIdx >= results.parties.length || mcIsDigerMeta(results.parties[mcUiState.mapPartyIdx])) {
    mcUiState.mapPartyIdx = mapPartyPool[0]?.idx ?? 0;
  }
  const partySel = document.getElementById('mcMapPartySel');
  const needPartySel = mcUiState.mapMode === 'partySeat' || mcUiState.mapMode === 'partyVote';
  if (partySel) {
    partySel.classList.toggle('hidden', !needPartySel);
    partySel.innerHTML = mapPartyPool
      .map((p) => `<option value="${p.idx}" ${p.idx === mcUiState.mapPartyIdx ? 'selected' : ''}>${mcEsc(p.short || p.name)}</option>`)
      .join('');
  }

  const candSel = document.getElementById('mcMapCandSel');
  const needCandSel = hasPres && (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2');
  if (candSel) {
    candSel.classList.toggle('hidden', !needCandSel);
    if (hasPres) {
      const cands = results.presidential.candidates;
      if (mcUiState.mapCandIdx >= cands.length) mcUiState.mapCandIdx = 0;
      candSel.innerHTML = cands
        .map((c, cIdx) => `<option value="${cIdx}" ${cIdx === mcUiState.mapCandIdx ? 'selected' : ''}>${mcEsc(c.name)}</option>`)
        .join('');
    }
  }

  const wrap = document.getElementById('mcMapCanvasWrap');
  const bottomWrap = document.getElementById('mcMapBottomSection');
  const collapseBtn = document.getElementById('mcMapToggleCollapseBtn');
  if (wrap) wrap.classList.toggle('hidden', mcUiState.mapCollapsed);
  if (bottomWrap && mcUiState.mapCollapsed) bottomWrap.classList.add('hidden');
  if (collapseBtn) collapseBtn.textContent = mcUiState.mapCollapsed ? 'Haritayı Göster' : 'Gizle';
  if (mcUiState.mapCollapsed || !mcMapRuntime.initialized) return;

  const mode = mcUiState.mapMode;
  const partyIdx = mcUiState.mapPartyIdx;
  const selParty = results.parties[partyIdx] || results.parties[0];
  const candIdx = mcUiState.mapCandIdx;
  const selCand = hasPres ? (results.presidential.candidates[candIdx] || results.presidential.candidates[0]) : null;

  const getRegionColor = (item, isDistrictItem) => {
    if (!item) return '#e2e8f0';
    if (mode === 'winProb') {
      const topIdx = item.topWinnerIdx;
      const prob = (item.firstVoteProb[topIdx] || 0) / 100;
      const pMeta = results.parties[topIdx];
      const t = Math.max(0.15, Math.min(1, (prob - 0.25) / 0.75));
      return getMcPartyShade(pMeta?.color, t);
    }
    if (mode === 'flipProb') {
      return getMcHeatColor((item.flipProb || 0) / 100, 'rose');
    }
    if (mode === 'margin') {
      const t = Math.max(0, Math.min(1, 1 - (item.expectedMargin || 0) / 22));
      return getMcHeatColor(t, 'competitive');
    }
    if (mode === 'partySeat') {
      if (isDistrictItem) {
        const v = item.partyStats[partyIdx]?.mean || 0;
        return getMcPartyShade(selParty?.color, Math.min(1, v / 55));
      }
      const prob = (item.partyStats[partyIdx]?.probAtLeast1 || 0) / 100;
      return prob <= 0.001 ? '#f1f5f9' : getMcPartyShade(selParty?.color, prob);
    }
    if (mode === 'partyVote') {
      const st = item.partyStats[partyIdx];
      const v = isDistrictItem ? (st?.mean || 0) : (st?.voteStats?.mean || 0);
      return getMcPartyShade(selParty?.color, Math.min(1, v / 55));
    }
    if ((mode === 'cbR1' || mode === 'cbR2') && results.presidential) {
      const arr = isDistrictItem
        ? (mode === 'cbR1' ? item.presR1FirstProb : item.presR2FirstProb)
        : (mode === 'cbR1' ? results.presidential.provPres[item.idx]?.r1FirstProb : results.presidential.provPres[item.idx]?.r2FirstProb);
      if (!arr || arr.length === 0) return '#e2e8f0';
      let bestC = 0;
      for (let c = 1; c < arr.length; c++) if (arr[c] > arr[bestC]) bestC = c;
      const prob = (arr[bestC] || 0) / 100;
      const cand = results.presidential.candidates[bestC];
      return getMcPartyShade(cand?.color, Math.max(0.2, prob));
    }
    if (mode === 'cbCandR1' && results.presidential) {
      const st = isDistrictItem
        ? item.presR1VoteStats?.[candIdx]
        : results.presidential.provPres[item.idx]?.r1VoteStats?.[candIdx];
      const v = st?.mean || 0;
      return getMcPartyShade(selCand?.color, Math.min(1, v / 65));
    }
    if (mode === 'cbCandR2' && results.presidential) {
      const st = isDistrictItem
        ? item.presR2VoteStats?.[candIdx]
        : results.presidential.provPres[item.idx]?.r2VoteStats?.[candIdx];
      if (!st) return '#f1f5f9';
      return getMcPartyShade(selCand?.color, Math.min(1, st.mean / 70));
    }
    if (mode === 'cbMargin' && results.presidential) {
      const m = isDistrictItem
        ? item.presR1ExpectedMargin
        : results.presidential.provPres[item.idx]?.r1ExpectedMargin;
      const t = Math.max(0, Math.min(1, 1 - (m ?? 25) / 25));
      return getMcHeatColor(t, 'competitive');
    }
    return '#e2e8f0';
  };

  if (isDist) {
    buildMcMapDistrictPathsIfNeeded(results);
    mcMapRuntime.provincesG.style('display', 'none');
    mcMapRuntime.focusedDistrictsG.style('display', 'none');
    mcMapRuntime.focusedDistrictLabelsG.style('display', 'none');
    mcMapRuntime.districtsG.style('display', null);
    mcMapRuntime.bordersG.style('display', null);

    mcMapRuntime.districtsG
      .selectAll('path.mc-dist-path')
      .attr('fill', function () {
        const gIdx = Number(this.getAttribute('data-dist-gidx'));
        return getRegionColor(results.districts[gIdx], true);
      })
      .attr('stroke', function () {
        const gIdx = Number(this.getAttribute('data-dist-gidx'));
        return gIdx === mcUiState.selectedDistrictIdx ? '#0f172a' : '#ffffff';
      })
      .attr('stroke-width', function () {
        const gIdx = Number(this.getAttribute('data-dist-gidx'));
        return gIdx === mcUiState.selectedDistrictIdx ? 1.5 : 0.4;
      })
      .filter(function () {
        return Number(this.getAttribute('data-dist-gidx')) === mcUiState.selectedDistrictIdx;
      })
      .raise();
  } else {
    mcMapRuntime.provincesG.style('display', null);
    mcMapRuntime.districtsG.style('display', 'none');
    mcMapRuntime.bordersG.style('display', 'none');

    const selProvIdx =
      mcUiState.selectedRegionIdx === null || mcUiState.selectedRegionIdx === undefined || mcUiState.selectedRegionIdx < 0
        ? -1
        : mcUiState.regionScope === 'province'
          ? mcUiState.selectedRegionIdx
          : results.provinces.findIndex((p) => p.id === results.constituencies[mcUiState.selectedRegionIdx]?.provId);

    mcMapRuntime.provincesG
      .selectAll('path.mc-prov-path')
      .attr('fill', function () {
        const idx = Number(this.getAttribute('data-prov-idx'));
        return getRegionColor(results.provinces[idx], false);
      })
      .attr('fill-opacity', function () {
        if (!zoomedPid) return 1;
        const pid = Number(this.getAttribute('data-prov-id'));
        return pid === zoomedPid ? 1 : 0.3;
      })
      .attr('stroke', function () {
        const idx = Number(this.getAttribute('data-prov-idx'));
        const pid = Number(this.getAttribute('data-prov-id'));
        if (zoomedPid) return pid === zoomedPid ? '#0f172a' : '#ffffff';
        return idx === selProvIdx ? '#0f172a' : '#ffffff';
      })
      .attr('stroke-width', function () {
        const idx = Number(this.getAttribute('data-prov-idx'));
        const pid = Number(this.getAttribute('data-prov-id'));
        if (zoomedPid) return pid === zoomedPid ? 2.2 : 0.9;
        return idx === selProvIdx ? 2.4 : 1.25;
      })
      .filter(function () {
        const idx = Number(this.getAttribute('data-prov-idx'));
        const pid = Number(this.getAttribute('data-prov-id'));
        return zoomedPid ? pid === zoomedPid : idx === selProvIdx;
      })
      .raise();

    // Yakınlaşılan ilin ilçe katmanı (ilçe adları gösterilmez; seçili seçim bölgesi varsa o bölgenin ilçeleri vurgulanır)
    if (zoomedPid && hasDists) {
      const cfg = ensureMcFocusedProvinceDistrictPaths(zoomedPid, results);
      if (cfg) {
        const vbParts = (cfg.viewBox || '0 0 180 120').split(/\s+/).map(Number);
        const vbScale = Math.max(vbParts[2] || 180, vbParts[3] || 120);
        const baseStroke = Math.max(0.28, Math.min(0.95, vbScale * 0.0042));
        const regStroke = Math.max(0.65, Math.min(1.65, vbScale * 0.0072));
        const selStroke = Math.max(0.85, Math.min(2.2, vbScale * 0.01));
        const selGIdx = mcUiState.mapSideKind === 'district' ? mcUiState.selectedDistrictIdx : -1;

        mcMapRuntime.focusedDistrictsG.style('display', null);
        mcMapRuntime.focusedDistrictsG
          .selectAll('path.mc-focused-dist-path')
          .attr('fill', function () {
            const gIdx = Number(this.getAttribute('data-dist-gidx'));
            return getRegionColor(results.districts[gIdx], true);
          })
          .attr('fill-opacity', function () {
            if (!activeRegionDistSet) return 1;
            const gIdx = Number(this.getAttribute('data-dist-gidx'));
            return activeRegionDistSet.has(gIdx) ? 1 : 0.2;
          })
          .attr('stroke', function () {
            const gIdx = Number(this.getAttribute('data-dist-gidx'));
            if (gIdx === selGIdx) return '#0f172a';
            if (activeRegionDistSet) return activeRegionDistSet.has(gIdx) ? '#0f172a' : 'rgba(255,255,255,0.65)';
            return '#ffffff';
          })
          .attr('stroke-width', function () {
            const gIdx = Number(this.getAttribute('data-dist-gidx'));
            if (gIdx === selGIdx) return selStroke;
            if (activeRegionDistSet && activeRegionDistSet.has(gIdx)) return regStroke;
            return baseStroke;
          });

        if (activeRegionDistSet) {
          mcMapRuntime.focusedDistrictsG
            .selectAll('path.mc-focused-dist-path')
            .filter(function () {
              return activeRegionDistSet.has(Number(this.getAttribute('data-dist-gidx')));
            })
            .raise();
        }

        if (selGIdx >= 0) {
          mcMapRuntime.focusedDistrictsG
            .selectAll('path.mc-focused-dist-path')
            .filter(function () {
              return Number(this.getAttribute('data-dist-gidx')) === selGIdx;
            })
            .raise();
        }

        mcMapRuntime.focusedDistrictLabelsG.style('display', 'none');
        mcMapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
      }

      if (shouldZoom) zoomMcMapToProvince(zoomedPid);
    } else {
      mcMapRuntime.focusedDistrictsG.style('display', 'none');
      mcMapRuntime.focusedDistrictLabelsG.style('display', 'none');
      mcMapRuntime.focusedDistrictLabelsG.selectAll('*').remove();
    }
  }

  // Yumuşak geçiş fade efekti: katman değişimi vs mod / simülasyon güncellemesi
  const mcNextLayerKey = isDist ? 'district' : zoomedPid && hasDists ? `focused:${zoomedPid}` : 'province';
  const mcNextModeSig = `${mode}|${mcUiState.mapElection || 'mv'}|${mcUiState.mapPartyIdx}|${mcUiState.mapCandIdx}`;
  const mcIsFirst = mcMapRuntime.lastLayerKey === null;
  const mcLayerChanged = !mcIsFirst && mcMapRuntime.lastLayerKey !== mcNextLayerKey;
  const mcModeChanged = !mcIsFirst && mcMapRuntime.lastModeSig !== mcNextModeSig;
  const mcResultsChanged = !mcIsFirst && mcMapRuntime.lastResultsRef !== results;
  mcMapRuntime.lastLayerKey = mcNextLayerKey;
  mcMapRuntime.lastModeSig = mcNextModeSig;
  mcMapRuntime.lastResultsRef = results;

  if (mcLayerChanged || mcModeChanged || mcResultsChanged) {
    const cls = mcLayerChanged ? 'map-layer-fade' : 'map-data-fade';
    if (mcNextLayerKey === 'district') {
      mcTriggerFade(mcMapRuntime.districtsG, cls);
      if (mcLayerChanged) mcTriggerFade(mcMapRuntime.bordersG, cls);
    } else if (mcNextLayerKey.startsWith('focused:')) {
      mcTriggerFade(mcMapRuntime.focusedDistrictsG, cls);
      if (mcLayerChanged) mcTriggerFade(mcMapRuntime.provincesG, 'map-data-fade');
    } else {
      mcTriggerFade(mcMapRuntime.provincesG, cls);
    }
  }

  // Lejant güncelle
  const legendEl = document.getElementById('mcMapLegend');
  if (legendEl) {
    if (mode === 'winProb') {
      const counts = new Map();
      const items = isDist
        ? results.districts
        : zoomedPid && hasDists
          ? results.districts.filter((d) => d.provId === zoomedPid)
          : results.provinces;
      for (const it of items) {
        if (!mcIsDigerMeta(results.parties[it.topWinnerIdx])) {
          counts.set(it.topWinnerIdx, (counts.get(it.topWinnerIdx) || 0) + 1);
        }
      }
      const topList = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      legendEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          ${topList.map(([pIdx, cnt]) => {
            const pm = results.parties[pIdx];
            return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 font-bold text-slate-800">
              <span class="w-2.5 h-2.5 rounded-full" style="background:${mcEsc(pm?.color)}"></span>
              <span>${mcEsc(pm?.short)}</span>
              <span class="text-indigo-700">${cnt}</span>
            </span>`;
          }).join('')}
        </div>
        <span class="text-[10.5px] text-slate-500">${zoomedPid ? 'İlçeye tıklayarak ilçe detayını açın' : 'İle tıklayarak ilçeleri görün ve sağ panelde inceleyin'}</span>
      `;
    } else if (mode === 'flipProb') {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-700">2023'ten El Değiştirme:</span>
          <span>%0</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f8fafc,#fde68a,#f97316,#be123c)"></span>
          <span>%100</span>
        </div>
      `;
    } else if (mode === 'margin') {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-700">Çekişme:</span>
          <span>≥22p (Rahat)</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f8fafc,#ddd6fe,#7c3aed,#4c1d95)"></span>
          <span>0p (Başabaş)</span>
        </div>
      `;
    } else if (mode === 'partySeat') {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-800">${mcEsc(selParty?.short)} ${zoomedPid ? 'İlçe Oy Oranı (İl P(≥1) yanda)' : '≥1 Vekil Çıkarma İhtimali:'}</span>
          <span>%0</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f1f5f9,${mcEsc(selParty?.color)})"></span>
          <span>${zoomedPid ? '%55+' : '%100'}</span>
        </div>
      `;
    } else if (mode === 'partyVote') {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-800">${mcEsc(selParty?.short)} Beklenen Oy Oranı:</span>
          <span>%0</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f1f5f9,${mcEsc(selParty?.color)})"></span>
          <span>%55+</span>
        </div>
      `;
    } else if ((mode === 'cbR1' || mode === 'cbR2') && results.presidential) {
      const counts = new Map();
      const items = isDist
        ? results.districts
        : zoomedPid && hasDists
          ? results.districts.filter((d) => d.provId === zoomedPid)
          : results.presidential.provPres;
      for (const it of items) {
        const wIdx = isDist || (zoomedPid && hasDists)
          ? (mode === 'cbR1' ? it.presR1TopWinnerIdx : it.presR2TopWinnerIdx)
          : (mode === 'cbR1' ? it.r1TopWinnerIdx : it.r2TopWinnerIdx);
        counts.set(wIdx, (counts.get(wIdx) || 0) + 1);
      }
      legendEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-bold text-slate-700">CB ${mode === 'cbR1' ? '1. Tur' : '2. Tur'}:</span>
          ${results.presidential.candidates.map((c, cIdx) => `
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 font-bold text-slate-800">
              <span class="w-2.5 h-2.5 rounded-full" style="background:${mcEsc(c.color)}"></span>
              <span>${mcEsc(c.name)}</span>
              <span class="text-indigo-700">${counts.get(cIdx) || 0}</span>
            </span>
          `).join('')}
        </div>
      `;
    } else if ((mode === 'cbCandR1' || mode === 'cbCandR2') && results.presidential) {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-800">${mcEsc(selCand?.name)} · ${mode === 'cbCandR1' ? '1. Tur' : '2. Tur'} Beklenen Oy %:</span>
          <span>%0</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f1f5f9,${mcEsc(selCand?.color)})"></span>
          <span>${mode === 'cbCandR1' ? '%65+' : '%70+'}</span>
        </div>
      `;
    } else if (mode === 'cbMargin' && results.presidential) {
      legendEl.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-700">CB 1. Tur Çekişme:</span>
          <span>≥25p (Rahat)</span>
          <span class="w-32 h-2.5 rounded-full border border-slate-200" style="background:linear-gradient(90deg,#f8fafc,#ddd6fe,#7c3aed,#4c1d95)"></span>
          <span>0p (Başabaş)</span>
        </div>
      `;
    }
  }

  // Harita yanındaki olasılık istatistik panelini ve alt bölümdeki il MV grafiği + oy dağılım tablosunu güncelle
  renderMcMapSidePanel(results);
  renderMcMapBottomSection(results);
}
