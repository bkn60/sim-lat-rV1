'use strict';

/*************************************************************************
 * MONTE CARLO OLASILIK ANALİZİ ARAYÜZÜ (mc-ui.js)
 * TBMM Ulusal, Cumhurbaşkanlığı (1. & 2. Tur), 81 İl / 87 Seçim Çevresi
 * (vekil çıkarma P(>=1), P(>=2), P(>=3), PMF) ve 973 İlçe olasılık paneli.
 *************************************************************************/

const mcUiState = {
  numRuns: 10000,
  baseSeed: 20230514,
  includeDistricts: true,
  activeTab: 'tbmm', // 'tbmm' | 'cb' | 'provinces' | 'districts'
  histKind: 'party', // 'party' | 'alliance' | 'pres'
  histIdx: 0,
  histMetric: 'seats', // 'seats' | 'votes'
  coalitionPartyIndices: [0],
  regionScope: 'province', // 'province' | 'constituency'
  entityViewMode: 'party', // 'party' | 'alliance'
  partySortBy: 'seats', // 'vote' | 'seats'
  allianceSortBy: 'seats', // 'vote' | 'seats'
  natSideSortBy: 'seats', // 'vote' | 'seats'
  regSideSortBy: 'vote', // 'vote' | 'seats'
  regionSearch: '',
  regionFilter: 'all', // 'all' | 'competitive' | region name
  selectedRegionIdx: null, // Varsayılan: Türkiye Geneli (il seçilince dolar)
  selectedRegionPartyIdx: 0,
  selectedRegionBlockIdx: 0,
  distProvFilter: 'all',
  distSearch: '',
  selectedDistrictIdx: null, // Varsayılan: ilçe seçilince dolar
  selectedDistPartyIdx: 0,
  selectedDistBlockIdx: 0,
  mapLevel: 'province',
  mapMode: 'winProb',
  mapPartyIdx: 0,
  mapCandIdx: 0,
  mapCollapsed: false,
  zoomedProvId: null,
  mapSideKind: 'province', // 'province' | 'district'
  electionFocus: 'mv', // 'mv' | 'cb'
  cbRound: 1, // 1 | 2
  cbHistCandIdx: 0,
  cbHistRound: 1, // 1 | 2
  sideCbRound: 1, // 1 | 2
  sideCbCandIdx: 0,
  abortController: null,
};

function mcEsc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mcPct(v, d = 1) {
  return Number.isFinite(v) ? `%${v.toFixed(d)}` : '—';
}

function mcProb(v) {
  if (!Number.isFinite(v)) return '—';
  if (v > 0 && v < 0.05) return '<%0.1';
  if (v > 99.95 && v < 100) return '>%99.9';
  return `%${v.toFixed(1)}`;
}

function mcNum(v, d = 1) {
  return Number.isFinite(v) ? v.toFixed(d) : '—';
}

function mcInt(v) {
  return Number.isFinite(v) ? Math.round(v).toLocaleString('tr-TR') : '—';
}

function mcToneBadgeClass(prob) {
  if (prob >= 75) return 'bg-emerald-50 text-emerald-800 border-emerald-200/90';
  if (prob >= 35) return 'bg-amber-50 text-amber-800 border-amber-200/90';
  if (prob >= 5) return 'bg-sky-50 text-sky-800 border-sky-200/90';
  return 'bg-slate-50 text-slate-500 border-slate-200/80';
}

function mcUiIsDiger(e) {
  return Boolean(e && (e.id === 'diger' || e.id === 'solo_diger'));
}

function mcUiDigerLastCmp(a, b) {
  return (mcUiIsDiger(a) ? 1 : 0) - (mcUiIsDiger(b) ? 1 : 0);
}

function getMcEntityViewForItem(results, item, scope) {
  const blocks = Array.isArray(results?.blocks) ? results.blocks : null;
  const isAllianceMode = mcUiState.entityViewMode === 'alliance' && blocks && blocks.length > 0;
  if (!isAllianceMode || !item) {
    return {
      isAllianceMode: false,
      entities: results?.parties || [],
      stats: item?.partyStats || [],
      firstVoteProb: item?.firstVoteProb || [],
      topWinnerIdx: item?.topWinnerIdx ?? 0,
      flipProb: item?.flipProb ?? 0,
      expectedMargin: item?.expectedMargin ?? 0,
      win2023Idx: item?.win2023Idx ?? 0,
    };
  }
  if (item.allianceBlockStats) {
    return {
      isAllianceMode: true,
      entities: blocks,
      stats: item.allianceBlockStats,
      firstVoteProb: item.allianceFirstVoteProb || [],
      topWinnerIdx: item.allianceTopWinnerIdx ?? 0,
      flipProb: item.allianceFlipProb ?? item.flipProb ?? 0,
      expectedMargin: item.allianceExpectedMargin ?? item.expectedMargin ?? 0,
      win2023Idx: item.allianceWin2023Idx ?? item.win2023Idx ?? 0,
    };
  }
  // İttifak yoksa (A === 0): bloklar tekil partilerle birebir eşleşir (NJL ortakları hariç)
  const stats = blocks.map((b) => (b.partyIdx >= 0 ? item.partyStats?.[b.partyIdx] : null));
  const firstVoteProb = blocks.map((b) => (b.partyIdx >= 0 ? (item.firstVoteProb?.[b.partyIdx] || 0) : 0));
  let topWinnerIdx = blocks.findIndex((b) => b.partyIdx === item.topWinnerIdx);
  if (topWinnerIdx < 0) {
    let bestIdx = -1;
    for (let b = 0; b < firstVoteProb.length; b++) {
      if (mcUiIsDiger(blocks[b]) && blocks.length > 1) continue;
      if (bestIdx < 0 || firstVoteProb[b] > firstVoteProb[bestIdx]) bestIdx = b;
    }
    topWinnerIdx = bestIdx >= 0 ? bestIdx : 0;
  }
  let win2023Idx = item.allianceWin2023Idx;
  if (win2023Idx === undefined || win2023Idx === null) {
    const mapped23 = blocks.findIndex((b) => b.partyIdx === item.win2023Idx);
    win2023Idx = mapped23 >= 0 ? mapped23 : 0;
  }
  return {
    isAllianceMode: true,
    entities: blocks,
    stats,
    firstVoteProb,
    topWinnerIdx,
    flipProb: item.flipProb ?? 0,
    expectedMargin: item.expectedMargin ?? 0,
    win2023Idx,
  };
}

function getMcEntityTooltip(results, entity) {
  if (!entity || !entity.isAlliance || !Array.isArray(entity.memberIndices) || entity.memberIndices.length <= 1) {
    return entity?.name || entity?.short || '';
  }
  const names = entity.memberIndices
    .map((m) => results?.parties?.[m]?.short || results?.parties?.[m]?.name)
    .filter(Boolean);
  return `${entity.name} (${names.join(' + ')})`;
}

function renderMcEntityViewSwitch(compact = false, attrName = 'data-mc-entity-view') {
  const mode = mcUiState.entityViewMode === 'alliance' ? 'alliance' : 'party';
  const btnCls = compact ? 'px-2 py-0.5 rounded-[6px]' : 'px-2.5 py-1 rounded-[7px]';
  const wrapCls = compact ? 'ui-segmented inline-flex text-[11px] font-bold' : 'ui-segmented inline-flex text-xs font-bold';
  return `
    <div class="${wrapCls}">
      <button type="button" ${attrName}="party" class="${btnCls} transition ${mode === 'party' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">Parti</button>
      <button type="button" ${attrName}="alliance" class="${btnCls} transition ${mode === 'alliance' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">İttifak</button>
    </div>
  `;
}

function renderMcSortSwitch(current, attrName, compact = false) {
  const mode = current === 'seats' ? 'seats' : 'vote';
  const btnCls = compact ? 'px-2 py-0.5 rounded-[6px]' : 'px-2.5 py-1 rounded-[7px]';
  const wrapCls = compact ? 'ui-segmented inline-flex text-[11px] font-bold' : 'ui-segmented inline-flex text-xs font-bold';
  return `
    <div class="${wrapCls}" title="Sıralama ölçütü">
      <button type="button" ${attrName}="vote" aria-pressed="${mode === 'vote' ? 'true' : 'false'}" class="${btnCls} transition ${mode === 'vote' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">Oy</button>
      <button type="button" ${attrName}="seats" aria-pressed="${mode === 'seats' ? 'true' : 'false'}" class="${btnCls} transition ${mode === 'seats' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">MV</button>
    </div>
  `;
}

function formatMcUncertaintyLabel(val) {
  if (typeof formatUncertaintyLabel === 'function') return formatUncertaintyLabel(val);
  const n = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
  if (n === 0) return '0 · Sabit';
  if (n === 100) return '100 · Mutlak Rastgele';
  if (n <= 20) return `${n} · Düşük`;
  if (n <= 50) return `${n} · Orta`;
  if (n <= 85) return `${n} · Yüksek`;
  return `${n} · Kaotik`;
}

function getMcUncertaintySummaryBadge() {
  const un = Number(state.mcUncertaintyNational) || 0;
  const up = Number(state.mcUncertaintyProvince) || 0;
  const ud = Number(state.mcUncertaintyDistrict) || 0;
  const sys = state.seatSystem === 'milliBakiye' ? 'Milli Bakiye' : "D'Hondt";
  const thr = state.thresholdEnabled ? `%${state.thresholdPct ?? 7} Baraj` : 'Barajsız';
  const ipf = state.mcIpfEnabled ? 'IPF Açık' : 'IPF Kapalı';
  const zeroWarn = un === 0 && up === 0 && ud === 0;
  return { un, up, ud, sys, thr, ipf, zeroWarn };
}

function isMcScenarioDirty(results) {
  if (!results || !results.meta || !results.meta.setupSignature) return false;
  if (typeof captureMcStateSnapshot !== 'function') return false;
  return results.meta.setupSignature !== JSON.stringify(captureMcStateSnapshot());
}

function isMcParamsDirty(results) {
  if (!results || !results.meta) return false;
  return (
    Number(results.meta.numRuns) !== Number(mcUiState.numRuns) ||
    Number(results.meta.baseSeed) !== Number(mcUiState.baseSeed)
  );
}

function isMcRunAttentionNeeded(results) {
  if (MC_GLOBAL_RUN_STATE.running) return false;
  if (!results) return true;
  return isMcScenarioDirty(results) || isMcParamsDirty(results);
}

function syncMcHeaderStatusInPlace() {
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  const s = getMcUncertaintySummaryBadge();

  const uncBadge = document.getElementById('mcUncBadge');
  if (uncBadge) uncBadge.textContent = `Belirsizlik: Ulusal ${s.un} · İl ${s.up} · İlçe ${s.ud}`;
  const sysBadge = document.getElementById('mcSysBadge');
  if (sysBadge) sysBadge.textContent = `${s.sys} · ${s.thr} · ${s.ipf}`;

  const natLbl = document.getElementById('mcUncertaintyNationalLabel');
  if (natLbl) natLbl.textContent = formatMcUncertaintyLabel(s.un);
  const provLbl = document.getElementById('mcUncertaintyProvinceLabel');
  if (provLbl) provLbl.textContent = formatMcUncertaintyLabel(s.up);
  const distLbl = document.getElementById('mcUncertaintyDistrictLabel');
  if (distLbl) distLbl.textContent = formatMcUncertaintyLabel(s.ud);

  const zeroBanner = document.getElementById('mcZeroWarnBanner');
  if (zeroBanner) zeroBanner.classList.toggle('hidden', !s.zeroWarn);

  const scenarioDirty = isMcScenarioDirty(results);
  const paramsDirty = isMcParamsDirty(results);
  const showStale = Boolean(results && !MC_GLOBAL_RUN_STATE.running && (scenarioDirty || paramsDirty));
  const staleBanner = document.getElementById('mcStaleWarnBanner');
  if (staleBanner) {
    staleBanner.classList.toggle('hidden', !showStale);
    const staleText = document.getElementById('mcStaleWarnText');
    if (staleText) {
      staleText.textContent = scenarioDirty
        ? '⚠️ Olasılıkları etkileyen ayarlar veya belirsizlik katsayıları son koşumdan sonra değişti. Güncel olasılıklar için Simülasyon Başlat düğmesine basın.'
        : '⚠️ Çekiliş sayısı veya tohum (seed) son koşumdan sonra değişti. Yeni çekiliş için Simülasyon Başlat düğmesine basın.';
    }
  }

  const runBtn = document.getElementById('mcRunBtn');
  if (runBtn) {
    const attention = isMcRunAttentionNeeded(results);
    runBtn.classList.toggle('sim-run-attention', attention);
    runBtn.classList.toggle('ring-2', attention);
    runBtn.classList.toggle('ring-amber-400/90', attention);
  }
}

function renderMcHistogramSvg(hist, color = '#4f46e5', markers = [], height = 148) {
  const bins = hist?.bins || [];
  if (bins.length === 0) {
    return `<div class="text-xs text-slate-400 py-6 text-center">Histogram verisi yok.</div>`;
  }
  const maxPct = Math.max(1e-6, ...bins.map((b) => b.pct));
  const bars = bins
    .map((b) => {
      const hPct = Math.max(2, (b.pct / maxPct) * 100);
      const rangeLabel = b.from === b.to ? `${b.label}` : `${b.label}–%${Number(b.to).toFixed(1)}`;
      const title = `${rangeLabel}: %${b.pct.toFixed(2)} (${b.count} sim)`;
      return `<div class="flex-1 min-w-[3px] flex flex-col items-center justify-end h-full group relative" title="${mcEsc(title)}">
        <div class="w-full rounded-t-[3px] transition-opacity group-hover:opacity-80" style="height:${hPct.toFixed(1)}%;background:${mcEsc(color)};"></div>
      </div>`;
    })
    .join('');

  const minLbl = bins[0]?.label ?? '';
  const midLbl = bins[Math.floor(bins.length / 2)]?.label ?? '';
  const maxLbl = bins[bins.length - 1]?.from !== bins[bins.length - 1]?.to
    ? `%${Number(bins[bins.length - 1].to).toFixed(1)}`
    : bins[bins.length - 1]?.label ?? '';

  const markerBadges = markers
    .filter((m) => Number.isFinite(m.val))
    .map((m) => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/80 tabular-nums">${mcEsc(m.label)}: <strong>${mcEsc(m.text)}</strong></span>`)
    .join('');

  return `
    <div class="space-y-2">
      ${markerBadges ? `<div class="flex flex-wrap gap-1.5">${markerBadges}</div>` : ''}
      <div class="w-full bg-slate-50/90 border border-slate-200/80 rounded-lg p-2.5">
        <div class="flex items-end gap-[2px]" style="height:${height}px">${bars}</div>
        <div class="flex items-center justify-between text-[10px] font-semibold text-slate-500 mt-1.5 tabular-nums">
          <span>${mcEsc(minLbl)}</span>
          <span>${mcEsc(midLbl)}</span>
          <span>${mcEsc(maxLbl)}</span>
        </div>
      </div>
    </div>
  `;
}

function renderMcControlsHeader(results) {
  const s = getMcUncertaintySummaryBadge();
  const running = MC_GLOBAL_RUN_STATE.running;
  const presets = [1000, 5000, 10000, 25000];
  const scenarioDirty = isMcScenarioDirty(results);
  const paramsDirty = isMcParamsDirty(results);
  const showStale = Boolean(results && !running && (scenarioDirty || paramsDirty));
  const attention = isMcRunAttentionNeeded(results);
  const staleMsg = scenarioDirty
    ? '⚠️ Olasılıkları etkileyen ayarlar veya belirsizlik katsayıları son koşumdan sonra değişti. Güncel olasılıklar için Simülasyon Başlat düğmesine basın.'
    : '⚠️ Çekiliş sayısı veya tohum (seed) son koşumdan sonra değişti. Yeni çekiliş için Simülasyon Başlat düğmesine basın.';
  return `
    <div class="ui-card p-4 space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-base sm:text-lg font-extrabold text-slate-900">Monte Carlo Olasılık Analizi</h2>
            <span id="mcUncBadge" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200/90 tabular-nums">
              Belirsizlik: Ulusal ${s.un} · İl ${s.up} · İlçe ${s.ud}
            </span>
            <span id="mcSysBadge" class="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-slate-100 text-slate-700 border border-slate-200/90">
              ${mcEsc(s.sys)} · ${mcEsc(s.thr)} · ${mcEsc(s.ipf)}
            </span>
          </div>
          <p class="text-[11.5px] text-slate-600 leading-snug">
            Mevcut hedef oylarınız, ittifak/ortak liste kurgunuz ve aşağıdaki olasılık belirsizlik katsayılarınız üzerinden binlerce bağımsız seçim çekilişi çalıştırarak TBMM, Cumhurbaşkanlığı, 81 İl, 87 Seçim Çevresi ve 973 İlçe olasılık dağılımlarını üretir.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          ${results && !running ? `
            <button id="mcExportJsonBtn" type="button" class="px-3 py-2 rounded-[10px] text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 transition">
              ⬇ JSON Dışa Aktar
            </button>
          ` : ''}
          ${running ? `
            <button id="mcCancelBtn" type="button" class="px-4 py-2 rounded-[10px] text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition">
              ⏹ İptal Et
            </button>
          ` : `
            <button id="mcRunBtn" type="button" class="px-4 py-2 rounded-[10px] text-xs font-bold bg-indigo-700 hover:bg-indigo-800 text-white shadow-xs transition ${attention ? 'ring-2 ring-amber-400/90 sim-run-attention' : ''}">
              🎲 ${mcInt(mcUiState.numRuns)} Simülasyon Başlat
            </button>
          `}
        </div>
      </div>

      <div id="mcZeroWarnBanner" class="${s.zeroWarn ? '' : 'hidden'} px-3 py-2 rounded-lg bg-amber-50 border border-amber-200/90 text-amber-900 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
        <span>⚠️ Tüm belirsizlik katsayıları şu an <strong>0</strong>. Tüm çekilişler aynı deterministik sonucu üretir; gerçek olasılık dağılımı için aşağıdaki Ulusal / İl / İlçe belirsizlik ayarlarını artırabilirsiniz.</span>
      </div>
      <div id="mcStaleWarnBanner" class="${showStale ? '' : 'hidden'} px-3 py-2 rounded-lg bg-amber-50/90 border border-amber-300/90 text-amber-950 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
        <span id="mcStaleWarnText">${mcEsc(staleMsg)}</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-center">
        <div class="md:col-span-5 flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold text-slate-600 mr-1">Çekiliş Sayısı:</span>
          ${presets.map((n) => {
            const active = mcUiState.numRuns === n;
            return `<button type="button" data-mc-preset="${n}" ${running ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums border transition ${active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90'}">${n.toLocaleString('tr-TR')}</button>`;
          }).join('')}
          <input id="mcNumRunsInput" type="number" min="100" max="50000" step="100" value="${mcUiState.numRuns}" ${running ? 'disabled' : ''} class="w-24 px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-bold tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
        </div>

        <div class="md:col-span-3 flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold text-slate-600">Tohum (Seed):</span>
          <input id="mcSeedInput" type="number" min="1" value="${mcUiState.baseSeed}" ${running ? 'disabled' : ''} class="w-24 sm:w-28 max-w-full px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
          <button id="mcRandomSeedBtn" type="button" title="Rastgele Seed" ${running ? 'disabled' : ''} class="px-2 py-1 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/80">↻</button>
        </div>

        <div class="md:col-span-4 flex flex-wrap items-center justify-start md:justify-end gap-2">
          <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200/80">
            81 İl · 87 Seçim Çevresi · 973 İlçe · CB 1T/2T dahil
          </span>
        </div>
      </div>

      <!-- OLASILIK ANALİZİ BELİRSİZLİK (DİRİCHLET) & IPF PANELİ (SİMÜLASYONDAN BAĞIMSIZ) -->
      <div class="ui-inner-card p-3 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-indigo-600"></span>
            <span class="text-xs font-extrabold text-slate-900">Olasılık Analizi Belirsizlik (Dirichlet) &amp; IPF</span>
            <span class="text-[10px] font-semibold text-slate-500">(Simülasyon ekranındaki tek-çekiliş ayarından bağımsız)</span>
          </div>
          <div class="flex flex-wrap items-center gap-2.5">
            <label class="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 cursor-pointer select-none">
              <input id="mcIpfToggle" type="checkbox" ${state.mcIpfEnabled ? 'checked' : ''} ${running ? 'disabled' : ''} class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
              <span>IPF (RAS) Ulusal Tutarlılık Kilidi</span>
            </label>
            <button id="mcResetUncertaintyBtn" type="button" ${running ? 'disabled' : ''} class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white hover:bg-slate-100 text-slate-600 border border-slate-200/90 transition">
              Sıfırla
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
          <div>
            <div class="flex justify-between font-semibold text-slate-800 mb-0.5 tabular-nums">
              <span>Ulusal Belirsizlik (0–100)</span>
              <span id="mcUncertaintyNationalLabel">${mcEsc(formatMcUncertaintyLabel(s.un))}</span>
            </div>
            <input id="mcUncertaintyNationalSlider" type="range" min="0" max="100" step="1" value="${s.un}" ${running ? 'disabled' : ''} class="w-full h-1.5 bg-slate-200 rounded-lg cursor-pointer" />
            <div class="flex justify-between text-[9.5px] text-slate-500 mt-0.5">
              <span>0 · Değişim Yok</span>
              <span>50 · Orta</span>
              <span>100 · Mutlak Rastgele</span>
            </div>
          </div>

          <div>
            <div class="flex justify-between font-semibold text-slate-800 mb-0.5 tabular-nums">
              <span>İl Bazlı Belirsizlik (0–100)</span>
              <span id="mcUncertaintyProvinceLabel">${mcEsc(formatMcUncertaintyLabel(s.up))}</span>
            </div>
            <input id="mcUncertaintyProvinceSlider" type="range" min="0" max="100" step="1" value="${s.up}" ${running ? 'disabled' : ''} class="w-full h-1.5 bg-slate-200 rounded-lg cursor-pointer" />
            <div class="flex justify-between text-[9.5px] text-slate-500 mt-0.5">
              <span>0 · Değişim Yok</span>
              <span>50 · Orta</span>
              <span>100 · Mutlak Rastgele</span>
            </div>
          </div>

          <div>
            <div class="flex flex-wrap justify-between items-center gap-1 font-semibold text-slate-800 mb-0.5 tabular-nums">
              <span class="inline-flex items-center gap-1 min-w-0">
                <span>İlçe Bazlı Belirsizlik (0–100)</span>
                <span class="hidden lg:inline text-[9px] font-bold px-1.5 py-0.2 rounded bg-white text-slate-700 border border-slate-200/90 whitespace-nowrap">973 İlçe</span>
              </span>
              <span id="mcUncertaintyDistrictLabel" class="whitespace-nowrap">${mcEsc(formatMcUncertaintyLabel(s.ud))}</span>
            </div>
            <input id="mcUncertaintyDistrictSlider" type="range" min="0" max="100" step="1" value="${s.ud}" ${running ? 'disabled' : ''} class="w-full h-1.5 bg-slate-200 rounded-lg cursor-pointer" />
            <div class="flex justify-between text-[9.5px] text-slate-500 mt-0.5">
              <span>0 · Değişim Yok</span>
              <span>50 · Orta</span>
              <span>100 · Mutlak Rastgele</span>
            </div>
          </div>
        </div>
      </div>

      <div id="mcProgressWrap" class="${running ? '' : 'hidden'} space-y-1.5 pt-1">
        <div class="flex items-center justify-between text-[11px] font-bold text-indigo-900 tabular-nums">
          <span id="mcProgressLabel">Simülasyon hazırlanıyor...</span>
          <span id="mcProgressPct">%0</span>
        </div>
        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/80">
          <div id="mcProgressBar" class="h-full bg-indigo-600 transition-all duration-100" style="width:0%"></div>
        </div>
      </div>
    </div>
  `;
}

function renderMcEmptyState() {
  return `
    <div class="ui-card p-8 text-center space-y-3">
      <div class="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200/90 text-indigo-700 flex items-center justify-center mx-auto text-xl font-black">
        σ
      </div>
      <h3 class="text-base font-extrabold text-slate-900">Henüz Monte Carlo Koşumu Yapılmadı</h3>
      <p class="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
        Yukarıdan simülasyon sayısını (ör. <strong>10.000</strong>) seçip <strong>Simülasyon Başlat</strong> düğmesine tıklayın. Sonuçlar paralel Web Worker havuzu ile saniyeler içinde hesaplanır; ulusal oy/vekil olasılıkları, koalisyon hesaplayıcı, Cumhurbaşkanlığı 1. &amp; 2. tur eşleşme matrisi ve 81 ilde vekil çıkarma olasılıkları burada açılır.
      </p>
    </div>
  `;
}

function renderMcSubTabs(results) {
  const m = results.meta;
  const tabs = [
    { id: 'tbmm', label: '🏛️ TBMM & Ulusal' },
    { id: 'cb', label: '🗳️ Cumhurbaşkanlığı', hidden: !results.presidential },
    { id: 'provinces', label: '🗺️ 81 İl & 87 Seçim Çevresi' },
    { id: 'districts', label: '🏘️ 973 İlçe' },
  ].filter((t) => !t.hidden);

  return `
    <div class="flex flex-wrap items-center justify-between gap-2 ui-card px-3 sm:px-3.5 py-2.5">
      <div class="flex items-center gap-1.5 w-full sm:w-auto flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5 sm:pb-0">
        ${tabs.map((t) => {
          const active = mcUiState.activeTab === t.id;
          return `<button type="button" data-mc-tab="${t.id}" class="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-[9px] text-xs font-bold transition ${active ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'}">${t.label}</button>`;
        }).join('')}
      </div>
      <div class="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500 tabular-nums">
        <span>N = <strong>${mcInt(m.numRuns)}</strong></span>
        <span>·</span>
        <span>Süre: <strong>${(m.elapsedMs / 1000).toFixed(2)} sn</strong></span>
        <span>·</span>
        <span>Hız: <strong>${mcInt(m.throughputPerSec)} sim/sn</strong></span>
        <span>·</span>
        <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/80">${m.modeUsed === 'fast' ? 'Hızlı TypedArray Çekirdek' : 'Tam Katman Çekirdek'}</span>
      </div>
    </div>
  `;
}

function renderMcTbmmTab(results) {
  const partySortBy = mcUiState.partySortBy === 'vote' ? 'vote' : 'seats';
  const allianceSortBy = mcUiState.allianceSortBy === 'vote' ? 'vote' : 'seats';
  const sortedPartiesRaw = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(results.parties, partySortBy, {
        getId: (p) => p.id,
        getSeats: (p) => p.seatStats?.mean || 0,
        getVal: (p) => p.voteStats?.mean || 0,
        isDiger: (p) => mcUiIsDiger(p),
      })
    : results.parties
        .slice()
        .sort((a, b) => mcUiDigerLastCmp(a, b) || (partySortBy === 'vote' ? ((b.voteStats.mean - a.voteStats.mean) || (b.seatStats.mean - a.seatStats.mean)) : ((b.seatStats.mean - a.seatStats.mean) || (b.voteStats.mean - a.voteStats.mean))));
  const natJlP2M = typeof mcBuildActiveJlP2M === 'function'
    ? mcBuildActiveJlP2M(results.parties, results.parties, results.jlMainByParty, false, results.provinces)
    : {};
  const sortedParties = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(sortedPartiesRaw, natJlP2M, {
        getId: (p) => p.id,
        getSeats: (p) => p.seatStats?.mean || 0,
        getVal: (p) => p.voteStats?.mean || 0,
        isDiger: (p) => mcUiIsDiger(p),
        sortBy: partySortBy,
      })
    : sortedPartiesRaw;
  const sortedAlliances = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(results.alliances, allianceSortBy, {
        getId: (a) => a.id,
        getSeats: (a) => a.seatStats?.mean || 0,
        getVal: (a) => a.voteStats?.mean || 0,
        isDiger: (a) => mcUiIsDiger(a),
      })
    : results.alliances.slice();

  const nonDigerParties = results.parties.filter((p) => !mcUiIsDiger(p));
  const topSeatLeader = (nonDigerParties.length > 0 ? nonDigerParties : results.parties)
    .slice()
    .sort((a, b) => b.firstSeatProb - a.firstSeatProb)[0];
  const anyMaj301 = results.parties.reduce((acc, p) => acc + p.maj301Prob, 0);

  // Histogram seçici için öğeler
  const histCandidates = results.presidential?.candidates || [];
  if (mcUiState.histKind === 'alliance' && results.alliances.length === 0) mcUiState.histKind = 'party';
  if (mcUiState.histKind === 'pres' && histCandidates.length === 0) mcUiState.histKind = 'party';
  const histList =
    mcUiState.histKind === 'alliance'
      ? results.alliances
      : mcUiState.histKind === 'pres'
        ? histCandidates
        : results.parties;
  if (mcUiState.histIdx >= histList.length) mcUiState.histIdx = 0;
  const histItem = histList[mcUiState.histIdx] || histList[0];
  const histMetric = mcUiState.histKind === 'pres' ? 'votes' : mcUiState.histMetric;
  const histData = histItem ? buildMcNationalHistogram(results, mcUiState.histKind, mcUiState.histIdx, histMetric) : { bins: [] };
  const histStats =
    mcUiState.histKind === 'pres'
      ? histItem?.r1VoteStats
      : histMetric === 'seats'
        ? histItem?.seatStats
        : histItem?.voteStats;
  const histMarkers = histStats
    ? [
        { label: 'P5', val: histStats.p5, text: histMetric === 'seats' ? Math.round(histStats.p5) : mcPct(histStats.p5) },
        { label: 'Medyan', val: histStats.p50, text: histMetric === 'seats' ? Math.round(histStats.p50) : mcPct(histStats.p50) },
        { label: 'Ort.', val: histStats.mean, text: histMetric === 'seats' ? mcNum(histStats.mean, 1) : mcPct(histStats.mean) },
        { label: 'P95', val: histStats.p95, text: histMetric === 'seats' ? Math.round(histStats.p95) : mcPct(histStats.p95) },
      ]
    : [];

  // Koalisyon hesaplayıcı
  const validCoalitionIndices = mcUiState.coalitionPartyIndices.filter((idx) => idx >= 0 && idx < results.parties.length);
  const coalStats = validCoalitionIndices.length > 0 ? computeMcCoalitionStats(results, validCoalitionIndices) : null;

  return `
    <div class="space-y-4">
      <!-- KPI Özeti -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">En Olası 1. Parti (Vekil)</div>
          <div class="mt-1 flex items-center gap-2">
            <span class="w-3 h-3 rounded-full shrink-0" style="background:${mcEsc(topSeatLeader?.color || '#64748b')}"></span>
            <span class="text-base font-black text-slate-900 truncate">${mcEsc(topSeatLeader?.short || topSeatLeader?.name || '—')}</span>
            <span class="text-sm font-extrabold text-indigo-700 tabular-nums">${mcProb(topSeatLeader?.firstSeatProb)}</span>
          </div>
          <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">Tek başına ≥301: ${mcProb(topSeatLeader?.maj301Prob)}</div>
        </div>

        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">Tek Parti Çoğunluğu Yok (&lt;301)</div>
          <div class="mt-1 text-xl font-black text-slate-900 tabular-nums">${mcProb(results.parliament.hungParliamentProb)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">Herhangi bir parti ≥301: ${mcProb(anyMaj301)}</div>
        </div>

        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">Mecliste Temsil Edilen Oy</div>
          <div class="mt-1 text-xl font-black text-slate-900 tabular-nums">${mcPct(results.parliament.representedVoteMean)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">Standart sapma: ±${mcNum(results.parliament.representedVoteSd, 2)} puan</div>
        </div>

        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">Baraj Durumu</div>
          <div class="mt-1 text-xl font-black text-slate-900 tabular-nums">${results.meta.thresholdEnabled ? `%${results.meta.thresholdPct}` : 'Barajsız'}</div>
          <div class="text-[11px] text-slate-500 mt-0.5 tabular-nums">Barajın devre dışı kaldığı: ${mcProb(results.parliament.thresholdIgnoredProb)}</div>
        </div>
      </div>

      <!-- Ulusal Parti Dağılım Tablosu -->
      <div class="ui-card p-4 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">Ülke Geneli Parti Oy &amp; Vekil İhtimalleri</h3>
            <p class="text-[11px] text-slate-500">P5–P95 aralığı sonuçların %90'ının düştüğü bandı gösterir. Vekil birinciliği olasılığı eşitlik dahil 1. olma sıklığıdır.</p>
          </div>
          ${renderMcSortSwitch(partySortBy, 'data-mc-party-sort', true)}
        </div>
        <div class="overflow-x-auto border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-xs text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-2.5 px-3">Parti</th>
                <th class="py-2.5 px-2 text-right">Hedef</th>
                <th data-mc-party-sort="vote" class="py-2.5 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${partySortBy === 'vote' ? 'text-slate-950' : ''}">Oy Ort ± SS${partySortBy === 'vote' ? ' ↓' : ''}</th>
                <th class="py-2.5 px-2 text-right">Oy Medyan (P5–P95)</th>
                <th data-mc-party-sort="seats" class="py-2.5 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${partySortBy === 'seats' ? 'text-slate-950' : ''}">Vekil Ort ± SS${partySortBy === 'seats' ? ' ↓' : ''}</th>
                <th class="py-2.5 px-2 text-right">Vekil Medyan (P5–P95)</th>
                <th class="py-2.5 px-2 text-center">Oy 1. %</th>
                <th class="py-2.5 px-2 text-center">Vekil 1. %</th>
                <th class="py-2.5 px-2 text-center">Baraj %</th>
                <th class="py-2.5 px-2 text-center">≥301</th>
                <th class="py-2.5 px-2 text-center">≥360</th>
                <th class="py-2.5 px-2 text-center">≥400</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${sortedParties.map((p) => `
                <tr class="hover:bg-slate-50/80">
                  <td class="py-2 px-3 font-bold text-slate-900 whitespace-nowrap">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${mcEsc(p.color)}"></span>
                      <span>${mcEsc(p.short || p.name)}</span>
                    </span>
                  </td>
                  <td class="py-2 px-2 text-right text-slate-500">${mcPct(p.targetPct)}</td>
                  <td class="py-2 px-2 text-right font-semibold text-slate-800">${mcPct(p.voteStats.mean)} <span class="text-slate-400 font-normal">±${mcNum(p.voteStats.sd, 1)}</span></td>
                  <td class="py-2 px-2 text-right text-slate-700 font-medium">${mcPct(p.voteStats.p50)} <span class="text-slate-400">(${p.voteStats.p5.toFixed(1)}–${p.voteStats.p95.toFixed(1)})</span></td>
                  <td class="py-2 px-2 text-right font-extrabold text-slate-900">${mcNum(p.seatStats.mean, 1)} <span class="text-slate-400 font-normal">±${mcNum(p.seatStats.sd, 1)}</span></td>
                  <td class="py-2 px-2 text-right font-semibold text-slate-800">${Math.round(p.seatStats.p50)} <span class="text-slate-400 font-normal">(${Math.round(p.seatStats.p5)}–${Math.round(p.seatStats.p95)})</span></td>
                  <td class="py-2 px-2 text-center"><span class="px-1.5 py-0.5 rounded border text-[11px] font-bold ${mcToneBadgeClass(p.firstVoteProb)}">${mcProb(p.firstVoteProb)}</span></td>
                  <td class="py-2 px-2 text-center"><span class="px-1.5 py-0.5 rounded border text-[11px] font-bold ${mcToneBadgeClass(p.firstSeatProb)}">${mcProb(p.firstSeatProb)}</span></td>
                  <td class="py-2 px-2 text-center font-semibold text-slate-700">${mcProb(p.passThresholdProb)}</td>
                  <td class="py-2 px-2 text-center font-semibold text-slate-700">${mcProb(p.maj301Prob)}</td>
                  <td class="py-2 px-2 text-center text-slate-600">${mcProb(p.maj360Prob)}</td>
                  <td class="py-2 px-2 text-center text-slate-600">${mcProb(p.maj400Prob)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${results.alliances.length > 0 ? `
        <div class="ui-card p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-900">İttifak Bazlı Olasılıklar</h3>
            ${renderMcSortSwitch(allianceSortBy, 'data-mc-alliance-sort', true)}
          </div>
          <div class="overflow-x-auto border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-xs text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-2 px-3">İttifak</th>
                  <th data-mc-alliance-sort="vote" class="py-2 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${allianceSortBy === 'vote' ? 'text-slate-950' : ''}">Oy Ort (P5–P95)${allianceSortBy === 'vote' ? ' ↓' : ''}</th>
                  <th data-mc-alliance-sort="seats" class="py-2 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${allianceSortBy === 'seats' ? 'text-slate-950' : ''}">Vekil Ort (P5–P95)${allianceSortBy === 'seats' ? ' ↓' : ''}</th>
                  <th class="py-2 px-2 text-center">1. İttifak %</th>
                  <th class="py-2 px-2 text-center">Baraj Geçme %</th>
                  <th class="py-2 px-2 text-center">≥301</th>
                  <th class="py-2 px-2 text-center">≥360</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${sortedAlliances.map((al) => `
                  <tr>
                    <td class="py-2 px-3 font-bold text-slate-900">
                      <span class="inline-flex items-center gap-1.5">
                        <span class="w-2.5 h-2.5 rounded-full" style="background:${mcEsc(al.color)}"></span>
                        <span>${mcEsc(al.name)}</span>
                      </span>
                    </td>
                    <td class="py-2 px-2 text-right">${mcPct(al.voteStats.mean)} <span class="text-slate-400">(${al.voteStats.p5.toFixed(1)}–${al.voteStats.p95.toFixed(1)})</span></td>
                    <td class="py-2 px-2 text-right font-bold">${mcNum(al.seatStats.mean, 1)} <span class="text-slate-400 font-normal">(${Math.round(al.seatStats.p5)}–${Math.round(al.seatStats.p95)})</span></td>
                    <td class="py-2 px-2 text-center"><span class="px-1.5 py-0.5 rounded border text-[11px] font-bold ${mcToneBadgeClass(al.firstSeatProb)}">${mcProb(al.firstSeatProb)}</span></td>
                    <td class="py-2 px-2 text-center font-semibold">${mcProb(al.passThresholdProb)}</td>
                    <td class="py-2 px-2 text-center font-semibold">${mcProb(al.maj301Prob)}</td>
                    <td class="py-2 px-2 text-center">${mcProb(al.maj360Prob)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <!-- Histogram Keşfi + Koalisyon Hesaplayıcı -->
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div class="ui-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-extrabold text-slate-900">Ulusal Dağılım Histogramı</h3>
            <div class="flex flex-wrap items-center gap-1.5">
              <select id="mcHistKindSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                <option value="party" ${mcUiState.histKind === 'party' ? 'selected' : ''}>Parti</option>
                ${results.alliances.length > 0 ? `<option value="alliance" ${mcUiState.histKind === 'alliance' ? 'selected' : ''}>İttifak</option>` : ''}
                ${histCandidates.length > 0 ? `<option value="pres" ${mcUiState.histKind === 'pres' ? 'selected' : ''}>CB Adayı (1. Tur)</option>` : ''}
              </select>
              <select id="mcHistItemSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                ${histList.map((it, idx) => `<option value="${idx}" ${idx === mcUiState.histIdx ? 'selected' : ''}>${mcEsc(it.short || it.name)}</option>`).join('')}
              </select>
              ${mcUiState.histKind !== 'pres' ? `
                <select id="mcHistMetricSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                  <option value="seats" ${mcUiState.histMetric === 'seats' ? 'selected' : ''}>Vekil Sayısı</option>
                  <option value="votes" ${mcUiState.histMetric === 'votes' ? 'selected' : ''}>Oy Oranı (%)</option>
                </select>
              ` : ''}
            </div>
          </div>
          ${renderMcHistogramSvg(histData, histItem?.color || '#4f46e5', histMarkers, 165)}
        </div>

        <div class="ui-card p-4 space-y-3">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">Koalisyon / Blok Çoğunluk Hesaplayıcı</h3>
            <p class="text-[11px] text-slate-500">Partileri seçerek birlikte meclis çoğunluğu (301), referandum (360) ve anayasa (400) olasılıklarını hesaplayın.</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${results.parties.filter((p) => !mcUiIsDiger(p)).map((p) => {
              const sel = validCoalitionIndices.includes(p.idx);
              return `<button type="button" data-mc-coal-party="${p.idx}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${sel ? 'bg-slate-900 text-white border-slate-900 shadow-xs' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90'}">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(p.color)}"></span>
                <span>${mcEsc(p.short || p.name)}</span>
              </button>`;
            }).join('')}
          </div>

          ${coalStats ? `
            <div class="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div class="ui-subcard p-2.5">
                <div class="text-[10.5px] font-bold text-slate-500">Salt Çoğunluk (≥301)</div>
                <div class="text-lg font-black text-emerald-700">${mcProb(coalStats.prob301)}</div>
              </div>
              <div class="ui-subcard p-2.5">
                <div class="text-[10.5px] font-bold text-slate-500">Referandum (≥360)</div>
                <div class="text-lg font-black text-indigo-700">${mcProb(coalStats.prob360)}</div>
              </div>
              <div class="ui-subcard p-2.5">
                <div class="text-[10.5px] font-bold text-slate-500">Doğrudan (≥400)</div>
                <div class="text-lg font-black text-slate-800">${mcProb(coalStats.prob400)}</div>
              </div>
            </div>
            ${renderMcHistogramSvg(coalStats.histogram, '#0f172a', [
              { label: 'Vekil P5', val: coalStats.seatP5, text: Math.round(coalStats.seatP5) },
              { label: 'Vekil Medyan', val: coalStats.seatP50, text: Math.round(coalStats.seatP50) },
              { label: 'Vekil P95', val: coalStats.seatP95, text: Math.round(coalStats.seatP95) },
              { label: 'Toplam Oy Medyan', val: coalStats.voteP50, text: mcPct(coalStats.voteP50) },
            ], 125)}
          ` : `<div class="text-xs text-slate-500 py-4 text-center">En az bir parti seçin.</div>`}
        </div>
      </div>
    </div>
  `;
}

function renderMcCbTab(results) {
  const pres = results.presidential;
  if (!pres) {
    return `<div class="ui-card p-6 text-center text-xs text-slate-500">Cumhurbaşkanlığı verisi hesaplanmadı.</div>`;
  }
  const cands = pres.candidates.slice().sort((a, b) => b.overallWinProb - a.overallWinProb);
  if (mcUiState.cbHistCandIdx >= pres.candidates.length) mcUiState.cbHistCandIdx = 0;
  const histCand = pres.candidates[mcUiState.cbHistCandIdx] || pres.candidates[0];
  const histRound = mcUiState.cbHistRound === 2 ? 2 : 1;
  const histKind = histRound === 2 ? 'presR2' : 'pres';
  const histData = histCand ? buildMcNationalHistogram(results, histKind, histCand.idx, 'votes') : { bins: [] };
  const histStats = histRound === 2 ? histCand?.r2VoteStats : histCand?.r1VoteStats;
  const histMarkers = histStats
    ? [
        { label: 'P5', val: histStats.p5, text: mcPct(histStats.p5) },
        { label: 'Medyan', val: histStats.p50, text: mcPct(histStats.p50) },
        { label: 'Ort.', val: histStats.mean, text: mcPct(histStats.mean) },
        { label: 'P95', val: histStats.p95, text: mcPct(histStats.p95) },
      ]
    : [];

  return `
    <div class="space-y-4">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">1. Turda Biten Seçimler</div>
          <div class="mt-1 text-xl font-black text-emerald-700 tabular-nums">${mcProb(pres.decidedInR1Prob)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">%50+1 oy alan aday çıkar</div>
        </div>
        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">2. Tura Kalan Seçimler</div>
          <div class="mt-1 text-xl font-black text-indigo-700 tabular-nums">${mcProb(pres.wentToR2Prob)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">En çok oy alan ilk 2 aday yarışır</div>
        </div>
        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">1. Tur Ort. Katılım</div>
          <div class="mt-1 text-xl font-black text-slate-900 tabular-nums">${pres.r1TurnoutMean !== null ? mcPct(pres.r1TurnoutMean) : 'Sabit'}</div>
        </div>
        <div class="ui-card p-3.5">
          <div class="text-[11px] font-bold text-slate-500">2. Tur Ort. Katılım</div>
          <div class="mt-1 text-xl font-black text-slate-900 tabular-nums">${pres.r2TurnoutMean !== null ? mcPct(pres.r2TurnoutMean) : 'Sabit'}</div>
        </div>
      </div>

      <div class="ui-card p-4 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">Cumhurbaşkanı Adayları Kazanma &amp; Oy Oranı İhtimalleri</h3>
            <p class="text-[11px] text-slate-500">Ülke geneli 1. tur ve finalist olunan senaryolardaki 2. tur oy dağılımları (Ort ± SS ve %90 güven bandı P5–P95).</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-mc-jump-cb-tab="provinces" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/90 transition">
              🗺️ 81 İl CB İstatistikleri
            </button>
            <button type="button" data-mc-jump-cb-tab="districts" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200/90 transition">
              🏘️ 973 İlçe CB İstatistikleri
            </button>
          </div>
        </div>
        <div class="overflow-x-auto border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-xs text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-2.5 px-3">Aday</th>
                <th class="py-2.5 px-2 text-center">Genel Kazanma %</th>
                <th class="py-2.5 px-2 text-center">1. Turda &gt;%50</th>
                <th class="py-2.5 px-2 text-center">1. Tur 1.liği %</th>
                <th class="py-2.5 px-2 text-center">2. Tura Kalma %</th>
                <th class="py-2.5 px-2 text-center">2. Tur Kazanma (Kalarsa)</th>
                <th class="py-2.5 px-2 text-right">1. Tur Oy Ort ± SS</th>
                <th class="py-2.5 px-2 text-right">1. Tur Medyan (P5–P95)</th>
                <th class="py-2.5 px-2 text-right">2. Tur Oy Ort (P5–P95)</th>
                <th class="py-2.5 px-2 text-right">Ort. İl 1.liği (1T / 2T)</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${cands.map((c) => `
                <tr class="hover:bg-slate-50/80">
                  <td class="py-2 px-3 font-bold text-slate-900 whitespace-nowrap">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2.5 h-2.5 rounded-full" style="background:${mcEsc(c.color)}"></span>
                      <span>${mcEsc(c.name)}</span>
                    </span>
                  </td>
                  <td class="py-2 px-2 text-center"><span class="px-2 py-0.5 rounded border text-[11px] font-extrabold ${mcToneBadgeClass(c.overallWinProb)}">${mcProb(c.overallWinProb)}</span></td>
                  <td class="py-2 px-2 text-center font-semibold text-slate-700">${mcProb(c.r1WinOver50Prob)}</td>
                  <td class="py-2 px-2 text-center text-slate-600">${mcProb(c.top1R1Prob)}</td>
                  <td class="py-2 px-2 text-center font-semibold text-indigo-700">${mcProb(c.advanceR2Prob)}</td>
                  <td class="py-2 px-2 text-center font-semibold text-slate-800">${mcProb(c.r2WinGivenAdvanceProb)}</td>
                  <td class="py-2 px-2 text-right">${mcPct(c.r1VoteStats.mean)} <span class="text-slate-400">±${mcNum(c.r1VoteStats.sd, 1)}</span></td>
                  <td class="py-2 px-2 text-right font-medium">${mcPct(c.r1VoteStats.p50)} <span class="text-slate-400">(${c.r1VoteStats.p5.toFixed(1)}–${c.r1VoteStats.p95.toFixed(1)})</span></td>
                  <td class="py-2 px-2 text-right font-medium">${c.r2VoteStats ? `${mcPct(c.r2VoteStats.mean)} <span class="text-slate-400">(${c.r2VoteStats.p5.toFixed(1)}–${c.r2VoteStats.p95.toFixed(1)})</span>` : '<span class="text-slate-400">—</span>'}</td>
                  <td class="py-2 px-2 text-right text-slate-600">${mcNum(c.r1ProvWinMean, 1)} / ${mcNum(c.r2ProvWinMean, 1)} il</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Ulusal CB Oy Oranı Dağılım Histogramı + 2. Tur Eşleşme Matrisi -->
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div class="ui-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Ülke Geneli CB Oy Oranı Dağılım Histogramı</h3>
              <p class="text-[11px] text-slate-500">${histRound === 2 ? 'Adayın 2. tura kaldığı simülasyonlardaki Türkiye geneli oy oranı dağılımı.' : 'Adayın 1. turdaki Türkiye geneli oy oranı dağılımı.'}</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <div class="ui-segmented inline-flex text-xs font-bold">
                <button type="button" data-mc-cb-hist-round="1" class="px-2.5 py-1 rounded-[7px] ${histRound === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
                <button type="button" data-mc-cb-hist-round="2" class="px-2.5 py-1 rounded-[7px] ${histRound === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
              </div>
              <select id="mcCbHistCandSel" class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                ${pres.candidates.map((c) => `<option value="${c.idx}" ${c.idx === mcUiState.cbHistCandIdx ? 'selected' : ''}>${mcEsc(c.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          ${histData.bins.length > 0
            ? renderMcHistogramSvg(histData, histCand?.color || '#4f46e5', histMarkers, 165)
            : `<div class="text-xs text-slate-500 py-8 text-center bg-slate-50/80 border border-slate-200/80 rounded-lg">Seçili aday hiçbir simülasyonda 2. tura kalmadı.</div>`
          }
        </div>

        <div class="ui-card p-4 space-y-2.5">
          <h3 class="text-sm font-extrabold text-slate-900">2. Tur Eşleşme Matrisi (İlk 2 Finalist Olasılıkları)</h3>
          <div class="overflow-x-auto border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-xs text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-2 px-3">Eşleşme (A vs B)</th>
                  <th class="py-2 px-2 text-center">Sıklık %</th>
                  <th class="py-2 px-2 text-center">2T Gereken</th>
                  <th class="py-2 px-2 text-center">A Kazanır</th>
                  <th class="py-2 px-2 text-center">B Kazanır</th>
                  <th class="py-2 px-2 text-right">2T Oy Ort</th>
                  <th class="py-2 px-2 text-right">A (P5–P95)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${pres.matchups.map((m) => {
                  const cA = pres.candidates[m.candAIdx];
                  const cB = pres.candidates[m.candBIdx];
                  return `
                    <tr>
                      <td class="py-2 px-3 font-bold text-slate-900 whitespace-nowrap">
                        <span class="inline-flex items-center gap-1">
                          <span class="w-2 h-2 rounded-full" style="background:${mcEsc(cA?.color)}"></span>
                          <span>${mcEsc(cA?.name)}</span>
                          <span class="text-slate-400 font-normal px-0.5">vs</span>
                          <span class="w-2 h-2 rounded-full" style="background:${mcEsc(cB?.color)}"></span>
                          <span>${mcEsc(cB?.name)}</span>
                        </span>
                      </td>
                      <td class="py-2 px-2 text-center font-bold">${mcProb(m.occurrenceProb)}</td>
                      <td class="py-2 px-2 text-center text-slate-600">${mcProb(m.neededR2Prob)}</td>
                      <td class="py-2 px-2 text-center font-extrabold text-emerald-700">${mcProb(m.aWinProb)}</td>
                      <td class="py-2 px-2 text-center font-extrabold text-indigo-700">${mcProb(m.bWinProb)}</td>
                      <td class="py-2 px-2 text-right font-semibold">${mcPct(m.aMeanVote)} – ${mcPct(m.bMeanVote)}</td>
                      <td class="py-2 px-2 text-right text-slate-600">${m.aP5.toFixed(1)}–${m.aP95.toFixed(1)}%</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderMcProvincesTab(results) {
  const hasPres = Boolean(results.presidential);
  const isCb = hasPres && mcUiState.electionFocus === 'cb';
  const cbRound = mcUiState.cbRound === 2 ? 2 : 1;
  const isConst = !isCb && mcUiState.regionScope === 'constituency';
  const list = isConst ? results.constituencies : results.provinces;
  if (mcUiState.selectedRegionIdx !== null && (mcUiState.selectedRegionIdx < 0 || mcUiState.selectedRegionIdx >= list.length)) {
    mcUiState.selectedRegionIdx = null;
  }

  const isAllView = !isCb && mcUiState.entityViewMode === 'alliance' && Array.isArray(results.blocks) && results.blocks.length > 0;
  const q = mcUiState.regionSearch.trim().toLocaleLowerCase('tr-TR');
  const compIndices = isCb
    ? (cbRound === 2 ? results.presidential.competitiveProvincesR2 : results.presidential.competitiveProvincesR1)
    : (isAllView && Array.isArray(results.competitiveProvincesAlliance) ? results.competitiveProvincesAlliance : results.competitiveProvinces);
  const compSet = new Set(compIndices || []);
  const filtered = list.filter((item) => {
    if (mcUiState.regionFilter === 'competitive') {
      const pIdx = isConst ? results.provinces.findIndex((x) => x.id === item.provId) : item.idx;
      if (!compSet.has(pIdx)) return false;
    } else if (mcUiState.regionFilter !== 'all' && !isConst) {
      if (item.region !== mcUiState.regionFilter) return false;
    }
    if (q) {
      const hay = `${item.plate} ${item.name} ${item.shortName || ''}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sel = mcUiState.selectedRegionIdx !== null ? (list[mcUiState.selectedRegionIdx] || null) : null;
  const electionSwitcherHtml = hasPres ? `
    <div class="ui-segmented inline-flex text-xs font-bold">
      <button type="button" data-mc-election-focus="mv" class="px-3 py-1 rounded-[7px] ${!isCb ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🏛️ Milletvekili (MV)</button>
      <button type="button" data-mc-election-focus="cb" class="px-3 py-1 rounded-[7px] ${isCb ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🗳️ Cumhurbaşkanlığı (CB)</button>
    </div>
    ${isCb ? `
      <div class="ui-segmented inline-flex text-xs font-bold">
        <button type="button" data-mc-cb-round="1" class="px-2.5 py-1 rounded-[7px] ${cbRound === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
        <button type="button" data-mc-cb-round="2" class="px-2.5 py-1 rounded-[7px] ${cbRound === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
      </div>
    ` : ''}
  ` : '';

  if (isCb) {
    const pres = results.presidential;
    return `
      <div class="space-y-4">
        <div class="ui-card p-3.5 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-extrabold text-slate-900 uppercase tracking-wide">En Çekişmeli 25 İl · CB ${cbRound}. Tur (Beklenen Fark)</h3>
            <span class="text-[11px] text-slate-500">Tıklayarak haritada ilin ilçelerini ve sağdaki CB dağılım detaylarını açın</span>
          </div>
          <div class="flex gap-2 overflow-x-auto pb-1 custom-scroll">
            ${(compIndices || []).map((pIdx) => {
              const pr = results.provinces[pIdx];
              const pp = pres.provPres[pIdx];
              const topIdx = cbRound === 2 ? pp.r2TopWinnerIdx : pp.r1TopWinnerIdx;
              const topCand = pres.candidates[topIdx];
              const topProb = cbRound === 2 ? pp.r2FirstProb[topIdx] : pp.r1FirstProb[topIdx];
              const margin = cbRound === 2 ? pp.r2ExpectedMargin : pp.r1ExpectedMargin;
              const topSt = (cbRound === 2 ? pp.r2VoteStats?.[topIdx] : pp.r1VoteStats?.[topIdx]);
              return `<button type="button" data-mc-pick-prov="${pr.idx}" class="shrink-0 text-left px-2.5 py-2 rounded-lg border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-indigo-300 transition min-w-[155px]">
                <div class="text-xs font-extrabold text-slate-900">${pr.plate} ${mcEsc(pr.name)}</div>
                <div class="text-[11px] font-bold flex items-center gap-1 mt-0.5">
                  <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topCand?.color)}"></span>
                  <span class="truncate">${mcEsc(topCand?.name)}</span>
                  <span class="text-indigo-700 shrink-0">${mcProb(topProb)}</span>
                </div>
                <div class="text-[10px] text-slate-500 tabular-nums">Ort: ${topSt ? mcPct(topSt.mean) : '—'} · Fark: ${mcNum(margin, 1)}p</div>
              </button>`;
            }).join('')}
          </div>
        </div>

        <div class="ui-card p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              ${electionSwitcherHtml}
              <span class="text-[11px] text-slate-500 hidden sm:inline">Satıra tıklayın → haritada ilin CB detayları açılır</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <input id="mcRegionSearchInput" type="text" value="${mcEsc(mcUiState.regionSearch)}" placeholder="İl ara..." class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs w-40 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
              <select id="mcRegionFilterSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
                <option value="all" ${mcUiState.regionFilter === 'all' ? 'selected' : ''}>Tümü (${list.length})</option>
                <option value="competitive" ${mcUiState.regionFilter === 'competitive' ? 'selected' : ''}>En Çekişmeli 25 İl</option>
                ${['Marmara', 'Ege', 'İç Anadolu', 'Akdeniz', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'].map((r) => `<option value="${r}" ${mcUiState.regionFilter === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[540px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-xs text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-2 px-2.5">İl</th>
                  <th class="py-2 px-2">En Olası 1. (${cbRound}T)</th>
                  <th class="py-2 px-2 text-right">Ort. Fark</th>
                  ${pres.candidates.map((c) => `
                    <th class="py-2 px-2 text-right whitespace-nowrap">
                      <span class="inline-flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(c.color)}"></span>
                        <span>${mcEsc(c.name)}</span>
                      </span>
                    </th>
                  `).join('')}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${filtered.map((item) => {
                  const active = Boolean(sel && item.idx === sel.idx);
                  const pp = pres.provPres[item.idx];
                  const topIdx = cbRound === 2 ? pp.r2TopWinnerIdx : pp.r1TopWinnerIdx;
                  const topCand = pres.candidates[topIdx];
                  const topProb = cbRound === 2 ? pp.r2FirstProb[topIdx] : pp.r1FirstProb[topIdx];
                  const margin = cbRound === 2 ? pp.r2ExpectedMargin : pp.r1ExpectedMargin;
                  return `
                    <tr data-mc-region-row="${item.idx}" class="cursor-pointer transition ${active ? 'bg-indigo-50/80' : 'hover:bg-slate-50/90'}">
                      <td class="py-2 px-2.5 font-bold text-slate-900 whitespace-nowrap">${item.plate} ${mcEsc(item.name)}</td>
                      <td class="py-2 px-2 whitespace-nowrap">
                        <span class="inline-flex items-center gap-1 font-bold">
                          <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topCand?.color)}"></span>
                          <span>${mcEsc(topCand?.name)}</span>
                          <span class="text-indigo-700">${mcProb(topProb)}</span>
                        </span>
                      </td>
                      <td class="py-2 px-2 text-right text-slate-700">${mcNum(margin, 1)}p</td>
                      ${pres.candidates.map((c, cIdx) => {
                        const st = cbRound === 2 ? pp.r2VoteStats?.[cIdx] : pp.r1VoteStats?.[cIdx];
                        if (!st) return `<td class="py-2 px-2 text-right text-slate-400">—</td>`;
                        return `<td class="py-2 px-2 text-right whitespace-nowrap">
                          <div class="font-bold text-slate-900">${mcPct(st.mean)} <span class="text-[10px] font-normal text-slate-400">±${mcNum(st.sd, 1)}</span></div>
                          <div class="text-[10px] text-slate-500">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</div>
                        </td>`;
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  const mvCompProvs = isAllView && Array.isArray(results.competitiveProvincesAlliance)
    ? results.competitiveProvincesAlliance
    : results.competitiveProvinces;

  return `
    <div class="space-y-4">
      <!-- En Çekişmeli 25 İl Hızlı Kartları -->
      <div class="ui-card p-3.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-900 uppercase tracking-wide">En Çekişmeli 25 İl (Beklenen 1.–2. ${isAllView ? 'İttifak' : 'Parti'} Farkına Göre)</h3>
          <span class="text-[11px] text-slate-500">Tıklayarak haritada ilin ilçelerini ve sağdaki detay istatistiklerini açın</span>
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1 custom-scroll">
          ${mvCompProvs.map((pIdx) => {
            const pr = results.provinces[pIdx];
            const ev = getMcEntityViewForItem(results, pr, 'province');
            const topP = ev.entities[ev.topWinnerIdx];
            const topTip = getMcEntityTooltip(results, topP);
            return `<button type="button" data-mc-pick-prov="${pr.idx}" title="${mcEsc(topTip)}" class="shrink-0 text-left px-2.5 py-2 rounded-lg border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-indigo-300 transition min-w-[140px]">
              <div class="text-xs font-extrabold text-slate-900">${pr.plate} ${mcEsc(pr.name)}</div>
              <div class="text-[11px] font-bold flex items-center gap-1 mt-0.5">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topP?.color)}"></span>
                <span class="truncate">${mcEsc(topP?.short)}</span>
                <span class="text-indigo-700">${mcProb(ev.firstVoteProb[ev.topWinnerIdx])}</span>
              </div>
              <div class="text-[10px] text-slate-500 tabular-nums">Fark: ${mcNum(ev.expectedMargin, 1)}p · Değişim: ${mcProb(ev.flipProb)}</div>
            </button>`;
          }).join('')}
        </div>
      </div>

      <div class="ui-card p-3.5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            ${electionSwitcherHtml}
            <div class="ui-segmented inline-flex text-xs font-bold">
              <button type="button" data-mc-scope="province" class="px-3 py-1 rounded-[7px] ${!isConst ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">81 İl</button>
              <button type="button" data-mc-scope="constituency" class="px-3 py-1 rounded-[7px] ${isConst ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">87 Seçim Çevresi</button>
            </div>
            ${renderMcEntityViewSwitch(false)}
            <span class="text-[11px] text-slate-500 hidden sm:inline">Satıra tıklayın → haritada ilin ilçeleri ve yanında istatistikleri açılır</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <input id="mcRegionSearchInput" type="text" value="${mcEsc(mcUiState.regionSearch)}" placeholder="İl veya çevre ara..." class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs w-40 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
            <select id="mcRegionFilterSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white">
              <option value="all" ${mcUiState.regionFilter === 'all' ? 'selected' : ''}>Tümü (${list.length})</option>
              <option value="competitive" ${mcUiState.regionFilter === 'competitive' ? 'selected' : ''}>En Çekişmeli 25 İl</option>
              ${!isConst ? ['Marmara', 'Ege', 'İç Anadolu', 'Akdeniz', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'].map((r) => `<option value="${r}" ${mcUiState.regionFilter === r ? 'selected' : ''}>${r}</option>`).join('') : ''}
            </select>
          </div>
        </div>

        <div class="overflow-x-auto max-h-[540px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-xs text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-2 px-2.5">${isConst ? 'Seçim Çevresi' : 'İl'}</th>
                <th class="py-2 px-1.5 text-center">MV</th>
                <th class="py-2 px-2">En Olası 1. ${isAllView ? 'İttifak' : 'Parti'}</th>
                ${!isConst ? '<th class="py-2 px-2 text-center">El Değiş. %</th>' : ''}
                <th class="py-2 px-2 text-right">Ort. Fark</th>
                <th class="py-2 px-2.5">Vekil Çıkarma ≥1 İhtimalleri</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${filtered.map((item) => {
                const active = Boolean(sel && item.idx === sel.idx);
                const ev = getMcEntityViewForItem(results, item, isConst ? 'constituency' : 'province');
                const topP = ev.entities[ev.topWinnerIdx];
                const topProb = ev.firstVoteProb[ev.topWinnerIdx];
                const topTip = getMcEntityTooltip(results, topP);
                const itemJlP2M = !isAllView && typeof mcBuildActiveJlP2M === 'function'
                  ? mcBuildActiveJlP2M(ev.entities, ev.stats, item.jlMainByParty, true)
                  : {};
                const seatChipsRaw = ev.stats
                  .map((st, eIdx) => ({ p: ev.entities[eIdx], pr: st?.probAtLeast1 || 0, sm: st?.seatMean || 0, vm: st?.voteStats?.mean || 0 }))
                  .filter((x) => x.p && !mcUiIsDiger(x.p) && x.pr >= 1)
                  .sort((a, b) => b.pr - a.pr);
                const seatChipsOrdered = typeof orderItemsWithJointListPartners === 'function' && !isAllView
                  ? orderItemsWithJointListPartners(seatChipsRaw, itemJlP2M, {
                      getId: (x) => x.p.id,
                      getSeats: (x) => x.sm,
                      getVal: (x) => x.vm,
                      isDiger: (x) => mcUiIsDiger(x.p),
                    })
                  : seatChipsRaw;
                const seatChips = typeof slicePreservingJointListPartners === 'function' && !isAllView
                  ? slicePreservingJointListPartners(seatChipsOrdered, 5, itemJlP2M, (x) => x.p.id)
                  : seatChipsOrdered.slice(0, 5);
                return `
                  <tr data-mc-region-row="${item.idx}" class="cursor-pointer transition ${active ? 'bg-indigo-50/80' : 'hover:bg-slate-50/90'}">
                    <td class="py-2 px-2.5 font-bold text-slate-900 whitespace-nowrap">${item.plate} ${mcEsc(item.name)}</td>
                    <td class="py-2 px-1.5 text-center font-semibold text-slate-600">${item.mv}</td>
                    <td class="py-2 px-2 whitespace-nowrap" title="${mcEsc(topTip)}">
                      <span class="inline-flex items-center gap-1 font-bold">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topP?.color)}"></span>
                        <span>${mcEsc(topP?.short)}</span>
                        <span class="text-indigo-700">${mcProb(topProb)}</span>
                      </span>
                    </td>
                    ${!isConst ? `<td class="py-2 px-2 text-center font-semibold ${ev.flipProb >= 20 ? 'text-amber-700' : 'text-slate-600'}">${mcProb(ev.flipProb)}</td>` : ''}
                    <td class="py-2 px-2 text-right text-slate-700">${mcNum(ev.expectedMargin, 1)}p</td>
                    <td class="py-2 px-2.5">
                      <div class="flex flex-wrap gap-1">
                        ${seatChips.map((sc) => `<span title="${mcEsc(getMcEntityTooltip(results, sc.p))}" class="px-1.5 py-0.5 rounded bg-white border border-slate-200/80 text-[10px] font-bold"><span style="color:${mcEsc(sc.p.color)}">${mcEsc(sc.p.short)}</span> ${mcProb(sc.pr)}</span>`).join('')}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderMcDistrictsTab(results) {
  if (!results.districts || results.districts.length === 0) {
    return `
      <div class="ui-card p-6 text-center text-xs text-slate-600">
        İlçe verisi oluşturmak için yukarıdan yeni bir simülasyon başlatın.
      </div>
    `;
  }

  const hasPres = Boolean(results.presidential);
  const isCb = hasPres && mcUiState.electionFocus === 'cb';
  const cbRound = mcUiState.cbRound === 2 ? 2 : 1;
  const isAllView = !isCb && mcUiState.entityViewMode === 'alliance' && Array.isArray(results.blocks) && results.blocks.length > 0;
  const list = results.districts;
  if (mcUiState.selectedDistrictIdx !== null && (mcUiState.selectedDistrictIdx < 0 || mcUiState.selectedDistrictIdx >= list.length)) {
    mcUiState.selectedDistrictIdx = null;
  }
  const q = mcUiState.distSearch.trim().toLocaleLowerCase('tr-TR');
  const compIndices = isCb
    ? (cbRound === 2 ? results.presidential.competitiveDistrictsR2 : results.presidential.competitiveDistrictsR1)
    : (isAllView && Array.isArray(results.competitiveDistrictsAlliance) ? results.competitiveDistrictsAlliance : results.competitiveDistricts);
  const compSet = new Set(compIndices || []);
  const filtered = list.filter((d) => {
    if (mcUiState.distProvFilter === 'competitive') {
      if (!compSet.has(d.globalIdx)) return false;
    } else if (mcUiState.distProvFilter !== 'all') {
      if (String(d.provIdx) !== String(mcUiState.distProvFilter)) return false;
    }
    if (q) {
      const hay = `${d.name} ${d.provName} ${d.plate}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sel = mcUiState.selectedDistrictIdx !== null ? (list[mcUiState.selectedDistrictIdx] || null) : null;
  const electionSwitcherHtml = hasPres ? `
    <div class="ui-segmented inline-flex text-xs font-bold">
      <button type="button" data-mc-election-focus="mv" class="px-3 py-1 rounded-[7px] ${!isCb ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🏛️ Milletvekili (MV)</button>
      <button type="button" data-mc-election-focus="cb" class="px-3 py-1 rounded-[7px] ${isCb ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">🗳️ Cumhurbaşkanlığı (CB)</button>
    </div>
    ${isCb ? `
      <div class="ui-segmented inline-flex text-xs font-bold">
        <button type="button" data-mc-cb-round="1" class="px-2.5 py-1 rounded-[7px] ${cbRound === 1 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">1. Tur</button>
        <button type="button" data-mc-cb-round="2" class="px-2.5 py-1 rounded-[7px] ${cbRound === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">2. Tur</button>
      </div>
    ` : ''}
  ` : '';

  if (isCb) {
    const pres = results.presidential;
    return `
      <div class="space-y-4">
        <div class="ui-card p-3.5 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-extrabold text-slate-900 uppercase tracking-wide">En Çekişmeli 25 İlçe · CB ${cbRound}. Tur (973 İlçe Arasından)</h3>
            <span class="text-[11px] text-slate-500">Tıklayarak harita yanındaki panelde ilçenin CB oy dağılımını inceleyin</span>
          </div>
          <div class="flex gap-2 overflow-x-auto pb-1 custom-scroll">
            ${(compIndices || []).map((gIdx) => {
              const d = list[gIdx];
              const topIdx = cbRound === 2 ? (d.presR2TopWinnerIdx ?? 0) : (d.presR1TopWinnerIdx ?? 0);
              const topCand = pres.candidates[topIdx];
              const topProb = cbRound === 2 ? d.presR2FirstProb?.[topIdx] : d.presR1FirstProb?.[topIdx];
              const margin = cbRound === 2 ? d.presR2ExpectedMargin : d.presR1ExpectedMargin;
              const topSt = cbRound === 2 ? d.presR2VoteStats?.[topIdx] : d.presR1VoteStats?.[topIdx];
              return `<button type="button" data-mc-pick-dist="${d.globalIdx}" class="shrink-0 text-left px-2.5 py-2 rounded-lg border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-indigo-300 transition min-w-[158px]">
                <div class="text-xs font-extrabold text-slate-900 truncate">${mcEsc(d.name)}</div>
                <div class="text-[10.5px] text-slate-500 truncate">${d.plate} ${mcEsc(d.provName)}</div>
                <div class="text-[11px] font-bold flex items-center gap-1 mt-0.5">
                  <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topCand?.color)}"></span>
                  <span class="truncate">${mcEsc(topCand?.name)}</span>
                  <span class="text-indigo-700 shrink-0">${mcProb(topProb)}</span>
                </div>
                <div class="text-[10px] text-slate-500 tabular-nums">Ort: ${topSt ? mcPct(topSt.mean) : '—'} · Fark: ${mcNum(margin, 1)}p</div>
              </button>`;
            }).join('')}
          </div>
        </div>

        <div class="ui-card p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              ${electionSwitcherHtml}
              <span class="text-xs font-extrabold text-slate-900">${filtered.length} İlçe</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <input id="mcDistSearchInput" type="text" value="${mcEsc(mcUiState.distSearch)}" placeholder="İlçe veya il ara..." class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs w-40 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
              <select id="mcDistProvSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white w-full sm:w-auto max-w-full sm:max-w-[180px]">
                <option value="all" ${mcUiState.distProvFilter === 'all' ? 'selected' : ''}>Tüm İller (973 İlçe)</option>
                <option value="competitive" ${mcUiState.distProvFilter === 'competitive' ? 'selected' : ''}>En Çekişmeli 25 İlçe</option>
                ${results.provinces.map((p) => `<option value="${p.idx}" ${String(mcUiState.distProvFilter) === String(p.idx) ? 'selected' : ''}>${p.plate} ${mcEsc(p.name)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[540px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
            <table class="w-full text-xs text-left border-collapse tabular-nums">
              <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
                <tr>
                  <th class="py-2 px-2.5">İlçe / İl</th>
                  <th class="py-2 px-2">En Olası 1. (${cbRound}T)</th>
                  <th class="py-2 px-2 text-right">Ort. Fark</th>
                  ${pres.candidates.map((c) => `
                    <th class="py-2 px-2 text-right whitespace-nowrap">
                      <span class="inline-flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(c.color)}"></span>
                        <span>${mcEsc(c.name)}</span>
                      </span>
                    </th>
                  `).join('')}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${filtered.slice(0, 300).map((d) => {
                  const active = Boolean(sel && d.globalIdx === sel.globalIdx);
                  const topIdx = cbRound === 2 ? (d.presR2TopWinnerIdx ?? 0) : (d.presR1TopWinnerIdx ?? 0);
                  const topCand = pres.candidates[topIdx];
                  const topProb = cbRound === 2 ? d.presR2FirstProb?.[topIdx] : d.presR1FirstProb?.[topIdx];
                  const margin = cbRound === 2 ? d.presR2ExpectedMargin : d.presR1ExpectedMargin;
                  return `
                    <tr data-mc-dist-row="${d.globalIdx}" class="cursor-pointer transition ${active ? 'bg-indigo-50/80' : 'hover:bg-slate-50/90'}">
                      <td class="py-2 px-2.5">
                        <div class="font-bold text-slate-900">${mcEsc(d.name)}</div>
                        <div class="text-[10px] text-slate-500">${d.plate} ${mcEsc(d.provName)}</div>
                      </td>
                      <td class="py-2 px-2 whitespace-nowrap">
                        <span class="inline-flex items-center gap-1 font-bold">
                          <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topCand?.color)}"></span>
                          <span>${mcEsc(topCand?.name)}</span>
                          <span class="text-indigo-700">${mcProb(topProb)}</span>
                        </span>
                      </td>
                      <td class="py-2 px-2 text-right">${mcNum(margin, 1)}p</td>
                      ${pres.candidates.map((c, cIdx) => {
                        const st = cbRound === 2 ? d.presR2VoteStats?.[cIdx] : d.presR1VoteStats?.[cIdx];
                        if (!st) return `<td class="py-2 px-2 text-right text-slate-400">—</td>`;
                        return `<td class="py-2 px-2 text-right whitespace-nowrap">
                          <div class="font-bold text-slate-900">${mcPct(st.mean)} <span class="text-[10px] font-normal text-slate-400">±${mcNum(st.sd, 1)}</span></div>
                          <div class="text-[10px] text-slate-500">(${st.p5.toFixed(1)}–${st.p95.toFixed(1)})</div>
                        </td>`;
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
            ${filtered.length > 300 ? `<div class="p-2 text-center text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">Performans için ilk 300 ilçe gösteriliyor; görmek istediğiniz ili veya ilçeyi filtreleyin.</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  const mvCompDists = isAllView && Array.isArray(results.competitiveDistrictsAlliance)
    ? results.competitiveDistrictsAlliance
    : results.competitiveDistricts;

  return `
    <div class="space-y-4">
      <div class="ui-card p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-900 uppercase tracking-wide">En Çekişmeli 25 İlçe (973 İlçe Arasından)</h3>
          <span class="text-[11px] text-slate-500">Tıklayarak harita yanındaki panelde ilçe detaylarını inceleyin</span>
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1 custom-scroll">
          ${mvCompDists.map((gIdx) => {
            const d = list[gIdx];
            const ev = getMcEntityViewForItem(results, d, 'district');
            const topP = ev.entities[ev.topWinnerIdx];
            const topTip = getMcEntityTooltip(results, topP);
            return `<button type="button" data-mc-pick-dist="${d.globalIdx}" title="${mcEsc(topTip)}" class="shrink-0 text-left px-2.5 py-2 rounded-lg border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-indigo-300 transition min-w-[150px]">
              <div class="text-xs font-extrabold text-slate-900 truncate">${mcEsc(d.name)}</div>
              <div class="text-[10.5px] text-slate-500 truncate">${d.plate} ${mcEsc(d.provName)}</div>
              <div class="text-[11px] font-bold flex items-center gap-1 mt-0.5">
                <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topP?.color)}"></span>
                <span class="truncate">${mcEsc(topP?.short)}</span>
                <span class="text-indigo-700">${mcProb(ev.firstVoteProb[ev.topWinnerIdx])}</span>
              </div>
              <div class="text-[10px] text-slate-500 tabular-nums">Fark: ${mcNum(ev.expectedMargin, 1)}p · Değişim: ${mcProb(ev.flipProb)}</div>
            </button>`;
          }).join('')}
        </div>
      </div>

      <div class="ui-card p-3.5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            ${electionSwitcherHtml}
            ${renderMcEntityViewSwitch(false)}
            <span class="text-xs font-extrabold text-slate-900">${filtered.length} İlçe Listeleniyor</span>
            <span class="text-[11px] text-slate-500 hidden sm:inline">Satıra tıklayın → harita yanındaki panelde açılır</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <input id="mcDistSearchInput" type="text" value="${mcEsc(mcUiState.distSearch)}" placeholder="İlçe veya il ara..." class="px-2.5 py-1 rounded-lg border border-slate-200/90 text-xs w-40 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
            <select id="mcDistProvSel" class="px-2 py-1 rounded-lg border border-slate-200/90 text-xs font-semibold bg-white w-full sm:w-auto max-w-full sm:max-w-[180px]">
              <option value="all" ${mcUiState.distProvFilter === 'all' ? 'selected' : ''}>Tüm İller (973 İlçe)</option>
              <option value="competitive" ${mcUiState.distProvFilter === 'competitive' ? 'selected' : ''}>En Çekişmeli 25 İlçe</option>
              ${results.provinces.map((p) => `<option value="${p.idx}" ${String(mcUiState.distProvFilter) === String(p.idx) ? 'selected' : ''}>${p.plate} ${mcEsc(p.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="overflow-x-auto max-h-[540px] overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
          <table class="w-full text-xs text-left border-collapse tabular-nums">
            <thead class="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase">
              <tr>
                <th class="py-2 px-2.5">İlçe / İl</th>
                <th class="py-2 px-2">2023</th>
                <th class="py-2 px-2">En Olası 1. ${isAllView ? 'İttifak' : 'Parti'} (MV)</th>
                <th class="py-2 px-2 text-center">Değişim %</th>
                <th class="py-2 px-2 text-right">Ort. Fark</th>
                ${results.presidential ? '<th class="py-2 px-2">CB 1T / 2T Lideri</th>' : ''}
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${filtered.slice(0, 300).map((d) => {
                const active = Boolean(sel && d.globalIdx === sel.globalIdx);
                const ev = getMcEntityViewForItem(results, d, 'district');
                const p23 = ev.entities[ev.win2023Idx];
                const topP = ev.entities[ev.topWinnerIdx];
                const topTip = getMcEntityTooltip(results, topP);
                let cbText = '—';
                if (results.presidential && d.presR1FirstProb) {
                  let b1 = 0; let b2 = 0;
                  for (let c = 1; c < d.presR1FirstProb.length; c++) {
                    if (d.presR1FirstProb[c] > d.presR1FirstProb[b1]) b1 = c;
                    if (d.presR2FirstProb[c] > d.presR2FirstProb[b2]) b2 = c;
                  }
                  const c1 = results.presidential.candidates[b1];
                  const c2 = results.presidential.candidates[b2];
                  cbText = `${c1?.name?.split(' ').pop() || ''} ${mcProb(d.presR1FirstProb[b1])} · ${c2?.name?.split(' ').pop() || ''} ${mcProb(d.presR2FirstProb[b2])}`;
                }
                return `
                  <tr data-mc-dist-row="${d.globalIdx}" class="cursor-pointer transition ${active ? 'bg-indigo-50/80' : 'hover:bg-slate-50/90'}">
                    <td class="py-2 px-2.5">
                      <div class="font-bold text-slate-900">${mcEsc(d.name)}</div>
                      <div class="text-[10px] text-slate-500">${d.plate} ${mcEsc(d.provName)}</div>
                    </td>
                    <td class="py-2 px-2 font-semibold text-slate-600">${mcEsc(p23?.short || '—')}</td>
                    <td class="py-2 px-2 whitespace-nowrap" title="${mcEsc(topTip)}">
                      <span class="inline-flex items-center gap-1 font-bold">
                        <span class="w-2 h-2 rounded-full" style="background:${mcEsc(topP?.color)}"></span>
                        <span>${mcEsc(topP?.short)}</span>
                        <span class="text-indigo-700">${mcProb(ev.firstVoteProb[ev.topWinnerIdx])}</span>
                      </span>
                    </td>
                    <td class="py-2 px-2 text-center font-semibold ${ev.flipProb >= 20 ? 'text-amber-700' : 'text-slate-600'}">${mcProb(ev.flipProb)}</td>
                    <td class="py-2 px-2 text-right">${mcNum(ev.expectedMargin, 1)}p</td>
                    ${results.presidential ? `<td class="py-2 px-2 text-[11px] text-slate-700 whitespace-nowrap">${mcEsc(cbText)}</td>` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
          ${filtered.length > 300 ? `<div class="p-2 text-center text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">Performans için ilk 300 ilçe gösteriliyor; görmek istediğiniz ili veya ilçeyi filtreleyin.</div>` : ''}
        </div>
      </div>
    </div>
  `;
}

function ensureMcViewContainers(root) {
  let controls = document.getElementById('mcControlsSlot');
  let mapSlot = document.getElementById('mcMapSectionSlot');
  let body = document.getElementById('mcTabsBodySlot');
  if (!controls || !mapSlot || !body) {
    root.innerHTML = `
      <div id="mcControlsSlot" class="space-y-4"></div>
      <div id="mcTabsBodySlot" class="space-y-4"></div>
      <div id="mcMapSectionSlot" class="hidden"></div>
    `;
    controls = document.getElementById('mcControlsSlot');
    mapSlot = document.getElementById('mcMapSectionSlot');
    body = document.getElementById('mcTabsBodySlot');
  }
  return { controls, mapSlot, body };
}

function syncMcSlotOrder() {
  const root = document.getElementById('monteCarloView');
  if (!root) return;
  const { mapSlot, body } = ensureMcViewContainers(root);
  const mapFirst = mcUiState.activeTab === 'provinces' || mcUiState.activeTab === 'districts';
  if (mapFirst) {
    if (body.previousElementSibling !== mapSlot && typeof root.appendChild === 'function') {
      root.appendChild(body);
    }
  } else {
    if (body.nextElementSibling !== mapSlot && typeof root.insertBefore === 'function') {
      root.insertBefore(body, mapSlot);
    }
  }
}

function renderMcControlsOnly() {
  const root = document.getElementById('monteCarloView');
  if (!root) return;
  const { controls } = ensureMcViewContainers(root);
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  controls.innerHTML = renderMcControlsHeader(results) + (results ? renderMcSubTabs(results) : '');
  bindMonteCarloControlEvents(controls);
}

function renderMcTabsOnly() {
  const root = document.getElementById('monteCarloView');
  if (!root) return;
  const { body } = ensureMcViewContainers(root);
  syncMcSlotOrder();
  const results = MC_GLOBAL_RUN_STATE.lastResults;
  if (!results) {
    body.innerHTML = renderMcEmptyState();
    return;
  }
  let tabHtml = '';
  if (mcUiState.activeTab === 'cb' && results.presidential) tabHtml = renderMcCbTab(results);
  else if (mcUiState.activeTab === 'provinces') tabHtml = renderMcProvincesTab(results);
  else if (mcUiState.activeTab === 'districts') tabHtml = renderMcDistrictsTab(results);
  else tabHtml = renderMcTbmmTab(results);
  body.innerHTML = tabHtml;
  bindMonteCarloTabEvents(body);
}

function renderMonteCarloView() {
  const root = document.getElementById('monteCarloView');
  if (!root) return;
  ensureMcViewContainers(root);
  syncMcSlotOrder();
  renderMcControlsOnly();
  if (typeof updateMcMapPanel === 'function') updateMcMapPanel();
  renderMcTabsOnly();
}

async function startMonteCarloFromUi() {
  if (MC_GLOBAL_RUN_STATE.running) return;
  const numInputEl = document.getElementById('mcNumRunsInput');
  if (numInputEl) {
    mcUiState.numRuns = Math.max(100, Math.min(50000, Math.round(Number(numInputEl.value) || mcUiState.numRuns || 10000)));
  }
  const seedInputEl = document.getElementById('mcSeedInput');
  if (seedInputEl) {
    mcUiState.baseSeed = (Math.abs(Math.round(Number(seedInputEl.value) || mcUiState.baseSeed || 20230514)) || 1) >>> 0;
  }
  mcUiState.includeDistricts = true;

  const controller = new AbortController();
  mcUiState.abortController = controller;
  MC_GLOBAL_RUN_STATE.running = true;
  MC_GLOBAL_RUN_STATE.controller = controller;
  renderMonteCarloView();

  const progWrap = document.getElementById('mcProgressWrap');
  const progLabel = document.getElementById('mcProgressLabel');
  const progPct = document.getElementById('mcProgressPct');
  const progBar = document.getElementById('mcProgressBar');
  if (progWrap) progWrap.classList.remove('hidden');

  try {
    await runMonteCarloSimulation({
      numRuns: mcUiState.numRuns,
      baseSeed: mcUiState.baseSeed,
      includeDistricts: true,
      includePresidential: true,
      signal: controller.signal,
      onProgress: (done, total) => {
        const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
        if (progLabel) progLabel.textContent = `Çekiliş: ${done.toLocaleString('tr-TR')} / ${total.toLocaleString('tr-TR')}`;
        if (progPct) progPct.textContent = `%${pct.toFixed(0)}`;
        if (progBar) progBar.style.width = `${pct.toFixed(1)}%`;
      },
    });
  } catch (err) {
    if (err && err.name !== 'AbortError') {
      console.error('Monte Carlo hatası:', err);
      if (typeof showToast === 'function') showToast('Monte Carlo sırasında hata oluştu: ' + (err.message || err));
    }
  } finally {
    MC_GLOBAL_RUN_STATE.running = false;
    MC_GLOBAL_RUN_STATE.controller = null;
    mcUiState.abortController = null;
    renderMonteCarloView();
  }
}

function bindMonteCarloControlEvents(controls) {
  controls.querySelectorAll('[data-mc-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.numRuns = Number(btn.getAttribute('data-mc-preset')) || 10000;
      renderMcControlsOnly();
    });
  });

  const numInput = document.getElementById('mcNumRunsInput');
  if (numInput) {
    const syncNumRunsLabel = () => {
      const raw = Number(numInput.value);
      if (!Number.isFinite(raw) || raw <= 0) return;
      const v = Math.max(100, Math.min(50000, Math.round(raw)));
      mcUiState.numRuns = v;
      const runBtn = document.getElementById('mcRunBtn');
      if (runBtn) runBtn.textContent = `🎲 ${mcInt(v)} Simülasyon Başlat`;
      syncMcHeaderStatusInPlace();
    };
    numInput.addEventListener('input', syncNumRunsLabel);
    numInput.addEventListener('change', () => {
      const v = Math.max(100, Math.min(50000, Math.round(Number(numInput.value) || 10000)));
      mcUiState.numRuns = v;
      numInput.value = String(v);
      const runBtn = document.getElementById('mcRunBtn');
      if (runBtn) runBtn.textContent = `🎲 ${mcInt(v)} Simülasyon Başlat`;
      syncMcHeaderStatusInPlace();
    });
  }

  const seedInput = document.getElementById('mcSeedInput');
  if (seedInput) {
    const syncSeed = () => {
      const v = (Math.abs(Math.round(Number(seedInput.value) || 20230514)) || 1) >>> 0;
      mcUiState.baseSeed = v;
      syncMcHeaderStatusInPlace();
    };
    seedInput.addEventListener('input', syncSeed);
    seedInput.addEventListener('change', syncSeed);
  }

  document.getElementById('mcRandomSeedBtn')?.addEventListener('click', () => {
    mcUiState.baseSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    const seedEl = document.getElementById('mcSeedInput');
    if (seedEl) seedEl.value = String(mcUiState.baseSeed);
    syncMcHeaderStatusInPlace();
  });

  document.getElementById('mcUncertaintyNationalSlider')?.addEventListener('input', (e) => {
    state.mcUncertaintyNational = Math.max(0, Math.min(100, Number(e.target.value) || 0));
    syncMcHeaderStatusInPlace();
  });
  document.getElementById('mcUncertaintyProvinceSlider')?.addEventListener('input', (e) => {
    state.mcUncertaintyProvince = Math.max(0, Math.min(100, Number(e.target.value) || 0));
    syncMcHeaderStatusInPlace();
  });
  document.getElementById('mcUncertaintyDistrictSlider')?.addEventListener('input', (e) => {
    state.mcUncertaintyDistrict = Math.max(0, Math.min(100, Number(e.target.value) || 0));
    syncMcHeaderStatusInPlace();
  });
  document.getElementById('mcIpfToggle')?.addEventListener('change', (e) => {
    state.mcIpfEnabled = Boolean(e.target.checked);
    syncMcHeaderStatusInPlace();
  });
  document.getElementById('mcResetUncertaintyBtn')?.addEventListener('click', () => {
    state.mcUncertaintyNational = 0;
    state.mcUncertaintyProvince = 0;
    state.mcUncertaintyDistrict = 0;
    const natEl = document.getElementById('mcUncertaintyNationalSlider');
    const provEl = document.getElementById('mcUncertaintyProvinceSlider');
    const distEl = document.getElementById('mcUncertaintyDistrictSlider');
    if (natEl) natEl.value = '0';
    if (provEl) provEl.value = '0';
    if (distEl) distEl.value = '0';
    syncMcHeaderStatusInPlace();
  });

  document.getElementById('mcRunBtn')?.addEventListener('click', () => startMonteCarloFromUi());
  document.getElementById('mcCancelBtn')?.addEventListener('click', () => {
    mcUiState.abortController?.abort();
  });

  document.getElementById('mcExportJsonBtn')?.addEventListener('click', () => {
    const json = exportMcSummaryJson(MC_GLOBAL_RUN_STATE.lastResults);
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monte-carlo-${MC_GLOBAL_RUN_STATE.lastResults.meta.numRuns}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  controls.querySelectorAll('[data-mc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.activeTab = btn.getAttribute('data-mc-tab');
      if (mcUiState.activeTab === 'cb' && MC_GLOBAL_RUN_STATE.lastResults?.presidential) {
        mcUiState.electionFocus = 'cb';
        if (!String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = mcUiState.cbRound === 2 ? 'cbR2' : 'cbR1';
        }
      } else if (mcUiState.activeTab === 'tbmm') {
        mcUiState.electionFocus = 'mv';
        if (String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = 'winProb';
        }
      } else if (mcUiState.activeTab === 'districts' && MC_GLOBAL_RUN_STATE.lastResults?.districts) {
        mcUiState.mapLevel = 'district';
        mcUiState.zoomedProvId = null;
        mcUiState.mapSideKind = 'district';
      } else if (mcUiState.activeTab === 'provinces') {
        mcUiState.mapLevel = 'province';
        mcUiState.mapSideKind = 'province';
      }
      renderMcControlsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(Boolean(mcUiState.zoomedProvId));
      renderMcTabsOnly();
    });
  });
}

function bindMonteCarloTabEvents(body) {
  document.getElementById('mcHistKindSel')?.addEventListener('change', (e) => {
    mcUiState.histKind = e.target.value;
    mcUiState.histIdx = 0;
    renderMcTabsOnly();
  });
  document.getElementById('mcHistItemSel')?.addEventListener('change', (e) => {
    mcUiState.histIdx = Number(e.target.value) || 0;
    renderMcTabsOnly();
  });
  document.getElementById('mcHistMetricSel')?.addEventListener('change', (e) => {
    mcUiState.histMetric = e.target.value;
    renderMcTabsOnly();
  });

  document.getElementById('mcCbHistCandSel')?.addEventListener('change', (e) => {
    mcUiState.cbHistCandIdx = Number(e.target.value) || 0;
    renderMcTabsOnly();
  });
  body.querySelectorAll('[data-mc-cb-hist-round]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.cbHistRound = Number(btn.getAttribute('data-mc-cb-hist-round')) === 2 ? 2 : 1;
      renderMcTabsOnly();
    });
  });
  body.querySelectorAll('[data-mc-jump-cb-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-mc-jump-cb-tab');
      mcUiState.electionFocus = 'cb';
      mcUiState.activeTab = targetTab === 'districts' ? 'districts' : 'provinces';
      if (mcUiState.activeTab === 'districts' && MC_GLOBAL_RUN_STATE.lastResults?.districts) {
        mcUiState.mapLevel = 'district';
        mcUiState.zoomedProvId = null;
        mcUiState.mapSideKind = 'district';
      } else {
        mcUiState.mapLevel = 'province';
        mcUiState.mapSideKind = 'province';
      }
      if (!String(mcUiState.mapMode).startsWith('cb')) {
        mcUiState.mapMode = mcUiState.cbRound === 2 ? 'cbR2' : 'cbR1';
      }
      renderMcControlsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(Boolean(mcUiState.zoomedProvId));
      renderMcTabsOnly();
    });
  });

  body.querySelectorAll('[data-mc-election-focus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextFocus = btn.getAttribute('data-mc-election-focus') === 'cb' ? 'cb' : 'mv';
      mcUiState.electionFocus = nextFocus;
      if (nextFocus === 'cb') {
        if (!String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = mcUiState.cbRound === 2 ? 'cbR2' : 'cbR1';
        }
      } else {
        if (String(mcUiState.mapMode).startsWith('cb')) {
          mcUiState.mapMode = 'winProb';
        }
      }
      renderMcTabsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(false);
    });
  });
  body.querySelectorAll('[data-mc-cb-round]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = Number(btn.getAttribute('data-mc-cb-round')) === 2 ? 2 : 1;
      mcUiState.cbRound = r;
      mcUiState.sideCbRound = r;
      if (mcUiState.mapMode === 'cbR1' || mcUiState.mapMode === 'cbR2') {
        mcUiState.mapMode = r === 2 ? 'cbR2' : 'cbR1';
      } else if (mcUiState.mapMode === 'cbCandR1' || mcUiState.mapMode === 'cbCandR2') {
        mcUiState.mapMode = r === 2 ? 'cbCandR2' : 'cbCandR1';
      }
      renderMcTabsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(false);
    });
  });

  body.querySelectorAll('[data-mc-coal-party]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-mc-coal-party'));
      const pos = mcUiState.coalitionPartyIndices.indexOf(idx);
      if (pos >= 0) mcUiState.coalitionPartyIndices.splice(pos, 1);
      else mcUiState.coalitionPartyIndices.push(idx);
      renderMcTabsOnly();
    });
  });

  body.querySelectorAll('[data-mc-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.regionScope = btn.getAttribute('data-mc-scope');
      mcUiState.selectedRegionIdx = null;
      mcUiState.zoomedProvId = null;
      mcUiState.mapSideKind = 'province';
      renderMcTabsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel();
    });
  });

  body.querySelectorAll('[data-mc-entity-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mcUiState.entityViewMode = btn.getAttribute('data-mc-entity-view') === 'alliance' ? 'alliance' : 'party';
      renderMcTabsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(false);
    });
  });

  body.querySelectorAll('[data-mc-party-sort]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextSort = el.getAttribute('data-mc-party-sort') === 'vote' ? 'vote' : 'seats';
      if (mcUiState.partySortBy === nextSort) return;
      mcUiState.partySortBy = nextSort;
      renderMcTabsOnly();
    });
  });

  body.querySelectorAll('[data-mc-alliance-sort]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextSort = el.getAttribute('data-mc-alliance-sort') === 'vote' ? 'vote' : 'seats';
      if (mcUiState.allianceSortBy === nextSort) return;
      mcUiState.allianceSortBy = nextSort;
      renderMcTabsOnly();
    });
  });

  document.getElementById('mcRegionSearchInput')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    mcUiState.regionSearch = e.target.value;
    renderMcTabsOnly();
    const inp = document.getElementById('mcRegionSearchInput');
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_e) {} }
  });
  document.getElementById('mcRegionFilterSel')?.addEventListener('change', (e) => {
    mcUiState.regionFilter = e.target.value;
    renderMcTabsOnly();
  });
  body.querySelectorAll('[data-mc-pick-prov]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pIdx = Number(btn.getAttribute('data-mc-pick-prov')) || 0;
      if (typeof handleMcMapProvinceClick === 'function') handleMcMapProvinceClick(pIdx);
    });
  });
  body.querySelectorAll('[data-mc-region-row]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const idx = Number(tr.getAttribute('data-mc-region-row')) || 0;
      const results = MC_GLOBAL_RUN_STATE.lastResults;
      mcUiState.selectedRegionIdx = idx;
      mcUiState.mapSideKind = 'province';
      mcUiState.mapLevel = 'province';
      if (results) {
        const provId = mcUiState.regionScope === 'constituency' && mcUiState.electionFocus !== 'cb'
          ? results.constituencies[idx]?.provId
          : results.provinces[idx]?.id;
        if (provId) mcUiState.zoomedProvId = provId;
      }
      renderMcTabsOnly();
      if (typeof updateMcMapPanel === 'function') updateMcMapPanel(true);
    });
  });

  body.querySelectorAll('[data-mc-pick-dist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gIdx = Number(btn.getAttribute('data-mc-pick-dist')) || 0;
      if (typeof handleMcMapDistrictClick === 'function') handleMcMapDistrictClick(gIdx);
    });
  });
  document.getElementById('mcDistSearchInput')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    mcUiState.distSearch = e.target.value;
    renderMcTabsOnly();
    const inp = document.getElementById('mcDistSearchInput');
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_e) {} }
  });
  document.getElementById('mcDistProvSel')?.addEventListener('change', (e) => {
    mcUiState.distProvFilter = e.target.value;
    renderMcTabsOnly();
  });
  body.querySelectorAll('[data-mc-dist-row]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const gIdx = Number(tr.getAttribute('data-mc-dist-row')) || 0;
      if (typeof handleMcMapDistrictClick === 'function') handleMcMapDistrictClick(gIdx);
    });
  });
}

function initMonteCarloUI() {
  renderMonteCarloView();
}
