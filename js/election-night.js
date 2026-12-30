'use strict';

/*************************************************************************
 * SEÇİM GECESİ CANLI YAYIN SİMÜLASYONU (js/election-night.js)
 * - 973 ilçe bazlı kademeli sandık açılma & S-eğrisi akışı (başta/sonda yavaş, ortada hızlı)
 * - Her ilçede deterministik RAS-dengeli dilimler (başlangıçta gerçekçi değişkenlik, %100'de tam yakınsama)
 * - İl, Seçim Çevresi (Bölge) ve Ülke Geneli oyları açılan sandık ağırlığıyla toplanır
 * - Anlık açılan oylara göre D'Hondt / Milli Bakiye + İttifak + Ortak Liste vekil dağılımı
 * - Durdurma, geri sarma, zamanda gezinme, harita üzerinde tam etkileşim ve açılan sandık harita modu
 * - TBMM + CB eşzamanlı çift harita desteği ve %50 aşılmazsa CB 2. Tur yayınına geçiş
 *************************************************************************/

const EN_BATCHES = 20;
const EN_BROADCAST_CHAOS_COEFF = 0.14; // Arka plan belirsizlik / kaos katsayısı (her yeni yayında hafif varyasyon)
let enBroadcastSeq = 0;
const EN_BASE_PARTIES_FALLBACK = typeof PARTIES !== 'undefined' ? PARTIES : [];

function enIsDigerId(id) {
  return id === 'diger' || id === 'solo_diger';
}

function enDigerLastCmpById(aId, bId) {
  return (enIsDigerId(aId) ? 1 : 0) - (enIsDigerId(bId) ? 1 : 0);
}

function enPickNonDiger(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item && !enIsDigerId(item.id)) return item;
  }
  return list[0] || null;
}

const EN_GEO_REGIONS = [
  { id: 'Marmara', short: 'Marmara', color: '#38bdf8' },
  { id: 'Ege', short: 'Ege', color: '#60a5fa' },
  { id: 'Akdeniz', short: 'Akdeniz', color: '#f59e0b' },
  { id: 'İç Anadolu', short: 'İç Anadolu', color: '#fb7185' },
  { id: 'Karadeniz', short: 'Karadeniz', color: '#34d399' },
  { id: 'Doğu Anadolu', short: 'Doğu Anadolu', color: '#a78bfa' },
  { id: 'Güneydoğu Anadolu', short: 'Güneydoğu Anadolu', color: '#f472b6' },
];
const EN_GEO_REGION_BY_ID = Object.fromEntries(EN_GEO_REGIONS.map((r) => [r.id, r]));

const EN_REGIONAL_PRESETS = [
  {
    id: 'westFirst',
    label: 'Batı Önce',
    desc: 'Marmara, Ege ve Akdeniz sandıkları erken açılır',
    waves: { Marmara: 65, Ege: 55, Akdeniz: 35, Karadeniz: -15, 'İç Anadolu': -10, 'Doğu Anadolu': -55, 'Güneydoğu Anadolu': -55 },
    shocks: {},
  },
  {
    id: 'eastFirst',
    label: 'Doğu Önce',
    desc: 'Doğu ve Güneydoğu Anadolu sandıkları erken gelir',
    waves: { 'Doğu Anadolu': 70, 'Güneydoğu Anadolu': 70, Karadeniz: 20, 'İç Anadolu': 5, Akdeniz: -20, Ege: -45, Marmara: -55 },
    shocks: {},
  },
  {
    id: 'coastalWave',
    label: 'Kıyı Dalgası',
    desc: 'Kıyı bölgelerinde +4,5 puanlık oy şoku',
    waves: { Marmara: 25, Ege: 25, Akdeniz: 25 },
    shocks: { Marmara: 4.5, Ege: 4.5, Akdeniz: 4.5 },
  },
  {
    id: 'anatolianSwing',
    label: 'Anadolu Sürprizi',
    desc: 'İç Anadolu, Karadeniz ve Doğu bölgelerinde +5 puanlık şok',
    waves: { 'İç Anadolu': 30, Karadeniz: 20 },
    shocks: { 'İç Anadolu': 5.0, Karadeniz: 4.5, 'Doğu Anadolu': 4.0 },
  },
];

const EN_EFFECT_MODE_STORAGE_KEY = 'tr_sim_en_effect_mode_v1';
function enLoadSavedEffectMode() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(EN_EFFECT_MODE_STORAGE_KEY) : null;
    return v === 'off' || v === 'notify' || v === 'sound' ? v : 'notify';
  } catch (_e) {
    return 'notify';
  }
}
function enSaveEffectMode(mode) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(EN_EFFECT_MODE_STORAGE_KEY, mode);
  } catch (_e) {}
}

const EN_PNG_TPL_STORAGE_KEY = 'tr_sim_en_png_tpl_v1';
const EN_PNG_TEMPLATES = {
  broadcast: { id: 'broadcast', label: 'Yayın Panosu', slug: 'yayin-panosu' },
  socialSquare: { id: 'socialSquare', label: 'Kare 1:1', slug: 'kare-1x1' },
  story: { id: 'story', label: 'Hikaye 9:16', slug: 'hikaye-9x16' },
  headline: { id: 'headline', label: 'Manşet 16:9', slug: 'manset-16x9' },
};
function enLoadSavedPngTemplate() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(EN_PNG_TPL_STORAGE_KEY) : null;
    return v && EN_PNG_TEMPLATES[v] ? v : 'broadcast';
  } catch (_e) {
    return 'broadcast';
  }
}
function enSavePngTemplate(tpl) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(EN_PNG_TPL_STORAGE_KEY, tpl);
  } catch (_e) {}
}

const enState = {
  configured: false,
  showSetupModal: true,
  mode: 'both', // 'both' | 'parliament' | 'presidential'
  seatSystem: 'dhondt', // 'dhondt' | 'milliBakiye'
  durationSec: 120,
  totalFrames: 160,
  updateMode: 'stepped', // 'stepped' | 'continuous'
  stepUnit: 'time', // 'time' | 'percent' (parçalı güncelleme aralığı türü)
  stepSec: 1, // Parçalı modda süre aralığı (saniye)
  stepPct: 5, // Parçalı modda sandık yüzdesi aralığı (%)
  startTimeMin: 17 * 60, // Yayın başlangıç saati (dakika, varsayılan 17:00)
  endTimeMin: 23 * 60 + 45, // Yayın bitiş saati (dakika, varsayılan 23:45)
  speed: 1, // Hız çarpanı (0.25 .. 16)
  isPlaying: false,
  isScrubbing: false,
  frameIdx: 0,
  continuousPos: 0, // 0..1 canlı yayın saati ve zaman çizelgesi konumu
  dataPos: 0, // 0..1 ekranda gösterilen son sandık verisi konumu
  setupCbRound: 1, // 1 | 2 (kurulumda seçilen CB turu)
  activeRound: 1, // 1 | 2 (CB 2. tur yayını için)
  boardTab: 'party', // 'party' | 'alliance'
  mapLevel: 'province', // 'region' | 'province' | 'district'
  zoomedProvinceId: null,
  selectedProvinceId: null,
  selectedRegionId: null,
  selectedDistrictId: null,
  mvMapMode: 'winner', // 'winner' | 'flipped' | 'party' | 'partyDelta' | 'alliance' | 'ballot'
  mvMapWinnerStyle: 'default', // 'default' | 'solid' | 'intensity'
  mvIntensityScale: { mode: 'auto', min: null, max: null, curve: 'soft' },
  mvMapPartyId: 'akp',
  mvMapAllianceFocusId: 'all',
  jointListSeatView: 'separate', // 'separate' (Ayrı: üye partilerde) | 'merged' (Birleşik: ana partide)
  cbMapMode: 'winner', // 'winner' | 'candidate' | 'ballot'
  cbMapWinnerStyle: 'default', // 'default' | 'solid' | 'intensity'
  cbIntensityScale: { mode: 'auto', min: null, max: null, curve: 'soft' },
  cbMapCandId: null,
  mapRegionFocus: 'all', // 'all' | coğrafi bölge adı (7 Bölge odak filtresi)
  regionSideView: false, // Bölge tıklandığında sağ panelde bölge sonucu gösterilsin mi
  showLabels: false,
  showDistrictLabels: true,
  showSeatDots: true,
  seatDotSize: 'lg', // 'off' | 'sm' | 'md' | 'lg'
  tableLevel: 'province', // 'province' | 'district'
  tableEntityMode: 'party', // 'party' | 'alliance'
  tbmmSortBy: 'seats', // 'vote' | 'seats'
  tableRegionFilter: 'all', // 'all' | regionId
  tableSearch: '',
  tableFilter: 'all',
  tsScope: 'national', // 'national' | 'province' | 'district'
  tsRace: 'mv', // 'mv' | 'cb'
  tsMetric: 'pct', // 'pct' | 'seats'
  tsXAxis: 'time', // 'time' | 'ballot'
  tsShowBallot: true,
  tsSelectedIdsByMode: { mv_party: null, mv_alliance: null, cb: null },
  banEnabled: false, // Seçim yayın yasağı aktif mi
  banMode: 'either', // 'either' (saat veya %) | 'time' (sadece saat) | 'pct' (sadece oy %)
  banTimeMin: 19 * 60, // Yasağın kalkacağı varsayılan saat (19:00)
  banPct: 10, // Yasağın kalkacağı minimum açılan oy oranı (%)
  projEnabled: false, // Canlı final projeksiyon tablosu kurulumda opsiyonel
  projPanelOpen: true, // Projeksiyon aktifse yayında açılıp kapanabilir durumu
  effectMode: enLoadSavedEffectMode(), // 'off' | 'notify' | 'sound'
  pngTemplate: enLoadSavedPngTemplate(), // 'broadcast' | 'socialSquare' | 'story' | 'headline'
  mvBiasById: {}, // Meclis parti ilçe açılış sırası/hızı katsayıları (-100 .. +100)
  mvEarlyBiasById: {}, // Meclis parti ilçe içi ilk veri girişi oy yönü katsayıları (-100 .. +100)
  regionalWaveByRegion: {}, // 7 bölge sandık açılış dalgası (-100 .. +100)
  regionalShockByRegion: {}, // 7 bölge oy şoku (-15 .. +15 %p)
  regionalShockPartyId: 'chp', // Bölgesel oy şokunun uygulanacağı hedef parti
  sourceSignature: null,
  dismissedChangeSig: null,
  broadcast: null,
  timerId: null,
  shellBuilt: false,
  tvMode: false,
  tvShowExtras: false,
};

let enTsReactRoot = null;
let enTsLastHostEl = null;
let enTsLastRenderMs = 0;
let enTsLastChartSig = null;
let enTsLastLineSig = null;
let enTableLastRenderMs = 0;
let enProjLastRenderMs = 0;
let enWasEmbargoActive = false;
let enGlobalTvListenersBound = false;
let enNativeFullscreenActive = false;
let enGeoRegionMetaCache = null;
let enSliderRafId = null;
const enTsTooltipCtx = { points: [], xAxisMode: 'time', scopeLabel: '', metric: 'pct' };

function enTsTooltipComponent(tp) {
  const ReactObj = typeof window !== 'undefined' ? window.React : null;
  if (!ReactObj || !tp || !tp.active || !tp.payload || tp.payload.length === 0) return null;
  const h = ReactObj.createElement;
  const row = tp.payload[0]?.payload;
  if (!row) return null;
  const { points, xAxisMode, scopeLabel, metric } = enTsTooltipCtx;
  const rowIdx = Number.isInteger(row._idx) ? row._idx : -1;
  const prevRow = rowIdx > 0 ? points[rowIdx - 1] : null;
  const voteItems = tp.payload
    .filter((p) => p.dataKey !== 'openPct' && p.value !== null && p.value !== undefined)
    .slice()
    .sort((a, b) => Number(b.value) - Number(a.value));
  const maxVal = voteItems.length > 0 ? Math.max(1e-6, Number(voteItems[0].value) || 0) : 1;
  const marginVal = voteItems.length >= 2 ? Math.max(0, Number(voteItems[0].value) - Number(voteItems[1].value)) : null;

  const clockEl = h('span', { className: xAxisMode === 'time' ? 'font-extrabold text-sky-300 text-[11.5px]' : 'text-slate-400 font-semibold' }, row.clock || enFormatClock(row.u || 0));
  const ballotEl = h('span', { className: xAxisMode === 'ballot' ? 'font-extrabold text-emerald-300 text-[11.5px]' : 'text-emerald-400 font-bold' }, `%${enFmtPct(row.openPct || 0, 1)} Sandık`);
  const votesBadge = row.openedVotes > 0
    ? h('div', { className: 'text-[10px] text-slate-400 font-medium' }, `${enFmtInt(row.openedVotes)} oy`)
    : null;

  return h(
    'div',
    {
      className: 'rounded-xl bg-slate-950/95 backdrop-blur-md border border-slate-700/90 px-3 py-2.5 text-[11px] text-slate-100 shadow-2xl tabular-nums min-w-[215px] max-w-[280px]',
    },
    h(
      'div',
      { className: 'pb-1.5 mb-1.5 border-b border-slate-800 space-y-0.5' },
      h(
        'div',
        { className: 'flex items-center justify-between gap-2 text-[10px] text-slate-400' },
        h('span', { className: 'font-semibold truncate' }, scopeLabel),
        votesBadge,
      ),
      h(
        'div',
        { className: 'flex items-center justify-between gap-3 font-mono' },
        xAxisMode === 'ballot' ? ballotEl : clockEl,
        xAxisMode === 'ballot' ? clockEl : ballotEl,
      ),
    ),
    voteItems.length === 0
      ? h('div', { className: 'text-slate-400 text-[10.5px] py-1' }, 'Bu anda henüz oy girişi yok.')
      : h(
          'div',
          { className: 'space-y-1.5' },
          voteItems.map((it, idx) => {
            const curVal = Number(it.value) || 0;
            const prevRaw = prevRow ? prevRow[it.dataKey] : null;
            const hasPrev = prevRaw !== null && prevRaw !== undefined && Number.isFinite(Number(prevRaw));
            const delta = hasPrev ? curVal - Number(prevRaw) : null;
            const deltaAbs = delta !== null ? Math.abs(delta) : 0;
            const deltaEl = delta !== null && deltaAbs >= (metric === 'seats' ? 1 : 0.01)
              ? h(
                  'span',
                  {
                    className: `text-[9.5px] font-bold ${delta > 0 ? 'text-emerald-400' : 'text-rose-400'}`,
                  },
                  `${delta > 0 ? '▲' : '▼'}${metric === 'seats' ? Math.round(deltaAbs) : enFmtPct(deltaAbs, 2)}`,
                )
              : h('span', { className: 'text-[9.5px] text-slate-600' }, '—');
            const barPct = Math.max(4, Math.min(100, (curVal / maxVal) * 100));
            return h(
              'div',
              { key: it.dataKey, className: 'space-y-0.5' },
              h(
                'div',
                { className: 'flex items-center justify-between gap-2.5' },
                h(
                  'span',
                  { className: 'flex items-center gap-1.5 min-w-0' },
                  h('span', { className: 'text-[9.5px] font-bold text-slate-500 w-3 shrink-0' }, `${idx + 1}.`),
                  h('span', { className: 'w-2 h-2 rounded-full shrink-0', style: { backgroundColor: it.color } }),
                  h('span', { className: `truncate ${idx === 0 ? 'font-extrabold text-white' : 'font-semibold text-slate-200'}` }, it.name),
                ),
                h(
                  'span',
                  { className: 'flex items-center gap-1.5 shrink-0' },
                  deltaEl,
                  h(
                    'span',
                    { className: idx === 0 ? 'font-black text-white' : 'font-extrabold text-slate-200' },
                    metric === 'seats' ? `${Math.round(curVal)} MV` : `%${enFmtPct(curVal, 2)}`,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'w-full h-[2.5px] rounded-full bg-slate-800/90 overflow-hidden' },
                h('div', {
                  className: 'h-full rounded-full',
                  style: { width: `${barPct.toFixed(1)}%`, backgroundColor: it.color, opacity: idx === 0 ? 0.95 : 0.72 },
                }),
              ),
            );
          }),
        ),
    marginVal !== null
      ? h(
          'div',
          { className: 'mt-2 pt-1.5 border-t border-slate-800/90 flex items-center justify-between text-[10px]' },
          h('span', { className: 'text-slate-400 font-semibold' }, '1.–2. Fark'),
          h(
            'span',
            { className: 'font-extrabold text-amber-300' },
            metric === 'seats' ? `${Math.round(marginVal)} MV` : `%${enFmtPct(marginVal, 2)}`,
          ),
        )
      : null,
  );
}

function enGetGeoRegionMeta() {
  if (enGeoRegionMetaCache) return enGeoRegionMetaCache;
  const distMap = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  const meta = {};
  for (const r of EN_GEO_REGIONS) {
    meta[r.id] = { ...r, provIds: [], mvVotes: 0, mvTotalSeats: 0, distCount: 0, provCount: 0 };
  }
  if (typeof PROVINCES !== 'undefined') {
    for (const prov of PROVINCES) {
      const rId = prov.region || 'Marmara';
      if (!meta[rId]) meta[rId] = { id: rId, short: rId, color: '#94a3b8', provIds: [], mvVotes: 0, mvTotalSeats: 0, distCount: 0, provCount: 0 };
      const m = meta[rId];
      m.provIds.push(prov.id);
      m.provCount += 1;
      m.mvTotalSeats += Number(prov.mv) || 0;
      const pCfg = distMap ? distMap[prov.id] : null;
      const pDists = Array.isArray(pCfg) ? pCfg : (pCfg?.districts || []);
      m.distCount += pDists.length;
      for (const d of pDists) {
        m.mvVotes += Math.max(1, Number(d.votes) || 0);
      }
    }
  }
  if (distMap) enGeoRegionMetaCache = meta;
  return meta;
}

const enMapRuntimes = {
  mv: { svgId: 'enMvMapSvg', zoomBehavior: null, rootG: null, provincesG: null, regionsMergedG: null, regionLabelsG: null, focusedDistrictsG: null, focusedDistrictLabelsG: null, nationalDistrictsG: null, nationalBordersG: null, dotsG: null, labelsG: null, centroids: {}, regionCentroids: {}, focusedProvId: null, focusedLabelsProvId: null, lastRaisedProvId: null, lastDotsSig: null, lastRegDotsFocus: null, lastLayerKey: null, lastModeSig: null, labelsBuilt: false, regionLabelsBuilt: false, nationalBuilt: false, initialized: false },
  cb: { svgId: 'enCbMapSvg', zoomBehavior: null, rootG: null, provincesG: null, regionsMergedG: null, regionLabelsG: null, focusedDistrictsG: null, focusedDistrictLabelsG: null, nationalDistrictsG: null, nationalBordersG: null, dotsG: null, labelsG: null, centroids: {}, regionCentroids: {}, focusedProvId: null, focusedLabelsProvId: null, lastRaisedProvId: null, lastDotsSig: null, lastRegDotsFocus: null, lastLayerKey: null, lastModeSig: null, labelsBuilt: false, regionLabelsBuilt: false, nationalBuilt: false, initialized: false },
};

/* ---------- Yardımcılar ---------- */

function enHashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function enPrng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function enSmoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// Başta ve sonda yavaş (0,18× hız), ortada hızlı (~1,41× hız) kümülatif S-eğrisi (u in [0, 1])
function enGlobalProgressCurve(u) {
  const x = Math.max(0, Math.min(1, u));
  const smooth = x * x * (3 - 2 * x);
  return 0.18 * x + 0.82 * smooth;
}

function enParseTimeToMinutes(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return ((Math.round(val) % 1440) + 1440) % 1440;
  }
  if (typeof val === 'string') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
    if (m) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return hh * 60 + mm;
      }
    }
  }
  return null;
}

function enMinutesToTimeStr(min) {
  const m = ((Math.round(Number(min) || 0) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function enGetClockSpanMin(startMin = enState.startTimeMin, endMin = enState.endTimeMin) {
  const s = ((Math.round(Number.isFinite(Number(startMin)) ? Number(startMin) : 17 * 60) % 1440) + 1440) % 1440;
  const e = ((Math.round(Number.isFinite(Number(endMin)) ? Number(endMin) : 23 * 60 + 45) % 1440) + 1440) % 1440;
  const diff = ((e - s) % 1440 + 1440) % 1440;
  return diff === 0 ? 1440 : diff;
}

function enFormatClockSpanLabel(spanMin) {
  const mins = Math.max(1, Math.round(Number(spanMin) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} sa ${m} dk`;
  if (h > 0) return `${h} sa`;
  return `${m} dk`;
}

function enFormatClock(progress01, startMin = enState.startTimeMin, endMin = enState.endTimeMin) {
  // Seçilen başlangıç ve bitiş saatine göre seçim gecesi saati (gece yarısı geçişi destekli)
  const base = ((Math.round(Number.isFinite(Number(startMin)) ? Number(startMin) : 17 * 60) % 1440) + 1440) % 1440;
  const spanMin = enGetClockSpanMin(base, endMin);
  const totalMin = Math.round(base + Math.max(0, Math.min(1, progress01)) * spanMin);
  return enMinutesToTimeStr(totalMin);
}

function enResolveBanOffsetRatio(targetMin, startMin = enState.startTimeMin, endMin = enState.endTimeMin) {
  const s = ((Math.round(Number.isFinite(Number(startMin)) ? Number(startMin) : 17 * 60) % 1440) + 1440) % 1440;
  const t = ((Math.round(Number.isFinite(Number(targetMin)) ? Number(targetMin) : 19 * 60) % 1440) + 1440) % 1440;
  const spanMin = enGetClockSpanMin(s, endMin);
  const elapsed = ((t - s) % 1440 + 1440) % 1440;
  if (elapsed <= spanMin) {
    return elapsed / spanMin;
  }
  const distBeforeStart = 1440 - elapsed;
  const distAfterEnd = elapsed - spanMin;
  return distBeforeStart < distAfterEnd ? 0 : 1.0001;
}

function enResolveBanPctRatio(bc, targetPct) {
  const pct = Math.max(0, Math.min(100, Number(targetPct) || 0));
  if (pct <= 0) return 0;
  if (pct >= 100) return 1;
  if (!bc) return pct / 100;
  if (!bc._banPctRatioCache) bc._banPctRatioCache = {};
  const key = pct.toFixed(2);
  if (bc._banPctRatioCache[key] !== undefined) return bc._banPctRatioCache[key];
  const u = typeof enFindUForOpenPct === 'function' ? enFindUForOpenPct(bc, pct) : pct / 100;
  bc._banPctRatioCache[key] = u;
  return u;
}

function enFormatClockRemain(mins) {
  const val = Math.max(0, Number(mins) || 0);
  if (val <= 1e-6) return '0 dk';
  if (val < 1) return '< 1 dk';
  const mTotal = Math.round(val);
  const h = Math.floor(mTotal / 60);
  const m = mTotal % 60;
  if (h > 0 && m > 0) return `${h} sa ${m} dk`;
  if (h > 0) return `${h} sa`;
  return `${m} dk`;
}

function enFormatClockCountdownHMS(mins) {
  const totalSec = Math.max(0, Math.round((Number(mins) || 0) * 60));
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function enEvaluateEmbargoStatus(bc, frame, uClockOverride = null) {
  const cfg = bc?.banConfig || {
    enabled: Boolean(enState.banEnabled),
    mode: enState.banMode,
    timeMin: enState.banTimeMin,
    pct: enState.banPct,
  };
  const mode = cfg.mode === 'time' || cfg.mode === 'pct' ? cfg.mode : 'either';
  const timeMin = ((Math.round(Number.isFinite(Number(cfg.timeMin)) ? Number(cfg.timeMin) : 19 * 60) % 1440) + 1440) % 1440;
  const pct = Math.max(1, Math.min(100, Number(cfg.pct) || 10));
  const uClock = Math.max(0, Math.min(1, (uClockOverride !== null && uClockOverride !== undefined && Number.isFinite(Number(uClockOverride))) ? Number(uClockOverride) : enState.continuousPos));
  const openPct = Number(frame?.overallOpenPct || 0);
  const clockStr = enFormatClock(uClock);
  const timeStr = enMinutesToTimeStr(timeMin);
  const spanMin = enGetClockSpanMin(enState.startTimeMin, enState.endTimeMin);
  const durSec = Math.max(1, Number(bc?.durationSec || enState.durationSec) || 120);
  const speed = Math.max(0.1, Number(enState.speed) || 1);

  const uBanTime = enResolveBanOffsetRatio(timeMin);
  const uBanPct = enResolveBanPctRatio(bc, pct);
  const timeReached = uClock + 1e-6 >= uBanTime;
  const pctReached = openPct + 1e-6 >= pct;
  const naturalLifted = mode === 'time'
    ? timeReached
    : mode === 'pct'
      ? pctReached
      : (timeReached || pctReached);

  const timeProgressPct = uBanTime <= 1e-9
    ? 100
    : Math.max(0, Math.min(100, (uClock / Math.min(1, uBanTime)) * 100));
  const pctProgressPct = pct <= 1e-9
    ? 100
    : Math.max(0, Math.min(100, (openPct / pct) * 100));
  const overallProgressPct = mode === 'time'
    ? timeProgressPct
    : mode === 'pct'
      ? pctProgressPct
      : Math.max(timeProgressPct, pctProgressPct);

  let remainingBroadcastMin = 0;
  if (!timeReached) {
    if (uBanTime <= 1 + 1e-6) {
      remainingBroadcastMin = Math.max(0, (uBanTime - uClock) * spanMin);
    } else {
      const s0 = ((Math.round(Number.isFinite(Number(enState.startTimeMin)) ? Number(enState.startTimeMin) : 17 * 60) % 1440) + 1440) % 1440;
      const elapsedFromStart = ((timeMin - s0) % 1440 + 1440) % 1440;
      remainingBroadcastMin = Math.max(0, elapsedFromStart - uClock * spanMin);
    }
  }
  const remainingPct = Math.max(0, pct - openPct);
  const uLift = mode === 'time' ? uBanTime : mode === 'pct' ? uBanPct : Math.min(uBanTime, uBanPct);
  const triggerType = mode === 'time' ? 'time' : mode === 'pct' ? 'pct' : (uBanPct <= uBanTime ? 'pct' : 'time');
  const liftReachable = uLift <= 1 + 1e-6;
  const remainingSimSec = liftReachable ? Math.max(0, (uLift - uClock) * durSec) : null;
  const remainingRealSec = remainingSimSec !== null ? remainingSimSec / speed : null;

  if (!cfg.enabled) {
    return {
      enabled: false,
      active: false,
      manualLifted: false,
      naturalLifted: true,
      canReenable: false,
      liftReason: 'disabled',
      mode,
      timeMin,
      timeStr,
      pct,
      uBanTime,
      uBanPct,
      uLift,
      triggerType,
      liftReachable,
      timeReached: true,
      pctReached: true,
      timeProgressPct: 100,
      pctProgressPct: 100,
      overallProgressPct: 100,
      remainingBroadcastMin: 0,
      remainingPct: 0,
      remainingSimSec: 0,
      remainingRealSec: 0,
      openPct,
      clockStr,
    };
  }

  const manualLifted = Boolean(bc?.banManualLifted);
  const active = !manualLifted && !naturalLifted;
  let liftReason = 'active';
  if (!active) {
    if (naturalLifted) {
      if (mode === 'time') liftReason = 'time';
      else if (mode === 'pct') liftReason = 'pct';
      else liftReason = timeReached && pctReached ? (uBanTime <= uBanPct ? 'time' : 'pct') : (timeReached ? 'time' : 'pct');
    } else {
      liftReason = 'manual';
    }
  }

  return {
    enabled: true,
    active,
    manualLifted,
    naturalLifted,
    canReenable: Boolean(manualLifted && !naturalLifted),
    liftReason,
    mode,
    timeMin,
    timeStr,
    pct,
    uBanTime,
    uBanPct,
    uLift,
    triggerType,
    liftReachable,
    timeReached,
    pctReached,
    timeProgressPct,
    pctProgressPct,
    overallProgressPct,
    remainingBroadcastMin,
    remainingPct,
    remainingSimSec,
    remainingRealSec,
    openPct,
    clockStr,
  };
}

function enFormatDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function enComputeDistrictOpenFrac(sc, pGlobal) {
  if (!sc || !(pGlobal > sc.startP)) return 0;
  if (pGlobal >= sc.endP) return 1;
  const span = sc.endP - sc.startP;
  if (!(span > 1e-9)) return 1;
  const lin = (pGlobal - sc.startP) / span;
  const base = 0.4 * lin + 0.6 * enSmoothstep(lin);
  const rp = sc.ratePow;
  if (rp === undefined || Math.abs(rp - 1) < 1e-6) return base;
  return Math.pow(Math.max(0, Math.min(1, base)), rp);
}

function enInvertBaseOpenCurve(targetBase) {
  const t = Math.max(0, Math.min(1, Number(targetBase) || 0));
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 18; iter++) {
    const mid = 0.5 * (lo + hi);
    const b = 0.4 * mid + 0.6 * enSmoothstep(mid);
    if (b < t) lo = mid;
    else hi = mid;
  }
  return hi;
}

function enComputeOpenPctAt(bc, uTime) {
  if (!bc) return 0;
  const u = Math.max(0, Math.min(1, Number(uTime) || 0));
  if (u <= 0) return 0;
  if (u >= 1 - 1e-6) return 100;
  const pGlobal = enGlobalProgressCurve(u);
  const { districts, schedule, hasMv, cbVotesByDist, totalMvVotesAll, totalCbVotesAll } = bc;
  const totalDenom = hasMv ? totalMvVotesAll : totalCbVotesAll;
  if (!(totalDenom > 0)) return 0;
  let openedSum = 0;
  for (let i = 0; i < districts.length; i++) {
    const o = enComputeDistrictOpenFrac(schedule[i], pGlobal);
    if (o > 0) {
      const w = hasMv ? districts[i].votes : (cbVotesByDist[districts[i].id] || districts[i].votes);
      openedSum += w * o;
    }
  }
  return (openedSum / totalDenom) * 100;
}

function enFindUForOpenPct(bc, targetPct) {
  if (!bc) return 1;
  const t = Number(targetPct);
  if (!(t > 0)) return 0;
  if (t >= 100 - 1e-6) return 1;
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 42; iter++) {
    const mid = 0.5 * (lo + hi);
    if (enComputeOpenPctAt(bc, mid) < t) lo = mid;
    else hi = mid;
  }
  return hi;
}

function enGetNextSteppedTarget(bc, curU) {
  const dur = Math.max(1, bc.durationSec || 120);
  if (enState.stepUnit === 'percent') {
    const stepPct = Math.max(0.5, Math.min(50, Number(enState.stepPct) || 5));
    const curPct = enComputeOpenPctAt(bc, curU);
    const kNext = Math.floor((curPct + 1e-4) / stepPct) + 1;
    let nextPct = Math.min(100, kNext * stepPct);
    if (100 - nextPct < 1e-4) nextPct = 100;
    let nextU = nextPct >= 100 ? 1 : Math.max(curU, enFindUForOpenPct(bc, nextPct));
    if (nextU <= curU + 1e-6 || 1 - nextU < 1e-5) nextU = 1;
    return { nextU, waitMs: Math.max(40, Math.round(((nextU - curU) * dur * 1000) / Math.max(0.1, Number(enState.speed) || 1))) };
  }
  const stepSec = Math.max(0.2, Math.min(dur, Number(enState.stepSec) || 1));
  const stepU = stepSec / dur;
  const kNext = Math.floor((curU + 1e-6) / stepU) + 1;
  let nextU = Math.min(1, kNext * stepU);
  if (1 - nextU < stepU * 0.05 || 1 - nextU < 1e-5) nextU = 1;
  return { nextU, waitMs: Math.max(40, Math.round(((nextU - curU) * dur * 1000) / Math.max(0.1, Number(enState.speed) || 1))) };
}

function enFmtPct(val, dec = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0,00';
  return n.toFixed(dec).replace('.', ',');
}

function enFmtInt(val) {
  return Math.round(Number(val) || 0).toLocaleString('tr-TR');
}

function enEscapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function enGetSourceSignature() {
  if (typeof pickSimState === 'function') {
    try {
      return JSON.stringify({
        sim: pickSimState(),
        simHasRun: Boolean(state.simHasRun),
        simDirty: Boolean(state.simDirty),
      });
    } catch (_) {
      return String(Date.now());
    }
  }
  return String(state.simSeed || 1);
}

/* ---------- 20 Dilimli RAS-Dengeli İlçe Hedef Ayrıştırması ---------- */

/**
 * Tek bir ilçe ve anahtar listesi için EN_BATCHES adet sandık dilimi üretir.
 * Dilimlerin ortalaması = targetObj[k] (%100'e ölçekli), her dilimin toplamı = 100.
 * İlk dilimlerde deterministik yerel sapma vardır; sandıklar açıldıkça kümülatif toplam
 * sarsılmadan gerçek sonuca yakınsar ve %100 açıldığında birebir hedefe oturur.
 */
function buildDistrictBatchCumSums(distId, targetObj, keys, seed, distVotes, regionalTiltByKey, userTiltByKey = null, initialTargetObj = null) {
  const K = keys.length;
  const M = EN_BATCHES;
  const cum = new Float64Array((M + 1) * K);
  const target = new Float64Array(K);
  let tSum = 0;
  for (let k = 0; k < K; k++) {
    const v = Math.max(0, Number(targetObj?.[keys[k]]) || 0);
    target[k] = v;
    tSum += v;
  }
  if (tSum <= 1e-9) return cum;
  const normScale = 100 / tSum;
  for (let k = 0; k < K; k++) target[k] *= normScale;

  let hasUserTilt = false;
  if (userTiltByKey) {
    for (let k = 0; k < K; k++) {
      if (Math.abs(userTiltByKey[k] || 0) >= 1e-6) {
        hasUserTilt = true;
        break;
      }
    }
  }

  // Belirlenmiş başlangıç dağılımı verilmişse (ör. CB için Meclis il oyunun basit transfer dağılımı):
  // İlk dilimi (b=0) başlangıç dağılımına sabitle, kalan dilimlerde (b=1..M-1) yumuşak biçimde son sonuca yakınsa.
  if (initialTargetObj && M >= 2) {
    const initial = new Float64Array(K);
    let iSum = 0;
    for (let k = 0; k < K; k++) {
      let v = Math.max(0, Number(initialTargetObj[keys[k]]) || 0);
      if (hasUserTilt && v > 0) {
        const usrTilt = Math.max(-1.45, Math.min(1.45, userTiltByKey[k] || 0));
        v *= Math.exp(usrTilt);
      }
      initial[k] = v;
      iSum += v;
    }
    if (iSum > 1e-9) {
      const iScale = 100 / iSum;
      for (let k = 0; k < K; k++) initial[k] *= iScale;
    } else {
      for (let k = 0; k < K; k++) initial[k] = target[k];
    }

    // Fizibilite sınırı: her b=0..M-1 dilimi >= 0 ve sütun toplamı = M*target[k] olabilmesi için
    // target[k]=0 ise start[k]=0; ayrıca start[k] <= 0.95 * M * target[k] (su-doldurma / water-filling dağıtım)
    const cap = new Float64Array(K);
    const start = new Float64Array(K);
    const fixed = new Uint8Array(K);
    for (let k = 0; k < K; k++) {
      if (target[k] <= 1e-9) {
        cap[k] = 0;
        start[k] = 0;
        fixed[k] = 1;
      } else {
        cap[k] = target[k] * M * 0.95;
        start[k] = initial[k];
      }
    }
    for (let pass = 0; pass < K + 2; pass++) {
      let freeSum = 0;
      let fixedSum = 0;
      for (let k = 0; k < K; k++) {
        if (fixed[k]) fixedSum += start[k];
        else freeSum += start[k];
      }
      const needed = Math.max(0, 100 - fixedSum);
      if (freeSum <= 1e-9) {
        let freeTgtSum = 0;
        for (let k = 0; k < K; k++) if (!fixed[k]) freeTgtSum += target[k];
        if (freeTgtSum > 1e-9) {
          for (let k = 0; k < K; k++) if (!fixed[k]) start[k] = needed * (target[k] / freeTgtSum);
        }
        break;
      }
      const scale = needed / freeSum;
      let clampedAny = false;
      for (let k = 0; k < K; k++) {
        if (fixed[k]) continue;
        const nextVal = start[k] * scale;
        if (nextVal > cap[k]) {
          start[k] = cap[k];
          fixed[k] = 1;
          clampedAny = true;
        }
      }
      if (!clampedAny) {
        for (let k = 0; k < K; k++) if (!fixed[k]) start[k] *= scale;
        break;
      }
    }

    const mat = new Float64Array(M * K);
    const remTargetSum = new Float64Array(K);
    const remAvg = new Float64Array(K);
    for (let k = 0; k < K; k++) {
      mat[k] = start[k];
      remTargetSum[k] = Math.max(0, target[k] * M - start[k]);
      remAvg[k] = remTargetSum[k] / (M - 1);
    }

    // b=1..M-1 dilimlerini start'tan remAvg üzerinden yumuşak, monoton geçişle başlat
    const denomB = Math.max(1, M - 2);
    const beta = new Float64Array(K);
    for (let k = 0; k < K; k++) {
      if (target[k] <= 1e-9 || remAvg[k] <= 1e-9) {
        beta[k] = 0;
      } else if (start[k] <= 1e-6) {
        beta[k] = -1.6;
      } else {
        beta[k] = Math.max(-1.6, Math.min(1.6, Math.log(start[k] / remAvg[k])));
      }
    }
    for (let b = 1; b < M; b++) {
      const rb = 1 - (2 * (b - 1)) / denomB;
      const off = b * K;
      for (let k = 0; k < K; k++) {
        if (target[k] <= 1e-9 || remAvg[k] <= 1e-9) {
          mat[off + k] = 0;
        } else {
          mat[off + k] = remAvg[k] * Math.exp(beta[k] * rb);
        }
      }
    }

    // b=0 sabit kalmak üzere kalan dilimlerde (b=1..M-1) RAS dengelemesi:
    // Her dilim satırı = 100, her sütunun toplamı = target[k] * M - start[k]
    for (let iter = 0; iter < 16; iter++) {
      for (let b = 1; b < M; b++) {
        let rSum = 0;
        const off = b * K;
        for (let k = 0; k < K; k++) rSum += mat[off + k];
        if (rSum > 1e-9) {
          const s = 100 / rSum;
          for (let k = 0; k < K; k++) mat[off + k] *= s;
        }
      }
      for (let k = 0; k < K; k++) {
        if (remTargetSum[k] <= 1e-9) continue;
        let cSum = 0;
        for (let b = 1; b < M; b++) cSum += mat[b * K + k];
        if (cSum > 1e-9) {
          const s = remTargetSum[k] / cSum;
          for (let b = 1; b < M; b++) mat[b * K + k] *= s;
        }
      }
    }
    for (let b = 1; b < M; b++) {
      let rSum = 0;
      const off = b * K;
      for (let k = 0; k < K; k++) rSum += mat[off + k];
      if (rSum > 1e-9) {
        const s = 100 / rSum;
        for (let k = 0; k < K; k++) mat[off + k] *= s;
      }
    }

    for (let b = 0; b < M; b++) {
      const prevOff = b * K;
      const curOff = (b + 1) * K;
      for (let k = 0; k < K; k++) {
        cum[curOff + k] = cum[prevOff + k] + mat[prevOff + k];
      }
    }
    const lastOff = M * K;
    for (let k = 0; k < K; k++) {
      cum[lastOff + k] = target[k] * M;
    }
    return cum;
  }

  const rng = enPrng((seed ^ enHashStr(distId)) >>> 0);
  // Küçük ilçelerde başlangıç değişkenliği biraz daha belirgin, büyük ilçelerde daha dengeli
  const sizeFactor = Math.max(0.55, Math.min(1.25, 1.15 - Math.log10(Math.max(1000, distVotes)) * 0.1));

  // İlk dilimlerde tekil yönelim: hem ortak erken-sandık eğilimi hem kullanıcı ilk-oy yönü hem ilçe içi rastgele sapma
  const skew = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    if (target[k] <= 1e-9) continue;
    const regTilt = regionalTiltByKey ? regionalTiltByKey[k] || 0 : 0;
    const usrTilt = userTiltByKey ? userTiltByKey[k] || 0 : 0;
    const localJitter = (rng() - 0.5) * 0.55;
    const baseSkew = Math.max(-0.55, Math.min(0.65, (regTilt + localJitter) * sizeFactor));
    if (hasUserTilt) {
      const usrJitter = usrTilt !== 0 ? usrTilt * (0.90 + 0.20 * rng()) : 0;
      skew[k] = Math.max(-1.45, Math.min(1.45, baseSkew * 0.65 + usrJitter));
    } else {
      skew[k] = baseSkew;
    }
  }

  // M x K dilim matrisi
  const mat = new Float64Array(M * K);
  const phase = rng() * Math.PI * 2;
  for (let b = 0; b < M; b++) {
    // w_b: başta +1, ortada 0, sonda -1 (toplamı 0, böylece açılan sandık arttıkça tekdüze yaklaşır)
    const ramp = 1 - (2 * b) / (M - 1);
    const wave = 0.22 * Math.sin((2 * Math.PI * b) / M + phase);
    const wb = ramp + wave;
    for (let k = 0; k < K; k++) {
      if (target[k] <= 1e-9) {
        mat[b * K + k] = 0;
      } else if (hasUserTilt) {
        const mult = Math.exp(Math.max(-1.85, Math.min(1.85, skew[k] * wb)));
        mat[b * K + k] = target[k] * mult;
      } else {
        const mult = Math.max(0.18, 1 + skew[k] * wb);
        mat[b * K + k] = target[k] * mult;
      }
    }
  }

  // RAS dengelemesi: her dilim satırı = 100, her parti sütunu ortalaması = target[k]
  const rasRounds = hasUserTilt ? 10 : 6;
  for (let iter = 0; iter < rasRounds; iter++) {
    for (let b = 0; b < M; b++) {
      let rSum = 0;
      const off = b * K;
      for (let k = 0; k < K; k++) rSum += mat[off + k];
      if (rSum > 1e-9) {
        const s = 100 / rSum;
        for (let k = 0; k < K; k++) mat[off + k] *= s;
      }
    }
    for (let k = 0; k < K; k++) {
      if (target[k] <= 1e-9) continue;
      let cSum = 0;
      for (let b = 0; b < M; b++) cSum += mat[b * K + k];
      if (cSum > 1e-9) {
        const s = (target[k] * M) / cSum;
        for (let b = 0; b < M; b++) mat[b * K + k] *= s;
      }
    }
  }
  // Son satır normalizasyonu ve artık düzeltme (M-1 son dilimde hedefe kesin otursun)
  for (let b = 0; b < M; b++) {
    let rSum = 0;
    const off = b * K;
    for (let k = 0; k < K; k++) rSum += mat[off + k];
    if (rSum > 1e-9) {
      const s = 100 / rSum;
      for (let k = 0; k < K; k++) mat[off + k] *= s;
    }
  }

  // Kümülatif toplam dizisi (cum[0..M])
  for (let b = 0; b < M; b++) {
    const prevOff = b * K;
    const curOff = (b + 1) * K;
    const mOff = b * K;
    for (let k = 0; k < K; k++) {
      cum[curOff + k] = cum[prevOff + k] + mat[mOff + k];
    }
  }
  // Tam 100% açıkta sıfır hata garantisi (son kümülatif = M * target[k])
  const lastOff = M * K;
  for (let k = 0; k < K; k++) {
    cum[lastOff + k] = target[k] * M;
  }
  return cum;
}

function evalDistrictShareFromCum(cum, keys, openFrac, outObj) {
  const K = keys.length;
  const M = EN_BATCHES;
  if (openFrac <= 1e-9) {
    for (let k = 0; k < K; k++) outObj[keys[k]] = 0;
    return;
  }
  if (openFrac >= 1 - 1e-9) {
    const lastOff = M * K;
    for (let k = 0; k < K; k++) outObj[keys[k]] = cum[lastOff + k] / M;
    return;
  }
  const x = openFrac * M;
  const m0 = Math.min(M - 1, Math.floor(x));
  const frac = x - m0;
  const off0 = m0 * K;
  const off1 = (m0 + 1) * K;
  let sum = 0;
  for (let k = 0; k < K; k++) {
    const val = (cum[off0 + k] * (1 - frac) + cum[off1 + k] * frac) / x;
    outObj[keys[k]] = val;
    sum += val;
  }
  if (sum > 1e-9 && Math.abs(sum - 100) > 1e-6) {
    const s = 100 / sum;
    for (let k = 0; k < K; k++) outObj[keys[k]] *= s;
  }
}

function evalDistrictShareToArray(cum, K, openFrac, outArr) {
  const M = EN_BATCHES;
  if (openFrac <= 1e-9) {
    for (let k = 0; k < K; k++) outArr[k] = 0;
    return;
  }
  if (openFrac >= 1 - 1e-9) {
    const lastOff = M * K;
    for (let k = 0; k < K; k++) outArr[k] = cum[lastOff + k] / M;
    return;
  }
  const x = openFrac * M;
  const m0 = Math.min(M - 1, Math.floor(x));
  const frac = x - m0;
  const off0 = m0 * K;
  const off1 = (m0 + 1) * K;
  let sum = 0;
  for (let k = 0; k < K; k++) {
    const val = (cum[off0 + k] * (1 - frac) + cum[off1 + k] * frac) / x;
    outArr[k] = val;
    sum += val;
  }
  if (sum > 1e-9 && Math.abs(sum - 100) > 1e-6) {
    const s = 100 / sum;
    for (let k = 0; k < K; k++) outArr[k] *= s;
  }
}

class EnDistMvResult {
  constructor(openFrac, openedVotes, simVotes, effBase, winnerId, baseWinnerId, flipped, parties) {
    this.openFrac = openFrac;
    this.openedVotes = openedVotes;
    this.simVotes = simVotes;
    this.effBase = effBase;
    this.winnerId = winnerId;
    this.baseWinnerId = baseWinnerId;
    this.flipped = flipped;
    this._parties = parties;
    this._ranked = null;
  }
  get ranked() {
    if (this._ranked) return this._ranked;
    const simVotes = this.simVotes;
    const effBase = this.effBase;
    const arr = this._parties
      .map((p) => ({
        id: p.id,
        val: simVotes[p.id] || 0,
        base: effBase[p.id] || 0,
        diff: (simVotes[p.id] || 0) - (effBase[p.id] || 0),
      }))
      .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val);
    this._ranked = arr;
    return arr;
  }
}

class EnDistCbResult {
  constructor(openFrac, openedVotes, simVotes, winnerId, candIds, candById) {
    this.openFrac = openFrac;
    this.openedVotes = openedVotes;
    this.simVotes = simVotes;
    this.winnerId = winnerId;
    this._candIds = candIds;
    this._candById = candById;
    this._ranked = null;
  }
  get ranked() {
    if (this._ranked) return this._ranked;
    const simVotes = this.simVotes;
    const arr = this._candIds
      .map((cid) => ({ id: cid, cand: this._candById[cid], val: simVotes[cid] || 0 }))
      .sort((a, b) => b.val - a.val);
    this._ranked = arr;
    return arr;
  }
}

/* ---------- Hedef Simülasyonu Hazırlama ve Yayın Derleyici ---------- */

function computeBroadcastSourceSim(desiredSeatSystem) {
  // Simülasyon güncel değilse veya Seçim Gecesi farklı bir vekil sistemi seçtiyse temiz kopya üzerinde hesapla
  const needRun = !state.simHasRun || state.simDirty || !state.sim || state.seatSystem !== desiredSeatSystem;
  if (!needRun && state.sim) {
    return { sim: state.sim, presSim: state.presSim || (typeof runPresidentialSimulation === 'function' ? runPresidentialSimulation(state.sim) : null) };
  }
  if (typeof syncDigerRemainder === 'function') syncDigerRemainder();
  const prevSeatSys = state.seatSystem;
  state.seatSystem = desiredSeatSystem;
  let sim = null;
  let presSim = null;
  try {
    if (typeof computeAndRenderResults === 'function' && (!state.simHasRun || state.simDirty) && prevSeatSys === desiredSeatSystem) {
      state.simHasRun = true;
      state.simDirty = false;
      computeAndRenderResults();
      if (typeof updateSimStatusUI === 'function') updateSimStatusUI();
      sim = state.sim;
      presSim = state.presSim;
    } else {
      sim = typeof runSimulation === 'function' ? runSimulation() : null;
      presSim = sim && typeof runPresidentialSimulation === 'function' ? runPresidentialSimulation(sim) : null;
      // Eğer simülasyon sekmesinde henüz sonuç yoksa, bu hesaplamayı ana simülasyonla da senkron tutabiliriz
      if (!state.simHasRun && prevSeatSys === desiredSeatSystem && sim) {
        state.sim = sim;
        state.presSim = presSim;
        state.simHasRun = true;
        state.simDirty = false;
        if (typeof updateSimStatusUI === 'function') updateSimStatusUI();
      }
    }
  } finally {
    state.seatSystem = prevSeatSys;
  }
  return { sim, presSim };
}

/**
 * İlçe hedef yüzdelerini üst birim hedefine (il / seçim çevresi) 4 turlu küçük RAS ile uydurur
 * böylece %100 sandık açıldığında toplamlarda 0,001 puanlık IPF artığı bile kalmaz.
 */
function reconcileDistrictTargetsToUnits(districts, targetByDistId, unitList, unitTargetById, keys) {
  const distById = Object.fromEntries(districts.map((d) => [d.id, d]));
  const K = keys.length;
  for (const unit of unitList) {
    const dIds = unit.districtIds || [];
    const targetRow = unitTargetById[unit.id];
    if (!targetRow || dIds.length === 0) continue;
    for (let iter = 0; iter < 4; iter++) {
      const colSum = new Float64Array(K);
      let totV = 0;
      for (const did of dIds) {
        const d = distById[did];
        const row = targetByDistId[did];
        if (!d || !row) continue;
        totV += d.votes;
        for (let k = 0; k < K; k++) colSum[k] += (row[keys[k]] || 0) * d.votes;
      }
      if (totV <= 1e-9) break;
      for (let k = 0; k < K; k++) {
        const pid = keys[k];
        const curPct = colSum[k] / totV;
        const tgtPct = Math.max(0, Number(targetRow[pid]) || 0);
        if (curPct > 1e-9) {
          const s = tgtPct / curPct;
          for (const did of dIds) {
            if (targetByDistId[did]) targetByDistId[did][pid] = (targetByDistId[did][pid] || 0) * s;
          }
        } else if (tgtPct > 1e-9) {
          for (const did of dIds) {
            if (targetByDistId[did]) targetByDistId[did][pid] = tgtPct;
          }
        }
      }
      for (const did of dIds) {
        const row = targetByDistId[did];
        if (!row) continue;
        let rSum = 0;
        for (let k = 0; k < K; k++) rSum += row[keys[k]] || 0;
        if (rSum > 1e-9) {
          const s = 100 / rSum;
          for (let k = 0; k < K; k++) row[keys[k]] = (row[keys[k]] || 0) * s;
        }
      }
    }
  }
}

function buildElectionNightBroadcast(options = {}) {
  const mode = options.mode || enState.mode || 'both';
  const seatSystem = options.seatSystem || enState.seatSystem || state.seatSystem || 'dhondt';
  const durationSec = Math.max(10, Math.min(3600, Number(options.durationSec || enState.durationSec) || 120));
  const totalFrames = Math.max(80, Math.min(240, Math.round(durationSec * 1.5)));
  const activeRound = options.activeRound === 2 ? 2 : 1;

  const { sim, presSim } = options.prebuiltSource || computeBroadcastSourceSim(seatSystem);
  if (!sim) return null;

  let effectiveMode =
    (mode === 'presidential' || mode === 'both') && (!presSim || !presSim.candidates || presSim.candidates.length === 0)
      ? 'parliament'
      : mode;

  const hasMv = effectiveMode === 'parliament' || effectiveMode === 'both';
  const hasCb = effectiveMode === 'presidential' || effectiveMode === 'both';

  // Parti, ittifak, ortak liste ve aday anlık görüntüsünü yayın içine dondur
  const parties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).map((p) => ({ ...p }));
  const partyById = Object.fromEntries(parties.map((p) => [p.id, p]));
  const activePartyIds = parties.map((p) => p.id);
  const njlPartnerMap = { ...(sim.njlActivePartnerMap || {}) };
  const passiveJlMap = {};
  const addMissingJlParty = (pid, mainPid) => {
    if (!pid || pid === 'diger' || !PARTY_MAP?.[pid]) return;
    if (!partyById[pid]) {
      const pCopy = { ...PARTY_MAP[pid], isPassiveJlOnly: true };
      parties.push(pCopy);
      partyById[pid] = pCopy;
      activePartyIds.push(pid);
      passiveJlMap[pid] = mainPid || true;
      if (mainPid && !njlPartnerMap[pid]) njlPartnerMap[pid] = mainPid;
    }
  };
  for (const plan of Object.values(sim.nationalJointPlans || {})) {
    const mainPid = plan?.mainPartyId;
    for (const mId of plan?.memberIds || []) {
      if (mId !== mainPid) addMissingJlParty(mId, mainPid);
    }
    for (const uPlan of Object.values(plan?.byUnit || {})) {
      for (const sl of uPlan?.slots || []) {
        if (sl?.partyId && sl.partyId !== mainPid) addMissingJlParty(sl.partyId, mainPid);
      }
    }
  }
  const simParties = parties.filter((p) => !njlPartnerMap[p.id] && !passiveJlMap[p.id]);
  const simPartyIds = simParties.map((p) => p.id);

  const alliances = JSON.parse(JSON.stringify(state.alliances || []));
  const allianceMode = state.allianceMode || 'thresholdOnly';
  const thresholdEnabled = Boolean(state.thresholdEnabled);
  const thresholdPct = typeof getThresholdPct === 'function' ? getThresholdPct() : 7;

  // 87 Seçim Çevresi meta verisi & bölgesel ortak liste/birleştirme bilgisi
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  const units = [];
  const unitById = {};
  const unitsByProvId = {};

  for (const prov of PROVINCES) {
    const cfg = allDistData ? allDistData[prov.id] : null;
    const dists = (cfg && cfg.districts) || [];
    const regs = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(prov.id) : null;
    if (regs && regs.length > 1) {
      unitsByProvId[prov.id] = [];
      for (const rg of regs) {
        const u = {
          id: rg.id,
          name: rg.name,
          shortName: `${rg.regionNo}. Bölge`,
          provId: prov.id,
          mv: rg.mv,
          isMultiRegionUnit: true,
          districtIds: [...(rg.districtIds || [])],
        };
        units.push(u);
        unitById[u.id] = u;
        unitsByProvId[prov.id].push(u);
      }
    } else {
      const u = {
        id: String(prov.id),
        name: prov.name,
        shortName: prov.name,
        provId: prov.id,
        mv: prov.mv,
        isMultiRegionUnit: false,
        districtIds: dists.map((d) => d.id),
      };
      units.push(u);
      unitById[u.id] = u;
      unitsByProvId[prov.id] = [u];
    }
  }

  // Birleşik seçim çevreleri üzerinde ulusal ve bölgesel ortak liste haritalarını çöz
  const simConstituencies = typeof buildElectoralConstituencies === 'function'
    ? buildElectoralConstituencies(sim.provinceResults, sim.districtDemos, false)
    : [];
  const simConstById = Object.fromEntries(simConstituencies.map((c) => [c.id, c]));
  const regionalJointMap = typeof buildRegionalJointListMap === 'function'
    ? buildRegionalJointListMap(activePartyIds, simConstituencies)
    : {};
  for (const rj of Object.values(regionalJointMap || {})) {
    const mainPid = rj?.mainPartyId;
    for (const sl of rj?.slots || []) {
      if (sl?.partyId && sl.partyId !== mainPid) addMissingJlParty(sl.partyId, mainPid);
    }
  }
  const regionalBaseMergeMap = typeof buildRegionalBaseMergeMap === 'function'
    ? buildRegionalBaseMergeMap(activePartyIds, simConstituencies, regionalJointMap)
    : {};
  const nationalJointPlans = JSON.parse(JSON.stringify(sim.nationalJointPlans || {}));

  // Hedef ilçe oylarını çıkar ve üst birimlerle sıfır-hataya hizala
  const districts = [];
  const distById = {};
  const distsByProvId = {};
  const mvTargetsByDist = {};
  const mvUnitTargets = {};
  for (const c of simConstituencies) {
    mvUnitTargets[c.id] = c.seatSimVotes || c.simVotes;
  }

  for (const prov of PROVINCES) {
    const dSim = sim.districtDemos?.[prov.id];
    const pRes = sim.provinceResults?.[prov.id];
    const cfg = allDistData ? allDistData[prov.id] : null;
    const rawDists = (cfg && cfg.districts) || [];
    distsByProvId[prov.id] = [];

    for (const d of rawDists) {
      const dr = dSim?.districtResults?.[d.id];
      const votes = Math.max(1, Number(dr?.votes ?? d.votes) || 1);
      const effBase = dr?.effBase || pRes?.effBase || {};
      const item = {
        id: d.id,
        name: d.name,
        provId: prov.id,
        provName: prov.name,
        region: prov.region || 'Marmara',
        votes,
        mvEffBase: { ...effBase },
        mvBaseWinnerId: (dr?.baseWinnerId && !enIsDigerId(dr.baseWinnerId))
          ? dr.baseWinnerId
          : (pRes?.baseWinnerId && !enIsDigerId(pRes.baseWinnerId))
            ? pRes.baseWinnerId
            : (activePartyIds.find((pid) => !enIsDigerId(pid)) || activePartyIds[0]),
      };
      districts.push(item);
      distById[item.id] = item;
      distsByProvId[prov.id].push(item);

      const row = {};
      for (const pid of simPartyIds) {
        row[pid] = Math.max(0, Number(dr?.simVotes?.[pid] ?? pRes?.simVotes?.[pid]) || 0);
      }
      mvTargetsByDist[d.id] = row;
    }
  }

  // Meclis ilçe açılış sırası ve ilçe içi ilk oy yönü katsayılarını önceden çöz (CB-only modda da kullanılır)
  const resolveMvCoeffMap = (rawObj) => {
    const out = {};
    for (const pid of activePartyIds) {
      const val = Number(rawObj?.[pid]);
      if (!Number.isFinite(val) || Math.abs(val) < 1e-6) continue;
      const clamped = Math.max(-100, Math.min(100, Math.round(val)));
      if (clamped === 0) continue;
      const targetPid = njlPartnerMap[pid] || pid;
      if (simPartyIds.includes(targetPid)) {
        out[targetPid] = Math.max(-100, Math.min(100, (out[targetPid] || 0) + clamped));
      }
    }
    return out;
  };
  const effMvBias = resolveMvCoeffMap(options.mvBiasById || enState.mvBiasById || {});
  const activeMvBiasIds = Object.keys(effMvBias).filter((k) => Math.abs(effMvBias[k]) >= 1e-6);

  const effMvEarlyBias = resolveMvCoeffMap(options.mvEarlyBiasById || enState.mvEarlyBiasById || {});
  const activeMvEarlyIds = Object.keys(effMvEarlyBias).filter((k) => Math.abs(effMvEarlyBias[k]) >= 1e-6);

  // 7 Coğrafi Bölge dalga (açılış hızı/sırası) ve oy şoku (puan kayması) parametrelerini çöz
  const rawWaveMap = options.regionalWaveByRegion || enState.regionalWaveByRegion || {};
  const rawShockMap = options.regionalShockByRegion || enState.regionalShockByRegion || {};
  const effWaveByRegion = {};
  const effShockByRegion = {};
  for (const r of EN_GEO_REGIONS) {
    const wv = Number(rawWaveMap[r.id]);
    if (Number.isFinite(wv) && Math.abs(wv) >= 0.5) {
      effWaveByRegion[r.id] = Math.max(-100, Math.min(100, Math.round(wv)));
    }
    const sv = Number(rawShockMap[r.id]);
    if (Number.isFinite(sv) && Math.abs(sv) >= 0.05) {
      effShockByRegion[r.id] = Math.max(-15, Math.min(15, Math.round(sv * 10) / 10));
    }
  }
  const activeWaveRegions = Object.keys(effWaveByRegion);
  const activeShockRegions = Object.keys(effShockByRegion);
  const nonDigerSimIds = simPartyIds.filter((pid) => !enIsDigerId(pid));
  const rawShockParty = options.regionalShockPartyId || enState.regionalShockPartyId || nonDigerSimIds[0] || activePartyIds[0] || 'chp';
  const mappedShockParty = njlPartnerMap[rawShockParty] || rawShockParty;
  const effShockPartyId = (simPartyIds.includes(mappedShockParty) && (nonDigerSimIds.length === 0 || !enIsDigerId(mappedShockParty)))
    ? mappedShockParty
    : (nonDigerSimIds[0] || simPartyIds[0] || null);

  if (hasMv || activeMvBiasIds.length > 0 || activeMvEarlyIds.length > 0 || activeShockRegions.length > 0) {
    reconcileDistrictTargetsToUnits(districts, mvTargetsByDist, units, mvUnitTargets, simPartyIds);
  }

  // Bölgesel oy şoku varsa hedef bölgedeki ilçelerin oy dağılımını ve seçim çevresi hedeflerini güncelle
  const distMvShockDeltaMap = {};
  if (activeShockRegions.length > 0 && effShockPartyId) {
    const shockedRegionsSet = new Set(activeShockRegions);
    for (const d of districts) {
      const reg = d.region || 'Marmara';
      if (!shockedRegionsSet.has(reg)) continue;
      const deltaPp = effShockByRegion[reg] || 0;
      if (Math.abs(deltaPp) < 0.05) continue;
      const row = mvTargetsByDist[d.id];
      if (!row) continue;

      let rowSum = 0;
      for (const pid of simPartyIds) rowSum += Math.max(0, Number(row[pid]) || 0);
      if (rowSum <= 1e-9) continue;

      const origNorm = {};
      for (const pid of simPartyIds) origNorm[pid] = (Math.max(0, Number(row[pid]) || 0) / rowSum) * 100;

      const oldTarget = origNorm[effShockPartyId] || 0;
      const newTarget = Math.max(0, Math.min(100, oldTarget + deltaPp));
      const actualDelta = newTarget - oldTarget;
      if (Math.abs(actualDelta) < 1e-6) continue;

      let otherSum = 0;
      for (const pid of simPartyIds) {
        if (pid !== effShockPartyId) otherSum += origNorm[pid];
      }
      const nextNorm = {};
      nextNorm[effShockPartyId] = newTarget;
      if (otherSum > 1e-9) {
        const scale = (100 - newTarget) / otherSum;
        for (const pid of simPartyIds) {
          if (pid !== effShockPartyId) nextNorm[pid] = origNorm[pid] * scale;
        }
      } else {
        const otherCount = Math.max(1, simPartyIds.length - 1);
        const each = (100 - newTarget) / otherCount;
        for (const pid of simPartyIds) {
          if (pid !== effShockPartyId) nextNorm[pid] = each;
        }
      }

      const dDelta = {};
      for (const pid of simPartyIds) {
        row[pid] = nextNorm[pid];
        dDelta[pid] = nextNorm[pid] - origNorm[pid];
      }
      distMvShockDeltaMap[d.id] = dDelta;
    }

    // Seçim çevresi hedeflerini şok uygulanmış ilçe ortalamalarıyla eşitle
    for (const u of units) {
      let uTotalV = 0;
      const uSums = {};
      for (const pid of simPartyIds) uSums[pid] = 0;
      for (const did of u.districtIds || []) {
        const dObj = distById[did];
        const dr = mvTargetsByDist[did];
        if (!dObj || !dr) continue;
        uTotalV += dObj.votes;
        for (const pid of simPartyIds) uSums[pid] += (dr[pid] || 0) * dObj.votes;
      }
      if (uTotalV > 0) {
        const nextU = {};
        for (const pid of simPartyIds) nextU[pid] = uSums[pid] / uTotalV;
        mvUnitTargets[u.id] = nextU;
      }
    }
  }

  // CB hedefleri (1. Tur ve varsa 2. Tur)
  let cbActive = false;
  let cbIsRunoff = false;
  let cbCandidates = [];
  let cbCandIds = [];
  let cbCandById = {};
  const cbTargetsByDist = {};
  const cbVotesByDist = {};
  const cbProvTargets = {};
  const cbSimpleProvTargets = {};
  let resolvePartyToCbVec = null;

  if (hasCb && presSim) {
    const r2 = activeRound === 2 && presSim.runoff ? presSim.runoff : null;
    cbIsRunoff = Boolean(r2);
    const r1Transfers = (typeof state !== 'undefined' && state.presTransfers)
      ? state.presTransfers
      : (typeof PRESIDENTIAL_PRESETS !== 'undefined' ? PRESIDENTIAL_PRESETS.preset2023?.transfers : null);
    const activePresObj = r2 || presSim;
    cbCandidates = (activePresObj.candidates || []).map((c) => ({ ...c }));
    cbCandIds = cbCandidates.map((c) => c.id);
    cbCandById = Object.fromEntries(cbCandidates.map((c) => [c.id, c]));
    cbActive = cbCandIds.length > 0;

    if (cbActive) {
      const r1CandIdsAll = Array.isArray(presSim.candIds) && presSim.candIds.length > 0
        ? presSim.candIds
        : (presSim.candidates || []).map((c) => c.id);
      const r1CandByIdAll = presSim.candById || Object.fromEntries((presSim.candidates || []).map((c) => [c.id, c]));
      const fallbackRunoffTr = typeof PRESIDENTIAL_PRESETS !== 'undefined' ? PRESIDENTIAL_PRESETS.presetRunoff?.transfers : null;

      resolvePartyToCbVec = (pid) => {
        const vec = {};
        if (cbIsRunoff && r2 && r2.shareToA && r2.shareToB && cbCandIds.length === 2 && r1CandIdsAll.length > 0) {
          const [idA, idB] = cbCandIds;
          const r1Vec = {};
          let r1Sum = 0;
          const pTr = r1Transfers?.[pid];
          if (pTr) {
            for (const r1Cid of r1CandIdsAll) {
              const w = Math.max(0, Number(pTr[r1Cid]) || 0);
              r1Vec[r1Cid] = w;
              r1Sum += w;
            }
          }
          if (r1Sum > 1e-9) {
            for (const r1Cid of r1CandIdsAll) r1Vec[r1Cid] /= r1Sum;
          } else {
            let matchedR1 = null;
            for (const r1Cid of r1CandIdsAll) {
              const cObj = r1CandByIdAll[r1Cid];
              if (cObj?.directPartyId === pid || (cObj?.parties || []).includes(pid)) {
                matchedR1 = r1Cid;
                break;
              }
            }
            if (matchedR1) {
              for (const r1Cid of r1CandIdsAll) r1Vec[r1Cid] = r1Cid === matchedR1 ? 1 : 0;
            } else {
              for (const r1Cid of r1CandIdsAll) r1Vec[r1Cid] = 1 / r1CandIdsAll.length;
            }
          }
          let aSum = 0;
          let bSum = 0;
          for (const r1Cid of r1CandIdsAll) {
            const pShare = r1Vec[r1Cid] || 0;
            aSum += pShare * Math.max(0, Number(r2.shareToA[r1Cid]) || 0);
            bSum += pShare * Math.max(0, Number(r2.shareToB[r1Cid]) || 0);
          }
          const abSum = aSum + bSum;
          if (abSum > 1e-9) {
            vec[idA] = aSum / abSum;
            vec[idB] = bSum / abSum;
            return vec;
          }
        }

        const trSrc = cbIsRunoff ? (fallbackRunoffTr || r1Transfers) : r1Transfers;
        let vSum = 0;
        const pTr = trSrc?.[pid];
        if (pTr) {
          for (const cid of cbCandIds) {
            const w = Math.max(0, Number(pTr[cid]) || 0);
            vec[cid] = w;
            vSum += w;
          }
        }
        if (vSum > 1e-9) {
          for (const cid of cbCandIds) vec[cid] /= vSum;
          return vec;
        }
        let matchedCid = null;
        for (const cid of cbCandIds) {
          const cObj = cbCandById[cid];
          if (cObj?.directPartyId === pid || (cObj?.parties || []).includes(pid)) {
            matchedCid = cid;
            break;
          }
        }
        if (matchedCid) {
          for (const cid of cbCandIds) vec[cid] = cid === matchedCid ? 1 : 0;
        } else {
          for (const cid of cbCandIds) vec[cid] = 1 / cbCandIds.length;
        }
        return vec;
      };

      const partyToCbVec = {};
      for (const pid of simPartyIds) {
        partyToCbVec[pid] = resolvePartyToCbVec(pid);
      }

      const provUnitsForCb = [];
      for (const prov of PROVINCES) {
        const pRes = activePresObj.provinceResults?.[prov.id];
        const dDemo = activePresObj.districtDemos?.[prov.id];
        cbProvTargets[prov.id] = pRes?.simVotes || {};
        provUnitsForCb.push({
          id: prov.id,
          districtIds: (distsByProvId[prov.id] || []).map((x) => x.id),
        });
        for (const dItem of distsByProvId[prov.id] || []) {
          const dr = dDemo?.districtResults?.[dItem.id];
          const row = {};
          for (const cid of cbCandIds) {
            row[cid] = Math.max(0, Number(dr?.simVotes?.[cid] ?? pRes?.simVotes?.[cid]) || 0);
          }
          cbTargetsByDist[dItem.id] = row;
          const v = Number(dr?.turnout?.valid) || dItem.votes;
          cbVotesByDist[dItem.id] = Math.max(1, v);
        }

        // İl bazlı Meclis oyunu belirlenmiş basit transfer dağılımlarıyla CB adaylarına dağıt
        const provDists = distsByProvId[prov.id] || [];
        let pMvTotal = 0;
        const pMvSums = {};
        for (const pid of simPartyIds) pMvSums[pid] = 0;
        for (const dItem of provDists) {
          const mr = mvTargetsByDist[dItem.id];
          if (!mr) continue;
          const wv = dItem.votes || 1;
          pMvTotal += wv;
          for (const pid of simPartyIds) pMvSums[pid] += Math.max(0, Number(mr[pid]) || 0) * wv;
        }
        const provMvPct = {};
        if (pMvTotal > 0) {
          for (const pid of simPartyIds) provMvPct[pid] = pMvSums[pid] / pMvTotal;
        } else {
          const fallbackProvMv = sim?.provinceResults?.[prov.id]?.simVotes || {};
          for (const pid of simPartyIds) provMvPct[pid] = Math.max(0, Number(fallbackProvMv[pid]) || 0);
        }

        const cbSimpleRow = {};
        for (const cid of cbCandIds) cbSimpleRow[cid] = 0;
        for (const pid of simPartyIds) {
          const pv = provMvPct[pid] || 0;
          if (pv <= 0) continue;
          const vec = partyToCbVec[pid];
          for (const cid of cbCandIds) cbSimpleRow[cid] += pv * (vec[cid] || 0);
        }
        let sSum = 0;
        for (const cid of cbCandIds) sSum += cbSimpleRow[cid];
        if (sSum > 1e-9) {
          const invS = 100 / sSum;
          for (const cid of cbCandIds) cbSimpleRow[cid] *= invS;
        } else {
          for (const cid of cbCandIds) cbSimpleRow[cid] = 100 / cbCandIds.length;
        }
        cbSimpleProvTargets[prov.id] = cbSimpleRow;
      }
      // CB ilçe hedeflerini il hedefine (ve geçerli CB oyu ağırlığına) uydur
      const cbWeightedDists = districts.map((d) => ({ ...d, votes: cbVotesByDist[d.id] || d.votes }));
      reconcileDistrictTargetsToUnits(cbWeightedDists, cbTargetsByDist, provUnitsForCb, cbProvTargets, cbCandIds);

      // Bölgesel Meclis oy şoku varsa transfer matrisi korelasyonuyla CB ilçe hedeflerine yansıt
      if (activeShockRegions.length > 0 && effShockPartyId && cbCandIds.length > 1) {

        const touchedProvs = new Set();
        for (const d of districts) {
          const dDelta = distMvShockDeltaMap[d.id];
          if (!dDelta) continue;
          const cbRow = cbTargetsByDist[d.id];
          if (!cbRow) continue;
          touchedProvs.add(d.provId);
          for (const pid of simPartyIds) {
            const dp = dDelta[pid] || 0;
            if (Math.abs(dp) < 1e-6) continue;
            const vec = partyToCbVec[pid];
            for (const cid of cbCandIds) {
              cbRow[cid] = (cbRow[cid] || 0) + dp * (vec[cid] || 0);
            }
          }
          let cSum = 0;
          for (const cid of cbCandIds) {
            cbRow[cid] = Math.max(0, cbRow[cid] || 0);
            cSum += cbRow[cid];
          }
          if (cSum > 1e-9) {
            const invC = 100 / cSum;
            for (const cid of cbCandIds) cbRow[cid] *= invC;
          }
        }

        for (const pidProv of touchedProvs) {
          let pTotalV = 0;
          const pSums = {};
          for (const cid of cbCandIds) pSums[cid] = 0;
          for (const dItem of distsByProvId[pidProv] || []) {
            const wv = cbVotesByDist[dItem.id] || dItem.votes;
            const cr = cbTargetsByDist[dItem.id];
            if (!cr) continue;
            pTotalV += wv;
            for (const cid of cbCandIds) pSums[cid] += (cr[cid] || 0) * wv;
          }
          if (pTotalV > 0) {
            const nextP = {};
            for (const cid of cbCandIds) nextP[cid] = pSums[cid] / pTotalV;
            cbProvTargets[pidProv] = nextP;
          }
        }
      }
    }
  }

  // Her yeni yayın için taze arka plan kaos tohumu (aynı ayarlarda dahi sıralama ve oran geliş zamanına hafif varyasyon)
  enBroadcastSeq = (enBroadcastSeq + 1) >>> 0;
  const autoChaosSeed = (
    ((state.simSeed >>> 0) ^ 0x9e3779b9) ^
    (Date.now() >>> 0) ^
    Math.floor(Math.random() * 0xffffffff) ^
    Math.imul(enBroadcastSeq, 0x85ebca6b)
  ) >>> 0;
  const broadcastSeed = options.broadcastSeed !== undefined ? (options.broadcastSeed >>> 0) : (autoChaosSeed || 1);
  const schedRng = enPrng(broadcastSeed);
  const chaosRng = enPrng((broadcastSeed ^ 0xc2b2ae35) >>> 0);

  // Parti / aday başına ülke geneli hafif erken-sandık eğilimi (her yayında hafifçe değişen erken sandık dalgası)
  const mvEarlyTilt = new Float64Array(simPartyIds.length);
  const mvUserEarlyTilt = new Float64Array(simPartyIds.length);
  for (let k = 0; k < simPartyIds.length; k++) {
    mvEarlyTilt[k] = (schedRng() - 0.5) * (0.22 + EN_BROADCAST_CHAOS_COEFF * 0.45);
    const pid = simPartyIds[k];
    mvUserEarlyTilt[k] = ((effMvEarlyBias[pid] || 0) / 100) * 1.05;
  }
  const cbEarlyTilt = new Float64Array(cbCandIds.length);
  for (let k = 0; k < cbCandIds.length; k++) {
    cbEarlyTilt[k] = (schedRng() - 0.5) * (0.18 + EN_BROADCAST_CHAOS_COEFF * 0.40);
  }

  // Meclis ayarları bazlı ilçe önceliklendirme algoritması (hem TBMM hem CB için geçerlidir)
  const totalMvVotesAll = districts.reduce((a, d) => a + d.votes, 0);
  const totalCbVotesAll = cbActive ? districts.reduce((a, d) => a + (cbVotesByDist[d.id] || d.votes), 0) : totalMvVotesAll;

  // İlçe içi ilk oy yönü (CB aktifse Meclis parti ilk-oy katsayılarını ilçe korelasyonu ile CB adaylarına yansıt)
  const cbUserEarlyTilt = new Float64Array(cbCandIds.length);
  if (cbActive && activeMvEarlyIds.length > 0 && districts.length > 1 && totalMvVotesAll > 0) {
    const Dlen = districts.length;
    const mvStats = [];
    let sumAbsU = 0;
    for (const pid of activeMvEarlyIds) {
      const uVal = (effMvEarlyBias[pid] || 0) / 100;
      sumAbsU += Math.abs(uVal);
      let wMean = 0;
      for (let i = 0; i < Dlen; i++) {
        wMean += districts[i].votes * (mvTargetsByDist[districts[i].id]?.[pid] || 0);
      }
      wMean /= totalMvVotesAll;
      let wVar = 0;
      for (let i = 0; i < Dlen; i++) {
        const diff = (mvTargetsByDist[districts[i].id]?.[pid] || 0) - wMean;
        wVar += districts[i].votes * diff * diff;
      }
      const wStd = Math.sqrt(wVar / totalMvVotesAll);
      if (wStd > 1e-6) {
        mvStats.push({ pid, uVal, mean: wMean, std: wStd });
      }
    }
    if (mvStats.length > 0) {
      const normScale = Math.max(1, Math.sqrt(sumAbsU));
      for (let k = 0; k < cbCandIds.length; k++) {
        const cid = cbCandIds[k];
        let cMean = 0;
        for (let i = 0; i < Dlen; i++) {
          cMean += districts[i].votes * (cbTargetsByDist[districts[i].id]?.[cid] || 0);
        }
        cMean /= totalMvVotesAll;
        let cVar = 0;
        for (let i = 0; i < Dlen; i++) {
          const diff = (cbTargetsByDist[districts[i].id]?.[cid] || 0) - cMean;
          cVar += districts[i].votes * diff * diff;
        }
        const cStd = Math.sqrt(cVar / totalMvVotesAll);
        if (cStd <= 1e-6) continue;
        let rawTilt = 0;
        for (const ms of mvStats) {
          let cov = 0;
          for (let i = 0; i < Dlen; i++) {
            const did = districts[i].id;
            cov += districts[i].votes * ((mvTargetsByDist[did]?.[ms.pid] || 0) - ms.mean) * ((cbTargetsByDist[did]?.[cid] || 0) - cMean);
          }
          cov /= totalMvVotesAll;
          const corr = Math.max(-1, Math.min(1, cov / (ms.std * cStd)));
          rawTilt += corr * ms.uVal;
        }
        cbUserEarlyTilt[k] = Math.max(-1.05, Math.min(1.05, (rawTilt / normScale) * 1.05));
      }
    }
  }

  // Bileşik ilçe öncelik skoru S[i]: her aktif Meclis partisi için oy ağırlıklı Z-skoru (standart sapma normalize fazla oy)
  const D = districts.length;
  const rawScore = new Float64Array(D);
  let sumAbsCoeff = 0;
  let maxAbsCoeff = 0;

  if (activeMvBiasIds.length > 0 && totalMvVotesAll > 0) {
    for (const pid of activeMvBiasIds) {
      const w = effMvBias[pid];
      sumAbsCoeff += Math.abs(w);
      if (Math.abs(w) > maxAbsCoeff) maxAbsCoeff = Math.abs(w);
      let weightedSum = 0;
      for (let i = 0; i < D; i++) {
        weightedSum += districts[i].votes * (mvTargetsByDist[districts[i].id]?.[pid] || 0);
      }
      const mean = weightedSum / totalMvVotesAll;
      let varSum = 0;
      for (let i = 0; i < D; i++) {
        const diff = (mvTargetsByDist[districts[i].id]?.[pid] || 0) - mean;
        varSum += districts[i].votes * diff * diff;
      }
      const std = Math.sqrt(varSum / totalMvVotesAll + 1e-6);
      for (let i = 0; i < D; i++) {
        const share = mvTargetsByDist[districts[i].id]?.[pid] || 0;
        const zBounded = 3 * Math.tanh((share - mean) / (3 * std));
        rawScore[i] += w * zBounded;
      }
    }
  }

  // Bölgesel açılış dalgalarını ilçe öncelik skoruna ekle
  if (activeWaveRegions.length > 0) {
    for (const rId of activeWaveRegions) {
      const aw = Math.abs(effWaveByRegion[rId]);
      sumAbsCoeff += aw;
      if (aw > maxAbsCoeff) maxAbsCoeff = aw;
    }
    for (let i = 0; i < D; i++) {
      const wReg = effWaveByRegion[districts[i].region || 'Marmara'] || 0;
      if (Math.abs(wReg) >= 1e-6) rawScore[i] += wReg * 1.5;
    }
  }

  // Katsayı şiddet faktörü lambda in [0, 1] (-100..100 ölçeği) ve sıralama kuantili q[i] in [0, 1]
  const biasLambda = sumAbsCoeff > 1e-6
    ? Math.min(1, Math.pow((0.7 * maxAbsCoeff + 0.3 * Math.min(sumAbsCoeff, 200)) / 90, 0.75))
    : 0;

  const r1Arr = new Float64Array(D);
  const r2Arr = new Float64Array(D);
  const jitterArr = new Float64Array(D);
  for (let i = 0; i < D; i++) {
    r1Arr[i] = schedRng();
    r2Arr[i] = schedRng();
    // [-1.5, +1.5] merkezli deterministik gürültü
    jitterArr[i] = (schedRng() + schedRng() - 1.0) * 1.5;
  }

  const distPriorityQuantile = new Float64Array(D);
  if (biasLambda > 0 && D > 1) {
    let sMean = 0;
    for (let i = 0; i < D; i++) sMean += rawScore[i];
    sMean /= D;
    let sVar = 0;
    for (let i = 0; i < D; i++) {
      const dS = rawScore[i] - sMean;
      sVar += dS * dS;
    }
    const sStd = Math.sqrt(sVar / D);

    const rankedIndices = new Array(D);
    const blendedScore = new Float64Array(D);
    const minChaosJitter = 0.05 + EN_BROADCAST_CHAOS_COEFF * 0.85;
    for (let i = 0; i < D; i++) {
      const zS = sStd > 1e-9 ? (rawScore[i] - sMean) / sStd : 0;
      const chaosNudge = (chaosRng() + chaosRng() - 1.0) * 1.35;
      blendedScore[i] = biasLambda * zS + (1 - biasLambda) * jitterArr[i] + minChaosJitter * chaosNudge;
      rankedIndices[i] = i;
    }
    rankedIndices.sort((a, b) => blendedScore[b] - blendedScore[a]);
    for (let rank = 0; rank < D; rank++) {
      distPriorityQuantile[rankedIndices[rank]] = rank / (D - 1);
    }
  }

  const schedule = new Array(D);
  const mvCumByIdx = hasMv ? new Array(D) : null;
  const cbCumByIdx = cbActive ? new Array(D) : null;

  for (let i = 0; i < D; i++) {
    const d = districts[i];
    const r1 = r1Arr[i];
    const r2 = r2Arr[i];
    const isMetro = d.votes > 90000;
    const isSmall = d.votes < 12000;

    // Temel (nötr) açılma penceresi: bazı küçük ilçeler 0'dan başlar, metropoller sona kadar sürer
    let baseStartP = i % 9 === 0 ? 0.0 : isSmall ? r1 * 0.22 : isMetro ? 0.06 + r1 * 0.34 : 0.02 + r1 * 0.32;
    const baseSpan = isSmall ? 0.32 + r2 * 0.38 : isMetro ? 0.45 + r2 * 0.45 : 0.38 + r2 * 0.50;
    let baseEndP = Math.min(1.0, Math.max(baseStartP + 0.22, baseStartP + baseSpan));
    if (isMetro || i % 7 === 0) baseEndP = Math.max(baseEndP, 0.90 + r2 * 0.10);
    if (baseStartP > 0.68) baseStartP = 0.68;

    let startP = baseStartP;
    let endP = baseEndP;
    let ratePow = 1.0;

    if (biasLambda > 0) {
      const q = distPriorityQuantile[i];
      // Yüksek öncelikli ilçeler (q -> 0) erken başlar, hızlı dolar; düşük öncelikliler (q -> 1) geç başlar, yavaş dolar
      let prioStartP = q < 0.025 ? 0.0 : Math.pow(q, 1.25) * 0.60 + r1 * 0.04;
      if (prioStartP > 0.70) prioStartP = 0.70;
      const prioSpan = 0.20 + 0.28 * q + 0.08 * r2;
      let prioEndP = Math.min(1.0, Math.max(prioStartP + 0.18, prioStartP + prioSpan));
      if (q > 0.68) {
        prioEndP = Math.max(prioEndP, 0.90 + (q - 0.68) * 0.30);
        if (prioEndP > 1.0) prioEndP = 1.0;
      }
      const prioRatePow = 0.50 + 1.35 * q; // 0.50 (çok hızlı giriş) .. 1.85 (geç/yavaş giriş)

      startP = (1 - biasLambda) * baseStartP + biasLambda * prioStartP;
      endP = (1 - biasLambda) * baseEndP + biasLambda * prioEndP;
      if (endP < startP + 0.16) endP = Math.min(1.0, startP + 0.16);
      ratePow = (1 - biasLambda) * 1.0 + biasLambda * prioRatePow;
    }

    // Arka plan kaos katsayısı ile her yeni yayında ilçe açılma anı ve hızına hafif varyasyon ekle
    const cStartShift = (chaosRng() - 0.5) * EN_BROADCAST_CHAOS_COEFF * 0.36;
    const cEndShift = (chaosRng() - 0.5) * EN_BROADCAST_CHAOS_COEFF * 0.48;
    const cRateMult = 1 + (chaosRng() - 0.5) * EN_BROADCAST_CHAOS_COEFF * 1.6;
    startP = Math.max(0, Math.min(0.72, startP > 0 ? startP + cStartShift : Math.max(0, cStartShift * 0.4)));
    endP = Math.max(startP + 0.15, Math.min(1.0, endP + cEndShift));
    ratePow = Math.max(0.38, Math.min(2.2, ratePow * cRateMult));

    schedule[i] = { startP, endP, ratePow };

    if (hasMv) {
      mvCumByIdx[i] = buildDistrictBatchCumSums(d.id, mvTargetsByDist[d.id], simPartyIds, broadcastSeed, d.votes, mvEarlyTilt, mvUserEarlyTilt);
    }
    if (cbActive) {
      cbCumByIdx[i] = buildDistrictBatchCumSums(
        `cb_${activeRound}_${d.id}`,
        cbTargetsByDist[d.id],
        cbCandIds,
        broadcastSeed ^ 0x51f2,
        cbVotesByDist[d.id] || d.votes,
        cbEarlyTilt,
        cbUserEarlyTilt,
        cbSimpleProvTargets[d.provId] || null,
      );
    }
  }

  // Tüm ayar kombinasyonlarında:
  // 1) %1 genel sandık açılmadan önce 81 ilin tamamında en az 1 ilçe veri girişine başlasın
  // 2) %5 genel sandık açılmadan önce 973 ilçenin tamamında veri girişi başlamış olsun
  const totalDenomForSched = hasMv ? totalMvVotesAll : totalCbVotesAll;
  if (D > 0 && totalDenomForSched > 0) {
    const distWeights = new Float64Array(D);
    const provBestIdx = {};
    for (let i = 0; i < D; i++) {
      const d = districts[i];
      distWeights[i] = hasMv ? d.votes : (cbVotesByDist[d.id] || d.votes);
      const curBest = provBestIdx[d.provId];
      if (curBest === undefined) {
        provBestIdx[d.provId] = i;
      } else if (biasLambda > 0) {
        if (distPriorityQuantile[i] < distPriorityQuantile[curBest]) provBestIdx[d.provId] = i;
      } else {
        if (schedule[i].startP < schedule[curBest].startP - 1e-9 ||
           (Math.abs(schedule[i].startP - schedule[curBest].startP) <= 1e-9 && distWeights[i] < distWeights[curBest])) {
          provBestIdx[d.provId] = i;
        }
      }
    }
    const earlyProvRepSet = new Set(Object.values(provBestIdx));

    const openPctAtP = (pVal) => {
      if (pVal <= 0) return 0;
      if (pVal >= 1) return 100;
      let sum = 0;
      for (let i = 0; i < D; i++) {
        const o = enComputeDistrictOpenFrac(schedule[i], pVal);
        if (o > 0) sum += distWeights[i] * o;
      }
      return (sum / totalDenomForSched) * 100;
    };

    const findPForTargetPct = (targetPct) => {
      let lo = 0;
      let hi = 1;
      for (let iter = 0; iter < 36; iter++) {
        const mid = 0.5 * (lo + hi);
        if (openPctAtP(mid) < targetPct) lo = mid;
        else hi = mid;
      }
      return hi;
    };

    const ensureDistrictOpenAt = (idx, pLimit, minFrac) => {
      const sc = schedule[idx];
      if (!sc || !(pLimit > 0)) return;
      if (enComputeDistrictOpenFrac(sc, pLimit) >= minFrac) return;
      const rp = sc.ratePow || 1;
      const reqBase = Math.pow(minFrac, 1 / rp);
      const reqLin = enInvertBaseOpenCurve(reqBase);
      const maxStart = (pLimit - reqLin * sc.endP) / Math.max(1e-6, 1 - reqLin);
      if (maxStart >= 0) {
        sc.startP = Math.min(sc.startP, maxStart * 0.94);
        if (sc.endP < sc.startP + 0.12) sc.endP = Math.min(1.0, sc.startP + 0.12);
      } else {
        sc.startP = 0;
        const lin0 = Math.min(1, pLimit / Math.max(1e-6, sc.endP));
        const b0 = 0.4 * lin0 + 0.6 * enSmoothstep(lin0);
        if (b0 > minFrac && b0 < 1) {
          const maxRp = (Math.log(minFrac) / Math.log(b0)) * 0.92;
          sc.ratePow = Math.max(0.25, Math.min(rp, maxRp));
        } else if (b0 <= minFrac) {
          const neededLin = Math.max(1e-4, enInvertBaseOpenCurve(Math.pow(minFrac, 1 / Math.min(1, rp))));
          sc.endP = Math.max(0.05, Math.min(sc.endP, pLimit / neededLin));
          sc.ratePow = Math.min(1, rp);
        }
      }
    };

    for (let pass = 0; pass < 5; pass++) {
      const p1 = findPForTargetPct(0.90);
      const p5 = Math.max(p1 + 1e-4, findPForTargetPct(4.65));
      for (const repIdx of earlyProvRepSet) {
        const cap1 = p1 * (0.20 + 0.68 * r1Arr[repIdx]);
        ensureDistrictOpenAt(repIdx, cap1, 0.0014);
      }
      for (let i = 0; i < D; i++) {
        if (earlyProvRepSet.has(i)) continue;
        const orderPos = biasLambda > 0 ? distPriorityQuantile[i] : r1Arr[i];
        const cap5 = p1 + (p5 - p1) * (0.08 + 0.80 * orderPos);
        ensureDistrictOpenAt(i, cap5, 0.0014);
      }
    }
    // Son güvenlik doğrulaması (%0.98'de 81 il, %4.92'de 973 ilçe kesin açık)
    const p1Safe = findPForTargetPct(0.98);
    const p5Safe = Math.max(p1Safe + 1e-4, findPForTargetPct(4.92));
    for (const repIdx of earlyProvRepSet) {
      ensureDistrictOpenAt(repIdx, p1Safe, 0.0012);
    }
    for (let i = 0; i < D; i++) {
      ensureDistrictOpenAt(i, p5Safe, 0.0012);
    }
  }

  // Bir ilçe index -> ilçe objesi & birim eşlemesi
  const distIndexById = {};
  districts.forEach((d, idx) => { distIndexById[d.id] = idx; });
  for (const u of units) {
    u.distIndices = (u.districtIds || []).map((id) => distIndexById[id]).filter((idx) => idx !== undefined);
    u.totalVotes = u.distIndices.reduce((a, idx) => a + districts[idx].votes, 0);
  }
  const provMetaById = {};
  for (const prov of PROVINCES) {
    const pDists = distsByProvId[prov.id] || [];
    const dIndices = pDists.map((d) => distIndexById[d.id]).filter((idx) => idx !== undefined);
    const totalMvVotes = dIndices.reduce((a, idx) => a + districts[idx].votes, 0);
    const totalCbVotes = cbActive ? dIndices.reduce((a, idx) => a + (cbVotesByDist[districts[idx].id] || districts[idx].votes), 0) : totalMvVotes;
    provMetaById[prov.id] = {
      prov,
      dIndices,
      totalMvVotes,
      totalCbVotes,
      units: unitsByProvId[prov.id] || [],
    };
  }

  const regionMetaById = {};
  for (const r of EN_GEO_REGIONS) {
    const rProvs = PROVINCES.filter((p) => (p.region || 'Marmara') === r.id);
    const provIds = rProvs.map((p) => p.id);
    const dIndices = [];
    let regMvVotes = 0;
    let regCbVotes = 0;
    let regSeats = 0;
    for (const p of rProvs) {
      const pm = provMetaById[p.id];
      if (!pm) continue;
      regMvVotes += pm.totalMvVotes;
      regCbVotes += pm.totalCbVotes;
      regSeats += Number(p.mv) || 0;
      for (const idx of pm.dIndices) dIndices.push(idx);
    }
    regionMetaById[r.id] = {
      id: r.id,
      short: r.short,
      color: r.color,
      provIds,
      dIndices,
      totalMvVotes: regMvVotes,
      totalCbVotes: regCbVotes,
      totalSeats: regSeats,
    };
  }

  const broadcast = {
    id: `en_${Date.now()}`,
    mode: effectiveMode,
    returnMode: options.returnMode || mode,
    hasMv,
    hasCb: cbActive,
    activeRound,
    cbIsRunoff,
    seatSystem,
    durationSec,
    totalFrames,
    parties,
    partyById,
    activePartyIds,
    simParties,
    simPartyIds,
    njlPartnerMap,
    passiveJlMap,
    alliances,
    allianceMode,
    thresholdEnabled,
    thresholdPct,
    nationalJointPlans,
    regionalJointMap,
    regionalBaseMergeMap,
    hasJointList: Object.keys(nationalJointPlans || {}).length > 0 || Object.keys(regionalJointMap || {}).length > 0,
    jointListMainPartyIds: Array.from(new Set([
      ...Object.values(nationalJointPlans || {}).map((p) => p?.mainPartyId).filter(Boolean),
      ...Object.values(regionalJointMap || {}).map((r) => r?.mainPartyId).filter(Boolean),
    ])),
    cbCandidates,
    cbCandIds,
    cbCandById,
    districts,
    distById,
    distIndexById,
    units,
    unitById,
    provMetaById,
    regionMetaById,
    totalMvVotesAll,
    totalCbVotesAll,
    cbVotesByDist,
    schedule,
    broadcastSeed,
    chaosCoeff: EN_BROADCAST_CHAOS_COEFF,
    biasMeta: {
      activeCount: activeMvBiasIds.length,
      earlyActiveCount: activeMvEarlyIds.length,
      biasLambda,
      effMvBias,
      effMvEarlyBias,
    },
    regionalMeta: {
      activeWaveCount: activeWaveRegions.length,
      activeShockCount: activeShockRegions.length,
      effWaveByRegion,
      effShockByRegion,
      effShockPartyId,
    },
    mvCumByIdx,
    cbCumByIdx,
    sim,
    presSim,
    presCanRunoff: Boolean(presSim && !presSim.firstRoundWinner && presSim.runoff),
    frameCache: new Array(totalFrames + 1),
    zeroMvDistCache: hasMv ? new Array(districts.length) : null,
    fullMvDistCache: hasMv ? new Array(districts.length) : null,
    zeroCbDistCache: cbActive ? new Array(districts.length) : null,
    fullCbDistCache: cbActive ? new Array(districts.length) : null,
    zeroMvVotes: Object.fromEntries(activePartyIds.map((pid) => [pid, 0])),
    zeroCbVotes: Object.fromEntries(cbCandIds.map((cid) => [cid, 0])),
    banConfig: {
      enabled: Boolean(options.banEnabled !== undefined ? options.banEnabled : enState.banEnabled),
      mode: (options.banMode === 'time' || options.banMode === 'pct' || options.banMode === 'either')
        ? options.banMode
        : (enState.banMode || 'either'),
      timeMin: enParseTimeToMinutes(options.banTimeMin !== undefined ? options.banTimeMin : enState.banTimeMin) ?? (19 * 60),
      pct: Math.max(1, Math.min(100, Number(options.banPct !== undefined ? options.banPct : enState.banPct) || 10)),
    },
    banManualLifted: false,
    banLiftedNoticeDismissed: false,
    projEnabled: Boolean(options.projEnabled !== undefined ? options.projEnabled : enState.projEnabled),
    _banPctRatioCache: {},
    _projCache: {},
    _projLastU: -1,
    _projLastRes: null,
    tsBallotCache: {},
    milestones: [],
  };

  // Canlı projeksiyon için ilçe 2023 baz vektörlerini (hedef oylardan tamamen bağımsız) ön-hesapla
  const Dcnt = districts.length;
  const mvSimK = simPartyIds.length;
  const mvBaseArrays = new Array(Dcnt);
  const cbBaseArrays = cbActive ? new Array(Dcnt) : null;
  const cbCandK = cbCandIds.length;

  for (let i = 0; i < Dcnt; i++) {
    const d = districts[i];
    const mvB = new Float64Array(mvSimK);
    let mSum = 0;
    for (let k = 0; k < mvSimK; k++) {
      const pid = simPartyIds[k];
      let v = Math.max(0, Number(d.mvEffBase?.[pid]) || 0);
      // Ortak liste veya bölgesel birleşme ortaklarının baz oylarını ana partiye ekle
      for (const p of parties) {
        if (njlPartnerMap[p.id] === pid) {
          v += Math.max(0, Number(d.mvEffBase?.[p.id]) || 0);
        }
      }
      mvB[k] = v;
      mSum += v;
    }
    if (mSum > 1e-9) {
      const inv = 100 / mSum;
      for (let k = 0; k < mvSimK; k++) mvB[k] *= inv;
    } else if (mvSimK > 0) {
      mvB.fill(100 / mvSimK);
    }
    mvBaseArrays[i] = mvB;

    if (cbActive && cbBaseArrays) {
      const cbB = new Float64Array(cbCandK);
      let cSum = 0;
      for (const p of parties) {
        const pv = Math.max(0, Number(d.mvEffBase?.[p.id]) || 0);
        if (pv <= 0) continue;
        if (resolvePartyToCbVec) {
          const vec = resolvePartyToCbVec(p.id);
          for (let k = 0; k < cbCandK; k++) {
            cbB[k] += pv * (vec[cbCandIds[k]] || 0);
          }
        } else if (cbCandK > 0) {
          const share = pv / cbCandK;
          for (let k = 0; k < cbCandK; k++) cbB[k] += share;
        }
      }
      for (let k = 0; k < cbCandK; k++) cSum += cbB[k];
      if (cSum > 1e-9) {
        const inv = 100 / cSum;
        for (let k = 0; k < cbCandK; k++) cbB[k] *= inv;
      } else if (cbCandK > 0) {
        cbB.fill(100 / cbCandK);
      }
      cbBaseArrays[i] = cbB;
    }
  }
  broadcast.mvBaseArrays = mvBaseArrays;
  broadcast.cbBaseArrays = cbBaseArrays;

  // Başlangıç ve kaba dönüm noktalarını tara (canlı akış haber bandı için gerçek olaylar)
  broadcast.milestones = computeBroadcastMilestones(broadcast);
  return broadcast;
}

/* ---------- Canlı Projeksiyon & Daralan Güven Aralığı Motoru ---------- */

function enInvNormCdf(p) {
  const x = Math.max(1e-5, Math.min(1 - 1e-5, p));
  if (x < 0.5) return -enInvNormCdf(1 - x);
  const t = Math.sqrt(-2 * Math.log(1 - x));
  const c0 = 2.515517;
  const c1 = 0.802853;
  const c2 = 0.010328;
  const d1 = 1.432788;
  const d2 = 0.189269;
  const d3 = 0.001308;
  return t - (c0 + c1 * t + c2 * t * t) / (1 + d1 * t + d2 * t * t + d3 * t * t * t);
}

const EN_PROJ_SWEEP_COUNT = 25;
const EN_PROJ_SWEEP_Z = (() => {
  // 25 deterministik, sıfır merkezli simetrik z-vektörü (titreşimsiz güven bandı)
  const cols = 16;
  const half = (EN_PROJ_SWEEP_COUNT - 1) / 2; // 12 pozitif + 12 negatif + merkez 0
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53];
  const mat = new Array(EN_PROJ_SWEEP_COUNT);
  mat[0] = new Float64Array(cols);
  for (let s = 1; s <= half; s++) {
    const pos = new Float64Array(cols);
    const neg = new Float64Array(cols);
    for (let c = 0; c < cols; c++) {
      // Halton / van der Corput tabanlı tabakalı normal örnekler
      let n = s + c * 7;
      const base = primes[c % primes.length];
      let f = 1;
      let r = 0;
      while (n > 0) {
        f /= base;
        r += f * (n % base);
        n = Math.floor(n / base);
      }
      const q = 0.5 + (r - 0.5) * 0.92;
      const z = enInvNormCdf(q);
      pos[c] = z;
      neg[c] = -z;
    }
    mat[s * 2 - 1] = pos;
    mat[s * 2] = neg;
  }
  return mat;
})();

function enQuantileSorted(arr, q) {
  if (!arr || arr.length === 0) return 0;
  const pos = Math.max(0, Math.min(1, q)) * (arr.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(arr.length - 1, lo + 1);
  const frac = pos - lo;
  return arr[lo] * (1 - frac) + arr[hi] * frac;
}

function computeEnLiveProjection(bc, frame) {
  if (!bc || !frame) return null;
  const uTime = Math.max(0, Math.min(1, Number(frame.uTime) || 0));
  const isDiscrete = Math.abs(frame.frameIdx - Math.round(frame.frameIdx)) < 1e-6;
  const fKey = isDiscrete ? Math.round(frame.frameIdx) : -1;
  if (fKey >= 0 && bc._projCache?.[fKey]) {
    return bc._projCache[fKey];
  }
  const nowMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  if (
    ((enState.isPlaying && enState.updateMode === 'continuous') || enState.isScrubbing) &&
    bc._projLastRes &&
    uTime < 1 - 1e-6 &&
    Math.abs(uTime - bc._projLastU) < 0.015 &&
    nowMs - enProjLastRenderMs < 150
  ) {
    return bc._projLastRes;
  }

  const S = EN_PROJ_SWEEP_COUNT;
  const districts = bc.districts;
  const distOpenFrac = frame.distOpenFrac;
  const mvBaseArrays = bc.mvBaseArrays;
  const cbBaseArrays = bc.cbBaseArrays;
  const openPct = Number(frame.overallOpenPct || 0);
  const isFinal = openPct >= 99.92 || uTime >= 1 - 1e-6;

  // ---- 1) TBMM Projeksiyonu ----
  let mvProj = null;
  if (bc.hasMv && frame.mv && mvBaseArrays) {
    const mv = frame.mv;
    const units = bc.units;
    const U = units.length;
    const simIds = bc.simPartyIds;
    const K = simIds.length;
    const actIds = bc.activePartyIds;
    const parties = bc.parties;
    const njlPartnerMap = bc.njlPartnerMap || {};

    // Ulusal açılmış baz ve gözlenen oy farkı (erken açılış önyargısını düzeltme için)
    const natObsBase = new Float64Array(K);
    let natOpenWeight = 0;
    const unitOpenFrac = new Float64Array(U);
    const unitMeanShares = new Array(U);
    const unitObsShares = new Array(U);
    const unitObsBase = new Array(U);
    const unitRemBase = new Array(U);

    for (let ui = 0; ui < U; ui++) {
      const u = units[ui];
      const uRes = mv.unitResults[u.id];
      const uTotal = Math.max(1, u.totalVotes);
      let wOpen = 0;
      let wRem = 0;
      const oB = new Float64Array(K);
      const rB = new Float64Array(K);
      const obs = new Float64Array(K);
      const dIdxs = u.distIndices;

      for (let j = 0; j < dIdxs.length; j++) {
        const dIdx = dIdxs[j];
        const o = Math.max(0, Math.min(1, distOpenFrac[dIdx] || 0));
        const dv = districts[dIdx].votes;
        const ov = dv * o;
        const rv = dv * (1 - o);
        const bArr = mvBaseArrays[dIdx];
        if (ov > 1e-9) {
          wOpen += ov;
          for (let k = 0; k < K; k++) {
            const add = bArr[k] * ov;
            oB[k] += add;
            natObsBase[k] += add;
          }
        }
        if (rv > 1e-9) {
          wRem += rv;
          for (let k = 0; k < K; k++) rB[k] += bArr[k] * rv;
        }
      }
      natOpenWeight += wOpen;
      const ofrac = Math.max(0, Math.min(1, wOpen / uTotal));
      unitOpenFrac[ui] = ofrac;

      if (wOpen > 1e-9) {
        const invO = 1 / wOpen;
        for (let k = 0; k < K; k++) {
          oB[k] *= invO;
          obs[k] = Number(uRes?.simVotes?.[simIds[k]]) || 0;
        }
      }
      if (wRem > 1e-9) {
        const invR = 1 / wRem;
        for (let k = 0; k < K; k++) rB[k] *= invR;
      }
      unitObsShares[ui] = obs;
      unitObsBase[ui] = oB;
      unitRemBase[ui] = rB;
    }

    const natOpenFrac = Math.max(0, Math.min(1, openPct / 100));
    const natTrust = natOpenFrac / (natOpenFrac + 0.035);
    const natDelta = new Float64Array(K);
    if (natOpenWeight > 1e-9) {
      const invN = 1 / natOpenWeight;
      for (let k = 0; k < K; k++) {
        const obsN = Number(mv.natVotes?.[simIds[k]]) || 0;
        const baseN = natObsBase[k] * invN;
        natDelta[k] = (obsN - baseN) * natTrust;
      }
    }

    // Birim bazlı ortalama final tahmini
    for (let ui = 0; ui < U; ui++) {
      const ofrac = unitOpenFrac[ui];
      const obs = unitObsShares[ui];
      const oB = unitObsBase[ui];
      const rB = unitRemBase[ui];
      const mean = new Float64Array(K);
      if (ofrac >= 0.9992 || isFinal) {
        for (let k = 0; k < K; k++) mean[k] = obs[k];
      } else {
        const wUnit = ofrac / (ofrac + 0.10);
        let remSum = 0;
        const remEst = new Float64Array(K);
        for (let k = 0; k < K; k++) {
          const unitD = ofrac > 1e-6 ? (obs[k] - oB[k]) : natDelta[k];
          const delta = wUnit * unitD + (1 - wUnit) * natDelta[k];
          const v = Math.max(0.02, rB[k] + delta);
          remEst[k] = v;
          remSum += v;
        }
        const remNorm = remSum > 1e-9 ? 100 / remSum : 0;
        let totSum = 0;
        for (let k = 0; k < K; k++) {
          const v = ofrac * obs[k] + (1 - ofrac) * (remEst[k] * remNorm);
          mean[k] = v;
          totSum += v;
        }
        if (totSum > 1e-9) {
          const invT = 100 / totSum;
          for (let k = 0; k < K; k++) mean[k] *= invT;
        }
      }
      unitMeanShares[ui] = mean;
    }

    const remGlobal = Math.max(0, 1 - natOpenFrac);
    // Açılan sandık arttıkça daralan güven aralığı çarpanı
    const spreadGlobal = isFinal ? 0 : Math.sqrt(remGlobal) * (0.42 + 0.58 * remGlobal);

    // Kümülatif süpürme çıktıları (Ayrı: dağıtılmış, Birleşik: ana partide ham)
    const sweepPctByPid = {};
    const sweepSeatsByPid = {};
    const sweepRawSeatsByPid = {};
    for (const p of parties) {
      if (njlPartnerMap[p.id]) continue;
      sweepPctByPid[p.id] = new Float64Array(S);
      sweepSeatsByPid[p.id] = new Float64Array(S);
      sweepRawSeatsByPid[p.id] = new Float64Array(S);
    }
    // Ortak liste ortakları için de koltuk dizisi
    for (const p of parties) {
      if (njlPartnerMap[p.id]) {
        sweepSeatsByPid[p.id] = new Float64Array(S);
        sweepRawSeatsByPid[p.id] = new Float64Array(S);
      }
    }

    const natPlanList = Object.values(bc.nationalJointPlans || {});
    const totalMvVotesAll = Math.max(1, bc.totalMvVotesAll);

    if (isFinal) {
      for (const p of parties) {
        if (!njlPartnerMap[p.id]) {
          sweepPctByPid[p.id].fill(Number(mv.natVotes?.[p.id]) || 0);
        }
        if (sweepSeatsByPid[p.id]) {
          sweepSeatsByPid[p.id].fill(Number(mv.seatsTotal?.[p.id]) || 0);
        }
        if (sweepRawSeatsByPid[p.id]) {
          sweepRawSeatsByPid[p.id].fill(Number(mv.rawSeatsTotal?.[p.id] ?? mv.seatsTotal?.[p.id]) || 0);
        }
      }
    } else {
      const unitVoteWeights = new Float64Array(U);
      for (let ui = 0; ui < U; ui++) unitVoteWeights[ui] = units[ui].totalVotes / totalMvVotesAll;

      const P_ACT = actIds.length;
      const actIdxByPid = {};
      for (let p = 0; p < P_ACT; p++) actIdxByPid[actIds[p]] = p;
      const simIdxByActIdx = new Int32Array(P_ACT).fill(-1);
      const actIdxBySimIdx = new Int32Array(K);
      for (let k = 0; k < K; k++) {
        const aIdx = actIdxByPid[simIds[k]];
        actIdxBySimIdx[k] = aIdx;
        simIdxByActIdx[aIdx] = k;
      }
      const sweepPctVec = new Array(P_ACT);
      const sweepSeatVec = new Array(P_ACT);
      const sweepRawSeatVec = new Array(P_ACT);
      for (let p = 0; p < P_ACT; p++) {
        const pid = actIds[p];
        sweepPctVec[p] = sweepPctByPid[pid] || null;
        sweepSeatVec[p] = sweepSeatsByPid[pid] || null;
        sweepRawSeatVec[p] = sweepRawSeatsByPid[pid] || null;
      }

      const unitJointPlans = new Array(U);
      for (let ui = 0; ui < U; ui++) {
        const uid = units[ui].id;
        const jls = [];
        const rj = bc.regionalJointMap?.[uid];
        if (rj && Array.isArray(rj.slots) && actIdxByPid[rj.mainPartyId] !== undefined) {
          jls.push({
            mainIdx: actIdxByPid[rj.mainPartyId],
            slotIdxs: Int32Array.from(rj.slots.map((sl) => actIdxByPid[sl.partyId] ?? -1)),
          });
        }
        for (let pi = 0; pi < natPlanList.length; pi++) {
          const plan = natPlanList[pi];
          if (rj && rj.mainPartyId === plan.mainPartyId) continue;
          const up = plan.byUnit?.[uid];
          if (up && Array.isArray(up.slots) && actIdxByPid[plan.mainPartyId] !== undefined) {
            jls.push({
              mainIdx: actIdxByPid[plan.mainPartyId],
              slotIdxs: Int32Array.from(up.slots.map((sl) => actIdxByPid[sl.partyId] ?? -1)),
            });
          }
        }
        unitJointPlans[ui] = jls;
      }

      const useMilliBakiye = bc.seatSystem === 'milliBakiye' && typeof computeMilliBakiye === 'function';
      const unitVotesFlat = new Float64Array(U * K);
      const uSeatsVec = new Int32Array(P_ACT);
      const entVotesVec = new Float64Array(P_ACT);
      const entSeatsVec = new Int32Array(P_ACT);
      const innerSeatsVec = new Int32Array(P_ACT);
      const poolActIdxs = new Int32Array(P_ACT);
      const poolSimIdxs = new Int32Array(P_ACT);
      const entIsAlliance = new Uint8Array(P_ACT);
      const entSingleActIdx = new Int32Array(P_ACT);
      const entMembersList = new Array(P_ACT);

      for (let s = 0; s < S; s++) {
        const zVec = EN_PROJ_SWEEP_Z[s];
        const natSharesS = {};
        for (let p = 0; p < P_ACT; p++) natSharesS[actIds[p]] = 0;
        const unitSharesList = useMilliBakiye ? new Array(U) : null;

        for (let ui = 0; ui < U; ui++) {
          const u = units[ui];
          const mean = unitMeanShares[ui];
          const ofrac = unitOpenFrac[ui];
          const remU = Math.max(0, 1 - ofrac);
          const spreadU = Math.sqrt(remU) * (0.42 + 0.58 * remU);
          const uOff = ui * K;
          let uSum = 0;
          const regShift = (u.provId % 7) + 3;
          const spreadMix = 0.65 * spreadGlobal + 0.35 * spreadU;
          for (let k = 0; k < K; k++) {
            const baseV = mean[k];
            const natZ = zVec[k % 12];
            const regZ = zVec[(k + regShift) % 16];
            const scalePp = (1.15 + 0.42 * Math.sqrt(baseV > 1 ? baseV : 1)) * spreadMix;
            const shocked = Math.max(0.01, baseV + scalePp * (0.72 * natZ + 0.38 * regZ));
            unitVotesFlat[uOff + k] = shocked;
            uSum += shocked;
          }
          const invU = uSum > 1e-9 ? 100 / uSum : 0;
          const uw = unitVoteWeights[ui];
          const uObj = useMilliBakiye ? {} : null;
          for (let k = 0; k < K; k++) {
            const pid = simIds[k];
            const normV = unitVotesFlat[uOff + k] * invU;
            unitVotesFlat[uOff + k] = normV;
            if (uObj) uObj[pid] = normV;
            natSharesS[pid] += normV * uw;
          }
          if (unitSharesList) unitSharesList[ui] = { id: u.id, mv: u.mv, simVotes: uObj };
        }

        for (let k = 0; k < K; k++) {
          const pid = simIds[k];
          if (sweepPctByPid[pid]) sweepPctByPid[pid][s] = natSharesS[pid];
        }

        const eCtx = typeof buildElectionEntities === 'function'
          ? buildElectionEntities(natSharesS, bc.thresholdEnabled, bc.alliances, bc.allianceMode, bc.thresholdPct, parties)
          : { eligibleIds: [], entities: [] };
        const aPool = (eCtx.eligibleIds || []).filter((pid) => !njlPartnerMap[pid]);
        const ents = (eCtx.entities || [])
          .map((e) => {
            if (e.type === 'alliance') {
              const mems = e.members.filter((m) => !njlPartnerMap[m]);
              if (mems.length === 0) return null;
              if (mems.length === 1) {
                const spid = mems[0];
                const pm = bc.partyById[spid];
                return { id: spid, type: 'party', name: pm?.name || e.name, short: pm?.short || spid, color: pm?.color || e.color, members: [spid] };
              }
              return { ...e, members: mems };
            }
            return njlPartnerMap[e.id] ? null : e;
          })
          .filter(Boolean);

        if (aPool.length > 0) {
          if (useMilliBakiye) {
            const mbRes = computeMilliBakiye(unitSharesList, (uu) => uu.simVotes, aPool, ents);
            for (let ui = 0; ui < U; ui++) {
              const uu = unitSharesList[ui];
              const mbSeatsObj = mbRes?.byProvince?.[uu.id]?.seats;
              if (!mbSeatsObj) continue;
              uSeatsVec.fill(0);
              for (let p = 0; p < P_ACT; p++) {
                const sv = mbSeatsObj[actIds[p]] || 0;
                uSeatsVec[p] = sv;
                if (sweepRawSeatVec[p]) sweepRawSeatVec[p][s] += sv;
              }
              const jls = unitJointPlans[ui];
              for (let ji = 0; ji < jls.length; ji++) {
                const jl = jls[ji];
                const won = uSeatsVec[jl.mainIdx];
                if (won > 0) {
                  uSeatsVec[jl.mainIdx] = 0;
                  const sIdxs = jl.slotIdxs;
                  for (let sl = 0; sl < won && sl < sIdxs.length; sl++) {
                    const sp = sIdxs[sl];
                    if (sp >= 0) uSeatsVec[sp]++;
                  }
                }
              }
              for (let p = 0; p < P_ACT; p++) {
                if (sweepSeatVec[p]) sweepSeatVec[p][s] += uSeatsVec[p];
              }
            }
          } else {
            const poolLen = aPool.length;
            for (let i = 0; i < poolLen; i++) {
              const aIdx = actIdxByPid[aPool[i]];
              poolActIdxs[i] = aIdx;
              poolSimIdxs[i] = simIdxByActIdx[aIdx];
            }
            const E = ents.length;
            let hasMulti = false;
            for (let e = 0; e < E; e++) {
              const ent = ents[e];
              if (ent.type === 'alliance' && ent.members.length > 1) {
                hasMulti = true;
                entIsAlliance[e] = 1;
                entMembersList[e] = ent.members.map((m) => {
                  const aIdx = actIdxByPid[m];
                  return { aIdx, sIdx: simIdxByActIdx[aIdx] };
                });
              } else {
                entIsAlliance[e] = 0;
                entSingleActIdx[e] = actIdxByPid[ent.id];
              }
            }

            for (let ui = 0; ui < U; ui++) {
              const mv = units[ui].mv;
              const uOff = ui * K;
              uSeatsVec.fill(0);

              if (!hasMulti) {
                for (let seat = 0; seat < mv; seat++) {
                  let bestA = -1;
                  let bestQ = -1;
                  for (let i = 0; i < poolLen; i++) {
                    const aIdx = poolActIdxs[i];
                    const sIdx = poolSimIdxs[i];
                    const v = sIdx >= 0 ? unitVotesFlat[uOff + sIdx] : 0;
                    const q = v / (uSeatsVec[aIdx] + 1);
                    if (q > bestQ) {
                      bestQ = q;
                      bestA = aIdx;
                    }
                  }
                  if (bestA >= 0) uSeatsVec[bestA]++;
                }
              } else {
                for (let e = 0; e < E; e++) {
                  entSeatsVec[e] = 0;
                  if (entIsAlliance[e]) {
                    let sum = 0;
                    const mems = entMembersList[e];
                    for (let m = 0; m < mems.length; m++) {
                      const sIdx = mems[m].sIdx;
                      if (sIdx >= 0) sum += unitVotesFlat[uOff + sIdx];
                    }
                    entVotesVec[e] = sum;
                  } else {
                    const sIdx = simIdxByActIdx[entSingleActIdx[e]];
                    entVotesVec[e] = sIdx >= 0 ? unitVotesFlat[uOff + sIdx] : 0;
                  }
                }

                for (let seat = 0; seat < mv; seat++) {
                  let bestE = -1;
                  let bestQ = -1;
                  for (let e = 0; e < E; e++) {
                    const v = entVotesVec[e];
                    const q = v / (entSeatsVec[e] + 1);
                    if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestE >= 0 && v > entVotesVec[bestE])) {
                      bestQ = q;
                      bestE = e;
                    }
                  }
                  if (bestE >= 0) entSeatsVec[bestE]++;
                }

                for (let e = 0; e < E; e++) {
                  const eTotal = entSeatsVec[e];
                  if (!entIsAlliance[e]) {
                    uSeatsVec[entSingleActIdx[e]] = eTotal;
                  } else {
                    const mems = entMembersList[e];
                    for (let m = 0; m < mems.length; m++) innerSeatsVec[mems[m].aIdx] = 0;
                    for (let seat = 0; seat < eTotal; seat++) {
                      let bestA = -1;
                      let bestV = 0;
                      let bestQ = -1;
                      for (let m = 0; m < mems.length; m++) {
                        const aIdx = mems[m].aIdx;
                        const sIdx = mems[m].sIdx;
                        const v = sIdx >= 0 ? unitVotesFlat[uOff + sIdx] : 0;
                        const q = v / (innerSeatsVec[aIdx] + 1);
                        if (q > bestQ + 1e-9 || (Math.abs(q - bestQ) <= 1e-9 && bestA >= 0 && v > bestV)) {
                          bestQ = q;
                          bestA = aIdx;
                          bestV = v;
                        }
                      }
                      if (bestA >= 0) innerSeatsVec[bestA]++;
                    }
                    for (let m = 0; m < mems.length; m++) {
                      const aIdx = mems[m].aIdx;
                      uSeatsVec[aIdx] = innerSeatsVec[aIdx];
                    }
                  }
                }
              }

              for (let p = 0; p < P_ACT; p++) {
                if (sweepRawSeatVec[p]) sweepRawSeatVec[p][s] += uSeatsVec[p];
              }
              const jls = unitJointPlans[ui];
              for (let ji = 0; ji < jls.length; ji++) {
                const jl = jls[ji];
                const won = uSeatsVec[jl.mainIdx];
                if (won > 0) {
                  uSeatsVec[jl.mainIdx] = 0;
                  const sIdxs = jl.slotIdxs;
                  for (let sl = 0; sl < won && sl < sIdxs.length; sl++) {
                    const sp = sIdxs[sl];
                    if (sp >= 0) uSeatsVec[sp]++;
                  }
                }
              }
              for (let p = 0; p < P_ACT; p++) {
                if (sweepSeatVec[p]) sweepSeatVec[p][s] += uSeatsVec[p];
              }
            }
          }
        }
      }
    }

    // Parti & ittifak istatistiklerini özetle
    const summarizeArr = (arr) => {
      const sorted = Float64Array.from(arr).sort((a, b) => a - b);
      const med = arr[0]; // Merkez simetrik nokta tahmini
      return {
        point: med,
        p5: enQuantileSorted(sorted, 0.05),
        p10: enQuantileSorted(sorted, 0.1),
        p90: enQuantileSorted(sorted, 0.9),
        p95: enQuantileSorted(sorted, 0.95),
      };
    };

    const buildPartyProjItems = (seatMapByPid, includePassiveWithSeats) => {
      const zeroPctArr = new Float64Array(S);
      return parties
        .map((p) => {
          const isPassive = Boolean(njlPartnerMap[p.id]);
          const seatArr = seatMapByPid[p.id];
          const seatStats = summarizeArr(seatArr);
          if (isPassive && (!includePassiveWithSeats || (seatStats.point <= 0 && seatStats.p95 <= 0))) {
            return null;
          }
          const pctArr = sweepPctByPid[p.id] || zeroPctArr;
          const pctStats = summarizeArr(pctArr);
          let majHits = 0;
          let qualHits = 0;
          let passHits = 0;
          for (let s = 0; s < S; s++) {
            if (seatArr[s] >= 301) majHits++;
            if (seatArr[s] >= 360) qualHits++;
            if (!bc.thresholdEnabled || pctArr[s] >= bc.thresholdPct || mv.thresholdIgnored) passHits++;
          }
          return {
            id: p.id,
            name: p.short,
            fullName: p.name,
            color: p.color,
            isAlliance: false,
            isNjlPartner: isPassive,
            njlMainId: njlPartnerMap[p.id] || null,
            projPct: pctStats.point,
            pctP5: pctStats.p5,
            pctLow: pctStats.p10,
            pctHigh: pctStats.p90,
            pctP95: pctStats.p95,
            projSeats: Math.round(seatStats.point),
            seatsP5: Math.round(seatStats.p5),
            seatsLow: Math.round(seatStats.p10),
            seatsHigh: Math.round(seatStats.p90),
            seatsP95: Math.round(seatStats.p95),
            majorityProb: (majHits / S) * 100,
            qualifiedProb: (qualHits / S) * 100,
            passProb: p.id === 'diger' || isPassive ? 0 : (passHits / S) * 100,
          };
        })
        .filter(Boolean)
        .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.projSeats - a.projSeats || b.projPct - a.projPct);
    };

    const buildAllianceProjItems = (seatMapByPid, basePartyItems) => {
      const out = [];
      const coveredAll = new Set();
      for (const all of bc.alliances || []) {
        const mems = (all.members || []).filter((pid) => pid !== 'diger' && bc.partyById[pid] && !coveredAll.has(pid));
        if (mems.length === 0) continue;
        mems.forEach((pid) => coveredAll.add(pid));
        const allPct = new Float64Array(S);
        const allSeats = new Float64Array(S);
        let majHits = 0;
        let qualHits = 0;
        let passHits = 0;
        for (let s = 0; s < S; s++) {
          let pSum = 0;
          let sSum = 0;
          for (const pid of mems) {
            if (sweepPctByPid[pid]) pSum += sweepPctByPid[pid][s];
            if (seatMapByPid[pid]) sSum += seatMapByPid[pid][s];
          }
          allPct[s] = pSum;
          allSeats[s] = sSum;
          if (sSum >= 301) majHits++;
          if (sSum >= 360) qualHits++;
          if (!bc.thresholdEnabled || pSum >= bc.thresholdPct || mv.thresholdIgnored) passHits++;
        }
        const pStats = summarizeArr(allPct);
        const sStats = summarizeArr(allSeats);
        out.push({
          id: all.id,
          name: all.name,
          fullName: all.name,
          color: all.color,
          isAlliance: true,
          projPct: pStats.point,
          pctP5: pStats.p5,
          pctLow: pStats.p10,
          pctHigh: pStats.p90,
          pctP95: pStats.p95,
          projSeats: Math.round(sStats.point),
          seatsP5: Math.round(sStats.p5),
          seatsLow: Math.round(sStats.p10),
          seatsHigh: Math.round(sStats.p90),
          seatsP95: Math.round(sStats.p95),
          majorityProb: (majHits / S) * 100,
          qualifiedProb: (qualHits / S) * 100,
          passProb: (passHits / S) * 100,
        });
      }
      for (const pi of basePartyItems) {
        if (coveredAll.has(pi.id)) continue;
        out.push({ ...pi, id: `solo_${pi.id}` });
      }
      out.sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.projSeats - a.projSeats || b.projPct - a.projPct);
      return out;
    };

    const partyItemsRaw = buildPartyProjItems(sweepSeatsByPid, true);
    const projJlP2M = enBuildPartnerToMain(mv.natJlDetails || [], mv.seatsTotal || {}, mv.natVotes || {}, bc);
    const partyItems = enOrderWithJlPartners(partyItemsRaw, projJlP2M, {
      getId: (x) => x.id,
      getSeats: (x) => x.projSeats || 0,
      getVal: (x) => x.projPct || 0,
      isDiger: (x) => enIsDigerId(x.id),
    });
    const allianceItems = buildAllianceProjItems(sweepSeatsByPid, partyItemsRaw);
    const rawPartyItems = buildPartyProjItems(sweepRawSeatsByPid, false);
    const rawAllianceItems = buildAllianceProjItems(sweepRawSeatsByPid, rawPartyItems);

    const nonDigerPartyItems = partyItems.filter((it) => !enIsDigerId(it.id));
    const topTwo = (nonDigerPartyItems.length > 0 ? nonDigerPartyItems : partyItems).slice(0, 2);
    const avgHalfWidth = topTwo.length > 0
      ? topTwo.reduce((acc, it) => acc + Math.max(0, (it.pctHigh - it.pctLow) * 0.5), 0) / topTwo.length
      : 0;
    const avgSeatHalf = topTwo.length > 0
      ? topTwo.reduce((acc, it) => acc + Math.max(0, (it.seatsHigh - it.seatsLow) * 0.5), 0) / topTwo.length
      : 0;

    mvProj = {
      isFinal,
      openPct,
      partyItems,
      allianceItems,
      rawPartyItems,
      rawAllianceItems,
      uncertaintyHalfPct: avgHalfWidth,
      uncertaintyHalfSeats: Math.round(avgSeatHalf),
      leaderMajorityProb: enPickNonDiger(partyItems)?.majorityProb || 0,
      allianceLeaderMajorityProb: enPickNonDiger(allianceItems)?.majorityProb || 0,
    };
  }

  // ---- 2) Cumhurbaşkanlığı Projeksiyonu ----
  let cbProj = null;
  if (bc.hasCb && frame.cb && cbBaseArrays) {
    const cb = frame.cb;
    const candIds = bc.cbCandIds;
    const K = candIds.length;
    const provs = PROVINCES;
    const P = provs.length;
    const totalCbAll = Math.max(1, bc.totalCbVotesAll);
    const provMean = new Array(P);
    const provWeights = new Float64Array(P);
    const provOpenFrac = new Float64Array(P);
    const natObsBase = new Float64Array(K);
    let natOpenW = 0;

    const pObsArr = new Array(P);
    const pObsBaseArr = new Array(P);
    const pRemBaseArr = new Array(P);

    for (let pi = 0; pi < P; pi++) {
      const prov = provs[pi];
      const meta = bc.provMetaById[prov.id];
      const pRes = cb.provinceResults[prov.id];
      const pTot = Math.max(1, meta.totalCbVotes);
      provWeights[pi] = pTot / totalCbAll;

      let wO = 0;
      let wR = 0;
      const oB = new Float64Array(K);
      const rB = new Float64Array(K);
      const obs = new Float64Array(K);

      for (let j = 0; j < meta.dIndices.length; j++) {
        const dIdx = meta.dIndices[j];
        const o = Math.max(0, Math.min(1, distOpenFrac[dIdx] || 0));
        const dv = bc.cbVotesByDist[districts[dIdx].id] || districts[dIdx].votes;
        const ov = dv * o;
        const rv = dv * (1 - o);
        const bArr = cbBaseArrays[dIdx];
        if (ov > 1e-9) {
          wO += ov;
          for (let k = 0; k < K; k++) {
            const add = bArr[k] * ov;
            oB[k] += add;
            natObsBase[k] += add;
          }
        }
        if (rv > 1e-9) {
          wR += rv;
          for (let k = 0; k < K; k++) rB[k] += bArr[k] * rv;
        }
      }
      natOpenW += wO;
      const ofrac = Math.max(0, Math.min(1, wO / pTot));
      provOpenFrac[pi] = ofrac;
      if (wO > 1e-9) {
        const invO = 1 / wO;
        for (let k = 0; k < K; k++) {
          oB[k] *= invO;
          obs[k] = Number(pRes?.simVotes?.[candIds[k]]) || 0;
        }
      }
      if (wR > 1e-9) {
        const invR = 1 / wR;
        for (let k = 0; k < K; k++) rB[k] *= invR;
      }
      pObsArr[pi] = obs;
      pObsBaseArr[pi] = oB;
      pRemBaseArr[pi] = rB;
    }

    const cbOpenFrac = Math.max(0, Math.min(1, Number(cb.nationalOpenPct || 0) / 100));
    const cbTrust = cbOpenFrac / (cbOpenFrac + 0.035);
    const natDelta = new Float64Array(K);
    if (natOpenW > 1e-9) {
      const invN = 1 / natOpenW;
      for (let k = 0; k < K; k++) {
        natDelta[k] = ((Number(cb.natVotes?.[candIds[k]]) || 0) - natObsBase[k] * invN) * cbTrust;
      }
    }

    for (let pi = 0; pi < P; pi++) {
      const ofrac = provOpenFrac[pi];
      const obs = pObsArr[pi];
      const oB = pObsBaseArr[pi];
      const rB = pRemBaseArr[pi];
      const mean = new Float64Array(K);
      if (ofrac >= 0.9992 || isFinal) {
        for (let k = 0; k < K; k++) mean[k] = obs[k];
      } else {
        const wProv = ofrac / (ofrac + 0.10);
        const remEst = new Float64Array(K);
        let rSum = 0;
        for (let k = 0; k < K; k++) {
          const pD = ofrac > 1e-6 ? (obs[k] - oB[k]) : natDelta[k];
          const delta = wProv * pD + (1 - wProv) * natDelta[k];
          const v = Math.max(0.05, rB[k] + delta);
          remEst[k] = v;
          rSum += v;
        }
        const remNorm = rSum > 1e-9 ? 100 / rSum : 0;
        let tSum = 0;
        for (let k = 0; k < K; k++) {
          const v = ofrac * obs[k] + (1 - ofrac) * (remEst[k] * remNorm);
          mean[k] = v;
          tSum += v;
        }
        if (tSum > 1e-9) {
          const invT = 100 / tSum;
          for (let k = 0; k < K; k++) mean[k] *= invT;
        }
      }
      provMean[pi] = mean;
    }

    const remGlobal = Math.max(0, 1 - cbOpenFrac);
    const spreadGlobal = isFinal ? 0 : Math.sqrt(remGlobal) * (0.42 + 0.58 * remGlobal);

    const sweepPctByCid = {};
    for (const cid of candIds) sweepPctByCid[cid] = new Float64Array(S);
    const win50Hits = new Int32Array(K);
    const leadHits = new Int32Array(K);
    let any50Hits = 0;

    if (isFinal) {
      let bestK = 0;
      let bestV = -1;
      for (let k = 0; k < K; k++) {
        const val = Number(cb.natVotes?.[candIds[k]]) || 0;
        sweepPctByCid[candIds[k]].fill(val);
        if (val > bestV) { bestV = val; bestK = k; }
      }
      leadHits[bestK] = S;
      if (bestV > 50.0) {
        win50Hits[bestK] = S;
        any50Hits = S;
      }
    } else {
      for (let s = 0; s < S; s++) {
        const zVec = EN_PROJ_SWEEP_Z[s];
        const natS = new Float64Array(K);
        for (let pi = 0; pi < P; pi++) {
          const mean = provMean[pi];
          const remP = Math.max(0, 1 - provOpenFrac[pi]);
          const spreadP = Math.sqrt(remP) * (0.42 + 0.58 * remP);
          const pw = provWeights[pi];
          const row = new Float64Array(K);
          let rSum = 0;
          for (let k = 0; k < K; k++) {
            const baseV = mean[k];
            const natZ = zVec[k % 12];
            const regZ = zVec[(k + (pi % 7) + 4) % 16];
            const scalePp = (1.1 + 0.36 * Math.sqrt(Math.max(1, baseV))) * (0.65 * spreadGlobal + 0.35 * spreadP);
            const shocked = Math.max(0.02, baseV + scalePp * (0.76 * natZ + 0.32 * regZ));
            row[k] = shocked;
            rSum += shocked;
          }
          const invR = rSum > 1e-9 ? 100 / rSum : 0;
          for (let k = 0; k < K; k++) {
            natS[k] += row[k] * invR * pw;
          }
        }
        let bestK = 0;
        let bestV = -1;
        for (let k = 0; k < K; k++) {
          sweepPctByCid[candIds[k]][s] = natS[k];
          if (natS[k] > bestV) { bestV = natS[k]; bestK = k; }
        }
        leadHits[bestK]++;
        if (bestV > 50.0) {
          win50Hits[bestK]++;
          any50Hits++;
        }
      }
    }

    const items = candIds
      .map((cid, k) => {
        const arr = sweepPctByCid[cid];
        const sorted = Float64Array.from(arr).sort((a, b) => a - b);
        const point = arr[0];
        const p5 = enQuantileSorted(sorted, 0.05);
        const p10 = enQuantileSorted(sorted, 0.1);
        const p90 = enQuantileSorted(sorted, 0.9);
        const p95 = enQuantileSorted(sorted, 0.95);
        return {
          id: cid,
          cand: bc.cbCandById[cid],
          projPct: point,
          pctP5: p5,
          pctLow: p10,
          pctHigh: p90,
          pctP95: p95,
          leadProb: (leadHits[k] / S) * 100,
          win50Plus1Prob: (win50Hits[k] / S) * 100,
        };
      })
      .sort((a, b) => b.projPct - a.projPct);

    const avgHalf = items.length > 0
      ? items.slice(0, 2).reduce((acc, it) => acc + Math.max(0, (it.pctHigh - it.pctLow) * 0.5), 0) / Math.min(2, items.length)
      : 0;
    const firstRoundFinishProb = (any50Hits / S) * 100;

    cbProj = {
      isFinal,
      cbIsRunoff: Boolean(bc.cbIsRunoff),
      openPct: Number(cb.nationalOpenPct || 0),
      items,
      uncertaintyHalfPct: avgHalf,
      firstRoundFinishProb,
      runoffProb: Math.max(0, 100 - firstRoundFinishProb),
    };
  }

  const out = { mv: mvProj, cb: cbProj, openPct, uTime };
  bc._projLastU = uTime;
  bc._projLastRes = out;
  enProjLastRenderMs = nowMs;
  if (fKey >= 0) {
    if (!bc._projCache) bc._projCache = {};
    bc._projCache[fKey] = out;
  }
  return out;
}

/* ---------- Kare (Frame) Hesaplama Motoru ---------- */

function evaluateBroadcastFrame(broadcast, frameIdx, continuousU = null) {
  if (!broadcast) return null;
  const hasContinuousU = continuousU !== null && Number.isFinite(Number(continuousU));
  if (hasContinuousU) {
    const uClamped = Math.max(0, Math.min(1, Number(continuousU)));
    if (uClamped <= 0) return evaluateBroadcastFrame(broadcast, 0, null);
    if (uClamped >= 1 - 1e-6) return evaluateBroadcastFrame(broadcast, broadcast.totalFrames, null);
    const exactFrame = uClamped * broadcast.totalFrames;
    const nearestInt = Math.round(exactFrame);
    if (Math.abs(exactFrame - nearestInt) < 1e-6) {
      return evaluateBroadcastFrame(broadcast, nearestInt, null);
    }
  }

  const isContinuous = hasContinuousU;
  const f = isContinuous
    ? Math.max(0, Math.min(broadcast.totalFrames, Number(continuousU) * broadcast.totalFrames))
    : Math.max(0, Math.min(broadcast.totalFrames, Math.round(frameIdx)));

  if (!isContinuous && broadcast.frameCache[f]) return broadcast.frameCache[f];

  const uTime = isContinuous
    ? Math.max(0, Math.min(1, Number(continuousU)))
    : (broadcast.totalFrames > 0 ? f / broadcast.totalFrames : 1);
  const pGlobal = isContinuous
    ? enGlobalProgressCurve(uTime)
    : (f === 0 ? 0 : f === broadcast.totalFrames ? 1 : enGlobalProgressCurve(uTime));
  const isAtEnd = !isContinuous ? f >= broadcast.totalFrames : uTime >= 1 - 1e-6;
  const isAfterStart = !isContinuous ? f > 0 : uTime > 0;

  const {
    districts,
    schedule,
    hasMv,
    hasCb,
    simPartyIds,
    parties,
    activePartyIds,
    njlPartnerMap,
    cbCandIds,
    cbCandById,
    mvCumByIdx,
    cbCumByIdx,
    cbVotesByDist,
    units,
    provMetaById,
    alliances,
    allianceMode,
    thresholdEnabled,
    thresholdPct,
    seatSystem,
    nationalJointPlans,
    totalMvVotesAll,
    totalCbVotesAll,
  } = broadcast;

  const D = districts.length;
  const distOpenFrac = new Float64Array(D);
  const distMvResults = hasMv ? new Array(D) : null;
  const distCbResults = hasCb ? new Array(D) : null;

  const simK = simPartyIds.length;
  const actK = activePartyIds.length;
  const cbK = cbCandIds.length;
  const scratchMvArr = hasMv ? new Float64Array(simK) : null;
  const scratchCbArr = hasCb ? new Float64Array(cbK) : null;
  const zeroMvVotes = broadcast.zeroMvVotes || {};
  const zeroCbVotes = broadcast.zeroCbVotes || {};
  const njlPairs = [];
  for (let a = 0; a < actK; a++) {
    const apid = activePartyIds[a];
    if (njlPartnerMap[apid]) njlPairs.push(apid);
  }

  for (let i = 0; i < D; i++) {
    let o = 0;
    if (isAtEnd) {
      o = 1;
    } else if (isAfterStart) {
      o = enComputeDistrictOpenFrac(schedule[i], pGlobal);
    }
    distOpenFrac[i] = o;
    const dMeta = districts[i];

    if (hasMv) {
      if (o <= 1e-9) {
        let zRes = broadcast.zeroMvDistCache?.[i];
        if (!zRes) {
          zRes = new EnDistMvResult(0, 0, zeroMvVotes, dMeta.mvEffBase, null, dMeta.mvBaseWinnerId, false, parties);
          if (broadcast.zeroMvDistCache) broadcast.zeroMvDistCache[i] = zRes;
        }
        distMvResults[i] = zRes;
      } else if (o >= 1 - 1e-9 && broadcast.fullMvDistCache?.[i]) {
        distMvResults[i] = broadcast.fullMvDistCache[i];
      } else {
        const effO = o >= 1 - 1e-9 ? 1 : o;
        evalDistrictShareToArray(mvCumByIdx[i], simK, effO, scratchMvArr);
        const simVotes = {};
        let bestId = null;
        let bestVal = -1;
        let fallbackId = simPartyIds[0] || activePartyIds[0];
        let fallbackVal = -1;
        for (let k = 0; k < simK; k++) {
          const pid = simPartyIds[k];
          const val = scratchMvArr[k];
          simVotes[pid] = val;
          if (val > fallbackVal) { fallbackVal = val; fallbackId = pid; }
          if (!enIsDigerId(pid) && val > bestVal) { bestVal = val; bestId = pid; }
        }
        if (!bestId) bestId = fallbackId;
        for (let j = 0; j < njlPairs.length; j++) simVotes[njlPairs[j]] = 0;
        const res = new EnDistMvResult(
          effO,
          dMeta.votes * effO,
          simVotes,
          dMeta.mvEffBase,
          bestId,
          dMeta.mvBaseWinnerId,
          Boolean(bestId && !enIsDigerId(bestId) && dMeta.mvBaseWinnerId && !enIsDigerId(dMeta.mvBaseWinnerId) && bestId !== dMeta.mvBaseWinnerId),
          parties,
        );
        if (effO === 1 && broadcast.fullMvDistCache) broadcast.fullMvDistCache[i] = res;
        distMvResults[i] = res;
      }
    }

    if (hasCb) {
      if (o <= 1e-9) {
        let zCb = broadcast.zeroCbDistCache?.[i];
        if (!zCb) {
          zCb = new EnDistCbResult(0, 0, zeroCbVotes, null, cbCandIds, cbCandById);
          if (broadcast.zeroCbDistCache) broadcast.zeroCbDistCache[i] = zCb;
        }
        distCbResults[i] = zCb;
      } else if (o >= 1 - 1e-9 && broadcast.fullCbDistCache?.[i]) {
        distCbResults[i] = broadcast.fullCbDistCache[i];
      } else {
        const effO = o >= 1 - 1e-9 ? 1 : o;
        evalDistrictShareToArray(cbCumByIdx[i], cbK, effO, scratchCbArr);
        const simVotes = {};
        let bestCid = cbCandIds[0];
        let bestVal = -1;
        for (let k = 0; k < cbK; k++) {
          const cid = cbCandIds[k];
          const val = scratchCbArr[k];
          simVotes[cid] = val;
          if (val > bestVal) { bestVal = val; bestCid = cid; }
        }
        const res = new EnDistCbResult(
          effO,
          (cbVotesByDist[dMeta.id] || dMeta.votes) * effO,
          simVotes,
          bestCid,
          cbCandIds,
          cbCandById,
        );
        if (effO === 1 && broadcast.fullCbDistCache) broadcast.fullCbDistCache[i] = res;
        distCbResults[i] = res;
      }
    }
  }

  // ---- MECLİS (TBMM): 87 Seçim Çevresi -> 81 İl -> Türkiye Geneli + Canlı Vekiller ----
  let mvFrame = null;
  if (hasMv) {
    const unitResults = {};
    const openUnits = [];
    const natVoteSums = new Float64Array(simK);
    const pSumsArr = new Float64Array(simK);
    let natOpenedVotes = 0;

    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui];
      let uOpenV = 0;
      pSumsArr.fill(0);
      const uDists = u.distIndices;
      for (let j = 0; j < uDists.length; j++) {
        const dIdx = uDists[j];
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const ov = districts[dIdx].votes * o;
        uOpenV += ov;
        const sv = distMvResults[dIdx].simVotes;
        for (let k = 0; k < simK; k++) {
          pSumsArr[k] += (sv[simPartyIds[k]] || 0) * ov;
        }
      }
      const uSimVotes = {};
      if (uOpenV > 1e-9) {
        const invUOpenV = 1 / uOpenV;
        for (let k = 0; k < simK; k++) {
          uSimVotes[simPartyIds[k]] = pSumsArr[k] * invUOpenV;
          natVoteSums[k] += pSumsArr[k];
        }
        for (let j = 0; j < njlPairs.length; j++) uSimVotes[njlPairs[j]] = 0;
      } else {
        for (let a = 0; a < actK; a++) uSimVotes[activePartyIds[a]] = 0;
      }
      natOpenedVotes += uOpenV;
      const openPct = u.totalVotes > 0 ? (uOpenV / u.totalVotes) * 100 : 0;
      const uSeats = {};
      for (let a = 0; a < actK; a++) uSeats[activePartyIds[a]] = 0;
      const uObj = {
        id: u.id,
        name: u.name,
        shortName: u.shortName,
        provId: u.provId,
        mv: u.mv,
        votes: uOpenV,
        totalVotes: u.totalVotes,
        openPct,
        simVotes: uSimVotes,
        seats: uSeats,
        rawSeats: { ...uSeats },
      };
      unitResults[u.id] = uObj;
      if (uOpenV > 1e-6) openUnits.push(uObj);
    }

    const natVotes = {};
    if (natOpenedVotes > 1e-9) {
      const invNatOpen = 1 / natOpenedVotes;
      for (let k = 0; k < simK; k++) natVotes[simPartyIds[k]] = natVoteSums[k] * invNatOpen;
      for (let j = 0; j < njlPairs.length; j++) natVotes[njlPairs[j]] = 0;
    } else {
      for (let a = 0; a < actK; a++) natVotes[activePartyIds[a]] = 0;
    }
    const nationalOpenPct = totalMvVotesAll > 0 ? (natOpenedVotes / totalMvVotesAll) * 100 : 0;

    // Canlı vekil hesabı (yalnızca sandığı açılmaya başlamış seçim çevreleri üzerinde)
    const entityCtx = typeof buildElectionEntities === 'function'
      ? buildElectionEntities(natVotes, thresholdEnabled, alliances, allianceMode, thresholdPct, broadcast.simParties || parties)
      : { eligibleIds: [], entities: [], thresholdIgnored: false, validAlliances: [], memberToAlliance: {} };
    const activePool = (entityCtx.eligibleIds || []).filter((pid) => !njlPartnerMap[pid]);
    const entities = (entityCtx.entities || [])
      .map((e) => {
        if (e.type === 'alliance') {
          const mems = e.members.filter((m) => !njlPartnerMap[m]);
          if (mems.length === 0) return null;
          if (mems.length === 1) {
            const singlePid = mems[0];
            const pm = broadcast.partyById[singlePid] || PARTY_MAP[singlePid];
            return { id: singlePid, type: 'party', name: pm?.name || e.name, short: pm?.short || singlePid, color: pm?.color || e.color, members: [singlePid] };
          }
          return { ...e, members: mems };
        }
        return njlPartnerMap[e.id] ? null : e;
      })
      .filter(Boolean);

    const seatsTotal = {};
    const rawSeatsTotal = {};
    for (let a = 0; a < actK; a++) {
      seatsTotal[activePartyIds[a]] = 0;
      rawSeatsTotal[activePartyIds[a]] = 0;
    }
    let countedMvTotal = 0;

    if (openUnits.length > 0 && activePool.length > 0) {
      if (seatSystem === 'milliBakiye' && typeof computeMilliBakiye === 'function') {
        const mb = computeMilliBakiye(openUnits, (u) => u.simVotes, activePool, entities);
        for (const u of openUnits) {
          const out = mb.byProvince[u.id];
          if (out && out.seats) {
            for (let a = 0; a < actK; a++) {
              const pid = activePartyIds[a];
              u.seats[pid] = out.seats[pid] || 0;
            }
          }
        }
      } else if (typeof computeDHondtWithAlliances === 'function') {
        for (const u of openUnits) {
          const dh = computeDHondtWithAlliances(u.simVotes, u.mv, activePool, entities);
          if (dh && dh.seats) {
            for (let a = 0; a < actK; a++) {
              const pid = activePartyIds[a];
              u.seats[pid] = dh.seats[pid] || 0;
            }
          }
        }
      }

      // Ortak liste öncesi ham vekil dağılımını sakla (Birleşik görünüm için)
      for (const u of openUnits) {
        u.rawSeats = { ...u.seats };
      }

      // Ortak liste koltuk paylaştırması (Bölgesel + Ulusal)
      const natPlanList = Object.values(nationalJointPlans);
      for (const u of openUnits) {
        u.jlDetails = [];
        const activeLists = [];
        const rj = broadcast.regionalJointMap?.[u.id];
        if (rj) activeLists.push(rj);
        for (let pi = 0; pi < natPlanList.length; pi++) {
          const plan = natPlanList[pi];
          if (rj && rj.mainPartyId === plan.mainPartyId) continue;
          const up = plan.byUnit?.[u.id];
          if (up) activeLists.push({ mainPartyId: plan.mainPartyId, slots: up.slots });
        }
        for (const jl of activeLists) {
          const mainPid = jl.mainPartyId;
          const won = u.seats[mainPid] || 0;
          if (won > 0 && Array.isArray(jl.slots)) {
            const electedByParty = {};
            u.seats[mainPid] = 0;
            for (let s = 0; s < won && s < jl.slots.length; s++) {
              const spid = jl.slots[s].partyId;
              u.seats[spid] = (u.seats[spid] || 0) + 1;
              electedByParty[spid] = (electedByParty[spid] || 0) + 1;
            }
            u.jlDetails.push({ mainPartyId: mainPid, electedByParty });
          }
        }
        for (let a = 0; a < actK; a++) {
          const pid = activePartyIds[a];
          seatsTotal[pid] += u.seats[pid] || 0;
          rawSeatsTotal[pid] += u.rawSeats[pid] || 0;
        }
        countedMvTotal += u.mv;
      }
    }
    const natJlDetails = [];
    for (let ui = 0; ui < openUnits.length; ui++) {
      if (openUnits[ui].jlDetails?.length) natJlDetails.push(...openUnits[ui].jlDetails);
    }

    // 81 İl özeti (ilçelerden toplanmış oylar + seçim çevrelerinden toplanmış vekiller)
    const provinceResults = {};
    const provinceWinnersCount = {};
    for (let a = 0; a < actK; a++) provinceWinnersCount[activePartyIds[a]] = 0;
    let openProvincesCount = 0;
    let flippedProvincesCount = 0;

    for (let pi = 0; pi < PROVINCES.length; pi++) {
      const prov = PROVINCES[pi];
      const meta = provMetaById[prov.id];
      let pOpenV = 0;
      pSumsArr.fill(0);
      const pDists = meta.dIndices;
      for (let j = 0; j < pDists.length; j++) {
        const dIdx = pDists[j];
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const ov = districts[dIdx].votes * o;
        pOpenV += ov;
        const sv = distMvResults[dIdx].simVotes;
        for (let k = 0; k < simK; k++) pSumsArr[k] += (sv[simPartyIds[k]] || 0) * ov;
      }
      const pSimVotes = {};
      if (pOpenV > 1e-9) {
        const invPOpenV = 1 / pOpenV;
        for (let k = 0; k < simK; k++) pSimVotes[simPartyIds[k]] = pSumsArr[k] * invPOpenV;
        for (let j = 0; j < njlPairs.length; j++) pSimVotes[njlPairs[j]] = 0;
      } else {
        for (let a = 0; a < actK; a++) pSimVotes[activePartyIds[a]] = 0;
      }
      const pSeats = {};
      const pSeatsRaw = {};
      for (let a = 0; a < actK; a++) {
        pSeats[activePartyIds[a]] = 0;
        pSeatsRaw[activePartyIds[a]] = 0;
      }
      const pJlDetails = [];
      for (let ui = 0; ui < meta.units.length; ui++) {
        const ur = unitResults[meta.units[ui].id];
        if (!ur) continue;
        if (ur.jlDetails?.length) pJlDetails.push(...ur.jlDetails);
        for (let a = 0; a < actK; a++) {
          const pid = activePartyIds[a];
          pSeats[pid] += ur.seats[pid] || 0;
          pSeatsRaw[pid] += (ur.rawSeats?.[pid] ?? ur.seats[pid]) || 0;
        }
      }
      const effBase = broadcast.sim.provinceResults?.[prov.id]?.effBase || {};
      const rawBaseW = broadcast.sim.provinceResults?.[prov.id]?.baseWinnerId;
      const baseWinnerId = (rawBaseW && !enIsDigerId(rawBaseW))
        ? rawBaseW
        : (activePartyIds.find((pid) => !enIsDigerId(pid)) || activePartyIds[0]);
      const ranked = parties
        .map((p) => ({
          id: p.id,
          val: pSimVotes[p.id] || 0,
          base: effBase[p.id] || 0,
          diff: (pSimVotes[p.id] || 0) - (effBase[p.id] || 0),
          seats: pSeats[p.id] || 0,
          rawSeats: pSeatsRaw[p.id] || 0,
        }))
        .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val);
      const openPct = meta.totalMvVotes > 0 ? (pOpenV / meta.totalMvVotes) * 100 : 0;
      const winnerId = pOpenV > 1e-9 ? (enPickNonDiger(ranked)?.id || activePartyIds[0]) : null;
      const flipped = Boolean(winnerId && !enIsDigerId(winnerId) && baseWinnerId && !enIsDigerId(baseWinnerId) && winnerId !== baseWinnerId);
      if (pOpenV > 1e-9) {
        openProvincesCount += 1;
        if (winnerId && !enIsDigerId(winnerId)) {
          provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;
        }
        if (flipped) flippedProvincesCount += 1;
      }
      provinceResults[prov.id] = {
        province: prov,
        openPct,
        openedVotes: pOpenV,
        totalVotes: meta.totalMvVotes,
        simVotes: pSimVotes,
        effBase,
        seats: pSeats,
        rawSeats: pSeatsRaw,
        jlDetails: pJlDetails,
        ranked,
        winnerId,
        baseWinnerId,
        flipped,
      };
    }

    // İttifak özetleri (Seçim yayını Parti <-> İttifak ve Ayrı <-> Birleşik geçişi için)
    const buildAllBoard = (seatMap) => {
      const out = [];
      const coveredForAll = new Set();
      for (const all of alliances) {
        const mems = (all.members || []).filter((pid) => pid !== 'diger' && broadcast.partyById[pid] && !coveredForAll.has(pid));
        if (mems.length === 0) continue;
        mems.forEach((pid) => coveredForAll.add(pid));
        out.push({
          id: all.id,
          name: all.name,
          color: all.color,
          isAlliance: true,
          members: mems,
          pct: mems.reduce((a, pid) => a + (natVotes[pid] || 0), 0),
          seats: mems.reduce((a, pid) => a + (seatMap[pid] || 0), 0),
          passed: !thresholdEnabled || Boolean(entityCtx.allianceById?.[all.id]?.passedThreshold),
        });
      }
      for (const p of parties) {
        if (coveredForAll.has(p.id)) continue;
        const pct = natVotes[p.id] || 0;
        out.push({
          id: `solo_${p.id}`,
          partyId: p.id,
          name: p.name,
          short: p.short,
          color: p.color,
          isAlliance: false,
          members: [p.id],
          pct,
          seats: seatMap[p.id] || 0,
          passed: p.id !== 'diger' && (!thresholdEnabled || pct >= thresholdPct || Boolean(entityCtx.thresholdIgnored)),
        });
      }
      out.sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.seats - a.seats || b.pct - a.pct);
      return out;
    };

    const buildPartyBoard = (seatMap, includePassiveWithSeats) => parties
      .map((p) => {
        const pct = natVotes[p.id] || 0;
        const seats = seatMap[p.id] || 0;
        const eligible = activePool.includes(p.id);
        return {
          party: p,
          id: p.id,
          pct,
          seats,
          eligible,
          isNjlPartner: Boolean(njlPartnerMap[p.id]),
          njlMainId: njlPartnerMap[p.id] || null,
        };
      })
      .filter((x) => !x.isNjlPartner || (includePassiveWithSeats && x.seats > 0))
      .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.seats - a.seats || b.pct - a.pct);

    const allianceBoard = buildAllBoard(seatsTotal);
    const rawAllianceBoard = buildAllBoard(rawSeatsTotal);
    const partyBoardRaw = buildPartyBoard(seatsTotal, true);
    const natJlP2MFrame = enBuildPartnerToMain(natJlDetails, seatsTotal, natVotes, broadcast);
    const partyBoard = enOrderWithJlPartners(partyBoardRaw, natJlP2MFrame, {
      getId: (x) => x.id,
      getSeats: (x) => x.seats || 0,
      getVal: (x) => x.pct || 0,
      isDiger: (x) => enIsDigerId(x.id),
    });
    const rawPartyBoard = buildPartyBoard(rawSeatsTotal, false);

    let openDistrictsCount = 0;
    for (let i = 0; i < D; i++) {
      if (distOpenFrac[i] > 1e-9) openDistrictsCount++;
    }

    mvFrame = {
      nationalOpenPct,
      natOpenedVotes,
      natVotes,
      seatsTotal,
      rawSeatsTotal,
      countedMvTotal,
      openProvincesCount,
      openDistrictsCount,
      flippedProvincesCount,
      provinceWinnersCount,
      provinceResults,
      unitResults,
      distResults: distMvResults,
      partyBoard,
      rawPartyBoard,
      allianceBoard,
      rawAllianceBoard,
      natJlDetails,
      natJlP2M: natJlP2MFrame,
      entityCtx,
      thresholdIgnored: Boolean(entityCtx.thresholdIgnored),
    };
  }

  // ---- CUMHURBAŞKANLIĞI: 81 İl -> Türkiye Geneli ----
  let cbFrame = null;
  if (hasCb) {
    const natSumsArr = new Float64Array(cbK);
    const cbProvSumsArr = new Float64Array(cbK);
    let natOpenedVotes = 0;
    const provinceResults = {};
    const provinceWinnersCount = {};
    for (let k = 0; k < cbK; k++) provinceWinnersCount[cbCandIds[k]] = 0;
    let openProvincesCount = 0;
    let openDistrictsCount = 0;

    for (let i = 0; i < D; i++) {
      if (distOpenFrac[i] > 1e-9) openDistrictsCount += 1;
    }

    for (let pi = 0; pi < PROVINCES.length; pi++) {
      const prov = PROVINCES[pi];
      const meta = provMetaById[prov.id];
      let pOpenV = 0;
      cbProvSumsArr.fill(0);
      const pDists = meta.dIndices;
      for (let j = 0; j < pDists.length; j++) {
        const dIdx = pDists[j];
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const dId = districts[dIdx].id;
        const ov = (cbVotesByDist[dId] || districts[dIdx].votes) * o;
        pOpenV += ov;
        const sv = distCbResults[dIdx].simVotes;
        for (let k = 0; k < cbK; k++) cbProvSumsArr[k] += (sv[cbCandIds[k]] || 0) * ov;
      }
      const pSimVotes = {};
      if (pOpenV > 1e-9) {
        const invPOpenV = 1 / pOpenV;
        for (let k = 0; k < cbK; k++) {
          const cid = cbCandIds[k];
          pSimVotes[cid] = cbProvSumsArr[k] * invPOpenV;
          natSumsArr[k] += cbProvSumsArr[k];
        }
      } else {
        for (let k = 0; k < cbK; k++) pSimVotes[cbCandIds[k]] = 0;
      }
      natOpenedVotes += pOpenV;
      const ranked = cbCandIds
        .map((cid) => ({ id: cid, cand: cbCandById[cid], val: pSimVotes[cid] || 0 }))
        .sort((a, b) => b.val - a.val);
      const openPct = meta.totalCbVotes > 0 ? (pOpenV / meta.totalCbVotes) * 100 : 0;
      const winnerId = pOpenV > 1e-9 ? (ranked[0]?.id || cbCandIds[0]) : null;
      if (pOpenV > 1e-9) {
        openProvincesCount += 1;
        provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;
      }
      provinceResults[prov.id] = {
        province: prov,
        openPct,
        openedVotes: pOpenV,
        totalVotes: meta.totalCbVotes,
        simVotes: pSimVotes,
        ranked,
        winnerId,
      };
    }

    const natVotes = {};
    if (natOpenedVotes > 1e-9) {
      const invNat = 1 / natOpenedVotes;
      for (let k = 0; k < cbK; k++) natVotes[cbCandIds[k]] = natSumsArr[k] * invNat;
    } else {
      for (let k = 0; k < cbK; k++) natVotes[cbCandIds[k]] = 0;
    }
    const nationalOpenPct = totalCbVotesAll > 0 ? (natOpenedVotes / totalCbVotesAll) * 100 : 0;
    const nationalRanked = cbCandIds
      .map((cid) => ({ id: cid, cand: cbCandById[cid], val: natVotes[cid] || 0 }))
      .sort((a, b) => b.val - a.val);

    cbFrame = {
      nationalOpenPct,
      natOpenedVotes,
      natVotes,
      nationalRanked,
      leader: nationalRanked[0] || null,
      runnerUp: nationalRanked[1] || null,
      provinceResults,
      provinceWinnersCount,
      openProvincesCount,
      openDistrictsCount,
      distResults: distCbResults,
    };
  }

  // Genel açılan sandık (TBMM varsa MV ağırlıklı, yoksa CB ağırlıklı)
  const overallOpenPct = mvFrame ? mvFrame.nationalOpenPct : cbFrame ? cbFrame.nationalOpenPct : 0;
  const openDistrictsCount = mvFrame ? mvFrame.openDistrictsCount : cbFrame ? cbFrame.openDistrictsCount : 0;
  const openProvincesCount = mvFrame ? mvFrame.openProvincesCount : cbFrame ? cbFrame.openProvincesCount : 0;

  // 7 Coğrafi Bölge anlık sonuçları
  const regionResults = {};
  const rMetaMap = broadcast.regionMetaById || {};
  for (const r of EN_GEO_REGIONS) {
    const rm = rMetaMap[r.id];
    if (!rm) continue;
    let openedVotes = 0;
    let totalVotes = 0;
    const seatsByParty = {};
    const rawSeatsByParty = {};
    const mvVoteSums = {};
    const mvBaseSums = {};
    const cbVoteSums = {};

    const regJlDetails = [];
    if (mvFrame) {
      totalVotes = rm.totalMvVotes;
      for (const pid of rm.provIds) {
        const pr = mvFrame.provinceResults[pid];
        if (!pr || pr.openedVotes <= 1e-9) continue;
        openedVotes += pr.openedVotes;
        if (pr.jlDetails?.length) regJlDetails.push(...pr.jlDetails);
        for (const pId of broadcast.activePartyIds) {
          mvVoteSums[pId] = (mvVoteSums[pId] || 0) + (pr.simVotes[pId] || 0) * pr.openedVotes;
          mvBaseSums[pId] = (mvBaseSums[pId] || 0) + (pr.effBase?.[pId] || 0) * pr.openedVotes;
          const st = pr.seats?.[pId] || 0;
          if (st > 0) seatsByParty[pId] = (seatsByParty[pId] || 0) + st;
          const rst = pr.rawSeats?.[pId] ?? st;
          if (rst > 0) rawSeatsByParty[pId] = (rawSeatsByParty[pId] || 0) + rst;
        }
      }
    } else if (cbFrame) {
      totalVotes = rm.totalCbVotes;
      for (const pid of rm.provIds) {
        const pr = cbFrame.provinceResults[pid];
        if (!pr || pr.openedVotes <= 1e-9) continue;
        openedVotes += pr.openedVotes;
      }
    }
    if (cbFrame) {
      let cbOpenV = 0;
      for (const pid of rm.provIds) {
        const pr = cbFrame.provinceResults[pid];
        if (!pr || pr.openedVotes <= 1e-9) continue;
        cbOpenV += pr.openedVotes;
        for (const cid of broadcast.cbCandIds) {
          cbVoteSums[cid] = (cbVoteSums[cid] || 0) + (pr.simVotes[cid] || 0) * pr.openedVotes;
        }
      }
      if (cbOpenV > 1e-9) {
        for (const cid of broadcast.cbCandIds) cbVoteSums[cid] /= cbOpenV;
      }
    }

    const openPct = totalVotes > 0 ? (openedVotes / totalVotes) * 100 : 0;
    let mvRanked = [];
    const mvSimVotes = {};
    const mvBaseVotes = {};
    let mvWinnerId = null;
    let mvBaseWinnerId = null;
    let mvFlipped = false;
    if (mvFrame && openedVotes > 1e-9) {
      for (const pId of broadcast.activePartyIds) {
        mvSimVotes[pId] = (mvVoteSums[pId] || 0) / openedVotes;
        mvBaseVotes[pId] = (mvBaseSums[pId] || 0) / openedVotes;
      }
      const eligibleParties = broadcast.parties.filter((p) => !broadcast.njlPartnerMap[p.id]);
      mvRanked = eligibleParties
        .map((p) => ({
          id: p.id,
          short: p.short,
          color: p.color,
          val: mvSimVotes[p.id] || 0,
          baseVal: mvBaseVotes[p.id] || 0,
          diff: (mvSimVotes[p.id] || 0) - (mvBaseVotes[p.id] || 0),
          seats: seatsByParty[p.id] || 0,
        }))
        .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val || b.seats - a.seats);
      mvWinnerId = enPickNonDiger(mvRanked)?.id || null;
      const baseSorted = eligibleParties
        .map((p) => ({ id: p.id, baseVal: mvBaseVotes[p.id] || 0 }))
        .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.baseVal - a.baseVal);
      mvBaseWinnerId = enPickNonDiger(baseSorted)?.id || null;
      mvFlipped = Boolean(mvWinnerId && !enIsDigerId(mvWinnerId) && mvBaseWinnerId && !enIsDigerId(mvBaseWinnerId) && mvWinnerId !== mvBaseWinnerId);
    }
    let cbRanked = [];
    if (cbFrame && openedVotes > 1e-9) {
      cbRanked = broadcast.cbCandidates
        .map((c) => ({ id: c.id, name: c.name, color: c.color, val: cbVoteSums[c.id] || 0 }))
        .sort((a, b) => b.val - a.val);
    }
    const mvSeatTop = Object.entries(seatsByParty).filter(([pid, s]) => s > 0 && !enIsDigerId(pid)).sort((a, b) => b[1] - a[1])[0];
    const rawMvSeatTop = Object.entries(rawSeatsByParty).filter(([pid, s]) => s > 0 && !enIsDigerId(pid)).sort((a, b) => b[1] - a[1])[0];
    const rawMvRanked = mvRanked.map((it) => ({ ...it, seats: rawSeatsByParty[it.id] || 0 }));
    if (mvFrame && openedVotes > 1e-9) {
      const seenRankIds = new Set(mvRanked.map((it) => it.id));
      for (const p of broadcast.parties) {
        if (seenRankIds.has(p.id) || !(seatsByParty[p.id] > 0)) continue;
        mvRanked.push({
          id: p.id,
          short: p.short,
          color: p.color,
          val: mvSimVotes[p.id] || 0,
          baseVal: mvBaseVotes[p.id] || 0,
          diff: (mvSimVotes[p.id] || 0) - (mvBaseVotes[p.id] || 0),
          seats: seatsByParty[p.id] || 0,
          isNjlPartner: Boolean(broadcast.njlPartnerMap[p.id]),
        });
      }
      mvRanked.sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val || b.seats - a.seats);
      mvWinnerId = enPickNonDiger(mvRanked)?.id || mvWinnerId;
      const regJlP2MFrame = enBuildPartnerToMain(regJlDetails, seatsByParty, mvSimVotes, broadcast);
      mvRanked = enOrderWithJlPartners(mvRanked, regJlP2MFrame, {
        getId: (x) => x.id,
        getSeats: (x) => x.seats || 0,
        getVal: (x) => x.val || 0,
        isDiger: (x) => enIsDigerId(x.id),
      });
    }

    const mvNonDigerList = mvRanked.filter((x) => !enIsDigerId(x.id));
    regionResults[r.id] = {
      id: r.id,
      short: r.short,
      color: r.color,
      provCount: rm.provIds.length,
      openPct,
      openedVotes,
      totalVotes,
      totalSeats: rm.totalSeats,
      leader: mvFrame ? (mvNonDigerList[0] || mvRanked[0] || null) : (cbRanked[0] || null),
      runnerUp: mvFrame ? (mvNonDigerList[1] || mvRanked[1] || null) : (cbRanked[1] || null),
      mvRanked,
      rawMvRanked,
      cbRanked,
      mvSimVotes,
      mvBaseVotes,
      mvWinnerId,
      mvBaseWinnerId,
      mvFlipped,
      cbSimVotes: cbVoteSums,
      seatsByParty,
      rawSeatsByParty,
      mvLeaderSeats: mvSeatTop ? { id: mvSeatTop[0], short: broadcast.partyById[mvSeatTop[0]]?.short || mvSeatTop[0], seats: mvSeatTop[1], color: broadcast.partyById[mvSeatTop[0]]?.color || '#94a3b8' } : null,
      rawMvLeaderSeats: rawMvSeatTop ? { id: rawMvSeatTop[0], short: broadcast.partyById[rawMvSeatTop[0]]?.short || rawMvSeatTop[0], seats: rawMvSeatTop[1], color: broadcast.partyById[rawMvSeatTop[0]]?.color || '#94a3b8' } : null,
      waveVal: broadcast.regionalMeta?.effWaveByRegion?.[r.id] || 0,
      shockVal: broadcast.regionalMeta?.effShockByRegion?.[r.id] || 0,
      shockPartyId: broadcast.regionalMeta?.effShockPartyId || null,
    };
  }

  const frame = {
    frameIdx: f,
    uTime,
    clock: enFormatClock(uTime),
    overallOpenPct,
    openDistrictsCount,
    openProvincesCount,
    distOpenFrac,
    mv: mvFrame,
    cb: cbFrame,
    regionResults,
  };
  if (!isContinuous) {
    broadcast.frameCache[f] = frame;
  }
  return frame;
}

/**
 * Gerçek kareler üzerinde tarama yaparak önemli yayın dönüm noktalarını (il lider değişimleri,
 * büyükşehir sandık eşikleri, baraj kırılımları) çıkarır.
 */
function computeBroadcastMilestones(broadcast) {
  const milestones = [];
  const T = broadcast.totalFrames;
  const sampleStep = Math.max(2, Math.floor(T / 36));
  let prevLeaderMv = null;
  let prevLeaderCb = null;
  const seenOpenBucket = new Set();
  const seenProvFinish = new Set();
  const seenRegion50 = new Set();
  const keyProvIds = [34, 6, 35, 16, 7, 1, 42, 27, 21, 61];

  for (let f = sampleStep; f <= T; f += sampleStep) {
    const fr = evaluateBroadcastFrame(broadcast, f);
    if (!fr) continue;
    const bucket = Math.floor(fr.overallOpenPct / 25) * 25;
    if (bucket >= 25 && !seenOpenBucket.has(bucket) && bucket < 100) {
      seenOpenBucket.add(bucket);
      milestones.push({ frameIdx: f, clock: fr.clock, provId: null, text: `Türkiye genelinde açılan sandık %${bucket}'i geçti` });
    }
    if (fr.regionResults) {
      for (const r of EN_GEO_REGIONS) {
        const rr = fr.regionResults[r.id];
        if (rr && rr.openPct >= 50 && !seenRegion50.has(r.id)) {
          seenRegion50.add(r.id);
          const lName = rr.leader ? (rr.leader.short || rr.leader.name) : '—';
          const lVal = rr.leader ? `%${enFmtPct(rr.leader.val, 1)}` : '';
          milestones.push({
            frameIdx: f,
            clock: fr.clock,
            provId: broadcast.regionMetaById?.[r.id]?.provIds?.[0] || null,
            text: `${r.short} Bölgesinde sandıkların %50'si açıldı · Önde: ${lName} (${lVal})`,
          });
        }
      }
    }
    if (fr.mv) {
      const top = enPickNonDiger(fr.mv.partyBoard);
      if (top && prevLeaderMv && top.id !== prevLeaderMv) {
        milestones.push({ frameIdx: f, clock: fr.clock, provId: null, text: `TBMM yarışında ${top.party.short} öne geçti (%${enFmtPct(top.pct, 1)})` });
      }
      if (top) prevLeaderMv = top.id;

      for (const pid of keyProvIds) {
        const pr = fr.mv.provinceResults[pid];
        if (pr && pr.openPct >= 50 && !seenProvFinish.has(`50_${pid}`)) {
          seenProvFinish.add(`50_${pid}`);
          const topP = enPickNonDiger(pr.ranked);
          const wId = (pr.winnerId && !enIsDigerId(pr.winnerId)) ? pr.winnerId : topP?.id;
          const w = wId ? broadcast.partyById[wId] : null;
          milestones.push({
            frameIdx: f,
            clock: fr.clock,
            provId: pid,
            text: `${pr.province.name}'da sandıkların %50'si açıldı · Önde: ${w ? w.short : '—'} (%${enFmtPct(topP?.val || 0, 1)})`,
          });
        }
      }
    }
    if (fr.cb && fr.cb.leader) {
      const l = fr.cb.leader;
      if (prevLeaderCb && l.id !== prevLeaderCb) {
        milestones.push({ frameIdx: f, clock: fr.clock, provId: null, text: `Cumhurbaşkanlığı yarışında ${l.cand.name} öne geçti (%${enFmtPct(l.val, 1)})` });
      }
      prevLeaderCb = l.id;
    }
  }
  const finalFr = evaluateBroadcastFrame(broadcast, T);
  if (finalFr) {
    milestones.push({
      frameIdx: T,
      clock: finalFr.clock,
      provId: null,
      text: finalFr.cb && !broadcast.cbIsRunoff && broadcast.presCanRunoff
        ? 'Sandıkların %100\'ü açıldı · CB seçimi 2. tura kaldı'
        : 'Sandıkların %100\'ü açıldı · Kesinleşen simülasyon sonucu',
    });
  }
  return milestones;
}

/* ---------- Akış Zamanlayıcısı (Play / Pause / Rewind) ---------- */

function stopElectionNightTimer() {
  if (enState.timerId) {
    clearInterval(enState.timerId);
    clearTimeout(enState.timerId);
    enState.timerId = null;
  }
  const viewEl = typeof document !== 'undefined' ? document.getElementById('electionNightView') : null;
  if (viewEl) viewEl.classList.remove('en-fast-paint');
}

function playElectionNight() {
  if (!enState.broadcast) return;
  const bc = enState.broadcast;
  stopElectionNightTimer();
  if (typeof enUnlockAudioContext === 'function') enUnlockAudioContext();

  if (enState.continuousPos >= 1 - 1e-6) {
    enState.continuousPos = 0;
    enState.dataPos = 0;
    enState.frameIdx = 0;
  }
  enState.isPlaying = true;

  let nextStepTarget = enState.updateMode === 'stepped'
    ? enGetNextSteppedTarget(bc, enState.continuousPos)
    : null;
  let lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  enState.timerId = setInterval(() => {
    if (!enState.isPlaying || !enState.broadcast) {
      stopElectionNightTimer();
      return;
    }
    const curBc = enState.broadcast;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dtSec = Math.max(0, (now - lastTickMs) / 1000);
    lastTickMs = now;
    const dur = Math.max(1, curBc.durationSec || 120);
    const nextPos = Math.min(1, enState.continuousPos + (dtSec * Math.max(0.1, Number(enState.speed) || 1)) / dur);
    enState.continuousPos = nextPos;

    if (enState.updateMode === 'continuous') {
      enState.dataPos = nextPos;
      enState.frameIdx = nextPos * curBc.totalFrames;
      if (nextPos >= 1 - 1e-6) {
        enState.continuousPos = 1;
        enState.dataPos = 1;
        enState.frameIdx = curBc.totalFrames;
        enState.isPlaying = false;
        stopElectionNightTimer();
      }
      renderElectionNightFrame();
      return;
    }

    // Parçalı modda yayın saati ve zaman çubuğu her an akar; veriler yalnızca belirlenen eşikte güncellenir
    if (nextPos >= 1 - 1e-6) {
      enState.continuousPos = 1;
      enState.dataPos = 1;
      enState.frameIdx = curBc.totalFrames;
      enState.isPlaying = false;
      stopElectionNightTimer();
      renderElectionNightFrame();
      return;
    }

    if (nextStepTarget && nextPos >= nextStepTarget.nextU - 1e-6) {
      let landedU = nextStepTarget.nextU;
      let guard = 0;
      while (guard++ < 500) {
        const following = enGetNextSteppedTarget(curBc, landedU);
        if (following.nextU > landedU + 1e-9 && following.nextU <= nextPos + 1e-6 && following.nextU < 1 - 1e-6) {
          landedU = following.nextU;
        } else {
          nextStepTarget = following;
          break;
        }
      }
      enState.dataPos = landedU;
      enState.frameIdx = landedU * curBc.totalFrames;
      renderElectionNightFrame();
    } else if (
      curBc.banConfig?.enabled &&
      !curBc.banManualLifted &&
      enWasEmbargoActive &&
      curBc.banConfig.mode !== 'pct' &&
      !enEvaluateEmbargoStatus(curBc, { overallOpenPct: enComputeOpenPctAt(curBc, enState.dataPos) }, nextPos).active
    ) {
      renderElectionNightFrame();
    } else {
      renderElectionNightClockAndTimeline(curBc);
    }
  }, 65);

  renderElectionNightFrame();
}

function pauseElectionNight() {
  enState.isPlaying = false;
  stopElectionNightTimer();
  if (enState.configured && enState.broadcast) {
    renderElectionNightFrame();
  }
}

function toggleElectionNightPlay() {
  if (enState.isPlaying) pauseElectionNight();
  else playElectionNight();
}

function setElectionNightSpeed(spd) {
  const num = Number(spd);
  if (!Number.isFinite(num) || num <= 0) return;
  enState.speed = Math.max(0.25, Math.min(16, Math.round(num * 100) / 100));
  if (enState.isPlaying) playElectionNight();
  else if (enState.broadcast) renderElectionNightFrame();
}

function enApplyClockRangeChange() {
  if (enState.configured && enState.broadcast && !enState.showSetupModal) {
    if (enState.broadcast.banConfig?.enabled) {
      renderElectionNightFrame();
    } else {
      renderElectionNightClockAndTimeline(enState.broadcast);
      const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
      const frame = evaluateBroadcastFrame(enState.broadcast, enState.frameIdx, dataU);
      if (frame) {
        renderEnHighlights(enState.broadcast, frame);
        renderEnTimeSeriesChart(enState.broadcast, frame, true);
      }
    }
  }
  renderSetupSectionOnly();
}

function setElectionNightStartTime(val) {
  const mins = enParseTimeToMinutes(val);
  if (mins === null) return;
  enState.startTimeMin = mins;
  enApplyClockRangeChange();
}

function setElectionNightEndTime(val) {
  const mins = enParseTimeToMinutes(val);
  if (mins === null) return;
  enState.endTimeMin = mins;
  enApplyClockRangeChange();
}

function setElectionNightUpdateMode(mode) {
  const nextMode = mode === 'continuous' ? 'continuous' : 'stepped';
  if (enState.updateMode === nextMode) return;
  enState.updateMode = nextMode;
  if (enState.broadcast) {
    const T = Math.max(1, enState.broadcast.totalFrames);
    enState.continuousPos = Math.max(0, Math.min(1, enState.continuousPos));
    enState.dataPos = enState.continuousPos;
    enState.frameIdx = enState.continuousPos * T;
    if (enState.isPlaying) playElectionNight();
    else renderElectionNightFrame();
  } else {
    renderSetupSectionOnly();
  }
}

function setElectionNightStepInterval(opts = {}) {
  if (opts.unit === 'time' || opts.unit === 'percent') {
    enState.stepUnit = opts.unit;
  }
  if (opts.value !== undefined) {
    const num = Number(opts.value);
    if (Number.isFinite(num) && num > 0) {
      if (enState.stepUnit === 'percent') {
        enState.stepPct = Math.max(0.5, Math.min(50, num));
      } else {
        enState.stepSec = Math.max(0.2, Math.min(600, num));
      }
    }
  }
  if (enState.configured && enState.broadcast && !enState.showSetupModal) {
    if (enState.isPlaying && enState.updateMode === 'stepped') playElectionNight();
    else renderElectionNightFrame();
  } else {
    renderSetupSectionOnly();
  }
}

function seekElectionNightFrame(newIdx) {
  if (!enState.broadcast) return;
  const T = Math.max(1, enState.broadcast.totalFrames);
  const clamped = Math.max(0, Math.min(T, Number(newIdx) || 0));
  enState.frameIdx = clamped;
  enState.continuousPos = clamped / T;
  enState.dataPos = enState.continuousPos;
  renderElectionNightFrame();
}

function startNewElectionNightBroadcast(overrides = {}) {
  pauseElectionNight();
  const mode = overrides.mode || enState.mode || 'both';
  const seatSystem = overrides.seatSystem || enState.seatSystem || state.seatSystem || 'dhondt';
  const durationSec = Math.max(10, Math.min(3600, Number(overrides.durationSec || enState.durationSec) || 120));
  const activeRound = overrides.activeRound === 2 ? 2 : 1;
  if (overrides.updateMode === 'continuous' || overrides.updateMode === 'stepped') {
    enState.updateMode = overrides.updateMode;
  }
  if (overrides.stepUnit === 'time' || overrides.stepUnit === 'percent') {
    enState.stepUnit = overrides.stepUnit;
  }
  if (Number.isFinite(Number(overrides.stepSec)) && Number(overrides.stepSec) > 0) {
    enState.stepSec = Math.max(0.2, Math.min(600, Number(overrides.stepSec)));
  }
  if (Number.isFinite(Number(overrides.stepPct)) && Number(overrides.stepPct) > 0) {
    enState.stepPct = Math.max(0.5, Math.min(50, Number(overrides.stepPct)));
  }
  if (overrides.startTimeMin !== undefined) {
    const parsedStart = enParseTimeToMinutes(overrides.startTimeMin);
    if (parsedStart !== null) enState.startTimeMin = parsedStart;
  }
  if (overrides.endTimeMin !== undefined) {
    const parsedEnd = enParseTimeToMinutes(overrides.endTimeMin);
    if (parsedEnd !== null) enState.endTimeMin = parsedEnd;
  }

  if (overrides.mvBiasById && typeof overrides.mvBiasById === 'object') {
    enState.mvBiasById = { ...overrides.mvBiasById };
  }
  if (overrides.mvEarlyBiasById && typeof overrides.mvEarlyBiasById === 'object') {
    enState.mvEarlyBiasById = { ...overrides.mvEarlyBiasById };
  }
  if (overrides.regionalWaveByRegion && typeof overrides.regionalWaveByRegion === 'object') {
    enState.regionalWaveByRegion = { ...overrides.regionalWaveByRegion };
  }
  if (overrides.regionalShockByRegion && typeof overrides.regionalShockByRegion === 'object') {
    enState.regionalShockByRegion = { ...overrides.regionalShockByRegion };
  }
  if (overrides.regionalShockPartyId) {
    enState.regionalShockPartyId = overrides.regionalShockPartyId;
  }
  if (overrides.banEnabled !== undefined) {
    enState.banEnabled = Boolean(overrides.banEnabled);
  }
  if (overrides.banMode === 'either' || overrides.banMode === 'time' || overrides.banMode === 'pct') {
    enState.banMode = overrides.banMode;
  }
  if (overrides.banTimeMin !== undefined) {
    const parsedBanTime = enParseTimeToMinutes(overrides.banTimeMin);
    if (parsedBanTime !== null) enState.banTimeMin = parsedBanTime;
  }
  if (Number.isFinite(Number(overrides.banPct)) && Number(overrides.banPct) > 0) {
    enState.banPct = Math.max(1, Math.min(100, Math.round(Number(overrides.banPct))));
  }
  if (overrides.projEnabled !== undefined) {
    enState.projEnabled = Boolean(overrides.projEnabled);
  }
  enState.projPanelOpen = true;

  enState.mode = overrides.returnMode || mode;
  enState.seatSystem = seatSystem;
  enState.durationSec = durationSec;
  enState.activeRound = activeRound;
  enState.showSetupModal = false;

  const bc = buildElectionNightBroadcast({
    mode,
    returnMode: overrides.returnMode || mode,
    seatSystem,
    durationSec,
    activeRound,
    mvBiasById: enState.mvBiasById,
    mvEarlyBiasById: enState.mvEarlyBiasById,
    regionalWaveByRegion: enState.regionalWaveByRegion,
    regionalShockByRegion: enState.regionalShockByRegion,
    regionalShockPartyId: enState.regionalShockPartyId,
    banEnabled: enState.banEnabled,
    banMode: enState.banMode,
    banTimeMin: enState.banTimeMin,
    banPct: enState.banPct,
    projEnabled: enState.projEnabled,
    prebuiltSource: overrides.prebuiltSource,
  });
  if (!bc) {
    if (typeof showToast === 'function') showToast('Simülasyon hesaplanamadı.');
    return;
  }
  enState.broadcast = bc;
  enState.configured = true;
  enState.frameIdx = 0;
  enState.continuousPos = 0;
  enState.dataPos = 0;
  enState.zoomedProvinceId = null;
  enState.selectedProvinceId = null;
  enState.selectedDistrictId = null;
  enState.selectedRegionId = null;
  enState.mvMapPartyId = bc.simPartyIds[0] || 'akp';
  enState.mvMapAllianceFocusId = 'all';
  enState.jointListSeatView = state.jointListSeatView === 'merged' ? 'merged' : 'separate';
  enState.cbMapCandId = bc.cbCandIds[0] || null;
  enState.tsSelectedIdsByMode = { mv_party: null, mv_alliance: null, cb: null };
  enState.sourceSignature = enGetSourceSignature();
  enState.dismissedChangeSig = null;

  enTsLastRenderMs = 0;
  enTsLastChartSig = null;
  enTsLastLineSig = null;
  enTableLastRenderMs = 0;
  enProjLastRenderMs = 0;
  enWasEmbargoActive = false;
  if (typeof enResetCounterAnimations === 'function') enResetCounterAnimations(bc.id);

  // Harita SVG kapsayıcılarını sıfırla (mod değiştiyse yeniden bağlanabilsin)
  for (const kind of ['mv', 'cb']) {
    const rt = enMapRuntimes[kind];
    rt.initialized = false;
    rt.nationalBuilt = false;
    rt.focusedProvId = null;
    rt.focusedLabelsProvId = null;
    rt.lastRaisedProvId = null;
    rt.lastDotsSig = null;
    rt.labelsBuilt = false;
  }

  renderElectionNightView();
  playElectionNight();
}

/* ---------- Sekme Giriş / Çıkış & Değişiklik Kontrolü ---------- */

function onEnterElectionNightView() {
  if (!enState.configured) {
    enState.seatSystem = state.seatSystem || 'dhondt';
    enState.showSetupModal = true;
  }
  renderElectionNightView();
}

function enSetTvMode(enable) {
  const next = Boolean(enable);
  enState.tvMode = next;
  if (typeof document !== 'undefined') {
    document.body?.classList.toggle('en-tv-mode', next);
    if (next) {
      const studioEl = document.getElementById('enStudioContainer');
      if (studioEl && typeof studioEl.requestFullscreen === 'function' && !document.fullscreenElement) {
        try {
          const p = studioEl.requestFullscreen();
          if (p && typeof p.then === 'function') {
            p.then(() => { enNativeFullscreenActive = true; }).catch(() => { enNativeFullscreenActive = false; });
          } else {
            enNativeFullscreenActive = Boolean(document.fullscreenElement);
          }
        } catch (_) {
          enNativeFullscreenActive = false;
        }
      }
    } else {
      enNativeFullscreenActive = false;
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        try {
          const p = document.exitFullscreen();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
    }
  }
  const btn = document.getElementById('enTvModeBtn');
  if (btn) {
    btn.textContent = next ? '✕ TV Modundan Çık' : '📺 Tam Ekran TV';
    btn.className = `px-2.5 py-1.5 rounded-lg text-xs font-extrabold border transition whitespace-nowrap shrink-0 ${
      next
        ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 shadow-sm'
        : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border-sky-500/40'
    }`;
  }
  const exitBtn = document.getElementById('enTvExitBarBtn');
  if (exitBtn) exitBtn.classList.toggle('hidden', !next);
  if (enState.configured && enState.broadcast) {
    enTsLastRenderMs = 0;
    renderElectionNightFrame();
  }
}

function enToggleTvMode() {
  enSetTvMode(!enState.tvMode);
}

function onLeaveElectionNightView() {
  if (enState.tvMode) {
    enSetTvMode(false);
  }
  if (enState.isPlaying) {
    pauseElectionNight();
  }
}

/* ---------- Harita Motoru (Meclis & CB için Bağımsız Etkileşimli SVG) ---------- */

function enResolveIntensityScaleBounds(autoMin, autoMax, cfg) {
  if (typeof resolveIntensityScaleBounds === 'function') {
    return resolveIntensityScaleBounds(autoMin, autoMax, cfg);
  }
  const autoMinVal = Number.isFinite(Number(autoMin)) ? Number(autoMin) : 0;
  const autoMaxVal = Number.isFinite(Number(autoMax)) ? Number(autoMax) : 0;
  const mode = cfg?.mode === 'custom' ? 'custom' : 'auto';
  const curve = cfg?.curve === 'linear' || cfg?.curve === 'strong' ? cfg.curve : 'soft';
  const gamma = curve === 'soft' ? 0.65 : curve === 'strong' ? 1.6 : 1;
  let minVal = autoMinVal;
  let maxVal = autoMaxVal;
  if (mode === 'custom') {
    if (cfg?.min !== null && cfg?.min !== undefined && cfg?.min !== '' && Number.isFinite(Number(cfg.min))) {
      minVal = Math.max(0, Math.min(100, Number(cfg.min)));
    }
    if (cfg?.max !== null && cfg?.max !== undefined && cfg?.max !== '' && Number.isFinite(Number(cfg.max))) {
      maxVal = Math.max(0, Math.min(100, Number(cfg.max)));
    }
    if (maxVal < minVal + 0.05) {
      if (minVal + 0.1 <= 100) maxVal = minVal + 0.1;
      else minVal = Math.max(0, maxVal - 0.1);
    }
  }
  return { minVal, maxVal, autoMinVal, autoMaxVal, mode, curve, gamma, isCustom: mode === 'custom' || curve !== 'soft' };
}

function enBuildNeutralIntensityGradient(gamma = 1) {
  if (typeof buildNeutralIntensityGradient === 'function') {
    return buildNeutralIntensityGradient(gamma);
  }
  return 'linear-gradient(90deg,#f8fafc 0%,#94a3b8 38%,#475569 72%,#0f172a 100%)';
}

function enGetChoroplethScale(hexColor, minVal, maxVal, gamma = 1) {
  if (typeof buildPartyColorScale === 'function') {
    return buildPartyColorScale(hexColor, minVal, maxVal, gamma);
  }
  return { colorFor: () => hexColor || '#64748b', gradientCss: hexColor || '#64748b', minVal, maxVal, gamma };
}

function enBuildIntensityScaleBarHtml(kind) {
  const isMv = kind === 'mv';
  const wrapId = isMv ? 'enMvIntensityScaleWrap' : 'enCbIntensityScaleWrap';
  const minId = isMv ? 'enMvScaleMinInput' : 'enCbScaleMinInput';
  const maxId = isMv ? 'enMvScaleMaxInput' : 'enCbScaleMaxInput';
  const hintId = isMv ? 'enMvScaleAutoHint' : 'enCbScaleAutoHint';
  const resetId = isMv ? 'enMvScaleResetBtn' : 'enCbScaleResetBtn';
  const ringCls = isMv ? 'focus:ring-rose-500' : 'focus:ring-violet-500';
  return `
    <div id="${wrapId}" class="hidden rounded-lg bg-slate-950/90 border border-slate-800 px-2.5 py-1.5 text-[10px] text-slate-300 tabular-nums">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-bold text-slate-200">Skala</span>
          <div class="inline-flex rounded bg-slate-900 p-0.5 border border-slate-700">
            <button type="button" data-en-scale-kind="${kind}" data-en-scale-mode="auto" class="en-scale-mode-btn px-1.5 py-0.5 rounded font-bold transition">Oto</button>
            <button type="button" data-en-scale-kind="${kind}" data-en-scale-mode="custom" class="en-scale-mode-btn px-1.5 py-0.5 rounded font-bold transition">Özel</button>
          </div>
          <div class="inline-flex items-center gap-1">
            <span class="text-slate-400">Alt %</span>
            <input id="${minId}" type="number" step="0.5" min="0" max="100" class="w-14 px-1 py-0.5 rounded border border-slate-700 bg-slate-900 text-white font-bold tabular-nums focus:outline-none focus:ring-1 ${ringCls}" />
            <span class="text-slate-500">–</span>
            <span class="text-slate-400">Üst %</span>
            <input id="${maxId}" type="number" step="0.5" min="0" max="100" class="w-14 px-1 py-0.5 rounded border border-slate-700 bg-slate-900 text-white font-bold tabular-nums focus:outline-none focus:ring-1 ${ringCls}" />
          </div>
          <div class="inline-flex rounded bg-slate-900 p-0.5 border border-slate-700">
            <button type="button" data-en-scale-kind="${kind}" data-en-scale-curve="soft" class="en-scale-curve-btn px-1.5 py-0.5 rounded font-bold transition">Yumuşak</button>
            <button type="button" data-en-scale-kind="${kind}" data-en-scale-curve="linear" class="en-scale-curve-btn px-1.5 py-0.5 rounded font-bold transition">Doğrusal</button>
            <button type="button" data-en-scale-kind="${kind}" data-en-scale-curve="strong" class="en-scale-curve-btn px-1.5 py-0.5 rounded font-bold transition">Keskin</button>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <span id="${hintId}" class="text-slate-400"></span>
          <button type="button" id="${resetId}" class="hidden px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold transition">Oto</button>
        </div>
      </div>
    </div>
  `;
}

function enSyncIntensityScaleUI(isMv, isVisible, autoMinVal, autoMaxVal) {
  const kind = isMv ? 'mv' : 'cb';
  const wrap = document.getElementById(isMv ? 'enMvIntensityScaleWrap' : 'enCbIntensityScaleWrap');
  if (!wrap) return;
  wrap.classList.toggle('hidden', !isVisible);
  if (!isVisible) return;

  const cfg = isMv ? enState.mvIntensityScale : enState.cbIntensityScale;
  const mode = cfg?.mode === 'custom' ? 'custom' : 'auto';
  const curve = cfg?.curve === 'linear' || cfg?.curve === 'strong' ? cfg.curve : 'soft';
  const aMin = Number.isFinite(Number(autoMinVal)) ? Number(autoMinVal) : 0;
  const aMax = Number.isFinite(Number(autoMaxVal)) ? Number(autoMaxVal) : 0;
  const activeBg = isMv ? 'bg-rose-600 text-white shadow-xs' : 'bg-violet-600 text-white shadow-xs';

  wrap.querySelectorAll(`.en-scale-mode-btn[data-en-scale-kind="${kind}"]`).forEach((btn) => {
    const active = btn.getAttribute('data-en-scale-mode') === mode;
    btn.className = `en-scale-mode-btn px-1.5 py-0.5 rounded font-bold transition ${active ? activeBg : 'text-slate-400 hover:text-white'}`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  wrap.querySelectorAll(`.en-scale-curve-btn[data-en-scale-kind="${kind}"]`).forEach((btn) => {
    const active = btn.getAttribute('data-en-scale-curve') === curve;
    btn.className = `en-scale-curve-btn px-1.5 py-0.5 rounded font-bold transition ${active ? activeBg : 'text-slate-400 hover:text-white'}`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const minInput = document.getElementById(isMv ? 'enMvScaleMinInput' : 'enCbScaleMinInput');
  const maxInput = document.getElementById(isMv ? 'enMvScaleMaxInput' : 'enCbScaleMaxInput');
  if (minInput && document.activeElement !== minInput) {
    minInput.value = mode === 'custom' && Number.isFinite(Number(cfg?.min)) ? String(cfg.min) : aMin.toFixed(1);
    minInput.classList.toggle('text-slate-400', mode !== 'custom');
    minInput.classList.toggle('text-white', mode === 'custom');
  }
  if (maxInput && document.activeElement !== maxInput) {
    maxInput.value = mode === 'custom' && Number.isFinite(Number(cfg?.max)) ? String(cfg.max) : aMax.toFixed(1);
    maxInput.classList.toggle('text-slate-400', mode !== 'custom');
    maxInput.classList.toggle('text-white', mode === 'custom');
  }

  const hintEl = document.getElementById(isMv ? 'enMvScaleAutoHint' : 'enCbScaleAutoHint');
  if (hintEl) hintEl.textContent = `Oto: %${enFmtPct(aMin, 1)}–%${enFmtPct(aMax, 1)}`;
  const resetBtn = document.getElementById(isMv ? 'enMvScaleResetBtn' : 'enCbScaleResetBtn');
  if (resetBtn) resetBtn.classList.toggle('hidden', mode !== 'custom' && curve === 'soft');
}

function enGetWinnerTopPct(res, isRegion = false, isMv = true) {
  if (!res) return null;
  if (isRegion) {
    const rArr = isMv ? res.mvRanked : res.cbRanked;
    const topItem = isMv ? enPickNonDiger(rArr) : rArr?.[0];
    const fallbackLeader = isMv && enIsDigerId(res.leader?.id) ? null : res.leader;
    const v = Number(topItem?.val ?? fallbackLeader?.val);
    return Number.isFinite(v) ? v : null;
  }
  const top0 = isMv ? enPickNonDiger(res.ranked) : res.ranked?.[0];
  if (top0 && Number.isFinite(Number(top0.val))) return Number(top0.val);
  if (res.winnerId && !(isMv && enIsDigerId(res.winnerId)) && res.simVotes && Number.isFinite(Number(res.simVotes[res.winnerId]))) {
    return Number(res.simVotes[res.winnerId]);
  }
  return null;
}

function enGetWinnerDefaultOpacity(topPct, isMv, layer) {
  const fallback = isMv ? 30 : 40;
  const pct = Number.isFinite(topPct) ? topPct : fallback;
  const div = isMv ? 100 : 110;
  if (layer === 'region') {
    return Math.min(0.96, Math.max(0.72, 0.54 + pct / div));
  }
  if (layer === 'focused') {
    return Math.min(0.96, Math.max(0.58, (isMv ? 0.45 : 0.44) + pct / div));
  }
  if (layer === 'district') {
    return Math.min(0.95, Math.max(0.56, (isMv ? 0.44 : 0.42) + pct / div));
  }
  return Math.min(0.95, Math.max(0.55, (isMv ? 0.45 : 0.42) + pct / div));
}

function enBlendFillOnLight(hexColor, alpha) {
  const base = hexColor || '#64748b';
  const op = Math.max(0, Math.min(1, Number(alpha)));
  if (!Number.isFinite(op) || typeof d3 === 'undefined' || !d3.interpolateRgb) return base;
  return d3.interpolateRgb('#f1f5f9', base)(op);
}

function enComputeWinnerIntensityStats(bc, frame, isMv, useRegStats, isDistrictLevel, activeRegFocus, zoomedPid) {
  const data = isMv ? frame?.mv : frame?.cb;
  if (!bc || !data) return null;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel = '—';
  let maxLabel = '—';
  let minWinnerId = null;
  let maxWinnerId = null;
  let totalCount = 0;

  const visit = (val, winnerId, label) => {
    if (!Number.isFinite(val)) return;
    if (isMv && enIsDigerId(winnerId)) return;
    totalCount += 1;
    if (val < minVal) {
      minVal = val;
      minLabel = label;
      minWinnerId = winnerId;
    }
    if (val > maxVal) {
      maxVal = val;
      maxLabel = label;
      maxWinnerId = winnerId;
    }
  };

  if (zoomedPid && data.distResults && bc.districts) {
    for (let i = 0; i < bc.districts.length; i++) {
      const dist = bc.districts[i];
      if (Number(dist.provId) !== Number(zoomedPid)) continue;
      const r = data.distResults[i];
      if (!r || r.openFrac <= 1e-9) continue;
      visit(enGetWinnerTopPct(r, false, isMv), r.winnerId, dist.name || '');
    }
  } else if (useRegStats && frame.regionResults) {
    for (const reg of EN_GEO_REGIONS) {
      const rr = frame.regionResults[reg.id];
      if (!rr || rr.openedVotes <= 1e-9) continue;
      const rArr = isMv ? rr.mvRanked : rr.cbRanked;
      const topItem = isMv ? enPickNonDiger(rArr) : rArr?.[0];
      const wId = topItem?.id || (!(isMv && enIsDigerId(rr.leader?.id)) ? rr.leader?.id : null) || null;
      visit(enGetWinnerTopPct(rr, true, isMv), wId, reg.short || reg.id);
    }
  } else if (isDistrictLevel && data.distResults && bc.districts) {
    for (let i = 0; i < bc.districts.length; i++) {
      const dist = bc.districts[i];
      if (activeRegFocus && (dist.region || 'Marmara') !== activeRegFocus) continue;
      const r = data.distResults[i];
      if (!r || r.openFrac <= 1e-9) continue;
      const pName = dist.provName || '';
      visit(enGetWinnerTopPct(r, false, isMv), r.winnerId, pName ? `${pName} · ${dist.name}` : (dist.name || ''));
    }
  } else if (typeof PROVINCES !== 'undefined') {
    for (const p of PROVINCES) {
      if (activeRegFocus && (p.region || 'Marmara') !== activeRegFocus) continue;
      const r = data.provinceResults?.[p.id];
      if (!r || r.openedVotes <= 1e-9) continue;
      visit(enGetWinnerTopPct(r, false, isMv), r.winnerId, p.name || '');
    }
  }

  if (totalCount === 0 || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return null;
  }

  const resolved = enResolveIntensityScaleBounds(minVal, maxVal, isMv ? enState.mvIntensityScale : enState.cbIntensityScale);
  const lookupMap = isMv ? bc.partyById : bc.cbCandById;
  const scaleCache = {};
  const colorFor = (winnerId, val) => {
    const baseHex = lookupMap?.[winnerId]?.color || '#64748b';
    const key = winnerId || '_default';
    if (!scaleCache[key]) {
      scaleCache[key] = enGetChoroplethScale(baseHex, resolved.minVal, resolved.maxVal, resolved.gamma);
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
    gradientCss: enBuildNeutralIntensityGradient(resolved.gamma),
    minLabel,
    maxLabel,
    minWinnerId,
    maxWinnerId,
    totalCount,
    colorFor,
  };
}

function enGetDeltaChoroplethScale(minVal, maxVal) {
  if (typeof buildPartyDeltaColorScale === 'function') {
    return buildPartyDeltaColorScale(minVal, maxVal);
  }
  const maxAbs = Math.max(0.25, Math.abs(Number(minVal) || 0), Math.abs(Number(maxVal) || 0));
  return {
    colorFor: (d) => (Math.abs(d) < 0.01 ? '#f8fafc' : d > 0 ? '#10b981' : '#ef4444'),
    gradientCss: 'linear-gradient(90deg, #991b1b 0%, #ef4444 25%, #f8fafc 50%, #10b981 75%, #047857 100%)',
    minVal,
    maxVal,
    maxAbs,
  };
}

function enGetBallotColor(openPct) {
  const t = Math.max(0, Math.min(1, (Number(openPct) || 0) / 100));
  if (t <= 1e-6) return '#1e293b';
  if (typeof d3 !== 'undefined' && d3.interpolateRgbBasis) {
    return d3.interpolateRgbBasis(['#334155', '#0284c7', '#10b981', '#22c55e'])(t);
  }
  return '#10b981';
}

function initEnMapRuntime(kind) {
  const rt = enMapRuntimes[kind];
  const svgEl = document.getElementById(rt.svgId);
  if (!svgEl || typeof d3 === 'undefined') return false;
  if (rt.initialized && svgEl.querySelector('g.en-root-g')) return true;

  const vb = typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660';
  const svg = d3.select(svgEl).attr('viewBox', vb).attr('preserveAspectRatio', 'xMidYMid meet');
  svg.selectAll('*').remove();

  const rootG = svg.append('g').attr('class', 'en-root-g');
  rt.rootG = rootG;
  rt.provincesG = rootG.append('g').attr('class', 'en-provinces-layer').attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
  rt.regionsMergedG = rootG.append('g').attr('class', 'en-regions-merged-layer').attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round').style('display', 'none');
  rt.focusedDistrictsG = rootG.append('g').attr('class', 'en-focused-districts-layer').style('display', 'none');
  rt.focusedDistrictLabelsG = rootG.append('g').attr('class', 'en-focused-dist-labels-layer pointer-events-none').style('display', 'none');
  rt.nationalDistrictsG = rootG.append('g').attr('class', 'en-national-districts-layer').style('display', 'none');
  rt.nationalBordersG = rootG.append('g').attr('class', 'en-national-borders-layer pointer-events-none').style('display', 'none');
  rt.dotsG = rootG.append('g').attr('class', 'en-dots-layer pointer-events-none');
  rt.labelsG = rootG.append('g').attr('class', 'en-labels-layer pointer-events-none');
  rt.regionLabelsG = rootG.append('g').attr('class', 'en-region-labels-layer pointer-events-none').style('display', 'none');

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([[-60, -60], [1500, 700]]);
  if (typeof window.configureSmoothMapZoom === 'function') {
    window.configureSmoothMapZoom(svg, rt.rootG, zoomBehavior);
  } else {
    zoomBehavior.on('zoom', (event) => {
      rt.rootG.attr('transform', event.transform);
    });
    svg.call(zoomBehavior).on('dblclick.zoom', null);
  }
  if (typeof window.attachMapTouchLongPressTooltips === 'function') {
    window.attachMapTouchLongPressTooltips(svg.node(), {
      onRegion: (ev, rName) => enShowGeoRegionTooltip(ev, kind, rName),
      onDistrict: (ev, pId, dId) => enShowTooltip(ev, kind, 'district', pId, dId),
      onProvince: (ev, pId) => enShowTooltip(ev, kind, 'province', pId, null),
    });
  }
  rt.svg = svg;
  rt.zoomBehavior = zoomBehavior;
  rt.viewBox = vb;
  rt.centroids = {};
  rt.regionCentroids = {};
  rt.focusedProvId = null;
  rt.focusedLabelsProvId = null;
  rt.lastRaisedProvId = null;
  rt.lastDotsSig = null;
  rt.lastRegDotsFocus = null;
  rt.labelsBuilt = false;
  rt.regionLabelsBuilt = false;
  rt.nationalBuilt = false;
  rt.initialized = true;

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const mappedProvs = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    ...p,
    _d: svgData[p.id].d,
    _center: svgData[p.id].center,
  }));
  for (const p of mappedProvs) {
    if (Array.isArray(p._center) && p._center.length === 2) rt.centroids[p.id] = p._center;
  }

  rt.provincesG
    .selectAll('path.en-prov-path')
    .data(mappedProvs, (d) => d.id)
    .join('path')
    .attr('class', 'en-prov-path cursor-pointer')
    .attr('data-prov-id', (d) => d.id)
    .attr('d', (d) => d._d)
    .attr('stroke', '#0f172a')
    .attr('stroke-width', 1.2)
    .on('mouseenter', (event, d) => enShowTooltip(event, kind, 'province', d.id, null))
    .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
    .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
    .on('click', (_, d) => enHandleProvinceClick(kind, d.id));

  // Bölgesel Bakış: Aynı coğrafi bölgedeki illeri iç çizgisiz tek gövde gösteren katman
  for (const rCfg of EN_GEO_REGIONS) {
    const rProvs = mappedProvs.filter((p) => (p.region || 'Marmara') === rCfg.id);
    if (rProvs.length === 0) continue;
    let sx = 0, sy = 0, sc = 0;
    for (const p of rProvs) {
      if (Array.isArray(p._center)) { sx += p._center[0]; sy += p._center[1]; sc += 1; }
    }
    if (sc > 0) rt.regionCentroids[rCfg.id] = [sx / sc, sy / sc];

    const rg = rt.regionsMergedG
      .append('g')
      .attr('class', 'en-reg-union cursor-pointer')
      .attr('data-en-geo-region', rCfg.id);

    rg.selectAll('path.en-reg-union-border')
      .data(rProvs, (d) => d.id)
      .join('path')
      .attr('class', 'en-reg-union-border')
      .attr('d', (d) => d._d)
      .attr('fill', 'none')
      .attr('stroke', '#020617')
      .attr('stroke-width', 3.2)
      .style('pointer-events', 'none');

    rg.selectAll('path.en-reg-union-fill')
      .data(rProvs, (d) => d.id)
      .join('path')
      .attr('class', 'en-reg-union-fill')
      .attr('d', (d) => d._d)
      .attr('stroke-width', 0.95);

    rg.attr('data-geo-region', rCfg.id)
      .on('mouseenter', (event) => enShowGeoRegionTooltip(event, kind, rCfg.id))
      .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
      .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
      .on('click', () => enSelectGeoRegion(rCfg.id, true));
  }

  return true;
}

function enBuildNationalDistricts(kind) {
  const rt = enMapRuntimes[kind];
  if (rt.nationalBuilt || !rt.initialized) return;
  const allDistData = typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  if (!allDistData) return;

  const flat = [];
  for (const pk of Object.keys(allDistData)) {
    const cfg = allDistData[pk];
    for (const d of cfg.districts || []) {
      flat.push({ id: d.id, provId: cfg.provId, name: d.name, d: d.d });
    }
  }
  rt.nationalDistrictsG
    .selectAll('path.en-nat-dist-path')
    .data(flat, (d) => d.id)
    .join('path')
    .attr('class', 'en-nat-dist-path cursor-pointer')
    .attr('data-prov-id', (d) => d.provId)
    .attr('data-dist-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('stroke', 'rgba(15,23,42,0.45)')
    .attr('stroke-width', 0.45)
    .style('vector-effect', 'non-scaling-stroke')
    .on('mouseenter', (event, d) => enShowTooltip(event, kind, 'district', d.provId, d.id))
    .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
    .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
    .on('click', (_, d) => {
      const isRegMode = enState.mapLevel === 'region';
      if (isRegMode) {
        const regName = PROVINCE_MAP[Number(d.provId)]?.region || 'Marmara';
        if (!enState.mapRegionFocus || enState.mapRegionFocus === 'all' || regName !== enState.mapRegionFocus) {
          enSelectGeoRegion(regName, true);
          return;
        }
      }
      enSelectDistrict(d.provId, d.id);
    });

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const borders = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({ id: p.id, d: svgData[p.id].d }));
  rt.nationalBordersG
    .selectAll('path.en-nat-border')
    .data(borders, (d) => d.id)
    .join('path')
    .attr('class', 'en-nat-border')
    .attr('data-border-prov-id', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', 'rgba(255,255,255,0.65)')
    .attr('stroke-width', 1.2)
    .style('vector-effect', 'non-scaling-stroke');

  rt.nationalBuilt = true;
}

function enEnsureFocusedDistricts(kind, provId) {
  const rt = enMapRuntimes[kind];
  const allDistData = typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA;
  const cfg = allDistData ? allDistData[provId] : null;
  if (!cfg || !Array.isArray(cfg.districts)) {
    rt.focusedDistrictsG.selectAll('*').remove();
    rt.focusedDistrictLabelsG.selectAll('*').remove();
    rt.focusedProvId = null;
    return null;
  }
  if (rt.focusedProvId !== provId) {
    rt.focusedDistrictsG.selectAll('*').remove();
    rt.focusedDistrictsG
      .selectAll('path.en-foc-dist-path')
      .data(cfg.districts, (d) => d.id)
      .join('path')
      .attr('class', 'en-foc-dist-path cursor-pointer')
      .attr('data-prov-id', cfg.provId)
      .attr('data-dist-id', (d) => d.id)
      .attr('d', (d) => d.d)
      .on('mouseenter', (event, d) => enShowTooltip(event, kind, 'district', cfg.provId, d.id))
      .on('mousemove', (event) => typeof moveMapTooltip === 'function' && moveMapTooltip(event))
      .on('mouseleave', () => typeof hideMapTooltip === 'function' && hideMapTooltip())
      .on('click', (event, d) => {
        event.stopPropagation();
        enSelectDistrict(cfg.provId, d.id);
      });
    rt.focusedProvId = provId;
  }
  return cfg;
}

function enZoomMapToProvince(kind, provId) {
  const rt = enMapRuntimes[kind];
  if (!rt.initialized || !rt.svg || !rt.zoomBehavior) return;
  const vbParts = rt.viewBox.split(/\s+/).map(Number);
  const vbX = vbParts[0] || -15;
  const vbY = vbParts[1] || -15;
  const vbW = vbParts[2] || 1470;
  const vbH = vbParts[3] || 660;
  const node = rt.provincesG.selectAll('path.en-prov-path').filter(function () {
    return Number(this.getAttribute('data-prov-id')) === Number(provId);
  }).node();
  if (!node || typeof node.getBBox !== 'function') return;
  const bbox = node.getBBox();
  if (!bbox || bbox.width <= 0 || bbox.height <= 0) return;
  const k = Math.max(1.8, Math.min(13, Math.min(vbW / (bbox.width * 1.45), vbH / (bbox.height * 1.45))));
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const transform = d3.zoomIdentity.translate(vbX + vbW / 2 - k * cx, vbY + vbH / 2 - k * cy).scale(k);
  rt.svg.transition().duration(320).call(rt.zoomBehavior.transform, transform);
}

function enZoomMapToGeoRegion(kind, regionName) {
  const rt = enMapRuntimes[kind];
  if (!rt.initialized || !rt.svg || !rt.zoomBehavior || !regionName) return;
  const vbParts = rt.viewBox.split(/\s+/).map(Number);
  const vbX = vbParts[0] || -15;
  const vbY = vbParts[1] || -15;
  const vbW = vbParts[2] || 1470;
  const vbH = vbParts[3] || 660;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  rt.provincesG
    .selectAll('path.en-prov-path')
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
  const k = Math.max(1.45, Math.min(7.5, Math.min(vbW / (w * 1.28), vbH / (h * 1.28))));
  const cx = minX + w / 2;
  const cy = minY + h / 2;
  const transform = d3.zoomIdentity.translate(vbX + vbW / 2 - k * cx, vbY + vbH / 2 - k * cy).scale(k);
  rt.svg.transition().duration(320).call(rt.zoomBehavior.transform, transform);
}

function enSelectGeoRegion(regionName, zoomInto = true) {
  if (!regionName) return;
  enState.selectedProvinceId = null;
  enState.zoomedProvinceId = null;
  enState.selectedRegionId = null;
  enState.selectedDistrictId = null;
  enState.mapRegionFocus = regionName;
  enState.tableRegionFilter = regionName;
  enState.regionSideView = true;
  for (const kind of ['mv', 'cb']) {
    const rt = enMapRuntimes[kind];
    if (!rt.initialized) continue;
    rt.focusedProvId = null;
    const isKindReg = enState.mapLevel === 'region';
    if (zoomInto && isKindReg) {
      enZoomMapToGeoRegion(kind, regionName);
    }
  }
  renderElectionNightFrame();
}

function enResetGeoRegionFocus() {
  enState.selectedProvinceId = null;
  enState.zoomedProvinceId = null;
  enState.selectedRegionId = null;
  enState.selectedDistrictId = null;
  enState.mapRegionFocus = 'all';
  enState.tableRegionFilter = 'all';
  enState.regionSideView = false;
  for (const kind of ['mv', 'cb']) {
    const rt = enMapRuntimes[kind];
    if (!rt.initialized || !rt.svg || !rt.zoomBehavior) continue;
    rt.focusedProvId = null;
    rt.svg.transition().duration(260).call(rt.zoomBehavior.transform, d3.zoomIdentity);
  }
  renderElectionNightFrame();
}

function enHandleProvinceClick(kind, provId) {
  const isRegMode = enState.mapLevel === 'region';
  if (isRegMode) {
    const regName = PROVINCE_MAP[Number(provId)]?.region || 'Marmara';
    if (!enState.mapRegionFocus || enState.mapRegionFocus === 'all' || regName !== enState.mapRegionFocus) {
      enSelectGeoRegion(regName, true);
      return;
    }
  }
  enSelectProvince(provId, true);
}

function enResetMapZoom(clearFocus = true) {
  const wasZoomedProv = enState.zoomedProvinceId !== null;
  const anyRegionMode = enState.mapLevel === 'region';
  const hasGeoRegFocus = anyRegionMode && enState.mapRegionFocus && enState.mapRegionFocus !== 'all';

  if (clearFocus) {
    enState.selectedProvinceId = null;
    enState.zoomedProvinceId = null;
    enState.selectedRegionId = null;
    enState.selectedDistrictId = null;
    if (wasZoomedProv && hasGeoRegFocus) {
      enState.regionSideView = true;
    } else if (!wasZoomedProv && hasGeoRegFocus) {
      enState.mapRegionFocus = 'all';
      enState.tableRegionFilter = 'all';
      enState.regionSideView = false;
    } else {
      enState.regionSideView = false;
    }
  }
  for (const kind of ['mv', 'cb']) {
    const rt = enMapRuntimes[kind];
    if (!rt.initialized || !rt.svg || !rt.zoomBehavior) continue;
    if (clearFocus) rt.focusedProvId = null;
    const isKindReg = enState.mapLevel === 'region';
    if (wasZoomedProv && hasGeoRegFocus && isKindReg) {
      enZoomMapToGeoRegion(kind, enState.mapRegionFocus);
    } else {
      rt.svg.transition().duration(260).call(rt.zoomBehavior.transform, d3.zoomIdentity);
    }
  }
  renderElectionNightFrame();
}

function enZoomMapBy(kind, factor) {
  const rt = enMapRuntimes[kind];
  if (rt.initialized && rt.svg && rt.zoomBehavior) {
    rt.svg.transition().duration(200).call(rt.zoomBehavior.scaleBy, factor);
  }
}

function enSelectProvince(provId, zoomInto = true) {
  const pid = Number(provId);
  const sameProv = enState.selectedProvinceId === pid;
  enState.selectedProvinceId = pid;
  enState.selectedDistrictId = null;
  enState.regionSideView = false;
  if (!sameProv) enState.selectedRegionId = null;

  if (zoomInto && enState.mapLevel !== 'district') {
    enState.zoomedProvinceId = pid;
    for (const kind of ['mv', 'cb']) {
      if (enMapRuntimes[kind].initialized) enZoomMapToProvince(kind, pid);
    }
  }
  renderElectionNightFrame();
}

function enSelectDistrict(provId, distId) {
  enState.selectedProvinceId = Number(provId);
  enState.selectedDistrictId = distId;
  enState.regionSideView = false;
  if (typeof ELECTORAL_REGIONS_BY_PROVINCE !== 'undefined') {
    const regs = ELECTORAL_REGIONS_BY_PROVINCE[Number(provId)];
    if (regs) {
      const found = regs.find((r) => (r.districtIds || []).includes(distId));
      enState.selectedRegionId = found ? found.id : null;
    } else {
      enState.selectedRegionId = null;
    }
  }
  renderElectionNightFrame();
}

function enSelectRegion(provId, regionId) {
  enState.selectedProvinceId = Number(provId);
  enState.selectedRegionId = enState.selectedRegionId === regionId ? null : regionId;
  enState.selectedDistrictId = null;
  enState.regionSideView = false;
  if (enState.mapLevel !== 'district') {
    enState.zoomedProvinceId = Number(provId);
    for (const kind of ['mv', 'cb']) {
      if (enMapRuntimes[kind].initialized) enZoomMapToProvince(kind, Number(provId));
    }
  }
  renderElectionNightFrame();
}

/* ---------- Harita Boyama (Meclis & CB) ---------- */

function enPaintMap(kind, frame) {
  const bc = enState.broadcast;
  if (!bc || !frame) return;
  if (!initEnMapRuntime(kind)) return;
  const rt = enMapRuntimes[kind];
  const isMv = kind === 'mv';
  const data = isMv ? frame.mv : frame.cb;
  if (!data) return;

  const isDistrictLevel = enState.mapLevel === 'district';
  const isRegMode = enState.mapLevel === 'region';
  const zoomedPid = !isDistrictLevel && enState.zoomedProvinceId ? Number(enState.zoomedProvinceId) : null;
  const activeRegFocus = isRegMode && enState.mapRegionFocus && enState.mapRegionFocus !== 'all' ? enState.mapRegionFocus : null;
  const useRegStats = Boolean(isRegMode && !activeRegFocus && !zoomedPid && frame.regionResults);
  const activeRegionObj = enState.selectedRegionId && typeof ELECTORAL_REGION_BY_ID !== 'undefined'
    ? ELECTORAL_REGION_BY_ID[enState.selectedRegionId] || null
    : null;
  const activeRegionDistSet = activeRegionObj && Number(activeRegionObj.provId) === Number(zoomedPid || enState.selectedProvinceId)
    ? new Set(activeRegionObj.districtIds || [])
    : null;

  // Renk skalası / mod hazırlığı
  const mvMode = enState.mvMapMode;
  const cbMode = enState.cbMapMode;
  let scale = null;
  let mvAllianceCtx = null;
  let mvFocusAllBlock = null;

  if (isMv) {
    const nonDigerSimIds = bc.simPartyIds.filter((p) => !enIsDigerId(p));
    const fallbackPartyId = nonDigerSimIds[0] || bc.simPartyIds[0];
    if (mvMode === 'party') {
      const pid = (bc.partyById[enState.mvMapPartyId] && (nonDigerSimIds.length === 0 || !enIsDigerId(enState.mvMapPartyId)))
        ? enState.mvMapPartyId
        : fallbackPartyId;
      enState.mvMapPartyId = pid;
      let mn = Infinity, mx = -Infinity;
      if (useRegStats) {
        for (const r of EN_GEO_REGIONS) {
          const rr = frame.regionResults[r.id];
          if (!rr || rr.openedVotes <= 1e-9) continue;
          const v = rr.mvSimVotes?.[pid] || 0;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      } else if (isDistrictLevel) {
        for (let i = 0; i < bc.districts.length; i++) {
          const r = data.distResults[i];
          if (!r || r.openFrac <= 1e-9) continue;
          const v = r.simVotes[pid] || 0;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      } else {
        for (const p of PROVINCES) {
          const r = data.provinceResults[p.id];
          if (!r || r.openedVotes <= 1e-9) continue;
          const v = r.simVotes[pid] || 0;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      if (!Number.isFinite(mn)) mn = 0;
      if (!Number.isFinite(mx)) mx = 50;
      const resScale = enResolveIntensityScaleBounds(mn, mx, enState.mvIntensityScale);
      scale = enGetChoroplethScale(bc.partyById[pid]?.color || '#38bdf8', resScale.minVal, resScale.maxVal, resScale.gamma);
      scale.autoMinVal = resScale.autoMinVal;
      scale.autoMaxVal = resScale.autoMaxVal;
      scale.isCustom = resScale.isCustom;
    } else if (mvMode === 'partyDelta') {
      const pid = (bc.partyById[enState.mvMapPartyId] && (nonDigerSimIds.length === 0 || !enIsDigerId(enState.mvMapPartyId)))
        ? enState.mvMapPartyId
        : fallbackPartyId;
      enState.mvMapPartyId = pid;
      let mn = Infinity, mx = -Infinity;
      if (useRegStats) {
        for (const r of EN_GEO_REGIONS) {
          const rr = frame.regionResults[r.id];
          if (!rr || rr.openedVotes <= 1e-9) continue;
          const d = (rr.mvSimVotes?.[pid] || 0) - (rr.mvBaseVotes?.[pid] || 0);
          if (d < mn) mn = d;
          if (d > mx) mx = d;
        }
      } else if (isDistrictLevel) {
        for (let i = 0; i < bc.districts.length; i++) {
          const r = data.distResults[i];
          if (!r || r.openFrac <= 1e-9) continue;
          const d = (r.simVotes[pid] || 0) - (r.effBase?.[pid] || 0);
          if (d < mn) mn = d;
          if (d > mx) mx = d;
        }
      } else {
        for (const p of PROVINCES) {
          const r = data.provinceResults[p.id];
          if (!r || r.openedVotes <= 1e-9) continue;
          const d = (r.simVotes[pid] || 0) - (r.effBase?.[pid] || 0);
          if (d < mn) mn = d;
          if (d > mx) mx = d;
        }
      }
      if (!Number.isFinite(mn)) mn = -5;
      if (!Number.isFinite(mx)) mx = 5;
      scale = enGetDeltaChoroplethScale(mn, mx);
    } else if (mvMode === 'alliance') {
      const blocks = [];
      const cov = new Set();
      for (const all of bc.alliances) {
        const mems = (all.members || []).filter((m) => m !== 'diger' && bc.partyById[m] && !cov.has(m));
        if (!mems.length) continue;
        mems.forEach((m) => cov.add(m));
        blocks.push({ id: all.id, name: all.name, color: all.color, members: mems });
      }
      for (const p of bc.parties) {
        if (!cov.has(p.id)) blocks.push({ id: `solo_${p.id}`, name: p.short, color: p.color, members: [p.id] });
      }
      mvAllianceCtx = { blocks, blockById: Object.fromEntries(blocks.map((b) => [b.id, b])) };
      if (enIsDigerId(enState.mvMapAllianceFocusId)) enState.mvMapAllianceFocusId = 'all';
      mvFocusAllBlock = !enIsDigerId(enState.mvMapAllianceFocusId) ? (mvAllianceCtx.blockById[enState.mvMapAllianceFocusId] || null) : null;
      if (mvFocusAllBlock) {
        let mn = Infinity, mx = -Infinity;
        if (useRegStats) {
          for (const r of EN_GEO_REGIONS) {
            const rr = frame.regionResults[r.id];
            if (!rr || rr.openedVotes <= 1e-9) continue;
            const v = mvFocusAllBlock.members.reduce((a, m) => a + (rr.mvSimVotes?.[m] || 0), 0);
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        } else {
          for (const p of PROVINCES) {
            const r = data.provinceResults[p.id];
            if (!r || r.openedVotes <= 1e-9) continue;
            const v = mvFocusAllBlock.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
        }
        const resScale = enResolveIntensityScaleBounds(Number.isFinite(mn) ? mn : 0, Number.isFinite(mx) ? mx : 50, enState.mvIntensityScale);
        scale = enGetChoroplethScale(mvFocusAllBlock.color, resScale.minVal, resScale.maxVal, resScale.gamma);
        scale.autoMinVal = resScale.autoMinVal;
        scale.autoMaxVal = resScale.autoMaxVal;
        scale.isCustom = resScale.isCustom;
      }
    }
  } else {
    if (cbMode === 'candidate') {
      const cid = bc.cbCandById[enState.cbMapCandId] ? enState.cbMapCandId : bc.cbCandIds[0];
      enState.cbMapCandId = cid;
      let mn = Infinity, mx = -Infinity;
      if (useRegStats) {
        for (const r of EN_GEO_REGIONS) {
          const rr = frame.regionResults[r.id];
          if (!rr || rr.openedVotes <= 1e-9) continue;
          const v = rr.cbSimVotes?.[cid] || 0;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      } else {
        for (const p of PROVINCES) {
          const r = data.provinceResults[p.id];
          if (!r || r.openedVotes <= 1e-9) continue;
          const v = r.simVotes[cid] || 0;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      const resScale = enResolveIntensityScaleBounds(Number.isFinite(mn) ? mn : 0, Number.isFinite(mx) ? mx : 60, enState.cbIntensityScale);
      scale = enGetChoroplethScale(bc.cbCandById[cid]?.color || '#38bdf8', resScale.minVal, resScale.maxVal, resScale.gamma);
      scale.autoMinVal = resScale.autoMinVal;
      scale.autoMaxVal = resScale.autoMaxVal;
      scale.isCustom = resScale.isCustom;
    }
  }

  const embargoActive = enEvaluateEmbargoStatus(bc, frame).active;
  const activeWinMode = isMv ? mvMode === 'winner' : cbMode === 'winner';
  const rawWinStyle = isMv ? enState.mvMapWinnerStyle : enState.cbMapWinnerStyle;
  const winnerStyle = rawWinStyle === 'solid' || rawWinStyle === 'intensity' ? rawWinStyle : 'default';
  const isWinnerSolid = activeWinMode && winnerStyle === 'solid';
  const isWinnerIntensity = activeWinMode && winnerStyle === 'intensity';
  const winnerIntensityStats = (isWinnerIntensity && !embargoActive)
    ? enComputeWinnerIntensityStats(bc, frame, isMv, useRegStats, isDistrictLevel, activeRegFocus, zoomedPid)
    : null;

  const colorMvRegion = (r, isOpened, geoReg = null) => {
    if (isRegMode && activeRegFocus && geoReg !== activeRegFocus) return '#1e293b';
    if (!isOpened) return '#1e293b';
    if (mvMode === 'ballot') return enGetBallotColor(r.openPct !== undefined ? r.openPct : r.openFrac * 100);
    if (embargoActive) return '#1e293b';
    if (mvMode === 'party') return scale.colorFor(r.simVotes[enState.mvMapPartyId] || 0);
    if (mvMode === 'partyDelta') {
      const pid = enState.mvMapPartyId;
      return scale.colorFor((r.simVotes[pid] || 0) - (r.effBase?.[pid] || 0));
    }
    if (mvMode === 'alliance' && mvAllianceCtx) {
      if (mvFocusAllBlock) {
        const v = mvFocusAllBlock.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
        return scale.colorFor(v);
      }
      let best = null, bestV = -1;
      for (const b of mvAllianceCtx.blocks) {
        if (enIsDigerId(b.id)) continue;
        const v = b.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
        if (v > bestV) { bestV = v; best = b; }
      }
      return best ? best.color : '#64748b';
    }
    if (mvMode === 'flipped' && !r.flipped) return '#334155';
    if (isWinnerIntensity && winnerIntensityStats) {
      const topPct = enGetWinnerTopPct(r, false, true);
      if (Number.isFinite(topPct)) return winnerIntensityStats.colorFor(r.winnerId, topPct);
    }
    return bc.partyById[r.winnerId]?.color || '#64748b';
  };

  const colorCbRegion = (r, isOpened, geoReg = null) => {
    if (isRegMode && activeRegFocus && geoReg !== activeRegFocus) return '#1e293b';
    if (!isOpened) return '#1e293b';
    if (cbMode === 'ballot') return enGetBallotColor(r.openPct !== undefined ? r.openPct : r.openFrac * 100);
    if (embargoActive) return '#1e293b';
    if (cbMode === 'candidate') return scale.colorFor(r.simVotes[enState.cbMapCandId] || 0);
    if (isWinnerIntensity && winnerIntensityStats) {
      const topPct = enGetWinnerTopPct(r, false, false);
      if (Number.isFinite(topPct)) return winnerIntensityStats.colorFor(r.winnerId, topPct);
    }
    return bc.cbCandById[r.winnerId]?.color || '#64748b';
  };

  const renderFocused = (cfg) => {
    if (!cfg) {
      rt.focusedDistrictsG.style('display', 'none');
      rt.focusedDistrictLabelsG.style('display', 'none');
      return;
    }
    const vbParts = (cfg.viewBox || '0 0 180 120').split(/\s+/).map(Number);
    const vbScale = Math.max(vbParts[2] || 180, vbParts[3] || 120);
    const baseStroke = Math.max(0.28, Math.min(0.95, vbScale * 0.0042));
    const selStroke = Math.max(0.85, Math.min(2.3, vbScale * 0.01));
    const focReg = (typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[cfg.provId]?.region : null) || 'Marmara';

    rt.focusedDistrictsG.style('display', null);
    rt.focusedDistrictsG
      .selectAll('path.en-foc-dist-path')
      .attr('fill', function () {
        const did = this.getAttribute('data-dist-id');
        const idx = bc.distIndexById[did];
        if (idx === undefined) return '#1e293b';
        const r = data.distResults[idx];
        const rawFill = isMv ? colorMvRegion(r, r.openFrac > 1e-9, focReg) : colorCbRegion(r, r.openFrac > 1e-9, focReg);
        if (activeWinMode && !embargoActive && !isWinnerIntensity && !isWinnerSolid && r && r.openFrac > 1e-9) {
          return enBlendFillOnLight(rawFill, enGetWinnerDefaultOpacity(enGetWinnerTopPct(r, false, isMv), isMv, 'focused'));
        }
        return rawFill;
      })
      .attr('fill-opacity', function () {
        const did = this.getAttribute('data-dist-id');
        if (activeRegionDistSet) return activeRegionDistSet.has(did) ? 0.96 : 0.22;
        if (!activeWinMode || embargoActive) return 0.92;
        if (isWinnerSolid) return 0.94;
        const idx = bc.distIndexById[did];
        const r = idx !== undefined ? data.distResults[idx] : null;
        if (!r || r.openFrac <= 1e-9) return 0.92;
        return 0.96;
      })
      .attr('stroke', function () {
        const did = this.getAttribute('data-dist-id');
        if (did === enState.selectedDistrictId) return '#facc15';
        if (activeRegionDistSet && activeRegionDistSet.has(did)) return '#f8fafc';
        return 'rgba(15,23,42,0.75)';
      })
      .attr('stroke-width', function () {
        const did = this.getAttribute('data-dist-id');
        return did === enState.selectedDistrictId ? selStroke : baseStroke;
      });

    if (!enState.showDistrictLabels) {
      rt.focusedDistrictLabelsG.style('display', 'none');
    } else {
      rt.focusedDistrictLabelsG.style('display', null);
      if (rt.focusedLabelsProvId !== cfg.provId) {
        const count = cfg.districts.length || 1;
        const fs = Math.max(1.5, Math.min(5.0, vbScale * (count >= 28 ? 0.015 : count >= 18 ? 0.019 : 0.024)));
        rt.focusedDistrictLabelsG
          .selectAll('text')
          .data(cfg.districts, (d) => d.id)
          .join('text')
          .attr('x', (d) => d.center[0])
          .attr('y', (d) => d.center[1] + fs * 0.32)
          .attr('text-anchor', 'middle')
          .attr('font-size', `${fs.toFixed(2)}px`)
          .attr('font-weight', '700')
          .attr('fill', '#f8fafc')
          .attr('stroke', '#020617')
          .attr('stroke-width', (fs * 0.32).toFixed(2))
          .attr('paint-order', 'stroke')
          .text((d) => d.name);
        rt.focusedLabelsProvId = cfg.provId;
      }
    }
  };

  const isMergedRegView = Boolean(isRegMode && !activeRegFocus && !zoomedPid && rt.regionsMergedG);

  if (isMergedRegView) {
    rt.provincesG.style('display', 'none');
    rt.nationalDistrictsG.style('display', 'none');
    rt.nationalBordersG.style('display', 'none');
    rt.focusedDistrictsG.style('display', 'none');
    rt.focusedDistrictLabelsG.style('display', 'none');
    rt.dotsG.style('display', 'none');
    rt.labelsG.style('display', 'none');
    rt.regionsMergedG.style('display', null);
    if (rt.regionLabelsG) rt.regionLabelsG.style('display', null);

    rt.regionsMergedG.selectAll('g.en-reg-union').each(function () {
      const rName = this.getAttribute('data-en-geo-region');
      const rr = rName ? frame.regionResults?.[rName] : null;
      let fill = '#1e293b';
      let op = '0.88';
      if (rr) {
        const activeMode = isMv ? mvMode : cbMode;
        if (activeMode === 'ballot') {
          fill = enGetBallotColor(rr.openPct || 0);
          op = '0.96';
        } else if (!embargoActive && rr.openedVotes > 1e-9) {
          op = '0.94';
          if (isMv) {
            if (mvMode === 'party' && scale) {
              fill = scale.colorFor(rr.mvSimVotes?.[enState.mvMapPartyId] || 0);
              op = '0.96';
            } else if (mvMode === 'partyDelta' && scale) {
              const pid = enState.mvMapPartyId;
              fill = scale.colorFor((rr.mvSimVotes?.[pid] || 0) - (rr.mvBaseVotes?.[pid] || 0));
              op = '0.96';
            } else if (mvMode === 'alliance' && mvAllianceCtx) {
              if (mvFocusAllBlock && scale) {
                const v = mvFocusAllBlock.members.reduce((a, m) => a + (rr.mvSimVotes?.[m] || 0), 0);
                fill = scale.colorFor(v);
                op = '0.96';
              } else {
                let best = null, bestV = -1;
                for (const b of mvAllianceCtx.blocks) {
                  if (enIsDigerId(b.id)) continue;
                  const v = b.members.reduce((a, m) => a + (rr.mvSimVotes?.[m] || 0), 0);
                  if (v > bestV) { bestV = v; best = b; }
                }
                fill = best ? best.color : '#64748b';
              }
            } else if (mvMode === 'flipped' && !rr.mvFlipped) {
              fill = '#334155';
              op = '0.78';
            } else {
              const leadId = enPickNonDiger(rr.mvRanked)?.id || (!(enIsDigerId(rr.leader?.id)) ? rr.leader?.id : null);
              if (isWinnerIntensity && winnerIntensityStats) {
                const topPct = enGetWinnerTopPct(rr, true, true);
                fill = Number.isFinite(topPct) ? winnerIntensityStats.colorFor(leadId, topPct) : '#64748b';
                op = '0.96';
              } else if (isWinnerSolid) {
                fill = bc.partyById[leadId]?.color || '#64748b';
                op = '0.94';
              } else {
                const rawFill = bc.partyById[leadId]?.color || '#64748b';
                fill = enBlendFillOnLight(rawFill, enGetWinnerDefaultOpacity(enGetWinnerTopPct(rr, true, true), true, 'region'));
                op = '0.96';
              }
            }
          } else {
            if (cbMode === 'candidate' && scale) {
              fill = scale.colorFor(rr.cbSimVotes?.[enState.cbMapCandId] || 0);
              op = '0.96';
            } else {
              const leadId = rr.cbRanked?.[0]?.id || rr.leader?.id;
              if (isWinnerIntensity && winnerIntensityStats) {
                const topPct = enGetWinnerTopPct(rr, true, false);
                fill = Number.isFinite(topPct) ? winnerIntensityStats.colorFor(leadId, topPct) : '#64748b';
                op = '0.96';
              } else if (isWinnerSolid) {
                fill = bc.cbCandById[leadId]?.color || '#64748b';
                op = '0.94';
              } else {
                const rawFill = bc.cbCandById[leadId]?.color || '#64748b';
                fill = enBlendFillOnLight(rawFill, enGetWinnerDefaultOpacity(enGetWinnerTopPct(rr, true, false), false, 'region'));
                op = '0.96';
              }
            }
          }
        }
      }
      if (this.__enFill !== fill || this.__enOp !== op) {
        this.__enFill = fill;
        this.__enOp = op;
        d3.select(this).attr('opacity', op);
        d3.select(this).selectAll('path.en-reg-union-fill').attr('fill', fill).attr('stroke', fill);
      }
    });

    if (rt.regionLabelsG) {
      if (!rt.regionLabelsBuilt) {
        const rLblData = EN_GEO_REGIONS.filter((r) => rt.regionCentroids[r.id]).map((r) => ({
          id: r.id,
          name: r.short,
          x: rt.regionCentroids[r.id][0],
          y: rt.regionCentroids[r.id][1],
        }));
        const lGroups = rt.regionLabelsG
          .selectAll('g.en-reg-lbl-item')
          .data(rLblData, (d) => d.id)
          .join('g')
          .attr('class', 'en-reg-lbl-item')
          .attr('data-en-lbl-reg', (d) => d.id);
        lGroups.append('text')
          .attr('class', 'en-reg-lbl-title')
          .attr('x', (d) => d.x)
          .attr('y', (d) => d.y - 3)
          .attr('text-anchor', 'middle')
          .attr('font-size', '12.5px')
          .attr('font-weight', '800')
          .attr('fill', '#ffffff')
          .attr('stroke', '#020617')
          .attr('stroke-width', 3.4)
          .attr('paint-order', 'stroke')
          .text((d) => d.name);
        lGroups.append('text')
          .attr('class', 'en-reg-lbl-sub')
          .attr('x', (d) => d.x)
          .attr('y', (d) => d.y + 11)
          .attr('text-anchor', 'middle')
          .attr('font-size', '10.5px')
          .attr('font-weight', '800')
          .attr('fill', '#e2e8f0')
          .attr('stroke', '#020617')
          .attr('stroke-width', 3)
          .attr('paint-order', 'stroke');
        rt.regionLabelsBuilt = true;
      }
      const activeMode = isMv ? mvMode : cbMode;
      rt.regionLabelsG.selectAll('g.en-reg-lbl-item').each(function (d) {
        const rr = frame.regionResults?.[d.id];
        let subTxt = 'Bekleniyor';
        if (rr) {
          if (activeMode === 'ballot') {
            subTxt = `%${enFmtPct(rr.openPct, 1)} sandık`;
          } else if (embargoActive) {
            subTxt = `%${enFmtPct(rr.openPct, 0)} · Gizli`;
          } else if (rr.openedVotes > 1e-9) {
            if (isMv) {
              if (mvMode === 'party') {
                const pid = enState.mvMapPartyId;
                const pSh = bc.partyById[pid]?.short || '';
                subTxt = `${pSh} %${enFmtPct(rr.mvSimVotes?.[pid] || 0, 1)}`;
              } else if (mvMode === 'partyDelta') {
                const pid = enState.mvMapPartyId;
                const pSh = bc.partyById[pid]?.short || '';
                const dv = (rr.mvSimVotes?.[pid] || 0) - (rr.mvBaseVotes?.[pid] || 0);
                const sgn = dv > 0.005 ? '+' : dv < -0.005 ? '−' : '';
                subTxt = `${pSh} ${sgn}${enFmtPct(Math.abs(dv), 1)} p`;
              } else if (mvMode === 'alliance' && mvAllianceCtx) {
                if (mvFocusAllBlock) {
                  const v = mvFocusAllBlock.members.reduce((a, m) => a + (rr.mvSimVotes?.[m] || 0), 0);
                  subTxt = `${mvFocusAllBlock.name} %${enFmtPct(v, 1)}`;
                } else {
                  let best = null, bestV = -1;
                  for (const b of mvAllianceCtx.blocks) {
                    if (enIsDigerId(b.id)) continue;
                    const v = b.members.reduce((a, m) => a + (rr.mvSimVotes?.[m] || 0), 0);
                    if (v > bestV) { bestV = v; best = b; }
                  }
                  subTxt = best ? `${best.name} %${enFmtPct(bestV, 1)}` : `%${enFmtPct(rr.openPct, 0)}`;
                }
              } else if (mvMode === 'flipped') {
                const lead = enPickNonDiger(rr.mvRanked) || (!(enIsDigerId(rr.leader?.id)) ? rr.leader : null);
                subTxt = rr.mvFlipped && lead ? `${lead.short || lead.name} ⇄ %${enFmtPct(lead.val, 1)}` : 'Değişmedi';
              } else {
                const lead = enPickNonDiger(rr.mvRanked) || (!(enIsDigerId(rr.leader?.id)) ? rr.leader : null);
                const lNm = lead ? (lead.short || lead.name) : '';
                subTxt = lead ? `${lNm} %${enFmtPct(lead.val, 1)}` : `%${enFmtPct(rr.openPct, 0)}`;
              }
            } else {
              if (cbMode === 'candidate') {
                const cid = enState.cbMapCandId;
                const cObj = bc.cbCandById[cid];
                const cNm = cObj?.name ? cObj.name.split(' ').slice(-1)[0] : '';
                subTxt = `${cNm} %${enFmtPct(rr.cbSimVotes?.[cid] || 0, 1)}`;
              } else {
                const lead = rr.cbRanked?.[0] || rr.leader;
                const lNm = lead ? (lead.short || lead.name) : '';
                subTxt = lead ? `${lNm} %${enFmtPct(lead.val, 1)}` : `%${enFmtPct(rr.openPct, 0)}`;
              }
            }
          }
        }
        if (this.__lastSub !== subTxt) {
          this.__lastSub = subTxt;
          d3.select(this).select('text.en-reg-lbl-sub').text(subTxt);
        }
      });
    }
  } else if (isDistrictLevel) {
    if (rt.regionsMergedG) rt.regionsMergedG.style('display', 'none');
    if (rt.regionLabelsG) rt.regionLabelsG.style('display', 'none');
    enBuildNationalDistricts(kind);
    rt.provincesG.style('display', 'none');
    rt.focusedDistrictsG.style('display', 'none');
    rt.focusedDistrictLabelsG.style('display', 'none');
    rt.dotsG.style('display', 'none');
    rt.nationalDistrictsG.style('display', null);
    rt.nationalBordersG.style('display', null);

    const selDist = enState.selectedDistrictId;
    const selProv = enState.selectedProvinceId;
    rt.nationalDistrictsG
      .selectAll('path.en-nat-dist-path')
      .each(function (d) {
        const idx = bc.distIndexById[d?.id];
        let fill = '#1e293b';
        let distReg = 'Marmara';
        if (idx !== undefined) {
          const r = data.distResults[idx];
          distReg = bc.districts[idx]?.region || 'Marmara';
          fill = isMv ? colorMvRegion(r, r.openFrac > 1e-9, distReg) : colorCbRegion(r, r.openFrac > 1e-9, distReg);
          if (activeWinMode && !embargoActive && !isWinnerIntensity && !isWinnerSolid && r && r.openFrac > 1e-9 && (!activeRegFocus || distReg === activeRegFocus)) {
            fill = enBlendFillOnLight(fill, enGetWinnerDefaultOpacity(enGetWinnerTopPct(r, false, isMv), isMv, 'district'));
          }
        }
        let op = activeRegFocus ? (distReg === activeRegFocus ? '0.96' : '0.2') : '1';
        if (activeWinMode && !embargoActive && idx !== undefined && (!activeRegFocus || distReg === activeRegFocus)) {
          const r = data.distResults[idx];
          if (r && r.openFrac > 1e-9) {
            op = isWinnerSolid ? '0.94' : '0.96';
          }
        }
        const isSel = d?.id === selDist;
        const stroke = isSel ? '#facc15' : 'rgba(15,23,42,0.5)';
        const sw = isSel ? '1.8' : '0.45';
        if (this.__enFill !== fill) { this.setAttribute('fill', fill); this.__enFill = fill; }
        if (this.__enOp !== op) { this.setAttribute('fill-opacity', op); this.__enOp = op; }
        if (this.__enStroke !== stroke) { this.setAttribute('stroke', stroke); this.__enStroke = stroke; }
        if (this.__enSw !== sw) { this.setAttribute('stroke-width', sw); this.__enSw = sw; }
      });

    rt.nationalBordersG
      .selectAll('path.en-nat-border')
      .each(function (d) {
        const pid = Number(d?.id);
        const isSel = pid === selProv;
        const pReg = (typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[pid]?.region : null) || 'Marmara';
        const stroke = isSel ? '#facc15' : (activeRegFocus && pReg === activeRegFocus ? '#f8fafc' : 'rgba(255,255,255,0.6)');
        const sw = isSel ? '2.2' : (activeRegFocus && pReg === activeRegFocus ? '1.65' : '1.1');
        if (this.__enStroke !== stroke) { this.setAttribute('stroke', stroke); this.__enStroke = stroke; }
        if (this.__enSw !== sw) { this.setAttribute('stroke-width', sw); this.__enSw = sw; }
      });
  } else {
    if (rt.regionsMergedG) rt.regionsMergedG.style('display', 'none');
    if (rt.regionLabelsG) rt.regionLabelsG.style('display', 'none');
    rt.nationalDistrictsG.style('display', 'none');
    rt.nationalBordersG.style('display', 'none');
    rt.provincesG.style('display', null);

    const selProv = enState.selectedProvinceId;
    rt.provincesG
      .selectAll('path.en-prov-path')
      .each(function (d) {
        const pid = Number(d?.id);
        const r = data.provinceResults[pid];
        const pReg = r?.province?.region || (typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[pid]?.region : null) || 'Marmara';
        let fill = r ? (isMv ? colorMvRegion(r, r.openedVotes > 1e-9, pReg) : colorCbRegion(r, r.openedVotes > 1e-9, pReg)) : '#1e293b';
        if (activeWinMode && !embargoActive && !isWinnerIntensity && !isWinnerSolid && r && r.openedVotes > 1e-9 && (!activeRegFocus || pReg === activeRegFocus)) {
          fill = enBlendFillOnLight(fill, enGetWinnerDefaultOpacity(enGetWinnerTopPct(r, false, isMv), isMv, 'province'));
        }
        const op = (zoomedPid && pid === zoomedPid)
          ? '0.14'
          : (zoomedPid && pid !== zoomedPid)
            ? '0.28'
            : activeRegFocus
              ? (pReg === activeRegFocus
                ? (activeWinMode && !embargoActive && r && r.openedVotes > 1e-9 && isWinnerSolid ? '0.94' : '0.96')
                : '0.22')
              : (!r || r.openedVotes <= 1e-9)
                ? '0.85'
                : (activeWinMode && !embargoActive
                  ? (isWinnerSolid ? '0.94' : '0.96')
                  : '0.94');
        const isSel = pid === selProv;
        const stroke = isSel ? '#facc15' : (activeRegFocus && pReg === activeRegFocus ? '#f8fafc' : '#0f172a');
        const sw = isSel ? '2.8' : (activeRegFocus && pReg === activeRegFocus ? '1.6' : '1.2');
        if (this.__enFill !== fill) { this.setAttribute('fill', fill); this.__enFill = fill; }
        if (this.__enOp !== op) { this.setAttribute('fill-opacity', op); this.__enOp = op; }
        if (this.__enStroke !== stroke) { this.setAttribute('stroke', stroke); this.__enStroke = stroke; }
        if (this.__enSw !== sw) { this.setAttribute('stroke-width', sw); this.__enSw = sw; }
      });

    if (rt.lastRaisedProvId !== selProv) {
      rt.provincesG
        .selectAll('path.en-prov-path')
        .filter((d) => Number(d?.id) === selProv)
        .raise();
      rt.lastRaisedProvId = selProv;
    }

    if (zoomedPid) {
      const cfg = enEnsureFocusedDistricts(kind, zoomedPid);
      renderFocused(cfg);
    } else {
      rt.focusedDistrictsG.style('display', 'none');
      rt.focusedDistrictLabelsG.style('display', 'none');
    }

    // Vekil noktaları (sadece MV haritası + il düzeyi + yakınlaşmasızken + yasak yokken + yalnızca değiştiğinde yeniden çiz)
    const dotSize = enState.seatDotSize || (enState.showSeatDots ? 'lg' : 'off');
    const isPartyDotMode = mvMode === 'party' || mvMode === 'partyDelta';
    const isAllianceDotMode = mvMode === 'alliance' && Boolean(mvAllianceCtx);
    const mvDotsVisible = Boolean(!embargoActive && isMv && dotSize !== 'off' && !zoomedPid && mvMode !== 'ballot' && !isRegMode);

    if (mvDotsVisible) {
      rt.dotsG.style('display', null);
      const focusKey = isPartyDotMode
        ? (enState.mvMapPartyId || '')
        : isAllianceDotMode
          ? (enState.mvMapAllianceFocusId || 'all')
          : '';
      let dotsSig = `${bc.id}|${data.openProvincesCount}|${mvMode}|${dotSize}|${focusKey}|${activeRegFocus || 'all'}`;
      for (let pi = 0; pi < PROVINCES.length; pi++) {
        const prov = PROVINCES[pi];
        if (activeRegFocus && (prov.region || 'Marmara') !== activeRegFocus) continue;
        const r = data.provinceResults[prov.id];
        if (!r || r.openedVotes <= 1e-9) continue;
        const sObj = enGetEffectiveUnitSeats(r, bc);
        dotsSig += `|${enIsJointListMerged(bc) ? 'M' : 'S'}:${prov.id}:`;
        for (let a = 0; a < bc.activePartyIds.length; a++) {
          const v = sObj[bc.activePartyIds[a]] || 0;
          if (v > 0) dotsSig += `${a}=${v},`;
        }
      }
      if (rt.lastDotsSig !== dotsSig || rt.lastRegDotsFocus !== activeRegFocus) {
        rt.lastDotsSig = dotsSig;
        rt.lastRegDotsFocus = activeRegFocus;
        const rRad = (typeof SEAT_DOT_RADII !== 'undefined' ? SEAT_DOT_RADII[dotSize] : null) || 4.4;
        const step = rRad * 2.15;
        const dotItems = [];
        for (const prov of PROVINCES) {
          if (activeRegFocus && (prov.region || 'Marmara') !== activeRegFocus) continue;
          const r = data.provinceResults[prov.id];
          const center = rt.centroids[prov.id];
          if (!r || !center || r.openedVotes <= 1e-9) continue;
          const off = (typeof DOT_CENTROID_OFFSETS !== 'undefined' ? DOT_CENTROID_OFFSETS[prov.id] : null) || [0, 0];
          const cx = center[0] + off[0];
          const cy = center[1] + off[1];
          const effRSeats = enGetEffectiveUnitSeats(r, bc);

          const seatsList = [];
          if (isAllianceDotMode) {
            const blocksToShow = mvFocusAllBlock
              ? [mvFocusAllBlock]
              : mvAllianceCtx.blocks
                  .slice()
                  .sort((a, b) => {
                    const sa = a.members.reduce((acc, m) => acc + (effRSeats[m] || 0), 0);
                    const sb = b.members.reduce((acc, m) => acc + (effRSeats[m] || 0), 0);
                    return enDigerLastCmpById(a.id, b.id) || sb - sa;
                  });
            for (const blk of blocksToShow) {
              let s1 = 0;
              let s3 = 0;
              for (const m of blk.members) {
                s1 += r.stage1Seats ? (r.stage1Seats[m] || 0) : (effRSeats[m] || 0);
                s3 += r.stage3Seats ? (r.stage3Seats[m] || 0) : 0;
              }
              for (let k = 0; k < s1; k++) seatsList.push({ color: blk.color, isMB: false });
              for (let k = 0; k < s3; k++) seatsList.push({ color: blk.color, isMB: true });
            }
          } else {
            const pidList = isPartyDotMode
              ? [enState.mvMapPartyId]
              : Object.keys(effRSeats).filter((k) => effRSeats[k] > 0).sort((a, b) => enDigerLastCmpById(a, b) || effRSeats[b] - effRSeats[a]);
            for (const pid of pidList) {
              const col = bc.partyById[pid]?.color || '#94a3b8';
              const s1 = r.stage1Seats ? (r.stage1Seats[pid] || 0) : (effRSeats[pid] || 0);
              const s3 = r.stage3Seats ? (r.stage3Seats[pid] || 0) : 0;
              for (let k = 0; k < s1; k++) seatsList.push({ color: col, isMB: false });
              for (let k = 0; k < s3; k++) seatsList.push({ color: col, isMB: true });
            }
          }

          const n = seatsList.length;
          if (n === 0) continue;
          const localStep = n > 25 ? step * 0.72 : n > 12 ? step * 0.85 : step;
          const localR = n > 25 ? rRad * 0.78 : n > 12 ? rRad * 0.88 : rRad;

          for (let idx = 0; idx < n; idx++) {
            const angle = idx * 2.399963;
            const dist = n === 1 ? 0 : localStep * 0.52 * Math.sqrt(idx + 0.5);
            dotItems.push({
              key: `${prov.id}_${idx}`,
              x: cx + Math.cos(angle) * dist,
              y: cy + Math.sin(angle) * dist,
              r: localR,
              color: seatsList[idx].color,
              isMB: seatsList[idx].isMB,
            });
          }
        }
        const dotStrokeWidth = (isPartyDotMode || (isAllianceDotMode && mvFocusAllBlock)) ? 1.3 : 0.95;
        rt.dotsG
          .selectAll('circle')
          .data(dotItems, (d) => d.key)
          .join('circle')
          .attr('cx', (d) => d.x)
          .attr('cy', (d) => d.y)
          .attr('r', (d) => d.r)
          .attr('fill', (d) => d.color)
          .attr('stroke', (d) => (d.isMB ? '#0f172a' : '#ffffff'))
          .attr('stroke-width', (d) => (d.isMB ? 1.65 : dotStrokeWidth));
      }
    } else {
      rt.dotsG.style('display', 'none');
    }
  }

  const showPlateLabels = Boolean(!isMergedRegView && (enState.showLabels || (isRegMode && activeRegFocus)) && !isDistrictLevel && !zoomedPid);
  if (!showPlateLabels) {
    rt.labelsG.style('display', 'none');
  } else {
    rt.labelsG.style('display', null);
    if (!rt.labelsBuilt) {
      const lbls = PROVINCES.filter((p) => rt.centroids[p.id]).map((p) => ({
        id: p.id,
        region: p.region || 'Marmara',
        plate: `${p.plate}`,
        name: p.name,
        x: rt.centroids[p.id][0],
        y: rt.centroids[p.id][1] + 4,
        baseY: rt.centroids[p.id][1],
      }));
      rt.labelsG
        .selectAll('text')
        .data(lbls, (d) => d.id)
        .join('text')
        .attr('class', 'en-prov-lbl')
        .attr('x', (d) => d.x)
        .attr('y', (d) => d.y)
        .attr('text-anchor', 'middle')
        .attr('font-size', '10px')
        .attr('font-weight', '800')
        .attr('fill', '#f8fafc')
        .attr('stroke', '#020617')
        .attr('stroke-width', 2.8)
        .attr('paint-order', 'stroke')
        .text((d) => d.plate);
      rt.labelsBuilt = true;
    }
    const shiftUpForDots = Boolean(!isRegMode && isMv && !isDistrictLevel && !zoomedPid && mvMode !== 'ballot' && !embargoActive && (enState.seatDotSize || (enState.showSeatDots ? 'lg' : 'off')) !== 'off');
    const lblModeKey = `${isRegMode && activeRegFocus ? `reg:${activeRegFocus}` : 'all'}|${shiftUpForDots ? 'dots' : 'plain'}`;
    if (rt.lastLblModeKey !== lblModeKey) {
      rt.lastLblModeKey = lblModeKey;
      rt.labelsG.selectAll('text.en-prov-lbl').each(function (d) {
        const show = !activeRegFocus || !isRegMode || d.region === activeRegFocus;
        this.style.display = show ? '' : 'none';
        const txt = isRegMode && activeRegFocus ? d.name : d.plate;
        if (this.textContent !== txt) this.textContent = txt;
        const targetY = `${d.baseY + (shiftUpForDots ? -14 : 4)}`;
        if (this.getAttribute('y') !== targetY) this.setAttribute('y', targetY);
        if (isRegMode && activeRegFocus) this.setAttribute('font-size', '8.5px');
        else this.setAttribute('font-size', '10px');
      });
    }
  }

  // Yumuşak geçiş fade efekti: katman veya mod/filtre değişiminde (canlı sayım tiklerinde titreşmez)
  const enNextLayerKey = isDistrictLevel
    ? 'district'
    : zoomedPid
      ? `focused:${zoomedPid}`
      : isMergedRegView
        ? 'region'
        : 'province';
  const enNextModeSig = isMv
    ? `mv|${mvMode}|${enState.mvMapPartyId}|${enState.mvMapAllianceFocusId || 'all'}|${enState.mvWinnerStyle || 'default'}|${enState.mapRegionFocus || 'all'}|${embargoActive ? 1 : 0}`
    : `cb|${cbMode}|${enState.cbMapCandId}|${enState.cbWinnerStyle || 'default'}|${enState.mapRegionFocus || 'all'}|${embargoActive ? 1 : 0}`;
  const enIsFirst = rt.lastLayerKey === null;
  const enLayerChanged = !enIsFirst && rt.lastLayerKey !== enNextLayerKey;
  const enModeChanged = !enIsFirst && rt.lastModeSig !== enNextModeSig;
  rt.lastLayerKey = enNextLayerKey;
  rt.lastModeSig = enNextModeSig;

  if ((enLayerChanged || enModeChanged) && typeof triggerMapFade === 'function') {
    const cls = enLayerChanged ? 'map-layer-fade' : 'map-data-fade';
    if (enNextLayerKey === 'district') {
      triggerMapFade(rt.nationalDistrictsG, cls);
      if (enLayerChanged) triggerMapFade(rt.nationalBordersG, cls);
    } else if (enNextLayerKey === 'region') {
      triggerMapFade(rt.regionsMergedG, cls);
      if (enLayerChanged && rt.regionLabelsG) triggerMapFade(rt.regionLabelsG, cls);
    } else if (enNextLayerKey.startsWith('focused:')) {
      triggerMapFade(rt.focusedDistrictsG, cls);
      if (enLayerChanged) triggerMapFade(rt.provincesG, 'map-data-fade');
    } else {
      triggerMapFade(rt.provincesG, cls);
      if (enLayerChanged) triggerMapFade(rt.dotsG, cls);
    }
  }

  // Harita altı renk skalası / açılan sandık göstergesi
  const legEl = document.getElementById(isMv ? 'enMvMapLegend' : 'enCbMapLegend');
  if (legEl) {
    const activeMode = isMv ? mvMode : cbMode;
    if (activeMode === 'ballot') {
      legEl.className = 'flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = `
        <span class="font-bold text-emerald-300 shrink-0">Açılan Sandık</span>
        <span class="text-slate-400 shrink-0">%0</span>
        <div class="flex-1 h-2 rounded-full border border-slate-700" style="background:linear-gradient(90deg,#1e293b 0%,#334155 20%,#0284c7 55%,#10b981 80%,#22c55e 100%)"></div>
        <span class="text-slate-200 font-bold shrink-0">%100</span>
      `;
      enSyncIntensityScaleUI(isMv, false, 0, 0);
    } else if (embargoActive) {
      legEl.className = 'hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = '';
      enSyncIntensityScaleUI(isMv, false, 0, 0);
    } else if (isMv && mvMode === 'partyDelta') {
      const label = bc.partyById[enState.mvMapPartyId]?.short || '';
      const maxAbs = Number.isFinite(scale?.maxAbs) ? scale.maxAbs : 5;
      legEl.className = 'flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = `
        <span class="font-bold text-white shrink-0">${enEscapeHtml(label)} Δ</span>
        <span class="text-rose-300 font-bold shrink-0">−${enFmtPct(maxAbs, 1)}</span>
        <div class="flex-1 h-2 rounded-full border border-slate-700" style="background:${scale?.gradientCss || '#f8fafc'}"></div>
        <span class="text-slate-400 shrink-0">0</span>
        <span class="text-emerald-300 font-bold shrink-0">+${enFmtPct(maxAbs, 1)}</span>
      `;
      enSyncIntensityScaleUI(isMv, false, 0, 0);
    } else if ((isMv && (mvMode === 'party' || (mvMode === 'alliance' && mvFocusAllBlock))) || (!isMv && cbMode === 'candidate')) {
      const label = isMv
        ? (mvMode === 'party' ? bc.partyById[enState.mvMapPartyId]?.short : mvFocusAllBlock?.name)
        : bc.cbCandById[enState.cbMapCandId]?.name;
      const mnVal = Number.isFinite(scale?.minVal) ? scale.minVal : 0;
      const mxVal = Number.isFinite(scale?.maxVal) ? scale.maxVal : 50;
      const aMin = Number.isFinite(scale?.autoMinVal) ? scale.autoMinVal : mnVal;
      const aMax = Number.isFinite(scale?.autoMaxVal) ? scale.autoMaxVal : mxVal;
      const badgeCls = isMv ? 'bg-rose-900/70 text-rose-200 border border-rose-700/60' : 'bg-violet-900/70 text-violet-200 border border-violet-700/60';
      legEl.className = 'flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = `
        <span class="font-bold text-white shrink-0">${enEscapeHtml(label || '')}${scale?.isCustom ? ` <span class="px-1 rounded text-[9px] font-bold ${badgeCls}">Özel</span>` : ''}</span>
        <span class="text-slate-400 shrink-0">%${enFmtPct(mnVal, 1)}</span>
        <div class="flex-1 h-2 rounded-full border border-slate-700" style="background:${scale?.gradientCss || '#38bdf8'}"></div>
        <span class="text-slate-200 font-bold shrink-0">%${enFmtPct(mxVal, 1)}</span>
      `;
      enSyncIntensityScaleUI(isMv, true, aMin, aMax);
    } else if (isWinnerIntensity && winnerIntensityStats) {
      const lookup = isMv ? bc.partyById : bc.cbCandById;
      const minObj = winnerIntensityStats.minWinnerId ? lookup?.[winnerIntensityStats.minWinnerId] : null;
      const maxObj = winnerIntensityStats.maxWinnerId ? lookup?.[winnerIntensityStats.maxWinnerId] : null;
      const minLbl = isMv ? (minObj?.short || '') : (minObj?.name ? minObj.name.split(' ').slice(-1)[0] : '');
      const maxLbl = isMv ? (maxObj?.short || '') : (maxObj?.name ? maxObj.name.split(' ').slice(-1)[0] : '');
      const badgeCls = isMv ? 'bg-rose-900/70 text-rose-200 border border-rose-700/60' : 'bg-violet-900/70 text-violet-200 border border-violet-700/60';
      legEl.className = 'flex flex-wrap items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = `
        <span class="font-bold text-white shrink-0">Kazanan Yoğunluk${winnerIntensityStats.isCustom ? ` <span class="px-1 rounded text-[9px] font-bold ${badgeCls}">Özel</span>` : ''}</span>
        <span class="inline-flex items-center gap-1 text-slate-300 shrink-0">
          ${minObj ? `<span class="w-2 h-2 rounded-full" style="background:${minObj.color}"></span>` : ''}
          <span>%${enFmtPct(winnerIntensityStats.minVal, 1)}${minLbl ? ` ${enEscapeHtml(minLbl)}` : ''}</span>
        </span>
        <div class="flex-1 min-w-[80px] h-2 rounded-full border border-slate-700" style="background:${winnerIntensityStats.gradientCss || 'linear-gradient(90deg,#f8fafc 0%,#94a3b8 38%,#475569 72%,#0f172a 100%)'}"></div>
        <span class="inline-flex items-center gap-1 text-slate-200 font-bold shrink-0">
          ${maxObj ? `<span class="w-2 h-2 rounded-full" style="background:${maxObj.color}"></span>` : ''}
          <span>%${enFmtPct(winnerIntensityStats.maxVal, 1)}${maxLbl ? ` ${enEscapeHtml(maxLbl)}` : ''}</span>
        </span>
      `;
      enSyncIntensityScaleUI(isMv, true, winnerIntensityStats.autoMinVal, winnerIntensityStats.autoMaxVal);
    } else {
      legEl.className = 'hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5';
      legEl.innerHTML = '';
      enSyncIntensityScaleUI(isMv, false, 0, 0);
    }
  }

  // 7 Bölge hızlı seçim şeridi (harita seviyesi 'region' iken tüm modlarla birlikte gösterilir)
  const regLegEl = document.getElementById(isMv ? 'enMvRegionLegend' : 'enCbRegionLegend');
  if (regLegEl) {
    if (isRegMode) {
      enRenderMapRegionLegend(regLegEl, isMv ? 'mv' : 'cb', bc, frame, embargoActive);
    } else {
      regLegEl.removeAttribute('data-reg-leg-init');
      regLegEl.className = 'hidden';
    }
  }
}

function enRenderMapRegionLegend(legEl, kind, bc, frame, embargoActive) {
  if (!legEl || !frame?.regionResults) return;
  const isMv = kind === 'mv';
  legEl.className = 'space-y-1.5 text-[10.5px] tabular-nums pt-1';

  if (legEl.getAttribute('data-reg-leg-init') !== kind) {
    legEl.setAttribute('data-reg-leg-init', kind);
    legEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-extrabold text-white">🧭 Bölgesel Bakış (7 Coğrafi Bölge)</span>
          <button type="button" data-en-map-reg="all" class="hidden px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40 hover:bg-sky-500/30 text-[10px] font-bold transition"></button>
        </div>
        <span class="text-[10px] text-slate-400">İller ve bölge sonucu için haritadan veya alttan bölgeye tıklayın</span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5">
        ${EN_GEO_REGIONS.map((r) => `
          <button type="button" data-en-map-reg="${enEscapeHtml(r.id)}" class="text-left rounded-lg p-1.5 border transition bg-slate-900/80 hover:bg-slate-800/80 border-slate-800">
            <div class="pointer-events-none flex items-center justify-between gap-1">
              <span class="inline-flex items-center gap-1 text-[10px] font-extrabold text-white truncate">
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${r.color}"></span>
                <span class="truncate">${enEscapeHtml(r.short)}</span>
              </span>
              <span data-reg-leg-pct="1" class="text-[9.5px] font-extrabold text-slate-500">%0</span>
            </div>
            <div class="pointer-events-none w-full h-1 rounded-full bg-slate-800 overflow-hidden mt-1">
              <div data-reg-leg-bar="1" style="width:0%;background:${r.color}" class="h-full transition-all duration-150"></div>
            </div>
            <div data-reg-leg-sub="1" class="pointer-events-none"></div>
          </button>
        `).join('')}
      </div>
    `;
  }

  const focusReg = enState.mapRegionFocus && enState.mapRegionFocus !== 'all' ? enState.mapRegionFocus : 'all';
  const clearBtn = legEl.querySelector('button[data-en-map-reg="all"]');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', focusReg === 'all');
    if (focusReg !== 'all') clearBtn.textContent = `← Tüm Bölgeler (Odak: ${focusReg})`;
  }

  legEl.querySelectorAll('button[data-en-map-reg]:not([data-en-map-reg="all"])').forEach((btn) => {
    const rid = btn.getAttribute('data-en-map-reg');
    const rr = rid ? frame.regionResults[rid] : null;
    if (!rr) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');

    const isSelected = focusReg === rid;
    const targetClass = `text-left rounded-lg p-1.5 border transition ${
      isSelected
        ? 'bg-sky-950/60 border-sky-400 shadow-sm'
        : 'bg-slate-900/80 hover:bg-slate-800/80 border-slate-800'
    }`;
    if (btn.className !== targetClass) btn.className = targetClass;

    const pctEl = btn.querySelector('[data-reg-leg-pct]');
    if (pctEl) {
      const pctTxt = `%${enFmtPct(rr.openPct, 0)}`;
      const pctClass = `text-[9.5px] font-extrabold ${rr.openPct >= 99.9 ? 'text-emerald-400' : rr.openPct > 0 ? 'text-sky-300' : 'text-slate-500'}`;
      if (pctEl.textContent !== pctTxt) pctEl.textContent = pctTxt;
      if (pctEl.className !== pctClass) pctEl.className = pctClass;
    }

    const barEl = btn.querySelector('[data-reg-leg-bar]');
    if (barEl) {
      const wStr = `${Math.min(100, rr.openPct).toFixed(1)}%`;
      if (barEl.style.width !== wStr) barEl.style.width = wStr;
    }

    const effRegRanked = isMv ? enGetEffectiveRegionMvRanked(rr, bc) : rr.cbRanked;
    const leadObj = isMv
      ? (enPickNonDiger(effRegRanked) || (!(enIsDigerId(rr.leader?.id)) ? rr.leader : null))
      : (effRegRanked?.[0] || rr.leader);
    const lName = leadObj ? (leadObj.short || leadObj.name) : '—';
    const lCol = leadObj?.color || '#64748b';
    const lVal = leadObj ? `%${enFmtPct(leadObj.val, 1)}` : '—';

    let subLine = '';
    if (embargoActive) {
      subLine = `<div class="text-[9.5px] font-semibold text-amber-300/90 mt-1">🔒 Gizli</div>`;
    } else if (rr.openedVotes <= 1e-9) {
      subLine = `<div class="text-[9.5px] text-slate-500 mt-1">Bekleniyor</div>`;
    } else {
      const effSeatLead = isMv ? enGetEffectiveRegionSeatLeader(rr, bc) : null;
      const seatTxt = isMv && effSeatLead ? ` · ${enEscapeHtml(effSeatLead.short)} ${effSeatLead.seats}` : '';
      subLine = `
        <div class="flex items-center justify-between gap-1 mt-1 text-[10px]">
          <span class="inline-flex items-center gap-1 font-extrabold text-white truncate"><span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${lCol}"></span>${enEscapeHtml(lName)}</span>
          <span class="font-extrabold text-white shrink-0">${lVal}</span>
        </div>
        ${isMv ? `<div class="text-[9px] text-slate-400 truncate">${rr.totalSeats} MV${seatTxt}</div>` : ''}
      `;
    }
    const subEl = btn.querySelector('[data-reg-leg-sub]');
    if (subEl && subEl.__lastHtml !== subLine) {
      subEl.__lastHtml = subLine;
      subEl.innerHTML = subLine;
    }
  });
}

/* ---------- Harita Hover Tooltip (Açılan Sandık Verisi Dahil) ---------- */

function enShowGeoRegionTooltip(event, kind, regionName) {
  if (event && event.type === 'mouseenter' && !event._fromLongPress && typeof window.isTouchTooltipBlocked === 'function' && window.isTouchTooltipBlocked()) {
    return;
  }
  const tip = document.getElementById('mapTooltip');
  const bc = enState.broadcast;
  if (!tip || !bc || !regionName) return;
  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  const rr = frame?.regionResults?.[regionName];
  if (!rr) return;
  const isMv = kind === 'mv';
  const embargoActive = enEvaluateEmbargoStatus(bc, frame).active;
  const sub = isMv
    ? `Açılan Sandık: %${enFmtPct(rr.openPct, 1)} · ${rr.provCount} İl · ${rr.totalSeats} MV`
    : `Açılan Sandık: %${enFmtPct(rr.openPct, 1)} · ${rr.provCount} İl · ${enFmtInt(rr.openedVotes)} oy`;

  let rowsHtml = '';
  if (embargoActive) {
    rowsHtml = '<div class="text-[11px] text-amber-300">Yayın yasağı kalkana kadar bu bölgenin oy dağılımı gizlidir.</div>';
  } else if (rr.openedVotes <= 1e-9) {
    rowsHtml = '<div class="text-[11px] text-slate-400">Bu bölgede henüz açılan sandık yok.</div>';
  } else {
    const ranked = isMv ? enGetEffectiveRegionMvRanked(rr, bc) : rr.cbRanked;
    rowsHtml = (ranked || []).slice(0, 5).map((it) => {
      const nm = isMv ? it.short : it.name;
      const mvS = isMv && it.seats > 0 ? ` <span class="text-amber-300">(${it.seats} MV)</span>` : '';
      return `<div class="flex items-center justify-between gap-3 text-[11px] tabular-nums">
        <span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:${it.color}"></span><span class="truncate">${enEscapeHtml(nm)}${mvS}</span></span>
        <span class="font-bold">%${enFmtPct(it.val, 2)}</span>
      </div>`;
    }).join('');
  }

  let modeBadgeHtml = '';
  const activeMode = isMv ? enState.mvMapMode : enState.cbMapMode;
  if (activeMode === 'ballot') {
    modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-[10.5px] font-bold text-emerald-200 tabular-nums">Açılan sandık: %${enFmtPct(rr.openPct, 1)}</div>`;
  } else if (!embargoActive && rr.openedVotes > 1e-9) {
    if (isMv) {
      if (activeMode === 'party' || activeMode === 'partyDelta') {
        const nonDigerSimIds = bc.simPartyIds.filter((p) => !enIsDigerId(p));
        const fallbackPid = nonDigerSimIds[0] || bc.simPartyIds[0];
        const pid = (bc.partyById[enState.mvMapPartyId] && (nonDigerSimIds.length === 0 || !enIsDigerId(enState.mvMapPartyId)))
          ? enState.mvMapPartyId
          : fallbackPid;
        const pObj = bc.partyById[pid];
        const v = rr.mvSimVotes?.[pid] || 0;
        const dv = v - (rr.mvBaseVotes?.[pid] || 0);
        const sgn = dv > 0.005 ? '+' : '';
        const dCls = dv > 0.005 ? 'text-emerald-300' : dv < -0.005 ? 'text-rose-300' : 'text-slate-300';
        if (pObj) {
          modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-slate-600/70 text-[10.5px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${pObj.color}"></span><span>${enEscapeHtml(pObj.short)}</span></span><span>%${enFmtPct(v, 2)} <span class="${dCls} text-[10px]">(${sgn}${enFmtPct(dv, 2)})</span></span></div>`;
        }
      } else if (activeMode === 'flipped') {
        const wNm = bc.partyById[rr.mvWinnerId]?.short || rr.mvWinnerId || '—';
        const bNm = bc.partyById[rr.mvBaseWinnerId]?.short || rr.mvBaseWinnerId || '—';
        modeBadgeHtml = rr.mvFlipped
          ? `<div class="mt-1.5 px-2 py-1 rounded-md bg-amber-900/60 border border-amber-400/45 text-[10.5px] font-bold text-amber-100">El Değiştirdi: ${enEscapeHtml(bNm)} → ${enEscapeHtml(wNm)}</div>`
          : `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/80 border border-slate-600/60 text-[10.5px] font-semibold text-slate-300">Değişmedi: ${enEscapeHtml(wNm)}</div>`;
      }
    } else if (activeMode === 'candidate') {
      const cid = bc.cbCandById[enState.cbMapCandId] ? enState.cbMapCandId : bc.cbCandIds[0];
      const cObj = bc.cbCandById[cid];
      const v = rr.cbSimVotes?.[cid] || 0;
      if (cObj) {
        modeBadgeHtml = `<div class="mt-1.5 px-2 py-1 rounded-md bg-slate-800/90 border border-violet-400/45 text-[10.5px] font-bold text-white flex items-center justify-between gap-2 tabular-nums"><span class="inline-flex items-center gap-1.5 truncate"><span class="w-2 h-2 rounded-full shrink-0" style="background:${cObj.color}"></span><span class="truncate">${enEscapeHtml(cObj.name)}</span></span><span>%${enFmtPct(v, 2)}</span></div>`;
      }
    }
  }

  tip.innerHTML = `
    <div class="font-extrabold text-white text-xs flex items-center gap-1.5">
      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${rr.color}"></span>
      <span>${enEscapeHtml(rr.id)} Bölgesi</span>
    </div>
    <div class="text-[10.5px] ${embargoActive ? 'text-amber-300' : 'text-sky-300'} font-semibold mt-0.5 tabular-nums">${enEscapeHtml(sub)}</div>
    ${modeBadgeHtml}
    <div class="mt-1.5 pt-1.5 border-t border-slate-700/80 space-y-1">${rowsHtml}</div>
    <div class="mt-1.5 text-[10px] text-slate-400">İlleri ve bölge sonucunu görmek için tıklayın</div>
  `;
  tip.classList.remove('hidden');
  if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
}

function enShowTooltip(event, kind, level, provId, distId) {
  if (event && event.type === 'mouseenter' && !event._fromLongPress && typeof window.isTouchTooltipBlocked === 'function' && window.isTouchTooltipBlocked()) {
    return;
  }
  const tip = document.getElementById('mapTooltip');
  const bc = enState.broadcast;
  if (!tip || !bc) return;
  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;
  const isMv = kind === 'mv';
  const data = isMv ? frame.mv : frame.cb;
  if (!data) return;
  const embargoActive = enEvaluateEmbargoStatus(bc, frame).active;

  let title = '';
  let sub = '';
  let openPct = 0;
  let openVotes = 0;
  let rowsHtml = '';

  if (level === 'district' && distId) {
    const dIdx = bc.distIndexById[distId];
    if (dIdx === undefined) return;
    const dMeta = bc.districts[dIdx];
    const r = data.distResults[dIdx];
    title = `${dMeta.name} (${dMeta.provName})`;
    openPct = (r?.openFrac || 0) * 100;
    openVotes = r?.openedVotes || 0;
    if (embargoActive) {
      sub = `Açılan Sandık: %${enFmtPct(openPct, 1)} · 🔒 Yayın Yasağı`;
      rowsHtml = '<div class="text-[11px] text-amber-300">Yayın yasağı kalkana kadar bu ilçenin oy dağılımı gizlidir.</div>';
    } else {
      sub = `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${enFmtInt(openVotes)} oy`;
      if (openPct > 0.001 && r?.ranked) {
        const showDelta = isMv && enState.mvMapMode === 'partyDelta';
        rowsHtml = r.ranked.slice(0, 4).map((it) => {
          const name = isMv ? (bc.partyById[it.id]?.short || it.id) : (it.cand?.name || it.id);
          const col = isMv ? (bc.partyById[it.id]?.color || '#94a3b8') : (it.cand?.color || '#94a3b8');
          const dVal = it.diff ?? ((r.simVotes?.[it.id] || 0) - (r.effBase?.[it.id] || 0));
          const dSign = dVal > 0.005 ? '+' : '';
          const dCls = dVal > 0.005 ? 'text-emerald-300' : dVal < -0.005 ? 'text-rose-300' : 'text-slate-400';
          const deltaBadge = showDelta ? ` <span class="text-[10px] ${dCls}">(${dSign}${enFmtPct(dVal, 2)})</span>` : '';
          return `<div class="flex items-center justify-between gap-3 text-[11px] tabular-nums">
            <span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:${col}"></span><span class="truncate">${enEscapeHtml(name)}</span></span>
            <span class="font-bold">%${enFmtPct(it.val, 2)}${deltaBadge}</span>
          </div>`;
        }).join('');
      }
    }
  } else {
    const r = data.provinceResults[Number(provId)];
    if (!r) return;
    title = `${r.province.plate} ${r.province.name}`;
    openPct = r.openPct || 0;
    openVotes = r.openedVotes || 0;
    if (embargoActive) {
      sub = isMv
        ? `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${r.province.mv} MV · 🔒 Yayın Yasağı`
        : `Açılan Sandık: %${enFmtPct(openPct, 1)} · 🔒 Yayın Yasağı`;
      rowsHtml = '<div class="text-[11px] text-amber-300">Yayın yasağı kalkana kadar bu ilin oy dağılımı gizlidir.</div>';
    } else {
      sub = isMv
        ? `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${r.province.mv} MV`
        : `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${enFmtInt(openVotes)} oy`;
      if (openPct > 0.001 && r.ranked) {
        const showDelta = isMv && enState.mvMapMode === 'partyDelta';
        const effTipRanked = isMv ? enGetEffectiveProvRanked(r, bc) : r.ranked;
        rowsHtml = effTipRanked.slice(0, 4).map((it) => {
          const name = isMv ? (bc.partyById[it.id]?.short || it.id) : (it.cand?.name || it.id);
          const col = isMv ? (bc.partyById[it.id]?.color || '#94a3b8') : (it.cand?.color || '#94a3b8');
          const mvTag = isMv && it.seats > 0 ? ` <span class="text-amber-300">(${it.seats} MV)</span>` : '';
          const dVal = it.diff ?? ((r.simVotes?.[it.id] || 0) - (r.effBase?.[it.id] || 0));
          const dSign = dVal > 0.005 ? '+' : '';
          const dCls = dVal > 0.005 ? 'text-emerald-300' : dVal < -0.005 ? 'text-rose-300' : 'text-slate-400';
          const deltaBadge = showDelta ? ` <span class="text-[10px] ${dCls}">(${dSign}${enFmtPct(dVal, 2)})</span>` : '';
          return `<div class="flex items-center justify-between gap-3 text-[11px] tabular-nums">
            <span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:${col}"></span><span class="truncate">${enEscapeHtml(name)}${mvTag}</span></span>
            <span class="font-bold">%${enFmtPct(it.val, 2)}${deltaBadge}</span>
          </div>`;
        }).join('');
      }
    }
  }

  let regionBannerHtml = '';
  const isRegTooltip = enState.mapLevel === 'region';
  if (isRegTooltip && frame.regionResults) {
    const provReg = (level === 'district' && distId && bc.distIndexById[distId] !== undefined)
      ? bc.districts[bc.distIndexById[distId]]?.region
      : (typeof PROVINCE_MAP !== 'undefined' ? PROVINCE_MAP[Number(provId)]?.region : null);
    const rr = provReg ? frame.regionResults[provReg] : null;
    if (rr) {
      const regRanked = isMv ? enGetEffectiveRegionMvRanked(rr, bc) : rr.cbRanked;
      const regRows = embargoActive
        ? '<div class="text-[10px] text-amber-300">🔒 Yayın yasağı aktif</div>'
        : rr.openedVotes <= 1e-9
          ? '<div class="text-[10px] text-slate-400">Bu bölgede henüz sandık açılmadı.</div>'
          : (regRanked || []).slice(0, 3).map((it) => {
              const nm = isMv ? it.short : it.name;
              const mvS = isMv && it.seats > 0 ? ` <span class="text-amber-300">(${it.seats} MV)</span>` : '';
              return `<div class="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                <span class="inline-flex items-center gap-1 min-w-0 truncate"><span class="w-2 h-2 rounded-full shrink-0" style="background:${it.color}"></span><span class="truncate">${enEscapeHtml(nm)}${mvS}</span></span>
                <span class="font-bold text-white shrink-0">%${enFmtPct(it.val, 1)}</span>
              </div>`;
            }).join('');
      regionBannerHtml = `
        <div class="mb-2 p-2 rounded-lg bg-slate-800/95 border border-sky-400/45 space-y-1">
          <div class="flex items-center justify-between gap-2 text-[10.5px] font-extrabold text-sky-300 tabular-nums">
            <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${rr.color}"></span><span>Bölgesel Bakış: ${enEscapeHtml(rr.id)}</span></span>
            <span class="text-slate-300">%${enFmtPct(rr.openPct, 0)} Sandık</span>
          </div>
          <div class="space-y-0.5">${regRows}</div>
        </div>
      `;
    }
  }

  tip.innerHTML = `
    ${regionBannerHtml}
    <div class="font-extrabold text-white text-xs">${enEscapeHtml(title)}</div>
    <div class="text-[10.5px] ${embargoActive ? 'text-amber-300' : 'text-sky-300'} font-semibold mt-0.5 tabular-nums">${enEscapeHtml(sub)}</div>
    <div class="mt-1.5 pt-1.5 border-t border-slate-700/80 space-y-1">
      ${rowsHtml || '<div class="text-[11px] text-slate-400">Bu bölgede henüz sandık açılmadı.</div>'}
    </div>
  `;
  tip.classList.remove('hidden');
  if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
}

/* ---------- Kabuk HTML Oluşturucu ---------- */

function ensureElectionNightShell() {
  const host = document.getElementById('electionNightView');
  if (!host) return;
  if (enState.shellBuilt && document.getElementById('enStudioContainer')) return;

  host.innerHTML = `
    <div id="enStudioContainer" class="en-studio rounded-[16px] p-3.5 sm:p-5 space-y-4 text-slate-100">
      <!-- Değişiklik Uyarısı (Durdurulmuş yayında simülasyon değişirse görünür) -->
      <div id="enChangePrompt" class="hidden en-tv-hide en-card p-4 border-amber-500/50 bg-amber-950/35 flex flex-wrap items-center justify-between gap-3">
        <div class="space-y-0.5">
          <div class="text-sm font-extrabold text-amber-300">Simülasyon sekmesinde değişiklik yapıldı</div>
          <p class="text-xs text-slate-300">Yeni sonuçlarla baştan seçim gecesi yayını oluşturabilir veya kaldığınız mevcut yayına devam edebilirsiniz.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="enRestartWithNewBtn" type="button" class="px-3.5 py-2 rounded-lg text-xs font-extrabold bg-amber-500 hover:bg-amber-400 text-slate-950 transition">
            🔄 Yeni Sonuçla Baştan Başlat
          </button>
          <button id="enKeepExistingBtn" type="button" class="px-3.5 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 transition">
            ▶ Mevcut Yayına Devam Et
          </button>
        </div>
      </div>

      <!-- Kurulum Ekranı -->
      <div id="enSetupSection" class="en-card p-5 space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div class="text-[11px] font-bold tracking-wider uppercase text-rose-400">Seçim Gecesi Yayını</div>
            <h2 class="text-lg sm:text-2xl font-extrabold text-white mt-0.5">Canlı Yayın Stüdyosu Kurulumu</h2>
            <p class="text-xs text-slate-400 mt-1">İlçelerden gelen sandık verileriyle il ve ülke geneli sonuçların canlı akışını yapılandırın.</p>
          </div>
          <button id="enCancelSetupBtn" type="button" class="hidden px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition">
            ← Yayına Dön
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <!-- Yayın Türü -->
          <div class="en-subcard p-4 space-y-2.5">
            <div class="text-xs font-extrabold text-white">1. Yayın Türü</div>
            <div class="space-y-1.5 text-xs">
              <button type="button" data-en-setup-mode="both" class="en-setup-mode-btn w-full text-left px-3 py-2.5 rounded-lg font-bold border transition">
                🏛️ Meclis + 🗳️ Cumhurbaşkanlığı (İkisi Birlikte)
              </button>
              <button type="button" data-en-setup-mode="parliament" class="en-setup-mode-btn w-full text-left px-3 py-2.5 rounded-lg font-bold border transition">
                🏛️ Sadece Meclis (TBMM 600 MV)
              </button>
              <button type="button" data-en-setup-mode="presidential" class="en-setup-mode-btn w-full text-left px-3 py-2.5 rounded-lg font-bold border transition">
                🗳️ Sadece Cumhurbaşkanlığı
              </button>
            </div>
            <div id="enSetupCbRoundWrap" class="hidden pt-2 border-t border-slate-800 space-y-1.5">
              <div class="text-[11px] font-extrabold text-slate-300">CB Yayın Turu</div>
              <div class="grid grid-cols-2 gap-1.5 text-xs">
                <button type="button" data-en-setup-round="1" class="en-setup-round-btn px-2.5 py-2 rounded-lg font-bold border transition">1. Tur</button>
                <button type="button" data-en-setup-round="2" class="en-setup-round-btn px-2.5 py-2 rounded-lg font-bold border transition">2. Tur (İlk 2 Aday)</button>
              </div>
            </div>
            <div id="enSetupCbWarning" class="hidden text-[11px] text-amber-300 pt-1 space-y-1">
              <span>CB adayı tanımlı değil; yalnızca Meclis yayını veya önce 2023 CB şablonu yüklenebilir.</span>
              <button id="enLoadDefaultCbBtn" type="button" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-bold border border-slate-600 text-[11px]">2023 CB Şablonunu Yükle</button>
            </div>
          </div>

          <!-- Yayın Süresi & Veri Güncelleme Modu -->
          <div class="en-subcard p-4 space-y-2.5">
            <div class="text-xs font-extrabold text-white">2. Yayın Süresi &amp; Güncelleme</div>
            <div class="grid grid-cols-3 gap-1.5 text-xs">
              <button type="button" data-en-dur="30" class="en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition">30 sn</button>
              <button type="button" data-en-dur="60" class="en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition">1 dk</button>
              <button type="button" data-en-dur="120" class="en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition">2 dk</button>
              <button type="button" data-en-dur="300" class="en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition">5 dk</button>
              <button type="button" data-en-dur="600" class="en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition">10 dk</button>
              <label class="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700">
                <input id="enCustomDurInput" type="number" min="10" max="3600" step="10" value="120" class="w-full bg-transparent text-right text-white font-bold tabular-nums focus:outline-none text-xs" />
                <span class="text-[10px] text-slate-400">sn</span>
              </label>
            </div>
            <div class="pt-2 border-t border-slate-800 space-y-2">
              <div class="text-[11px] font-extrabold text-slate-300">Veri Güncelleme Modu</div>
              <div class="grid grid-cols-2 gap-1.5 text-xs">
                <button type="button" data-en-setup-upd="stepped" class="en-setup-upd-btn px-2.5 py-2 rounded-lg font-bold border transition">Parçalı</button>
                <button type="button" data-en-setup-upd="continuous" class="en-setup-upd-btn px-2.5 py-2 rounded-lg font-bold border transition">Sürekli</button>
              </div>
              <div id="enSetupStepConfigWrap" class="pt-1.5 space-y-1.5 border-t border-slate-800/70">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-bold text-slate-300">Güncelleme Aralığı</span>
                  <div class="inline-flex rounded-md bg-slate-900 border border-slate-700 p-0.5 text-[10.5px]">
                    <button type="button" data-en-setup-step-unit="time" class="en-setup-step-unit-btn px-2 py-0.5 rounded font-bold transition">Süre (sn)</button>
                    <button type="button" data-en-setup-step-unit="percent" class="en-setup-step-unit-btn px-2 py-0.5 rounded font-bold transition">Yüzde (%)</button>
                  </div>
                </div>
                <div class="grid grid-cols-5 gap-1 text-[11px]">
                  <button type="button" data-en-step-slot="0" class="en-setup-step-preset-btn px-1.5 py-1.5 rounded-lg font-bold border transition">1 sn</button>
                  <button type="button" data-en-step-slot="1" class="en-setup-step-preset-btn px-1.5 py-1.5 rounded-lg font-bold border transition">2 sn</button>
                  <button type="button" data-en-step-slot="2" class="en-setup-step-preset-btn px-1.5 py-1.5 rounded-lg font-bold border transition">5 sn</button>
                  <button type="button" data-en-step-slot="3" class="en-setup-step-preset-btn px-1.5 py-1.5 rounded-lg font-bold border transition">10 sn</button>
                  <label class="flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-slate-900 border border-slate-700">
                    <input id="enSetupStepCustomInput" type="number" min="0.5" max="600" step="0.5" value="1" class="w-full bg-transparent text-right text-white font-bold tabular-nums focus:outline-none text-[11px]" />
                    <span id="enSetupStepCustomUnit" class="text-[10px] text-slate-400">sn</span>
                  </label>
                </div>
              </div>
              <p id="enSetupUpdDesc" class="text-[11px] text-slate-400 leading-relaxed"></p>
            </div>
          </div>

          <!-- Seçim Sistemi, Yayın Saati Aralığı & Senaryo Özeti -->
          <div class="en-subcard p-4 space-y-3 flex flex-col justify-between">
            <div class="space-y-3">
              <div id="enSetupSeatSysWrap" class="space-y-2">
                <div class="text-xs font-extrabold text-white">3. Vekil Dağıtım Sistemi</div>
                <div class="grid grid-cols-2 gap-1.5 text-xs">
                  <button type="button" data-en-seat-sys="dhondt" class="en-seat-sys-btn px-3 py-2 rounded-lg font-bold border transition">D'Hondt</button>
                  <button type="button" data-en-seat-sys="milliBakiye" class="en-seat-sys-btn px-3 py-2 rounded-lg font-bold border transition">Milli Bakiye</button>
                </div>
              </div>

              <div class="pt-2 border-t border-slate-800 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-extrabold text-white">Yayın Saati Aralığı</span>
                  <span id="enSetupClockSpanBadge" class="text-[10.5px] font-mono font-bold text-sky-300 tabular-nums">17:00 → 23:45 (6 sa 45 dk)</span>
                </div>
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="text-[11px] font-bold text-slate-300">Başlangıç</span>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-en-setup-start="17:00" class="en-setup-start-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">17:00</button>
                      <button type="button" data-en-setup-start="18:00" class="en-setup-start-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">18:00</button>
                      <button type="button" data-en-setup-start="19:00" class="en-setup-start-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">19:00</button>
                      <button type="button" data-en-setup-start="20:00" class="en-setup-start-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">20:00</button>
                      <input id="enSetupStartTimeInput" type="time" value="17:00" class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-white focus:outline-none focus:border-sky-400" aria-label="Yayın başlangıç saati" />
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="text-[11px] font-bold text-slate-300">Bitiş</span>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-en-setup-end="22:00" class="en-setup-end-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">22:00</button>
                      <button type="button" data-en-setup-end="23:45" class="en-setup-end-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">23:45</button>
                      <button type="button" data-en-setup-end="01:00" class="en-setup-end-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">01:00</button>
                      <button type="button" data-en-setup-end="02:00" class="en-setup-end-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">02:00</button>
                      <input id="enSetupEndTimeInput" type="time" value="23:45" class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-white focus:outline-none focus:border-sky-400" aria-label="Yayın bitiş saati" />
                    </div>
                  </div>
                </div>
              </div>

              <div class="pt-2 border-t border-slate-800 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <label for="enSetupBanToggle" class="flex items-center gap-2 cursor-pointer select-none">
                    <input id="enSetupBanToggle" type="checkbox" class="rounded accent-amber-500 w-3.5 h-3.5 cursor-pointer" />
                    <span class="text-xs font-extrabold text-white">🔒 Seçim Yasağı</span>
                  </label>
                  <span id="enSetupBanStatusBadge" class="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">Kapalı</span>
                </div>
                <div id="enSetupBanConfigWrap" class="hidden space-y-2 pt-1">
                  <div class="grid grid-cols-3 gap-1 text-[10.5px]">
                    <button type="button" data-en-setup-ban-mode="either" class="en-setup-ban-mode-btn px-2 py-1.5 rounded-lg font-bold border transition">Saat veya %</button>
                    <button type="button" data-en-setup-ban-mode="time" class="en-setup-ban-mode-btn px-2 py-1.5 rounded-lg font-bold border transition">Sadece Saat</button>
                    <button type="button" data-en-setup-ban-mode="pct" class="en-setup-ban-mode-btn px-2 py-1.5 rounded-lg font-bold border transition">Sadece Oy %</button>
                  </div>
                  <div id="enSetupBanTimeRow" class="flex items-center justify-between gap-1.5">
                    <span class="text-[11px] font-bold text-slate-300">Yasak Bitiş Saati</span>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-en-ban-time="18:00" class="en-setup-ban-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">18:00</button>
                      <button type="button" data-en-ban-time="19:00" class="en-setup-ban-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">19:00</button>
                      <button type="button" data-en-ban-time="20:00" class="en-setup-ban-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">20:00</button>
                      <button type="button" data-en-ban-time="21:00" class="en-setup-ban-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">21:00</button>
                      <input id="enSetupBanTimeInput" type="time" value="19:00" class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-white focus:outline-none focus:border-amber-400" aria-label="Seçim yasağı bitiş saati" />
                    </div>
                  </div>
                  <div id="enSetupBanPctRow" class="flex items-center justify-between gap-1.5">
                    <span class="text-[11px] font-bold text-slate-300">Minimum Oy %</span>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-en-ban-pct="5" class="en-setup-ban-pct-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">%5</button>
                      <button type="button" data-en-ban-pct="10" class="en-setup-ban-pct-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">%10</button>
                      <button type="button" data-en-ban-pct="20" class="en-setup-ban-pct-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">%20</button>
                      <button type="button" data-en-ban-pct="30" class="en-setup-ban-pct-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition">%30</button>
                      <label class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700">
                        <span class="text-[10px] text-slate-400">%</span>
                        <input id="enSetupBanPctInput" type="number" min="1" max="100" step="1" value="10" class="w-10 bg-transparent text-right text-white font-bold tabular-nums focus:outline-none text-[11px]" aria-label="Seçim yasağı oy oranı eşiği" />
                      </label>
                    </div>
                  </div>
                  <p id="enSetupBanDesc" class="text-[10.5px] text-amber-300/90 leading-snug"></p>
                </div>
              </div>

              <div class="pt-2 border-t border-slate-800 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <label for="enSetupProjToggle" class="flex items-center gap-2 cursor-pointer select-none">
                    <input id="enSetupProjToggle" type="checkbox" class="rounded accent-sky-500 w-3.5 h-3.5 cursor-pointer" />
                    <span class="text-xs font-extrabold text-white">🎯 Canlı Final Projeksiyon</span>
                  </label>
                  <span id="enSetupProjStatusBadge" class="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">Kapalı</span>
                </div>
                <p class="text-[10.5px] text-slate-400 leading-snug">
                  Seçilirse yayında koltuk ve %50+1 projeksiyon tablosu açılıp kapanabilir olarak gösterilir.
                </p>
              </div>

              <div class="pt-2 border-t border-slate-800 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-extrabold text-white">🔊 Sayaç Sesi &amp; Bildirim Efekti</span>
                  <span id="enSetupEffectStatusBadge" class="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40">Görsel Bildirim</span>
                </div>
                <div class="grid grid-cols-3 gap-1 text-[10.5px]">
                  <button type="button" data-en-setup-effect="off" class="en-setup-effect-btn px-2 py-1.5 rounded-lg font-bold border transition">🔇 Kapalı</button>
                  <button type="button" data-en-setup-effect="notify" class="en-setup-effect-btn px-2 py-1.5 rounded-lg font-bold border transition">🔔 Bildirim</button>
                  <button type="button" data-en-setup-effect="sound" class="en-setup-effect-btn px-2 py-1.5 rounded-lg font-bold border transition">🔊 Ses + Tık</button>
                </div>
                <p class="text-[10.5px] text-slate-400 leading-snug">
                  Açıkken sayaç artış adımlarında hafif tıklama sesi, koltuk/oy sıçraması ve liderlik değişiminde anlık bildirim verir.
                </p>
              </div>

              <div id="enSetupSummary" class="text-[11px] text-slate-300 leading-relaxed pt-1 border-t border-slate-800/80 tabular-nums"></div>
            </div>
          </div>
        </div>

        <!-- 4. Başlangıç Oyu Avantajı / Dezavantajı (İlçe Sırası & İlk Veri Girişi Yönü) -->
        <div id="enSetupBiasPanel" class="en-subcard p-4 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div class="space-y-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-extrabold text-white">4. Başlangıç Oyu Avantajı / Dezavantajı</span>
                <span id="enSetupBiasBadge" class="text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">Nötr (Dengeli Akış)</span>
              </div>
              <p class="text-[11px] text-slate-400">Her Meclis partisi için <strong class="text-slate-200">İlçe Açılış Sırası</strong> (güçlü ilçelerin erken/hızlı gelmesi) ve <strong class="text-slate-200">İlçe İçi İlk Oy</strong> (her ilçede açılan ilk sandıkların hangi parti lehine başlayacağı) ayrı ayrı ayarlanır; CB adaylarına otomatik yansır ve %100'de gerçek sonuca oturur.</p>
            </div>
            <button id="enSetupBiasResetBtn" type="button" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">
              ↺ Tümünü Sıfırla
            </button>
          </div>
          <div id="enSetupBiasContent" class="space-y-3"></div>
        </div>

        <!-- Bölüm 5: 7 Coğrafi Bölge Sandık Dalgası & Oy Şoku Stüdyosu -->
        <div id="enSetupRegionalPanel" class="en-subcard p-3.5 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="space-y-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-extrabold text-slate-200 uppercase tracking-wide">5) 7 Coğrafi Bölge Dalgası &amp; Oy Şoku</span>
                <span id="enSetupRegBadge" class="text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">Nötr (Dengeli)</span>
              </div>
              <p class="text-[11px] text-slate-400 leading-snug">
                Bölgesel sandık açılış hızı (<strong class="text-slate-200">Dalga −100..+100</strong>) ile seçim gecesi oy kaymasını (<strong class="text-slate-200">Şok −15..+15 %p</strong>) 7 coğrafi bölgede bağımsız ayarlayın.
              </p>
            </div>
            <button id="enSetupRegResetBtn" type="button" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">
              ↺ Bölgeleri Sıfırla
            </button>
          </div>
          <div id="enSetupRegionalContent" class="space-y-3"></div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div id="enSetupBiasFooterHint" class="text-[11px] text-slate-400 tabular-nums">
            Katsayı aralığı: <span class="text-rose-300 font-bold">−100 (Dezavantajlı)</span> · <span class="text-slate-300 font-bold">0 (Nötr)</span> · <span class="text-emerald-300 font-bold">+100 (Avantajlı)</span>
          </div>
          <button id="enStartBroadcastBtn" type="button" class="w-full sm:w-auto sm:min-w-[260px] py-2.5 px-6 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-500 text-white transition shadow-sm">
            ▶ Seçim Gecesi Yayınını Başlat
          </button>
        </div>
      </div>

      <!-- Canlı Yayın Ekranı -->
      <div id="enLiveSection" class="hidden space-y-4">
        <!-- Üst Yayın Bandı -->
        <div class="en-card p-3.5 sm:p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-3 min-w-0">
              <div id="enLiveStatusTag" class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-rose-600/20 border border-rose-500/40 text-xs font-extrabold text-rose-300 shrink-0">
                <span id="enLiveDot" class="w-2 h-2 rounded-full bg-rose-500"></span>
                <span id="enLiveStatusText">CANLI</span>
              </div>
              <div class="min-w-0">
                <div id="enBroadcastTitle" class="text-sm sm:text-base font-extrabold text-white truncate">Seçim Özel Yayını</div>
                <div id="enBroadcastSub" class="text-[11px] text-slate-400 tabular-nums truncate">—</div>
              </div>
            </div>

            <!-- Merkez KPI: Açılan Sandık & Saat -->
            <div class="flex flex-wrap items-center gap-4 tabular-nums">
              <div class="text-right">
                <div class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Açılan Sandık</div>
                <div id="enNationalOpenPct" class="text-xl sm:text-2xl font-black text-emerald-400 leading-none">%0,0</div>
              </div>
              <div id="enCountedMvWrap" class="text-right border-l border-slate-800 pl-4">
                <div class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Açılan MV</div>
                <div id="enCountedMvText" class="text-base sm:text-lg font-extrabold text-white leading-tight">0 / 600</div>
              </div>
              <div class="text-right border-l border-slate-800 pl-4">
                <div class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Yayın Saati</div>
                <div class="flex items-baseline justify-end gap-1">
                  <span id="enClockText" class="text-base sm:text-lg font-extrabold font-mono text-sky-300 leading-tight">17:00</span>
                  <span id="enClockRangeHint" class="text-[10px] font-mono text-slate-400">/ 23:45</span>
                </div>
              </div>
            </div>

            <!-- Yayın Kontrolleri -->
            <div class="flex flex-wrap items-center gap-1.5">
              <button id="enPlayPauseBtn" type="button" class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white transition whitespace-nowrap shrink-0">
                ⏸ Duraklat
              </button>
              <div class="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px] tabular-nums" title="Yayın Hız Çarpanı">
                <button type="button" data-en-speed="0.5" class="en-speed-btn px-2 py-1 rounded-md font-bold transition">0.5×</button>
                <button type="button" data-en-speed="1" class="en-speed-btn px-2 py-1 rounded-md font-bold transition">1×</button>
                <button type="button" data-en-speed="2" class="en-speed-btn px-2 py-1 rounded-md font-bold transition">2×</button>
                <button type="button" data-en-speed="4" class="en-speed-btn px-2 py-1 rounded-md font-bold transition">4×</button>
                <button type="button" data-en-speed="8" class="en-speed-btn px-2 py-1 rounded-md font-bold transition">8×</button>
                <label class="inline-flex items-center gap-0.5 px-1.5 py-0.5 ml-0.5 rounded bg-slate-800 border border-slate-700 text-[11px]">
                  <input id="enCustomSpeedInput" type="number" min="0.25" max="16" step="0.25" value="1" class="w-11 bg-transparent text-right text-white font-bold tabular-nums focus:outline-none text-[11px]" aria-label="Özel hız çarpanı" />
                  <span class="text-[10px] font-bold text-slate-400">×</span>
                </label>
              </div>
              <div class="en-tv-hide inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]" title="Veri Güncelleme Modu">
                <button type="button" data-en-upd="stepped" class="en-live-upd-btn px-2 py-1 rounded-md font-bold transition">Parçalı</button>
                <button type="button" data-en-upd="continuous" class="en-live-upd-btn px-2 py-1 rounded-md font-bold transition">Sürekli</button>
              </div>
              <div id="enLiveStepCtrl" class="en-tv-hide inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 px-1.5 py-0.5 text-[11px]" title="Parçalı güncelleme aralığı">
                <button type="button" data-en-live-step-unit="time" class="en-live-step-unit-btn px-1.5 py-0.5 rounded font-bold transition">sn</button>
                <button type="button" data-en-live-step-unit="percent" class="en-live-step-unit-btn px-1.5 py-0.5 rounded font-bold transition">%</button>
                <input id="enLiveStepValInput" type="number" min="0.5" max="600" step="0.5" value="1" class="w-12 bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-right text-white font-bold tabular-nums focus:outline-none text-[11px]" aria-label="Parçalı güncelleme aralığı" />
                <span id="enLiveStepUnitSuffix" class="text-[10px] text-slate-400 pr-0.5">sn</span>
              </div>
              <div id="enPngExportGroup" class="en-tv-hide inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5 shrink-0">
                <select id="enPngTemplateSelect" aria-label="PNG dışa aktarma şablonu" title="Yüksek çözünürlüklü PNG şablonu seç" class="bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold rounded-md px-2 py-1 border border-slate-700 focus:outline-none focus:border-amber-400 cursor-pointer">
                  <option value="broadcast">📺 Yayın Panosu</option>
                  <option value="socialSquare">🟦 Kare 1:1</option>
                  <option value="story">📱 Hikaye 9:16</option>
                  <option value="headline">📰 Manşet 16:9</option>
                </select>
                <button id="enCopyPngBtn" type="button" title="Seçili şablonla yüksek çözünürlüklü PNG panoya kopyala" class="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/35 transition whitespace-nowrap">
                  📋 Kopyala
                </button>
                <button id="enExportPngBtn" type="button" title="Seçili şablonla yüksek çözünürlüklü (2× HD) PNG indir" class="px-2 py-1 rounded-md text-[11px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/45 transition whitespace-nowrap">
                  📸 PNG İndir
                </button>
              </div>
              <div id="enEffectControlWrap" class="relative inline-flex items-center rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px] shrink-0" title="Canlı sayaç tıklama sesi ve bildirim efektleri (S)">
                <button type="button" data-en-effect-mode="off" class="en-effect-mode-btn px-2 py-1 rounded-md font-bold transition" title="Ses ve bildirim efektlerini kapat">🔇</button>
                <button type="button" data-en-effect-mode="notify" class="en-effect-mode-btn px-2 py-1 rounded-md font-bold transition" title="Anlık oy/vekil değişimlerinde görsel bildirim efekti">🔔 Efekt</button>
                <button type="button" data-en-effect-mode="sound" class="en-effect-mode-btn px-2 py-1 rounded-md font-bold transition" title="Sayaç adımlarında hafif tıklama sesi + bildirim">🔊 Ses</button>
              </div>
              <button id="enTvModeBtn" type="button" title="Dikkat dağıtmayan tam ekran TV yayınına geç (F / ESC)" class="px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 transition whitespace-nowrap shrink-0">
                📺 Tam Ekran TV
              </button>
              <button id="enOpenSetupBtn" type="button" class="en-tv-hide px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition whitespace-nowrap shrink-0">
                ⚙ Kurulum
              </button>
            </div>
          </div>

          <!-- Canlı Önemli Değişim Bildirimi -->
          <div id="enLiveEventToastWrap" class="hidden pt-0.5">
            <div id="enLiveEventToast" class="inline-flex items-center gap-2 px-3 py-1 rounded-lg border text-[11.5px] font-extrabold shadow-sm"></div>
          </div>

          <!-- Zaman Çizelgesi & İleri/Geri Sarma Çubuğu -->
          <div class="en-tv-hide flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/80 text-xs tabular-nums">
            <button id="enRewindStartBtn" type="button" title="Başa Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏮</button>
            <button id="enStepBackBtn" type="button" title="Geri Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏪</button>
            <div id="enTimelineScrubWrap" tabindex="0" role="slider" aria-label="Yayın zaman çizelgesi" aria-valuemin="0" aria-valuemax="160" aria-valuenow="0" class="relative flex-1 min-w-[120px] sm:min-w-[200px] h-8 sm:h-7 flex items-center select-none touch-none cursor-pointer group focus:outline-none">
              <div id="enTimelineHoverTip" class="hidden pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-950/95 border border-slate-700 text-[10.5px] font-mono text-white whitespace-nowrap shadow-md z-20"></div>
              <div class="relative w-full h-2.5 rounded-full bg-slate-800 border border-slate-700/80 overflow-visible">
                <div id="enTimelineHoverFill" class="hidden pointer-events-none absolute inset-y-0 left-0 rounded-full bg-slate-400/25"></div>
                <div id="enTimelineProgressFill" class="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-rose-600 to-rose-400 pointer-events-none" style="width:0%"></div>
                <div id="enTimelineEmbargoMarker" title="Seçim Yasağı Bitiş Noktası" class="hidden pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-4 rounded-full bg-amber-400 border border-slate-950 shadow z-10"></div>
                <div id="enTimelineThumb" class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-rose-500 shadow transition-transform group-hover:scale-125 pointer-events-none" style="left:0%"></div>
              </div>
              <input id="enTimelineSlider" type="range" min="0" max="160" value="0" step="1" class="sr-only" aria-hidden="true" tabindex="-1" />
            </div>
            <button id="enStepFwdBtn" type="button" title="İleri Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏩</button>
            <button id="enSeekEndBtn" type="button" title="Sona Git (%100)" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏭</button>
            <span id="enTimelineTimeText" class="text-[11px] font-mono text-slate-300 whitespace-nowrap">00:00 / 02:00</span>
          </div>
        </div>

        <!-- Seçim Yayın Yasağı Geri Sayım ve Bilgi Kartı -->
        <div id="enEmbargoBanner" class="hidden en-card p-3.5 sm:p-4 border-amber-500/45 bg-gradient-to-br from-amber-950/40 via-slate-950/90 to-slate-900/95 space-y-3">
          <div id="enEmbargoActiveView" class="space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex items-start gap-2.5 min-w-0">
                <div class="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-lg shrink-0">🔒</div>
                <div class="space-y-0.5 min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span id="enEmbargoBannerTitle" class="text-sm font-extrabold text-amber-200">Seçim Yayın Yasağı Aktif</span>
                    <span id="enEmbargoStateChip" class="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">⏳ Geri Sayım Sürüyor</span>
                  </div>
                  <p id="enEmbargoBannerDesc" class="text-xs text-slate-300 tabular-nums">—</p>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                <button id="enEmbargoJumpBtn" type="button" title="Yasağın kalkacağı ana atla" class="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/40 transition whitespace-nowrap">
                  ⏩ Yasak Bitişine Atla
                </button>
                <button id="enLiftEmbargoBtn" type="button" class="px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-amber-500 hover:bg-amber-400 text-slate-950 transition whitespace-nowrap">
                  🔓 Yasağı Şimdi Kaldır
                </button>
              </div>
            </div>

            <div id="enEmbargoCountdownBox" class="rounded-xl bg-slate-950/80 border border-slate-800 p-3 sm:px-4 flex flex-col gap-1.5 tabular-nums">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
                <span id="enEmbargoCountdownTitle">Yayın Saati Geri Sayımı</span>
                <span id="enEmbargoClockRemainBadge" class="font-mono text-amber-300 font-extrabold">—</span>
              </div>
              <div class="flex flex-wrap items-baseline justify-between gap-3">
                <div id="enEmbargoCountdownVal" class="text-2xl sm:text-3xl font-black font-mono text-amber-300 leading-none tracking-tight">00:00:00</div>
                <div id="enEmbargoCountdownSub" class="text-xs text-slate-300 leading-snug">—</div>
              </div>
              <div id="enEmbargoEarlyLiftNote" class="hidden text-[11px] font-semibold text-emerald-300/95 leading-snug pt-1 border-t border-slate-800/70"></div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-slate-400 font-bold mr-0.5">Kural:</span>
                <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                  <button type="button" data-en-live-ban-mode="either" class="en-live-ban-mode-btn px-2 py-0.5 rounded font-bold transition">Saat veya %</button>
                  <button type="button" data-en-live-ban-mode="time" class="en-live-ban-mode-btn px-2 py-0.5 rounded font-bold transition">Sadece Saat</button>
                  <button type="button" data-en-live-ban-mode="pct" class="en-live-ban-mode-btn px-2 py-0.5 rounded font-bold transition">Sadece %</button>
                </div>

                <div id="enEmbargoLiveTimeAdjust" class="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 px-1.5 py-0.5">
                  <span class="text-slate-400 font-semibold">Saat:</span>
                  <button id="enLiveBanTimeDecBtn" type="button" title="15 dk geri al" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition">−15 dk</button>
                  <span id="enLiveBanTimeLabel" class="font-mono font-extrabold text-amber-300 px-1">19:00</span>
                  <button id="enLiveBanTimeIncBtn" type="button" title="15 dk ileri al" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition">+15 dk</button>
                </div>

                <div id="enEmbargoLivePctAdjust" class="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 px-1.5 py-0.5">
                  <span class="text-slate-400 font-semibold">Eşik:</span>
                  <button id="enLiveBanPctDecBtn" type="button" title="%5 azalt" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition">−5%</button>
                  <span id="enLiveBanPctLabel" class="font-mono font-extrabold text-amber-300 px-1">%10</span>
                  <button id="enLiveBanPctIncBtn" type="button" title="%5 artır" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition">+5%</button>
                </div>
              </div>
              <div id="enEmbargoTriggerHint" class="text-[10.5px] text-slate-400 tabular-nums">—</div>
            </div>
          </div>

          <div id="enEmbargoLiftedView" class="hidden flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-base leading-none shrink-0">🔓</span>
              <span id="enEmbargoLiftedText" class="text-xs font-bold text-emerald-200 tabular-nums">—</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button id="enReenableEmbargoBtn" type="button" class="hidden px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition">
                🔒 Yasağı Yeniden Etkinleştir
              </button>
              <button id="enDismissEmbargoLiftedBtn" type="button" title="Bilgi bandını gizle" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition">
                ✕
              </button>
            </div>
          </div>
        </div>

        <!-- 2. Tur Geçiş Bandı (Gecenin sonunda CB 2. tura kalırsa görünür) -->
        <div id="enRunoffActionBanner" class="hidden en-card p-3.5 border-violet-500/50 bg-violet-950/35 flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-0.5">
            <div id="enRunoffActionTitle" class="text-sm font-extrabold text-violet-200">1. Turda %50+1 Aşılamadı</div>
            <p id="enRunoffActionDesc" class="text-xs text-slate-300">İlk iki aday arasında Cumhurbaşkanlığı 2. Tur seçim gecesi yayınını başlatabilirsiniz.</p>
          </div>
          <button id="enStartRunoffBtn" type="button" class="px-4 py-2 rounded-xl text-xs font-extrabold bg-violet-600 hover:bg-violet-500 text-white transition whitespace-nowrap shrink-0">
            🗳️ 2. Tur Yayınına Geç
          </button>
        </div>

        <!-- Canlı Final Projeksiyon & 301 Çoğunluk / %50+1 Takibi (Opsiyonel + Açılır/Kapanır) -->
        <div id="enProjectionCard" class="hidden en-card p-3.5 sm:p-4 border-sky-500/30">
          <div id="enProjHeader" class="flex flex-wrap items-center justify-between gap-2 cursor-pointer group">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <h3 id="enProjTitle" class="text-sm font-extrabold text-white">🎯 Canlı Final Projeksiyon &amp; 301 / %50+1 Takibi</h3>
              <span id="enProjConfBadge" class="px-2 py-0.5 rounded text-[10.5px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/35 tabular-nums">—</span>
              <span id="enProjRaceCallBadge" class="hidden px-2 py-0.5 rounded text-[10.5px] font-extrabold border tabular-nums">—</span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span id="enProjMethodNote" class="text-[10.5px] text-slate-400 tabular-nums">Sandık açıldıkça daralan P10–P90 bant · P5–P95 çizgi</span>
              <button id="enProjToggleBtn" type="button" aria-expanded="true" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-bold bg-slate-800 group-hover:bg-slate-700 text-slate-200 border border-slate-700 transition">
                <span data-en-proj-chevron class="sidebar-drawer-chevron is-open text-[9.5px]">▼</span>
                <span data-en-proj-label>Gizle</span>
              </button>
            </div>
          </div>

          <div id="enProjCollapse" class="sidebar-drawer-body is-open" aria-hidden="false">
            <div class="sidebar-drawer-inner">
              <div class="space-y-3 pt-3 mt-2.5 border-t border-slate-800">
                <div id="enProjEmbargoBox" class="hidden rounded-xl bg-slate-900/80 border border-amber-500/30 p-3 text-center text-xs text-amber-200">
                  🔒 Seçim yayın yasağı aktif olduğu için canlı final koltuk ve %50+1 projeksiyonları yasak kalktığında açılacaktır.
                </div>

                <div id="enProjContentWrap" class="grid grid-cols-1 xl:grid-cols-12 gap-3.5 tabular-nums">
                  <div id="enProjMvCol" class="xl:col-span-7 en-subcard p-3 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-xs font-extrabold text-white">🏛️ TBMM 301 Çoğunluk &amp; Koltuk Projeksiyonu</span>
                      <span id="enProjMvHeadStat" class="text-[11px] font-bold text-amber-300">—</span>
                    </div>
                    <div id="enProjMvRows" class="space-y-2"></div>
                  </div>

                  <div id="enProjCbCol" class="xl:col-span-5 en-subcard p-3 space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span id="enProjCbTitle" class="text-xs font-extrabold text-white">🗳️ Cumhurbaşkanlığı %50+1 Takibi</span>
                      <span id="enProjCbHeadStat" class="text-[11px] font-bold text-sky-300">—</span>
                    </div>
                    <div id="enProjCbSplitWrap" class="space-y-1">
                      <div class="flex items-center justify-between text-[10.5px] font-bold">
                        <span id="enProjCbFirstRoundLbl" class="text-emerald-300">1. Turda %50+1: %0</span>
                        <span id="enProjCbRunoffLbl" class="text-violet-300">2. Tura Kalma: %100</span>
                      </div>
                      <div class="w-full h-2.5 rounded-full overflow-hidden flex bg-slate-900 border border-slate-800">
                        <div id="enProjCbFirstBar" class="h-full bg-emerald-500 vote-dist-segment" style="width:0%"></div>
                        <div id="enProjCbRunoffBar" class="h-full bg-violet-500 vote-dist-segment" style="width:100%"></div>
                      </div>
                    </div>
                    <div id="enProjCbRows" class="space-y-2"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Alt Bant Skor Tabloları (TBMM ve/veya CB) -->
        <div id="enScoreboardRow" class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <!-- TBMM Skor Kartı -->
          <div id="enMvScoreCard" class="xl:col-span-12 en-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-extrabold text-white">TBMM Ülke Geneli Canlı Sonuçlar</h3>
                <span id="enMvThresholdNote" class="text-[11px] text-slate-400 tabular-nums">—</span>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <div class="en-jl-seat-view-wrap hidden inline-flex items-center gap-1 text-[10.5px]" title="Ortak liste içinden seçilen vekillerin gösterimi">
                  <span class="font-bold text-fuchsia-300">Ortak Liste:</span>
                  <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                    <button type="button" data-en-jl-seat-view="separate" class="en-jl-seat-view-btn px-2 py-0.5 rounded font-bold transition">Ayrı</button>
                    <button type="button" data-en-jl-seat-view="merged" class="en-jl-seat-view-btn px-2 py-0.5 rounded font-bold transition">Birleşik</button>
                  </div>
                </div>
                <div id="enMvScoreSortWrap" class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]" title="Sıralama ölçütü">
                  <button type="button" data-en-tbmm-sort="vote" aria-pressed="false" class="en-tbmm-sort-btn px-2 py-1 rounded-md font-bold transition text-slate-300 hover:text-white">Oy</button>
                  <button type="button" data-en-tbmm-sort="seats" aria-pressed="true" class="en-tbmm-sort-btn px-2 py-1 rounded-md font-bold transition bg-sky-600 text-white">MV</button>
                </div>
                <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]">
                  <button type="button" data-en-board-tab="party" class="en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition">Partiler</button>
                  <button type="button" data-en-board-tab="alliance" class="en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition">İttifaklar</button>
                </div>
              </div>
            </div>
            <div class="relative">
              <div id="enMvParliamentBar" class="w-full h-6 rounded-lg overflow-hidden flex bg-slate-900 border border-slate-700"></div>
              <div class="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-white/90 pointer-events-none" title="301 Çoğunluk">
                <span class="absolute -top-3.5 left-1/2 -translate-x-1/2 text-[9px] font-bold text-slate-300">301</span>
              </div>
            </div>
            <div id="enMvScoreGrid" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2 tabular-nums"></div>
          </div>

          <!-- CB Skor Kartı -->
          <div id="enCbScoreCard" class="hidden xl:col-span-12 en-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <h3 id="enCbScoreTitle" class="text-sm font-extrabold text-white">Cumhurbaşkanlığı Canlı Sonuçlar</h3>
              <span id="enCbScoreStatus" class="text-[11px] font-bold text-amber-300 tabular-nums">—</span>
            </div>
            <div class="relative">
              <div id="enCbVoteBar" class="w-full h-6 rounded-lg overflow-hidden flex bg-slate-900 border border-slate-700"></div>
              <div class="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-white/90 pointer-events-none" title="%50">
                <span class="absolute -top-3.5 left-1/2 -translate-x-1/2 text-[9px] font-bold text-slate-300">%50</span>
              </div>
            </div>
            <div id="enCbScoreGrid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 tabular-nums"></div>
          </div>
        </div>

        <!-- Harita Kontrolleri + Harita Sahnesi (Tek veya Çift Eşzamanlı) + Canlı İnceleme Paneli -->
        <div class="en-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]">
                <button type="button" data-en-map-level="region" class="en-map-level-btn px-2.5 py-1 rounded-md font-bold transition">7 Bölge</button>
                <button type="button" data-en-map-level="province" class="en-map-level-btn px-2.5 py-1 rounded-md font-bold transition">81 İl</button>
                <button type="button" data-en-map-level="district" class="en-map-level-btn px-2.5 py-1 rounded-md font-bold transition">973 İlçe</button>
              </div>
              <button id="enExitZoomBtn" type="button" class="hidden px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-amber-500 hover:bg-amber-400 text-slate-950 transition">
                ← Türkiye Geneline Dön
              </button>
              <span id="enMapHint" class="text-[11px] text-slate-400">İle tıklayarak ilçelerini inceleyin · Durdurup geçmiş anlara dönebilirsiniz</span>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-[11px]">
              <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer">
                <input id="enShowLabelsToggle" type="checkbox" class="rounded border-slate-600" />
                <span>Plakalar</span>
              </label>
              <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer">
                <input id="enShowDistLabelsToggle" type="checkbox" checked class="rounded border-slate-600" />
                <span>İlçe Adları</span>
              </label>
              <select id="enShowDotsWrap" aria-label="Seçim yayını vekil noktası boyutu" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 font-semibold text-slate-200 focus:outline-none">
                <option value="off">Vekil Noktaları: Kapalı</option>
                <option value="sm">Vekil Noktaları: Küçük</option>
                <option value="md">Vekil Noktaları: Orta</option>
                <option value="lg" selected>Vekil Noktaları: Büyük</option>
              </select>
            </div>
          </div>

          <!-- Haritalar + Seçili Bölge İnceleme Paneli -->
          <div id="enMapsAndInspectorWrap" class="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start">
            <div id="enMapsStage" class="xl:col-span-8 grid grid-cols-1 gap-3.5">
              <!-- TBMM Haritası -->
              <div id="enMvMapBox" class="en-subcard p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <span class="text-xs font-extrabold text-white">🏛️ TBMM Seçim Haritası</span>
                  <div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <div class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5">
                      <button type="button" data-en-mv-mode="winner" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Kazanan</button>
                      <button type="button" data-en-mv-mode="flipped" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Değişenler</button>
                      <button type="button" data-en-mv-mode="party" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Tek Parti</button>
                      <button type="button" data-en-mv-mode="partyDelta" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Oy Değişimi</button>
                      <button type="button" data-en-mv-mode="alliance" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">İttifak</button>
                      <button type="button" data-en-mv-mode="ballot" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Açılan Sandık</button>
                    </div>
                    <select id="enMvPartySelect" class="hidden px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-bold"></select>
                    <select id="enMvAllianceSelect" class="hidden px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-bold"></select>
                    <div id="enMvWinnerStyleWrap" class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5">
                      <button type="button" data-en-mv-win-style="default" class="en-mv-win-style-btn px-2 py-0.5 rounded font-bold transition">Varsayılan</button>
                      <button type="button" data-en-mv-win-style="solid" class="en-mv-win-style-btn px-2 py-0.5 rounded font-bold transition">Klasik</button>
                      <button type="button" data-en-mv-win-style="intensity" class="en-mv-win-style-btn px-2 py-0.5 rounded font-bold transition">Yoğunluk</button>
                    </div>
                    <div class="en-jl-seat-view-wrap hidden inline-flex items-center gap-1" title="Ortak liste içinden seçilen vekillerin gösterimi">
                      <span class="font-bold text-fuchsia-300">OL:</span>
                      <div class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5">
                        <button type="button" data-en-jl-seat-view="separate" class="en-jl-seat-view-btn px-2 py-0.5 rounded font-bold transition">Ayrı</button>
                        <button type="button" data-en-jl-seat-view="merged" class="en-jl-seat-view-btn px-2 py-0.5 rounded font-bold transition">Birleşik</button>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="map-stage-dark relative w-full aspect-[16/10] sm:aspect-[19/10] min-h-[210px] sm:min-h-[240px] rounded-xl overflow-hidden border">
                  <svg id="enMvMapSvg" class="map-svg-elevated w-full h-full block"></svg>
                  <div class="map-glass-dark-control absolute top-2 right-2 flex items-center gap-1 p-1 rounded-lg text-xs font-bold">
                    <button type="button" id="enMvZoomInBtn" class="w-6 h-6 rounded hover:bg-slate-700/60 text-white transition">+</button>
                    <button type="button" id="enMvZoomOutBtn" class="w-6 h-6 rounded hover:bg-slate-700/60 text-white transition">−</button>
                    <button type="button" id="enMvZoomResetBtn" class="px-1.5 h-6 rounded hover:bg-slate-700/60 text-slate-300 text-[10px] transition">↺</button>
                  </div>
                </div>
                <div id="enMvMapLegend" class="hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5"></div>
                ${enBuildIntensityScaleBarHtml('mv')}
                <div id="enMvRegionLegend" class="hidden"></div>
              </div>

              <!-- CB Haritası -->
              <div id="enCbMapBox" class="hidden en-subcard p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <span id="enCbMapTitle" class="text-xs font-extrabold text-white">🗳️ Cumhurbaşkanlığı Haritası</span>
                  <div class="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <div class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5">
                      <button type="button" data-en-cb-mode="winner" class="en-cb-mode-btn px-2 py-0.5 rounded font-bold transition">Kazanan Aday</button>
                      <button type="button" data-en-cb-mode="candidate" class="en-cb-mode-btn px-2 py-0.5 rounded font-bold transition">Tek Aday</button>
                      <button type="button" data-en-cb-mode="ballot" class="en-cb-mode-btn px-2 py-0.5 rounded font-bold transition">Açılan Sandık</button>
                    </div>
                    <select id="enCbCandSelect" class="hidden px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-bold"></select>
                    <div id="enCbWinnerStyleWrap" class="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5">
                      <button type="button" data-en-cb-win-style="default" class="en-cb-win-style-btn px-2 py-0.5 rounded font-bold transition">Varsayılan</button>
                      <button type="button" data-en-cb-win-style="solid" class="en-cb-win-style-btn px-2 py-0.5 rounded font-bold transition">Klasik</button>
                      <button type="button" data-en-cb-win-style="intensity" class="en-cb-win-style-btn px-2 py-0.5 rounded font-bold transition">Yoğunluk</button>
                    </div>
                  </div>
                </div>
                <div class="map-stage-dark relative w-full aspect-[16/10] sm:aspect-[19/10] min-h-[210px] sm:min-h-[240px] rounded-xl overflow-hidden border">
                  <svg id="enCbMapSvg" class="map-svg-elevated w-full h-full block"></svg>
                  <div class="map-glass-dark-control absolute top-2 right-2 flex items-center gap-1 p-1 rounded-lg text-xs font-bold">
                    <button type="button" id="enCbZoomInBtn" class="w-6 h-6 rounded hover:bg-slate-700/60 text-white transition">+</button>
                    <button type="button" id="enCbZoomOutBtn" class="w-6 h-6 rounded hover:bg-slate-700/60 text-white transition">−</button>
                    <button type="button" id="enCbZoomResetBtn" class="px-1.5 h-6 rounded hover:bg-slate-700/60 text-slate-300 text-[10px] transition">↺</button>
                  </div>
                </div>
                <div id="enCbMapLegend" class="hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5"></div>
                ${enBuildIntensityScaleBarHtml('cb')}
                <div id="enCbRegionLegend" class="hidden"></div>
              </div>
            </div>

            <!-- Sağ İnceleme Paneli (Seçili İl / Bölge / İlçe Canlı Sonucu) -->
            <div id="enInspectorPanel" class="xl:col-span-4 en-subcard p-3.5 space-y-3 max-h-[680px] overflow-y-auto custom-scroll">
              <!-- JS ile doldurulur -->
            </div>
          </div>
        </div>

        <!-- Öne Çıkan Gelişmeler (Ticker) + 81 İl Canlı Tablo -->
        <div id="enHighlightsTableRow" class="en-tv-hide grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div class="xl:col-span-4 en-card p-4 space-y-2.5">
            <div class="text-xs font-extrabold text-white border-b border-slate-800 pb-2">Öne Çıkan Gelişmeler</div>
            <div id="enHighlightsList" class="space-y-1.5 max-h-[320px] overflow-y-auto custom-scroll text-xs"></div>
          </div>
          <div class="xl:col-span-8 en-card p-4 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div class="flex flex-wrap items-center gap-2">
                <div id="enTableTitle" class="text-xs font-extrabold text-white">81 İl Canlı Yayın Tablosu</div>
                <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[10.5px]">
                  <button type="button" data-en-table-level="province" class="en-table-level-btn px-2 py-0.5 rounded font-bold transition">81 İl</button>
                  <button type="button" data-en-table-level="district" class="en-table-level-btn px-2 py-0.5 rounded font-bold transition">973 İlçe</button>
                </div>
                <div id="enTableEntitySwitch" class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[10.5px]">
                  <button type="button" data-en-table-entity="party" class="en-table-entity-btn px-2 py-0.5 rounded font-bold transition">Parti</button>
                  <button type="button" data-en-table-entity="alliance" class="en-table-entity-btn px-2 py-0.5 rounded font-bold transition">İttifak</button>
                </div>
                <span id="enTableCountBadge" class="text-[10.5px] font-bold text-slate-400 tabular-nums">—</span>
              </div>
              <div class="flex flex-wrap items-center gap-1.5 text-xs">
                <input id="enTableSearchInput" type="text" placeholder="İl, ilçe veya plaka ara..." class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs placeholder:text-slate-500 w-full sm:w-44" />
                <select id="enTableRegionSelect" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs" aria-label="Bölge filtresi">
                  <option value="all">Tüm Bölgeler (7)</option>
                  <option value="Marmara">Marmara</option>
                  <option value="Ege">Ege</option>
                  <option value="Akdeniz">Akdeniz</option>
                  <option value="İç Anadolu">İç Anadolu</option>
                  <option value="Karadeniz">Karadeniz</option>
                  <option value="Doğu Anadolu">Doğu Anadolu</option>
                  <option value="Güneydoğu Anadolu">Güneydoğu Anadolu</option>
                </select>
                <select id="enTableFilterSelect" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs">
                  <option id="enTableFilterAllOpt" value="all">Tüm İller (81)</option>
                  <option value="open">Sandık Açılanlar</option>
                  <option value="done">%100 Açılanlar</option>
                  <option id="enTableFilterFlippedOpt" value="flipped">El Değiştirenler</option>
                </select>
              </div>
            </div>
            <div class="overflow-x-auto max-h-[340px] overflow-y-auto custom-scroll">
              <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
                <thead id="enTableHead" class="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-[#111827]"></thead>
                <tbody id="enTableBody" class="divide-y divide-slate-800/70"></tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- En Alt Bölüm: Canlı Recharts Zaman / Açılan Sandık Oy Değişimi Grafiği -->
        <div id="enTimeSeriesCard" class="en-tv-hide en-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 id="enTsTitle" class="text-sm font-extrabold text-white">📈 Zamana Bağlı Oy Değişimi</h3>
                <span id="enTsSubLabel" class="text-[11px] font-semibold text-sky-300 tabular-nums">—</span>
              </div>
              <p id="enTsDesc" class="text-[11px] text-slate-400">İlçe ve illerden gelen sandık verilerinin yayın saati boyunca değişimini takip edin.</p>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5" title="Yatay Eksen (X)">
                <button type="button" data-en-ts-xaxis="time" class="en-ts-xaxis-btn px-2 py-1 rounded-md font-bold transition">Zaman</button>
                <button type="button" data-en-ts-xaxis="ballot" class="en-ts-xaxis-btn px-2 py-1 rounded-md font-bold transition">Sandık %</button>
              </div>

              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                <button type="button" data-en-ts-scope="national" class="en-ts-scope-btn px-2 py-1 rounded-md font-bold transition">Türkiye</button>
                <button type="button" data-en-ts-scope="province" class="en-ts-scope-btn px-2 py-1 rounded-md font-bold transition">İl</button>
                <button type="button" data-en-ts-scope="district" class="en-ts-scope-btn px-2 py-1 rounded-md font-bold transition">İlçe</button>
              </div>
              <select id="enTsProvinceSelect" class="hidden px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-bold max-w-[140px]" aria-label="Zaman serisi ili"></select>
              <select id="enTsDistrictSelect" class="hidden px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-bold max-w-[155px]" aria-label="Zaman serisi ilçesi"></select>

              <div id="enTsRaceWrap" class="hidden inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                <button type="button" data-en-ts-race="mv" class="en-ts-race-btn px-2 py-1 rounded-md font-bold transition">TBMM</button>
                <button type="button" data-en-ts-race="cb" class="en-ts-race-btn px-2 py-1 rounded-md font-bold transition">CB</button>
              </div>

              <div id="enTsMetricWrap" class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5">
                <button type="button" data-en-ts-metric="pct" class="en-ts-metric-btn px-2 py-1 rounded-md font-bold transition">Oy %</button>
                <button type="button" data-en-ts-metric="seats" class="en-ts-metric-btn px-2 py-1 rounded-md font-bold transition">Vekil</button>
              </div>

              <label id="enTsShowBallotWrap" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer select-none text-slate-200">
                <input id="enTsShowBallotToggle" type="checkbox" checked class="rounded border-slate-600 text-emerald-500" />
                <span>Sandık %</span>
              </label>
            </div>
          </div>

          <div id="enTsSeriesChipsWrap" class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Grafik parti ve aday çizgisi filtreleri"></div>

          <div id="enRechartsHost" class="w-full h-[230px] sm:h-[280px] min-h-[230px] sm:min-h-[280px]"></div>
        </div>
      </div>

      <!-- TV Yayını Alt Haber Bandı (Chyron) -->
      <div id="enTvChyronBar" class="hidden fixed bottom-0 inset-x-0 z-50 bg-slate-950/95 backdrop-blur-md border-t border-rose-500/40 px-3 sm:px-5 py-2 items-center justify-between gap-3 shadow-2xl tabular-nums">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-600 text-white text-[10.5px] font-black tracking-wider uppercase shrink-0">
            <span class="w-1.5 h-1.5 rounded-full bg-white en-chyron-dot"></span>
            <span id="enTvChyronTag">SON DAKİKA</span>
          </span>
          <div id="enTvChyronText" class="text-xs sm:text-sm font-bold text-slate-100 truncate">—</div>
        </div>
        <div class="flex items-center gap-3 shrink-0 text-xs">
          <span id="enTvChyronOpenPct" class="font-extrabold text-emerald-400">%0,0 Sandık</span>
          <span id="enTvChyronClock" class="font-mono font-extrabold text-sky-300 border-l border-slate-700 pl-3">17:00</span>
          <button id="enTvExitBarBtn" type="button" class="hidden px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white border border-slate-700 transition">
            ✕ Çık (ESC)
          </button>
        </div>
      </div>
    </div>
  `;

  enState.shellBuilt = true;
  bindElectionNightEvents();
}

/* ---------- Etkileşim Bağlantıları ---------- */

function bindElectionNightEvents() {
  document.querySelectorAll('.en-setup-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.mode = btn.getAttribute('data-en-setup-mode');
      if (enState.mode === 'parliament') enState.setupCbRound = 1;
      renderElectionNightView();
    });
  });

  document.querySelectorAll('.en-setup-round-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = Number(btn.getAttribute('data-en-setup-round')) === 2 ? 2 : 1;
      enState.setupCbRound = r;
      if (enState.mode === 'parliament') enState.mode = 'presidential';
      renderElectionNightView();
    });
  });

  document.querySelectorAll('.en-dur-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.durationSec = Number(btn.getAttribute('data-en-dur')) || 120;
      const inp = document.getElementById('enCustomDurInput');
      if (inp) inp.value = String(enState.durationSec);
      renderElectionNightView();
    });
  });

  document.getElementById('enCustomDurInput')?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 10 && v <= 3600) {
      enState.durationSec = Math.round(v);
      renderSetupSectionOnly();
    }
  });

  document.querySelectorAll('.en-setup-upd-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.updateMode = btn.getAttribute('data-en-setup-upd') === 'continuous' ? 'continuous' : 'stepped';
      renderSetupSectionOnly();
    });
  });

  document.querySelectorAll('.en-setup-step-unit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setElectionNightStepInterval({ unit: btn.getAttribute('data-en-setup-step-unit') });
    });
  });

  document.querySelectorAll('.en-setup-step-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.getAttribute('data-en-step-val'));
      if (Number.isFinite(val) && val > 0) {
        setElectionNightStepInterval({ value: val });
      }
    });
  });

  const setupStepInpEl = document.getElementById('enSetupStepCustomInput');
  setupStepInpEl?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 0.5) {
      setElectionNightStepInterval({ value: v });
    }
  });
  setupStepInpEl?.addEventListener('blur', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v > 0) setElectionNightStepInterval({ value: v });
    e.target.value = String(enState.stepUnit === 'percent' ? enState.stepPct : enState.stepSec);
  });

  document.querySelectorAll('.en-seat-sys-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.seatSystem = btn.getAttribute('data-en-seat-sys');
      renderElectionNightView();
    });
  });

  document.getElementById('enLoadDefaultCbBtn')?.addEventListener('click', () => {
    if (typeof clonePresidentialPreset === 'function') {
      const p = clonePresidentialPreset('preset2023');
      state.presCandidates = p.candidates;
      state.presTransfers = p.transfers;
      state.nextPresCandSeq = p.nextCandSeq;
      state.simDirty = true;
      renderElectionNightView();
    }
  });

  document.querySelectorAll('.en-setup-start-time-btn').forEach((btn) => {
    btn.addEventListener('click', () => setElectionNightStartTime(btn.getAttribute('data-en-setup-start')));
  });
  const setupStartTimeInpEl = document.getElementById('enSetupStartTimeInput');
  setupStartTimeInpEl?.addEventListener('input', (e) => setElectionNightStartTime(e.target.value));
  setupStartTimeInpEl?.addEventListener('change', (e) => setElectionNightStartTime(e.target.value));

  document.querySelectorAll('.en-setup-end-time-btn').forEach((btn) => {
    btn.addEventListener('click', () => setElectionNightEndTime(btn.getAttribute('data-en-setup-end')));
  });
  const setupEndTimeInpEl = document.getElementById('enSetupEndTimeInput');
  setupEndTimeInpEl?.addEventListener('input', (e) => setElectionNightEndTime(e.target.value));
  setupEndTimeInpEl?.addEventListener('change', (e) => setElectionNightEndTime(e.target.value));

  document.getElementById('enSetupBanToggle')?.addEventListener('change', (e) => {
    enState.banEnabled = Boolean(e.target.checked);
    renderSetupSectionOnly();
  });
  document.getElementById('enSetupProjToggle')?.addEventListener('change', (e) => {
    enState.projEnabled = Boolean(e.target.checked);
    renderSetupSectionOnly();
  });
  document.querySelectorAll('.en-setup-effect-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enSetEffectMode(btn.getAttribute('data-en-setup-effect'));
    });
  });
  document.querySelectorAll('.en-effect-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enSetEffectMode(btn.getAttribute('data-en-effect-mode'));
    });
  });
  const toggleEnProjPanel = () => {
    enState.projPanelOpen = !enState.projPanelOpen;
    const collapseEl = document.getElementById('enProjCollapse');
    const toggleBtn = document.getElementById('enProjToggleBtn');
    const isOpen = Boolean(enState.projPanelOpen);
    if (collapseEl) {
      collapseEl.classList.toggle('is-open', isOpen);
      collapseEl.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      const chevEl = toggleBtn.querySelector('[data-en-proj-chevron]');
      const lblEl = toggleBtn.querySelector('[data-en-proj-label]');
      if (chevEl) chevEl.classList.toggle('is-open', isOpen);
      if (lblEl) lblEl.textContent = isOpen ? 'Gizle' : 'Göster';
    }
  };
  document.getElementById('enProjToggleBtn')?.addEventListener('click', toggleEnProjPanel);
  document.getElementById('enProjHeader')?.addEventListener('click', (e) => {
    if (e.target.closest('#enProjToggleBtn')) return;
    toggleEnProjPanel();
  });
  document.querySelectorAll('.en-setup-ban-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-en-setup-ban-mode');
      enState.banMode = m === 'time' || m === 'pct' ? m : 'either';
      renderSetupSectionOnly();
    });
  });
  document.querySelectorAll('.en-setup-ban-time-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = enParseTimeToMinutes(btn.getAttribute('data-en-ban-time'));
      if (mins !== null) {
        enState.banTimeMin = mins;
        renderSetupSectionOnly();
      }
    });
  });
  const setupBanTimeInpEl = document.getElementById('enSetupBanTimeInput');
  setupBanTimeInpEl?.addEventListener('input', (e) => {
    const mins = enParseTimeToMinutes(e.target.value);
    if (mins !== null) {
      enState.banTimeMin = mins;
      renderSetupSectionOnly();
    }
  });
  setupBanTimeInpEl?.addEventListener('change', (e) => {
    const mins = enParseTimeToMinutes(e.target.value);
    if (mins !== null) {
      enState.banTimeMin = mins;
      renderSetupSectionOnly();
    }
  });
  document.querySelectorAll('.en-setup-ban-pct-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = Number(btn.getAttribute('data-en-ban-pct'));
      if (Number.isFinite(v) && v >= 1) {
        enState.banPct = Math.max(1, Math.min(100, Math.round(v)));
        renderSetupSectionOnly();
      }
    });
  });
  const setupBanPctInpEl = document.getElementById('enSetupBanPctInput');
  setupBanPctInpEl?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 1) {
      enState.banPct = Math.max(1, Math.min(100, Math.round(v)));
      renderSetupSectionOnly();
    }
  });
  setupBanPctInpEl?.addEventListener('blur', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 1) {
      enState.banPct = Math.max(1, Math.min(100, Math.round(v)));
    }
    e.target.value = String(enState.banPct);
    renderSetupSectionOnly();
  });

  document.getElementById('enSetupBiasResetBtn')?.addEventListener('click', () => {
    enState.mvBiasById = {};
    enState.mvEarlyBiasById = {};
    renderSetupSectionOnly();
  });

  const biasContentEl = document.getElementById('enSetupBiasContent');
  const getBiasMapByField = (field) => (field === 'early' ? enState.mvEarlyBiasById : enState.mvBiasById);
  biasContentEl?.addEventListener('click', (e) => {
    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-en-bias-id]') : null;
    if (!btn) return;
    const id = btn.getAttribute('data-en-bias-id');
    const action = btn.getAttribute('data-en-bias-action');
    const field = btn.getAttribute('data-en-bias-field') || 'order';
    if (!id) return;
    if (action === 'reset') {
      if (btn.hasAttribute('data-en-bias-field')) {
        delete getBiasMapByField(field)[id];
      } else {
        delete enState.mvBiasById[id];
        delete enState.mvEarlyBiasById[id];
      }
      renderSetupSectionOnly();
      return;
    }
    const targetMap = getBiasMapByField(field);
    const cur = Number(targetMap[id]) || 0;
    let next = cur;
    if (action === 'dec') next = Math.max(-100, Math.round(cur - 5));
    else if (action === 'inc') next = Math.min(100, Math.round(cur + 5));
    if (next === 0) delete targetMap[id];
    else targetMap[id] = next;
    renderSetupSectionOnly();
  });
  biasContentEl?.addEventListener('input', (e) => {
    const target = e.target;
    if (!target || !target.matches) return;
    if (target.matches('input[data-en-bias-range]')) {
      const id = target.getAttribute('data-en-bias-id');
      const field = target.getAttribute('data-en-bias-field') || 'order';
      if (!id) return;
      const targetMap = getBiasMapByField(field);
      const val = Math.max(-100, Math.min(100, Math.round(Number(target.value) || 0)));
      if (val === 0) delete targetMap[id];
      else targetMap[id] = val;
      renderSetupSectionOnly();
    } else if (target.matches('input[data-en-bias-num]')) {
      const id = target.getAttribute('data-en-bias-id');
      const field = target.getAttribute('data-en-bias-field') || 'order';
      if (!id) return;
      const raw = String(target.value || '').trim();
      if (raw === '' || raw === '-' || raw === '+') return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const targetMap = getBiasMapByField(field);
      const val = Math.max(-100, Math.min(100, Math.round(parsed)));
      if (val === 0) delete targetMap[id];
      else targetMap[id] = val;
      renderSetupSectionOnly();
    }
  });
  biasContentEl?.addEventListener('blur', (e) => {
    const target = e.target;
    if (!target || !target.matches || !target.matches('input[data-en-bias-num]')) return;
    const id = target.getAttribute('data-en-bias-id');
    const field = target.getAttribute('data-en-bias-field') || 'order';
    if (!id) return;
    const targetMap = getBiasMapByField(field);
    const val = Math.max(-100, Math.min(100, Math.round(Number(target.value) || 0)));
    if (val === 0) delete targetMap[id];
    else targetMap[id] = val;
    target.value = String(targetMap[id] || 0);
    renderSetupSectionOnly();
  }, true);

  document.getElementById('enSetupRegResetBtn')?.addEventListener('click', () => {
    enState.regionalWaveByRegion = {};
    enState.regionalShockByRegion = {};
    renderSetupSectionOnly();
  });
  enBindRegionalControlsContainer('enSetupRegionalContent');

  document.getElementById('enStartBroadcastBtn')?.addEventListener('click', () => {
    enUnlockAudioContext();
    const startRound = enState.mode !== 'parliament' && enState.setupCbRound === 2 ? 2 : 1;
    startNewElectionNightBroadcast({
      mode: enState.mode,
      seatSystem: enState.seatSystem,
      durationSec: enState.durationSec,
      updateMode: enState.updateMode,
      stepUnit: enState.stepUnit,
      stepSec: enState.stepSec,
      stepPct: enState.stepPct,
      startTimeMin: enState.startTimeMin,
      endTimeMin: enState.endTimeMin,
      banEnabled: enState.banEnabled,
      banMode: enState.banMode,
      banTimeMin: enState.banTimeMin,
      banPct: enState.banPct,
      projEnabled: enState.projEnabled,
      regionalWaveByRegion: enState.regionalWaveByRegion,
      regionalShockByRegion: enState.regionalShockByRegion,
      regionalShockPartyId: enState.regionalShockPartyId,
      activeRound: startRound,
    });
  });

  document.getElementById('enCancelSetupBtn')?.addEventListener('click', () => {
    enState.showSetupModal = false;
    renderElectionNightView();
  });

  document.getElementById('enOpenSetupBtn')?.addEventListener('click', () => {
    pauseElectionNight();
    enState.showSetupModal = true;
    renderElectionNightView();
  });

  document.getElementById('enPlayPauseBtn')?.addEventListener('click', toggleElectionNightPlay);
  document.querySelectorAll('.en-speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => setElectionNightSpeed(Number(btn.getAttribute('data-en-speed')) || 1));
  });
  const customSpeedInpEl = document.getElementById('enCustomSpeedInput');
  customSpeedInpEl?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 0.25) {
      setElectionNightSpeed(v);
    }
  });
  customSpeedInpEl?.addEventListener('blur', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v > 0) setElectionNightSpeed(v);
    e.target.value = String(enState.speed);
  });
  document.querySelectorAll('.en-live-upd-btn').forEach((btn) => {
    btn.addEventListener('click', () => setElectionNightUpdateMode(btn.getAttribute('data-en-upd')));
  });
  document.querySelectorAll('.en-live-step-unit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setElectionNightStepInterval({ unit: btn.getAttribute('data-en-live-step-unit') });
    });
  });
  const liveStepInpEl = document.getElementById('enLiveStepValInput');
  liveStepInpEl?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 0.5) {
      setElectionNightStepInterval({ value: v });
    }
  });
  liveStepInpEl?.addEventListener('blur', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v > 0) setElectionNightStepInterval({ value: v });
    e.target.value = String(enState.stepUnit === 'percent' ? enState.stepPct : enState.stepSec);
  });

  document.getElementById('enRewindStartBtn')?.addEventListener('click', () => {
    const keepPlaying = enState.isPlaying;
    if (keepPlaying) {
      enState.isPlaying = false;
      stopElectionNightTimer();
    }
    seekElectionNightFrame(0);
    if (keepPlaying) playElectionNight();
  });
  document.getElementById('enStepBackBtn')?.addEventListener('click', () => {
    if (!enState.broadcast) return;
    const keepPlaying = enState.isPlaying;
    if (keepPlaying) {
      enState.isPlaying = false;
      stopElectionNightTimer();
    }
    enUnlockAudioContext();
    enAudioArmManualStep(650);
    const stepAmt = Math.max(1, Math.round(enState.broadcast.totalFrames * 0.04));
    const curFramePos = enState.continuousPos * enState.broadcast.totalFrames;
    seekElectionNightFrame(curFramePos - stepAmt);
    if (keepPlaying) playElectionNight();
  });
  document.getElementById('enStepFwdBtn')?.addEventListener('click', () => {
    if (!enState.broadcast) return;
    const keepPlaying = enState.isPlaying;
    if (keepPlaying) {
      enState.isPlaying = false;
      stopElectionNightTimer();
    }
    enUnlockAudioContext();
    enAudioArmManualStep(650);
    const stepAmt = Math.max(1, Math.round(enState.broadcast.totalFrames * 0.04));
    const curFramePos = enState.continuousPos * enState.broadcast.totalFrames;
    const nextIdx = Math.min(enState.broadcast.totalFrames, curFramePos + stepAmt);
    seekElectionNightFrame(nextIdx);
    if (keepPlaying && nextIdx < enState.broadcast.totalFrames) playElectionNight();
  });
  document.getElementById('enSeekEndBtn')?.addEventListener('click', () => {
    pauseElectionNight();
    if (enState.broadcast) seekElectionNightFrame(enState.broadcast.totalFrames);
  });
  document.getElementById('enTimelineSlider')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (typeof requestAnimationFrame === 'function') {
      if (enSliderRafId) cancelAnimationFrame(enSliderRafId);
      enSliderRafId = requestAnimationFrame(() => {
        enSliderRafId = null;
        seekElectionNightFrame(val);
      });
    } else {
      seekElectionNightFrame(val);
    }
  });

  const scrubWrap = document.getElementById('enTimelineScrubWrap');
  if (scrubWrap) {
    let wasPlayingBeforeScrub = false;
    let activePointerId = null;
    let pendingFrac = null;
    let scrubRafId = null;

    const getFracFromClientX = (clientX) => {
      const rect = scrubWrap.getBoundingClientRect();
      if (!(rect.width > 0)) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const showHoverAtFrac = (frac) => {
      const bc = enState.broadcast;
      const tipEl = document.getElementById('enTimelineHoverTip');
      const hoverFill = document.getElementById('enTimelineHoverFill');
      if (hoverFill) {
        hoverFill.style.width = `${(frac * 100).toFixed(2)}%`;
        hoverFill.classList.remove('hidden');
      }
      if (tipEl && bc) {
        const uEff = enState.updateMode === 'continuous'
          ? frac
          : (bc.totalFrames > 0 ? Math.round(frac * bc.totalFrames) / bc.totalFrames : frac);
        const clk = enFormatClock(uEff);
        const openP = enComputeOpenPctAt(bc, uEff);
        const durTxt = enFormatDuration(uEff * bc.durationSec);
        const hoverEmbargo = enEvaluateEmbargoStatus(bc, { overallOpenPct: openP }, uEff);
        tipEl.textContent = hoverEmbargo.active
          ? `${clk} · %${enFmtPct(openP, 1)} Sandık · 🔒 Seçim Yasağı · ${durTxt}`
          : `${clk} · %${enFmtPct(openP, 1)} Sandık · ${durTxt}`;
        const clampedLeftPct = Math.max(8, Math.min(92, frac * 100));
        tipEl.style.left = `${clampedLeftPct.toFixed(2)}%`;
        tipEl.classList.remove('hidden');
      }
    };

    const hideHoverTip = () => {
      document.getElementById('enTimelineHoverTip')?.classList.add('hidden');
      document.getElementById('enTimelineHoverFill')?.classList.add('hidden');
    };

    const updateScrubVisualImmediate = (frac) => {
      const pct = `${(frac * 100).toFixed(3)}%`;
      const fillEl = document.getElementById('enTimelineProgressFill');
      const thumbEl = document.getElementById('enTimelineThumb');
      if (fillEl) fillEl.style.width = pct;
      if (thumbEl) thumbEl.style.left = pct;
    };

    const commitScrubFrac = (frac) => {
      const bc = enState.broadcast;
      if (!bc) return;
      seekElectionNightFrame(frac * bc.totalFrames);
    };

    scrubWrap.addEventListener('pointerdown', (e) => {
      if (!enState.broadcast) return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      activePointerId = e.pointerId;
      if (typeof scrubWrap.setPointerCapture === 'function') {
        try { scrubWrap.setPointerCapture(e.pointerId); } catch (_) {}
      }
      wasPlayingBeforeScrub = enState.isPlaying;
      if (enState.isPlaying) {
        enState.isPlaying = false;
        stopElectionNightTimer();
      }
      enState.isScrubbing = true;
      const frac = getFracFromClientX(e.clientX);
      updateScrubVisualImmediate(frac);
      showHoverAtFrac(frac);
      commitScrubFrac(frac);
    });

    scrubWrap.addEventListener('pointermove', (e) => {
      if (!enState.broadcast) return;
      const frac = getFracFromClientX(e.clientX);
      showHoverAtFrac(frac);
      if (!enState.isScrubbing || (activePointerId !== null && e.pointerId !== activePointerId)) return;
      updateScrubVisualImmediate(frac);
      pendingFrac = frac;
      if (!scrubRafId && typeof requestAnimationFrame === 'function') {
        scrubRafId = requestAnimationFrame(() => {
          scrubRafId = null;
          if (pendingFrac !== null) {
            const fCommit = pendingFrac;
            pendingFrac = null;
            commitScrubFrac(fCommit);
          }
        });
      } else if (typeof requestAnimationFrame !== 'function') {
        commitScrubFrac(frac);
      }
    });

    const finishScrub = (e) => {
      if (!enState.isScrubbing) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      if (scrubRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrubRafId);
        scrubRafId = null;
      }
      const frac = pendingFrac !== null ? pendingFrac : getFracFromClientX(e.clientX);
      pendingFrac = null;
      enState.isScrubbing = false;
      activePointerId = null;
      commitScrubFrac(frac);
      if (wasPlayingBeforeScrub && frac < 1 - 1e-6) {
        playElectionNight();
      }
      wasPlayingBeforeScrub = false;
      const rect = scrubWrap.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        hideHoverTip();
      }
    };

    scrubWrap.addEventListener('pointerup', finishScrub);
    scrubWrap.addEventListener('pointercancel', finishScrub);
    scrubWrap.addEventListener('pointerleave', () => {
      if (!enState.isScrubbing) hideHoverTip();
    });

    scrubWrap.addEventListener('keydown', (e) => {
      const bc = enState.broadcast;
      if (!bc) return;
      const step = Math.max(1, Math.round(bc.totalFrames * 0.02));
      const curFramePos = enState.continuousPos * bc.totalFrames;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekElectionNightFrame(curFramePos - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekElectionNightFrame(curFramePos + step);
      } else if (e.key === 'Home') {
        e.preventDefault();
        seekElectionNightFrame(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        pauseElectionNight();
        seekElectionNightFrame(bc.totalFrames);
      }
    });
  }

  document.querySelectorAll('.en-board-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.boardTab = btn.getAttribute('data-en-board-tab');
      if (enState.boardTab === 'alliance' && enState.mvMapMode === 'winner') {
        enState.mvMapMode = 'alliance';
      } else if (enState.boardTab === 'party' && enState.mvMapMode === 'alliance') {
        enState.mvMapMode = 'winner';
      }
      renderElectionNightFrame();
    });
  });

  document.querySelectorAll('#enMvScoreSortWrap [data-en-tbmm-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSort = btn.getAttribute('data-en-tbmm-sort') === 'seats' ? 'seats' : 'vote';
      if (enState.tbmmSortBy === nextSort) return;
      enState.tbmmSortBy = nextSort;
      renderElectionNightFrame();
    });
  });

  document.querySelectorAll('.en-ts-scope-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tsScope = btn.getAttribute('data-en-ts-scope') || 'national';
      if (enState.tsScope === 'district' && enState.broadcast) {
        const pid = Number(enState.selectedProvinceId) || 34;
        const dIdx = enState.selectedDistrictId ? enState.broadcast.distIndexById[enState.selectedDistrictId] : undefined;
        if (dIdx === undefined || enState.broadcast.districts[dIdx].provId !== pid) {
          const provMeta = enState.broadcast.provMetaById[pid];
          if (provMeta && provMeta.dIndices.length > 0) {
            enState.selectedDistrictId = enState.broadcast.districts[provMeta.dIndices[0]].id;
          }
        }
      }
      enTsLastRenderMs = 0;
      renderElectionNightFrame();
    });
  });
  document.getElementById('enTsProvinceSelect')?.addEventListener('change', (e) => {
    const pid = Number(e.target.value) || 34;
    enState.selectedProvinceId = pid;
    enState.selectedRegionId = null;
    if (enState.tsScope === 'district' && enState.broadcast) {
      const provMeta = enState.broadcast.provMetaById[pid];
      enState.selectedDistrictId = provMeta && provMeta.dIndices.length > 0
        ? enState.broadcast.districts[provMeta.dIndices[0]].id
        : null;
    } else {
      enState.selectedDistrictId = null;
    }
    enTsLastRenderMs = 0;
    renderElectionNightFrame();
  });
  document.getElementById('enTsDistrictSelect')?.addEventListener('change', (e) => {
    const did = e.target.value || null;
    if (did && enState.broadcast && enState.broadcast.distIndexById[did] !== undefined) {
      const d = enState.broadcast.districts[enState.broadcast.distIndexById[did]];
      enState.selectedProvinceId = d.provId;
      enState.selectedDistrictId = did;
    } else {
      enState.selectedDistrictId = null;
    }
    enTsLastRenderMs = 0;
    renderElectionNightFrame();
  });
  document.querySelectorAll('.en-ts-race-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tsRace = btn.getAttribute('data-en-ts-race') === 'cb' ? 'cb' : 'mv';
      enTsLastRenderMs = 0;
      renderElectionNightFrame();
    });
  });
  document.querySelectorAll('.en-ts-xaxis-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tsXAxis = btn.getAttribute('data-en-ts-xaxis') === 'ballot' ? 'ballot' : 'time';
      enTsLastRenderMs = 0;
      renderElectionNightFrame();
    });
  });
  document.querySelectorAll('.en-ts-metric-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tsMetric = btn.getAttribute('data-en-ts-metric') === 'seats' ? 'seats' : 'pct';
      enTsLastRenderMs = 0;
      renderElectionNightFrame();
    });
  });
  document.getElementById('enTsShowBallotToggle')?.addEventListener('change', (e) => {
    enState.tsShowBallot = Boolean(e.target.checked);
    enTsLastRenderMs = 0;
    renderElectionNightFrame();
  });
  document.getElementById('enTsSeriesChipsWrap')?.addEventListener('click', (e) => {
    const target = e.target && typeof e.target.closest === 'function' ? e.target.closest('button') : null;
    if (!target) return;
    const action = target.getAttribute('data-en-ts-chip-action');
    const seriesId = target.getAttribute('data-en-ts-series-id');
    if (action) {
      toggleEnTimeSeriesFilter(action);
    } else if (seriesId) {
      toggleEnTimeSeriesFilter('toggle', seriesId);
    }
  });

  document.querySelectorAll('.en-map-level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextLevel = btn.getAttribute('data-en-map-level');
      const prevLevel = enState.mapLevel;
      if (nextLevel !== 'region' && nextLevel !== 'province' && nextLevel !== 'district') return;
      enState.mapLevel = nextLevel;
      if (nextLevel === 'region') {
        enState.selectedProvinceId = null;
        enState.zoomedProvinceId = null;
        enState.selectedRegionId = null;
        enState.selectedDistrictId = null;
        enState.mapRegionFocus = 'all';
        enState.tableRegionFilter = 'all';
        enState.regionSideView = false;
        if (enState.mvMapMode === 'region') enState.mvMapMode = 'winner';
        if (enState.cbMapMode === 'region') enState.cbMapMode = 'winner';
        for (const kind of ['mv', 'cb']) {
          const rt = enMapRuntimes[kind];
          if (rt.initialized) rt.focusedProvId = null;
          if (rt.initialized && rt.svg && rt.zoomBehavior) rt.svg.transition().duration(260).call(rt.zoomBehavior.transform, d3.zoomIdentity);
        }
      } else {
        if (prevLevel === 'region') {
          enState.mapRegionFocus = 'all';
          enState.tableRegionFilter = 'all';
          enState.regionSideView = false;
          if (!enState.zoomedProvinceId) {
            for (const kind of ['mv', 'cb']) {
              const rt = enMapRuntimes[kind];
              if (rt.initialized && rt.svg && rt.zoomBehavior) rt.svg.transition().duration(260).call(rt.zoomBehavior.transform, d3.zoomIdentity);
            }
          }
        }
        if (nextLevel === 'district') {
          enState.zoomedProvinceId = null;
          for (const kind of ['mv', 'cb']) {
            const rt = enMapRuntimes[kind];
            if (rt.initialized && rt.svg && rt.zoomBehavior) rt.svg.call(rt.zoomBehavior.transform, d3.zoomIdentity);
          }
        }
      }
      renderElectionNightFrame();
    });
  });

  document.getElementById('enExitZoomBtn')?.addEventListener('click', () => enResetMapZoom(true));
  document.getElementById('enShowLabelsToggle')?.addEventListener('change', (e) => { enState.showLabels = e.target.checked; renderElectionNightFrame(); });
  document.getElementById('enShowDistLabelsToggle')?.addEventListener('change', (e) => { enState.showDistrictLabels = e.target.checked; renderElectionNightFrame(); });
  document.getElementById('enShowDotsWrap')?.addEventListener('change', (e) => {
    enState.seatDotSize = e.target.value;
    enState.showSeatDots = e.target.value !== 'off';
    renderElectionNightFrame();
  });

  document.querySelectorAll('.en-mv-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-en-mv-mode');
      if (nextMode === 'region') {
        enState.mapLevel = 'region';
        enState.zoomedProvinceId = null;
        enState.mapRegionFocus = 'all';
        enState.tableRegionFilter = 'all';
        enState.regionSideView = false;
      } else {
        enState.mvMapMode = nextMode;
        if (nextMode === 'alliance') enState.boardTab = 'alliance';
        else if (nextMode === 'winner' || nextMode === 'party' || nextMode === 'partyDelta') enState.boardTab = 'party';
      }
      renderElectionNightFrame();
    });
  });
  document.getElementById('enMvPartySelect')?.addEventListener('change', (e) => {
    enState.mvMapPartyId = e.target.value;
    renderElectionNightFrame();
  });
  document.getElementById('enMvAllianceSelect')?.addEventListener('change', (e) => {
    enState.mvMapAllianceFocusId = e.target.value;
    renderElectionNightFrame();
  });
  document.querySelectorAll('.en-mv-win-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-en-mv-win-style');
      if (nextStyle !== 'default' && nextStyle !== 'solid' && nextStyle !== 'intensity') return;
      enState.mvMapMode = 'winner';
      enState.mvMapWinnerStyle = nextStyle;
      renderElectionNightFrame();
    });
  });

  document.querySelectorAll('.en-jl-seat-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextView = btn.getAttribute('data-en-jl-seat-view');
      if (nextView !== 'separate' && nextView !== 'merged') return;
      if (enState.jointListSeatView === nextView) return;
      enState.jointListSeatView = nextView;
      enTsLastRenderMs = 0;
      enTsLastChartSig = null;
      enTsLastLineSig = null;
      enTableLastRenderMs = 0;
      enProjLastRenderMs = 0;
      renderElectionNightFrame();
    });
  });

  document.querySelectorAll('.en-cb-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-en-cb-mode');
      if (nextMode === 'region') {
        enState.mapLevel = 'region';
        enState.zoomedProvinceId = null;
        enState.mapRegionFocus = 'all';
        enState.tableRegionFilter = 'all';
        enState.regionSideView = false;
      } else {
        enState.cbMapMode = nextMode;
      }
      renderElectionNightFrame();
    });
  });
  document.getElementById('enCbCandSelect')?.addEventListener('change', (e) => {
    enState.cbMapCandId = e.target.value;
    renderElectionNightFrame();
  });
  document.querySelectorAll('.en-cb-win-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-en-cb-win-style');
      if (nextStyle !== 'default' && nextStyle !== 'solid' && nextStyle !== 'intensity') return;
      enState.cbMapMode = 'winner';
      enState.cbMapWinnerStyle = nextStyle;
      renderElectionNightFrame();
    });
  });

  // Seçim Yayını yoğunluk skalası düzenleyicileri (MV ve CB bağımsız)
  const enGetScaleCfg = (kind) => {
    const key = kind === 'cb' ? 'cbIntensityScale' : 'mvIntensityScale';
    if (!enState[key] || typeof enState[key] !== 'object') {
      enState[key] = { mode: 'auto', min: null, max: null, curve: 'soft' };
    }
    return enState[key];
  };
  document.querySelectorAll('.en-scale-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-en-scale-kind');
      const nextMode = btn.getAttribute('data-en-scale-mode');
      if ((kind !== 'mv' && kind !== 'cb') || (nextMode !== 'auto' && nextMode !== 'custom')) return;
      const cfg = enGetScaleCfg(kind);
      cfg.mode = nextMode;
      if (nextMode === 'custom') {
        const minIn = document.getElementById(kind === 'cb' ? 'enCbScaleMinInput' : 'enMvScaleMinInput');
        const maxIn = document.getElementById(kind === 'cb' ? 'enCbScaleMaxInput' : 'enMvScaleMaxInput');
        const mn = minIn && minIn.value !== '' ? Number(minIn.value) : null;
        const mx = maxIn && maxIn.value !== '' ? Number(maxIn.value) : null;
        if (cfg.min === null && Number.isFinite(mn)) cfg.min = Math.max(0, Math.min(100, mn));
        if (cfg.max === null && Number.isFinite(mx)) cfg.max = Math.max(0, Math.min(100, mx));
      } else {
        cfg.min = null;
        cfg.max = null;
      }
      renderElectionNightFrame();
    });
  });
  document.querySelectorAll('.en-scale-curve-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-en-scale-kind');
      const nextCurve = btn.getAttribute('data-en-scale-curve');
      if ((kind !== 'mv' && kind !== 'cb') || (nextCurve !== 'soft' && nextCurve !== 'linear' && nextCurve !== 'strong')) return;
      enGetScaleCfg(kind).curve = nextCurve;
      renderElectionNightFrame();
    });
  });
  const bindEnScaleInput = (kind, inputId, field) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    const handleInput = () => {
      const cfg = enGetScaleCfg(kind);
      const raw = el.value.trim();
      if (raw === '') {
        cfg[field] = null;
      } else {
        const num = Number(raw);
        if (!Number.isFinite(num)) return;
        cfg[field] = Math.max(0, Math.min(100, num));
      }
      if (cfg.mode !== 'custom') {
        cfg.mode = 'custom';
        const otherId = kind === 'cb'
          ? (field === 'min' ? 'enCbScaleMaxInput' : 'enCbScaleMinInput')
          : (field === 'min' ? 'enMvScaleMaxInput' : 'enMvScaleMinInput');
        const otherField = field === 'min' ? 'max' : 'min';
        const otherEl = document.getElementById(otherId);
        const otherVal = otherEl && otherEl.value !== '' ? Number(otherEl.value) : null;
        if (cfg[otherField] === null && Number.isFinite(otherVal)) {
          cfg[otherField] = Math.max(0, Math.min(100, otherVal));
        }
      }
      renderElectionNightFrame();
    };
    el.addEventListener('input', handleInput);
    el.addEventListener('change', handleInput);
  };
  bindEnScaleInput('mv', 'enMvScaleMinInput', 'min');
  bindEnScaleInput('mv', 'enMvScaleMaxInput', 'max');
  bindEnScaleInput('cb', 'enCbScaleMinInput', 'min');
  bindEnScaleInput('cb', 'enCbScaleMaxInput', 'max');
  document.getElementById('enMvScaleResetBtn')?.addEventListener('click', () => {
    enState.mvIntensityScale = { mode: 'auto', min: null, max: null, curve: 'soft' };
    renderElectionNightFrame();
  });
  document.getElementById('enCbScaleResetBtn')?.addEventListener('click', () => {
    enState.cbIntensityScale = { mode: 'auto', min: null, max: null, curve: 'soft' };
    renderElectionNightFrame();
  });

  document.getElementById('enMvZoomInBtn')?.addEventListener('click', () => enZoomMapBy('mv', 1.4));
  document.getElementById('enMvZoomOutBtn')?.addEventListener('click', () => enZoomMapBy('mv', 1 / 1.4));
  document.getElementById('enMvZoomResetBtn')?.addEventListener('click', () => {
    if (enState.mapLevel === 'region' && enState.mapRegionFocus && enState.mapRegionFocus !== 'all') {
      enResetGeoRegionFocus();
    } else {
      enResetMapZoom(true);
    }
  });
  document.getElementById('enCbZoomInBtn')?.addEventListener('click', () => enZoomMapBy('cb', 1.4));
  document.getElementById('enCbZoomOutBtn')?.addEventListener('click', () => enZoomMapBy('cb', 1 / 1.4));
  document.getElementById('enCbZoomResetBtn')?.addEventListener('click', () => {
    if (enState.mapLevel === 'region' && enState.mapRegionFocus && enState.mapRegionFocus !== 'all') {
      enResetGeoRegionFocus();
    } else {
      enResetMapZoom(true);
    }
  });

  document.getElementById('enHighlightsList')?.addEventListener('click', (e) => {
    const row = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-en-mprov]') : null;
    if (!row) return;
    const pid = Number(row.getAttribute('data-en-mprov'));
    if (pid) enSelectProvince(pid, true);
  });
  const handleEnMapRegionClick = (e) => {
    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-en-map-reg]') : null;
    if (!btn) return;
    const rid = btn.getAttribute('data-en-map-reg') || 'all';
    if (rid === 'all' || (enState.mapRegionFocus === rid && !enState.zoomedProvinceId)) {
      enResetGeoRegionFocus();
    } else {
      enSelectGeoRegion(rid, true);
    }
  };
  document.getElementById('enMvRegionLegend')?.addEventListener('click', handleEnMapRegionClick);
  document.getElementById('enCbRegionLegend')?.addEventListener('click', handleEnMapRegionClick);
  document.querySelectorAll('.en-table-level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tableLevel = btn.getAttribute('data-en-table-level') === 'district' ? 'district' : 'province';
      renderElectionNightFrame();
    });
  });
  document.querySelectorAll('.en-table-entity-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tableEntityMode = btn.getAttribute('data-en-table-entity') === 'alliance' ? 'alliance' : 'party';
      renderElectionNightFrame();
    });
  });
  document.getElementById('enTableRegionSelect')?.addEventListener('change', (e) => {
    enState.tableRegionFilter = e.target.value || 'all';
    renderElectionNightFrame();
  });
  document.getElementById('enTableBody')?.addEventListener('click', (e) => {
    const dRow = e.target && typeof e.target.closest === 'function' ? e.target.closest('tr[data-en-tdist]') : null;
    if (dRow) {
      const did = dRow.getAttribute('data-en-tdist');
      const pid = Number(dRow.getAttribute('data-en-tprov'));
      if (pid && did) {
        enSelectDistrict(pid, did);
        return;
      }
    }
    const tr = e.target && typeof e.target.closest === 'function' ? e.target.closest('tr[data-en-tprov]') : null;
    if (!tr) return;
    const pid = Number(tr.getAttribute('data-en-tprov'));
    if (pid) enSelectProvince(pid, true);
  });
  document.getElementById('enTableSearchInput')?.addEventListener('input', (e) => {
    enState.tableSearch = e.target.value || '';
    renderElectionNightTableOnly(null, true);
  });
  document.getElementById('enTableFilterSelect')?.addEventListener('change', (e) => {
    enState.tableFilter = e.target.value || 'all';
    renderElectionNightTableOnly(null, true);
  });

  const applyLiveBanConfig = (updater) => {
    const bc = enState.broadcast;
    if (!bc) return;
    if (!bc.banConfig) {
      bc.banConfig = { enabled: true, mode: enState.banMode || 'either', timeMin: enState.banTimeMin, pct: enState.banPct };
    }
    updater(bc.banConfig);
    bc.banConfig.enabled = true;
    bc.banManualLifted = false;
    bc.banLiftedNoticeDismissed = false;
    enState.banEnabled = true;
    enState.banMode = bc.banConfig.mode;
    enState.banTimeMin = bc.banConfig.timeMin;
    enState.banPct = bc.banConfig.pct;
    renderElectionNightFrame();
  };

  document.querySelectorAll('.en-live-ban-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-en-live-ban-mode');
      applyLiveBanConfig((cfg) => {
        cfg.mode = m === 'time' || m === 'pct' ? m : 'either';
      });
    });
  });
  document.getElementById('enLiveBanTimeDecBtn')?.addEventListener('click', () => {
    applyLiveBanConfig((cfg) => {
      cfg.timeMin = (((Number(cfg.timeMin) || 0) - 15) % 1440 + 1440) % 1440;
    });
  });
  document.getElementById('enLiveBanTimeIncBtn')?.addEventListener('click', () => {
    applyLiveBanConfig((cfg) => {
      cfg.timeMin = (((Number(cfg.timeMin) || 0) + 15) % 1440 + 1440) % 1440;
    });
  });
  document.getElementById('enLiveBanPctDecBtn')?.addEventListener('click', () => {
    applyLiveBanConfig((cfg) => {
      cfg.pct = Math.max(1, Math.min(100, Math.round((Number(cfg.pct) || 10) - 5)));
    });
  });
  document.getElementById('enLiveBanPctIncBtn')?.addEventListener('click', () => {
    applyLiveBanConfig((cfg) => {
      cfg.pct = Math.max(1, Math.min(100, Math.round((Number(cfg.pct) || 10) + 5)));
    });
  });
  document.getElementById('enEmbargoJumpBtn')?.addEventListener('click', () => {
    const bc = enState.broadcast;
    if (!bc) return;
    const curU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
    const fr = evaluateBroadcastFrame(bc, enState.frameIdx, curU);
    const emb = enEvaluateEmbargoStatus(bc, fr);
    if (!emb.liftReachable) return;
    const targetU = Math.min(1, emb.uLift + 1e-4);
    seekElectionNightFrame(targetU * bc.totalFrames);
  });
  document.getElementById('enLiftEmbargoBtn')?.addEventListener('click', () => {
    const bc = enState.broadcast;
    if (!bc) return;
    bc.banManualLifted = true;
    bc.banLiftedNoticeDismissed = false;
    renderElectionNightFrame();
  });
  document.getElementById('enReenableEmbargoBtn')?.addEventListener('click', () => {
    const bc = enState.broadcast;
    if (!bc) return;
    bc.banManualLifted = false;
    bc.banLiftedNoticeDismissed = false;
    renderElectionNightFrame();
  });
  document.getElementById('enDismissEmbargoLiftedBtn')?.addEventListener('click', () => {
    const bc = enState.broadcast;
    if (!bc) return;
    bc.banLiftedNoticeDismissed = true;
    renderElectionNightFrame();
  });

  // 2. Tur yayını başlat (yalnızca CB) / 1. tura dön (önceki mod korunur)
  document.getElementById('enStartRunoffBtn')?.addEventListener('click', () => {
    const bc = enState.broadcast;
    if (!bc) return;
    const nextRound = bc.activeRound === 2 ? 1 : 2;
    const origMode = bc.returnMode || bc.mode;
    startNewElectionNightBroadcast({
      mode: nextRound === 2 ? 'presidential' : origMode,
      returnMode: origMode,
      seatSystem: bc.seatSystem,
      durationSec: bc.durationSec,
      activeRound: nextRound,
      projEnabled: bc.projEnabled,
      prebuiltSource: { sim: bc.sim, presSim: bc.presSim },
    });
  });

  // Durdurulmuş yayında simülasyon değişikliği kararı
  document.getElementById('enRestartWithNewBtn')?.addEventListener('click', () => {
    const useSeatSys = state.seatSystem || enState.seatSystem || 'dhondt';
    const restartRound = enState.mode !== 'parliament' && enState.setupCbRound === 2 ? 2 : 1;
    startNewElectionNightBroadcast({
      mode: enState.mode,
      seatSystem: useSeatSys,
      durationSec: enState.durationSec,
      banEnabled: enState.banEnabled,
      banMode: enState.banMode,
      banTimeMin: enState.banTimeMin,
      banPct: enState.banPct,
      projEnabled: enState.projEnabled,
      regionalWaveByRegion: enState.regionalWaveByRegion,
      regionalShockByRegion: enState.regionalShockByRegion,
      regionalShockPartyId: enState.regionalShockPartyId,
      activeRound: restartRound,
    });
  });
  document.getElementById('enKeepExistingBtn')?.addEventListener('click', () => {
    enState.dismissedChangeSig = enGetSourceSignature();
    document.getElementById('enChangePrompt')?.classList.add('hidden');
  });

  const pngTplSel = document.getElementById('enPngTemplateSelect');
  if (pngTplSel) {
    pngTplSel.value = enState.pngTemplate;
    pngTplSel.addEventListener('change', (e) => {
      const next = e.target.value;
      if (EN_PNG_TEMPLATES[next]) {
        enState.pngTemplate = next;
        enSavePngTemplate(next);
      }
    });
  }
  document.getElementById('enCopyPngBtn')?.addEventListener('click', (e) => enCopyBroadcastPng(e.currentTarget));
  document.getElementById('enExportPngBtn')?.addEventListener('click', (e) => enDownloadBroadcastPng(e.currentTarget));
  document.getElementById('enTvModeBtn')?.addEventListener('click', enToggleTvMode);
  document.getElementById('enTvExitBarBtn')?.addEventListener('click', () => enSetTvMode(false));

  if (!enGlobalTvListenersBound && typeof document !== 'undefined') {
    enGlobalTvListenersBound = true;
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && enNativeFullscreenActive && enState.tvMode) {
        enNativeFullscreenActive = false;
        enSetTvMode(false);
      } else if (!document.fullscreenElement) {
        enNativeFullscreenActive = false;
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && enState.tvMode) {
        e.preventDefault();
        enSetTvMode(false);
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
        const viewEl = document.getElementById('electionNightView');
        if (!viewEl || viewEl.classList.contains('hidden') || enState.showSetupModal || !enState.configured) return;
        e.preventDefault();
        enToggleTvMode();
        return;
      }
      if ((e.key === 's' || e.key === 'S' || e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
        const viewEl = document.getElementById('electionNightView');
        if (!viewEl || viewEl.classList.contains('hidden') || enState.showSetupModal || !enState.configured) return;
        e.preventDefault();
        enSetEffectMode(enState.effectMode === 'sound' ? 'notify' : 'sound');
      }
    });
  }
}

/* ---------- Görünüm Çizicileri ---------- */

function renderSetupSectionOnly() {
  const hasCbCands = Array.isArray(state.presCandidates) && state.presCandidates.length > 0;
  document.getElementById('enSetupCbWarning')?.classList.toggle('hidden', hasCbCands);
  if (!hasCbCands && enState.mode !== 'parliament') {
    enState.mode = 'parliament';
  }

  document.querySelectorAll('.en-setup-mode-btn').forEach((btn) => {
    const m = btn.getAttribute('data-en-setup-mode');
    const disabled = !hasCbCands && m !== 'parliament';
    btn.disabled = disabled;
    const active = enState.mode === m;
    btn.className = `en-setup-mode-btn w-full text-left px-3 py-2.5 rounded-lg font-bold border transition ${
      disabled
        ? 'opacity-45 cursor-not-allowed bg-slate-900 border-slate-800 text-slate-500'
        : active
          ? 'bg-rose-600/20 border-rose-500 text-white'
          : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  document.querySelectorAll('.en-dur-btn').forEach((btn) => {
    const active = Number(btn.getAttribute('data-en-dur')) === Number(enState.durationSec);
    btn.className = `en-dur-btn px-2.5 py-2 rounded-lg font-bold border transition ${
      active ? 'bg-sky-600/25 border-sky-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  document.querySelectorAll('.en-setup-upd-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-upd') === enState.updateMode;
    btn.className = `en-setup-upd-btn px-2.5 py-2 rounded-lg font-bold border transition ${
      active ? 'bg-sky-600/25 border-sky-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  const stepConfigWrap = document.getElementById('enSetupStepConfigWrap');
  if (stepConfigWrap) {
    stepConfigWrap.classList.toggle('hidden', enState.updateMode !== 'stepped');
  }
  const isStepPct = enState.stepUnit === 'percent';
  const activeStepVal = isStepPct ? enState.stepPct : enState.stepSec;
  const presets = isStepPct ? [1, 2, 5, 10] : [1, 2, 5, 10];
  document.querySelectorAll('.en-setup-step-unit-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-step-unit') === enState.stepUnit;
    btn.className = `en-setup-step-unit-btn px-2 py-0.5 rounded font-bold transition ${
      active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
    }`;
  });
  document.querySelectorAll('.en-setup-step-preset-btn').forEach((btn) => {
    const slot = Number(btn.getAttribute('data-en-step-slot'));
    const val = presets[slot] || 1;
    btn.setAttribute('data-en-step-val', String(val));
    btn.textContent = isStepPct ? `%${val}` : `${val} sn`;
    const active = Math.abs(val - activeStepVal) < 1e-6;
    btn.className = `en-setup-step-preset-btn px-1.5 py-1.5 rounded-lg font-bold border transition ${
      active ? 'bg-sky-600/25 border-sky-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  const setupStepInp = document.getElementById('enSetupStepCustomInput');
  const setupStepUnit = document.getElementById('enSetupStepCustomUnit');
  if (setupStepInp) {
    setupStepInp.min = '0.5';
    setupStepInp.max = isStepPct ? '50' : '600';
    setupStepInp.step = '0.5';
    if (typeof document === 'undefined' || document.activeElement !== setupStepInp) {
      setupStepInp.value = String(activeStepVal);
    }
  }
  if (setupStepUnit) {
    setupStepUnit.textContent = isStepPct ? '%' : 'sn';
  }

  const updDescEl = document.getElementById('enSetupUpdDesc');
  if (updDescEl) {
    updDescEl.textContent = enState.updateMode === 'continuous'
      ? 'Her saniye her an kesintisiz, akıcı veri girişiyle sandık ve oy oranları sürekli güncellenir.'
      : isStepPct
        ? `Açılan sandık oranı her %${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)} arttığında sonuçlar ve haritalar toplu güncellenir.`
        : `Yayın boyunca her ${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)} sn'de bir yeni sandık verisi paketi ekrana yansıtılır.`;
  }

  document.querySelectorAll('.en-seat-sys-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-seat-sys') === enState.seatSystem;
    btn.className = `en-seat-sys-btn px-3 py-2 rounded-lg font-bold border transition ${
      active ? 'bg-indigo-600/25 border-indigo-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  const candCount = Array.isArray(state.presCandidates) ? state.presCandidates.length : 0;
  const showRoundWrap = hasCbCands && enState.mode !== 'parliament';
  document.getElementById('enSetupCbRoundWrap')?.classList.toggle('hidden', !showRoundWrap);
  if (enState.mode === 'parliament' || candCount < 2) {
    enState.setupCbRound = 1;
  }
  document.querySelectorAll('.en-setup-round-btn').forEach((btn) => {
    const r = Number(btn.getAttribute('data-en-setup-round')) === 2 ? 2 : 1;
    const disabled = r === 2 && candCount < 2;
    btn.disabled = disabled;
    const active = (enState.mode !== 'parliament' ? enState.setupCbRound : 1) === r;
    btn.className = `en-setup-round-btn px-2.5 py-2 rounded-lg font-bold border transition ${
      disabled
        ? 'opacity-45 cursor-not-allowed bg-slate-900 border-slate-800 text-slate-500'
        : active
          ? 'bg-violet-600/25 border-violet-400 text-white'
          : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  const isPresOnly = enState.mode === 'presidential';
  document.getElementById('enSetupSeatSysWrap')?.classList.toggle('hidden', isPresOnly);

  const cancelBtn = document.getElementById('enCancelSetupBtn');
  if (cancelBtn) cancelBtn.classList.toggle('hidden', !enState.configured || !enState.broadcast);

  const startStr = enMinutesToTimeStr(enState.startTimeMin);
  const endStr = enMinutesToTimeStr(enState.endTimeMin);
  const clockSpanMin = enGetClockSpanMin(enState.startTimeMin, enState.endTimeMin);
  const clockSpanLbl = enFormatClockSpanLabel(clockSpanMin);
  const crossesMidnight = enState.endTimeMin <= enState.startTimeMin;

  document.querySelectorAll('.en-setup-start-time-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-start') === startStr;
    btn.className = `en-setup-start-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition ${
      active ? 'bg-sky-600/25 border-sky-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  const setupStartInp = document.getElementById('enSetupStartTimeInput');
  if (setupStartInp && (typeof document === 'undefined' || document.activeElement !== setupStartInp)) {
    setupStartInp.value = startStr;
  }

  document.querySelectorAll('.en-setup-end-time-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-end') === endStr;
    btn.className = `en-setup-end-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition ${
      active ? 'bg-sky-600/25 border-sky-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  const setupEndInp = document.getElementById('enSetupEndTimeInput');
  if (setupEndInp && (typeof document === 'undefined' || document.activeElement !== setupEndInp)) {
    setupEndInp.value = endStr;
  }

  const clockSpanBadge = document.getElementById('enSetupClockSpanBadge');
  if (clockSpanBadge) {
    clockSpanBadge.textContent = `${startStr} → ${endStr}${crossesMidnight ? ' (+1 gün)' : ''} · ${clockSpanLbl}`;
  }

  // Seçim Yasağı kontrolleri
  const banToggleEl = document.getElementById('enSetupBanToggle');
  if (banToggleEl) banToggleEl.checked = Boolean(enState.banEnabled);
  const projToggleEl = document.getElementById('enSetupProjToggle');
  if (projToggleEl) projToggleEl.checked = Boolean(enState.projEnabled);
  const projBadgeEl = document.getElementById('enSetupProjStatusBadge');
  if (projBadgeEl) {
    if (enState.projEnabled) {
      projBadgeEl.textContent = 'Açık';
      projBadgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40';
    } else {
      projBadgeEl.textContent = 'Kapalı';
      projBadgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700';
    }
  }
  enSyncEffectModeControls();
  const banMode = enState.banMode === 'time' || enState.banMode === 'pct' ? enState.banMode : 'either';
  const banTimeStr = enMinutesToTimeStr(enState.banTimeMin);
  const banPctVal = Math.max(1, Math.min(100, Math.round(Number(enState.banPct) || 10)));
  const banBadge = document.getElementById('enSetupBanStatusBadge');
  if (banBadge) {
    if (!enState.banEnabled) {
      banBadge.textContent = 'Kapalı';
      banBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700';
    } else {
      banBadge.textContent = banMode === 'time'
        ? `Saat ${banTimeStr}`
        : banMode === 'pct'
          ? `%${banPctVal} Oy`
          : `Saat ${banTimeStr} veya %${banPctVal}`;
      banBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40';
    }
  }
  const banConfigWrap = document.getElementById('enSetupBanConfigWrap');
  if (banConfigWrap) banConfigWrap.classList.toggle('hidden', !enState.banEnabled);
  document.querySelectorAll('.en-setup-ban-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-ban-mode') === banMode;
    btn.className = `en-setup-ban-mode-btn px-2 py-1.5 rounded-lg font-bold border transition ${
      active ? 'bg-amber-500/25 border-amber-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  document.getElementById('enSetupBanTimeRow')?.classList.toggle('hidden', banMode === 'pct');
  document.getElementById('enSetupBanPctRow')?.classList.toggle('hidden', banMode === 'time');
  document.querySelectorAll('.en-setup-ban-time-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-ban-time') === banTimeStr;
    btn.className = `en-setup-ban-time-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition ${
      active ? 'bg-amber-500/25 border-amber-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  const banTimeInp = document.getElementById('enSetupBanTimeInput');
  if (banTimeInp && (typeof document === 'undefined' || document.activeElement !== banTimeInp)) {
    banTimeInp.value = banTimeStr;
  }
  document.querySelectorAll('.en-setup-ban-pct-btn').forEach((btn) => {
    const active = Number(btn.getAttribute('data-en-ban-pct')) === banPctVal;
    btn.className = `en-setup-ban-pct-btn px-1.5 py-1 rounded text-[10.5px] font-mono font-bold border transition ${
      active ? 'bg-amber-500/25 border-amber-400 text-white' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });
  const banPctInp = document.getElementById('enSetupBanPctInput');
  if (banPctInp && (typeof document === 'undefined' || document.activeElement !== banPctInp)) {
    banPctInp.value = String(banPctVal);
  }
  const banDescEl = document.getElementById('enSetupBanDesc');
  if (banDescEl) {
    banDescEl.textContent = banMode === 'time'
      ? `Yayın saati ${banTimeStr} olana kadar sonuçlar (skor, harita, tablo ve grafikler) gizli kalır.`
      : banMode === 'pct'
        ? `Ülke genelinde oyların %${banPctVal}'i girilene kadar sonuçlar gizli kalır.`
        : `Saat ${banTimeStr} olana veya oyların %${banPctVal}'i girilene kadar (hangisi önce gerçekleşirse) sonuçlar gizli kalır.`;
  }

  renderSetupBiasPanel();
  enRenderRegionalControls('enSetupRegionalContent');

  const summaryEl = document.getElementById('enSetupSummary');
  if (summaryEl) {
    const activeCount = typeof getActiveParties === 'function' ? getActiveParties().length : PARTIES.length;
    const allCount = (state.alliances || []).length;
    const cbCount = candCount;
    const thrLabel = state.thresholdEnabled ? `%${enFmtPct(typeof getThresholdPct === 'function' ? getThresholdPct() : 7, 1)} Baraj` : 'Barajsız';
    const lines = [];
    if (enState.mode !== 'presidential') {
      lines.push(`<div>• Aktif Parti: <strong class="text-white">${activeCount}</strong> · İttifak: <strong class="text-white">${allCount}</strong> · ${thrLabel}</div>`);
    }
    if (enState.mode !== 'parliament') {
      const roundLbl = enState.setupCbRound === 2 ? '2. Tur (İlk 2 Aday)' : '1. Tur';
      lines.push(`<div>• CB Adayı: <strong class="text-white">${cbCount}</strong> · Tur: <strong class="text-white">${roundLbl}</strong></div>`);
    }
    const modeDetail = enState.updateMode === 'continuous'
      ? 'Sürekli'
      : `Parçalı (${isStepPct ? `Her %${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)}` : `Her ${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)} sn`})`;
    lines.push(`<div>• Yayın Saati: <strong class="text-white">${startStr} → ${endStr}</strong> (${clockSpanLbl})</div>`);
    lines.push(`<div>• Süre: <strong class="text-white">${enFormatDuration(enState.durationSec)}</strong> · Mod: <strong class="text-white">${modeDetail}</strong></div>`);
    if (enState.banEnabled) {
      const banSummaryTxt = banMode === 'time'
        ? `Saat ${banTimeStr}'a kadar`
        : banMode === 'pct'
          ? `%${banPctVal} oy girilene kadar`
          : `Saat ${banTimeStr} veya %${banPctVal} oya kadar`;
      lines.push(`<div>• Seçim Yasağı: <strong class="text-amber-300">${enEscapeHtml(banSummaryTxt)}</strong></div>`);
    }
    lines.push(`<div>• Final Projeksiyon: <strong class="${enState.projEnabled ? 'text-sky-300' : 'text-slate-400'}">${enState.projEnabled ? 'Açık (Açılır/Kapanır)' : 'Kapalı'}</strong></div>`);

    const orderTags = [];
    const earlyTags = [];
    const activePartiesList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
    for (const p of activePartiesList) {
      const ov = Math.round(Number(enState.mvBiasById[p.id]) || 0);
      if (ov !== 0) orderTags.push(`${p.short} (${ov > 0 ? '+' : ''}${ov})`);
      const ev = Math.round(Number(enState.mvEarlyBiasById[p.id]) || 0);
      if (ev !== 0) earlyTags.push(`${p.short} (${ev > 0 ? '+' : ''}${ev})`);
    }
    if (orderTags.length > 0) {
      lines.push(`<div>• İlçe Açılış Önceliği (Meclis Bazlı): <strong class="text-sky-300">${enEscapeHtml(orderTags.join(', '))}</strong></div>`);
    }
    if (earlyTags.length > 0) {
      lines.push(`<div>• İlçe İçi İlk Oy Yönü (Meclis Bazlı): <strong class="text-amber-300">${enEscapeHtml(earlyTags.join(', '))}</strong></div>`);
    }

    const waveTags = [];
    const shockTags = [];
    const shockPartyShort = activePartiesList.find((p) => p.id === enState.regionalShockPartyId)?.short || enState.regionalShockPartyId || 'CHP';
    for (const r of EN_GEO_REGIONS) {
      const wv = Math.round(Number(enState.regionalWaveByRegion[r.id]) || 0);
      if (wv !== 0) waveTags.push(`${r.short} (${wv > 0 ? '+' : ''}${wv})`);
      const sv = Math.round((Number(enState.regionalShockByRegion[r.id]) || 0) * 10) / 10;
      if (Math.abs(sv) >= 0.05) shockTags.push(`${r.short} (${sv > 0 ? '+' : ''}${enFmtPct(sv, 1)}p)`);
    }
    if (waveTags.length > 0) {
      lines.push(`<div>• Bölge Sandık Dalgası: <strong class="text-sky-300">${enEscapeHtml(waveTags.join(', '))}</strong></div>`);
    }
    if (shockTags.length > 0) {
      lines.push(`<div>• Bölge Oy Şoku (${enEscapeHtml(shockPartyShort)}): <strong class="text-emerald-300">${enEscapeHtml(shockTags.join(', '))}</strong></div>`);
    }
    summaryEl.innerHTML = lines.join('');
  }
}

function enApplyBiasFieldVisual(cardEl, field, val) {
  const n = Math.max(-100, Math.min(100, Math.round(Number(val) || 0)));
  const isAdv = n > 0;
  const isDis = n < 0;
  const numEl = cardEl.querySelector(`input[data-en-bias-num][data-en-bias-field="${field}"]`);
  if (numEl) {
    if (typeof document === 'undefined' || document.activeElement !== numEl) {
      numEl.value = String(n);
    }
    numEl.className = `w-11 px-1 py-0.5 rounded text-[10.5px] font-extrabold text-center tabular-nums bg-slate-950 border focus:outline-none ${
      isAdv
        ? 'border-emerald-500/50 text-emerald-300'
        : isDis
          ? 'border-rose-500/50 text-rose-300'
          : 'border-slate-700 text-slate-300'
    }`;
  }
  const rangeEl = cardEl.querySelector(`input[data-en-bias-range][data-en-bias-field="${field}"]`);
  if (rangeEl) {
    if (typeof document === 'undefined' || document.activeElement !== rangeEl) {
      rangeEl.value = String(n);
    }
    rangeEl.style.accentColor = isAdv ? '#10b981' : isDis ? '#f43f5e' : '#64748b';
  }
}

function enApplyBiasCardVisual(cardEl, orderVal, earlyVal) {
  if (!cardEl) return;
  const o = Math.max(-100, Math.min(100, Math.round(Number(orderVal) || 0)));
  const e = Math.max(-100, Math.min(100, Math.round(Number(earlyVal) || 0)));
  const hasAny = o !== 0 || e !== 0;
  const hasAdv = o > 0 || e > 0;
  const hasDis = o < 0 || e < 0;

  cardEl.className = `rounded-xl p-2.5 border transition space-y-2 ${
    hasAdv && !hasDis
      ? 'bg-emerald-950/30 border-emerald-500/50'
      : hasDis && !hasAdv
        ? 'bg-rose-950/30 border-rose-500/50'
        : hasAny
          ? 'bg-sky-950/25 border-sky-500/50'
          : 'bg-slate-900/75 border-slate-800'
  }`;

  const badgeBtn = cardEl.querySelector('[data-en-bias-badge]');
  if (badgeBtn) {
    badgeBtn.textContent = !hasAny
      ? 'Nötr'
      : hasAdv && !hasDis
        ? 'Avantajlı'
        : hasDis && !hasAdv
          ? 'Dezavantajlı'
          : 'Karma';
    badgeBtn.className = `px-1.5 py-0.5 rounded text-[10px] font-extrabold border transition ${
      !hasAny
        ? 'bg-slate-800 text-slate-400 border-slate-700 cursor-default'
        : hasAdv && !hasDis
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30 cursor-pointer'
          : hasDis && !hasAdv
            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30 cursor-pointer'
            : 'bg-sky-500/20 text-sky-300 border-sky-500/40 hover:bg-sky-500/30 cursor-pointer'
    }`;
  }

  enApplyBiasFieldVisual(cardEl, 'order', o);
  enApplyBiasFieldVisual(cardEl, 'early', e);
}

function renderSetupBiasPanel() {
  const contentEl = document.getElementById('enSetupBiasContent');
  const badgeEl = document.getElementById('enSetupBiasBadge');
  const resetBtn = document.getElementById('enSetupBiasResetBtn');
  if (!contentEl) return;

  const parties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).filter((p) => p.id !== 'diger');
  const nextSig = `mv2:${parties.map((p) => p.id).join(',')}`;

  if (contentEl.getAttribute('data-bias-sig') !== nextSig) {
    contentEl.setAttribute('data-bias-sig', nextSig);
    const buildFieldRow = (item, field, label, hint) => `
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-1 text-[10.5px]">
          <span class="text-slate-300 font-semibold" title="${enEscapeHtml(hint)}">${enEscapeHtml(label)}</span>
          <input type="number" data-en-bias-num="1" data-en-bias-field="${field}" data-en-bias-id="${enEscapeHtml(item.id)}" min="-100" max="100" step="1" value="0" class="w-11 px-1 py-0.5 rounded text-[10.5px] font-extrabold text-center tabular-nums bg-slate-950 border border-slate-700 text-slate-300 focus:outline-none" aria-label="${enEscapeHtml(item.short)} ${enEscapeHtml(label)}" />
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" data-en-bias-field="${field}" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="dec" title="-5 azalt" class="w-5 h-5 rounded bg-slate-800 hover:bg-rose-600/30 border border-slate-700 hover:border-rose-500/60 text-[11px] font-extrabold text-slate-200 transition shrink-0" aria-label="${enEscapeHtml(label)} 5 azalt">−</button>
          <input type="range" data-en-bias-range="1" data-en-bias-field="${field}" data-en-bias-id="${enEscapeHtml(item.id)}" min="-100" max="100" step="1" value="0" class="w-full h-1.5 cursor-pointer bg-slate-800 rounded-lg" aria-label="${enEscapeHtml(item.short)} ${enEscapeHtml(label)} kaydırıcısı" />
          <button type="button" data-en-bias-field="${field}" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="inc" title="+5 artır" class="w-5 h-5 rounded bg-slate-800 hover:bg-emerald-600/30 border border-slate-700 hover:border-emerald-500/60 text-[11px] font-extrabold text-slate-200 transition shrink-0" aria-label="${enEscapeHtml(label)} 5 artır">+</button>
        </div>
      </div>
    `;

    const buildCard = (item) => {
      const color = item.color || '#94a3b8';
      return `
        <div data-en-bias-card="${enEscapeHtml(item.id)}" class="rounded-xl p-2.5 border bg-slate-900/75 border-slate-800 transition space-y-2">
          <div class="flex items-center justify-between gap-1.5 border-b border-slate-800/80 pb-1.5">
            <span class="flex items-center gap-1.5 min-w-0 text-xs font-extrabold text-white">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${color}"></span>
              <span class="truncate">${enEscapeHtml(item.short)}</span>
            </span>
            <button type="button" data-en-bias-badge="1" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="reset" title="Bu partinin tüm katsayılarını sıfırlamak için tıklayın" class="px-1.5 py-0.5 rounded text-[10px] font-extrabold border bg-slate-800 text-slate-400 border-slate-700 shrink-0">
              Nötr
            </button>
          </div>
          ${buildFieldRow(item, 'order', 'İlçe Açılış Sırası', 'Partinin güçlü olduğu ilçelerin veri giriş sırasını öne/arkaya alır')}
          ${buildFieldRow(item, 'early', 'İlçe İçi İlk Oy', 'Her ilçede ilk açılan sandık dilimlerinin bu parti lehine/aleyhine başlamasını sağlar')}
        </div>
      `;
    };

    contentEl.innerHTML = parties.length > 0
      ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">${parties.map(buildCard).join('')}</div>`
      : '<div class="text-xs text-slate-400">Aktif parti bulunamadı.</div>';
  }

  const cardByKey = new Map();
  contentEl.querySelectorAll('[data-en-bias-card]').forEach((el) => {
    cardByKey.set(el.getAttribute('data-en-bias-card'), el);
  });

  let orderActive = 0;
  let earlyActive = 0;
  for (const p of parties) {
    const ov = Math.max(-100, Math.min(100, Math.round(Number(enState.mvBiasById[p.id]) || 0)));
    const ev = Math.max(-100, Math.min(100, Math.round(Number(enState.mvEarlyBiasById[p.id]) || 0)));
    if (ov !== 0) orderActive++;
    if (ev !== 0) earlyActive++;
    enApplyBiasCardVisual(cardByKey.get(p.id), ov, ev);
  }

  const totalActive = orderActive + earlyActive;
  if (resetBtn) resetBtn.disabled = totalActive === 0;
  if (badgeEl) {
    if (totalActive === 0) {
      badgeEl.textContent = 'Nötr (Dengeli Akış)';
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700';
    } else {
      const parts = [];
      if (orderActive > 0) parts.push(`${orderActive} İlçe Sırası`);
      if (earlyActive > 0) parts.push(`${earlyActive} İlk Oy Yönü`);
      badgeEl.textContent = parts.join(' · ');
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40';
    }
  }
}

function enGetRegionalActiveSummary() {
  let waveCount = 0;
  let shockCount = 0;
  for (const r of EN_GEO_REGIONS) {
    if (Math.abs(Number(enState.regionalWaveByRegion[r.id]) || 0) >= 0.5) waveCount++;
    if (Math.abs(Number(enState.regionalShockByRegion[r.id]) || 0) >= 0.05) shockCount++;
  }
  return { waveCount, shockCount, total: waveCount + shockCount };
}

function enMatchesPreset(preset) {
  for (const r of EN_GEO_REGIONS) {
    const pw = Math.round(Number(preset.waves?.[r.id]) || 0);
    const cw = Math.round(Number(enState.regionalWaveByRegion[r.id]) || 0);
    if (pw !== cw) return false;
    const ps = Math.round((Number(preset.shocks?.[r.id]) || 0) * 10) / 10;
    const cs = Math.round((Number(enState.regionalShockByRegion[r.id]) || 0) * 10) / 10;
    if (Math.abs(ps - cs) >= 0.05) return false;
  }
  return true;
}

function enSyncRegionalControlsVisual(containerEl) {
  if (!containerEl) return;
  const waveMap = enState.regionalWaveByRegion || {};
  const shockMap = enState.regionalShockByRegion || {};

  const activeParties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).filter((p) => p.id !== 'diger');
  let shockPid = enState.regionalShockPartyId;
  if (activeParties.length > 0 && !activeParties.some((p) => p.id === enState.regionalShockPartyId)) {
    enState.regionalShockPartyId = activeParties[0].id;
    shockPid = enState.regionalShockPartyId;
  }
  const partySel = containerEl.querySelector('select[data-en-reg-party]');
  if (partySel && shockPid && partySel.value !== shockPid) {
    partySel.value = shockPid;
  }
  const partyShort = activeParties.find((p) => p.id === shockPid)?.short || shockPid || 'CHP';

  containerEl.querySelectorAll('button[data-en-reg-preset]').forEach((btn) => {
    const pid = btn.getAttribute('data-en-reg-preset');
    const preset = EN_REGIONAL_PRESETS.find((x) => x.id === pid);
    const active = preset ? enMatchesPreset(preset) : false;
    btn.className = `px-2 py-1 rounded-lg text-[10.5px] font-bold border transition ${
      active
        ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
    }`;
  });

  let waveCount = 0;
  let shockCount = 0;
  containerEl.querySelectorAll('[data-en-reg-card]').forEach((cardEl) => {
    const rid = cardEl.getAttribute('data-en-reg-card');
    const wv = Math.max(-100, Math.min(100, Math.round(Number(waveMap[rid]) || 0)));
    const sv = Math.max(-15, Math.min(15, Math.round((Number(shockMap[rid]) || 0) * 10) / 10));
    const hasW = Math.abs(wv) >= 1;
    const hasS = Math.abs(sv) >= 0.05;
    if (hasW) waveCount++;
    if (hasS) shockCount++;
    const hasAny = hasW || hasS;

    cardEl.className = `rounded-xl p-2.5 border transition space-y-2 ${
      hasS && sv > 0
        ? 'bg-emerald-950/25 border-emerald-500/45'
        : hasS && sv < 0
          ? 'bg-rose-950/25 border-rose-500/45'
          : hasW
            ? 'bg-sky-950/25 border-sky-500/45'
            : 'bg-slate-900/75 border-slate-800'
    }`;

    const badgeBtn = cardEl.querySelector('[data-en-reg-badge]');
    if (badgeBtn) {
      if (!hasAny) {
        badgeBtn.textContent = 'Nötr';
        badgeBtn.className = 'px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border bg-slate-800 text-slate-400 border-slate-700 cursor-default';
      } else {
        const bParts = [];
        if (hasW) bParts.push(`${wv > 0 ? '+' : ''}${wv}D`);
        if (hasS) bParts.push(`${sv > 0 ? '+' : ''}${enFmtPct(sv, 1)}p`);
        badgeBtn.textContent = bParts.join(' · ');
        badgeBtn.className = 'px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30 cursor-pointer';
      }
    }

    const shockLbl = cardEl.querySelector('[data-en-reg-shock-party]');
    if (shockLbl) shockLbl.textContent = `${partyShort} Şok`;

    const wValEl = cardEl.querySelector('[data-en-reg-val="wave"]');
    if (wValEl) {
      wValEl.textContent = wv === 0 ? '0' : `${wv > 0 ? '+' : ''}${wv}`;
      wValEl.className = `text-[10.5px] font-extrabold tabular-nums ${wv > 0 ? 'text-sky-300' : wv < 0 ? 'text-amber-300' : 'text-slate-400'}`;
    }
    const sValEl = cardEl.querySelector('[data-en-reg-val="shock"]');
    if (sValEl) {
      sValEl.textContent = Math.abs(sv) < 0.05 ? '0,0p' : `${sv > 0 ? '+' : ''}${enFmtPct(sv, 1)}p`;
      sValEl.className = `text-[10.5px] font-extrabold tabular-nums ${sv > 0.05 ? 'text-emerald-300' : sv < -0.05 ? 'text-rose-300' : 'text-slate-400'}`;
    }

    const wRange = cardEl.querySelector('input[data-en-reg-range][data-en-reg-field="wave"]');
    if (wRange && (typeof document === 'undefined' || document.activeElement !== wRange)) {
      wRange.value = String(wv);
    }
    const sRange = cardEl.querySelector('input[data-en-reg-range][data-en-reg-field="shock"]');
    if (sRange && (typeof document === 'undefined' || document.activeElement !== sRange)) {
      sRange.value = String(sv);
    }
  });

  const total = waveCount + shockCount;
  const badgeEl = document.getElementById('enSetupRegBadge');
  const resetBtn = document.getElementById('enSetupRegResetBtn');
  if (resetBtn) resetBtn.disabled = total === 0;
  if (badgeEl) {
    if (total === 0) {
      badgeEl.textContent = 'Nötr (Dengeli)';
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700';
    } else {
      const bParts = [];
      if (waveCount > 0) bParts.push(`${waveCount} Bölge Dalga`);
      if (shockCount > 0) bParts.push(`${shockCount} Bölge Şok (${partyShort})`);
      badgeEl.textContent = bParts.join(' · ');
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
    }
  }
}

function enRenderRegionalControls(containerId) {
  const containerEl = document.getElementById(containerId);
  if (!containerEl) return;

  const parties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).filter((p) => p.id !== 'diger');
  const regMeta = enGetGeoRegionMeta();
  const sig = `reg2:edit:${parties.map((p) => p.id).join(',')}`;

  if (containerEl.getAttribute('data-reg-sig') !== sig) {
    containerEl.setAttribute('data-reg-sig', sig);
    const partyOpts = parties.map((p) => `<option value="${enEscapeHtml(p.id)}">${enEscapeHtml(p.short)}</option>`).join('');
    const presetBtns = EN_REGIONAL_PRESETS.map((pr) =>
      `<button type="button" data-en-reg-preset="${enEscapeHtml(pr.id)}" title="${enEscapeHtml(pr.desc)}" class="px-2 py-1 rounded-lg text-[10.5px] font-bold border bg-slate-900 border-slate-700 text-slate-300 transition">${enEscapeHtml(pr.label)}</button>`
    ).join('');

    const cardsHtml = EN_GEO_REGIONS.map((r) => {
      const m = regMeta[r.id] || { provCount: 0, distCount: 0, mvTotalSeats: 0 };
      const rIdEsc = enEscapeHtml(r.id);
      return `
        <div data-en-reg-card="${rIdEsc}" class="rounded-xl p-2.5 border bg-slate-900/75 border-slate-800 transition space-y-2">
          <div class="flex items-start justify-between gap-1 border-b border-slate-800/80 pb-1.5">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 text-[11.5px] font-extrabold text-white">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span>
                <span class="truncate">${enEscapeHtml(r.short)}</span>
              </div>
              <div class="text-[9.5px] text-slate-400 tabular-nums">${m.provCount} il · ${m.distCount} ilçe · ${m.mvTotalSeats} MV</div>
            </div>
            <button type="button" data-en-reg-badge="1" data-en-reg-id="${rIdEsc}" data-en-reg-action="reset" title="Bu bölgeyi sıfırla" class="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border bg-slate-800 text-slate-400 border-slate-700 shrink-0">Nötr</button>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10px]">
              <span class="text-slate-300 font-semibold" title="Bölgenin sandık açılış sırası ve hızı (-100..+100)">Sandık Dalgası</span>
              <span data-en-reg-val="wave" class="text-[10.5px] font-extrabold text-slate-400 tabular-nums">0</span>
            </div>
            <div class="flex items-center gap-1">
              <button type="button" data-en-reg-id="${rIdEsc}" data-en-reg-field="wave" data-en-reg-action="dec" class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-extrabold text-slate-200 transition shrink-0">−</button>
              <input type="range" data-en-reg-range="1" data-en-reg-field="wave" data-en-reg-id="${rIdEsc}" min="-100" max="100" step="5" value="0" class="w-full h-1.5 cursor-pointer bg-slate-800 rounded-lg accent-sky-400" aria-label="${rIdEsc} sandık dalgası" />
              <button type="button" data-en-reg-id="${rIdEsc}" data-en-reg-field="wave" data-en-reg-action="inc" class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-extrabold text-slate-200 transition shrink-0">+</button>
            </div>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10px]">
              <span data-en-reg-shock-party="1" class="text-slate-300 font-semibold" title="Hedef partinin bu bölgedeki oy değişimi (-15..+15 puan)">Oy Şoku</span>
              <span data-en-reg-val="shock" class="text-[10.5px] font-extrabold text-slate-400 tabular-nums">0,0p</span>
            </div>
            <div class="flex items-center gap-1">
              <button type="button" data-en-reg-id="${rIdEsc}" data-en-reg-field="shock" data-en-reg-action="dec" class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-extrabold text-slate-200 transition shrink-0">−</button>
              <input type="range" data-en-reg-range="1" data-en-reg-field="shock" data-en-reg-id="${rIdEsc}" min="-15" max="15" step="0.5" value="0" class="w-full h-1.5 cursor-pointer bg-slate-800 rounded-lg accent-emerald-400" aria-label="${rIdEsc} oy şoku" />
              <button type="button" data-en-reg-id="${rIdEsc}" data-en-reg-field="shock" data-en-reg-action="inc" class="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-extrabold text-slate-200 transition shrink-0">+</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    containerEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[10px] font-bold text-slate-400">Hazır Senaryolar:</span>
          ${presetBtns}
        </div>
        <label class="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
          <span class="font-semibold text-slate-400">Şok Hedef Partisi:</span>
          <select data-en-reg-party="1" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white font-bold text-[11px]">
            ${partyOpts}
          </select>
        </label>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2">${cardsHtml}</div>
    `;
  }

  enSyncRegionalControlsVisual(containerEl);
}

function enBindRegionalControlsContainer(containerId) {
  const el = document.getElementById(containerId);
  if (!el || el.__enRegBound) return;
  el.__enRegBound = true;

  const commitChange = () => {
    const setupEl = document.getElementById('enSetupRegionalContent');
    if (setupEl) enSyncRegionalControlsVisual(setupEl);
    renderSetupSectionOnly();
  };

  el.addEventListener('click', (e) => {
    const presetBtn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-en-reg-preset]') : null;
    if (presetBtn) {
      const pid = presetBtn.getAttribute('data-en-reg-preset');
      const preset = EN_REGIONAL_PRESETS.find((x) => x.id === pid);
      if (preset) {
        enState.regionalWaveByRegion = { ...(preset.waves || {}) };
        enState.regionalShockByRegion = { ...(preset.shocks || {}) };
        commitChange();
      }
      return;
    }

    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-en-reg-id]') : null;
    if (!btn) return;
    const rid = btn.getAttribute('data-en-reg-id');
    const action = btn.getAttribute('data-en-reg-action');
    const field = btn.getAttribute('data-en-reg-field');
    if (!rid) return;

    if (action === 'reset') {
      delete enState.regionalWaveByRegion[rid];
      delete enState.regionalShockByRegion[rid];
      commitChange();
      return;
    }
    if (field === 'wave') {
      const cur = Number(enState.regionalWaveByRegion[rid]) || 0;
      const next = Math.max(-100, Math.min(100, Math.round(cur + (action === 'inc' ? 10 : -10))));
      if (next === 0) delete enState.regionalWaveByRegion[rid];
      else enState.regionalWaveByRegion[rid] = next;
      commitChange();
    } else if (field === 'shock') {
      const cur = Number(enState.regionalShockByRegion[rid]) || 0;
      const next = Math.max(-15, Math.min(15, Math.round((cur + (action === 'inc' ? 1 : -1)) * 10) / 10));
      if (Math.abs(next) < 0.05) delete enState.regionalShockByRegion[rid];
      else enState.regionalShockByRegion[rid] = next;
      commitChange();
    }
  });

  el.addEventListener('input', (e) => {
    const target = e.target;
    if (!target || !target.matches || !target.matches('input[data-en-reg-range]')) return;
    const rid = target.getAttribute('data-en-reg-id');
    const field = target.getAttribute('data-en-reg-field');
    if (!rid) return;
    if (field === 'wave') {
      const v = Math.max(-100, Math.min(100, Math.round(Number(target.value) || 0)));
      if (v === 0) delete enState.regionalWaveByRegion[rid];
      else enState.regionalWaveByRegion[rid] = v;
      commitChange();
    } else if (field === 'shock') {
      const v = Math.max(-15, Math.min(15, Math.round((Number(target.value) || 0) * 10) / 10));
      if (Math.abs(v) < 0.05) delete enState.regionalShockByRegion[rid];
      else enState.regionalShockByRegion[rid] = v;
      commitChange();
    }
  });

  el.addEventListener('change', (e) => {
    const target = e.target;
    if (!target || !target.matches || !target.matches('select[data-en-reg-party]')) return;
    enState.regionalShockPartyId = target.value || 'chp';
    commitChange();
  });
}

function renderElectionNightView() {
  ensureElectionNightShell();
  const setupEl = document.getElementById('enSetupSection');
  const liveEl = document.getElementById('enLiveSection');
  const changePrompt = document.getElementById('enChangePrompt');

  // Değişiklik kontrolü: mevcut durdurulmuş yayın varken simülasyon sekmesinde değişiklik yapılmış mı?
  if (enState.configured && enState.broadcast && !enState.showSetupModal) {
    const curSig = enGetSourceSignature();
    const changed = curSig !== enState.sourceSignature && curSig !== enState.dismissedChangeSig;
    if (changePrompt) changePrompt.classList.toggle('hidden', !changed);
  } else if (changePrompt) {
    changePrompt.classList.add('hidden');
  }

  if (enState.showSetupModal || !enState.configured || !enState.broadcast) {
    setupEl?.classList.remove('hidden');
    liveEl?.classList.add('hidden');
    renderSetupSectionOnly();
    return;
  }

  setupEl?.classList.add('hidden');
  liveEl?.classList.remove('hidden');
  renderElectionNightFrame();
}

function enUpdateEmbargoMarker(bc, embargo) {
  const marker = document.getElementById('enTimelineEmbargoMarker');
  if (!marker) return;
  const show = Boolean(bc?.banConfig?.enabled && !bc?.banManualLifted && embargo?.liftReachable && embargo.uLift > 1e-5 && embargo.uLift <= 1 + 1e-6);
  marker.classList.toggle('hidden', !show);
  if (show) {
    marker.style.left = `${(Math.min(1, embargo.uLift) * 100).toFixed(3)}%`;
    marker.className = `pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-4 rounded-full border border-slate-950 shadow z-10 ${
      embargo.active ? 'bg-amber-400' : 'bg-emerald-400'
    }`;
  }
}

function enRenderEmbargoCountdownCard(bc, embargo) {
  const banner = document.getElementById('enEmbargoBanner');
  if (!banner) return;

  enUpdateEmbargoMarker(bc, embargo);

  if (!embargo.enabled) {
    banner.classList.add('hidden');
    return;
  }

  if (embargo.active) {
    bc.banLiftedNoticeDismissed = false;
    banner.classList.remove('hidden');
    banner.className = 'en-card p-3.5 sm:p-4 border-amber-500/45 bg-gradient-to-br from-amber-950/40 via-slate-950/90 to-slate-900/95 space-y-3';
    document.getElementById('enEmbargoActiveView')?.classList.remove('hidden');
    document.getElementById('enEmbargoLiftedView')?.classList.add('hidden');

    const pctLabel = enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0);
    const bTitle = document.getElementById('enEmbargoBannerTitle');
    const bDesc = document.getElementById('enEmbargoBannerDesc');
    const stateChip = document.getElementById('enEmbargoStateChip');
    const hasTimeCondition = embargo.mode !== 'pct';

    if (bTitle) bTitle.textContent = 'Seçim Yayın Yasağı Aktif — Sonuçlar Gizleniyor';
    if (bDesc) {
      if (embargo.mode === 'time') {
        bDesc.textContent = `Saat ${embargo.timeStr} olana kadar oy oranları, sandalye dağılımı ve sonuç haritaları gizli kalır (açılan sandık oranı izlenebilir).`;
      } else if (embargo.mode === 'pct') {
        bDesc.textContent = `Ülke genelinde oyların %${pctLabel}'i girilene kadar oy oranları ve sonuçlar gizli kalır (açılan sandık oranı izlenebilir).`;
      } else {
        bDesc.textContent = `Saat ${embargo.timeStr} olana veya oyların %${pctLabel}'i girilene kadar oy oranları ve sonuçlar gizli kalır — hangisi önce gerçekleşirse yasak kalkar.`;
      }
    }
    if (stateChip) {
      stateChip.textContent = enState.isPlaying
        ? (hasTimeCondition ? '⏳ Geri Sayım Sürüyor' : '📡 Veri Eşiği Bekleniyor')
        : '⏸ Duraklatıldı';
      stateChip.className = `px-2 py-0.5 rounded text-[10.5px] font-bold border ${
        enState.isPlaying
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
          : 'bg-slate-800 text-slate-300 border-slate-600'
      }`;
    }

    const jumpBtn = document.getElementById('enEmbargoJumpBtn');
    if (jumpBtn) {
      jumpBtn.disabled = !embargo.liftReachable;
      jumpBtn.classList.toggle('opacity-45', !embargo.liftReachable);
      jumpBtn.classList.toggle('cursor-not-allowed', !embargo.liftReachable);
    }

    const cdBox = document.getElementById('enEmbargoCountdownBox');
    if (cdBox) {
      cdBox.classList.toggle('hidden', !hasTimeCondition);
    }
    if (hasTimeCondition) {
      const cdVal = document.getElementById('enEmbargoCountdownVal');
      const cdSub = document.getElementById('enEmbargoCountdownSub');
      const clkRemain = document.getElementById('enEmbargoClockRemainBadge');
      const earlyNote = document.getElementById('enEmbargoEarlyLiftNote');

      if (cdVal) {
        cdVal.textContent = enFormatClockCountdownHMS(embargo.remainingBroadcastMin);
      }
      if (clkRemain) {
        clkRemain.textContent = `${embargo.clockStr} → ${embargo.timeStr}`;
      }
      if (cdSub) {
        if (embargo.uBanTime > 1 + 1e-6) {
          cdSub.textContent = `Saat ${embargo.timeStr} hedefine yayın içi kalan süre (yayın bitişi sonrası).`;
        } else {
          cdSub.textContent = `Saat ${embargo.timeStr} sınırına kalan seçim yayını içi süre.`;
        }
      }
      if (earlyNote) {
        const showEarly = embargo.mode === 'either';
        earlyNote.classList.toggle('hidden', !showEarly);
        if (showEarly) {
          if (embargo.triggerType === 'pct' && embargo.uBanPct <= 1 + 1e-6) {
            earlyNote.textContent = `⚡ %${pctLabel} oy oranına (~${enFormatClock(embargo.uBanPct)}) daha önce ulaşılırsa yasak daha erken kalkabilir.`;
          } else {
            earlyNote.textContent = `⚡ %${pctLabel} veri oranı koşulu da aktif olduğu için yasak saat ${embargo.timeStr} sınırından daha erken kalkabilir.`;
          }
        }
      }
    }

    document.querySelectorAll('.en-live-ban-mode-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-live-ban-mode') === embargo.mode;
      btn.className = `en-live-ban-mode-btn px-2 py-0.5 rounded font-bold transition ${
        active ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
      }`;
    });
    document.getElementById('enEmbargoLiveTimeAdjust')?.classList.toggle('hidden', embargo.mode === 'pct');
    document.getElementById('enEmbargoLivePctAdjust')?.classList.toggle('hidden', embargo.mode === 'time');
    const timeLbl = document.getElementById('enLiveBanTimeLabel');
    if (timeLbl) timeLbl.textContent = embargo.timeStr;
    const pctLbl = document.getElementById('enLiveBanPctLabel');
    if (pctLbl) pctLbl.textContent = `%${pctLabel}`;

    const hintEl = document.getElementById('enEmbargoTriggerHint');
    if (hintEl) {
      if (embargo.mode === 'either') {
        hintEl.textContent = embargo.triggerType === 'pct' && embargo.uBanPct <= 1 + 1e-6
          ? `Veri oranı (%${pctLabel}) saatten önce dolarsa yasak erken kalkar`
          : `Saat ${embargo.timeStr} veya %${pctLabel} oy — önce dolan yasağı kaldırır`;
      } else if (embargo.mode === 'time') {
        hintEl.textContent = `Yalnızca saat ${embargo.timeStr} olduğunda kalkar`;
      } else {
        hintEl.textContent = `Yalnızca %${pctLabel} oy girildiğinde kalkar (geri sayım yok)`;
      }
    }
    return;
  }

  // Yasak kalkmış durumda
  if (bc.banLiftedNoticeDismissed) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  banner.className = 'en-card p-2.5 sm:px-3.5 border-emerald-500/40 bg-emerald-950/25';
  document.getElementById('enEmbargoActiveView')?.classList.add('hidden');
  document.getElementById('enEmbargoLiftedView')?.classList.remove('hidden');

  const liftedTextEl = document.getElementById('enEmbargoLiftedText');
  if (liftedTextEl) {
    const pctLabel = enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0);
    if (embargo.liftReason === 'manual') {
      liftedTextEl.textContent = 'Seçim Yayın Yasağı manuel olarak kaldırıldı — tüm canlı sonuçlar yayında.';
    } else if (embargo.liftReason === 'pct') {
      liftedTextEl.textContent = `Seçim Yayın Yasağı kalktı (%${pctLabel} oy eşiğine ulaşıldı) — tüm sonuçlar yayında.`;
    } else {
      liftedTextEl.textContent = `Seçim Yayın Yasağı kalktı (Saat ${embargo.timeStr} sınırına ulaşıldı) — tüm sonuçlar yayında.`;
    }
  }
  const reenableBtn = document.getElementById('enReenableEmbargoBtn');
  if (reenableBtn) {
    reenableBtn.classList.toggle('hidden', !embargo.canReenable);
  }
}

function renderElectionNightClockAndTimeline(bc, skipEmbargoCard = false) {
  if (!bc) return;
  const uClock = Math.max(0, Math.min(1, enState.continuousPos));
  const clockEl = document.getElementById('enClockText');
  if (clockEl) {
    clockEl.textContent = enFormatClock(uClock);
  }
  const clockRangeHint = document.getElementById('enClockRangeHint');
  if (clockRangeHint) {
    clockRangeHint.textContent = `/ ${enMinutesToTimeStr(enState.endTimeMin)}`;
  }
  const slider = document.getElementById('enTimelineSlider');
  const posFrameVal = uClock * bc.totalFrames;
  const posPct = `${(uClock * 100).toFixed(3)}%`;
  if (slider) {
    slider.max = String(bc.totalFrames);
    slider.step = '0.05';
    slider.value = String(posFrameVal);
  }
  if (!enState.isScrubbing) {
    const fillEl = document.getElementById('enTimelineProgressFill');
    const thumbEl = document.getElementById('enTimelineThumb');
    if (fillEl) fillEl.style.width = posPct;
    if (thumbEl) thumbEl.style.left = posPct;
  }
  const scrubWrapEl = document.getElementById('enTimelineScrubWrap');
  if (scrubWrapEl) {
    scrubWrapEl.setAttribute('aria-valuemax', String(bc.totalFrames));
    scrubWrapEl.setAttribute('aria-valuenow', String(Math.round(posFrameVal)));
  }
  const timeText = document.getElementById('enTimelineTimeText');
  if (timeText) {
    const spd = Math.max(0.1, Number(enState.speed) || 1);
    const effSuffix = Math.abs(spd - 1) > 1e-4 ? ` (${spd}×: ${enFormatDuration(bc.durationSec / spd)})` : '';
    timeText.textContent = `${enFormatDuration(uClock * bc.durationSec)} / ${enFormatDuration(bc.durationSec)}${effSuffix}`;
  }

  if (!skipEmbargoCard && bc.banConfig?.enabled && enWasEmbargoActive && !bc.banManualLifted) {
    const curDataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
    const approxPct = typeof enComputeOpenPctAt === 'function' ? enComputeOpenPctAt(bc, curDataU) : 0;
    const liveEmbargo = enEvaluateEmbargoStatus(bc, { overallOpenPct: approxPct }, uClock);
    if (liveEmbargo.active) {
      enRenderEmbargoCountdownCard(bc, liveEmbargo);
    }
    if (enState.tvMode) {
      const chClock = document.getElementById('enTvChyronClock');
      if (chClock) chClock.textContent = enFormatClock(uClock);
      if (liveEmbargo.active && liveEmbargo.mode !== 'pct') {
        const chTag = document.getElementById('enTvChyronTag');
        const chTxt = document.getElementById('enTvChyronText');
        if (chTag) chTag.textContent = 'YAYIN YASAĞI';
        if (chTxt) {
          chTxt.textContent = `Seçim yasağı sürüyor · Saat ${liveEmbargo.timeStr} hedefine kalan: ${enFormatClockCountdownHMS(liveEmbargo.remainingBroadcastMin)}`;
        }
      }
    }
  } else if (!skipEmbargoCard && enState.tvMode) {
    const chClock = document.getElementById('enTvChyronClock');
    if (chClock) chClock.textContent = enFormatClock(uClock);
  }
}

/* ---------- Canlı Sayaç Artış / Değişim Animasyon Motoru & Ses/Bildirim Efektleri ---------- */

const enAudioState = {
  ctx: null,
  lastTickMs: 0,
  lastSeatMs: 0,
  lastChimeMs: 0,
  lastKpiPulseMs: 0,
  manualStepUntilMs: 0,
  toastTimerId: null,
  pingTimerId: null,
  evtBcId: null,
  evtInitialized: false,
  lastPos: null,
  lastEmbargoActive: null,
  lastMvLeaderId: null,
  lastCbLeaderId: null,
  lastCbOver50: false,
  lastRaceCallKey: null,
  lastCompleted: false,
};

function enResetLiveEventTrackers(nextBcId = null) {
  enAudioState.evtBcId = nextBcId;
  enAudioState.evtInitialized = false;
  enAudioState.lastPos = null;
  enAudioState.lastEmbargoActive = null;
  enAudioState.lastMvLeaderId = null;
  enAudioState.lastCbLeaderId = null;
  enAudioState.lastCbOver50 = false;
  enAudioState.lastRaceCallKey = null;
  enAudioState.lastCompleted = false;
  if (enAudioState.toastTimerId) {
    clearTimeout(enAudioState.toastTimerId);
    enAudioState.toastTimerId = null;
  }
  const wrap = typeof document !== 'undefined' ? document.getElementById('enLiveEventToastWrap') : null;
  if (wrap) wrap.classList.add('hidden');
}

function enAudioArmManualStep(ms = 650) {
  enAudioState.manualStepUntilMs = enCounterNowMs() + ms;
}

function enIsElectionNightVisible() {
  if (typeof document === 'undefined') return false;
  const viewEl = document.getElementById('electionNightView');
  return Boolean(viewEl && !viewEl.classList.contains('hidden') && !enState.showSetupModal);
}

function enCanEmitLiveSound(forcePreview = false) {
  if (enState.effectMode !== 'sound') return false;
  if (forcePreview) return true;
  if (!enIsElectionNightVisible()) return false;
  if (enState.isScrubbing) return false;
  return Boolean(enState.isPlaying || enCounterNowMs() <= enAudioState.manualStepUntilMs);
}

function enEnsureAudioContext(allowCreate = true) {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!enAudioState.ctx && allowCreate) {
    try {
      enAudioState.ctx = new Ctor();
    } catch (_e) {
      return null;
    }
  }
  const ctx = enAudioState.ctx;
  if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    ctx.resume().catch(() => {});
  }
  return ctx && ctx.state === 'running' ? ctx : null;
}

function enUnlockAudioContext() {
  if (typeof window === 'undefined') return;
  if (enState.effectMode !== 'sound') return;
  enEnsureAudioContext(true);
}

function enTriggerSoundPingVisual() {
  if (typeof document === 'undefined' || enCounterReducedMotion()) return;
  const wrap = document.getElementById('enEffectControlWrap');
  if (!wrap) return;
  wrap.classList.remove('en-sound-ping');
  if (typeof wrap.offsetWidth === 'number') void wrap.offsetWidth;
  wrap.classList.add('en-sound-ping');
  if (enAudioState.pingTimerId) clearTimeout(enAudioState.pingTimerId);
  enAudioState.pingTimerId = setTimeout(() => {
    wrap.classList.remove('en-sound-ping');
    enAudioState.pingTimerId = null;
  }, 400);
}

function enPlayCounterClickSound(kind = 'tick', dir = 'up', forcePreview = false) {
  if (!enCanEmitLiveSound(forcePreview)) return;
  const nowMs = enCounterNowMs();
  if (!forcePreview) {
    if (kind === 'seat') {
      if (nowMs - enAudioState.lastSeatMs < 88) return;
      enAudioState.lastSeatMs = nowMs;
    } else if (kind === 'voteJump') {
      if (nowMs - enAudioState.lastTickMs < 72) return;
      enAudioState.lastTickMs = nowMs;
    } else {
      if (nowMs - enAudioState.lastTickMs < 62) return;
      enAudioState.lastTickMs = nowMs;
    }
  }

  const ctx = enEnsureAudioContext(forcePreview);
  if (!ctx) return;

  try {
    const t = ctx.currentTime + 0.002;
    if (kind === 'seat') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const f0 = dir === 'down' ? 392 : 523.25;
      const f1 = dir === 'down' ? 311.13 : 659.25;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + 0.058);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.042, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.088);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.095);
      enTriggerSoundPingVisual();
    } else if (kind === 'voteJump') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(dir === 'down' ? 740 : 987.77, t);
      osc.frequency.exponentialRampToValueAtTime(dir === 'down' ? 587 : 1174.66, t + 0.032);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.028, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.05);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const fStart = dir === 'down' ? 880 : 1220;
      const fEnd = dir === 'down' ? 620 : 860;
      osc.frequency.setValueAtTime(fStart, t);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + 0.018);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.022, t + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.023);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.028);
    }
  } catch (_e) {}
}

function enPlayBroadcastChime(eventType = 'leadFlip') {
  if (!enCanEmitLiveSound(false)) return;
  const nowMs = enCounterNowMs();
  if (nowMs - enAudioState.lastChimeMs < 420) return;
  enAudioState.lastChimeMs = nowMs;

  const ctx = enEnsureAudioContext(false);
  if (!ctx) return;

  const presets = {
    embargoLift: { notes: [523.25, 659.25, 783.99], step: 0.075, dur: 0.2, gain: 0.042 },
    leadFlip: { notes: [587.33, 783.99], step: 0.07, dur: 0.17, gain: 0.036 },
    threshold: { notes: [659.25, 880], step: 0.075, dur: 0.19, gain: 0.04 },
    raceCall: { notes: [523.25, 783.99, 1046.5], step: 0.065, dur: 0.22, gain: 0.042 },
    complete: { notes: [523.25, 659.25, 783.99, 1046.5], step: 0.065, dur: 0.26, gain: 0.036 },
  };
  const p = presets[eventType] || presets.leadFlip;

  try {
    const baseT = ctx.currentTime + 0.005;
    p.notes.forEach((freq, idx) => {
      const t = baseT + idx * p.step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(p.gain, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + p.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + p.dur + 0.02);
    });
    enTriggerSoundPingVisual();
  } catch (_e) {}
}

function enShowLiveEventBanner(icon, text, tone = 'sky') {
  if (enState.effectMode === 'off' || typeof document === 'undefined') return;
  const wrap = document.getElementById('enLiveEventToastWrap');
  const toast = document.getElementById('enLiveEventToast');
  if (!wrap || !toast) return;

  const toneClsMap = {
    emerald: 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200',
    amber: 'bg-amber-950/90 border-amber-500/50 text-amber-200',
    rose: 'bg-rose-950/90 border-rose-500/50 text-rose-200',
    violet: 'bg-violet-950/90 border-violet-500/50 text-violet-200',
    sky: 'bg-sky-950/90 border-sky-500/50 text-sky-200',
  };
  toast.className = `en-notify-pill inline-flex items-center gap-2 px-3 py-1 rounded-lg border text-[11.5px] font-extrabold shadow-sm ${toneClsMap[tone] || toneClsMap.sky}`;
  toast.innerHTML = `<span class="shrink-0">${enEscapeHtml(icon)}</span><span class="truncate">${enEscapeHtml(text)}</span>`;
  wrap.classList.remove('hidden');

  if (enAudioState.toastTimerId) clearTimeout(enAudioState.toastTimerId);
  enAudioState.toastTimerId = setTimeout(() => {
    wrap.classList.add('hidden');
    enAudioState.toastTimerId = null;
  }, 2800);
}

function enTrackLiveBroadcastEvents(bc, frame, embargo, proj, raceCall) {
  if (!bc || !frame) return;
  if (enAudioState.evtBcId !== bc.id) {
    enResetLiveEventTrackers(bc.id);
  }
  const curPos = Number(enState.continuousPos || 0);
  const jumpedBack = enAudioState.lastPos !== null && curPos + 1e-6 < enAudioState.lastPos;
  enAudioState.lastPos = curPos;

  const isAllMode = enState.boardTab === 'alliance';
  let curMvLeadId = null;
  let curMvLeadName = '';
  if (!embargo?.active && bc.hasMv && frame.mv && (frame.mv.nationalOpenPct || 0) > 1.2) {
    const mvBoard = isAllMode ? enGetEffectiveAllianceBoard(frame.mv, bc) : enGetEffectivePartyBoard(frame.mv, bc);
    const nonDiger = enPickNonDiger(mvBoard);
    if (nonDiger) {
      curMvLeadId = nonDiger.id;
      curMvLeadName = nonDiger.name || nonDiger.id;
    }
  }

  let curCbLeadId = null;
  let curCbLeadName = '';
  let curCbOver50 = false;
  if (!embargo?.active && bc.hasCb && frame.cb && (frame.cb.nationalOpenPct || 0) > 1.2) {
    const topC = frame.cb.leader;
    if (topC) {
      curCbLeadId = topC.id || topC.cand?.id || topC.cand?.name;
      curCbLeadName = topC.cand?.name || curCbLeadId;
      curCbOver50 = !bc.cbIsRunoff && Number(topC.val || 0) > 50;
    }
  }

  const curCallKey = raceCall?.primary?.called ? `${raceCall.primary.status}:${raceCall.primary.headline}` : null;
  const curCompleted = curPos >= 1 - 1e-6;
  const curEmbargo = Boolean(embargo?.active);

  const canEmitEvent =
    enAudioState.evtInitialized &&
    !jumpedBack &&
    enState.effectMode !== 'off' &&
    !enState.isScrubbing &&
    (enState.isPlaying || enCounterNowMs() <= enAudioState.manualStepUntilMs);

  if (canEmitEvent) {
    if (enAudioState.lastEmbargoActive === true && !curEmbargo) {
      enShowLiveEventBanner('🔓', 'Seçim Yayın Yasağı Kalktı — Canlı veriler açıldı', 'amber');
      enPlayBroadcastChime('embargoLift');
    } else if (!enAudioState.lastCompleted && curCompleted) {
      enShowLiveEventBanner('🏁', "Sandıkların %100'ü Açıldı — Kesin Sonuç", 'emerald');
      enPlayBroadcastChime('complete');
    } else if (curCallKey && curCallKey !== enAudioState.lastRaceCallKey) {
      enShowLiveEventBanner('✓', raceCall.primary.headline, 'emerald');
      enPlayBroadcastChime('raceCall');
    } else if (!enAudioState.lastCbOver50 && curCbOver50 && curCbLeadName) {
      enShowLiveEventBanner('✨', `CB 1. Tur Eşiği: ${curCbLeadName} %50+1 üzerine çıktı`, 'emerald');
      enPlayBroadcastChime('threshold');
    } else if (curMvLeadId && enAudioState.lastMvLeaderId && curMvLeadId !== enAudioState.lastMvLeaderId) {
      enShowLiveEventBanner('🔄', `TBMM Liderliği Değişti: ${curMvLeadName} 1. sıraya yükseldi`, 'rose');
      enPlayBroadcastChime('leadFlip');
    } else if (curCbLeadId && enAudioState.lastCbLeaderId && curCbLeadId !== enAudioState.lastCbLeaderId) {
      enShowLiveEventBanner('🔄', `CB Yarışında Değişim: ${curCbLeadName} öne geçti`, 'violet');
      enPlayBroadcastChime('leadFlip');
    }
  }

  enAudioState.evtInitialized = true;
  enAudioState.lastEmbargoActive = curEmbargo;
  enAudioState.lastMvLeaderId = curMvLeadId;
  enAudioState.lastCbLeaderId = curCbLeadId;
  enAudioState.lastCbOver50 = curCbOver50;
  enAudioState.lastRaceCallKey = curCallKey;
  enAudioState.lastCompleted = curCompleted;
}

function enSetEffectMode(nextMode, opts = {}) {
  const mode = nextMode === 'off' || nextMode === 'sound' ? nextMode : 'notify';
  const changed = enState.effectMode !== mode;
  enState.effectMode = mode;
  enSaveEffectMode(mode);
  if (mode === 'sound') {
    enUnlockAudioContext();
    if (opts.preview !== false && changed) {
      enPlayCounterClickSound('seat', 'up', true);
    }
  } else if (mode === 'off') {
    const wrap = typeof document !== 'undefined' ? document.getElementById('enLiveEventToastWrap') : null;
    if (wrap) wrap.classList.add('hidden');
  }
  enSyncEffectModeControls();
}

function enSyncEffectModeControls() {
  const mode = enState.effectMode === 'off' || enState.effectMode === 'sound' ? enState.effectMode : 'notify';
  document.querySelectorAll('.en-effect-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-effect-mode') === mode;
    const m = btn.getAttribute('data-en-effect-mode');
    const activeCls = m === 'sound'
      ? 'bg-emerald-600 text-white'
      : m === 'notify'
        ? 'bg-sky-600 text-white'
        : 'bg-slate-700 text-slate-100';
    btn.className = `en-effect-mode-btn px-2 py-1 rounded-md font-bold transition ${active ? activeCls : 'text-slate-300 hover:text-white'}`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.querySelectorAll('.en-setup-effect-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-setup-effect') === mode;
    const m = btn.getAttribute('data-en-setup-effect');
    const activeCls = m === 'sound'
      ? 'bg-emerald-600/25 border-emerald-400 text-white'
      : m === 'notify'
        ? 'bg-sky-600/25 border-sky-400 text-white'
        : 'bg-slate-800 border-slate-500 text-white';
    btn.className = `en-setup-effect-btn px-2 py-1.5 rounded-lg font-bold border transition ${active ? activeCls : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'}`;
  });
  const badgeEl = document.getElementById('enSetupEffectStatusBadge');
  if (badgeEl) {
    if (mode === 'sound') {
      badgeEl.textContent = 'Ses + Bildirim';
      badgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
    } else if (mode === 'notify') {
      badgeEl.textContent = 'Görsel Bildirim';
      badgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40';
    } else {
      badgeEl.textContent = 'Kapalı';
      badgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700';
    }
  }
}

const enCounterState = {
  broadcastId: null,
  entries: new Map(),
  rafId: null,
  mvBoardKey: null,
  cbBoardKey: null,
  projMvKey: null,
  projCbKey: null,
  inspScopeKey: null,
};

function enCounterNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function enCounterReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function enResetCounterAnimations(nextBcId = null) {
  if (enCounterState.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(enCounterState.rafId);
  }
  enCounterState.rafId = null;
  enCounterState.broadcastId = nextBcId;
  enCounterState.entries.clear();
  enCounterState.mvBoardKey = null;
  enCounterState.cbBoardKey = null;
  enCounterState.projMvKey = null;
  enCounterState.projCbKey = null;
  enCounterState.inspScopeKey = null;
  enResetLiveEventTrackers(nextBcId);
}

function enClearCountersByPrefix(prefix) {
  for (const k of enCounterState.entries.keys()) {
    if (String(k).startsWith(prefix)) enCounterState.entries.delete(k);
  }
}

function enFormatCounterVal(val, fmt) {
  const n = Number(val) || 0;
  if (fmt === 'pct1') return `%${enFmtPct(Math.max(0, n), 1)}`;
  if (fmt === 'pct2') return `%${enFmtPct(Math.max(0, n), 2)}`;
  if (fmt === 'mv600') return `${Math.max(0, Math.round(n))} / 600`;
  if (fmt === 'mvInt') return `${Math.max(0, Math.round(n))} MV`;
  if (fmt === 'intDash') {
    const r = Math.max(0, Math.round(n));
    return r > 0 ? String(r) : '—';
  }
  return String(n);
}

function enEvalCounterVal(entry, now) {
  if (!entry || !(entry.duration > 0)) return entry ? entry.to : 0;
  const elapsed = now - entry.startMs;
  if (elapsed >= entry.duration) return entry.to;
  if (elapsed <= 0) return entry.from;
  const t = elapsed / entry.duration;
  const eased = 1 - Math.pow(1 - t, 3);
  return entry.from + (entry.to - entry.from) * eased;
}

function enScheduleCounterRaf() {
  if (enCounterState.rafId || typeof requestAnimationFrame !== 'function') return;
  const step = () => {
    enCounterState.rafId = null;
    if (typeof document === 'undefined') return;
    const viewEl = document.getElementById('electionNightView');
    if (!viewEl || viewEl.classList.contains('hidden')) return;

    const now = enCounterNowMs();
    let anyActive = false;
    let steppedSeatDir = null;
    let steppedTickDir = null;
    let steppedOpenPct = false;

    const cntEls = viewEl.querySelectorAll('[data-en-cnt-key]');
    for (let i = 0; i < cntEls.length; i++) {
      const el = cntEls[i];
      const key = el.getAttribute('data-en-cnt-key');
      const fmt = el.getAttribute('data-en-cnt-fmt') || 'pct2';
      const entry = key ? enCounterState.entries.get(key) : null;
      if (!entry) continue;
      const done = !(entry.duration > 0) || now >= entry.startMs + entry.duration;
      const cur = done ? entry.to : enEvalCounterVal(entry, now);
      const nextTxt = enFormatCounterVal(cur, fmt);
      if (el.textContent !== nextTxt) {
        el.textContent = nextTxt;
        const dir = entry.to >= entry.from ? 'up' : 'down';
        if (key === 'kpi:countedMv' || key.startsWith('mv:seat:')) {
          if (!steppedSeatDir) steppedSeatDir = dir;
        } else if (key === 'kpi:openPct' || key.startsWith('mv:pct:') || key.startsWith('cb:pct:')) {
          if (!steppedTickDir) steppedTickDir = dir;
          if (key === 'kpi:openPct') steppedOpenPct = true;
        }
      }
      if (!done) anyActive = true;
    }

    const barEls = viewEl.querySelectorAll('[data-en-bar-key]');
    for (let i = 0; i < barEls.length; i++) {
      const bar = barEls[i];
      const key = bar.getAttribute('data-en-bar-key');
      const entry = key ? enCounterState.entries.get(key) : null;
      if (!entry) continue;
      const done = !(entry.duration > 0) || now >= entry.startMs + entry.duration;
      const cur = done ? entry.to : enEvalCounterVal(entry, now);
      const nextW = `${Math.max(0, Math.min(100, cur)).toFixed(1)}%`;
      if (bar.style.width !== nextW) bar.style.width = nextW;
      if (!done) anyActive = true;
    }

    if (steppedOpenPct && enState.effectMode !== 'off' && now - enAudioState.lastKpiPulseMs >= 260) {
      enAudioState.lastKpiPulseMs = now;
      const kpiEl = document.getElementById('enNationalOpenPct');
      if (kpiEl && !enCounterReducedMotion()) {
        kpiEl.classList.remove('en-kpi-tick');
        if (typeof kpiEl.offsetWidth === 'number') void kpiEl.offsetWidth;
        kpiEl.classList.add('en-kpi-tick');
      }
    }
    if (steppedSeatDir) {
      enPlayCounterClickSound('seat', steppedSeatDir);
    } else if (steppedTickDir) {
      enPlayCounterClickSound('tick', steppedTickDir);
    }

    if (anyActive) {
      enCounterState.rafId = requestAnimationFrame(step);
    }
  };
  enCounterState.rafId = requestAnimationFrame(step);
}

function enTrackCounter(key, targetVal, fmt, opts = {}) {
  const numTarget = Number.isFinite(Number(targetVal)) ? Number(targetVal) : 0;
  const now = enCounterNowMs();
  const isDiscrete = fmt === 'mvInt' || fmt === 'mv600' || fmt === 'intDash';

  if (enCounterReducedMotion()) {
    return {
      val: numTarget,
      text: enFormatCounterVal(numTarget, fmt),
      pulseDir: null,
      delta: 0,
      animating: false,
    };
  }

  let entry = enCounterState.entries.get(key);
  if (!entry) {
    const canRollFromZero = Boolean(opts.rollFromZeroIfNonZero) && numTarget > 0;
    const initFrom = canRollFromZero ? 0 : numTarget;
    const dur = canRollFromZero ? (isDiscrete ? 420 : 320) : 0;
    entry = {
      from: initFrom,
      to: numTarget,
      startMs: now,
      duration: dur,
      fmt,
      delta: canRollFromZero && isDiscrete ? Math.round(numTarget) : 0,
      deltaExpireMs: canRollFromZero && isDiscrete ? now + 1350 : 0,
      pulseDir: canRollFromZero ? 'up' : null,
      pulseExpireMs: canRollFromZero ? now + 720 : 0,
      bumpSeq: canRollFromZero ? 1 : 0,
    };
    enCounterState.entries.set(key, entry);
    if (dur > 0) enScheduleCounterRaf();
    const cur = enEvalCounterVal(entry, now);
    return {
      val: cur,
      text: enFormatCounterVal(cur, fmt),
      pulseDir: entry.pulseDir,
      delta: entry.delta,
      bumpSeq: entry.bumpSeq,
      animating: dur > 0,
    };
  }

  const prevTarget = entry.to;
  const eps = isDiscrete ? 0.5 : 0.004;
  if (Math.abs(numTarget - prevTarget) >= eps) {
    const curVal = enEvalCounterVal(entry, now);
    const isContPlay = Boolean(enState.isPlaying && enState.updateMode === 'continuous');
    const dur = isContPlay ? (isDiscrete ? 280 : 150) : (isDiscrete ? 480 : 380);
    const isPrimaryVoteKey = key.startsWith('mv:pct:') || key.startsWith('cb:pct:');

    if (isDiscrete) {
      const seatDiff = Math.round(numTarget) - Math.round(prevTarget);
      if (seatDiff !== 0) {
        entry.delta = seatDiff;
        entry.deltaExpireMs = now + 1350;
        entry.pulseDir = seatDiff > 0 ? 'up' : 'down';
        entry.pulseExpireMs = now + 760;
        entry.bumpSeq = (entry.bumpSeq || 0) + 1;
        if (key === 'kpi:countedMv' || key.startsWith('mv:seat:')) {
          enPlayCounterClickSound('seat', seatDiff > 0 ? 'up' : 'down');
        }
      }
    } else if (Math.abs(numTarget - prevTarget) >= (opts.pulseMinDelta ?? 0.04)) {
      const pctDiff = numTarget - prevTarget;
      entry.pulseDir = pctDiff > 0 ? 'up' : 'down';
      entry.pulseExpireMs = now + 560;
      entry.bumpSeq = (entry.bumpSeq || 0) + 1;
      if (opts.trackPctDelta) {
        entry.delta = pctDiff;
        entry.deltaExpireMs = now + 1150;
      }
      if (isPrimaryVoteKey && Math.abs(pctDiff) >= 0.25) {
        enPlayCounterClickSound('voteJump', pctDiff > 0 ? 'up' : 'down');
      }
    }

    entry.from = curVal;
    entry.to = numTarget;
    entry.startMs = now;
    entry.duration = dur;
    entry.fmt = fmt;
    enScheduleCounterRaf();
  }

  const cur = enEvalCounterVal(entry, now);
  const pulseDir = entry.pulseExpireMs > now ? entry.pulseDir : null;
  const delta = entry.deltaExpireMs > now ? entry.delta : 0;
  return {
    val: cur,
    text: enFormatCounterVal(cur, fmt),
    pulseDir,
    delta,
    bumpSeq: entry.bumpSeq || 0,
    animating: entry.duration > 0 && now < entry.startMs + entry.duration,
  };
}

function enApplyElementBumpPulse(el, res, prevAttr = 'data-en-last-bump') {
  if (!el || !res) return;
  if (!res.pulseDir) {
    el.classList.remove('en-cnt-bump-up', 'en-cnt-bump-down');
    return;
  }
  const prevSeq = Number(el.getAttribute(prevAttr) || 0);
  if (prevSeq === res.bumpSeq) return;
  el.setAttribute(prevAttr, String(res.bumpSeq));
  el.classList.remove('en-cnt-bump-up', 'en-cnt-bump-down');
  if (typeof el.offsetWidth === 'number') void el.offsetWidth;
  el.classList.add(res.pulseDir === 'up' ? 'en-cnt-bump-up' : 'en-cnt-bump-down');
}

function renderElectionNightFrame() {
  const bc = enState.broadcast;
  if (!bc) return;
  if (enCounterState.broadcastId !== bc.id) {
    enResetCounterAnimations(bc.id);
  }
  const isCont = enState.updateMode === 'continuous';
  const dataU = isCont ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;

  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const embargoChanged = embargo.active !== enWasEmbargoActive;
  enWasEmbargoActive = embargo.active;
  if (embargoChanged) {
    enTsLastRenderMs = 0;
    enTableLastRenderMs = 0;
    enClearCountersByPrefix('mv:');
    enClearCountersByPrefix('cb:');
    enClearCountersByPrefix('proj:');
    enClearCountersByPrefix('insp:');
    enCounterState.entries.delete('kpi:countedMv');
  }

  // Üst başlık & durum etiketi
  const finished = enState.continuousPos >= 1 - 1e-6;
  const viewEl = typeof document !== 'undefined' ? document.getElementById('electionNightView') : null;
  if (viewEl) {
    viewEl.classList.toggle('en-fast-paint', Boolean(enState.isPlaying && isCont && !finished));
  }
  const statusTag = document.getElementById('enLiveStatusTag');
  const dot = document.getElementById('enLiveDot');
  const statusTxt = document.getElementById('enLiveStatusText');
  if (statusTag && dot && statusTxt) {
    if (enState.isPlaying) {
      statusTag.className = 'inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-rose-600/25 border border-rose-500/50 text-xs font-extrabold text-rose-300 shrink-0';
      dot.className = 'w-2 h-2 rounded-full bg-rose-500 animate-pulse';
      statusTxt.textContent = 'CANLI';
    } else if (finished) {
      statusTag.className = 'inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-xs font-extrabold text-emerald-300 shrink-0';
      dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      statusTxt.textContent = 'SONUÇLANDI';
    } else {
      statusTag.className = 'inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-600/20 border border-amber-500/40 text-xs font-extrabold text-amber-300 shrink-0';
      dot.className = 'w-2 h-2 rounded-full bg-amber-400';
      statusTxt.textContent = 'DURAKLATILDI';
    }
  }

  const modeLabel = bc.mode === 'both'
    ? (bc.cbIsRunoff ? 'TBMM + CB 2. Tur Özel Yayını' : 'TBMM + Cumhurbaşkanlığı Özel Yayını')
    : bc.mode === 'parliament'
      ? 'TBMM Seçim Özel Yayını'
      : (bc.cbIsRunoff ? 'Cumhurbaşkanlığı 2. Tur Özel Yayını' : 'Cumhurbaşkanlığı 1. Tur Özel Yayını');
  const sysLabel = bc.seatSystem === 'milliBakiye' ? 'Milli Bakiye' : "D'Hondt";
  const biasTags = [];
  if (bc.biasMeta?.activeCount > 0) biasTags.push(`İlçe Sırası (${bc.biasMeta.activeCount})`);
  if (bc.biasMeta?.earlyActiveCount > 0) biasTags.push(`İlk Oy Yönü (${bc.biasMeta.earlyActiveCount})`);
  if (bc.regionalMeta?.activeWaveCount > 0) biasTags.push(`Bölge Dalgası (${bc.regionalMeta.activeWaveCount})`);
  if (bc.regionalMeta?.activeShockCount > 0) biasTags.push(`Bölge Şoku (${bc.regionalMeta.activeShockCount})`);
  const biasSuffix = biasTags.length > 0 ? ` · ${biasTags.join(' & ')}` : '';
  document.getElementById('enBroadcastTitle').textContent = modeLabel;
  document.getElementById('enBroadcastSub').textContent = embargo.active
    ? `🔒 Seçim Yayın Yasağı Aktif · ${frame.openDistrictsCount}/973 İlçe · ${frame.openProvincesCount}/81 İl Sandık Girişi`
    : `${bc.hasMv ? `${sysLabel} · ` : ''}${frame.openDistrictsCount}/973 İlçe · ${frame.openProvincesCount}/81 İl Veri Girişi${biasSuffix}`;

  const natOpenEl = document.getElementById('enNationalOpenPct');
  if (natOpenEl) {
    const openCnt = enTrackCounter('kpi:openPct', frame.overallOpenPct, 'pct1', { pulseMinDelta: 0.25 });
    natOpenEl.setAttribute('data-en-cnt-key', 'kpi:openPct');
    natOpenEl.setAttribute('data-en-cnt-fmt', 'pct1');
    natOpenEl.textContent = openCnt.text;
    natOpenEl.className = 'text-xl sm:text-2xl font-black leading-none text-emerald-400';
  }
  const mvWrap = document.getElementById('enCountedMvWrap');
  if (mvWrap) mvWrap.classList.toggle('hidden', !bc.hasMv);
  if (bc.hasMv && frame.mv) {
    const mvTextEl = document.getElementById('enCountedMvText');
    if (mvTextEl) {
      if (embargo.active) {
        mvTextEl.removeAttribute('data-en-cnt-key');
        mvTextEl.textContent = '— / 600';
      } else {
        const mvCnt = enTrackCounter('kpi:countedMv', frame.mv.countedMvTotal, 'mv600');
        mvTextEl.setAttribute('data-en-cnt-key', 'kpi:countedMv');
        mvTextEl.setAttribute('data-en-cnt-fmt', 'mv600');
        mvTextEl.textContent = mvCnt.text;
        enApplyElementBumpPulse(mvTextEl, mvCnt);
      }
    }
  }

  const ppBtn = document.getElementById('enPlayPauseBtn');
  if (ppBtn) {
    ppBtn.textContent = enState.isPlaying ? '⏸ Duraklat' : finished ? '↺ Tekrar Oynat' : '▶ Devam Et';
    ppBtn.className = `px-3 py-1.5 rounded-lg text-xs font-extrabold transition whitespace-nowrap shrink-0 ${
      enState.isPlaying ? 'bg-amber-500 hover:bg-amber-400 text-slate-950' : 'bg-emerald-600 hover:bg-emerald-500 text-white'
    }`;
  }

  document.querySelectorAll('.en-speed-btn').forEach((btn) => {
    const active = Math.abs(Number(btn.getAttribute('data-en-speed')) - enState.speed) < 1e-6;
    btn.className = `en-speed-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  const customSpeedInp = document.getElementById('enCustomSpeedInput');
  if (customSpeedInp && (typeof document === 'undefined' || document.activeElement !== customSpeedInp)) {
    customSpeedInp.value = String(enState.speed);
  }

  document.querySelectorAll('.en-live-upd-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-upd') === enState.updateMode;
    btn.className = `en-live-upd-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });

  const liveStepCtrl = document.getElementById('enLiveStepCtrl');
  if (liveStepCtrl) {
    liveStepCtrl.classList.toggle('hidden', isCont);
    if (!isCont) {
      const isStepPct = enState.stepUnit === 'percent';
      document.querySelectorAll('.en-live-step-unit-btn').forEach((btn) => {
        const active = btn.getAttribute('data-en-live-step-unit') === enState.stepUnit;
        btn.className = `en-live-step-unit-btn px-1.5 py-0.5 rounded font-bold transition ${active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}`;
      });
      const liveStepInp = document.getElementById('enLiveStepValInput');
      const liveStepSuffix = document.getElementById('enLiveStepUnitSuffix');
      if (liveStepInp) {
        liveStepInp.min = '0.5';
        liveStepInp.max = isStepPct ? '50' : '600';
        liveStepInp.step = '0.5';
        if (typeof document === 'undefined' || document.activeElement !== liveStepInp) {
          liveStepInp.value = String(isStepPct ? enState.stepPct : enState.stepSec);
        }
      }
      if (liveStepSuffix) {
        liveStepSuffix.textContent = isStepPct ? '%' : 'sn';
      }
    }
  }

  renderElectionNightClockAndTimeline(bc, true);

  // Seçim Yayın Yasağı Geri Sayım & Bilgi Kartı
  enRenderEmbargoCountdownCard(bc, embargo);

  // CB 2. Tur geçiş bandı
  const runoffBanner = document.getElementById('enRunoffActionBanner');
  if (runoffBanner) {
    const showRunoffPrompt = !embargo.active && bc.hasCb && finished && (bc.cbIsRunoff || bc.presCanRunoff);
    runoffBanner.classList.toggle('hidden', !showRunoffPrompt);
    if (showRunoffPrompt) {
      const titleEl = document.getElementById('enRunoffActionTitle');
      const descEl = document.getElementById('enRunoffActionDesc');
      const btnEl = document.getElementById('enStartRunoffBtn');
      if (bc.cbIsRunoff) {
        const w = frame.cb?.leader;
        titleEl.textContent = `2. Tur Yayını Tamamlandı · Kazanan: ${w ? `${w.cand.name} (%${enFmtPct(w.val, 2)})` : '—'}`;
        descEl.textContent = 'İsterseniz 1. tur seçiminin yayın akışına geri dönebilirsiniz.';
        btnEl.textContent = '← 1. Tur Yayınına Dön';
      } else {
        const top1 = bc.presSim?.top1;
        const top2 = bc.presSim?.top2;
        titleEl.textContent = '1. Turda %50+1 Aşılamadı — Seçim 2. Tura Kaldı';
        descEl.textContent = top1 && top2
          ? `Finalistler: ${top1.cand.name} (%${enFmtPct(top1.val, 2)}) ve ${top2.cand.name} (%${enFmtPct(top2.val, 2)}).`
          : 'İlk iki aday arasında 2. tur seçim gecesi yayınını başlatabilirsiniz.';
        btnEl.textContent = '🗳️ 2. Tur Yayınına Geç';
      }
    }
  }

  const showProj = Boolean(bc.projEnabled);
  const proj = (!showProj || embargo.active) ? null : computeEnLiveProjection(bc, frame);
  const raceCall = (!showProj || embargo.active) ? null : computeEnRaceCall(bc, frame, proj);
  enSyncEffectModeControls();
  const pngTplSel = document.getElementById('enPngTemplateSelect');
  if (pngTplSel && pngTplSel.value !== (enState.pngTemplate || 'broadcast')) {
    pngTplSel.value = enState.pngTemplate || 'broadcast';
  }
  enTrackLiveBroadcastEvents(bc, frame, embargo, proj, raceCall);
  renderEnProjectionCard(bc, frame, embargo, proj, raceCall);

  // Skor kartları yerleşimi (Tekli vs Eşzamanlı — seçilmeyen seçim türü kesinlikle gizlenir)
  const mvScoreCard = document.getElementById('enMvScoreCard');
  const cbScoreCard = document.getElementById('enCbScoreCard');
  if (bc.hasMv && bc.hasCb) {
    mvScoreCard.className = 'xl:col-span-7 en-card p-4 space-y-3';
    cbScoreCard.className = 'xl:col-span-5 en-card p-4 space-y-3';
  } else {
    mvScoreCard.className = `xl:col-span-12 en-card p-4 space-y-3${bc.hasMv ? '' : ' hidden'}`;
    cbScoreCard.className = `xl:col-span-12 en-card p-4 space-y-3${bc.hasCb ? '' : ' hidden'}`;
  }

  if (bc.hasMv && frame.mv) {
    renderEnMvScoreboard(bc, frame.mv, embargo);
  } else {
    const pb = document.getElementById('enMvParliamentBar');
    const sg = document.getElementById('enMvScoreGrid');
    if (pb) pb.innerHTML = '';
    if (sg) sg.innerHTML = '';
  }

  if (bc.hasCb && frame.cb) {
    renderEnCbScoreboard(bc, frame.cb, embargo, raceCall);
  } else {
    const vb = document.getElementById('enCbVoteBar');
    const cg = document.getElementById('enCbScoreGrid');
    if (vb) vb.innerHTML = '';
    if (cg) cg.innerHTML = '';
  }

  // Harita sahnesi (İkisi birlikteyse çift harita yan yana)
  const mvMapBox = document.getElementById('enMvMapBox');
  const cbMapBox = document.getElementById('enCbMapBox');
  const stage = document.getElementById('enMapsStage');
  const mapsInspectorWrap = document.getElementById('enMapsAndInspectorWrap');
  const inspPanel = document.getElementById('enInspectorPanel');

  mvMapBox.classList.toggle('hidden', !bc.hasMv);
  cbMapBox.classList.toggle('hidden', !bc.hasCb);

  if (bc.hasMv && bc.hasCb) {
    // İki harita da aynı anda görünür (yan yana), inceleme paneli geniş alt/sağ düzenli
    stage.className = 'xl:col-span-12 grid grid-cols-1 lg:grid-cols-2 gap-3.5';
    inspPanel.className = 'xl:col-span-12 en-subcard p-3.5 space-y-3';
    mapsInspectorWrap.className = 'grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start';
  } else {
    stage.className = 'xl:col-span-8 grid grid-cols-1 gap-3.5';
    inspPanel.className = 'xl:col-span-4 en-subcard p-3.5 space-y-3 max-h-[600px] overflow-y-auto custom-scroll';
    mapsInspectorWrap.className = 'grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start';
  }

  // Harita toolbar kontrolleri
  document.querySelectorAll('.en-map-level-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-map-level') === enState.mapLevel;
    btn.className = `en-map-level-btn px-2.5 py-1 rounded-md font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  const exitZoomBtn = document.getElementById('enExitZoomBtn');
  if (exitZoomBtn) {
    const anyRegMode = enState.mapLevel === 'region';
    const focReg = anyRegMode && enState.mapRegionFocus && enState.mapRegionFocus !== 'all' ? enState.mapRegionFocus : null;
    const showExit = Boolean((enState.zoomedProvinceId && enState.mapLevel !== 'district') || focReg);
    exitZoomBtn.classList.toggle('hidden', !showExit);
    if (enState.zoomedProvinceId && enState.mapLevel !== 'district') {
      exitZoomBtn.textContent = focReg ? `← ${focReg} Bölgesine Dön` : '← İlçelerden Çık';
    } else if (focReg) {
      exitZoomBtn.textContent = '← Tüm Bölgelere Dön';
    }
  }
  const mapHintEl = document.getElementById('enMapHint');
  if (mapHintEl) {
    mapHintEl.textContent = enState.mapLevel === 'region'
      ? 'Bölgeye tıklayarak illerini inceleyin · Tüm harita modlarıyla birlikte çalışır'
      : 'İle tıklayarak ilçelerini inceleyin · Durdurup geçmiş anlara dönebilirsiniz';
  }
  const enDotsSel = document.getElementById('enShowDotsWrap');
  if (enDotsSel) {
    enDotsSel.classList.toggle('hidden', !bc.hasMv || enState.mapLevel === 'district' || enState.mapLevel === 'region');
    const desiredDotVal = enState.seatDotSize || (enState.showSeatDots ? 'lg' : 'off');
    if (enDotsSel.value !== desiredDotVal) enDotsSel.value = desiredDotVal;
  }

  if (bc.hasMv) {
    document.querySelectorAll('.en-mv-mode-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-mv-mode') === enState.mvMapMode;
      btn.className = `en-mv-mode-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
    const pSel = document.getElementById('enMvPartySelect');
    if (pSel) {
      const showPartySel = enState.mvMapMode === 'party' || enState.mvMapMode === 'partyDelta';
      pSel.classList.toggle('hidden', !showPartySel);
      if (showPartySel) {
        const nonDigerSimParties = bc.simParties.filter((p) => !enIsDigerId(p.id));
        const selParties = nonDigerSimParties.length > 0 ? nonDigerSimParties : bc.simParties;
        if (nonDigerSimParties.length > 0 && enIsDigerId(enState.mvMapPartyId)) {
          enState.mvMapPartyId = selParties[0].id;
        }
        const pSig = `${bc.id}:${selParties.length}`;
        if (pSel.__optsSig !== pSig) {
          pSel.__optsSig = pSig;
          pSel.innerHTML = selParties.map((p) => `<option value="${p.id}">${enEscapeHtml(p.short)}</option>`).join('');
        }
        if (pSel.value !== enState.mvMapPartyId) pSel.value = enState.mvMapPartyId;
      }
    }
    const aSel = document.getElementById('enMvAllianceSelect');
    if (aSel) {
      aSel.classList.toggle('hidden', enState.mvMapMode !== 'alliance');
      if (enState.mvMapMode === 'alliance' && frame.mv) {
        const selBlocks = frame.mv.allianceBoard.filter((b) => !enIsDigerId(b.id));
        if (enIsDigerId(enState.mvMapAllianceFocusId)) enState.mvMapAllianceFocusId = 'all';
        const aSig = `${bc.id}:${selBlocks.map((b) => b.id).join(',')}`;
        if (aSel.__optsSig !== aSig) {
          aSel.__optsSig = aSig;
          const opts = ['<option value="all">Kazanan İttifak / Blok</option>']
            .concat(selBlocks.map((b) => `<option value="${b.id}">${enEscapeHtml(b.name)}</option>`));
          aSel.innerHTML = opts.join('');
        }
        if (aSel.value !== enState.mvMapAllianceFocusId) aSel.value = enState.mvMapAllianceFocusId;
      }
    }
    const mvStyleWrap = document.getElementById('enMvWinnerStyleWrap');
    if (mvStyleWrap) mvStyleWrap.classList.toggle('hidden', enState.mvMapMode !== 'winner');
    const mvCurStyle =
      enState.mvMapWinnerStyle === 'solid' || enState.mvMapWinnerStyle === 'intensity'
        ? enState.mvMapWinnerStyle
        : 'default';
    document.querySelectorAll('.en-mv-win-style-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-mv-win-style') === mvCurStyle;
      btn.className = `en-mv-win-style-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
    syncEnJointListSeatViewUI(bc);
    enPaintMap('mv', frame);
  }

  if (bc.hasCb) {
    document.getElementById('enCbMapTitle').textContent = bc.cbIsRunoff ? '🗳️ Cumhurbaşkanlığı 2. Tur Haritası' : '🗳️ Cumhurbaşkanlığı 1. Tur Haritası';
    document.querySelectorAll('.en-cb-mode-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-cb-mode') === enState.cbMapMode;
      btn.className = `en-cb-mode-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-violet-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
    const cSel = document.getElementById('enCbCandSelect');
    if (cSel) {
      cSel.classList.toggle('hidden', enState.cbMapMode !== 'candidate');
      if (enState.cbMapMode === 'candidate') {
        const cSig = `${bc.id}:${bc.cbCandidates.length}`;
        if (cSel.__optsSig !== cSig) {
          cSel.__optsSig = cSig;
          cSel.innerHTML = bc.cbCandidates.map((c) => `<option value="${c.id}">${enEscapeHtml(c.name)}</option>`).join('');
        }
        if (cSel.value !== enState.cbMapCandId) cSel.value = enState.cbMapCandId;
      }
    }
    const cbStyleWrap = document.getElementById('enCbWinnerStyleWrap');
    if (cbStyleWrap) cbStyleWrap.classList.toggle('hidden', enState.cbMapMode !== 'winner');
    const cbCurStyle =
      enState.cbMapWinnerStyle === 'solid' || enState.cbMapWinnerStyle === 'intensity'
        ? enState.cbMapWinnerStyle
        : 'default';
    document.querySelectorAll('.en-cb-win-style-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-cb-win-style') === cbCurStyle;
      btn.className = `en-cb-win-style-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-violet-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
    enPaintMap('cb', frame);
  }

  const flippedOpt = document.getElementById('enTableFilterFlippedOpt');
  if (flippedOpt) flippedOpt.classList.toggle('hidden', !bc.hasMv);
  if (!bc.hasMv && enState.tableFilter === 'flipped') {
    enState.tableFilter = 'all';
    const sel = document.getElementById('enTableFilterSelect');
    if (sel) sel.value = 'all';
  }

  document.querySelectorAll('.en-table-level-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-table-level') === enState.tableLevel;
    btn.className = `en-table-level-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  enSyncTableEntityButtons(bc.hasMv);
  const tblRegionSel = document.getElementById('enTableRegionSelect');
  if (tblRegionSel && tblRegionSel.value !== (enState.tableRegionFilter || 'all')) {
    tblRegionSel.value = enState.tableRegionFilter || 'all';
  }

  renderEnTimeSeriesChart(bc, frame);
  renderEnInspectorPanel(bc, frame);
  renderEnHighlights(bc, frame);
  renderElectionNightTableOnly(frame);
  renderEnTvChyron(bc, frame, embargo, proj, raceCall);
}

function renderEnMvScoreboard(bc, mv, embargo = null) {
  document.querySelectorAll('.en-board-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-board-tab') === enState.boardTab;
    btn.className = `en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  const isEmbargo = Boolean(embargo?.active);
  const thrText = bc.thresholdEnabled
    ? (mv.thresholdIgnored ? 'Baraj geçersiz (tüm partiler açık)' : `Baraj: %${enFmtPct(bc.thresholdPct, 1)}`)
    : 'Barajsız';
  document.getElementById('enMvThresholdNote').textContent = isEmbargo
    ? '🔒 Seçim Yayın Yasağı Aktif'
    : `${thrText} · %${enFmtPct(mv.nationalOpenPct, 1)} sandık`;

  const tbmmSortBy = enState.tbmmSortBy === 'vote' ? 'vote' : 'seats';
  document.querySelectorAll('#enMvScoreSortWrap .en-tbmm-sort-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-tbmm-sort') === tbmmSortBy;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.className = `en-tbmm-sort-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  const barEl = document.getElementById('enMvParliamentBar');
  const gridEl = document.getElementById('enMvScoreGrid');
  if (isEmbargo) {
    if (barEl) {
      barEl.innerHTML = '<div class="w-full h-full flex items-center justify-center text-[11px] font-bold text-amber-300 bg-amber-950/30">🔒 Seçim yayın yasağı kalkana kadar sonuçlar gizli</div>';
    }
    if (gridEl) {
      gridEl.innerHTML = '<div class="col-span-full rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-center text-xs text-slate-300">Seçim yasağı nedeniyle TBMM oy dağılımı ve sandalye sayıları yasak kalkana kadar gösterilmiyor.</div>';
    }
    return;
  }

  const isMergedJL = enIsJointListMerged(bc);
  const jlMainSet = new Set(isMergedJL ? (bc.jointListMainPartyIds || []) : []);
  const rawItems = enState.boardTab === 'alliance'
    ? enGetEffectiveAllianceBoard(mv, bc).map((b) => ({ id: b.id, name: b.short || b.name, color: b.color, pct: b.pct, seats: b.seats, passed: b.passed, isNjlPartner: false, isJlMain: false }))
    : enGetEffectivePartyBoard(mv, bc).map((x) => ({ id: x.id, name: x.party.short, color: x.party.color, pct: x.pct, seats: x.seats, passed: x.eligible, isNjlPartner: Boolean(x.isNjlPartner), isJlMain: isMergedJL && jlMainSet.has(x.id) && x.seats > 0 }));
  const sortedItems = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(rawItems, tbmmSortBy, {
        getId: (x) => x.id,
        getSeats: (x) => x.seats,
        getVal: (x) => x.pct,
        isDiger: (x) => enIsDigerId(x.id),
      })
    : rawItems.slice().sort((a, b) =>
        enDigerLastCmpById(a.id, b.id) ||
        (tbmmSortBy === 'seats'
          ? (b.seats - a.seats) || (b.pct - a.pct)
          : (b.pct - a.pct) || (b.seats - a.seats))
      );
  const scoreP2M = enState.boardTab === 'alliance' || isMergedJL ? {} : (mv.natJlP2M || {});
  const items = enState.boardTab === 'alliance' || isMergedJL
    ? sortedItems
    : enOrderWithJlPartners(sortedItems, scoreP2M, {
        getId: (x) => x.id,
        getSeats: (x) => x.seats,
        getVal: (x) => x.pct,
        isDiger: (x) => enIsDigerId(x.id),
        sortBy: tbmmSortBy,
      });

  if (barEl) {
    const mvSegments = items
      .filter((it) => it.seats > 0)
      .map((it) => ({
        id: it.id,
        pct: (it.seats / 600) * 100,
        color: it.color,
        title: `${it.name}: ${it.seats} MV`,
        label: '',
        className: 'h-full vote-dist-segment border-r border-slate-950/35',
      }));
    if (typeof syncStackedBarSegments === 'function') {
      syncStackedBarSegments(barEl, mvSegments, {
        emptyHtml: '<div class="w-full h-full flex items-center justify-center text-[10px] text-slate-400">İlk sandıkların açılması bekleniyor...</div>',
      });
    } else {
      barEl.innerHTML = mvSegments
        .map((s) => `<div style="width:${s.pct.toFixed(2)}%;background:${s.color}" title="${enEscapeHtml(s.title)}" class="h-full vote-dist-segment"></div>`)
        .join('') || '<div class="w-full h-full flex items-center justify-center text-[10px] text-slate-400">İlk sandıkların açılması bekleniyor...</div>';
    }
  }

  if (gridEl) {
    const mvBoardKey = `${bc.id}:${enState.boardTab}:${isMergedJL ? 'm' : 's'}`;
    const mvAllowZeroRoll = enCounterState.mvBoardKey === mvBoardKey;
    if (enCounterState.mvBoardKey !== mvBoardKey) {
      enClearCountersByPrefix('mv:');
      enCounterState.mvBoardKey = mvBoardKey;
    }
    const scoreItems = typeof slicePreservingJointListPartners === 'function'
      ? slicePreservingJointListPartners(items, 12, scoreP2M, (x) => x.id)
      : items.slice(0, 12);
    const mvGridHtml = () => {
      gridEl.innerHTML = scoreItems.map((it) => {
        const seatKey = `mv:seat:${mvBoardKey}:${it.id}`;
        const pctKey = `mv:pct:${mvBoardKey}:${it.id}`;
        const seatTrack = enTrackCounter(seatKey, it.seats, 'mvInt', { rollFromZeroIfNonZero: mvAllowZeroRoll });
        const pctTrack = enTrackCounter(pctKey, it.pct, 'pct2', { rollFromZeroIfNonZero: mvAllowZeroRoll });
        const fxEnabled = enState.effectMode !== 'off';
        const deltaChipHtml = fxEnabled && seatTrack.delta !== 0
          ? `<span class="en-delta-chip px-1 py-0.2 rounded text-[9px] font-black leading-tight border ${seatTrack.delta > 0 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-rose-500/20 text-rose-300 border-rose-500/40'}">${seatTrack.delta > 0 ? '+' : ''}${seatTrack.delta}</span>`
          : '';
        const cardFlashCls = !fxEnabled ? '' : seatTrack.delta > 0 ? 'en-card-flash-up' : seatTrack.delta < 0 ? 'en-card-flash-down' : '';
        const seatBumpCls = seatTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : seatTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
        const pctBumpCls = pctTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : pctTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
        const olBadge = it.isNjlPartner
          ? ' <span class="text-[8.5px] font-bold px-1 rounded bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/35" title="Ortak liste kontenjanı">OL</span>'
          : it.isJlMain
            ? ' <span class="text-[8.5px] font-bold px-1 rounded bg-fuchsia-500/25 text-fuchsia-100 border border-fuchsia-400/45" title="Ortak liste vekilleri birleşik gösteriliyor">OL+</span>'
            : '';
        return `
        <div data-rank-id="${enEscapeHtml(it.id)}" class="rank-flip-item rounded-lg bg-slate-900/90 border border-slate-800 p-2 flex flex-col justify-between gap-1 ${cardFlashCls}">
          <div class="flex items-center justify-between gap-1">
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${it.color}"></span>
              <span class="text-xs font-extrabold text-white truncate">${enEscapeHtml(it.name)}${olBadge}</span>
            </span>
            <span class="inline-flex items-center gap-1 shrink-0">
              ${deltaChipHtml}
              <span data-en-cnt-key="${enEscapeHtml(seatKey)}" data-en-cnt-fmt="mvInt" class="text-xs font-black text-amber-300 ${seatBumpCls}">${seatTrack.text}</span>
            </span>
          </div>
          <div class="flex items-baseline justify-between">
            <span data-en-cnt-key="${enEscapeHtml(pctKey)}" data-en-cnt-fmt="pct2" class="text-sm font-black text-white ${pctBumpCls}">${pctTrack.text}</span>
            <span class="text-[9.5px] ${it.isNjlPartner ? 'text-fuchsia-300' : it.passed ? 'text-emerald-400' : 'text-slate-500'}">${it.isNjlPartner ? 'Ortak Liste' : it.id === 'diger' ? 'Havuz' : it.passed ? 'Baraj Üstü' : 'Baraj Altı'}</span>
          </div>
          <div class="w-full h-1 rounded bg-slate-800 overflow-hidden">
            <div data-en-bar-key="${enEscapeHtml(pctKey)}" style="width:${Math.min(100, pctTrack.val).toFixed(1)}%;background:${it.color}" class="en-score-bar-fill h-full"></div>
          </div>
        </div>
      `;
      }).join('');
    };
    if (typeof animateRankReorder === 'function') {
      animateRankReorder(gridEl, `enMvScore:${bc.id}:${enState.boardTab}:${isMergedJL ? 'm' : 's'}`, mvGridHtml);
    } else {
      mvGridHtml();
    }
  }
}

function renderEnCbScoreboard(bc, cb, embargo = null, raceCall = null) {
  document.getElementById('enCbScoreTitle').textContent = bc.cbIsRunoff ? 'Cumhurbaşkanlığı 2. Tur Canlı Sonuçlar' : 'Cumhurbaşkanlığı 1. Tur Canlı Sonuçlar';
  const isEmbargo = Boolean(embargo?.active);
  const statusEl = document.getElementById('enCbScoreStatus');
  const barEl = document.getElementById('enCbVoteBar');
  const gridEl = document.getElementById('enCbScoreGrid');
  if (isEmbargo) {
    if (statusEl) statusEl.textContent = '🔒 Seçim Yayın Yasağı Aktif';
    if (barEl) {
      barEl.innerHTML = '<div class="w-full h-full flex items-center justify-center text-[11px] font-bold text-amber-300 bg-amber-950/30">🔒 Seçim yayın yasağı kalkana kadar sonuçlar gizli</div>';
    }
    if (gridEl) {
      gridEl.innerHTML = '<div class="col-span-full rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-center text-xs text-slate-300">Seçim yasağı nedeniyle Cumhurbaşkanlığı oy oranları yasak kalkana kadar gösterilmiyor.</div>';
    }
    return;
  }

  const top = cb.leader;
  if (statusEl) {
    if (!top || cb.nationalOpenPct <= 1e-6) {
      statusEl.textContent = 'Sandık bekleniyor';
      statusEl.className = 'text-[11px] font-bold text-slate-400 tabular-nums';
    } else if (raceCall?.cb?.called) {
      statusEl.textContent = raceCall.cb.headline;
      statusEl.className = `text-[11px] font-extrabold tabular-nums ${raceCall.cb.status === 'runoff_called' ? 'text-violet-300' : 'text-emerald-300'}`;
    } else if (top.val > 50) {
      statusEl.textContent = `${top.cand.name} %50+1 üstünde (%${enFmtPct(top.val, 2)})`;
      statusEl.className = 'text-[11px] font-bold text-amber-300 tabular-nums';
    } else {
      statusEl.textContent = `2. Tur sınırında · %${enFmtPct(cb.nationalOpenPct, 1)} sandık`;
      statusEl.className = 'text-[11px] font-bold text-amber-300 tabular-nums';
    }
  }

  if (barEl) {
    const cbSegments = cb.nationalRanked
      .filter((it) => Math.max(0, it.val) > 0.01)
      .map((it) => ({
        id: it.id || it.cand?.id || it.cand?.name,
        pct: Math.max(0, it.val),
        color: it.cand.color,
        title: `${it.cand.name}: %${enFmtPct(it.val, 2)}`,
        label: '',
        className: 'h-full vote-dist-segment border-r border-slate-950/35',
      }));
    if (typeof syncStackedBarSegments === 'function') {
      syncStackedBarSegments(barEl, cbSegments);
    } else {
      barEl.innerHTML = cbSegments
        .map((s) => `<div style="width:${s.pct.toFixed(2)}%;background:${s.color}" title="${enEscapeHtml(s.title)}" class="h-full vote-dist-segment"></div>`)
        .join('');
    }
  }

  if (gridEl) {
    const cbBoardKey = `${bc.id}:${bc.cbIsRunoff ? '2' : '1'}`;
    const cbAllowZeroRoll = enCounterState.cbBoardKey === cbBoardKey;
    if (enCounterState.cbBoardKey !== cbBoardKey) {
      enClearCountersByPrefix('cb:');
      enCounterState.cbBoardKey = cbBoardKey;
    }
    const cbGridHtml = () => {
      gridEl.innerHTML = cb.nationalRanked.map((it, idx) => {
        const cid = it.id || it.cand?.id || it.cand?.name;
        const pctKey = `cb:pct:${cbBoardKey}:${cid}`;
        const pctTrack = enTrackCounter(pctKey, it.val, 'pct2', { rollFromZeroIfNonZero: cbAllowZeroRoll, pulseMinDelta: 0.08, trackPctDelta: true });
        const fxEnabled = enState.effectMode !== 'off';
        const pctBumpCls = pctTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : pctTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
        const hasSigPctShift = fxEnabled && Math.abs(pctTrack.delta || 0) >= 0.15;
        const cbCardFlashCls = hasSigPctShift ? (pctTrack.delta > 0 ? 'en-card-flash-up' : 'en-card-flash-down') : '';
        const cbDeltaBadge = hasSigPctShift
          ? `<span class="en-delta-chip px-1 py-0.2 rounded text-[9px] font-black leading-tight border ${pctTrack.delta > 0 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-rose-500/20 text-rose-300 border-rose-500/40'}">${pctTrack.delta > 0 ? '+' : ''}${enFmtPct(pctTrack.delta, 1)}p</span>`
          : '';
        return `
        <div data-rank-id="${enEscapeHtml(cid)}" class="rank-flip-item rounded-lg bg-slate-900/90 border border-slate-800 p-2.5 space-y-1.5 ${cbCardFlashCls}">
          <div class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${it.cand.color}"></span>
              <span class="text-xs font-extrabold text-white truncate">${idx + 1}. ${enEscapeHtml(it.cand.name)}</span>
            </span>
            <span class="inline-flex items-center gap-1.5 shrink-0">
              ${cbDeltaBadge}
              <span data-en-cnt-key="${enEscapeHtml(pctKey)}" data-en-cnt-fmt="pct2" class="text-base font-black text-white ${pctBumpCls}">${pctTrack.text}</span>
            </span>
          </div>
          <div class="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
            <div data-en-bar-key="${enEscapeHtml(pctKey)}" style="width:${Math.min(100, pctTrack.val).toFixed(1)}%;background:${it.cand.color}" class="en-score-bar-fill h-full"></div>
          </div>
        </div>
      `;
      }).join('');
    };
    if (typeof animateRankReorder === 'function') {
      animateRankReorder(gridEl, `enCbScore:${bc.id}:${bc.cbIsRunoff ? '2' : '1'}`, cbGridHtml);
    } else {
      cbGridHtml();
    }
  }
}

function enFmtProjProb(prob) {
  const p = Math.max(0, Math.min(100, Number(prob) || 0));
  const r = Math.round(p);
  return r > 95 ? '%>95' : `%${r}`;
}

function enHasJointList(bc = enState.broadcast) {
  return Boolean(bc && bc.hasJointList);
}

function enIsJointListMerged(bc = enState.broadcast) {
  return enState.jointListSeatView === 'merged' && enHasJointList(bc);
}

function enGetEffectiveSeatsTotal(mv, bc = enState.broadcast) {
  if (!mv) return {};
  return enIsJointListMerged(bc) && mv.rawSeatsTotal ? mv.rawSeatsTotal : (mv.seatsTotal || {});
}

function enGetEffectiveUnitSeats(obj, bc = enState.broadcast) {
  if (!obj) return {};
  return enIsJointListMerged(bc) && obj.rawSeats ? obj.rawSeats : (obj.seats || {});
}

function enGetEffectiveRegionSeats(rr, bc = enState.broadcast) {
  if (!rr) return {};
  return enIsJointListMerged(bc) && rr.rawSeatsByParty ? rr.rawSeatsByParty : (rr.seatsByParty || {});
}

function enGetEffectivePartyBoard(mv, bc = enState.broadcast) {
  if (!mv) return [];
  return enIsJointListMerged(bc) && mv.rawPartyBoard ? mv.rawPartyBoard : (mv.partyBoard || []);
}

function enGetEffectiveAllianceBoard(mv, bc = enState.broadcast) {
  if (!mv) return [];
  return enIsJointListMerged(bc) && mv.rawAllianceBoard ? mv.rawAllianceBoard : (mv.allianceBoard || []);
}

function enGetEffectiveRegionMvRanked(rr, bc = enState.broadcast) {
  if (!rr) return [];
  return enIsJointListMerged(bc) && rr.rawMvRanked ? rr.rawMvRanked : (rr.mvRanked || []);
}

function enGetEffectiveRegionSeatLeader(rr, bc = enState.broadcast) {
  if (!rr) return null;
  return enIsJointListMerged(bc) ? (rr.rawMvLeaderSeats ?? rr.mvLeaderSeats ?? null) : (rr.mvLeaderSeats ?? null);
}

function enBuildPartnerToMain(detailsList, effSeats, votesMap, bc = enState.broadcast) {
  if (!bc || enIsJointListMerged(bc)) return {};
  const byPartner = {};
  for (const d of detailsList || []) {
    const mainPid = d?.mainPartyId;
    if (!mainPid || !d?.electedByParty) continue;
    for (const [spid, cntRaw] of Object.entries(d.electedByParty)) {
      const cnt = Number(cntRaw || 0);
      if (!spid || spid === mainPid || cnt <= 0 || enIsDigerId(spid)) continue;
      if (!byPartner[spid]) byPartner[spid] = { total: 0, byMain: {} };
      byPartner[spid].total += cnt;
      byPartner[spid].byMain[mainPid] = (byPartner[spid].byMain[mainPid] || 0) + cnt;
    }
  }
  const njlMap = bc.njlPartnerMap || {};
  const passiveMap = bc.passiveJlMap || {};
  const out = {};
  for (const [spid, info] of Object.entries(byPartner)) {
    if (info.total <= 0) continue;
    const totalSeats = Number(effSeats?.[spid] || 0);
    const votePct = Number(votesMap?.[spid] || 0);
    if (njlMap[spid] || passiveMap[spid] || totalSeats <= info.total || votePct <= 1e-6) {
      let bestMain = null;
      let bestCnt = -1;
      for (const [mPid, mCnt] of Object.entries(info.byMain)) {
        if (mCnt > bestCnt) {
          bestCnt = mCnt;
          bestMain = mPid;
        }
      }
      if (bestMain) out[spid] = bestMain;
    }
  }
  return out;
}

function enOrderWithJlPartners(items, partnerToMain, opts) {
  if (typeof orderItemsWithJointListPartners === 'function') {
    return orderItemsWithJointListPartners(items, partnerToMain, opts);
  }
  return Array.isArray(items) ? items.slice() : [];
}

function enGetEffectiveProvRanked(pr, bc = enState.broadcast) {
  if (!pr || !Array.isArray(pr.ranked)) return [];
  const merged = enIsJointListMerged(bc);
  const effSeats = enGetEffectiveUnitSeats(pr, bc);
  const list = pr.ranked
    .filter((x) => !merged || (!bc?.njlPartnerMap?.[x.id] && !bc?.passiveJlMap?.[x.id]))
    .map((x) => ({ ...x, seats: effSeats[x.id] || 0 }));
  if (merged) return list;
  const p2m = enBuildPartnerToMain(pr.jlDetails || [], effSeats, pr.simVotes || {}, bc);
  return enOrderWithJlPartners(list, p2m, {
    getId: (x) => x.id,
    getSeats: (x) => x.seats || 0,
    getVal: (x) => x.val || 0,
    isDiger: (x) => enIsDigerId(x.id),
  });
}

function enGetEffectiveProjItems(mvP, useAll, bc = enState.broadcast) {
  if (!mvP) return [];
  if (enIsJointListMerged(bc)) {
    return (useAll ? mvP.rawAllianceItems : mvP.rawPartyItems) || (useAll ? mvP.allianceItems : mvP.partyItems) || [];
  }
  return (useAll ? mvP.allianceItems : mvP.partyItems) || [];
}

function syncEnJointListSeatViewUI(bc = enState.broadcast) {
  const show = Boolean(bc && bc.hasMv && enHasJointList(bc));
  const cur = show && enState.jointListSeatView === 'merged' ? 'merged' : 'separate';
  document.querySelectorAll('.en-jl-seat-view-wrap').forEach((wrap) => {
    wrap.classList.toggle('hidden', !show);
  });
  document.querySelectorAll('.en-jl-seat-view-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-jl-seat-view') === cur;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.className = `en-jl-seat-view-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-fuchsia-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
}

function enGetBroadcastFinalTruth(bc) {
  if (!bc) return null;
  if (bc._finalTruth) return bc._finalTruth;
  const finalFr = evaluateBroadcastFrame(bc, bc.totalFrames);
  if (!finalFr) return null;

  let mvTruth = null;
  if (bc.hasMv && finalFr.mv) {
    const buildMvTruth = (pBoard, aBoard) => {
      const pLeader = enPickNonDiger(pBoard) || pBoard[0] || null;
      const aLeader = enPickNonDiger(aBoard) || aBoard[0] || null;
      return {
        party: {
          leaderId: pLeader ? pLeader.id : null,
          leaderSeats: pLeader ? (pLeader.seats || 0) : 0,
          seatsById: Object.fromEntries(pBoard.map((x) => [x.id, x.seats || 0])),
        },
        alliance: {
          leaderId: aLeader ? aLeader.id : null,
          leaderSeats: aLeader ? (aLeader.seats || 0) : 0,
          seatsById: Object.fromEntries(aBoard.map((x) => [x.id, x.seats || 0])),
        },
      };
    };
    const sepT = buildMvTruth(finalFr.mv.partyBoard || [], finalFr.mv.allianceBoard || []);
    const mrgT = buildMvTruth(finalFr.mv.rawPartyBoard || finalFr.mv.partyBoard || [], finalFr.mv.rawAllianceBoard || finalFr.mv.allianceBoard || []);
    mvTruth = {
      ...sepT,
      separate: sepT,
      merged: mrgT,
    };
  }

  let cbTruth = null;
  if (bc.hasCb && finalFr.cb) {
    const top = finalFr.cb.leader || finalFr.cb.nationalRanked?.[0] || null;
    const topVal = top ? (Number(top.val) || 0) : 0;
    const isRunoff = Boolean(bc.cbIsRunoff);
    const firstRoundWinnerId = !isRunoff && top && topVal > 50.0 ? top.id : null;
    const needsRunoff = !isRunoff && !firstRoundWinnerId;
    const runoffWinnerId = isRunoff && top ? top.id : null;
    cbTruth = {
      isRunoff,
      leaderId: top ? top.id : null,
      leaderVal: topVal,
      firstRoundWinnerId,
      needsRunoff,
      runoffWinnerId,
    };
  }

  bc._finalTruth = { mv: mvTruth, cb: cbTruth };
  return bc._finalTruth;
}

function computeEnRaceCall(bc, frame, proj) {
  if (!bc || !frame || !proj) return { primary: null, mv: null, cb: null };
  const openPct = Number(frame.overallOpenPct || 0);
  const truth = enGetBroadcastFinalTruth(bc);
  let mvCall = null;
  let cbCall = null;

  if (bc.hasMv && proj.mv) {
    const mvP = proj.mv;
    const mvOpenPct = Number(frame.mv?.nationalOpenPct ?? openPct);
    const useAll = enState.boardTab === 'alliance';
    const items = enGetEffectiveProjItems(mvP, useAll, bc);
    const leader = enPickNonDiger(items) || items[0];
    const tBranch = enIsJointListMerged(bc) ? (truth?.mv?.merged || truth?.mv) : (truth?.mv?.separate || truth?.mv);
    const finalMv = useAll ? tBranch?.alliance : tBranch?.party;
    if (leader && mvOpenPct > 1e-5) {
      const prob360Full = (leader.qualifiedProb || 0) >= 100 - 1e-9;
      const truth360Ok = Boolean(finalMv && finalMv.leaderId === leader.id && (finalMv.seatsById[leader.id] || 0) >= 360);
      const prob301Full = (leader.majorityProb || 0) >= 100 - 1e-9;
      const truth301Ok = Boolean(finalMv && finalMv.leaderId === leader.id && (finalMv.seatsById[leader.id] || 0) >= 301);
      const probNo301Full = items.length > 0 && items.every((it) => (it.majorityProb || 0) <= 1e-9);
      const truthNo301Ok = Boolean(finalMv && (finalMv.leaderSeats || 0) < 301);

      if ((mvP.isFinal && leader.projSeats >= 360) || (prob360Full && truth360Ok)) {
        mvCall = {
          called: true,
          status: 'majority_360',
          badge: `✓ ${leader.name} 360 ANAYASA ÇOĞUNLUĞU`,
          headline: `✓ ${leader.name} 360+ Anayasa Çoğunluğunu Sağladı (${leader.projSeats} MV)`,
          cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
        };
      } else if ((mvP.isFinal && leader.projSeats >= 301) || (prob301Full && truth301Ok)) {
        mvCall = {
          called: true,
          status: 'majority_301',
          badge: `✓ ${leader.name} 301 ÇOĞUNLUK İLANI`,
          headline: `✓ ${leader.name} TBMM 301 Çoğunluğunu Garantiledi (${leader.projSeats} MV)`,
          cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45',
        };
      } else if ((mvP.isFinal && leader.projSeats < 301) || (probNo301Full && truthNo301Ok)) {
        mvCall = {
          called: true,
          status: 'coalition_needed',
          badge: '🏛️ KOALİSYON GEREKLİ (<301)',
          headline: `🏛️ Tek başına 301 çıkmıyor — Koalisyon masası kuruluyor (Lider: ${leader.name} ${leader.projSeats} MV)`,
          cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/45',
        };
      } else {
        mvCall = {
          called: false,
          status: 'racing',
          badge: `⏳ ${leader.name} ÖNDE (${leader.projSeats} MV)`,
          headline: `${leader.name} önde · 301+ İhtimali: ${enFmtProjProb(leader.majorityProb)}`,
          cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
        };
      }
    }
  }

  if (bc.hasCb && proj.cb) {
    const cbP = proj.cb;
    const cbOpenPct = Number(frame.cb?.nationalOpenPct ?? openPct);
    const top1 = cbP.items?.[0];
    const finalCb = truth?.cb;
    if (top1 && cbOpenPct > 1e-5) {
      if (cbP.cbIsRunoff) {
        const probRunoffWinFull = (top1.leadProb || 0) >= 100 - 1e-9;
        const truthRunoffWinOk = Boolean(finalCb && finalCb.runoffWinnerId === top1.id);
        if (cbP.isFinal || (probRunoffWinFull && truthRunoffWinOk)) {
          cbCall = {
            called: true,
            status: 'runoff_winner',
            badge: `✓ ${top1.cand.name} SEÇİLDİ`,
            headline: `✓ ${top1.cand.name} 2. Turu Kazandı (%${enFmtPct(top1.projPct, 2)})`,
            cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
          };
        } else {
          cbCall = {
            called: false,
            status: 'racing',
            badge: `⏳ ${top1.cand.name} ÖNDE (%${enFmtPct(top1.projPct, 1)})`,
            headline: `${top1.cand.name} 2. Turda önde (Kazanma: ${enFmtProjProb(top1.leadProb)})`,
            cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
          };
        }
      } else {
        const probFirstWinFull = (top1.win50Plus1Prob || 0) >= 100 - 1e-9;
        const truthFirstWinOk = Boolean(finalCb && finalCb.firstRoundWinnerId === top1.id);
        const probRunoffFull = (cbP.runoffProb || 0) >= 100 - 1e-9;
        const truthRunoffOk = Boolean(finalCb && finalCb.needsRunoff);

        if ((cbP.isFinal && cbP.firstRoundFinishProb >= 50) || (probFirstWinFull && truthFirstWinOk)) {
          cbCall = {
            called: true,
            status: 'first_round_winner',
            badge: `✓ ${top1.cand.name} 1. TURDA KAZANDI`,
            headline: `✓ ${top1.cand.name} %50+1'i Aşarak 1. Turda Kazandı (%${enFmtPct(top1.projPct, 2)})`,
            cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
          };
        } else if ((cbP.isFinal && cbP.firstRoundFinishProb < 50) || (probRunoffFull && truthRunoffOk)) {
          cbCall = {
            called: true,
            status: 'runoff_called',
            badge: '✓ 2. TUR KESİNLEŞTİ',
            headline: `✓ %50+1 Aşılamıyor — Seçim 2. Tura Kaldı`,
            cls: 'bg-violet-500/25 text-violet-200 border-violet-400/50',
          };
        } else {
          cbCall = {
            called: false,
            status: 'racing',
            badge: `⏳ 1. TUR ${enFmtProjProb(cbP.firstRoundFinishProb)} · 2. TUR ${enFmtProjProb(cbP.runoffProb)}`,
            headline: `${top1.cand.name} %${enFmtPct(top1.projPct, 2)} · 1. Turda Bitiş: ${enFmtProjProb(cbP.firstRoundFinishProb)}`,
            cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
          };
        }
      }
    }
  }

  const primary = (cbCall && cbCall.called) ? cbCall : (mvCall && mvCall.called) ? mvCall : (cbCall || mvCall);
  return { primary, mv: mvCall, cb: cbCall };
}

function renderEnProjectionCard(bc, frame, embargo, proj, raceCall = null) {
  const card = document.getElementById('enProjectionCard');
  if (!card || !bc || !frame) return;

  const isEnabled = Boolean(bc.projEnabled);
  card.classList.toggle('hidden', !isEnabled);
  if (!isEnabled) return;

  const collapseEl = document.getElementById('enProjCollapse');
  const toggleBtn = document.getElementById('enProjToggleBtn');
  const isOpen = Boolean(enState.projPanelOpen);
  if (collapseEl) {
    collapseEl.classList.toggle('is-open', isOpen);
    collapseEl.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    const chevEl = toggleBtn.querySelector('[data-en-proj-chevron]');
    const lblEl = toggleBtn.querySelector('[data-en-proj-label]');
    if (chevEl) chevEl.classList.toggle('is-open', isOpen);
    if (lblEl) lblEl.textContent = isOpen ? 'Gizle' : 'Göster';
  }

  const titleEl = document.getElementById('enProjTitle');
  const badgeEl = document.getElementById('enProjConfBadge');
  const callBadgeEl = document.getElementById('enProjRaceCallBadge');
  const noteEl = document.getElementById('enProjMethodNote');
  const embargoBox = document.getElementById('enProjEmbargoBox');
  const contentWrap = document.getElementById('enProjContentWrap');
  const mvCol = document.getElementById('enProjMvCol');
  const cbCol = document.getElementById('enProjCbCol');

  if (titleEl) {
    titleEl.textContent = bc.hasMv && bc.hasCb
      ? '🎯 Canlı Final Projeksiyon & 301 / %50+1 Takibi'
      : bc.hasMv
        ? '🎯 Canlı TBMM Final Koltuk Projeksiyonu & 301 Takibi'
        : bc.cbIsRunoff
          ? '🎯 Canlı CB 2. Tur Final Projeksiyonu'
          : '🎯 Canlı CB Final & %50+1 Takibi';
  }

  const isEmbargo = Boolean(embargo?.active);
  if (embargoBox) embargoBox.classList.toggle('hidden', !isEmbargo);
  if (contentWrap) contentWrap.classList.toggle('hidden', isEmbargo);

  if (isEmbargo || !proj) {
    if (badgeEl) {
      badgeEl.textContent = '🔒 Seçim Yayın Yasağı Aktif';
      badgeEl.className = 'px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 tabular-nums';
    }
    if (callBadgeEl) callBadgeEl.classList.add('hidden');
    if (noteEl) noteEl.textContent = 'Yasak kalktığında güven aralığı açılır';
    return;
  }

  if (callBadgeEl) {
    const pCall = raceCall?.primary;
    if (pCall) {
      callBadgeEl.classList.remove('hidden');
      callBadgeEl.textContent = pCall.badge;
      callBadgeEl.className = `px-2 py-0.5 rounded text-[10.5px] font-extrabold border tabular-nums ${pCall.cls}`;
    } else {
      callBadgeEl.classList.add('hidden');
    }
  }

  const hasMvProj = Boolean(bc.hasMv && proj.mv);
  const hasCbProj = Boolean(bc.hasCb && proj.cb);
  const isFinal = Boolean((proj.mv && proj.mv.isFinal) || (proj.cb && proj.cb.isFinal));
  const halfPct = hasMvProj && hasCbProj
    ? Math.max(proj.mv.uncertaintyHalfPct || 0, proj.cb.uncertaintyHalfPct || 0)
    : hasMvProj
      ? (proj.mv.uncertaintyHalfPct || 0)
      : (proj.cb?.uncertaintyHalfPct || 0);

  if (badgeEl) {
    if (isFinal) {
      badgeEl.textContent = '✓ Kesinleşti (±%0,0)';
      badgeEl.className = 'px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 tabular-nums';
    } else if (proj.openPct < 15) {
      badgeEl.textContent = `±%${enFmtPct(halfPct, 1)} Güven Aralığı (Geniş)`;
      badgeEl.className = 'px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 tabular-nums';
    } else {
      badgeEl.textContent = `±%${enFmtPct(halfPct, 1)} Güven Aralığı (Daralıyor)`;
      badgeEl.className = 'px-2 py-0.5 rounded text-[10.5px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/35 tabular-nums';
    }
  }
  if (noteEl) {
    noteEl.textContent = isFinal
      ? '%100 sandık · Kesinleşmiş final dağılımı'
      : `%${enFmtPct(proj.openPct, 1)} sandık · P10–P90 bant, ince çizgi P5–P95`;
  }

  if (mvCol && cbCol) {
    if (hasMvProj && hasCbProj) {
      mvCol.className = 'xl:col-span-7 en-subcard p-3 space-y-2.5';
      cbCol.className = 'xl:col-span-5 en-subcard p-3 space-y-2.5';
    } else {
      mvCol.className = `xl:col-span-12 en-subcard p-3 space-y-2.5${hasMvProj ? '' : ' hidden'}`;
      cbCol.className = `xl:col-span-12 en-subcard p-3 space-y-2.5${hasCbProj ? '' : ' hidden'}`;
    }
  }

  if (hasMvProj) {
    const mvP = proj.mv;
    const useAll = enState.boardTab === 'alliance';
    const items = enGetEffectiveProjItems(mvP, useAll, bc);
    const projShownRaw = items.filter((it, idx) => idx < 5 || it.projSeats > 0);
    const projP2M = useAll || enIsJointListMerged(bc) ? {} : (frame.mv?.natJlP2M || {});
    const shown = typeof slicePreservingJointListPartners === 'function'
      ? slicePreservingJointListPartners(projShownRaw, 6, projP2M, (x) => x.id)
      : projShownRaw.slice(0, 6);
    const leader = enPickNonDiger(shown) || shown[0];
    const headEl = document.getElementById('enProjMvHeadStat');
    if (headEl) {
      if (!leader) {
        headEl.textContent = 'Veri bekleniyor';
      } else if (mvP.isFinal) {
        headEl.textContent = leader.projSeats >= 301
          ? `✓ ${leader.name} 301 Çoğunluğunu Sağladı (${leader.projSeats} MV)`
          : `Tek başına 301 yok (Lider: ${leader.name} ${leader.projSeats} MV)`;
      } else {
        headEl.textContent = `${useAll ? 'İttifak' : 'Lider'} 301+ İhtimali: ${leader.name} ${enFmtProjProb(leader.majorityProb)}`;
      }
    }

    const mvRowsEl = document.getElementById('enProjMvRows');
    if (mvRowsEl) {
      const majLinePct = ((301 / 600) * 100).toFixed(2);
      const projMvScope = `${bc.id}:${enState.boardTab}`;
      if (enCounterState.projMvKey !== projMvScope) {
        enClearCountersByPrefix('proj:mv:');
        enCounterState.projMvKey = projMvScope;
      }
      const renderProjMv = () => {
        mvRowsEl.innerHTML = shown.map((it) => {
          const projSeatKey = `proj:mv:${projMvScope}:${it.id}`;
          const projSeatTrack = enTrackCounter(projSeatKey, it.projSeats, 'mvInt');
          const projSeatBump = projSeatTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : projSeatTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
          const lowPct = Math.max(0, Math.min(100, (it.seatsLow / 600) * 100));
          const highPct = Math.max(lowPct, Math.min(100, (it.seatsHigh / 600) * 100));
          const p5Val = Number.isFinite(it.seatsP5) ? it.seatsP5 : it.seatsLow;
          const p95Val = Number.isFinite(it.seatsP95) ? it.seatsP95 : it.seatsHigh;
          const p5Pct = Math.max(0, Math.min(100, (p5Val / 600) * 100));
          const p95Pct = Math.max(p5Pct, Math.min(100, (p95Val / 600) * 100));
          const ptPct = Math.max(0, Math.min(100, (it.projSeats / 600) * 100));
          const widthPct = Math.max(0.8, highPct - lowPct);
          const p5p95WidthPct = Math.max(0.8, p95Pct - p5Pct);
          const majP = Math.round(it.majorityProb || 0);
          const seatRangeTxt = it.seatsLow === it.seatsHigh ? `${it.projSeats}` : `${it.seatsLow}–${it.seatsHigh}`;
          const seatP5P95Txt = p5Val === p95Val ? `${it.projSeats}` : `${p5Val}–${p95Val}`;
          const trackTitle = `P10–P90: ${seatRangeTxt} MV · P5–P95: ${seatP5P95Txt} MV`;
          const pctRangeTxt = mvP.isFinal || Math.abs(it.pctHigh - it.pctLow) < 0.05
            ? `%${enFmtPct(it.projPct, 1)}`
            : `%${enFmtPct(it.pctLow, 1)}–%${enFmtPct(it.pctHigh, 1)}`;
          const showThr = bc.thresholdEnabled && !frame.mv?.thresholdIgnored && it.id !== 'diger' && it.passProb > 0 && it.passProb < 99 && majP === 0;
          const probBadge = showThr
            ? `<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">Baraj ${enFmtProjProb(it.passProb)}</span>`
            : `<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                majP >= 50
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : majP > 0
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-800 text-slate-400 border border-slate-700'
              }">301+: ${enFmtProjProb(it.majorityProb)}</span>`;

          return `
            <div data-rank-id="${enEscapeHtml(it.id)}" class="rank-flip-item space-y-1">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="flex items-center gap-1.5 min-w-0">
                  <span class="w-2 h-2 rounded-sm shrink-0" style="background:${it.color}"></span>
                  <span class="font-extrabold text-white truncate">${enEscapeHtml(it.name)}</span>
                  <span class="text-slate-400 text-[10px]">${pctRangeTxt}</span>
                </span>
                <span class="flex items-center gap-1.5 shrink-0">
                  <span data-en-cnt-key="${enEscapeHtml(projSeatKey)}" data-en-cnt-fmt="mvInt" class="font-black text-amber-300 ${projSeatBump}">${projSeatTrack.text}</span>
                  <span class="text-[10px] text-slate-400">[${seatRangeTxt}]</span>
                  ${probBadge}
                </span>
              </div>
              <div class="relative w-full h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden" title="${trackTitle}">
                <div class="absolute top-1/2 -translate-y-1/2 h-[2px] rounded-full opacity-75 pointer-events-none" style="left:${p5Pct.toFixed(2)}%;width:${p5p95WidthPct.toFixed(2)}%;background:${it.color}"></div>
                <div class="absolute inset-y-0 rounded-full opacity-40" style="left:${lowPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;background:${it.color}"></div>
                <div class="absolute top-0 bottom-0 w-1 -translate-x-1/2 rounded-full shadow" style="left:${ptPct.toFixed(2)}%;background:${it.color}"></div>
                <div class="absolute top-0 bottom-0 w-[1.5px] bg-white/80 pointer-events-none" style="left:${majLinePct}%" title="301 Çoğunluk Sınırı"></div>
              </div>
            </div>
          `;
        }).join('');
      };
      if (typeof animateRankReorder === 'function') {
        animateRankReorder(mvRowsEl, `enProjMv:${bc.id}:${enState.boardTab}`, renderProjMv);
      } else {
        renderProjMv();
      }
    }
  }

  if (hasCbProj) {
    const cbP = proj.cb;
    const cbTitleEl = document.getElementById('enProjCbTitle');
    const cbHeadEl = document.getElementById('enProjCbHeadStat');
    const splitWrap = document.getElementById('enProjCbSplitWrap');
    const firstPct = Math.round(cbP.firstRoundFinishProb || 0);
    const runoffPct = Math.max(0, 100 - firstPct);

    if (cbTitleEl) {
      cbTitleEl.textContent = cbP.cbIsRunoff
        ? '🗳️ CB 2. Tur Final Tahmini'
        : '🗳️ Cumhurbaşkanlığı %50+1 & 2. Tur Takibi';
    }
    if (cbHeadEl) {
      const topC = cbP.items[0];
      if (cbP.cbIsRunoff) {
        cbHeadEl.textContent = cbP.isFinal
          ? `✓ ${topC?.cand?.name || ''} 2. Turu Kazandı`
          : topC
            ? `${topC.cand.name} Kazanma: ${enFmtProjProb(topC.leadProb)}`
            : '—';
      } else if (cbP.isFinal) {
        cbHeadEl.textContent = firstPct >= 50
          ? `✓ 1. Turda Seçildi (${topC?.cand?.name || ''})`
          : '2. Tura Kaldı (%50+1 aşılamadı)';
      } else {
        cbHeadEl.textContent = `1. Tur Bitiş: ${enFmtProjProb(cbP.firstRoundFinishProb)} · 2. Tur: ${enFmtProjProb(cbP.runoffProb)}`;
      }
    }
    if (splitWrap) {
      splitWrap.classList.toggle('hidden', Boolean(cbP.cbIsRunoff));
      if (!cbP.cbIsRunoff) {
        const fLbl = document.getElementById('enProjCbFirstRoundLbl');
        const rLbl = document.getElementById('enProjCbRunoffLbl');
        const fBar = document.getElementById('enProjCbFirstBar');
        const rBar = document.getElementById('enProjCbRunoffBar');
        if (fLbl) fLbl.textContent = `1. Turda %50+1: ${enFmtProjProb(cbP.firstRoundFinishProb)}`;
        if (rLbl) rLbl.textContent = `2. Tura Kalma: ${enFmtProjProb(cbP.runoffProb)}`;
        if (fBar) fBar.style.width = `${firstPct}%`;
        if (rBar) rBar.style.width = `${runoffPct}%`;
      }
    }

    const cbRowsEl = document.getElementById('enProjCbRows');
    if (cbRowsEl) {
      const projCbScope = `${bc.id}:${cbP.cbIsRunoff ? '2' : '1'}`;
      if (enCounterState.projCbKey !== projCbScope) {
        enClearCountersByPrefix('proj:cb:');
        enCounterState.projCbKey = projCbScope;
      }
      const renderProjCb = () => {
        cbRowsEl.innerHTML = cbP.items.map((it) => {
          const cid = it.id || it.cand?.id || it.cand?.name;
          const projCbKey = `proj:cb:${projCbScope}:${cid}`;
          const projCbTrack = enTrackCounter(projCbKey, it.projPct, 'pct2');
          const projCbBump = projCbTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : projCbTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
          const lowPct = Math.max(0, Math.min(100, it.pctLow));
          const highPct = Math.max(lowPct, Math.min(100, it.pctHigh));
          const p5Val = Number.isFinite(it.pctP5) ? it.pctP5 : it.pctLow;
          const p95Val = Number.isFinite(it.pctP95) ? it.pctP95 : it.pctHigh;
          const p5Pct = Math.max(0, Math.min(100, p5Val));
          const p95Pct = Math.max(p5Pct, Math.min(100, p95Val));
          const ptPct = Math.max(0, Math.min(100, it.projPct));
          const widthPct = Math.max(0.8, highPct - lowPct);
          const p5p95WidthPct = Math.max(0.8, p95Pct - p5Pct);
          const rawWinProb = cbP.cbIsRunoff ? (it.leadProb || 0) : (it.win50Plus1Prob || 0);
          const winP = Math.round(rawWinProb);
          const rangeTxt = cbP.isFinal || Math.abs(it.pctHigh - it.pctLow) < 0.05
            ? `%${enFmtPct(it.projPct, 2)}`
            : `[%${enFmtPct(it.pctLow, 1)}–%${enFmtPct(it.pctHigh, 1)}]`;
          const p5p95Txt = cbP.isFinal || Math.abs(p95Val - p5Val) < 0.05
            ? `%${enFmtPct(it.projPct, 2)}`
            : `%${enFmtPct(p5Val, 1)}–%${enFmtPct(p95Val, 1)}`;
          const p10p90Txt = cbP.isFinal || Math.abs(it.pctHigh - it.pctLow) < 0.05
            ? `%${enFmtPct(it.projPct, 2)}`
            : `%${enFmtPct(it.pctLow, 1)}–%${enFmtPct(it.pctHigh, 1)}`;
          const trackTitle = `P10–P90: ${p10p90Txt} · P5–P95: ${p5p95Txt}`;
          const winLbl = cbP.cbIsRunoff ? `Kazanma: ${enFmtProjProb(rawWinProb)}` : `%50+1: ${enFmtProjProb(rawWinProb)}`;

          return `
            <div data-rank-id="${enEscapeHtml(cid)}" class="rank-flip-item space-y-1">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="flex items-center gap-1.5 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${it.cand.color}"></span>
                  <span class="font-extrabold text-white truncate">${enEscapeHtml(it.cand.name)}</span>
                </span>
                <span class="flex items-center gap-1.5 shrink-0">
                  <span data-en-cnt-key="${enEscapeHtml(projCbKey)}" data-en-cnt-fmt="pct2" class="font-black text-white ${projCbBump}">${projCbTrack.text}</span>
                  <span class="text-[10px] text-slate-400">${rangeTxt}</span>
                  <span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                    winP >= 50
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : winP > 0
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }">${winLbl}</span>
                </span>
              </div>
              <div class="relative w-full h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden" title="${trackTitle}">
                <div class="absolute top-1/2 -translate-y-1/2 h-[2px] rounded-full opacity-75 pointer-events-none" style="left:${p5Pct.toFixed(2)}%;width:${p5p95WidthPct.toFixed(2)}%;background:${it.cand.color}"></div>
                <div class="absolute inset-y-0 rounded-full opacity-40" style="left:${lowPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;background:${it.cand.color}"></div>
                <div class="absolute top-0 bottom-0 w-1 -translate-x-1/2 rounded-full shadow" style="left:${ptPct.toFixed(2)}%;background:${it.cand.color}"></div>
                <div class="absolute top-0 bottom-0 w-[1.5px] bg-white/85 pointer-events-none" style="left:50%" title="%50+1 Sınırı"></div>
              </div>
            </div>
          `;
        }).join('');
      };
      if (typeof animateRankReorder === 'function') {
        animateRankReorder(cbRowsEl, `enProjCb:${bc.id}:${cbP.cbIsRunoff ? '2' : '1'}`, renderProjCb);
      } else {
        renderProjCb();
      }
    }
  }
}

function renderEnTvChyron(bc, frame, embargo, proj, raceCall = null) {
  const bar = document.getElementById('enTvChyronBar');
  if (!bar || !bc || !frame) return;
  const openEl = document.getElementById('enTvChyronOpenPct');
  const clockEl = document.getElementById('enTvChyronClock');
  const tagEl = document.getElementById('enTvChyronTag');
  const textEl = document.getElementById('enTvChyronText');
  const exitBtn = document.getElementById('enTvExitBarBtn');

  if (openEl) openEl.textContent = `%${enFmtPct(frame.overallOpenPct, 1)} Sandık`;
  if (clockEl) clockEl.textContent = enFormatClock(enState.continuousPos);
  if (exitBtn) exitBtn.classList.toggle('hidden', !enState.tvMode);

  if (!enState.tvMode) return;

  if (embargo?.active) {
    if (tagEl) tagEl.textContent = 'YAYIN YASAĞI';
    if (textEl) {
      textEl.textContent = embargo.mode === 'pct'
        ? `Oyların %${enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0)}'i girilene kadar sonuçlar gizli (Açılan sandık: %${enFmtPct(frame.overallOpenPct, 1)})`
        : `Seçim yasağı sürüyor · Saat ${embargo.timeStr} hedefine kalan: ${enFormatClockCountdownHMS(embargo.remainingBroadcastMin)}`;
    }
    return;
  }

  const visibleMs = (bc.milestones || []).filter((m) => m.frameIdx <= frame.frameIdx);
  const latestM = visibleMs.length > 0 ? visibleMs[visibleMs.length - 1] : null;
  const parts = [];
  if (raceCall?.primary?.called) parts.push(raceCall.primary.headline);
  if (latestM?.text) parts.push(latestM.text);
  if (proj?.mv) {
    const mvList = enState.boardTab === 'alliance' ? proj.mv.allianceItems : proj.mv.partyItems;
    const l = enPickNonDiger(mvList) || mvList?.[0];
    if (l) {
      parts.push(`TBMM Projeksiyon: ${l.name} ${l.projSeats} MV (301+: ${enFmtProjProb(l.majorityProb)})`);
    }
  }
  if (proj?.cb?.items?.[0]) {
    const c = proj.cb.items[0];
    parts.push(
      proj.cb.cbIsRunoff
        ? `CB 2. Tur Projeksiyon: ${c.cand.name} %${enFmtPct(c.projPct, 2)}`
        : `CB %50+1: ${c.cand.name} %${enFmtPct(c.projPct, 1)} · 1. Turda Bitiş ${enFmtProjProb(proj.cb.firstRoundFinishProb)}`
    );
  }
  if (frame.regionResults) {
    const activeReg = EN_GEO_REGIONS.map((r) => frame.regionResults[r.id]).find((rr) => rr && rr.openedVotes > 1e-9 && (Math.abs(rr.waveVal) >= 1 || Math.abs(rr.shockVal) >= 0.05));
    const leadReg = activeReg || EN_GEO_REGIONS.map((r) => frame.regionResults[r.id]).filter((rr) => rr && rr.openedVotes > 1e-9).sort((a, b) => b.openPct - a.openPct)[0];
    if (leadReg?.leader) {
      parts.push(`${leadReg.short}: %${enFmtPct(leadReg.openPct, 0)} sandık · ${leadReg.leader.short || leadReg.leader.name} %${enFmtPct(leadReg.leader.val, 1)}`);
    }
  }

  if (tagEl) {
    tagEl.textContent = enState.continuousPos >= 1 - 1e-6
      ? 'KESİN SONUÇ'
      : raceCall?.primary?.called
        ? 'ÇAĞRI İLANI'
        : 'SON DAKİKA';
  }
  if (textEl) {
    textEl.textContent = parts.length > 0
      ? parts.join('  •  ')
      : 'İlçe ve illerden gelen sandık verileri canlı yayına aktarılıyor...';
  }
}

function enBuildAllianceBlocks(bc) {
  if (!bc) return { blocks: [], blockById: {}, hasAlliances: false };
  if (bc._enTableAllianceCtx) return bc._enTableAllianceCtx;
  const blocks = [];
  const cov = new Set();
  const njlMap = bc.njlPartnerMap || {};
  let hasAlliances = false;
  for (const all of (bc.alliances || [])) {
    const mems = (all.members || []).filter((m) => m !== 'diger' && bc.partyById?.[m] && !cov.has(m));
    if (!mems.length) continue;
    mems.forEach((m) => cov.add(m));
    hasAlliances = true;
    blocks.push({
      id: all.id,
      name: all.name,
      short: all.name,
      color: all.color,
      members: mems,
      isAlliance: true,
    });
  }
  for (const p of (bc.parties || [])) {
    if (cov.has(p.id) || njlMap[p.id]) continue;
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
  const ctx = {
    blocks,
    blockById: Object.fromEntries(blocks.map((b) => [b.id, b])),
    hasAlliances,
  };
  bc._enTableAllianceCtx = ctx;
  return ctx;
}

function enEvalAllianceBlocks(simVotes, baseVotes, seatsObj, blocks) {
  const ranked = blocks
    .map((b) => {
      let val = 0;
      let base = 0;
      let seats = 0;
      for (let i = 0; i < b.members.length; i++) {
        const m = b.members[i];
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
    .sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val);

  let baseWinner = null;
  let bestBase = -1;
  if (baseVotes) {
    for (let i = 0; i < ranked.length; i++) {
      if (enIsDigerId(ranked[i].id)) continue;
      if (ranked[i].base > bestBase) {
        bestBase = ranked[i].base;
        baseWinner = ranked[i];
      }
    }
    if (!baseWinner) baseWinner = ranked[0] || null;
  }
  const winner = enPickNonDiger(ranked);
  return {
    ranked,
    winner,
    baseWinner,
    flipped: Boolean(winner && !enIsDigerId(winner.id) && baseWinner && !enIsDigerId(baseWinner.id) && winner.id !== baseWinner.id),
  };
}

function enSyncTableEntityButtons(isMv) {
  const tblSwitch = document.getElementById('enTableEntitySwitch');
  if (tblSwitch) tblSwitch.classList.toggle('hidden', !isMv);
  const mode = enState.tableEntityMode === 'alliance' ? 'alliance' : 'party';
  document.querySelectorAll('.en-table-entity-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-table-entity') === mode;
    btn.className = `en-table-entity-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
}

function renderEnEntitySwitchMarkup(compact = false) {
  const mode = enState.tableEntityMode === 'alliance' ? 'alliance' : 'party';
  const pad = compact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-0.5 text-[10.5px]';
  return `<div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 shrink-0">
    <button type="button" data-en-table-entity="party" class="en-table-entity-btn ${pad} rounded font-bold transition ${mode === 'party' ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}">Parti</button>
    <button type="button" data-en-table-entity="alliance" class="en-table-entity-btn ${pad} rounded font-bold transition ${mode === 'alliance' ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}">İttifak</button>
  </div>`;
}

function renderEnTbmmSortSwitchMarkup(compact = false) {
  const sortBy = enState.tbmmSortBy === 'vote' ? 'vote' : 'seats';
  const pad = compact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-0.5 text-[10.5px]';
  return `<div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 shrink-0" title="Sıralama ölçütü">
    <button type="button" data-en-tbmm-sort="vote" aria-pressed="${sortBy === 'vote' ? 'true' : 'false'}" class="en-tbmm-sort-btn ${pad} rounded font-bold transition ${sortBy === 'vote' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}">Oy</button>
    <button type="button" data-en-tbmm-sort="seats" aria-pressed="${sortBy === 'seats' ? 'true' : 'false'}" class="en-tbmm-sort-btn ${pad} rounded font-bold transition ${sortBy === 'seats' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}">MV</button>
  </div>`;
}

function renderEnInspectorPanel(bc, frame) {
  const panel = document.getElementById('enInspectorPanel');
  if (!panel) return;
  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const rawPid = enState.selectedProvinceId !== null && enState.selectedProvinceId !== undefined ? Number(enState.selectedProvinceId) : null;
  const pid = rawPid && PROVINCE_MAP[rawPid] ? rawPid : null;
  const prov = pid ? PROVINCE_MAP[pid] : null;
  const regs = pid && typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(pid) : null;
  const regObj = pid && bc.hasMv && enState.selectedRegionId && regs ? regs.find((r) => r.id === enState.selectedRegionId) : null;
  const dIdx = pid && enState.selectedDistrictId ? bc.distIndexById[enState.selectedDistrictId] : undefined;
  const distMeta = pid && dIdx !== undefined && bc.districts[dIdx].provId === pid ? bc.districts[dIdx] : null;
  const isAllMode = Boolean(bc.hasMv && enState.tableEntityMode === 'alliance');
  const tbmmSortBy = enState.tbmmSortBy === 'vote' ? 'vote' : 'seats';
  const allCtx = isAllMode ? enBuildAllianceBlocks(bc) : null;

  // Bölgesel Bakış: Odaklanmış coğrafi bölge sonucu ve bölgedeki iller
  const anyGeoRegMode = enState.mapLevel === 'region';
  const focusGeoReg = anyGeoRegMode && enState.mapRegionFocus && enState.mapRegionFocus !== 'all' ? enState.mapRegionFocus : null;
  if (focusGeoReg && enState.regionSideView && !enState.zoomedProvinceId && !distMeta && !regObj && frame.regionResults?.[focusGeoReg]) {
    const rr = frame.regionResults[focusGeoReg];
    const regProvs = PROVINCES
      .filter((p) => (p.region || 'Marmara') === focusGeoReg)
      .slice()
      .sort((a, b) => (b.mv - a.mv) || (b.votes - a.votes));
    const geoMvSnap = typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(panel, 'enInspGeoMv', `enInsp:geo:${focusGeoReg}:mv:${bc.id}:${isAllMode ? 'all' : 'pty'}`, '#enInspGeoMvBody')
      : null;
    const geoCbSnap = typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(panel, 'enInspGeoCb', `enInsp:geo:${focusGeoReg}:cb:${bc.id}:${bc.cbIsRunoff ? '2' : '1'}`, '#enInspGeoCbBody')
      : null;
    const effGeoMvRanked = enGetEffectiveRegionMvRanked(rr, bc);
    const effGeoSeats = enGetEffectiveRegionSeats(rr, bc);
    const geoP2M = !isAllMode
      ? enBuildPartnerToMain(
          regProvs.flatMap((p) => frame.mv?.provinceResults?.[p.id]?.jlDetails || []),
          effGeoSeats,
          rr.mvSimVotes || {},
          bc
        )
      : {};
    const geoMvRows = bc.hasMv && effGeoMvRanked.length > 0
      ? (isAllMode && allCtx
        ? (() => {
            const allMapped = enEvalAllianceBlocks(rr.mvSimVotes, rr.mvBaseVotes, effGeoSeats, allCtx.blocks).ranked.map((item) => ({
              id: item.id,
              short: item.block.short,
              color: item.block.color,
              val: item.val,
              seats: item.seats,
              title: item.block.isAlliance ? item.block.members.map((m) => bc.partyById[m]?.short || m).join(' + ') : '',
            }));
            const sortedAll = typeof sortElectionResultRows === 'function'
              ? sortElectionResultRows(allMapped, tbmmSortBy, {
                  getId: (x) => x.id,
                  getSeats: (x) => x.seats || 0,
                  getVal: (x) => x.val || 0,
                  isDiger: (x) => enIsDigerId(x.id),
                })
              : allMapped;
            return sortedAll.slice(0, 10);
          })()
        : (() => {
            const sortedGeo = typeof sortElectionResultRows === 'function'
              ? sortElectionResultRows(effGeoMvRanked, tbmmSortBy, {
                  getId: (x) => x.id,
                  getSeats: (x) => x.seats || 0,
                  getVal: (x) => x.val || 0,
                  isDiger: (x) => enIsDigerId(x.id),
                })
              : effGeoMvRanked;
            const orderedGeo = enOrderWithJlPartners(sortedGeo, geoP2M, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => enIsDigerId(x.id),
              sortBy: tbmmSortBy,
            });
            const slicedGeo = typeof slicePreservingJointListPartners === 'function'
              ? slicePreservingJointListPartners(orderedGeo, 10, geoP2M, (x) => x.id)
              : orderedGeo.slice(0, 10);
            return slicedGeo.map((r) => ({ ...r, title: '' }));
          })())
      : [];
    const inspGeoScope = `geo:${bc.id}:${focusGeoReg}:${isAllMode ? 'a' : 'p'}`;
    if (enCounterState.inspScopeKey !== inspGeoScope) {
      enClearCountersByPrefix('insp:');
      enCounterState.inspScopeKey = inspGeoScope;
    }
    const mvTbl = geoMvRows.length > 0 ? `
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-1 flex-wrap">
          <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🏛️ Bölge TBMM Dağılımı</div>
          <div class="flex items-center gap-1 shrink-0">
            ${renderEnTbmmSortSwitchMarkup(true)}
            ${renderEnEntitySwitchMarkup(true)}
          </div>
        </div>
        <table class="w-full text-[11px] tabular-nums border-collapse">
          <thead>
            <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
              <th class="py-1 text-left">${isAllMode ? 'İttifak' : 'Parti'}</th>
              <th data-en-tbmm-sort="vote" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'vote' ? 'text-white' : ''}">Oy${tbmmSortBy === 'vote' ? ' ↓' : ''}</th>
              <th data-en-tbmm-sort="seats" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'seats' ? 'text-white' : ''}">MV${tbmmSortBy === 'seats' ? ' ↓' : ''}</th>
            </tr>
          </thead>
          <tbody id="enInspGeoMvBody" class="divide-y divide-slate-800/70">
            ${geoMvRows.map((r) => {
              const rowId = r.id || r.short;
              const geoMvPctKey = `insp:geo:${focusGeoReg}:${isAllMode ? 'a' : 'p'}:mv:pct:${rowId}`;
              const geoMvSeatKey = `insp:geo:${focusGeoReg}:${isAllMode ? 'a' : 'p'}:mv:seat:${rowId}`;
              const geoPctTrack = enTrackCounter(geoMvPctKey, r.val, 'pct2');
              const geoSeatTrack = enTrackCounter(geoMvSeatKey, r.seats, 'intDash');
              const geoSeatBump = geoSeatTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : geoSeatTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
              return `
              <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item" ${r.title ? `title="${enEscapeHtml(r.title)}"` : ''}>
                <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.short)}</span></td>
                <td data-en-cnt-key="${enEscapeHtml(geoMvPctKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${geoPctTrack.text}</td>
                <td class="py-1 text-right font-black text-amber-300"><span data-en-cnt-key="${enEscapeHtml(geoMvSeatKey)}" data-en-cnt-fmt="intDash" class="${geoSeatBump}">${geoSeatTrack.text}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '';
    const cbTbl = bc.hasCb && (rr.cbRanked || []).length > 0 ? `
      <div class="space-y-1">
        <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🗳️ Bölge Cumhurbaşkanlığı</div>
        <table class="w-full text-[11px] tabular-nums border-collapse">
          <thead>
            <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
              <th class="py-1 text-left">Aday</th>
              <th class="py-1 text-right">Oy Oranı</th>
            </tr>
          </thead>
          <tbody id="enInspGeoCbBody" class="divide-y divide-slate-800/70">
            ${rr.cbRanked.map((r) => {
              const rowId = r.id || r.name;
              const geoCbKey = `insp:geo:${focusGeoReg}:cb:pct:${rowId}`;
              const geoCbTrack = enTrackCounter(geoCbKey, r.val, 'pct2');
              return `
              <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item">
                <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
                <td data-en-cnt-key="${enEscapeHtml(geoCbKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${geoCbTrack.text}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '';
    const provBtnsHtml = regProvs.map((p) => {
      const prMv = bc.hasMv ? frame.mv?.provinceResults?.[p.id] : null;
      const prCb = !prMv && bc.hasCb ? frame.cb?.provinceResults?.[p.id] : null;
      const pr = prMv || prCb;
      let dotCol = '#475569';
      if (!embargo.active && pr && pr.openedVotes > 1e-9) {
        if (prMv && isAllMode && allCtx) {
          dotCol = enEvalAllianceBlocks(prMv.simVotes, null, null, allCtx.blocks).winner?.block?.color || '#64748b';
        } else if (pr.winnerId) {
          dotCol = prMv ? (bc.partyById[pr.winnerId]?.color || '#64748b') : (bc.cbCandById[pr.winnerId]?.color || '#64748b');
        }
      }
      return `<button type="button" data-en-insp-reg-prov="${p.id}" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-sky-400 text-[10px] font-bold text-slate-200 transition">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${dotCol}"></span>
        <span>${enEscapeHtml(p.name)}</span>
        ${bc.hasMv ? `<span class="text-slate-400 font-semibold">${p.mv}</span>` : ''}
      </button>`;
    }).join('');
    const subTxt = embargo.active
      ? `${rr.provCount} İl · Seçim Yasağı Aktif`
      : `${rr.provCount} İl${bc.hasMv ? ` · ${rr.totalSeats} MV` : ''} · ${enFmtInt(rr.openedVotes)} açılan oy`;

    panel.innerHTML = `
      <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
        <div class="min-w-0">
          <div class="text-sm font-extrabold text-white truncate flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${rr.color}"></span>
            <span class="truncate">${enEscapeHtml(rr.id)} Bölgesi</span>
          </div>
          <div class="text-[11px] ${embargo.active ? 'text-amber-300' : 'text-slate-400'} tabular-nums">${enEscapeHtml(subTxt)}</div>
        </div>
        <button type="button" id="enInspectorBackAllRegBtn" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-200 border border-slate-700 shrink-0">← Tüm Bölgeler</button>
      </div>
      <div class="space-y-1 tabular-nums">
        <div class="flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-semibold">Açılan Sandık</span>
          <span class="font-extrabold text-emerald-400">%${enFmtPct(rr.openPct, 1)}</span>
        </div>
        <div class="w-full h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
          <div style="width:${Math.min(100, rr.openPct).toFixed(1)}%" class="h-full bg-emerald-500 transition-all duration-150"></div>
        </div>
      </div>
      ${embargo.active
        ? '<div class="rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-xs text-amber-200 text-center">🔒 Seçim yayın yasağı kalkana kadar bu bölgenin oy ve sandalye verileri gizlenir.</div>'
        : rr.openedVotes <= 1e-9
          ? '<div class="text-xs text-slate-400 py-4 text-center">Bu bölgede henüz açılan sandık yok.</div>'
          : `<div class="grid grid-cols-1 ${bc.hasMv && bc.hasCb ? 'md:grid-cols-2' : ''} gap-3">${mvTbl}${cbTbl}</div>`
      }
      <div class="pt-2 border-t border-slate-800 space-y-1.5">
        <div class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Bölgedeki İller (${regProvs.length}) — İlçeler için tıklayın</div>
        <div class="flex flex-wrap gap-1">${provBtnsHtml}</div>
      </div>
    `;
    if (typeof playRankSnapshot === 'function') {
      playRankSnapshot(geoMvSnap);
      playRankSnapshot(geoCbSnap);
    }

    panel.querySelector('#enInspectorBackAllRegBtn')?.addEventListener('click', enResetGeoRegionFocus);
    panel.querySelectorAll('[data-en-insp-reg-prov]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pidBtn = Number(btn.getAttribute('data-en-insp-reg-prov'));
        if (pidBtn) enSelectProvince(pidBtn, true);
      });
    });
    panel.querySelectorAll('.en-table-entity-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        enState.tableEntityMode = btn.getAttribute('data-en-table-entity') === 'alliance' ? 'alliance' : 'party';
        renderElectionNightFrame();
      });
    });
    panel.querySelectorAll('[data-en-tbmm-sort]').forEach((el) => {
      el.addEventListener('click', () => {
        const nextSort = el.getAttribute('data-en-tbmm-sort') === 'seats' ? 'seats' : 'vote';
        if (enState.tbmmSortBy === nextSort) return;
        enState.tbmmSortBy = nextSort;
        renderElectionNightFrame();
      });
    });
    return;
  }

  // Hiçbir il seçili değilse: Türkiye Geneli özet sonuçlarını göster
  if (!pid || !prov) {
    const openPct = Number((bc.hasMv ? frame.mv?.nationalOpenPct : frame.cb?.nationalOpenPct) ?? frame.overallOpenPct ?? 0);
    const openVotes = bc.hasMv ? (frame.mv?.natOpenedVotes || 0) : (frame.cb?.natOpenedVotes || 0);
    const scopeSub = embargo.active
      ? `81 İl · ${bc.hasMv ? '600 MV · ' : ''}Seçim Yasağı Aktif`
      : `81 İl · ${bc.hasMv ? '600 MV · ' : ''}${enFmtInt(openVotes)} açılan oy`;

    let natBaseVotes = bc.sim?.effectiveNationalBase || null;
    if (!natBaseVotes && bc.hasMv && bc.sim?.provinceResults) {
      const sums = {};
      let totW = 0;
      for (const pItem of PROVINCES) {
        const eb = bc.sim.provinceResults[pItem.id]?.effBase;
        const w = bc.sim.provinceResults[pItem.id]?.votes || pItem.votes || 0;
        if (!eb || w <= 0) continue;
        totW += w;
        for (const k of Object.keys(eb)) {
          sums[k] = (sums[k] || 0) + (eb[k] || 0) * w;
        }
      }
      if (totW > 0) {
        natBaseVotes = {};
        for (const k of Object.keys(sums)) natBaseVotes[k] = sums[k] / totW;
      }
    }

    let mvRows = [];
    let cbRows = [];
    let natAllEv = null;
    let topMvVoteRow = null;
    if (bc.hasMv && frame.mv) {
      const effNatSeats = enGetEffectiveSeatsTotal(frame.mv, bc);
      const mergedJL = enIsJointListMerged(bc);
      if (isAllMode && allCtx) {
        natAllEv = enEvalAllianceBlocks(frame.mv.natVotes, natBaseVotes, effNatSeats, allCtx.blocks);
        const allMapped = natAllEv.ranked.map((item) => ({
          id: item.id,
          name: item.block.short,
          color: item.block.color,
          base: natBaseVotes ? item.base : null,
          val: item.val,
          seats: item.seats,
          title: item.block.isAlliance ? item.block.members.map((m) => bc.partyById[m]?.short || m).join(' + ') : '',
        }));
        topMvVoteRow = enPickNonDiger(allMapped) || allMapped[0] || null;
        mvRows = typeof sortElectionResultRows === 'function'
          ? sortElectionResultRows(allMapped, tbmmSortBy, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => enIsDigerId(x.id),
            })
          : allMapped;
      } else {
        const mvRowsBase = bc.parties
          .filter((p) => (!bc.njlPartnerMap[p.id] && !bc.passiveJlMap?.[p.id]) || (!mergedJL && (effNatSeats[p.id] || 0) > 0))
          .map((p) => ({
            id: p.id,
            name: p.short,
            color: p.color,
            base: natBaseVotes ? (natBaseVotes[p.id] || 0) : null,
            val: frame.mv.natVotes?.[p.id] || 0,
            seats: effNatSeats[p.id] || 0,
            title: '',
          }));
        const mvVoteSorted = mvRowsBase.slice().sort((a, b) => enDigerLastCmpById(a.id, b.id) || b.val - a.val || b.seats - a.seats);
        topMvVoteRow = enPickNonDiger(mvVoteSorted) || mvVoteSorted[0] || null;
        const mvRowsRaw = typeof sortElectionResultRows === 'function'
          ? sortElectionResultRows(mvRowsBase, tbmmSortBy, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => enIsDigerId(x.id),
            })
          : mvVoteSorted;
        mvRows = enOrderWithJlPartners(mvRowsRaw, mergedJL ? {} : (frame.mv.natJlP2M || {}), {
          getId: (x) => x.id,
          getSeats: (x) => x.seats || 0,
          getVal: (x) => x.val || 0,
          isDiger: (x) => enIsDigerId(x.id),
          sortBy: tbmmSortBy,
        });
      }
    }
    if (bc.hasCb && frame.cb) {
      cbRows = (frame.cb.nationalRanked || []).map((x) => ({
        id: x.id || x.cand?.id || x.cand?.name,
        name: x.cand?.name || x.id,
        color: x.cand?.color || '#94a3b8',
        val: x.val,
      }));
    }

    let scopeCallHtml = '';
    if (!embargo.active && openPct > 1e-5) {
      const topMvRow = topMvVoteRow || enPickNonDiger(mvRows) || mvRows[0];
      if (bc.hasMv && topMvRow) {
        scopeCallHtml = `<div class="rounded-lg bg-sky-500/10 border border-sky-500/30 px-2.5 py-1 text-[10.5px] font-bold text-sky-200">✓ Türkiye Geneli 1. ${isAllMode ? 'İttifak' : 'Parti'}: ${enEscapeHtml(topMvRow.name)} (%${enFmtPct(topMvRow.val, 2)})</div>`;
      } else if (bc.hasCb && cbRows[0]) {
        scopeCallHtml = `<div class="rounded-lg bg-violet-500/10 border border-violet-500/30 px-2.5 py-1 text-[10.5px] font-bold text-violet-200">✓ Türkiye Geneli 1. Aday: ${enEscapeHtml(cbRows[0].name)} (%${enFmtPct(cbRows[0].val, 2)})</div>`;
      }
    }

    const inspMvSnap = typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(panel, 'enInspNatMv', `enInsp:nat:mv:${bc.id}:${isAllMode ? 'all' : 'pty'}`, '#enInspMvBody')
      : null;
    const inspCbSnap = typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(panel, 'enInspNatCb', `enInsp:nat:cb:${bc.id}:${bc.cbIsRunoff ? '2' : '1'}`, '#enInspCbBody')
      : null;

    const inspNatScope = `nat:${bc.id}:${isAllMode ? 'a' : 'p'}:${bc.cbIsRunoff ? '2' : '1'}`;
    if (enCounterState.inspScopeKey !== inspNatScope) {
      enClearCountersByPrefix('insp:');
      enCounterState.inspScopeKey = inspNatScope;
    }

    const mvTableHtml = mvRows.length > 0 ? `
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-1 flex-wrap">
          <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🏛️ Türkiye TBMM</div>
          <div class="flex items-center gap-1 shrink-0">
            ${renderEnTbmmSortSwitchMarkup(true)}
            ${renderEnEntitySwitchMarkup(true)}
          </div>
        </div>
        <table class="w-full text-[11px] tabular-nums border-collapse">
          <thead>
            <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
              <th class="py-1 text-left">${isAllMode ? 'İttifak' : 'Parti'}</th>
              ${mvRows[0].base !== null ? '<th class="py-1 text-right">2023</th>' : ''}
              <th data-en-tbmm-sort="vote" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'vote' ? 'text-white' : ''}">Oy${tbmmSortBy === 'vote' ? ' ↓' : ''}</th>
              ${mvRows[0].base !== null ? '<th class="py-1 text-right">Δ %p</th>' : ''}
              <th data-en-tbmm-sort="seats" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'seats' ? 'text-white' : ''}">MV${tbmmSortBy === 'seats' ? ' ↓' : ''}</th>
            </tr>
          </thead>
          <tbody id="enInspMvBody" class="divide-y divide-slate-800/70">
            ${(typeof slicePreservingJointListPartners === 'function' && !isAllMode && !enIsJointListMerged(bc)
              ? slicePreservingJointListPartners(mvRows, 10, frame.mv?.natJlP2M || {}, (x) => x.id)
              : mvRows.slice(0, 10)
            ).map((r) => {
              const rowId = r.id || r.name;
              const inspMvPctKey = `insp:nat:mv:pct:${isAllMode ? 'a' : 'p'}:${rowId}`;
              const inspMvSeatKey = `insp:nat:mv:seat:${isAllMode ? 'a' : 'p'}:${rowId}`;
              const inspPctTrack = enTrackCounter(inspMvPctKey, r.val, 'pct2');
              const inspSeatTrack = enTrackCounter(inspMvSeatKey, r.seats, 'intDash');
              const inspSeatBump = inspSeatTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : inspSeatTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
              const diff = r.base !== null ? r.val - r.base : 0;
              const diffTxt = r.base === null ? '' : `${diff >= 0 ? '+' : ''}${enFmtPct(diff, 1)}`;
              const diffCls = diff > 0.05 ? 'text-emerald-400' : diff < -0.05 ? 'text-rose-400' : 'text-slate-500';
              return `
              <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item" ${r.title ? `title="${enEscapeHtml(r.title)}"` : ''}>
                <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
                ${r.base !== null ? `<td class="py-1 text-right text-slate-400">%${enFmtPct(r.base, 1)}</td>` : ''}
                <td data-en-cnt-key="${enEscapeHtml(inspMvPctKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${inspPctTrack.text}</td>
                ${r.base !== null ? `<td class="py-1 text-right font-bold ${diffCls}">${diffTxt}</td>` : ''}
                <td class="py-1 text-right font-black text-amber-300"><span data-en-cnt-key="${enEscapeHtml(inspMvSeatKey)}" data-en-cnt-fmt="intDash" class="${inspSeatBump}">${inspSeatTrack.text}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    const cbTableHtml = cbRows.length > 0 ? `
      <div class="space-y-1">
        <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🗳️ Türkiye Cumhurbaşkanlığı</div>
        <table class="w-full text-[11px] tabular-nums border-collapse">
          <thead>
            <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
              <th class="py-1 text-left">Aday</th>
              <th class="py-1 text-right">Oy Oranı</th>
            </tr>
          </thead>
          <tbody id="enInspCbBody" class="divide-y divide-slate-800/70">
            ${cbRows.map((r) => {
              const rowId = r.id || r.name;
              const inspCbKey = `insp:nat:cb:pct:${rowId}`;
              const inspCbTrack = enTrackCounter(inspCbKey, r.val, 'pct2');
              return `
              <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item">
                <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
                <td data-en-cnt-key="${enEscapeHtml(inspCbKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${inspCbTrack.text}</td>
              </tr>
            `;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    panel.innerHTML = `
      <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
        <div class="min-w-0">
          <div class="text-sm font-extrabold text-white truncate">🇹🇷 Türkiye Geneli</div>
          <div class="text-[11px] ${embargo.active ? 'text-amber-300' : 'text-slate-400'} tabular-nums">${enEscapeHtml(scopeSub)}</div>
        </div>
        <span class="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-extrabold text-slate-300 border border-slate-700 shrink-0">TR</span>
      </div>
      ${scopeCallHtml}
      <div class="space-y-1 tabular-nums">
        <div class="flex items-center justify-between text-[11px]">
          <span class="text-slate-400 font-semibold">Açılan Sandık</span>
          <span class="font-extrabold text-emerald-400">%${enFmtPct(openPct, 1)}</span>
        </div>
        <div class="w-full h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
          <div style="width:${Math.min(100, openPct).toFixed(1)}%" class="h-full bg-emerald-500 transition-all duration-150"></div>
        </div>
      </div>
      ${embargo.active
        ? '<div class="rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-xs text-amber-200 text-center">🔒 Seçim yayın yasağı kalkana kadar ülke geneli oy ve sandalye verileri gizlenir.</div>'
        : openPct <= 1e-5
          ? '<div class="text-xs text-slate-400 py-4 text-center">Henüz açılan sandık yok.</div>'
          : `<div class="grid grid-cols-1 ${bc.hasMv && bc.hasCb ? 'md:grid-cols-2' : ''} gap-3">${mvTableHtml}${cbTableHtml}</div>`
      }
      <div class="pt-1 text-[10.5px] text-slate-400 border-t border-slate-800/80">
        Bir ilin veya ilçenin sonuçlarını görmek için haritadan veya alttaki tablodan bir ile tıklayın.
      </div>
    `;
    if (typeof playRankSnapshot === 'function') {
      playRankSnapshot(inspMvSnap);
      playRankSnapshot(inspCbSnap);
    }
    panel.querySelectorAll('.en-table-entity-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        enState.tableEntityMode = btn.getAttribute('data-en-table-entity') === 'alliance' ? 'alliance' : 'party';
        renderElectionNightFrame();
      });
    });
    panel.querySelectorAll('[data-en-tbmm-sort]').forEach((el) => {
      el.addEventListener('click', () => {
        const nextSort = el.getAttribute('data-en-tbmm-sort') === 'seats' ? 'seats' : 'vote';
        if (enState.tbmmSortBy === nextSort) return;
        enState.tbmmSortBy = nextSort;
        renderElectionNightFrame();
      });
    });
    return;
  }

  let scopeTitle = `${prov.plate} ${prov.name}`;
  let scopeSub = bc.hasMv ? `${prov.mv} MV` : 'Cumhurbaşkanlığı';
  let openPct = 0;
  let openVotes = 0;

  let mvRows = [];
  let cbRows = [];
  let distAllEv = null;
  let provAllEv = null;

  if (distMeta) {
    scopeTitle = `${distMeta.name} (${prov.name})`;
    if (bc.hasMv && frame.mv) {
      const r = frame.mv.distResults[dIdx];
      openPct = (r?.openFrac || 0) * 100;
      openVotes = r?.openedVotes || 0;
      if (isAllMode && allCtx) {
        distAllEv = enEvalAllianceBlocks(r?.simVotes, r?.effBase, null, allCtx.blocks);
        mvRows = distAllEv.ranked.map((item) => ({
          id: item.id,
          name: item.block.short,
          color: item.block.color,
          base: item.base,
          val: item.val,
          seats: null,
          title: item.block.isAlliance ? item.block.members.map((m) => bc.partyById[m]?.short || m).join(' + ') : '',
        }));
      } else {
        mvRows = (r?.ranked || []).filter((x) => !bc.njlPartnerMap[x.id]).map((x) => ({
          id: x.id,
          name: bc.partyById[x.id]?.short || x.id,
          color: bc.partyById[x.id]?.color || '#94a3b8',
          base: x.base,
          val: x.val,
          seats: null,
          title: '',
        }));
      }
    }
    if (bc.hasCb && frame.cb) {
      const r = frame.cb.distResults[dIdx];
      if (!bc.hasMv) { openPct = (r?.openFrac || 0) * 100; openVotes = r?.openedVotes || 0; }
      cbRows = (r?.ranked || []).map((x) => ({
        id: x.id || x.cand?.id || x.cand?.name,
        name: x.cand?.name || x.id,
        color: x.cand?.color || '#94a3b8',
        val: x.val,
      }));
    }
    scopeSub = embargo.active ? 'İlçe · Seçim Yasağı Aktif' : `İlçe · ${enFmtInt(openVotes)} açılan oy`;
  } else if (regObj && bc.hasMv && frame.mv?.unitResults[regObj.id]) {
    const ur = frame.mv.unitResults[regObj.id];
    scopeTitle = `${prov.name} · ${regObj.regionNo}. Seçim Bölgesi`;
    openPct = ur.openPct || 0;
    openVotes = ur.votes || 0;
    scopeSub = embargo.active ? `${ur.mv} MV · Seçim Yasağı Aktif` : `${ur.mv} MV · ${enFmtInt(openVotes)} açılan oy`;
    const effUSeats = enGetEffectiveUnitSeats(ur, bc);
    const mergedJL = enIsJointListMerged(bc);
    if (isAllMode && allCtx) {
      const regAllMapped = enEvalAllianceBlocks(ur.simVotes, null, effUSeats, allCtx.blocks).ranked.map((item) => ({
        id: item.id,
        name: item.block.short,
        color: item.block.color,
        base: null,
        val: item.val,
        seats: item.seats,
        title: item.block.isAlliance ? item.block.members.map((m) => bc.partyById[m]?.short || m).join(' + ') : '',
      }));
      mvRows = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(regAllMapped, tbmmSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => enIsDigerId(x.id),
          })
        : regAllMapped;
    } else {
      const regMvRowsBase = bc.parties
        .filter((p) => (!bc.njlPartnerMap[p.id] && !bc.passiveJlMap?.[p.id]) || (!mergedJL && (effUSeats[p.id] || 0) > 0))
        .map((p) => ({
          id: p.id,
          name: p.short,
          color: p.color,
          base: null,
          val: ur.simVotes[p.id] || 0,
          seats: effUSeats[p.id] || 0,
          title: '',
        }));
      const regMvRowsRaw = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(regMvRowsBase, tbmmSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => enIsDigerId(x.id),
          })
        : regMvRowsBase.sort((a, b) => enDigerLastCmpById(a.id, b.id) || (tbmmSortBy === 'seats' ? (b.seats - a.seats || b.val - a.val) : (b.val - a.val || b.seats - a.seats)));
      const uP2M = enBuildPartnerToMain(ur.jlDetails || [], effUSeats, ur.simVotes || {}, bc);
      mvRows = enOrderWithJlPartners(regMvRowsRaw, uP2M, {
        getId: (x) => x.id,
        getSeats: (x) => x.seats || 0,
        getVal: (x) => x.val || 0,
        isDiger: (x) => enIsDigerId(x.id),
        sortBy: tbmmSortBy,
      });
    }
  } else {
    if (bc.hasMv && frame.mv) {
      const pr = frame.mv.provinceResults[pid];
      const effPSeats = enGetEffectiveUnitSeats(pr, bc);
      const mergedJL = enIsJointListMerged(bc);
      openPct = pr?.openPct || 0;
      openVotes = pr?.openedVotes || 0;
      if (isAllMode && allCtx) {
        provAllEv = enEvalAllianceBlocks(pr?.simVotes, pr?.effBase, effPSeats, allCtx.blocks);
        const provAllMapped = provAllEv.ranked.map((item) => ({
          id: item.id,
          name: item.block.short,
          color: item.block.color,
          base: item.base,
          val: item.val,
          seats: item.seats,
          title: item.block.isAlliance ? item.block.members.map((m) => bc.partyById[m]?.short || m).join(' + ') : '',
        }));
        mvRows = typeof sortElectionResultRows === 'function'
          ? sortElectionResultRows(provAllMapped, tbmmSortBy, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => enIsDigerId(x.id),
            })
          : provAllMapped;
      } else {
        const provMvRowsBase = (pr?.ranked || [])
          .filter((x) => (!bc.njlPartnerMap[x.id] && !bc.passiveJlMap?.[x.id]) || (!mergedJL && (effPSeats[x.id] || 0) > 0))
          .map((x) => ({
            id: x.id,
            name: bc.partyById[x.id]?.short || x.id,
            color: bc.partyById[x.id]?.color || '#94a3b8',
            base: x.base,
            val: x.val,
            seats: effPSeats[x.id] || 0,
            title: '',
          }));
        const provMvRowsRaw = typeof sortElectionResultRows === 'function'
          ? sortElectionResultRows(provMvRowsBase, tbmmSortBy, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => enIsDigerId(x.id),
            })
          : provMvRowsBase;
        const pP2M = enBuildPartnerToMain(pr?.jlDetails || [], effPSeats, pr?.simVotes || {}, bc);
        mvRows = enOrderWithJlPartners(provMvRowsRaw, pP2M, {
          getId: (x) => x.id,
          getSeats: (x) => x.seats || 0,
          getVal: (x) => x.val || 0,
          isDiger: (x) => enIsDigerId(x.id),
          sortBy: tbmmSortBy,
        });
      }
    }
    if (bc.hasCb && frame.cb) {
      const pr = frame.cb.provinceResults[pid];
      if (!bc.hasMv) { openPct = pr?.openPct || 0; openVotes = pr?.openedVotes || 0; }
      cbRows = (pr?.ranked || []).map((x) => ({
        id: x.id || x.cand?.id || x.cand?.name,
        name: x.cand?.name || x.id,
        color: x.cand?.color || '#94a3b8',
        val: x.val,
      }));
    }
    scopeSub = embargo.active
      ? `${bc.hasMv ? `${prov.mv} MV · ` : ''}Seçim Yasağı Aktif`
      : `${bc.hasMv ? `${prov.mv} MV · ` : ''}${enFmtInt(openVotes)} açılan oy`;
  }

  const regBtnsHtml = bc.hasMv && regs && regs.length > 1
    ? `<div class="flex flex-wrap gap-1 pt-1">
        <button type="button" data-en-reg="" class="en-reg-btn px-2 py-0.5 rounded text-[10.5px] font-bold border ${!regObj ? 'bg-rose-600 border-rose-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'}">İl Geneli</button>
        ${regs.map((rg) => `<button type="button" data-en-reg="${rg.id}" class="en-reg-btn px-2 py-0.5 rounded text-[10.5px] font-bold border ${enState.selectedRegionId === rg.id ? 'bg-rose-600 border-rose-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'}">${rg.regionNo}. Bölge (${rg.mv} MV)</button>`).join('')}
      </div>`
    : '';

  let scopeCallHtml = '';
  if (!embargo.active && openPct > 1e-5 && bc.hasMv && frame.mv) {
    if (distMeta) {
      if (isAllMode && distAllEv?.winner && distAllEv?.baseWinner) {
        const wShort = distAllEv.winner.block.short;
        const bShort = distAllEv.baseWinner.block.short;
        scopeCallHtml = distAllEv.flipped
          ? `<div class="rounded-lg bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 text-[10.5px] font-extrabold text-rose-200">🔄 İlçe El Değiştirdi: 2023 ${enEscapeHtml(bShort)} → ${enEscapeHtml(wShort)}</div>`
          : `<div class="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[10.5px] font-bold text-emerald-300">✓ ${enEscapeHtml(wShort)} İlçede Liderliğini Koruyor</div>`;
      } else {
        const dr = frame.mv.distResults[dIdx];
        if (dr?.winnerId && dr?.baseWinnerId) {
          const wShort = bc.partyById[dr.winnerId]?.short || dr.winnerId;
          const bShort = bc.partyById[dr.baseWinnerId]?.short || dr.baseWinnerId;
          scopeCallHtml = dr.flipped
            ? `<div class="rounded-lg bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 text-[10.5px] font-extrabold text-rose-200">🔄 İlçe El Değiştirdi: 2023 ${enEscapeHtml(bShort)} → ${enEscapeHtml(wShort)}</div>`
            : `<div class="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[10.5px] font-bold text-emerald-300">✓ ${enEscapeHtml(wShort)} İlçede Liderliğini Koruyor</div>`;
        }
      }
    } else if (!regObj) {
      if (isAllMode && provAllEv?.winner && provAllEv?.baseWinner) {
        const wShort = provAllEv.winner.block.short;
        const bShort = provAllEv.baseWinner.block.short;
        scopeCallHtml = provAllEv.flipped
          ? `<div class="rounded-lg bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 text-[10.5px] font-extrabold text-rose-200">🔄 İl El Değiştirdi: 2023 ${enEscapeHtml(bShort)} → ${enEscapeHtml(wShort)}</div>`
          : `<div class="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[10.5px] font-bold text-emerald-300">✓ ${enEscapeHtml(wShort)} İlde 1. İttifak</div>`;
      } else {
        const pr = frame.mv.provinceResults[pid];
        if (pr?.winnerId && pr?.baseWinnerId) {
          const wShort = bc.partyById[pr.winnerId]?.short || pr.winnerId;
          const bShort = bc.partyById[pr.baseWinnerId]?.short || pr.baseWinnerId;
          scopeCallHtml = pr.flipped
            ? `<div class="rounded-lg bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 text-[10.5px] font-extrabold text-rose-200">🔄 İl El Değiştirdi: 2023 ${enEscapeHtml(bShort)} → ${enEscapeHtml(wShort)}</div>`
            : `<div class="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[10.5px] font-bold text-emerald-300">✓ ${enEscapeHtml(wShort)} İlde 1. Parti</div>`;
        }
      }
    }
  }

  const inspScopePrefix = distMeta ? `dist:${distMeta.id}` : regObj ? `reg:${regObj.id}` : `prov:${pid}`;
  const hasSeatCols = mvRows.length > 0 && mvRows[0].seats !== null;
  const inspMvSnap = typeof captureRankSnapshot === 'function'
    ? captureRankSnapshot(panel, 'enInspMv', `enInsp:${inspScopePrefix}:mv:${bc.id}:${isAllMode ? 'all' : 'pty'}:${hasSeatCols ? 'seats' : 'vote'}`, '#enInspMvBody')
    : null;
  const inspCbSnap = typeof captureRankSnapshot === 'function'
    ? captureRankSnapshot(panel, 'enInspCb', `enInsp:${inspScopePrefix}:cb:${bc.id}:${bc.cbIsRunoff ? '2' : '1'}`, '#enInspCbBody')
    : null;

  const inspRegScope = `reg:${bc.id}:${inspScopePrefix}:${isAllMode ? 'a' : 'p'}:${bc.cbIsRunoff ? '2' : '1'}`;
  if (enCounterState.inspScopeKey !== inspRegScope) {
    enClearCountersByPrefix('insp:');
    enCounterState.inspScopeKey = inspRegScope;
  }

  const mvTableHtml = mvRows.length > 0 ? `
    <div class="space-y-1">
      <div class="flex items-center justify-between gap-1 flex-wrap">
        <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🏛️ TBMM Dağılımı</div>
        <div class="flex items-center gap-1 shrink-0">
          ${hasSeatCols ? renderEnTbmmSortSwitchMarkup(true) : ''}
          ${renderEnEntitySwitchMarkup(true)}
        </div>
      </div>
      <table class="w-full text-[11px] tabular-nums border-collapse">
        <thead>
          <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
            <th class="py-1 text-left">${isAllMode ? 'İttifak' : 'Parti'}</th>
            ${mvRows[0].base !== null ? '<th class="py-1 text-right">2023</th>' : ''}
            <th ${hasSeatCols ? `data-en-tbmm-sort="vote" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'vote' ? 'text-white' : ''}"` : 'class="py-1 text-right"'}>Oy${hasSeatCols && tbmmSortBy === 'vote' ? ' ↓' : ''}</th>
            ${mvRows[0].base !== null ? '<th class="py-1 text-right">Δ %p</th>' : ''}
            ${hasSeatCols ? `<th data-en-tbmm-sort="seats" class="py-1 text-right cursor-pointer select-none hover:text-white ${tbmmSortBy === 'seats' ? 'text-white' : ''}">MV${tbmmSortBy === 'seats' ? ' ↓' : ''}</th>` : ''}
          </tr>
        </thead>
        <tbody id="enInspMvBody" class="divide-y divide-slate-800/70">
          ${mvRows.slice(0, 10).map((r) => {
            const rowId = r.id || r.name;
            const regTag = `${pid}:${distMeta ? distMeta.id : (regObj ? regObj.id : 'p')}:${isAllMode ? 'a' : 'p'}`;
            const inspMvPctKey = `insp:reg:${regTag}:mv:pct:${rowId}`;
            const inspMvSeatKey = `insp:reg:${regTag}:mv:seat:${rowId}`;
            const inspPctTrack = enTrackCounter(inspMvPctKey, r.val, 'pct2');
            const inspSeatTrack = r.seats !== null ? enTrackCounter(inspMvSeatKey, r.seats, 'intDash') : null;
            const inspSeatBump = inspSeatTrack && inspSeatTrack.pulseDir === 'up' ? 'en-cnt-bump-up' : inspSeatTrack && inspSeatTrack.pulseDir === 'down' ? 'en-cnt-bump-down' : '';
            const diff = r.base !== null ? r.val - r.base : 0;
            const diffTxt = r.base === null ? '' : `${diff >= 0 ? '+' : ''}${enFmtPct(diff, 1)}`;
            const diffCls = diff > 0.05 ? 'text-emerald-400' : diff < -0.05 ? 'text-rose-400' : 'text-slate-500';
            return `
            <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item" ${r.title ? `title="${enEscapeHtml(r.title)}"` : ''}>
              <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
              ${r.base !== null ? `<td class="py-1 text-right text-slate-400">%${enFmtPct(r.base, 1)}</td>` : ''}
              <td data-en-cnt-key="${enEscapeHtml(inspMvPctKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${inspPctTrack.text}</td>
              ${r.base !== null ? `<td class="py-1 text-right font-bold ${diffCls}">${diffTxt}</td>` : ''}
              ${r.seats !== null ? `<td class="py-1 text-right font-black text-amber-300"><span data-en-cnt-key="${enEscapeHtml(inspMvSeatKey)}" data-en-cnt-fmt="intDash" class="${inspSeatBump}">${inspSeatTrack.text}</span></td>` : ''}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  const cbTableHtml = cbRows.length > 0 ? `
    <div class="space-y-1">
      <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🗳️ Cumhurbaşkanlığı</div>
      <table class="w-full text-[11px] tabular-nums border-collapse">
        <thead>
          <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
            <th class="py-1 text-left">Aday</th>
            <th class="py-1 text-right">Oy Oranı</th>
          </tr>
        </thead>
        <tbody id="enInspCbBody" class="divide-y divide-slate-800/70">
          ${cbRows.map((r) => {
            const rowId = r.id || r.name;
            const regTag = `${pid}:${distMeta ? distMeta.id : (regObj ? regObj.id : 'p')}`;
            const inspCbKey = `insp:reg:${regTag}:cb:pct:${rowId}`;
            const inspCbTrack = enTrackCounter(inspCbKey, r.val, 'pct2');
            return `
            <tr data-rank-id="${enEscapeHtml(rowId)}" class="rank-flip-item">
              <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
              <td data-en-cnt-key="${enEscapeHtml(inspCbKey)}" data-en-cnt-fmt="pct2" class="py-1 text-right font-extrabold text-white">${inspCbTrack.text}</td>
            </tr>
          `;
          }).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  const regBadgeColor = EN_GEO_REGION_BY_ID[prov.region]?.color || '#94a3b8';
  const regWaveVal = bc.regionalMeta?.effWaveByRegion?.[prov.region] || 0;
  const regShockVal = bc.regionalMeta?.effShockByRegion?.[prov.region] || 0;
  const shockPartyLbl = bc.partyById?.[bc.regionalMeta?.effShockPartyId]?.short || '';
  const geoBadges = [`<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full" style="background:${regBadgeColor}"></span>${enEscapeHtml(prov.region || '—')}</span>`];
  if (Math.abs(regWaveVal) >= 1) {
    geoBadges.push(`<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-sky-500/15 border border-sky-500/40 text-sky-300">Dalga ${regWaveVal > 0 ? '+' : ''}${regWaveVal}</span>`);
  }
  if (!embargo.active && Math.abs(regShockVal) >= 0.05) {
    geoBadges.push(`<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">${enEscapeHtml(shockPartyLbl)} ${regShockVal > 0 ? '+' : ''}${enFmtPct(regShockVal, 1)}p</span>`);
  }

  const provMetaObj = bc.provMetaById?.[pid];
  const provDIndices = provMetaObj?.dIndices || [];
  const curDistPos = distMeta ? provDIndices.indexOf(dIdx) : -1;
  const distNavHtml = provDIndices.length > 0 ? `
    <div class="flex items-center gap-1 pt-0.5">
      <button type="button" id="enInspPrevDistBtn" title="Önceki İlçe" class="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10.5px] font-bold text-slate-200 shrink-0">‹</button>
      <select id="enInspDistSelect" class="flex-1 min-w-0 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10.5px] font-bold text-white truncate" aria-label="İlçe gezintisi">
        <option value="">İl Geneli (${provDIndices.length} İlçe)</option>
        ${provDIndices.map((di) => {
          const dItem = bc.districts[di];
          const dOpenPct = ((frame.distOpenFrac?.[di] || 0) * 100);
          return `<option value="${enEscapeHtml(dItem.id)}" ${dItem.id === distMeta?.id ? 'selected' : ''}>${enEscapeHtml(dItem.name)} (%${enFmtPct(dOpenPct, 0)})</option>`;
        }).join('')}
      </select>
      <button type="button" id="enInspNextDistBtn" title="Sonraki İlçe" class="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10.5px] font-bold text-slate-200 shrink-0">›</button>
    </div>
  ` : '';

  panel.innerHTML = `
    <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
      <div class="min-w-0">
        <div class="text-sm font-extrabold text-white truncate">${enEscapeHtml(scopeTitle)}</div>
        <div class="text-[11px] ${embargo.active ? 'text-amber-300' : 'text-slate-400'} tabular-nums">${enEscapeHtml(scopeSub)}</div>
        <div class="flex flex-wrap gap-1 mt-1">${geoBadges.join('')}</div>
      </div>
      ${distMeta
        ? '<button type="button" id="enInspectorBackProvBtn" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-200 border border-slate-700 shrink-0">← İl Geneli</button>'
        : focusGeoReg
          ? `<button type="button" id="enInspectorBackGeoRegBtn" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-200 border border-slate-700 shrink-0">← ${enEscapeHtml(focusGeoReg)}</button>`
          : '<button type="button" id="enInspectorBackTurkeyBtn" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-200 border border-slate-700 shrink-0">← Tüm Türkiye</button>'}
    </div>

    ${distNavHtml}
    ${scopeCallHtml}

    <div class="space-y-1 tabular-nums">
      <div class="flex items-center justify-between text-[11px]">
        <span class="text-slate-400 font-semibold">Açılan Sandık</span>
        <span class="font-extrabold text-emerald-400">%${enFmtPct(openPct, 1)}</span>
      </div>
      <div class="w-full h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
        <div style="width:${Math.min(100, openPct).toFixed(1)}%" class="h-full bg-emerald-500 transition-all duration-150"></div>
      </div>
    </div>

    ${regBtnsHtml}
    ${embargo.active
      ? '<div class="rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-xs text-amber-200 text-center">🔒 Seçim yayın yasağı kalkana kadar bu bölgenin oy ve sandalye verileri gizlenir.</div>'
      : openPct <= 1e-5
        ? '<div class="text-xs text-slate-400 py-4 text-center">Bu bölgede henüz açılan sandık yok.</div>'
        : `<div class="grid grid-cols-1 ${bc.hasMv && bc.hasCb ? 'md:grid-cols-2' : ''} gap-3">${mvTableHtml}${cbTableHtml}</div>`
    }
  `;
  if (typeof playRankSnapshot === 'function') {
    playRankSnapshot(inspMvSnap);
    playRankSnapshot(inspCbSnap);
  }

  panel.querySelector('#enInspectorBackProvBtn')?.addEventListener('click', () => {
    enState.selectedDistrictId = null;
    renderElectionNightFrame();
  });
  panel.querySelector('#enInspectorBackGeoRegBtn')?.addEventListener('click', () => {
    if (focusGeoReg) enSelectGeoRegion(focusGeoReg, true);
  });
  panel.querySelector('#enInspectorBackTurkeyBtn')?.addEventListener('click', () => {
    enResetMapZoom(true);
  });
  panel.querySelector('#enInspDistSelect')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val) {
      enState.selectedDistrictId = null;
      renderElectionNightFrame();
    } else {
      enSelectDistrict(pid, val);
    }
  });
  panel.querySelector('#enInspPrevDistBtn')?.addEventListener('click', () => {
    if (provDIndices.length === 0) return;
    const prevIdx = curDistPos > 0 ? curDistPos - 1 : provDIndices.length - 1;
    enSelectDistrict(pid, bc.districts[provDIndices[prevIdx]].id);
  });
  panel.querySelector('#enInspNextDistBtn')?.addEventListener('click', () => {
    if (provDIndices.length === 0) return;
    const nextIdx = curDistPos >= 0 && curDistPos + 1 < provDIndices.length ? curDistPos + 1 : 0;
    enSelectDistrict(pid, bc.districts[provDIndices[nextIdx]].id);
  });
  panel.querySelectorAll('.en-reg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.getAttribute('data-en-reg');
      enState.selectedDistrictId = null;
      enState.selectedRegionId = rid || null;
      renderElectionNightFrame();
    });
  });
  panel.querySelectorAll('.en-table-entity-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.tableEntityMode = btn.getAttribute('data-en-table-entity') === 'alliance' ? 'alliance' : 'party';
      renderElectionNightFrame();
    });
  });
  panel.querySelectorAll('[data-en-tbmm-sort]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextSort = el.getAttribute('data-en-tbmm-sort') === 'seats' ? 'seats' : 'vote';
      if (enState.tbmmSortBy === nextSort) return;
      enState.tbmmSortBy = nextSort;
      renderElectionNightFrame();
    });
  });
}

function renderEnHighlights(bc, frame) {
  const listEl = document.getElementById('enHighlightsList');
  if (!listEl) return;
  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const visible = embargo.active ? [] : (bc.milestones || []).filter((m) => m.frameIdx <= frame.frameIdx);
  const hlSig = `${bc.id}:${embargo.active ? 'ban' : visible.length}:${enState.startTimeMin}:${enState.endTimeMin}`;
  if (listEl.__lastHlSig === hlSig) return;
  listEl.__lastHlSig = hlSig;

  if (embargo.active) {
    listEl.innerHTML = '<div class="rounded-lg bg-slate-900/80 border border-amber-500/30 p-3 text-xs text-amber-200">🔒 Seçim yayın yasağı aktif olduğu için canlı gelişme akışı yasak kalktığında açılacaktır.</div>';
    return;
  }

  if (visible.length === 0) {
    listEl.innerHTML = '<div class="text-slate-400 py-3">İlk sandıkların açılması bekleniyor...</div>';
    return;
  }
  const parts = new Array(visible.length);
  for (let i = visible.length - 1, out = 0; i >= 0; i--, out++) {
    const m = visible[i];
    const mClock = bc.totalFrames > 0 ? enFormatClock(m.frameIdx / bc.totalFrames) : m.clock;
    parts[out] = `
      <div data-en-mprov="${m.provId || ''}" class="p-2 rounded-lg bg-slate-900/90 border border-slate-800 ${m.provId ? 'cursor-pointer hover:border-slate-600' : ''} flex items-start gap-2">
        <span class="font-mono text-[10.5px] font-bold text-rose-400 shrink-0">${enEscapeHtml(mClock)}</span>
        <span class="text-slate-200 leading-snug">${enEscapeHtml(m.text)}</span>
      </div>
    `;
  }
  listEl.innerHTML = parts.join('');
}

function renderElectionNightTableOnly(frameInput = null, forceRender = false) {
  const bc = enState.broadcast;
  if (!bc) return;
  const headEl = document.getElementById('enTableHead');
  const bodyEl = document.getElementById('enTableBody');
  if (!headEl || !bodyEl) return;

  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = frameInput || evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;

  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const nowMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const isContinuousPlaying = enState.isPlaying && enState.updateMode === 'continuous';
  const curU = isContinuousPlaying ? enState.continuousPos : enState.dataPos;
  const isDistLevel = enState.tableLevel === 'district';
  const isMv = bc.hasMv && frame.mv;
  const isAllMode = Boolean(isMv && enState.tableEntityMode === 'alliance');
  const regFilter = enState.tableRegionFilter || 'all';
  const stateSig = `${bc.id}|${embargo.active ? 'ban' : 'open'}|${isDistLevel ? 'dist' : 'prov'}|${isAllMode ? 'all' : 'pty'}|${regFilter}|${enState.selectedProvinceId || ''}|${enState.selectedDistrictId || ''}|${enState.tableSearch}|${enState.tableFilter}`;
  if (!forceRender && isContinuousPlaying && bodyEl.__lastStateSig === stateSig && (nowMs - enTableLastRenderMs < 160) && curU < 1 - 1e-6) {
    return;
  }

  const data = isMv ? frame.mv : frame.cb;
  if (!data) return;

  enTableLastRenderMs = nowMs;
  bodyEl.__lastStateSig = stateSig;

  const titleEl = document.getElementById('enTableTitle');
  if (titleEl) {
    titleEl.textContent = isDistLevel ? '973 İlçe Canlı Yayın Tablosu' : '81 İl Canlı Yayın Tablosu';
  }
  const allOptEl = document.getElementById('enTableFilterAllOpt');
  if (allOptEl) {
    allOptEl.textContent = isDistLevel ? `Tüm İlçeler (${bc.districts.length})` : 'Tüm İller (81)';
  }

  const headKey = `${isMv ? (isAllMode ? 'mv_all' : 'mv_pty') : 'cb'}_${isDistLevel ? 'dist' : 'prov'}`;
  if (headEl.__lastHeadSig !== headKey) {
    headEl.__lastHeadSig = headKey;
    const entityLabel = isMv ? (isAllMode ? 'İttifak' : 'Parti') : 'Aday';
    headEl.innerHTML = `
      <tr>
        <th class="py-1.5 px-2">${isDistLevel ? 'İlçe (İl)' : 'İl'}</th>
        <th class="py-1.5 px-2 text-right">Sandık</th>
        <th class="py-1.5 px-2">1. ${entityLabel}</th>
        <th class="py-1.5 px-2 text-right">1. Oy</th>
        <th class="py-1.5 px-2">2. ${entityLabel}</th>
        <th class="py-1.5 px-2 text-right">2. Oy</th>
        ${isMv ? `<th class="py-1.5 px-2 text-right">${isDistLevel ? 'Fark' : 'MV'}</th>` : ''}
      </tr>
    `;
  }

  const q = typeof normalizeTrName === 'function' ? normalizeTrName(enState.tableSearch) : enState.tableSearch.toLowerCase();
  const countBadgeEl = document.getElementById('enTableCountBadge');
  const allCtx = isAllMode ? enBuildAllianceBlocks(bc) : null;

  if (isDistLevel) {
    const MAX_DIST_ROWS = 250;
    const rows = [];
    let matchCount = 0;
    for (let i = 0; i < bc.districts.length; i++) {
      const d = bc.districts[i];
      if (regFilter !== 'all' && d.region !== regFilter) continue;
      const r = data.distResults[i];
      if (!r) continue;
      const dOpenPct = (r.openFrac || 0) * 100;
      if (enState.tableFilter === 'open' && r.openedVotes <= 1e-9) continue;
      if (enState.tableFilter === 'done' && dOpenPct < 99.9) continue;
      if (q) {
        const hay = typeof normalizeTrName === 'function' ? normalizeTrName(`${d.name} ${d.provName} ${d.region}`) : `${d.name} ${d.provName} ${d.region}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const isOpened = r.openedVotes > 1e-9;
      let allEv = null;
      let isFlipped = Boolean(isMv && r.flipped);
      if (isAllMode && allCtx && !embargo.active && isOpened) {
        allEv = enEvalAllianceBlocks(r.simVotes, r.effBase, null, allCtx.blocks);
        isFlipped = allEv.flipped;
      }
      if (!embargo.active && enState.tableFilter === 'flipped' && (!isMv || !isFlipped)) continue;

      matchCount++;
      if (rows.length >= MAX_DIST_ROWS) continue;

      const isSelDist = d.id === enState.selectedDistrictId;
      if (embargo.active) {
        rows.push(`
          <tr data-en-tprov="${d.provId}" data-en-tdist="${enEscapeHtml(d.id)}" class="cursor-pointer hover:bg-slate-800/60 ${isSelDist ? 'bg-slate-800/80' : ''}">
            <td class="py-1.5 px-2 whitespace-nowrap"><span class="font-bold text-white">${enEscapeHtml(d.name)}</span> <span class="text-[10px] text-slate-400">(${enEscapeHtml(d.provName)})</span></td>
            <td class="py-1.5 px-2 text-right font-semibold ${dOpenPct >= 99.9 ? 'text-emerald-400' : dOpenPct > 0 ? 'text-sky-300' : 'text-slate-500'}">%${enFmtPct(dOpenPct, 1)}</td>
            <td class="py-1.5 px-2 text-amber-300/90 font-semibold">🔒 Gizli</td>
            <td class="py-1.5 px-2 text-right text-slate-400">—</td>
            <td class="py-1.5 px-2 text-slate-400">—</td>
            <td class="py-1.5 px-2 text-right text-slate-400">—</td>
            ${isMv ? '<td class="py-1.5 px-2 text-right text-slate-400">—</td>' : ''}
          </tr>
        `);
        continue;
      }

      let w0Name = '—';
      let w0Col = '#475569';
      let w0Val = 0;
      let w1Name = '—';
      let w1Val = 0;
      if (isOpened) {
        if (isAllMode && allEv) {
          const nonDigerB = allEv.ranked.filter((x) => !enIsDigerId(x.id));
          const listB = nonDigerB.length > 0 ? nonDigerB : allEv.ranked;
          const b0 = listB[0];
          const b1 = listB[1];
          w0Name = b0?.block?.short || '—';
          w0Col = b0?.block?.color || '#94a3b8';
          w0Val = b0?.val || 0;
          w1Name = b1?.block?.short || '—';
          w1Val = b1?.val || 0;
        } else {
          const baseRanked = r.ranked || [];
          const listR = isMv ? baseRanked.filter((x) => !enIsDigerId(x.id)) : baseRanked;
          const effList = listR.length > 0 ? listR : baseRanked;
          const r0 = effList[0];
          const r1 = effList[1];
          w0Name = isMv ? (bc.partyById[r0?.id]?.short || '—') : (r0?.cand?.name || '—');
          w0Col = isMv ? (bc.partyById[r0?.id]?.color || '#94a3b8') : (r0?.cand?.color || '#94a3b8');
          w0Val = r0?.val || 0;
          w1Name = isMv ? (bc.partyById[r1?.id]?.short || '—') : (r1?.cand?.name || '—');
          w1Val = r1?.val || 0;
        }
      }
      const marginTxt = isOpened ? `+${enFmtPct(Math.max(0, w0Val - w1Val), 1)}p` : '—';

      rows.push(`
        <tr data-en-tprov="${d.provId}" data-en-tdist="${enEscapeHtml(d.id)}" class="cursor-pointer hover:bg-slate-800/60 ${isSelDist ? 'bg-slate-800/80' : ''}">
          <td class="py-1.5 px-2 whitespace-nowrap"><span class="font-bold text-white">${enEscapeHtml(d.name)}</span> <span class="text-[10px] text-slate-400">(${enEscapeHtml(d.provName)})</span>${isMv && isFlipped ? ' <span class="text-[9.5px] text-rose-300" title="2023’e göre el değiştirdi">🔄</span>' : ''}</td>
          <td class="py-1.5 px-2 text-right font-semibold ${dOpenPct >= 99.9 ? 'text-emerald-400' : dOpenPct > 0 ? 'text-sky-300' : 'text-slate-500'}">%${enFmtPct(dOpenPct, 1)}</td>
          <td class="py-1.5 px-2 font-bold text-white"><span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full" style="background:${w0Col}"></span>${enEscapeHtml(w0Name)}</span></td>
          <td class="py-1.5 px-2 text-right font-extrabold text-white">${isOpened ? `%${enFmtPct(w0Val, 2)}` : '—'}</td>
          <td class="py-1.5 px-2 text-slate-300">${enEscapeHtml(w1Name)}</td>
          <td class="py-1.5 px-2 text-right text-slate-300">${isOpened ? `%${enFmtPct(w1Val, 2)}` : '—'}</td>
          ${isMv ? `<td class="py-1.5 px-2 text-right text-[10.5px] text-sky-300 font-bold">${marginTxt}</td>` : ''}
        </tr>
      `);
    }
    if (matchCount > MAX_DIST_ROWS) {
      rows.push(`<tr><td colspan="7" class="py-2 px-2 text-center text-[10.5px] text-slate-400 bg-slate-900/60">İlk ${MAX_DIST_ROWS} / ${matchCount} ilçe gösteriliyor — daraltmak için bölge veya arama filtresini kullanın.</td></tr>`);
    }
    if (countBadgeEl) countBadgeEl.textContent = `${matchCount} ilçe`;
    bodyEl.innerHTML = rows.join('') || '<tr><td colspan="7" class="py-4 text-center text-slate-400">Eşleşen ilçe bulunamadı.</td></tr>';
    return;
  }

  const rows = [];
  for (const prov of PROVINCES) {
    if (regFilter !== 'all' && prov.region !== regFilter) continue;
    const r = data.provinceResults[prov.id];
    if (!r) continue;
    if (enState.tableFilter === 'open' && r.openedVotes <= 1e-9) continue;
    if (enState.tableFilter === 'done' && r.openPct < 99.9) continue;
    if (q) {
      const hay = typeof normalizeTrName === 'function' ? normalizeTrName(`${prov.plate} ${prov.name} ${prov.region || ''}`) : `${prov.plate} ${prov.name} ${prov.region || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const isOpened = r.openedVotes > 1e-9;
    let allEv = null;
    let isFlipped = Boolean(isMv && r.flipped);
    const effRowSeats = enGetEffectiveUnitSeats(r, bc);
    if (isAllMode && allCtx && !embargo.active && isOpened) {
      allEv = enEvalAllianceBlocks(r.simVotes, r.effBase, effRowSeats, allCtx.blocks);
      isFlipped = allEv.flipped;
    }
    if (!embargo.active && enState.tableFilter === 'flipped' && (!isMv || !isFlipped)) continue;

    if (embargo.active) {
      rows.push(`
        <tr data-en-tprov="${prov.id}" class="cursor-pointer hover:bg-slate-800/60 ${prov.id === enState.selectedProvinceId ? 'bg-slate-800/80' : ''}">
          <td class="py-1.5 px-2 font-bold text-white whitespace-nowrap">${prov.plate} ${enEscapeHtml(prov.name)}</td>
          <td class="py-1.5 px-2 text-right font-semibold ${r.openPct >= 99.9 ? 'text-emerald-400' : r.openPct > 0 ? 'text-sky-300' : 'text-slate-500'}">%${enFmtPct(r.openPct, 1)}</td>
          <td class="py-1.5 px-2 text-amber-300/90 font-semibold">🔒 Gizli</td>
          <td class="py-1.5 px-2 text-right text-slate-400">—</td>
          <td class="py-1.5 px-2 text-slate-400">—</td>
          <td class="py-1.5 px-2 text-right text-slate-400">—</td>
          ${isMv ? '<td class="py-1.5 px-2 text-right text-slate-400">—</td>' : ''}
        </tr>
      `);
      continue;
    }

    let w0Name = '—';
    let w0Col = '#475569';
    let w0Val = 0;
    let w1Name = '—';
    let w1Val = 0;
    let seatSummary = '—';
    if (isOpened) {
      if (isAllMode && allEv) {
        const nonDigerB = allEv.ranked.filter((x) => !enIsDigerId(x.id));
        const listB = nonDigerB.length > 0 ? nonDigerB : allEv.ranked;
        const b0 = listB[0];
        const b1 = listB[1];
        w0Name = b0?.block?.short || '—';
        w0Col = b0?.block?.color || '#94a3b8';
        w0Val = b0?.val || 0;
        w1Name = b1?.block?.short || '—';
        w1Val = b1?.val || 0;
        const seatEntries = allEv.ranked.filter((x) => x.seats > 0 && !enIsDigerId(x.id)).sort((a, b) => b.seats - a.seats || b.val - a.val);
        seatSummary = seatEntries.length ? seatEntries.map((x) => `${x.block.short}:${x.seats}`).join(' ') : '—';
      } else {
        const baseRanked = r.ranked || [];
        const listR = isMv ? baseRanked.filter((x) => !enIsDigerId(x.id)) : baseRanked;
        const effList = listR.length > 0 ? listR : baseRanked;
        const r0 = effList[0];
        const r1 = effList[1];
        w0Name = isMv ? (bc.partyById[r0?.id]?.short || '—') : (r0?.cand?.name || '—');
        w0Col = isMv ? (bc.partyById[r0?.id]?.color || '#94a3b8') : (r0?.cand?.color || '#94a3b8');
        w0Val = r0?.val || 0;
        w1Name = isMv ? (bc.partyById[r1?.id]?.short || '—') : (r1?.cand?.name || '—');
        w1Val = r1?.val || 0;
        if (isMv) {
          const seatEntriesRaw = Object.entries(effRowSeats)
            .filter(([pid, v]) => v > 0 && !enIsDigerId(pid))
            .sort((a, b) => b[1] - a[1]);
          const rowP2M = enBuildPartnerToMain(r.jlDetails || [], effRowSeats, r.simVotes || {}, bc);
          const seatEntries = enOrderWithJlPartners(seatEntriesRaw, rowP2M, {
            getId: (e) => e[0],
            getSeats: (e) => e[1] || 0,
            getVal: (e) => r.simVotes?.[e[0]] || 0,
            isDiger: (e) => enIsDigerId(e[0]),
          });
          seatSummary = seatEntries.length ? seatEntries.map(([pid, v]) => `${bc.partyById[pid]?.short || pid}:${v}`).join(' ') : '—';
        }
      }
    }

    rows.push(`
      <tr data-en-tprov="${prov.id}" class="cursor-pointer hover:bg-slate-800/60 ${prov.id === enState.selectedProvinceId ? 'bg-slate-800/80' : ''}">
        <td class="py-1.5 px-2 font-bold text-white whitespace-nowrap">${prov.plate} ${enEscapeHtml(prov.name)}${isMv && isFlipped ? ' <span class="text-[9.5px] text-rose-300" title="2023’e göre el değiştirdi">🔄</span>' : ''}</td>
        <td class="py-1.5 px-2 text-right font-semibold ${r.openPct >= 99.9 ? 'text-emerald-400' : r.openPct > 0 ? 'text-sky-300' : 'text-slate-500'}">%${enFmtPct(r.openPct, 1)}</td>
        <td class="py-1.5 px-2 font-bold text-white"><span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full" style="background:${w0Col}"></span>${enEscapeHtml(w0Name)}</span></td>
        <td class="py-1.5 px-2 text-right font-extrabold text-white">${isOpened ? `%${enFmtPct(w0Val, 2)}` : '—'}</td>
        <td class="py-1.5 px-2 text-slate-300">${enEscapeHtml(w1Name)}</td>
        <td class="py-1.5 px-2 text-right text-slate-300">${isOpened ? `%${enFmtPct(w1Val, 2)}` : '—'}</td>
        ${isMv ? `<td class="py-1.5 px-2 text-right text-[10.5px] text-amber-300 font-bold">${enEscapeHtml(seatSummary)}</td>` : ''}
      </tr>
    `);
  }

  if (countBadgeEl) countBadgeEl.textContent = `${rows.length} il`;
  bodyEl.innerHTML = rows.join('') || '<tr><td colspan="7" class="py-4 text-center text-slate-400">Eşleşen il bulunamadı.</td></tr>';
}

/* ---------- Canlı Recharts Zaman / Açılan Sandık Oy Değişimi Grafiği ---------- */

function enResolveTimeSeriesContext(bc, frame) {
  const race = bc.hasMv && bc.hasCb ? (enState.tsRace === 'cb' ? 'cb' : 'mv') : (bc.hasMv ? 'mv' : 'cb');
  const scope = enState.tsScope === 'district' ? 'district' : enState.tsScope === 'province' ? 'province' : 'national';
  const pid = Number(enState.selectedProvinceId) || 34;
  const provMeta = bc.provMetaById[pid] || bc.provMetaById[34] || Object.values(bc.provMetaById)[0];
  const resolvedPid = provMeta ? provMeta.prov.id : pid;

  let resolvedDistId = null;
  let resolvedDistIdx = null;
  if (scope === 'district' && provMeta) {
    const candIdx = enState.selectedDistrictId ? bc.distIndexById[enState.selectedDistrictId] : undefined;
    if (candIdx !== undefined && bc.districts[candIdx].provId === resolvedPid) {
      resolvedDistIdx = candIdx;
      resolvedDistId = enState.selectedDistrictId;
    } else if (provMeta.dIndices.length > 0) {
      // İlin en yüksek seçmen/oy ağırlıklı ilçesini varsayılan seç
      let bestIdx = provMeta.dIndices[0];
      for (const di of provMeta.dIndices) {
        if ((bc.districts[di].votes || 0) > (bc.districts[bestIdx].votes || 0)) bestIdx = di;
      }
      resolvedDistIdx = bestIdx;
      resolvedDistId = bc.districts[bestIdx].id;
    }
  }

  const metric = (race === 'mv' && scope !== 'district' && enState.tsMetric === 'seats') ? 'seats' : 'pct';
  const xAxis = enState.tsXAxis === 'ballot' ? 'ballot' : 'time';
  const useAlliance = race === 'mv' && scope === 'national' && enState.boardTab === 'alliance';
  const seriesModeKey = race === 'cb' ? 'cb' : (useAlliance ? 'mv_alliance' : 'mv_party');
  return { race, scope, metric, xAxis, useAlliance, seriesModeKey, pid: resolvedPid, provMeta, dIdx: resolvedDistIdx, distId: resolvedDistId };
}

function enComputeScopeOpenPctAt(bc, ctx, uTime) {
  if (!bc || !ctx) return 0;
  const u = Math.max(0, Math.min(1, Number(uTime) || 0));
  if (u <= 0) return 0;
  if (u >= 1 - 1e-6) return 100;
  const pGlobal = enGlobalProgressCurve(u);
  if (ctx.scope === 'district' && ctx.dIdx !== null) {
    return enComputeDistrictOpenFrac(bc.schedule[ctx.dIdx], pGlobal) * 100;
  }
  if (ctx.scope === 'province' && ctx.provMeta) {
    const dIndices = ctx.provMeta.dIndices || [];
    const useCbW = ctx.race === 'cb' && bc.hasCb && bc.cbVotesByDist;
    const denom = useCbW ? (ctx.provMeta.totalCbVotes || 0) : (ctx.provMeta.totalMvVotes || 0);
    if (!(denom > 0)) return 0;
    let sum = 0;
    for (let j = 0; j < dIndices.length; j++) {
      const di = dIndices[j];
      const o = enComputeDistrictOpenFrac(bc.schedule[di], pGlobal);
      if (o > 0) {
        const d = bc.districts[di];
        const w = useCbW ? (bc.cbVotesByDist[d.id] || d.votes) : d.votes;
        sum += w * o;
      }
    }
    return (sum / denom) * 100;
  }
  if (ctx.race === 'cb' && bc.hasCb && bc.cbVotesByDist && bc.totalCbVotesAll > 0) {
    let sum = 0;
    for (let i = 0; i < bc.districts.length; i++) {
      const o = enComputeDistrictOpenFrac(bc.schedule[i], pGlobal);
      if (o > 0) {
        const d = bc.districts[i];
        sum += (bc.cbVotesByDist[d.id] || d.votes) * o;
      }
    }
    return (sum / bc.totalCbVotesAll) * 100;
  }
  return enComputeOpenPctAt(bc, u);
}

function getEnTimeSeriesAllCatalog(bc, currentFrame, ctx) {
  const { race, scope, useAlliance, pid, dIdx } = ctx;
  if (race === 'cb') {
    const rankedNow = (currentFrame?.cb?.nationalRanked || []).length > 0
      ? currentFrame.cb.nationalRanked.map((x) => x.cand).filter(Boolean)
      : bc.cbCandidates;
    return rankedNow.map((c) => ({
      key: `s_${c.id}`,
      id: c.id,
      name: c.name,
      color: c.color || '#94a3b8',
    }));
  }
  if (useAlliance) {
    const board = enGetEffectiveAllianceBoard(currentFrame?.mv, bc);
    return board.map((b) => ({
      key: `s_${b.id}`,
      id: b.id,
      name: b.short || b.name,
      color: b.color || '#94a3b8',
    }));
  }
  let rankedIds = null;
  if (scope === 'district' && dIdx !== null) {
    rankedIds = currentFrame?.mv?.distResults?.[dIdx]?.ranked?.map((x) => x.id);
  } else if (scope === 'province') {
    rankedIds = enGetEffectiveProvRanked(currentFrame?.mv?.provinceResults?.[pid], bc).map((x) => x.id);
  } else {
    rankedIds = enGetEffectivePartyBoard(currentFrame?.mv, bc).map((x) => x.id);
  }
  const mergedJL = enIsJointListMerged(bc);
  const effNatSeats = enGetEffectiveSeatsTotal(currentFrame?.mv, bc);
  const orderedParties = [];
  const seen = new Set();
  for (const id of (rankedIds || [])) {
    if ((bc.njlPartnerMap[id] && (mergedJL || !(effNatSeats[id] > 0))) || seen.has(id)) continue;
    const p = bc.partyById[id];
    if (p) { orderedParties.push(p); seen.add(id); }
  }
  for (const p of bc.simParties) {
    if (bc.njlPartnerMap[p.id] || seen.has(p.id)) continue;
    orderedParties.push(p);
    seen.add(p.id);
  }
  return orderedParties.map((p) => ({
    key: `s_${p.id}`,
    id: p.id,
    name: p.short,
    color: p.color || '#94a3b8',
  }));
}

function toggleEnTimeSeriesFilter(action, targetId = null) {
  const bc = enState.broadcast;
  if (!bc) return;
  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;
  const ctx = enResolveTimeSeriesContext(bc, frame);
  const allSeries = getEnTimeSeriesAllCatalog(bc, frame, ctx);
  if (allSeries.length === 0) return;

  if (!enState.tsSelectedIdsByMode || typeof enState.tsSelectedIdsByMode !== 'object') {
    enState.tsSelectedIdsByMode = { mv_party: null, mv_alliance: null, cb: null };
  }

  const modeKey = ctx.seriesModeKey;
  if (action === 'reset') {
    enState.tsSelectedIdsByMode[modeKey] = null;
  } else if (action === 'all') {
    enState.tsSelectedIdsByMode[modeKey] = allSeries.map((s) => s.id);
  } else if (action === 'toggle' && targetId) {
    const validIds = new Set(allSeries.map((s) => s.id));
    const defaultCount = ctx.race === 'cb' ? Math.min(6, allSeries.length) : Math.min(7, allSeries.length);
    const curArr = Array.isArray(enState.tsSelectedIdsByMode[modeKey])
      ? enState.tsSelectedIdsByMode[modeKey].filter((id) => validIds.has(id))
      : allSeries.slice(0, defaultCount).map((s) => s.id);
    const nextSet = new Set(curArr);
    if (nextSet.has(targetId)) {
      if (nextSet.size <= 1) {
        // Son aktif çizgi kapatıldığında varsayılana dön
        enState.tsSelectedIdsByMode[modeKey] = null;
      } else {
        nextSet.delete(targetId);
        enState.tsSelectedIdsByMode[modeKey] = Array.from(nextSet);
      }
    } else {
      nextSet.add(targetId);
      enState.tsSelectedIdsByMode[modeKey] = Array.from(nextSet);
    }
  }

  enTsLastRenderMs = 0;
  renderElectionNightFrame();
}

function buildEnTimeSeriesData(bc, currentFrame) {
  if (!bc || !currentFrame) return { points: [], series: [], allSeries: [], activeIdSet: new Set(), hasCustomFilter: false, ctx: null, scopeLabel: '', openPctNow: 0, openVotesNow: 0 };
  const ctx = enResolveTimeSeriesContext(bc, currentFrame);
  const { race, scope, metric, xAxis, useAlliance, seriesModeKey, pid, provMeta, dIdx } = ctx;

  // Tüm mevcut parti/ittifak/aday listesi + aktif seçili filtre
  const allSeries = getEnTimeSeriesAllCatalog(bc, currentFrame, ctx);
  const allIdSet = new Set(allSeries.map((s) => s.id));
  const rawSel = enState.tsSelectedIdsByMode?.[seriesModeKey];
  const validSel = Array.isArray(rawSel) ? rawSel.filter((id) => allIdSet.has(id)) : null;
  const hasCustomFilter = Boolean(validSel && validSel.length > 0);
  const defaultLimit = race === 'cb' ? 6 : 7;
  const activeIds = hasCustomFilter ? validSel : allSeries.slice(0, defaultLimit).map((s) => s.id);
  const activeIdSet = new Set(activeIds);
  const series = allSeries.filter((s) => activeIdSet.has(s.id));

  const extractRawValsById = (fr) => {
    let openPct = 0;
    let openedVotes = 0;
    const rawById = {};
    if (race === 'cb' && fr.cb) {
      if (scope === 'district' && dIdx !== null) {
        const dr = fr.cb.distResults[dIdx];
        openPct = (dr?.openFrac || 0) * 100;
        openedVotes = dr?.openedVotes || 0;
        if (dr?.simVotes) Object.assign(rawById, dr.simVotes);
      } else if (scope === 'province') {
        const pr = fr.cb.provinceResults[pid];
        openPct = pr?.openPct || 0;
        openedVotes = pr?.openedVotes || 0;
        if (pr?.simVotes) Object.assign(rawById, pr.simVotes);
      } else {
        openPct = fr.cb.nationalOpenPct || 0;
        openedVotes = fr.cb.natOpenedVotes || 0;
        if (fr.cb.natVotes) Object.assign(rawById, fr.cb.natVotes);
      }
    } else if (fr.mv) {
      if (scope === 'district' && dIdx !== null) {
        const dr = fr.mv.distResults[dIdx];
        openPct = (dr?.openFrac || 0) * 100;
        openedVotes = dr?.openedVotes || 0;
        if (dr?.simVotes) Object.assign(rawById, dr.simVotes);
      } else if (scope === 'province') {
        const pr = fr.mv.provinceResults[pid];
        openPct = pr?.openPct || 0;
        openedVotes = pr?.openedVotes || 0;
        const src = metric === 'seats' ? enGetEffectiveUnitSeats(pr, bc) : pr?.simVotes;
        if (src) Object.assign(rawById, src);
      } else if (useAlliance) {
        openPct = fr.mv.nationalOpenPct || 0;
        openedVotes = fr.mv.natOpenedVotes || 0;
        for (const b of enGetEffectiveAllianceBoard(fr.mv, bc)) {
          rawById[b.id] = metric === 'seats' ? (b.seats ?? 0) : (b.pct ?? 0);
        }
      } else {
        openPct = fr.mv.nationalOpenPct || 0;
        openedVotes = fr.mv.natOpenedVotes || 0;
        const src = metric === 'seats' ? enGetEffectiveSeatsTotal(fr.mv, bc) : fr.mv.natVotes;
        if (src) Object.assign(rawById, src);
      }
    }
    return { openPct, openedVotes, rawById };
  };

  const evaluateFastPctAnchor = (uTime) => {
    const u = Math.max(0, Math.min(1, Number(uTime) || 0));
    const pGlobal = u <= 0 ? 0 : u >= 1 - 1e-6 ? 1 : enGlobalProgressCurve(u);
    const rawById = {};
    if (race === 'cb') {
      const cbK = bc.cbCandIds.length;
      const scratch = new Float64Array(cbK);
      if (scope === 'district' && dIdx !== null) {
        const o = u >= 1 - 1e-6 ? 1 : u <= 0 ? 0 : enComputeDistrictOpenFrac(bc.schedule[dIdx], pGlobal);
        const effO = o >= 1 - 1e-9 ? 1 : o;
        let distOpenV = 0;
        if (effO > 1e-9) {
          const d = bc.districts[dIdx];
          distOpenV = (bc.cbVotesByDist?.[d.id] || d.votes) * effO;
          evalDistrictShareToArray(bc.cbCumByIdx[dIdx], cbK, effO, scratch);
          for (let k = 0; k < cbK; k++) rawById[bc.cbCandIds[k]] = scratch[k];
        }
        return { u, openPct: Number((effO * 100).toFixed(2)), openedVotes: distOpenV, rawById };
      }
      const dList = scope === 'province' ? (provMeta?.dIndices || []) : null;
      const totalW = scope === 'province' ? (provMeta?.totalCbVotes || 0) : (bc.totalCbVotesAll || 0);
      const count = dList ? dList.length : bc.districts.length;
      const sums = new Float64Array(cbK);
      let openV = 0;
      for (let j = 0; j < count; j++) {
        const di = dList ? dList[j] : j;
        const o = u >= 1 - 1e-6 ? 1 : u <= 0 ? 0 : enComputeDistrictOpenFrac(bc.schedule[di], pGlobal);
        if (o <= 1e-9) continue;
        const effO = o >= 1 - 1e-9 ? 1 : o;
        const d = bc.districts[di];
        const ov = (bc.cbVotesByDist?.[d.id] || d.votes) * effO;
        openV += ov;
        evalDistrictShareToArray(bc.cbCumByIdx[di], cbK, effO, scratch);
        for (let k = 0; k < cbK; k++) sums[k] += scratch[k] * ov;
      }
      if (openV > 1e-9) {
        const inv = 1 / openV;
        for (let k = 0; k < cbK; k++) rawById[bc.cbCandIds[k]] = sums[k] * inv;
      }
      const openPct = totalW > 0 ? Number(((openV / totalW) * 100).toFixed(2)) : 0;
      return { u, openPct, openedVotes: openV, rawById };
    }

    const simK = bc.simPartyIds.length;
    const scratch = new Float64Array(simK);
    if (scope === 'district' && dIdx !== null) {
      const o = u >= 1 - 1e-6 ? 1 : u <= 0 ? 0 : enComputeDistrictOpenFrac(bc.schedule[dIdx], pGlobal);
      const effO = o >= 1 - 1e-9 ? 1 : o;
      let distOpenV = 0;
      if (effO > 1e-9) {
        distOpenV = bc.districts[dIdx].votes * effO;
        evalDistrictShareToArray(bc.mvCumByIdx[dIdx], simK, effO, scratch);
        for (let k = 0; k < simK; k++) {
          const id = bc.simPartyIds[k];
          rawById[id] = bc.njlPartnerMap[id] ? 0 : scratch[k];
        }
      }
      return { u, openPct: Number((effO * 100).toFixed(2)), openedVotes: distOpenV, rawById };
    }
    const dList = scope === 'province' ? (provMeta?.dIndices || []) : null;
    const totalW = scope === 'province' ? (provMeta?.totalMvVotes || 0) : (bc.totalMvVotesAll || 0);
    const count = dList ? dList.length : bc.districts.length;
    const sums = new Float64Array(simK);
    let openV = 0;
    for (let j = 0; j < count; j++) {
      const di = dList ? dList[j] : j;
      const o = u >= 1 - 1e-6 ? 1 : u <= 0 ? 0 : enComputeDistrictOpenFrac(bc.schedule[di], pGlobal);
      if (o <= 1e-9) continue;
      const effO = o >= 1 - 1e-9 ? 1 : o;
      const ov = bc.districts[di].votes * effO;
      openV += ov;
      evalDistrictShareToArray(bc.mvCumByIdx[di], simK, effO, scratch);
      for (let k = 0; k < simK; k++) sums[k] += scratch[k] * ov;
    }
    const natVotes = {};
    if (openV > 1e-9) {
      const inv = 1 / openV;
      for (let k = 0; k < simK; k++) {
        const id = bc.simPartyIds[k];
        natVotes[id] = bc.njlPartnerMap[id] ? 0 : sums[k] * inv;
      }
    }
    if (useAlliance) {
      const cov = new Set();
      for (const all of bc.alliances) {
        const mems = (all.members || []).filter((id) => id !== 'diger' && bc.partyById[id] && !cov.has(id));
        if (!mems.length) continue;
        let sum = 0;
        for (const id of mems) { cov.add(id); sum += natVotes[id] || 0; }
        rawById[all.id] = sum;
      }
      for (const p of bc.parties) {
        if (!cov.has(p.id)) rawById[`solo_${p.id}`] = natVotes[p.id] || 0;
      }
    } else {
      Object.assign(rawById, natVotes);
    }
    const openPct = totalW > 0 ? Number(((openV / totalW) * 100).toFixed(2)) : 0;
    return { u, openPct, openedVotes: openV, rawById };
  };

  const nowSnapshot = extractRawValsById(currentFrame);
  const T = Math.max(1, bc.totalFrames);
  const curU = Math.max(0, Math.min(1, Number(currentFrame.uTime) || 0));
  const rawSamples = [];

  if (xAxis === 'ballot') {
    const openNow = Math.max(0, Math.min(100, nowSnapshot.openPct || 0));
    if (openNow <= 1e-4) {
      rawSamples.push({ u: curU, openPct: openNow, openedVotes: nowSnapshot.openedVotes, rawById: nowSnapshot.rawById });
    } else {
      bc.tsBallotCache = bc.tsBallotCache || {};
      const cacheKey = `${scope}|${race}|${pid}|${ctx.distId || ''}|${metric}|${useAlliance ? 'all' : 'p'}`;
      let entry = bc.tsBallotCache[cacheKey];
      if (!entry) {
        entry = { anchors: [] };
        bc.tsBallotCache[cacheKey] = entry;
      }

      const stepPct = 2.5;
      const minTarget = 0.35;
      const neededTargets = [];
      if (openNow > minTarget + 0.1) neededTargets.push(minTarget);
      for (let t = stepPct; t < openNow - 0.15 && t < 99.85; t += stepPct) {
        neededTargets.push(t);
      }

      const findEarliestUForOpenPct = (targetPct, loStart, hiEnd) => {
        let lo = loStart;
        let hi = hiEnd;
        for (let iter = 0; iter < 16; iter++) {
          const mid = 0.5 * (lo + hi);
          if (enComputeScopeOpenPctAt(bc, ctx, mid) < targetPct) lo = mid;
          else hi = mid;
        }
        return hi;
      };

      const existingCount = entry.anchors.length;
      let prevU = existingCount > 0 ? entry.anchors[existingCount - 1].u : 0;
      let prevPtOpen = existingCount > 0 ? entry.anchors[existingCount - 1].openPct : -1;

      for (let i = 0; i < neededTargets.length; i++) {
        const targetPct = neededTargets[i];
        if (targetPct <= prevPtOpen + 0.05) continue;
        const uFound = findEarliestUForOpenPct(targetPct, prevU, Math.max(prevU, curU));
        prevU = uFound;
        if (metric === 'pct') {
          const snap = evaluateFastPctAnchor(uFound);
          if (snap.openPct > prevPtOpen + 0.05) {
            entry.anchors.push(snap);
            prevPtOpen = snap.openPct;
          }
        } else {
          const fr = evaluateBroadcastFrame(bc, Math.round(uFound * T), uFound);
          if (fr) {
            const snap = extractRawValsById(fr);
            const frOpen = Number((snap.openPct || 0).toFixed(2));
            if (frOpen > prevPtOpen + 0.05) {
              entry.anchors.push({ u: fr.uTime || uFound, openPct: frOpen, openedVotes: snap.openedVotes, rawById: snap.rawById });
              prevPtOpen = frOpen;
            }
          }
        }
      }

      for (let i = 0; i < entry.anchors.length; i++) {
        const a = entry.anchors[i];
        if (a.openPct >= openNow - 0.15) break;
        rawSamples.push(a);
      }
      rawSamples.push({ u: curU, openPct: openNow, openedVotes: nowSnapshot.openedVotes, rawById: nowSnapshot.rawById });
    }
  } else {
    const sampleStep = Math.max(2, Math.floor(T / 36));
    const maxSampleF = Math.min(T, Math.floor(curU * T + 1e-6));
    const f0 = evaluateBroadcastFrame(bc, 0);
    if (f0) {
      const s0 = extractRawValsById(f0);
      rawSamples.push({ u: f0.uTime || 0, openPct: s0.openPct, openedVotes: s0.openedVotes, rawById: s0.rawById });
    }
    for (let f = sampleStep; f <= maxSampleF; f += sampleStep) {
      const fr = evaluateBroadcastFrame(bc, f);
      if (fr) {
        const sr = extractRawValsById(fr);
        rawSamples.push({ u: fr.uTime || 0, openPct: sr.openPct, openedVotes: sr.openedVotes, rawById: sr.rawById });
      }
    }
    const lastS = rawSamples[rawSamples.length - 1];
    if (!lastS || Math.abs((lastS.u || 0) - curU) > 1e-4) {
      rawSamples.push({ u: curU, openPct: nowSnapshot.openPct, openedVotes: nowSnapshot.openedVotes, rawById: nowSnapshot.rawById });
    }
  }

  const points = [];
  for (let idx = 0; idx < rawSamples.length; idx++) {
    const smp = rawSamples[idx];
    const openPct = smp.openPct || 0;
    const hasVotes = openPct > 1e-5;
    const roundedOpen = xAxis === 'ballot' ? Number(openPct.toFixed(2)) : Number(openPct.toFixed(1));
    const pt = {
      _idx: points.length,
      u: Number((smp.u || 0).toFixed(4)),
      clock: enFormatClock(smp.u || 0),
      openPct: roundedOpen,
      openedVotes: Math.round(smp.openedVotes || 0),
    };
    for (const s of series) {
      if (!hasVotes) {
        pt[s.key] = null;
      } else {
        const raw = Number(smp.rawById[s.id]) || 0;
        pt[s.key] = metric === 'seats' ? Math.round(raw) : Number(raw.toFixed(2));
      }
    }
    if (xAxis === 'ballot' && points.length > 0 && pt.openPct <= points[points.length - 1].openPct + 1e-4) {
      if (idx === rawSamples.length - 1) {
        pt._idx = points.length - 1;
        points[points.length - 1] = pt;
      }
      continue;
    }
    points.push(pt);
  }

  const provName = provMeta ? `${provMeta.prov.plate} ${provMeta.prov.name}` : 'İl';
  const distName = dIdx !== null && bc.districts[dIdx] ? `${bc.districts[dIdx].name} (${provMeta?.prov?.name || ''})` : 'İlçe';
  const scopeLabel = scope === 'national'
    ? 'Türkiye Geneli (81 İl / 973 İlçe)'
    : scope === 'province'
      ? `${provName} (${provMeta?.dIndices?.length || 0} İlçe)`
      : distName;

  return {
    points,
    series,
    allSeries,
    activeIdSet,
    hasCustomFilter,
    ctx,
    scopeLabel,
    openPctNow: nowSnapshot.openPct,
    openVotesNow: nowSnapshot.openedVotes,
  };
}

function renderEnTimeSeriesControls(bc, tsData) {
  const { ctx, scopeLabel, openPctNow, openVotesNow } = tsData;
  if (!ctx) return;

  const titleEl = document.getElementById('enTsTitle');
  if (titleEl) {
    titleEl.textContent = ctx.xAxis === 'ballot'
      ? '📈 Açılan Sandığa Göre Oy Değişimi'
      : '📈 Zamana Bağlı Oy Değişimi';
  }
  const descEl = document.getElementById('enTsDesc');
  if (descEl) {
    descEl.textContent = ctx.xAxis === 'ballot'
      ? 'İlçe ve illerden gelen verilerin açılan sandık oranına (%0 → %100) bağlı değişimini takip edin.'
      : 'İlçe ve illerden gelen sandık verilerinin yayın saati boyunca değişimini takip edin.';
  }

  const subEl = document.getElementById('enTsSubLabel');
  if (subEl) {
    const isEmbargo = Boolean(tsData.embargoActive);
    subEl.textContent = isEmbargo
      ? `${scopeLabel} · %${enFmtPct(openPctNow, 1)} Sandık · 🔒 Seçim Yayın Yasağı Aktif`
      : `${scopeLabel} · %${enFmtPct(openPctNow, 1)} Sandık · ${enFmtInt(openVotesNow)} oy`;
  }

  document.querySelectorAll('.en-ts-xaxis-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-ts-xaxis') === ctx.xAxis;
    btn.className = `en-ts-xaxis-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });

  document.querySelectorAll('.en-ts-scope-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-ts-scope') === ctx.scope;
    btn.className = `en-ts-scope-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });

  const provSel = document.getElementById('enTsProvinceSelect');
  if (provSel) {
    const showProv = ctx.scope === 'province' || ctx.scope === 'district';
    provSel.classList.toggle('hidden', !showProv);
    if (showProv) {
      if (provSel.options.length !== PROVINCES.length) {
        provSel.innerHTML = PROVINCES.map((p) => `<option value="${p.id}">${p.plate} ${enEscapeHtml(p.name)}</option>`).join('');
      }
      provSel.value = String(ctx.pid);
    }
  }

  const distSel = document.getElementById('enTsDistrictSelect');
  if (distSel) {
    const showDist = ctx.scope === 'district' && Boolean(ctx.provMeta);
    distSel.classList.toggle('hidden', !showDist);
    if (showDist && ctx.provMeta) {
      const distList = ctx.provMeta.dIndices
        .map((di) => bc.districts[di])
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      const curProvAttr = distSel.getAttribute('data-prov-id');
      if (curProvAttr !== String(ctx.pid)) {
        distSel.setAttribute('data-prov-id', String(ctx.pid));
        distSel.innerHTML = distList.map((d) => `<option value="${enEscapeHtml(d.id)}">${enEscapeHtml(d.name)}</option>`).join('');
      }
      if (ctx.distId) distSel.value = ctx.distId;
    }
  }

  const raceWrap = document.getElementById('enTsRaceWrap');
  if (raceWrap) {
    raceWrap.classList.toggle('hidden', !(bc.hasMv && bc.hasCb));
    document.querySelectorAll('.en-ts-race-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-ts-race') === ctx.race;
      btn.className = `en-ts-race-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
  }

  const metricWrap = document.getElementById('enTsMetricWrap');
  if (metricWrap) {
    const canSeats = ctx.race === 'mv' && ctx.scope !== 'district';
    metricWrap.classList.toggle('hidden', !canSeats);
    document.querySelectorAll('.en-ts-metric-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-ts-metric') === ctx.metric;
      btn.className = `en-ts-metric-btn px-2 py-1 rounded-md font-bold transition ${active ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'}`;
    });
  }

  const ballotWrap = document.getElementById('enTsShowBallotWrap');
  if (ballotWrap) {
    ballotWrap.classList.toggle('hidden', ctx.xAxis === 'ballot');
  }
  const ballotToggle = document.getElementById('enTsShowBallotToggle');
  if (ballotToggle) {
    ballotToggle.checked = Boolean(enState.tsShowBallot);
  }

  const chipsWrap = document.getElementById('enTsSeriesChipsWrap');
  if (chipsWrap) {
    const allSeries = tsData.allSeries || [];
    const activeIdSet = tsData.activeIdSet || new Set();
    const hasCustomFilter = Boolean(tsData.hasCustomFilter);
    if (allSeries.length === 0 || tsData.embargoActive) {
      chipsWrap.innerHTML = '';
    } else {
      const chipBtns = allSeries.map((s) => {
        const isActive = activeIdSet.has(s.id);
        const bgTint = isActive ? `${s.color}22` : '';
        const borderStyle = isActive ? `border-color:${s.color};background:${bgTint}` : '';
        return `<button type="button" data-en-ts-series-id="${enEscapeHtml(s.id)}" aria-pressed="${isActive ? 'true' : 'false'}" style="${borderStyle}" class="en-ts-series-chip inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
          isActive
            ? 'text-white shadow-xs'
            : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600 opacity-75'
        }"><span class="w-2 h-2 rounded-full shrink-0" style="background:${s.color}"></span><span>${enEscapeHtml(s.name)}</span></button>`;
      });
      const showAllBtn = activeIdSet.size < allSeries.length
        ? '<button type="button" data-en-ts-chip-action="all" class="en-ts-chip-action px-2 py-1 rounded-lg text-[10.5px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 transition">Tümü</button>'
        : '';
      const resetBtn = hasCustomFilter
        ? '<button type="button" data-en-ts-chip-action="reset" class="en-ts-chip-action px-2 py-1 rounded-lg text-[10.5px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition">Varsayılan</button>'
        : '';
      chipsWrap.innerHTML = `<span class="text-[10.5px] font-bold text-slate-400 mr-0.5">Çizgiler:</span>${chipBtns.join('')}${showAllBtn}${resetBtn}`;
    }
  }
}

function renderEnTimeSeriesChart(bc, frame, forceRender = false) {
  if (!bc || !frame) return;
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const throttleMs = enState.isScrubbing ? 140 : 180;
  if (!forceRender && ((enState.isPlaying && enState.updateMode === 'continuous') || enState.isScrubbing) && (nowMs - enTsLastRenderMs < throttleMs) && (frame.uTime || 0) < 1 - 1e-6) {
    return;
  }

  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const tsData = buildEnTimeSeriesData(bc, frame);
  tsData.embargoActive = embargo.active;
  renderEnTimeSeriesControls(bc, tsData);

  const host = document.getElementById('enRechartsHost');
  if (!host) return;

  const ReactObj = typeof window !== 'undefined' ? window.React : null;
  const ReactDOMObj = typeof window !== 'undefined' ? window.ReactDOM : null;
  const RechartsObj = typeof window !== 'undefined' ? window.Recharts : null;

  if (!ReactObj || !ReactDOMObj || !RechartsObj) {
    host.innerHTML = embargo.active
      ? '<div class="w-full h-full flex items-center justify-center text-xs text-amber-300">🔒 Seçim yayın yasağı kalkana kadar zaman serisi grafiği gizlidir.</div>'
      : '<div class="w-full h-full flex items-center justify-center text-xs text-slate-400">Recharts grafik kütüphanesi yüklenemedi.</div>';
    return;
  }
  enTsLastRenderMs = nowMs;

  if (!enTsReactRoot || enTsLastHostEl !== host) {
    if (typeof ReactDOMObj.createRoot === 'function') {
      enTsReactRoot = ReactDOMObj.createRoot(host);
    } else {
      enTsReactRoot = { render: (el) => ReactDOMObj.render(el, host) };
    }
    enTsLastHostEl = host;
  }

  const h = ReactObj.createElement;
  if (embargo.active) {
    enTsLastChartSig = null;
    enTsLastLineSig = null;
    const pctLabel = enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0);
    const condText = embargo.mode === 'time'
      ? `Saat ${embargo.timeStr} olana kadar zaman ve sandık bazlı değişim grafiği gizlidir.`
      : embargo.mode === 'pct'
        ? `Oyların %${pctLabel}'i girilene kadar zaman ve sandık bazlı değişim grafiği gizlidir.`
        : `Saat ${embargo.timeStr} olana veya oyların %${pctLabel}'i girilene kadar zaman ve sandık bazlı değişim grafiği gizlidir.`;
    enTsReactRoot.render(
      h(
        'div',
        { className: 'w-full h-[280px] rounded-xl bg-slate-900/70 border border-amber-500/30 flex flex-col items-center justify-center gap-2 px-4 text-center' },
        h('div', { className: 'text-2xl leading-none' }, '🔒'),
        h('div', { className: 'text-sm font-extrabold text-amber-200' }, 'Seçim Yayın Yasağı Aktif'),
        h('div', { className: 'text-xs text-slate-300 max-w-md' }, condText),
      ),
    );
    return;
  }

  const {
    ResponsiveContainer,
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ReferenceLine,
  } = RechartsObj;

  const { points, series, ctx, scopeLabel } = tsData;
  const metric = ctx.metric;
  const xAxisMode = ctx.xAxis;
  const showBallot = xAxisMode === 'time' && Boolean(enState.tsShowBallot);
  const currentRefX = xAxisMode === 'ballot'
    ? Number((tsData.openPctNow || 0).toFixed(2))
    : Number((frame.uTime || 0).toFixed(4));

  const chartModeSig = `${bc.id}|${xAxisMode}|${ctx.scope}|${ctx.pid}|${ctx.distId || ''}|${ctx.race}|${metric}|${ctx.useAlliance ? '1' : '0'}`;
  const lineSig = `${chartModeSig}|${series.map((s) => s.id).join(',')}|${showBallot ? '1' : '0'}`;
  const isMajorTransition = enTsLastChartSig !== null && enTsLastChartSig !== chartModeSig;
  const isLineChange = enTsLastLineSig !== null && enTsLastLineSig !== lineSig;
  const shouldAnimateLines = enTsLastChartSig === null || isMajorTransition || isLineChange;
  enTsLastChartSig = chartModeSig;
  enTsLastLineSig = lineSig;

  if (isMajorTransition) {
    host.classList.remove('en-ts-entering');
    void host.offsetWidth;
    host.classList.add('en-ts-entering');
  }

  enTsTooltipCtx.points = points;
  enTsTooltipCtx.xAxisMode = xAxisMode;
  enTsTooltipCtx.scopeLabel = scopeLabel;
  enTsTooltipCtx.metric = metric;

  const EnTsTooltip = enTsTooltipComponent;

  const xAxisProps = xAxisMode === 'ballot'
    ? {
        dataKey: 'openPct',
        type: 'number',
        domain: [0, 100],
        ticks: [0, 20, 40, 60, 80, 100],
        tickFormatter: (v) => `%${Math.round(v)}`,
        stroke: '#475569',
        tick: { fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' },
      }
    : {
        dataKey: 'u',
        type: 'number',
        domain: [0, 1],
        ticks: [0, 0.25, 0.5, 0.75, 1],
        tickFormatter: (u) => enFormatClock(u),
        stroke: '#475569',
        tick: { fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' },
      };

  const chartEl = h(
    ResponsiveContainer,
    { width: '100%', height: 280 },
    h(
      LineChart,
      { key: chartModeSig, data: points, margin: { top: 8, right: showBallot ? 10 : 14, left: 0, bottom: 2 } },
      h(CartesianGrid, { stroke: '#1e293b', strokeDasharray: '3 3' }),
      h(XAxis, xAxisProps),
      h(YAxis, {
        yAxisId: 'main',
        width: 44,
        allowDecimals: metric !== 'seats',
        domain: metric === 'seats'
          ? [0, (dataMax) => Math.max(5, Math.ceil((Number.isFinite(dataMax) ? dataMax : 20) * 1.1))]
          : [0, (dataMax) => Math.min(100, Math.max(25, Math.ceil((Number.isFinite(dataMax) ? dataMax : 40) / 5) * 5 + 5))],
        tickFormatter: (v) => (metric === 'seats' ? String(Math.round(v)) : `%${Math.round(v)}`),
        stroke: '#475569',
        tick: { fill: '#cbd5e1', fontSize: 11 },
      }),
      showBallot
        ? h(YAxis, {
            yAxisId: 'ballot',
            orientation: 'right',
            width: 40,
            domain: [0, 100],
            tickFormatter: (v) => `%${Math.round(v)}`,
            stroke: '#10b981',
            tick: { fill: '#34d399', fontSize: 10 },
          })
        : null,
      h(Tooltip, {
        content: EnTsTooltip,
        isAnimationActive: true,
        animationDuration: 170,
        animationEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        cursor: { stroke: '#38bdf8', strokeWidth: 1.5, strokeDasharray: '4 3', strokeOpacity: 0.78 },
        wrapperStyle: { pointerEvents: 'none', zIndex: 40, outline: 'none' },
        allowEscapeViewBox: { x: false, y: true },
      }),
      h(Legend, { wrapperStyle: { fontSize: '11px', paddingTop: '4px' } }),
      h(ReferenceLine, {
        x: currentRefX,
        yAxisId: 'main',
        stroke: '#f43f5e',
        strokeDasharray: '4 3',
        strokeWidth: 1.5,
      }),
      ...series.map((s) =>
        h(Line, {
          key: s.key,
          yAxisId: 'main',
          type: 'monotone',
          dataKey: s.key,
          name: s.name,
          stroke: s.color,
          strokeWidth: 2.2,
          dot: false,
          activeDot: { r: 4.5, stroke: '#020617', strokeWidth: 2 },
          connectNulls: false,
          isAnimationActive: shouldAnimateLines,
          animationDuration: isLineChange && !isMajorTransition ? 340 : 480,
          animationEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }),
      ),
      showBallot
        ? h(Line, {
            key: 'openPct',
            yAxisId: 'ballot',
            type: 'monotone',
            dataKey: 'openPct',
            name: 'Açılan Sandık (%)',
            stroke: '#10b981',
            strokeWidth: 1.6,
            strokeDasharray: '5 4',
            dot: false,
            activeDot: { r: 3.5, stroke: '#020617', strokeWidth: 1.5 },
            isAnimationActive: shouldAnimateLines,
            animationDuration: 440,
            animationEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          })
        : null,
    ),
  );

  enTsReactRoot.render(chartEl);
}

/* ---------- Seçim Gecesi Anlık Görüntü PNG Dışa Aktarma ---------- */

const EN_EXPORT_FONT_STACK = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

function enCanvasRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function enTruncateCanvasText(ctx, text, maxW) {
  const raw = String(text || '');
  if (!raw || maxW <= 0) return '';
  if (ctx.measureText(raw).width <= maxW) return raw;
  let out = raw;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

function enSerializeSvgForPng(svgEl) {
  if (!svgEl) return null;
  const vbRaw = String(svgEl.getAttribute('viewBox') || '-15 -15 1470 660').trim().split(/[\s,]+/).map(Number);
  const vb = vbRaw.length === 4 && vbRaw.every(Number.isFinite)
    ? { x: vbRaw[0], y: vbRaw[1], w: vbRaw[2], h: vbRaw[3] }
    : { x: -15, y: -15, w: 1470, h: 660 };
  const clone = svgEl.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  clone.setAttribute('width', String(Math.round(vb.w)));
  clone.setAttribute('height', String(Math.round(vb.h)));
  clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  clone.removeAttribute('class');
  clone.style.fontFamily = EN_EXPORT_FONT_STACK;
  clone.style.overflow = 'visible';

  clone.querySelectorAll('g').forEach((g) => {
    if (g.style && g.style.display === 'none') g.remove();
  });
  clone.querySelectorAll('text').forEach((t) => {
    t.style.fontFamily = EN_EXPORT_FONT_STACK;
  });

  const markup = new XMLSerializer().serializeToString(clone);
  return { markup, vb };
}

function enSvgMarkupToImage(markup) {
  return new Promise((resolve, reject) => {
    if (!markup) {
      resolve(null);
      return;
    }
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err || new Error('SVG görseli yüklenemedi'));
    };
    img.src = url;
  });
}

function enGetExportMapCaption(bc, kind) {
  if (kind === 'cb') {
    const mode = enState.cbMapMode || 'winner';
    if (mode === 'ballot') return 'Açılan Sandık (%)';
    if (mode === 'candidate') {
      const c = (bc?.presSim?.candidates || []).find((x) => x.id === enState.cbMapCandId);
      return c ? `Tek Aday: ${c.name}` : 'Tek Aday';
    }
    if (enState.cbMapWinnerStyle === 'solid') return 'Kazanan Aday (Klasik)';
    if (enState.cbMapWinnerStyle === 'intensity') return 'Kazanan Aday (Yoğunluk)';
    return 'Kazanan Aday';
  }
  const mode = enState.mvMapMode || 'winner';
  if (mode === 'ballot') return 'Açılan Sandık (%)';
  if (mode === 'flipped') return 'El Değiştirenler (2023)';
  if (mode === 'alliance') return 'İttifak Haritası';
  if (mode === 'party' || mode === 'partyDelta') {
    const p = (bc?.parties || []).find((x) => x.id === enState.mvMapPartyId);
    const prefix = mode === 'partyDelta' ? 'Oy Değişimi' : 'Tek Parti';
    return p ? `${prefix}: ${p.short || p.name}` : prefix;
  }
  if (enState.mvMapWinnerStyle === 'solid') return 'Kazanan Parti (Klasik)';
  if (enState.mvMapWinnerStyle === 'intensity') return 'Kazanan Parti (Yoğunluk)';
  return 'Kazanan Parti';
}

async function enRenderBroadcastSnapshotCanvas(templateOverride = null) {
  const bc = enState.broadcast;
  if (!bc) throw new Error('Aktif seçim gecesi yayını bulunamadı.');
  const tplId = templateOverride && EN_PNG_TEMPLATES[templateOverride]
    ? templateOverride
    : (EN_PNG_TEMPLATES[enState.pngTemplate] ? enState.pngTemplate : 'broadcast');
  const tplCfg = EN_PNG_TEMPLATES[tplId];

  const isCont = enState.updateMode === 'continuous';
  const dataU = isCont ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) throw new Error('Yayın karesi okunamadı.');

  const embargo = enEvaluateEmbargoStatus(bc, frame);
  const proj = (!embargo.active && bc.projEnabled && typeof evaluateBroadcastProjection === 'function')
    ? evaluateBroadcastProjection(bc, frame)
    : null;
  const raceCall = (!embargo.active && typeof computeEnRaceCall === 'function')
    ? computeEnRaceCall(bc, frame, proj)
    : null;

  const finished = enState.continuousPos >= 1 - 1e-6;
  const statusInfo = enState.isPlaying
    ? { label: 'CANLI', bg: 'rgba(225,29,72,0.24)', border: 'rgba(244,63,94,0.65)', dot: '#f43f5e', text: '#fda4af' }
    : finished
      ? { label: 'SONUÇLANDI', bg: 'rgba(16,185,129,0.2)', border: 'rgba(52,211,153,0.55)', dot: '#34d399', text: '#6ee7b7' }
      : { label: 'DURAKLATILDI', bg: 'rgba(245,158,11,0.2)', border: 'rgba(251,191,36,0.55)', dot: '#fbbf24', text: '#fcd34d' };

  const clockStr = enFormatClock(enState.continuousPos);
  const openPctStr = `%${enFmtPct(frame.overallOpenPct, 1)}`;
  const sysLabel = bc.seatSystem === 'milliBakiye' ? 'Milli Bakiye' : "D'Hondt";
  const modeLabel = bc.mode === 'both'
    ? (bc.cbIsRunoff ? 'TBMM + CB 2. Tur Özel Yayını' : 'TBMM + Cumhurbaşkanlığı Özel Yayını')
    : bc.mode === 'parliament'
      ? 'TBMM Seçim Özel Yayını'
      : (bc.cbIsRunoff ? 'Cumhurbaşkanlığı 2. Tur Özel Yayını' : 'Cumhurbaşkanlığı 1. Tur Özel Yayını');
  const subLabel = embargo.active
    ? `Seçim Yayın Yasağı Aktif · ${frame.openDistrictsCount}/973 İlçe · ${frame.openProvincesCount}/81 İl Sandık Girişi`
    : `${bc.hasMv ? `${sysLabel} · ` : ''}${frame.openDistrictsCount}/973 İlçe · ${frame.openProvincesCount}/81 İl Veri Girişi`;

  const needMaps = tplId !== 'headline';
  const mvSvgSer = (needMaps && bc.hasMv) ? enSerializeSvgForPng(document.getElementById('enMvMapSvg')) : null;
  const cbSvgSer = (needMaps && bc.hasCb) ? enSerializeSvgForPng(document.getElementById('enCbMapSvg')) : null;
  const [mvImg, cbImg] = await Promise.all([
    mvSvgSer ? enSvgMarkupToImage(mvSvgSer.markup).catch(() => null) : Promise.resolve(null),
    cbSvgSer ? enSvgMarkupToImage(cbSvgSer.markup).catch(() => null) : Promise.resolve(null),
  ]);

  let mvItems = [];
  let mvSubNote = '';
  if (bc.hasMv && frame.mv && !embargo.active) {
    const isMergedJL = enIsJointListMerged(bc);
    const jlMainSet = new Set(isMergedJL ? (bc.jointListMainPartyIds || []) : []);
    const tbmmSortBy = enState.tbmmSortBy === 'vote' ? 'vote' : 'seats';
    const rawItems = enState.boardTab === 'alliance'
      ? enGetEffectiveAllianceBoard(frame.mv, bc).map((b) => ({ id: b.id, name: b.short || b.name, color: b.color, pct: b.pct, seats: b.seats, passed: b.passed, isNjlPartner: false, isJlMain: false }))
      : enGetEffectivePartyBoard(frame.mv, bc).map((x) => ({ id: x.id, name: x.party.short || x.party.name, color: x.party.color, pct: x.pct, seats: x.seats, passed: x.eligible, isNjlPartner: Boolean(x.isNjlPartner), isJlMain: isMergedJL && jlMainSet.has(x.id) && x.seats > 0 }));
    const sortedItems = typeof sortElectionResultRows === 'function'
      ? sortElectionResultRows(rawItems, tbmmSortBy, {
          getId: (x) => x.id,
          getSeats: (x) => x.seats,
          getVal: (x) => x.pct,
          isDiger: (x) => enIsDigerId(x.id),
        })
      : rawItems.slice().sort((a, b) =>
          enDigerLastCmpById(a.id, b.id) ||
          (tbmmSortBy === 'seats' ? ((b.seats - a.seats) || (b.pct - a.pct)) : ((b.pct - a.pct) || (b.seats - a.seats)))
        );
    const scoreP2M = enState.boardTab === 'alliance' || isMergedJL ? {} : (frame.mv.natJlP2M || {});
    const ordered = enState.boardTab === 'alliance' || isMergedJL
      ? sortedItems
      : enOrderWithJlPartners(sortedItems, scoreP2M, {
          getId: (x) => x.id,
          getSeats: (x) => x.seats,
          getVal: (x) => x.pct,
          isDiger: (x) => enIsDigerId(x.id),
          sortBy: tbmmSortBy,
        });
    mvItems = typeof slicePreservingJointListPartners === 'function'
      ? slicePreservingJointListPartners(ordered, 10, scoreP2M, (x) => x.id)
      : ordered.slice(0, 10);
    const thrText = bc.thresholdEnabled
      ? (frame.mv.thresholdIgnored ? 'Baraj Geçersiz' : `Baraj %${enFmtPct(bc.thresholdPct, 1)}`)
      : 'Barajsız';
    mvSubNote = `${enState.boardTab === 'alliance' ? 'İttifak Bazlı' : 'Parti Bazlı'} · ${thrText} · ${frame.mv.countedMvTotal}/600 MV`;
  }

  let cbItems = [];
  let cbCallNote = '';
  if (bc.hasCb && frame.cb && !embargo.active) {
    cbItems = (frame.cb.nationalRanked || []).slice(0, 6);
    const top = frame.cb.leader;
    if (!top || frame.cb.nationalOpenPct <= 1e-6) cbCallNote = 'Sandık bekleniyor';
    else if (raceCall?.cb?.called) cbCallNote = raceCall.cb.headline;
    else if (top.val > 50) cbCallNote = `${top.cand.name} %50+1 üstünde (%${enFmtPct(top.val, 2)})`;
    else cbCallNote = `2. Tur sınırında · %${enFmtPct(frame.cb.nationalOpenPct, 1)} sandık`;
  }

  let chyronTag = finished ? 'KESİN SONUÇ' : (raceCall?.primary?.called ? 'ÇAĞRI İLANI' : 'SON DAKİKA');
  let chyronText = '';
  if (embargo.active) {
    chyronTag = 'YAYIN YASAĞI';
    chyronText = embargo.mode === 'pct'
      ? `Oyların %${enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0)}'i girilene kadar sonuçlar gizli (Açılan sandık: ${openPctStr})`
      : `Seçim yasağı sürüyor · Saat ${embargo.timeStr} hedefine kalan: ${enFormatClockCountdownHMS(embargo.remainingBroadcastMin)}`;
  } else {
    const visibleMs = (bc.milestones || []).filter((m) => m.frameIdx <= frame.frameIdx);
    const latestM = visibleMs.length > 0 ? visibleMs[visibleMs.length - 1] : null;
    const parts = [];
    if (raceCall?.primary?.called) parts.push(raceCall.primary.headline);
    if (latestM?.text) parts.push(latestM.text);
    if (proj?.mv) {
      const mvList = enState.boardTab === 'alliance' ? proj.mv.allianceItems : proj.mv.partyItems;
      const lead = enPickNonDiger(mvList) || mvList?.[0];
      if (lead) parts.push(`TBMM Projeksiyon: ${lead.name} ${lead.projSeats} MV (301+: ${enFmtProjProb(lead.majorityProb)})`);
    }
    if (proj?.cb?.items?.[0]) {
      const c = proj.cb.items[0];
      parts.push(
        proj.cb.cbIsRunoff
          ? `CB 2. Tur Projeksiyon: ${c.cand.name} %${enFmtPct(c.projPct, 2)}`
          : `CB %50+1: ${c.cand.name} %${enFmtPct(c.projPct, 1)} · 1. Tur Bitiş ${enFmtProjProb(proj.cb.firstRoundFinishProb)}`
      );
    }
    chyronText = parts.length > 0 ? parts.join('   •   ') : 'İlçe ve illerden gelen sandık verileri canlı yayına aktarılıyor.';
  }

  const drawChyronBar = (ctx, x, y, w, h) => {
    ctx.fillStyle = '#090f1d';
    enCanvasRoundRect(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(225,29,72,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = `900 11.5px ${EN_EXPORT_FONT_STACK}`;
    const tagTextW = ctx.measureText(chyronTag).width;
    const tagW = tagTextW + 24;
    ctx.fillStyle = embargo.active ? '#d97706' : (finished ? '#059669' : '#e11d48');
    enCanvasRoundRect(ctx, x + 10, y + (h - 32) / 2, tagW, 32, 7);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(chyronTag, x + 22, y + h / 2 + 0.5);

    const stampText = `${openPctStr} Sandık  ·  ${clockStr}`;
    ctx.font = `700 11.5px ${EN_EXPORT_FONT_STACK}`;
    const stampW = ctx.measureText(stampText).width + 20;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(stampText, x + w - 14, y + h / 2 + 0.5);
    ctx.textAlign = 'left';

    const headlineMaxW = Math.max(80, w - tagW - stampW - 44);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `700 13px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, chyronText, headlineMaxW), x + 10 + tagW + 14, y + h / 2 + 0.5);
  };

  const drawBroadcastHeader = (ctx, W, hdrH, pad, compact = false) => {
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hdrH);
    hdrGrad.addColorStop(0, '#0f172a');
    hdrGrad.addColorStop(1, '#111827');
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hdrH);

    const topBarGrad = ctx.createLinearGradient(0, 0, W, 0);
    topBarGrad.addColorStop(0, '#e11d48');
    topBarGrad.addColorStop(0.5, '#0284c7');
    topBarGrad.addColorStop(1, '#10b981');
    ctx.fillStyle = topBarGrad;
    ctx.fillRect(0, 0, W, 4);

    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, hdrH);
    ctx.lineTo(W, hdrH);
    ctx.stroke();

    ctx.font = `800 ${compact ? 12 : 13}px ${EN_EXPORT_FONT_STACK}`;
    const stTextW = ctx.measureText(statusInfo.label).width;
    const pillW = stTextW + 34;
    const pillX = pad;
    const pillY = compact ? 18 : 24;
    ctx.fillStyle = statusInfo.bg;
    enCanvasRoundRect(ctx, pillX, pillY, pillW, 28, 8);
    ctx.fill();
    ctx.strokeStyle = statusInfo.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = statusInfo.dot;
    ctx.beginPath();
    ctx.arc(pillX + 14, pillY + 14, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = statusInfo.text;
    ctx.fillText(statusInfo.label, pillX + 24, pillY + 14.5);

    const titleX = pillX + pillW + 14;
    let kpiRightX = W - pad;

    const drawHeaderKpi = (label, value, color) => {
      ctx.font = `900 ${compact ? 20 : 24}px ${EN_EXPORT_FONT_STACK}`;
      const vW = ctx.measureText(value).width;
      ctx.font = `700 ${compact ? 9.5 : 10.5}px ${EN_EXPORT_FONT_STACK}`;
      const lW = ctx.measureText(label).width;
      const blockW = Math.max(vW, lW, compact ? 76 : 92);
      const x0 = kpiRightX - blockW;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${compact ? 9.5 : 10.5}px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(label, kpiRightX, compact ? 28 : 34);
      ctx.fillStyle = color;
      ctx.font = `900 ${compact ? 20 : 24}px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(value, kpiRightX, compact ? 55 : 64);
      ctx.textAlign = 'left';
      kpiRightX = x0 - (compact ? 20 : 28);
      ctx.strokeStyle = 'rgba(51,65,85,0.85)';
      ctx.beginPath();
      ctx.moveTo(kpiRightX + (compact ? 10 : 14), compact ? 20 : 24);
      ctx.lineTo(kpiRightX + (compact ? 10 : 14), hdrH - 22);
      ctx.stroke();
    };

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 ${compact ? 9.5 : 10.5}px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText('YAYIN SAATİ', kpiRightX, compact ? 28 : 34);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `900 ${compact ? 20 : 24}px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(clockStr, kpiRightX, compact ? 55 : 64);
    ctx.textAlign = 'left';
    kpiRightX -= compact ? 98 : 118;
    ctx.strokeStyle = 'rgba(51,65,85,0.85)';
    ctx.beginPath();
    ctx.moveTo(kpiRightX + 12, compact ? 20 : 24);
    ctx.lineTo(kpiRightX + 12, hdrH - 22);
    ctx.stroke();

    if (bc.hasMv && frame.mv) {
      const mvCountVal = embargo.active ? '— / 600' : `${frame.mv.countedMvTotal} / 600`;
      drawHeaderKpi('AÇILAN MV', mvCountVal, '#f8fafc');
    }
    drawHeaderKpi('AÇILAN SANDIK', openPctStr, '#34d399');

    const maxTitleW = Math.max(180, kpiRightX - titleX - 18);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${compact ? 18 : 22}px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, modeLabel, maxTitleW), titleX, compact ? 31 : 37);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${compact ? 11.5 : 13}px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, subLabel, maxTitleW), titleX, compact ? 58 : 68);
  };

  const drawEmbargoBlock = (ctx, x, y, w, h) => {
    ctx.fillStyle = 'rgba(120,53,15,0.22)';
    enCanvasRoundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245,158,11,0.5)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#fcd34d';
    ctx.font = `800 17px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText('🔒 SEÇİM YAYIN YASAĞI AKTİF', x + 22, y + 36);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 13.5px ${EN_EXPORT_FONT_STACK}`;
    const embMsg = embargo.mode === 'pct'
      ? `Oyların %${enFmtPct(embargo.pct, embargo.pct % 1 ? 1 : 0)}'i girilene kadar TBMM ve Cumhurbaşkanlığı oy/sandalye sonuçları yayınlanmıyor.`
      : `Saat ${embargo.timeStr} hedefine kadar sonuçlar gizli tutuluyor (Açılan sandık: ${openPctStr}).`;
    ctx.fillText(enTruncateCanvasText(ctx, embMsg, w - 44), x + 22, y + 68);
  };

  const drawMvScoreCard = (ctx, x, y, w, cols = 5, maxItems = 10) => {
    const shown = mvItems.slice(0, maxItems);
    const rows = Math.max(1, Math.ceil(shown.length / cols));
    const h = 96 + rows * 66 + 14;

    ctx.fillStyle = '#0f172a';
    enCanvasRoundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,65,85,0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 15px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText('🏛️ TBMM ANLIK SONUÇLAR', x + 18, y + 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 11.5px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, mvSubNote, w * 0.56), x + w - 18, y + 26);
    ctx.textAlign = 'left';

    const barX = x + 18;
    const barY = y + 48;
    const barW = w - 36;
    const barH = 22;
    ctx.fillStyle = '#1e293b';
    enCanvasRoundRect(ctx, barX, barY, barW, barH, 6);
    ctx.fill();

    ctx.save();
    enCanvasRoundRect(ctx, barX, barY, barW, barH, 6);
    ctx.clip();
    let segX = barX;
    for (const it of mvItems) {
      if (!(it.seats > 0)) continue;
      const segW = (it.seats / 600) * barW;
      ctx.fillStyle = it.color || '#64748b';
      ctx.fillRect(segX, barY, segW, barH);
      segX += segW;
    }
    ctx.restore();

    const majX = barX + (301 / 600) * barW;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(majX, barY - 3);
    ctx.lineTo(majX, barY + barH + 3);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 10px ${EN_EXPORT_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('301', majX, barY + barH + 12);
    ctx.textAlign = 'left';

    const cardGap = 10;
    const itemW = (barW - cardGap * (cols - 1)) / cols;
    const itemH = 58;
    const gridStartY = y + 96;
    shown.forEach((it, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const ix = barX + col * (itemW + cardGap);
      const iy = gridStartY + row * (itemH + 8);

      ctx.fillStyle = '#111c33';
      enCanvasRoundRect(ctx, ix, iy, itemW, itemH, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51,65,85,0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = it.color || '#64748b';
      enCanvasRoundRect(ctx, ix + 8, iy + 10, 4, 38, 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = `800 12.5px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(enTruncateCanvasText(ctx, it.name, itemW - 88), ix + 18, iy + 20);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#fcd34d';
      ctx.font = `900 13px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(`${it.seats} MV`, ix + itemW - 10, iy + 20);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#e2e8f0';
      ctx.font = `800 14px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(`%${enFmtPct(it.pct, 2)}`, ix + 18, iy + 42);

      const statusTxt = it.isNjlPartner ? 'Ortak Liste' : it.id === 'diger' ? 'Havuz' : it.passed ? 'Baraj Üstü' : 'Baraj Altı';
      ctx.textAlign = 'right';
      ctx.fillStyle = it.isNjlPartner ? '#e879f9' : it.passed ? '#34d399' : '#64748b';
      ctx.font = `700 10px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(statusTxt, ix + itemW - 10, iy + 42);
      ctx.textAlign = 'left';
    });
    return h;
  };

  const drawCbScoreCard = (ctx, x, y, w, maxCols = 4, maxItems = 6) => {
    const shown = cbItems.slice(0, maxItems);
    const cbCols = Math.min(maxCols, Math.max(2, shown.length || 2));
    const cbRows = Math.max(1, Math.ceil(shown.length / cbCols));
    const h = 88 + cbRows * 62 + 14;

    ctx.fillStyle = '#0f172a';
    enCanvasRoundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,65,85,0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 15px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(bc.cbIsRunoff ? '🗳️ CUMHURBAŞKANLIĞI 2. TUR' : '🗳️ CUMHURBAŞKANLIĞI 1. TUR', x + 18, y + 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = raceCall?.cb?.called ? '#6ee7b7' : '#fcd34d';
    ctx.font = `700 11.5px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, cbCallNote, w * 0.52), x + w - 18, y + 26);
    ctx.textAlign = 'left';

    const barX = x + 18;
    const barY = y + 48;
    const barW = w - 36;
    const barH = 18;
    ctx.fillStyle = '#1e293b';
    enCanvasRoundRect(ctx, barX, barY, barW, barH, 6);
    ctx.fill();

    ctx.save();
    enCanvasRoundRect(ctx, barX, barY, barW, barH, 6);
    ctx.clip();
    let segX = barX;
    for (const it of cbItems) {
      const pctVal = Math.max(0, Number(it.val) || 0);
      if (pctVal <= 0.01) continue;
      const segW = (pctVal / 100) * barW;
      ctx.fillStyle = it.cand?.color || '#64748b';
      ctx.fillRect(segX, barY, segW, barH);
      segX += segW;
    }
    ctx.restore();

    const midX = barX + 0.5 * barW;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(midX, barY - 2);
    ctx.lineTo(midX, barY + barH + 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const cardGap = 12;
    const itemW = (barW - cardGap * (cbCols - 1)) / cbCols;
    const itemH = 54;
    const gridStartY = y + 88;
    shown.forEach((it, idx) => {
      const col = idx % cbCols;
      const row = Math.floor(idx / cbCols);
      const ix = barX + col * (itemW + cardGap);
      const iy = gridStartY + row * (itemH + 8);

      ctx.fillStyle = '#111c33';
      enCanvasRoundRect(ctx, ix, iy, itemW, itemH, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51,65,85,0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const cColor = it.cand?.color || '#64748b';
      ctx.fillStyle = cColor;
      ctx.beginPath();
      ctx.arc(ix + 16, iy + 20, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = `800 13px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(enTruncateCanvasText(ctx, `${idx + 1}. ${it.cand?.name || ''}`, itemW - 105), ix + 28, iy + 20);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f8fafc';
      ctx.font = `900 14.5px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(`%${enFmtPct(it.val, 2)}`, ix + itemW - 10, iy + 20);
      ctx.textAlign = 'left';

      const pBarX = ix + 12;
      const pBarY = iy + 39;
      const pBarW = itemW - 24;
      ctx.fillStyle = '#1e293b';
      enCanvasRoundRect(ctx, pBarX, pBarY, pBarW, 6, 3);
      ctx.fill();
      const fillW = Math.max(0, Math.min(1, (Number(it.val) || 0) / 100)) * pBarW;
      if (fillW > 0) {
        ctx.fillStyle = cColor;
        enCanvasRoundRect(ctx, pBarX, pBarY, fillW, 6, 3);
        ctx.fill();
      }
    });
    return h;
  };

  const drawMapPanels = (ctx, x, y, w, h, stackVertical = false) => {
    const mapCards = [];
    if (bc.hasMv && mvImg) {
      mapCards.push({
        title: '🏛️ TBMM Seçim Haritası',
        subtitle: enGetExportMapCaption(bc, 'mv'),
        img: mvImg,
        vb: mvSvgSer.vb,
      });
    }
    if (bc.hasCb && cbImg) {
      mapCards.push({
        title: bc.cbIsRunoff ? '🗳️ CB 2. Tur Haritası' : '🗳️ Cumhurbaşkanlığı Haritası',
        subtitle: enGetExportMapCaption(bc, 'cb'),
        img: cbImg,
        vb: cbSvgSer.vb,
      });
    }
    if (!mapCards.length) return;
    const cardGap = 14;
    if (stackVertical && mapCards.length === 2) {
      const mH = (h - cardGap) / 2;
      mapCards.forEach((mc, idx) => {
        const my = y + idx * (mH + cardGap);
        ctx.fillStyle = '#0f172a';
        enCanvasRoundRect(ctx, x, my, w, mH, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(51,65,85,0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = `800 13.5px ${EN_EXPORT_FONT_STACK}`;
        ctx.fillText(mc.title, x + 16, my + 22);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `700 11px ${EN_EXPORT_FONT_STACK}`;
        ctx.fillText(enTruncateCanvasText(ctx, mc.subtitle, w * 0.52), x + w - 16, my + 22);
        ctx.textAlign = 'left';

        const stageX = x + 12;
        const stageY = my + 38;
        const stageW = w - 24;
        const stageH = mH - 48;
        ctx.fillStyle = '#080e1a';
        enCanvasRoundRect(ctx, stageX, stageY, stageW, stageH, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(30,41,59,0.95)';
        ctx.stroke();

        const imgRatio = (mc.vb.w > 0 && mc.vb.h > 0) ? mc.vb.w / mc.vb.h : (1470 / 660);
        let drawW = stageW - 14;
        let drawH = drawW / imgRatio;
        if (drawH > stageH - 10) {
          drawH = stageH - 10;
          drawW = drawH * imgRatio;
        }
        ctx.drawImage(mc.img, stageX + (stageW - drawW) / 2, stageY + (stageH - drawH) / 2, drawW, drawH);
      });
      return;
    }

    const mW = mapCards.length === 2 ? (w - cardGap) / 2 : w;
    mapCards.forEach((mc, idx) => {
      const mx = x + idx * (mW + cardGap);
      ctx.fillStyle = '#0f172a';
      enCanvasRoundRect(ctx, mx, y, mW, h, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51,65,85,0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = `800 14px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(mc.title, mx + 16, y + 23);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `700 11px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(enTruncateCanvasText(ctx, mc.subtitle, mW * 0.5), mx + mW - 16, y + 23);
      ctx.textAlign = 'left';

      const stageX = mx + 12;
      const stageY = y + 40;
      const stageW = mW - 24;
      const stageH = h - 52;
      ctx.fillStyle = '#080e1a';
      enCanvasRoundRect(ctx, stageX, stageY, stageW, stageH, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,41,59,0.95)';
      ctx.stroke();

      const imgRatio = (mc.vb.w > 0 && mc.vb.h > 0) ? mc.vb.w / mc.vb.h : (1470 / 660);
      let drawW = stageW - 14;
      let drawH = drawW / imgRatio;
      if (drawH > stageH - 10) {
        drawH = stageH - 10;
        drawW = drawH * imgRatio;
      }
      ctx.drawImage(mc.img, stageX + (stageW - drawW) / 2, stageY + (stageH - drawH) / 2, drawW, drawH);
    });
  };

  const SCALE = 2;

  // ŞABLON 1: SOSYAL KARE 1:1 (1080×1080 -> 2160×2160 px)
  if (tplId === 'socialSquare') {
    const W = 1080;
    const H = 1080;
    const PAD = 28;
    const INNER_W = W - PAD * 2;
    const HEADER_H = 86;
    const GAP = 14;
    const CHYRON_H = 52;

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';

    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#070b14');
    bgGrad.addColorStop(1, '#0b1120');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    drawBroadcastHeader(ctx, W, HEADER_H, PAD, true);
    let y = HEADER_H + 14;

    if (embargo.active) {
      drawEmbargoBlock(ctx, PAD, y, INNER_W, 108);
      y += 108 + GAP;
    } else {
      if (bc.hasMv) {
        const mvH = drawMvScoreCard(ctx, PAD, y, INNER_W, 3, bc.hasCb ? 6 : 9);
        y += mvH + GAP;
      }
      if (bc.hasCb) {
        const cbH = drawCbScoreCard(ctx, PAD, y, INNER_W, 2, bc.hasMv ? 4 : 6);
        y += cbH + GAP;
      }
    }

    const footerY = H - PAD - CHYRON_H;
    const mapAvailH = footerY - y - GAP;
    if (mapAvailH >= 170 && ((bc.hasMv && mvImg) || (bc.hasCb && cbImg))) {
      drawMapPanels(ctx, PAD, y, INNER_W, mapAvailH, false);
    }

    drawChyronBar(ctx, PAD, footerY, INNER_W, CHYRON_H);
    return { canvas, clockStr, openPct: frame.overallOpenPct, templateCfg: tplCfg };
  }

  // ŞABLON 2: DİKEY HİKAYE 9:16 (1080×1920 -> 2160×3840 px)
  if (tplId === 'story') {
    const W = 1080;
    const H = 1920;
    const PAD = 34;
    const INNER_W = W - PAD * 2;
    const HEADER_H = 128;
    const GAP = 18;
    const CHYRON_H = 60;

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';

    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#070b14');
    bgGrad.addColorStop(0.5, '#0a1020');
    bgGrad.addColorStop(1, '#060a13');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Üst hikaye masthead
    const hdrGrad = ctx.createLinearGradient(0, 0, W, HEADER_H);
    hdrGrad.addColorStop(0, '#0f172a');
    hdrGrad.addColorStop(1, '#111827');
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, HEADER_H);
    const barGrad = ctx.createLinearGradient(0, 0, W, 0);
    barGrad.addColorStop(0, '#e11d48');
    barGrad.addColorStop(0.5, '#0284c7');
    barGrad.addColorStop(1, '#10b981');
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, 0, W, 6);

    ctx.font = `800 14px ${EN_EXPORT_FONT_STACK}`;
    const pillW = ctx.measureText(statusInfo.label).width + 38;
    ctx.fillStyle = statusInfo.bg;
    enCanvasRoundRect(ctx, PAD, 26, pillW, 32, 9);
    ctx.fill();
    ctx.strokeStyle = statusInfo.border;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = statusInfo.dot;
    ctx.beginPath();
    ctx.arc(PAD + 16, 42, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = statusInfo.text;
    ctx.fillText(statusInfo.label, PAD + 28, 42.5);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 26px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, modeLabel, INNER_W - pillW - 24), PAD + pillW + 16, 42);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 13.5px ${EN_EXPORT_FONT_STACK}`;
    ctx.fillText(enTruncateCanvasText(ctx, subLabel, INNER_W), PAD, 92);

    let y = HEADER_H + 18;
    // 3'lü Büyük KPI şeridi
    const kpiItems = [
      { label: 'AÇILAN SANDIK', value: openPctStr, color: '#34d399' },
      ...(bc.hasMv && frame.mv ? [{ label: 'AÇILAN MV', value: embargo.active ? '— / 600' : `${frame.mv.countedMvTotal} / 600`, color: '#fcd34d' }] : []),
      { label: 'YAYIN SAATİ', value: clockStr, color: '#7dd3fc' },
    ];
    const kGap = 12;
    const kW = (INNER_W - kGap * (kpiItems.length - 1)) / kpiItems.length;
    const kH = 78;
    kpiItems.forEach((k, i) => {
      const kx = PAD + i * (kW + kGap);
      ctx.fillStyle = '#0f172a';
      enCanvasRoundRect(ctx, kx, y, kW, kH, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51,65,85,0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 11px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(k.label, kx + 16, y + 24);
      ctx.fillStyle = k.color;
      ctx.font = `900 26px ${EN_EXPORT_FONT_STACK}`;
      ctx.fillText(k.value, kx + 16, y + 54);
    });
    y += kH + GAP;

    if (embargo.active) {
      drawEmbargoBlock(ctx, PAD, y, INNER_W, 114);
      y += 114 + GAP;
    } else {
      if (bc.hasMv) {
        const mvH = drawMvScoreCard(ctx, PAD, y, INNER_W, 3, bc.hasCb ? 6 : 9);
        y += mvH + GAP;
      }
      if (bc.hasCb) {
        const cbH = drawCbScoreCard(ctx, PAD, y, INNER_W, 2, 6);
        y += cbH + GAP;
      }
    }

    const footerY = H - PAD - CHYRON_H;
    const mapAvailH = footerY - y - GAP;
    if (mapAvailH >= 220 && ((bc.hasMv && mvImg) || (bc.hasCb && cbImg))) {
      drawMapPanels(ctx, PAD, y, INNER_W, mapAvailH, true);
    }

    drawChyronBar(ctx, PAD, footerY, INNER_W, CHYRON_H);
    return { canvas, clockStr, openPct: frame.overallOpenPct, templateCfg: tplCfg };
  }

  // ŞABLON 3: MANŞET ÖZET KARTI 16:9 (1280×720 -> 2560×1440 px)
  if (tplId === 'headline') {
    const W = 1280;
    const H = 720;
    const PAD = 32;
    const INNER_W = W - PAD * 2;
    const HEADER_H = 92;
    const CHYRON_H = 54;

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#070b14');
    bgGrad.addColorStop(1, '#0d1527');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    drawBroadcastHeader(ctx, W, HEADER_H, PAD, true);
    let y = HEADER_H + 18;
    const footerY = H - PAD - CHYRON_H;
    const availH = footerY - y - 14;

    if (embargo.active) {
      drawEmbargoBlock(ctx, PAD, y + 40, INNER_W, 118);
    } else if (bc.hasMv && bc.hasCb) {
      const gap = 16;
      const leftW = Math.round((INNER_W - gap) * 0.56);
      const rightW = INNER_W - gap - leftW;
      drawMvScoreCard(ctx, PAD, y, leftW, 2, 6);
      drawCbScoreCard(ctx, PAD + leftW + gap, y, rightW, 2, 4);
      // Alt boşlukta öne çıkan çağrı/özet kartı
      const mvYEnd = y + 96 + Math.ceil(Math.min(6, mvItems.length) / 2) * 66 + 14;
      const cbYEnd = y + 88 + Math.ceil(Math.min(4, cbItems.length) / 2) * 62 + 14;
      const remTop = Math.max(mvYEnd, cbYEnd) + 14;
      const remH = footerY - remTop - 12;
      if (remH >= 64) {
        const topMv = enPickNonDiger(mvItems) || mvItems[0];
        const topCb = cbItems[0];
        ctx.fillStyle = 'rgba(15,23,42,0.92)';
        enCanvasRoundRect(ctx, PAD, remTop, INNER_W, remH, 12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(56,189,248,0.35)';
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.font = `800 12px ${EN_EXPORT_FONT_STACK}`;
        ctx.fillText('CANLI MANŞET ÖZETİ', PAD + 18, remTop + 22);
        ctx.fillStyle = '#f8fafc';
        ctx.font = `800 17px ${EN_EXPORT_FONT_STACK}`;
        const summaryLine = [
          topMv ? `TBMM Lideri: ${topMv.name} %${enFmtPct(topMv.pct, 2)} (${topMv.seats} MV)` : '',
          topCb ? `CB Lideri: ${topCb.cand?.name} %${enFmtPct(topCb.val, 2)}` : '',
        ].filter(Boolean).join('   |   ');
        ctx.fillText(enTruncateCanvasText(ctx, summaryLine, INNER_W - 36), PAD + 18, remTop + remH - 22);
      }
    } else if (bc.hasMv) {
      drawMvScoreCard(ctx, PAD, y, INNER_W, 4, 8);
      if (raceCall?.mv?.headline && availH > 340) {
        ctx.fillStyle = 'rgba(16,185,129,0.14)';
        enCanvasRoundRect(ctx, PAD, footerY - 64, INNER_W, 50, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(52,211,153,0.45)';
        ctx.stroke();
        ctx.fillStyle = '#6ee7b7';
        ctx.font = `800 15px ${EN_EXPORT_FONT_STACK}`;
        ctx.fillText(enTruncateCanvasText(ctx, raceCall.mv.headline, INNER_W - 36), PAD + 18, footerY - 39);
      }
    } else if (bc.hasCb) {
      drawCbScoreCard(ctx, PAD, y, INNER_W, 3, 6);
    }

    drawChyronBar(ctx, PAD, footerY, INNER_W, CHYRON_H);
    return { canvas, clockStr, openPct: frame.overallOpenPct, templateCfg: tplCfg };
  }

  // ŞABLON 4 (VARSAYILAN): YAYIN PANOSU (TAM EKRAN)
  const W = 1440;
  const PAD = 32;
  const INNER_W = W - PAD * 2;
  const HEADER_H = 104;
  const GAP = 16;

  let curY = HEADER_H + 18;
  const embargoH = embargo.active ? 104 : 0;
  if (embargo.active) curY += embargoH + GAP;

  const mvRows = mvItems.length > 0 ? Math.ceil(mvItems.length / 5) : 0;
  const mvCardH = (!embargo.active && bc.hasMv) ? (96 + Math.max(1, mvRows) * 66 + 14) : 0;
  if (mvCardH > 0) curY += mvCardH + GAP;

  const cbCols = Math.min(4, Math.max(2, cbItems.length || 2));
  const cbRows = cbItems.length > 0 ? Math.ceil(cbItems.length / cbCols) : 0;
  const cbCardH = (!embargo.active && bc.hasCb) ? (88 + Math.max(1, cbRows) * 62 + 14) : 0;
  if (cbCardH > 0) curY += cbCardH + GAP;

  const hasMaps = Boolean((bc.hasMv && mvImg) || (bc.hasCb && cbImg));
  const dualMaps = Boolean(bc.hasMv && mvImg && bc.hasCb && cbImg);
  const mapCardH = hasMaps ? (dualMaps ? 380 : 480) : 0;
  if (mapCardH > 0) curY += mapCardH + GAP;

  const CHYRON_H = 56;
  const H = curY + CHYRON_H + 22;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'middle';

  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#070b14');
  bgGrad.addColorStop(1, '#0b1120');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  drawBroadcastHeader(ctx, W, HEADER_H, PAD, false);

  let y = HEADER_H + 18;
  if (embargo.active) {
    drawEmbargoBlock(ctx, PAD, y, INNER_W, embargoH);
    y += embargoH + GAP;
  }
  if (mvCardH > 0) {
    drawMvScoreCard(ctx, PAD, y, INNER_W, 5, 10);
    y += mvCardH + GAP;
  }
  if (cbCardH > 0) {
    drawCbScoreCard(ctx, PAD, y, INNER_W, 4, 6);
    y += cbCardH + GAP;
  }
  if (hasMaps) {
    drawMapPanels(ctx, PAD, y, INNER_W, mapCardH, false);
    y += mapCardH + GAP;
  }
  drawChyronBar(ctx, PAD, y, INNER_W, CHYRON_H);

  return { canvas, clockStr, openPct: frame.overallOpenPct, templateCfg: tplCfg };
}

function enCanvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG çıktısı oluşturulamadı.'));
    }, 'image/png');
  });
}

function enFlashBtnFeedback(btnEl, msg) {
  if (!btnEl) return;
  if (!btnEl.dataset.enOrigHtml) btnEl.dataset.enOrigHtml = btnEl.innerHTML;
  btnEl.innerHTML = msg;
  if (btnEl._enFlashTimer) clearTimeout(btnEl._enFlashTimer);
  btnEl._enFlashTimer = setTimeout(() => {
    if (btnEl.dataset.enOrigHtml) btnEl.innerHTML = btnEl.dataset.enOrigHtml;
  }, 1800);
}

async function enDownloadBroadcastPng(btnEl = null, templateOverride = null) {
  if (!enState.broadcast) {
    if (typeof showToast === 'function') showToast('İndirilecek aktif seçim gecesi yayını yok.', true);
    return;
  }
  if (btnEl) btnEl.disabled = true;
  try {
    const { canvas, clockStr, openPct, templateCfg } = await enRenderBroadcastSnapshotCanvas(templateOverride);
    const blob = await enCanvasToPngBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeClock = String(clockStr || 'yayin').replace(/[:\s]+/g, '-');
    const safePct = Math.round(Number(openPct) || 0);
    const tplSlug = templateCfg?.slug ? `-${templateCfg.slug}` : '';
    a.href = url;
    a.download = `secim-gecesi${tplSlug}-${safeClock}-sandik-${safePct}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    enFlashBtnFeedback(btnEl, '✓ İndirildi');
    if (typeof showToast === 'function') {
      showToast(`Seçim gecesi (${templateCfg?.label || 'PNG'} · ${clockStr} · %${safePct}) indirildi (${canvas.width}×${canvas.height} px).`);
    }
  } catch (err) {
    console.error('Seçim gecesi PNG indirme hatası:', err);
    if (typeof showToast === 'function') showToast(err?.message || 'Seçim gecesi PNG indirilemedi.', true);
  } finally {
    if (btnEl) btnEl.disabled = false;
  }
}

async function enCopyBroadcastPng(btnEl = null, templateOverride = null) {
  if (!enState.broadcast) {
    if (typeof showToast === 'function') showToast('Kopyalanacak aktif seçim gecesi yayını yok.', true);
    return;
  }
  if (btnEl?.dataset?.enCopying === '1') return;
  if (btnEl) {
    btnEl.dataset.enCopying = '1';
    btnEl.setAttribute('aria-busy', 'true');
  }
  try {
    if (typeof window !== 'undefined' && typeof window.focus === 'function') {
      try { window.focus(); } catch {}
    }

    let rendered = null;
    const getRendered = async () => {
      if (!rendered) {
        rendered = await enRenderBroadcastSnapshotCanvas(templateOverride);
      }
      return rendered;
    };

    const canClipboard = typeof navigator !== 'undefined'
      && navigator.clipboard
      && typeof navigator.clipboard.write === 'function'
      && typeof window.ClipboardItem === 'function';

    if (canClipboard) {
      let copied = false;
      // Tarayıcı kullanıcı etkileşimi ve odak kaybını önlemek için önce Promise tabanlı ClipboardItem dene
      try {
        const lazyItem = new window.ClipboardItem({
          'image/png': getRendered().then(({ canvas }) => enCanvasToPngBlob(canvas)),
        });
        await navigator.clipboard.write([lazyItem]);
        copied = true;
      } catch (firstErr) {
        // Promise tabanlı ClipboardItem desteklenmiyorsa (örn. eski tarayıcı), hazır Blob ile tekrar dene
        if (firstErr?.name !== 'NotAllowedError') {
          try {
            const { canvas } = await getRendered();
            const blob = await enCanvasToPngBlob(canvas);
            if (typeof window.focus === 'function') {
              try { window.focus(); } catch {}
            }
            await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
            copied = true;
          } catch {
            copied = false;
          }
        }
      }

      if (copied) {
        const { clockStr, openPct, templateCfg } = await getRendered();
        enFlashBtnFeedback(btnEl, '✓ Kopyalandı');
        if (typeof showToast === 'function') {
          showToast(`Seçim gecesi (${templateCfg?.label || 'PNG'} · ${clockStr} · %${Math.round(Number(openPct) || 0)}) panoya kopyalandı.`);
        }
        return;
      }
    }

    // Pano erişimi / odak kısıtı varsa PNG dosyası olarak indir
    const { canvas, clockStr, openPct, templateCfg } = await getRendered();
    const blob = await enCanvasToPngBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeClock = String(clockStr || 'yayin').replace(/[:\s]+/g, '-');
    const safePct = Math.round(Number(openPct) || 0);
    const tplSlug = templateCfg?.slug ? `-${templateCfg.slug}` : '';
    a.href = url;
    a.download = `secim-gecesi${tplSlug}-${safeClock}-sandik-${safePct}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    enFlashBtnFeedback(btnEl, '✓ İndirildi');
    if (typeof showToast === 'function') {
      showToast(`Pano izni veya odak bulunamadığı için PNG indirildi (${templateCfg?.label || 'PNG'} · ${canvas.width}×${canvas.height} px).`);
    }
  } catch (err) {
    console.warn('Seçim gecesi PNG kopyalama uyarısı:', err);
    if (typeof showToast === 'function') {
      showToast('Görsel kopyalanamadı; "PNG İndir" düğmesini kullanabilirsiniz.', true);
    }
  } finally {
    if (btnEl) {
      delete btnEl.dataset.enCopying;
      btnEl.removeAttribute('aria-busy');
    }
  }
}
