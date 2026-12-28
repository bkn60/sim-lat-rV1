'use strict';

/*************************************************************************
 * 3. UYGULAMA DURUMU (STATE)
 *************************************************************************/
// Varsayılan parti renklerini sıfırlama için sakla
const DEFAULT_PARTY_COLORS = Object.fromEntries(PARTIES.map((p) => [p.id, p.color]));

// Başlangıç Cumhurbaşkanlığı şablonu (js/presidential.js tarafından sağlanır)
const INITIAL_PRES_DATA =
  typeof clonePresidentialPreset === 'function'
    ? clonePresidentialPreset('preset2023')
    : { candidates: [], transfers: {}, nextCandSeq: 1 };

const SIM_GEO_REGIONS = ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
const SIM_GEO_REGION_COLORS = {
  Marmara: '#38bdf8',
  Ege: '#60a5fa',
  Akdeniz: '#f59e0b',
  'İç Anadolu': '#fb7185',
  Karadeniz: '#34d399',
  'Doğu Anadolu': '#a78bfa',
  'Güneydoğu Anadolu': '#f472b6',
};
const SIM_DEMO_TIERS = [
  { id: 'metropol', label: 'Metropol', desc: '13 büyükşehir çekirdek metropol ilçeleri · 80 ilçe · ~%43 seçmen' },
  { id: 'sehir', label: 'Şehir', desc: 'İl merkezleri, büyük sanayi/turizm ve yoğun kentsel ilçeler · 103 ilçe · ~%26 seçmen' },
  { id: 'kucukSehir', label: 'Küçük Şehir', desc: 'Küçük il merkezleri, kompakt ilçe/kıyı/ada merkezleri · 147 ilçe · ~%14,2 seçmen' },
  { id: 'karma', label: 'Karma', desc: 'Kent–kır geçiş, büyükşehir çeper ve metropole komşu kırsal ilçeler · 268 ilçe · ~%11,4 seçmen' },
  { id: 'kirsal', label: 'Kırsal', desc: 'Metropollerle sınırı olmayan düşük yoğunluklu kırsal ilçeler · 375 ilçe · ~%5,5 seçmen' },
];

function createDefaultRegionSwings() {
  return Object.fromEntries(SIM_GEO_REGIONS.map((r) => [r, 0]));
}

function createDefaultDemoSwings() {
  return { metropol: 0, sehir: 0, kucukSehir: 0, karma: 0, kirsal: 0 };
}

const state = {
  electionView: 'parliament', // Harita & detay görünümü: 'parliament' | 'presidential'
  presCandidates: INITIAL_PRES_DATA.candidates,
  presTransfers: INITIAL_PRES_DATA.transfers,
  nextPresCandSeq: INITIAL_PRES_DATA.nextCandSeq,
  presStudioOpen: false,      // CB aday & parti->aday dağıtım matrisi isteğe bağlı açılır/kapanır
  presRoundView: 1,           // 1 (1. Tur harita/tablo) | 2 (2. Tur harita/tablo)
  presRunoffShares: {},       // pairKey -> { [candId]: pctToCanonicalFirst }
  presRunoffNone: {},         // pairKey -> { [rowId]: 2. turda Hiçbiri % }
  presNonVoterTransfers: { __none: 100 }, // Katılmayanlar satırı: candId/__none -> %
  presRunoffOpen: false,      // CB 2. tur dağıtım matrisi isteğe bağlı açılır/kapanır
  presMapMode: 'winner',      // 'winner' | 'candidate' | 'region' | 'turnout'
  presMapWinnerStyle: 'default', // 'default' | 'solid' | 'intensity' (CB Kazanan alt görünümleri)
  presMapIntensityScale: { mode: 'auto', min: null, max: null, curve: 'linear' }, // CB yoğunluk haritaları özel skala ayarları
  presMapCandId: INITIAL_PRES_DATA.candidates[0]?.id || 'cand_1',
  presDistMapMode: 'winner',  // 'winner' | 'candidate'
  presDistMapCandId: INITIAL_PRES_DATA.candidates[0]?.id || 'cand_1',
  presSim: null,
  activePartyIds: [...DEFAULT_ACTIVE_PARTY_IDS], // Aktif partiler ('diger' her zaman aktiftir)
  // Oluşturulan partiler (her zaman aktif): taban = kaynak partilerin hesap bazlarından türetilir
  // [{ id, name, short, color, base: ülke geneli taban %, sources: { [pid]: kaynak payı % } }]
  customParties: [],
  nextCustomPartySeq: 1,
  addPartyDrawerOpen: false,
  addPartySearch: '',
  targetVotes: { ...PRESETS.base2023 },
  digerManual: false,
  selectedProvinceId: null, // Varsayılan: Türkiye Geneli (il seçilince dolar)
  seatSystem: 'dhondt',   // 'dhondt' | 'milliBakiye'
  thresholdEnabled: true, // Seçim barajı açık/kapalı
  thresholdPct: 7,        // Seçim barajı (%)
  // Katılım: 2023 seçmenlerinin partiye göre sandığa gitme oranı (%) ve 2023'te oy vermeyenlerin katılımı (%)
  turnoutParty: Object.fromEntries(['akp', 'chp', 'mhp', 'iyi', 'dem', 'yrp', 'zp', 'tip', 'bbp', 'diger'].map((id) => [id, 100])),
  turnoutNonVoters: 0,
  alliances: [],          // [{ id, name, color, members: ['akp', 'mhp', ...] }]
  allianceMode: 'thresholdOnly', // 'thresholdOnly' (2023) | 'allianceSeats' (2018 ortak havuz)
  nextAllianceSeq: 1,
  baseMerges: {},         // Taban Birleştirme (Ulusal): { [passivePid]: activeTargetPid } (oluşturulan partiler hariç)
  baseMergeUiTab: 'national', // 'national' | 'regional'
  regionalBaseMerges: [], // Bölgesel Taban Birleştirme: [{ id, name, members: [pid...], regions: [unitId...], perRegion: { [unitId]: { mainPartyId } } }]
  nextRegionalBaseMergeSeq: 1,
  nationalJointLists: [], // Ulusal Ortak Liste: [{ id, name, mainPartyId, members: [{ partyId, quota }] }]
  nextNationalJointListSeq: 1,
  regionalJointLists: [], // Bölgesel Ortak Liste: [{ id, name, members: [pid...], regions: [unitId...], perRegion: { [unitId]: { mainPartyId, slots: [pid...] } } }]
  nextRegionalJointListSeq: 1,
  jointListUiTab: 'national', // 'national' | 'regional'
  jointListSeatView: 'separate', // 'separate' (Ayrı: üye partilere dağıtılmış) | 'merged' (Birleşik: ana partide toplanmış)
  // Oy katmanları: her katmanın kendi oy grupları ve geçiş ayarları vardır; katman sonuçları ağırlıklarına
  // (weight, otomatik oranlanır) göre birleştirilir, belirsizlik birleşik sonuca uygulanır.
  // groups: [{ id, name, color, members: [yeni/bu seçim], baseMembers: [baz/önceki seçim] }]
  voteLayers: [
    { id: 'vl_1', name: 'Katman 1', weight: 100, swingSharpRatio: 50, swingSharpRatioGroups: 50, swingSharpRatioClusters: 50, swingSharpRatioSections: 50, groups: [], clusters: [] },
  ],
  nextVoteLayerSeq: 2,
  modelSettingsOpen: false, // Başlıktaki Model Ayarları ekranı açık mı (yalnızca görünüm)
  monteCarloOpen: false,    // Başlıktaki Çoklu Olasılık Analizi ekranı açık mı
  nextVoteGroupSeq: 1,
  uncertaintyNational: 0, // Ulusal belirsizlik katsayısı (0: değişim yok .. 100: mutlak rastgelelik)
  uncertaintyProvince: 0, // İl bazlı belirsizlik katsayısı (0: değişim yok .. 100: mutlak rastgelelik)
  uncertaintyDistrict: 0, // İlçe bazlı belirsizlik katsayısı (0: değişim yok .. 100: mutlak rastgelelik · 81 İl / 973 İlçe)
  mapLevel: 'province',   // 'region' (7 Bölge) | 'province' (81 İl) | 'district' (973 İlçe Türkiye Geneli)
  zoomedProvinceId: null, // Ana haritada tıklanarak yakınlaşılan il ID'si (yalnızca o ilin ilçeleri görünür)
  showProvinceDistrictPanel: true, // Seçili ilin ilçe verileri ve tablosu panelini göster
  selectedRegionId: null,          // Çoklu bölgeli illerde seçili seçim bölgesi ID'si (örn. '34-1')
  selectedDistrictId: null,        // Seçili ilin aktif ilçe ID'si
  districtMapMode: 'winner',       // 'winner' | 'flipped' | 'party' | 'alliance'
  districtMapPartyId: 'akp',       // Tek parti ilçe görünümünde seçili parti
  districtMapAllianceFocusId: 'all', // 'all' (kazanan ittifak/blok) | ittifak id'si
  showDistrictLabels: true,        // Yakınlaşılan ilde ilçe adlarını göster
  ipfEnabled: true,       // IPF (RAS) ulusal dengeleme
  mcUncertaintyNational: 0, // Monte Carlo olasılık analizi ulusal belirsizlik katsayısı (0..100)
  mcUncertaintyProvince: 0, // Monte Carlo olasılık analizi il bazlı belirsizlik katsayısı (0..100)
  mcUncertaintyDistrict: 0, // Monte Carlo olasılık analizi ilçe bazlı belirsizlik katsayısı (0..100)
  mcIpfEnabled: true,       // Monte Carlo olasılık analizi IPF (RAS) ulusal dengeleme
  simSeed: 20230514,      // Deterministik PRNG tohumu
  drawCount: 0,
  mapMode: 'winner',      // 'winner' | 'flipped' | 'party' | 'partyDelta' | 'alliance' | 'region' | 'turnout' | 'parliament'
  mapWinnerStyle: 'default', // 'default' | 'solid' | 'intensity' (Kazanan modu alt görünümleri)
  mapAllianceStyle: 'default', // 'default' | 'solid' | 'intensity' (İttifak kazanan modu alt görünümleri)
  mapIntensityScale: { mode: 'auto', min: null, max: null, curve: 'linear' }, // TBMM yoğunluk haritaları özel skala ayarları
  mapPartyId: 'akp',      // Tek parti / oy değişimi ana haritada seçili parti
  mapAllianceFocusId: 'all', // 'all' (kazanan ittifak/blok) | ittifak id'si
  mapRegionFocus: 'all',  // 'all' | coğrafi bölge adı (Bölgesel Bakış odak filtresi)
  regionSideView: false,  // Bölge odaklandığında yan panelde bölge sonucunu göster
  seatDotSize: 'lg',      // 'off' | 'sm' | 'md' | 'lg'
  showLabels: false,
  mbTab: 'assigned',      // 'assigned' | 'deducted'
  mbPartyFilter: 'all',
  tableSearch: '',
  tableFilter: 'all',
  tableEntityMode: 'party', // 'party' | 'alliance'
  parliamentDiagramMode: 'party', // 'party' | 'alliance' (TBMM yarım daire diyagramı)
  parliamentDiagramOrderMode: 'seats', // 'seats' (koltuk sayısına göre) | 'custom' (özel sol->sağ parti sırası)
  parliamentDiagramPartyOrder: [], // Özel sıralamada parti id listesi (soldan sağa)
  baseSeats: null,
  sim: null,
  simHasRun: false, // Simüle Et'e en az bir kez basıldı mı
  simDirty: true,   // Ayarlar son hesaplamadan sonra değişti mi
  simCoalitionPartyIds: null, // Aktif koalisyon grubunda seçili partiler (geriye uyumluluk)
  simCoalitionGroups: null, // Maksimum 2 koalisyon grubu: [{ id, name, partyIds, accent }]
  simCoalitionActiveGroupId: 'g1', // Diyagramda düzenlenen aktif koalisyon grubu id'si
  simCoalitionChartMode: 'donut', // Diyagram koalisyon mini grafiği: 'donut' | 'radar'
  parliamentDiagramCoalitionMode: false, // Diyagram üzerinde doğrudan koalisyon kurma modu
  parliamentDiagramCoalitionGroupLeft: true, // Koalisyon koltuklarını kanatlarda/solda topla
  parliamentDiagramThresholdSide: 'right', // 360/400 eşik çizgilerinin tarafı: 'left' | 'right'
  simSwingStudioOpen: false,  // Bölge & Demografi Stüdyosu açık/kapalı
  simSeatBattlesOpen: false,  // D'Hondt Koltuk Yarışları açık/kapalı
  sidebarDrawersOpen: {
    turnout: false,
    uncertainty: false,
    alliances: false,
    baseMerge: false,
    jointLists: false,
    diagramOrder: false,
  },
  simSwingRules: [],          // [{ id, partyId, scope?: 'regionDemo' | 'province' | 'district', regions: [...], tiers: [...], provinceId?: number|null, districtId?: string|null, excludedProvinceIds?: number[], includedProvinceIds?: number[], excludedDistrictIds?: string[], includedDistrictIds?: string[], delta: 0, enabled: true }]
  simDemoTierOverrides: {},   // { [districtId]: 'metropol' | 'sehir' | 'kucukSehir' | 'karma' | 'kirsal' }
  demoTierModalOpen: false,
  demoTierModalView: 'list',  // 'list' | 'map'
  demoTierFilterTier: 'all',  // 'all' | 'metropol' | 'sehir' | 'kucukSehir' | 'karma' | 'kirsal'
  demoTierFilterRegion: 'all',
  demoTierFilterProvince: 'all',
  demoTierSearch: '',
  demoTierModifiedOnly: false,
  demoTierMapBrush: 'cycle',  // 'cycle' | 'metropol' | 'sehir' | 'kucukSehir' | 'karma' | 'kirsal' | 'reset'
  nextSimSwingRuleSeq: 1,
  simSwingPartyId: 'chp',     // (geriye uyumluluk)
  simRegionSwings: createDefaultRegionSwings(), // (geriye uyumluluk)
  simDemoSwings: createDefaultDemoSwings(),     // (geriye uyumluluk)
  simBattlePartyFilter: 'all',  // D'Hondt yarışlarında parti filtresi
  simBattleRegionFilter: 'all', // D'Hondt yarışlarında 7 bölge filtresi
  simBattleCloseOnly: false,    // Sadece kritik marjlar (<1.5 %p)
  simBattleSearch: '',          // İl / seçim çevresi / ilçe arama
  simBattleSortBy: 'swapPct',   // 'swapPct' | 'swapVotes' | 'mv'
  simBattleExpandedUnitId: null, // 973-ilçe etki dökümü açılan seçim çevresi ID'si
};


// 973 ilçenin tamamında baz değeri eksik partileri 0,01 ile tamamla (2023 sonucu olmayan partiler)
(function hydratePlaceholderPartyDistrictBases() {
  const allDistData =
    typeof PROVINCE_DISTRICTS_DATA !== 'undefined'
      ? PROVINCE_DISTRICTS_DATA
      : typeof window !== 'undefined'
        ? window.PROVINCE_DISTRICTS_DATA
        : null;
  if (!allDistData || typeof PLACEHOLDER_PARTIES === 'undefined') return;
  for (const pk of Object.keys(allDistData)) {
    const cfg = allDistData[pk];
    for (const d of cfg.districts || []) {
      if (!d.base) continue;
      for (const pp of PARTIES) {
        if (d.base[pp.id] === undefined) {
          d.base[pp.id] = 0.01;
        }
      }
    }
  }
})();

/*************************************************************************
 * OLUŞTURULAN PARTİLER
 * - PARTIES / PARTY_MAP'e (Diğer'den önce) kaydedilir, her zaman aktiftir, 2023 bazı 0'dır.
 * - Hesap tabanı motorda (applyCustomPartyBases) kaynak partilerin o anki hesap bazlarından türetilir.
 *************************************************************************/
function getCustomParties() {
  return Array.isArray(state.customParties) ? state.customParties : [];
}

function isCustomParty(pid) {
  return !!(PARTY_MAP[pid] && PARTY_MAP[pid].isCustom);
}

/** state.customParties ile PARTIES / PARTY_MAP kaydını eşitler (ekle, güncelle, sil). */
function syncCustomPartyRegistry() {
  const list = getCustomParties();
  const ids = new Set(list.map((c) => c.id));
  for (let i = PARTIES.length - 1; i >= 0; i--) {
    const p = PARTIES[i];
    if (p.isCustom && !ids.has(p.id)) {
      PARTIES.splice(i, 1);
      delete PARTY_MAP[p.id];
    }
  }
  for (const c of list) {
    let p = PARTY_MAP[c.id];
    if (!p) {
      p = { id: c.id, isCustom: true, isPlaceholder: false, defaultActive: false };
      const di = PARTIES.findIndex((x) => x.id === 'diger');
      PARTIES.splice(di < 0 ? PARTIES.length : di, 0, p);
      PARTY_MAP[c.id] = p;
    }
    p.name = c.name;
    p.short = c.short;
    p.color = c.color;
    p.base = 0;
  }
}

function getPartyMeta(pid) {
  if (pid && PARTY_MAP[pid]) return PARTY_MAP[pid];
  const custom = getCustomParties().find((c) => c.id === pid);
  if (custom) {
    return {
      id: custom.id,
      name: custom.name || String(pid),
      short: custom.short || String(pid),
      color: custom.color || '#64748b',
      isCustom: true,
      base: 0,
    };
  }
  return {
    id: pid || 'unknown',
    name: String(pid || 'Bilinmiyor'),
    short: String(pid || '?'),
    color: '#94a3b8',
    base: 0,
  };
}

function isPartyActive(pid) {
  if (pid === 'diger') return true;
  if (isCustomParty(pid)) return true;
  return Array.isArray(state.activePartyIds) && state.activePartyIds.includes(pid);
}

function activePartyIdSet() {
  const set = new Set(state.activePartyIds || DEFAULT_ACTIVE_PARTY_IDS);
  set.add('diger');
  for (const c of getCustomParties()) set.add(c.id);
  return set;
}

function getActivePartyIds() {
  const set = activePartyIdSet();
  return PARTIES.filter((p) => set.has(p.id)).map((p) => p.id);
}

function getActiveParties() {
  const set = activePartyIdSet();
  return PARTIES.filter((p) => set.has(p.id));
}

function getInactiveParties() {
  const set = activePartyIdSet();
  return PARTIES.filter((p) => !set.has(p.id));
}

/**
 * Taban Birleştirme haritasını döndürür ({ [pasifPartiId]: aktifHedefPartiId }).
 * Kural: Sonradan oluşturulan (isCustom) partiler ne kaynak ne hedef olabilir.
 */
function getBaseMergeMap(activeIdsInput = null) {
  const activeSet = new Set(activeIdsInput || getActivePartyIds());
  const njlSet = new Set();
  for (const list of state.nationalJointLists || []) {
    const main = list?.mainPartyId;
    if (!main || main === 'diger' || !PARTY_MAP[main] || !activeSet.has(main)) continue;
    for (const m of list.members || []) {
      if (m && m.partyId && m.partyId !== main && !activeSet.has(m.partyId)) {
        njlSet.add(m.partyId);
      }
    }
  }
  const out = {};
  for (const [srcPid, dstPid] of Object.entries(state.baseMerges || {})) {
    if (njlSet.has(srcPid)) continue;
    const srcP = PARTY_MAP[srcPid];
    const dstP = PARTY_MAP[dstPid];
    if (!srcP || !dstP) continue;
    if (srcPid === 'diger' || dstPid === 'diger') continue;
    if (srcP.isCustom || dstP.isCustom) continue;
    if (activeSet.has(srcPid) || !activeSet.has(dstPid)) continue;
    out[srcPid] = dstPid;
  }
  return out;
}

/**
 * Ulusal Ortak Liste artık yalnızca aktif partileri kabul ettiği için pasif aktarım haritası boştur.
 */
function getPassiveNationalJointMergeMap() {
  return {};
}

function getEffectivePassiveMergeMap(activeIdsInput = null) {
  return getBaseMergeMap(activeIdsInput);
}

/**
 * Aktif partilere göre ittifak haritasını döndürür:
 * - byParty: { [partyId]: { id, name, color, members: [activePartyId...] } }
 * - multiAlliances: en az 2 aktif (Diğer dışı) üyesi olan ittifaklar
 * - multiById: { [allianceId]: entry }
 */
function getActiveAllianceRegistry(activeIdsInput = null) {
  const activeSet = new Set(activeIdsInput || getActivePartyIds());
  const byParty = {};
  const multiAlliances = [];
  const multiById = {};
  for (const all of state.alliances || []) {
    if (!all) continue;
    const cleanMembers = [];
    for (const m of all.members || []) {
      if (!m || m === 'diger' || !PARTY_MAP[m] || !activeSet.has(m)) continue;
      if (!byParty[m] && !cleanMembers.includes(m)) cleanMembers.push(m);
    }
    if (cleanMembers.length === 0) continue;
    const entry = { id: all.id, name: all.name, color: all.color, members: cleanMembers };
    for (const m of cleanMembers) byParty[m] = entry;
    if (cleanMembers.length >= 2) {
      multiAlliances.push(entry);
      multiById[entry.id] = entry;
    }
  }
  return { byParty, multiAlliances, multiById };
}

/**
 * Ulusal Ortak Liste içindeki aktif ortak partilerin (yeni oluşturulan partiler dahil; ana parti hariç)
 * ayrıntılı bilgisi: ({ [ortakId]: { listId, listName, mainPartyId, isActive, isCustom } })
 * Kural: Ana parti ve tüm ortaklar aynı ittifak içinde (en az 2 aktif üyeli) olmalıdır.
 */
function getNationalJointListAllPartnerInfo(activeIdsInput = null) {
  const activeIds = activeIdsInput || getActivePartyIds();
  const activeSet = new Set(activeIds);
  const { byParty } = getActiveAllianceRegistry(activeIds);
  const out = {};
  for (const list of state.nationalJointLists || []) {
    const main = list?.mainPartyId;
    if (!main || main === 'diger' || !PARTY_MAP[main] || !activeSet.has(main) || !isPartyActive(main)) continue;
    const mainAll = byParty[main];
    if (!mainAll || mainAll.members.length < 2) continue;
    const members = (list.members || []).filter(
      (m) =>
        m &&
        m.partyId &&
        PARTY_MAP[m.partyId] &&
        m.partyId !== 'diger' &&
        activeSet.has(m.partyId) &&
        isPartyActive(m.partyId) &&
        byParty[m.partyId]?.id === mainAll.id
    );
    if (members.length < 2) continue;
    const listName = list.name || 'Ulusal Ortak Liste';
    for (const m of members) {
      if (m.partyId !== main && !out[m.partyId]) {
        out[m.partyId] = {
          listId: list.id,
          listName,
          mainPartyId: main,
          isActive: true,
          isCustom: Boolean(PARTY_MAP[m.partyId].isCustom),
        };
      }
    }
  }
  return out;
}

function getNationalJointListAllPartnerMap(activeIdsInput = null) {
  const info = getNationalJointListAllPartnerInfo(activeIdsInput);
  const out = {};
  for (const [pid, v] of Object.entries(info)) out[pid] = v.mainPartyId;
  return out;
}

/**
 * Ulusal Ortak Liste içindeki aktif ortak partilerin ({ [aktifOrtakId]: anaPartiId }) haritası.
 */
function getNationalJointListActivePartnerMap(activeIdsInput = null) {
  const info = getNationalJointListActivePartnerInfo(activeIdsInput);
  const out = {};
  for (const [pid, v] of Object.entries(info)) out[pid] = v.mainPartyId;
  return out;
}

/**
 * Ulusal Ortak Liste içindeki aktif ortak partilerin ayrıntılı bilgisi:
 * ({ [aktifOrtakId]: { listId, listName, mainPartyId } })
 */
function getNationalJointListActivePartnerInfo(activeIdsInput = null) {
  const all = getNationalJointListAllPartnerInfo(activeIdsInput);
  const out = {};
  for (const [pid, v] of Object.entries(all)) {
    if (v.isActive) out[pid] = { listId: v.listId, listName: v.listName, mainPartyId: v.mainPartyId };
  }
  return out;
}

/**
 * Herhangi bir il veya ilçe için aktif partilere göre etkin baz oy dağılımını hesaplar:
 * - Ham bazda her parti kendi 2023 oyunu taşır (sonucu olmayan partiler 0,01); 'diger' yalnızca
 *   hiçbir partiye eşlenmeyen oylardır (bağımsızlar, TKH, YP, GBP).
 * - Taban Birleştirme veya Ulusal Ortak Liste'ye bağlı pasif ve aktif-ortak partilerin baz oyları
 *   hedef aktif/ana partiye eklenir; diğer pasif partilerin baz oyları 'diger' havuzuna eklenir.
 * - Satır toplamı %100'e ölçeklenir.
 */
function computeEffectiveRegionBase(rawBase, activeIdsInput = null) {
  const activeIds = activeIdsInput || getActivePartyIds();
  const activeSet = new Set(activeIds);
  activeSet.add('diger');
  const passiveMergeMap = getEffectivePassiveMergeMap(activeIds);
  const njlAllMap = getNationalJointListAllPartnerMap(activeIds);

  const out = {};
  for (const pid of activeIds) out[pid] = 0;
  let digerPool = Math.max(0, Number(rawBase?.diger) || 0);

  for (const p of PARTIES) {
    if (p.id === 'diger') continue;
    const raw = rawBase && rawBase[p.id] !== undefined ? Number(rawBase[p.id]) : p.isCustom ? 0 : 0.01;
    const val = Math.max(0, Number.isFinite(raw) ? raw : 0);
    let mergedTarget = njlAllMap[p.id] || passiveMergeMap[p.id];
    if (mergedTarget && njlAllMap[mergedTarget]) mergedTarget = njlAllMap[mergedTarget];
    if (mergedTarget && activeSet.has(mergedTarget)) {
      out[mergedTarget] = (out[mergedTarget] || 0) + val;
    } else if (activeSet.has(p.id)) {
      out[p.id] = (out[p.id] || 0) + val;
    } else {
      digerPool += val;
    }
  }

  out.diger = Math.max(0.01, digerPool);

  let sum = 0;
  for (const pid of activeIds) sum += out[pid] || 0;
  if (sum > 1e-9 && Math.abs(sum - 100) > 1e-6) {
    const sc = 100 / sum;
    for (const pid of activeIds) out[pid] = (out[pid] || 0) * sc;
  }

  return out;
}

function computeEffectiveNationalBase(activeIdsInput = null) {
  const activeIds = activeIdsInput || getActivePartyIds();
  const sums = Object.fromEntries(activeIds.map((pid) => [pid, 0]));
  let totalVotes = 0;

  for (const prov of PROVINCES) {
    const eff = computeEffectiveRegionBase(prov.base, activeIds);
    totalVotes += prov.votes;
    for (const pid of activeIds) {
      sums[pid] += ((eff[pid] || 0) / 100) * prov.votes;
    }
  }

  const nat = {};
  for (const pid of activeIds) {
    nat[pid] = totalVotes > 0 ? (sums[pid] / totalVotes) * 100 : 0;
  }
  return nat;
}

function hasJointListSeats(sim = state.sim) {
  return Boolean(
    sim &&
    sim.jointListElectedSummary &&
    Object.keys(sim.jointListElectedSummary).length > 0
  );
}

function isJointListMergedView(sim = state.sim) {
  return state.jointListSeatView === 'merged' && hasJointListSeats(sim);
}

function getEffectiveSeatsTotal(sim = state.sim) {
  if (!sim) return {};
  if (state.jointListSeatView === 'merged' && sim.rawSeatsTotal) {
    return sim.rawSeatsTotal;
  }
  return sim.seatsTotal || {};
}

function getEffectiveUnitSeats(res) {
  if (!res) return {};
  if (state.jointListSeatView === 'merged' && res.rawSeats) {
    return res.rawSeats;
  }
  return res.seats || {};
}

function getEffectiveUnitStageSeats(res) {
  if (!res) return { stage1Seats: {}, stage3Seats: {} };
  const effSeats = getEffectiveUnitSeats(res);
  const rawS1 = res.stage1Seats || null;
  const rawS3 = res.stage3Seats || null;

  if (
    state.jointListSeatView !== 'merged' ||
    !res.jointListDetails ||
    res.jointListDetails.length === 0
  ) {
    return {
      stage1Seats: rawS1 ? { ...rawS1 } : { ...effSeats },
      stage3Seats: rawS3 ? { ...rawS3 } : {},
    };
  }

  const s1 = rawS1 ? { ...rawS1 } : { ...effSeats };
  const s3 = rawS3 ? { ...rawS3 } : {};

  // engine.js zeroes mainPid's stage1/stage3 and assigns slots[0..wonTotal-1]
  // (idx < wonDirect -> stage1, else stage3). Reverse per joint list entry.
  for (const d of res.jointListDetails) {
    const mainPid = d.mainPartyId;
    const wonTotal = Number(d.wonTotal || 0);
    if (!mainPid || wonTotal <= 0) continue;
    const wonDirect = d.wonDirect !== undefined && d.wonDirect !== null ? Number(d.wonDirect) : wonTotal;

    let added1 = 0;
    let added3 = 0;
    if (Array.isArray(d.slots) && d.slots.length > 0) {
      for (let idx = 0; idx < wonTotal && idx < d.slots.length; idx++) {
        const spid = d.slots[idx]?.partyId;
        if (!spid) continue;
        if (idx < wonDirect) {
          if (rawS1) s1[spid] = Math.max(0, (s1[spid] || 0) - 1);
          added1 += 1;
        } else {
          if (rawS3) s3[spid] = Math.max(0, (s3[spid] || 0) - 1);
          added3 += 1;
        }
      }
    } else if (d.electedByParty) {
      for (const [spid, cntRaw] of Object.entries(d.electedByParty)) {
        const cnt = Number(cntRaw || 0);
        if (cnt <= 0) continue;
        const take1 = rawS1 ? Math.min(cnt, s1[spid] || 0) : cnt;
        if (rawS1) s1[spid] = Math.max(0, (s1[spid] || 0) - take1);
        added1 += take1;
        const rem = cnt - take1;
        if (rawS3 && rem > 0) {
          const take3 = Math.min(rem, s3[spid] || 0);
          s3[spid] = Math.max(0, (s3[spid] || 0) - take3);
          added3 += take3;
        }
      }
    }
    if (rawS1) s1[mainPid] = (s1[mainPid] || 0) + added1;
    if (rawS3) s3[mainPid] = (s3[mainPid] || 0) + added3;
  }

  return { stage1Seats: s1, stage3Seats: s3 };
}

function getEffectiveNationalStageSeats(sim = state.sim) {
  if (!sim) return { stage1: {}, stage3: {} };
  if (state.jointListSeatView !== 'merged' || !hasJointListSeats(sim)) {
    return {
      stage1: sim.stage1SeatsByParty || {},
      stage3: sim.nationalRemainderSeats || {},
    };
  }
  const stage1 = {};
  const stage3 = {};
  const provResults = sim.provinceResults || {};
  for (const prov of PROVINCES) {
    const res = provResults[prov.id];
    if (!res) continue;
    const { stage1Seats, stage3Seats } = getEffectiveUnitStageSeats(res);
    for (const [pid, v] of Object.entries(stage1Seats)) {
      if (v) stage1[pid] = (stage1[pid] || 0) + v;
    }
    for (const [pid, v] of Object.entries(stage3Seats)) {
      if (v) stage3[pid] = (stage3[pid] || 0) + v;
    }
  }
  return { stage1, stage3 };
}

function getJointListMainPartySet(sim = state.sim) {
  const out = new Set();
  if (!sim || !sim.jointListElectedSummary) return out;
  for (const jl of Object.values(sim.jointListElectedSummary)) {
    if (jl && jl.mainPartyId && (jl.totalWon || 0) > 0) out.add(jl.mainPartyId);
  }
  return out;
}
