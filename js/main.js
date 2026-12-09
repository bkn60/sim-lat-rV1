'use strict';

/*************************************************************************
 * 14. YARDIMCI FONKSİYONLAR, VERİ İÇE AKTARMA VE AKSİYONLAR
 *************************************************************************/
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toastBanner');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

function selectProvince(provId, preferredDistrictId = null, zoomOnMainMap = false, preferredRegionId = null) {
  const pid = Number(provId);
  if (!PROVINCE_MAP[pid]) return;
  const prevZoomed = state.zoomedProvinceId;
  state.selectedProvinceId = pid;

  const distSim = state.sim?.districtDemos?.[pid];
  // İl tıklandığında otomatik ilçe seçilmez; ancak özellikle bir ilçe ID'si verildiyse seçilir
  if (preferredDistrictId && distSim?.districtResults?.[preferredDistrictId]) {
    state.selectedDistrictId = preferredDistrictId;
  } else {
    state.selectedDistrictId = null;
  }

  const provRegions = state.sim?.provinceResults?.[pid]?.regionById || null;
  if (preferredRegionId && provRegions?.[preferredRegionId]) {
    state.selectedRegionId = preferredRegionId;
  } else {
    state.selectedRegionId = null;
  }

  if (zoomOnMainMap) {
    state.mapLevel = 'province';
    state.zoomedProvinceId = pid;
  } else if (state.zoomedProvinceId !== null) {
    state.zoomedProvinceId = pid;
  }

  renderSummaryCards();
  updateMapVisuals();
  if (state.zoomedProvinceId === pid && state.mapLevel === 'province' && (zoomOnMainMap || prevZoomed !== pid)) {
    zoomMainMapToProvince(pid);
  }
  try {
    renderDistrictDemoPanel();
  } catch (err) {
    console.error('İlçe tablosu hatası:', err);
    showToast('İlçe tablosu çizilirken hata: ' + (err?.message || err));
  }
  renderProvinceDetail();
  renderMilliBakiyeInspector();
  renderTableBody();
}

function selectElectoralRegion(regionId) {
  if (!regionId) {
    // İl Geneli seçildi
    state.selectedRegionId = null;
    state.selectedDistrictId = null;
    renderSummaryCards();
    updateMapVisuals();
    renderDistrictDemoPanel();
    renderProvinceDetail();
    return;
  }

  const regCfg = typeof ELECTORAL_REGION_BY_ID !== 'undefined' ? ELECTORAL_REGION_BY_ID[regionId] : null;
  if (!regCfg) return;

  const pid = Number(regCfg.provId);
  const needZoom = state.mapLevel === 'province' && state.zoomedProvinceId !== pid;
  state.selectedProvinceId = pid;
  state.selectedRegionId = regionId;
  state.selectedDistrictId = null;
  if (state.mapLevel === 'province') {
    state.zoomedProvinceId = pid;
  }

  renderSummaryCards();
  updateMapVisuals();
  if (needZoom) {
    zoomMainMapToProvince(pid);
  }
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderMilliBakiyeInspector();
  renderTableBody();
}

function clearDistrictAndRegionSelection() {
  state.selectedDistrictId = null;
  state.selectedRegionId = null;
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
}

function selectProvinceAndDistrict(provId, distId) {
  const pid = Number(provId);
  if (!PROVINCE_MAP[pid]) return;
  selectProvince(pid, distId, true, null);
  const distName = state.sim?.districtDemos?.[pid]?.districtResults?.[distId]?.district?.name;
  const provName = PROVINCE_MAP[pid].name;
  if (distName) {
    showToast(`${provName} · ${distName} seçildi.`);
  }
}

function selectDistrict(distId) {
  if (!distId) return;
  state.selectedDistrictId = distId;
  updateMapVisuals();
  renderProvinceDetail();
  renderDistrictDemoPanel();
}

function setMapLevel(level) {
  if (level !== 'province' && level !== 'district') return;
  if (state.mapLevel === level && !state.zoomedProvinceId) return;
  state.mapLevel = level;
  if (level === 'district') {
    state.zoomedProvinceId = null;
  }
  renderSummaryCards();
  updateMapVisuals();
  if (level === 'district') {
    showToast('Türkiye Geneli 973 İlçe Haritası açıldı. Yakınlaştırmak için fare tekerleğini kullanabilirsiniz.');
  }
}

function resolveSimOrLiveParty(partyId) {
  if (!partyId) return null;
  if (PARTY_MAP[partyId]) return PARTY_MAP[partyId];
  if (state.simHasRun && Array.isArray(simStateSnapshot?.customParties)) {
    const sc = simStateSnapshot.customParties.find((c) => c.id === partyId);
    if (sc) return { id: sc.id, name: sc.name, short: sc.short, color: sc.color, isCustom: true };
  }
  return null;
}

function setMainMapParty(partyId) {
  if (!resolveSimOrLiveParty(partyId)) return;
  state.mapPartyId = partyId;
  state.mapMode = 'party';
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
}

function focusPartyOnMaps(partyId) {
  const partyMeta = resolveSimOrLiveParty(partyId);
  if (!partyMeta) return;
  const alreadyFocused =
    state.electionView === 'parliament' &&
    state.mapMode === 'party' &&
    state.mapPartyId === partyId;

  state.electionView = 'parliament';
  if (alreadyFocused) {
    state.mapMode = 'winner';
    state.districtMapMode = 'winner';
    renderSummaryCards();
    updateMapVisuals();
    renderDistrictDemoPanel();
    renderProvinceDetail();
    renderTableBody();
    showToast('Harita "Kazanan Parti" görünümüne döndürüldü.');
    return;
  }

  state.mapMode = 'party';
  state.mapPartyId = partyId;
  state.districtMapMode = 'party';
  state.districtMapPartyId = partyId;
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  showToast(`MV haritasında ${partyMeta.short} oy dağılımı gösteriliyor.`);
}

function syncColorsInCurrentSim() {
  const sim = state.sim;
  if (!sim) return;
  const allById = Object.fromEntries(state.alliances.map((a) => [a.id, a]));

  if (Array.isArray(sim.allianceStats)) {
    for (const st of sim.allianceStats) {
      if (allById[st.id]) st.color = allById[st.id].color;
    }
  }
  if (sim.provinceResults) {
    for (const pk of Object.keys(sim.provinceResults)) {
      const res = sim.provinceResults[pk];
      if (Array.isArray(res.allianceBreakdown)) {
        for (const ab of res.allianceBreakdown) {
          if (allById[ab.id]) ab.color = allById[ab.id].color;
        }
      }
      if (Array.isArray(res.mbDeductionRecords)) {
        for (const d of res.mbDeductionRecords) {
          if (d.entityId && allById[d.entityId]) d.displayColor = allById[d.entityId].color;
          else if (d.partyId && PARTY_MAP[d.partyId]) d.displayColor = PARTY_MAP[d.partyId].color;
        }
      }
    }
  }
  if (Array.isArray(sim.mbDeductions)) {
    for (const d of sim.mbDeductions) {
      if (d.entityId && allById[d.entityId]) d.displayColor = allById[d.entityId].color;
      else if (d.partyId && PARTY_MAP[d.partyId]) d.displayColor = PARTY_MAP[d.partyId].color;
    }
  }
}

function setPartyColor(partyId, hexColor, finalize = false) {
  const party = PARTY_MAP[partyId];
  if (!party || !/^#[0-9a-f]{6}$/i.test(String(hexColor || ''))) return;
  party.color = hexColor.toUpperCase();
  const cpColor = party.isCustom ? getCustomParties().find((c) => c.id === partyId) : null;
  if (cpColor) cpColor.color = party.color;


  // Sol paneldeki oy grupları & ittifak parti rozet noktalarını yeniden çizmeden anlık güncelle (picker açık kalır)
  document.querySelectorAll(`[data-party-id="${partyId}"] span.rounded-full`).forEach((dot) => {
    dot.style.background = party.color;
  });

  syncColorsInCurrentSim();
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();

  if (finalize) {
    renderVoteGroupsUI();
    renderAlliancesUI();
    renderPresidentialStudio();
  }
}

function resetPartyColors() {
  for (const p of PARTIES) {
    if (DEFAULT_PARTY_COLORS[p.id]) {
      p.color = DEFAULT_PARTY_COLORS[p.id];
    }
  }
  syncColorsInCurrentSim();
  updatePartyControlsUI();
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  showToast('Tüm parti renkleri varsayılana sıfırlandı.');
}

function setAllianceColor(allianceId, hexColor, finalize = false) {
  const targetAll = state.alliances.find((a) => a.id === allianceId);
  if (!targetAll || !/^#[0-9a-f]{6}$/i.test(String(hexColor || ''))) return;
  targetAll.color = hexColor.toUpperCase();

  syncColorsInCurrentSim();
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();

  if (finalize) {
    const colorInp = document.querySelector(`[data-all-color="${allianceId}"]`);
    if (colorInp) colorInp.value = targetAll.color;
  }
}

function setMainMapAllianceFocus(focusId) {
  state.mapAllianceFocusId = focusId || 'all';
  state.mapMode = 'alliance';
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
}

function focusAllianceOnMaps(allianceId) {
  const targetAll = state.alliances.find((a) => a.id === allianceId && a.members.length > 0);
  if (!targetAll) return;

  const alreadyFocused =
    state.electionView === 'parliament' &&
    state.mapMode === 'alliance' &&
    state.mapAllianceFocusId === allianceId;

  state.electionView = 'parliament';
  if (alreadyFocused) {
    state.mapAllianceFocusId = 'all';
    state.districtMapAllianceFocusId = 'all';
    renderSummaryCards();
    updateMapVisuals();
    renderDistrictDemoPanel();
    renderProvinceDetail();
    renderTableBody();
    showToast('İttifak haritası "Tümü (Kazanan İttifak)" görünümüne döndürüldü.');
    return;
  }

  state.mapMode = 'alliance';
  state.mapAllianceFocusId = allianceId;
  state.districtMapMode = 'alliance';
  state.districtMapAllianceFocusId = allianceId;
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  showToast(`MV haritasında ${targetAll.name} oy dağılımı gösteriliyor.`);
}


/*************************************************************************
 * 14-0. AKTİF / PASİF PARTİ YÖNETİMİ (EKLE / ÇIKAR / DİĞER'E AKTAR)
 *************************************************************************/
function sanitizePresidentialCandidatesForActiveParties() {
  const activeSet = new Set(getActivePartyIds());
  const detachedNames = [];

  for (const c of state.presCandidates) {
    if (c.directPartyId && !activeSet.has(c.directPartyId)) {
      detachedNames.push(c.name);
      c.directPartyId = null;
    }
  }
  return { removedNames: [], detachedNames };
}

function activateParty(partyId) {
  const party = PARTY_MAP[partyId];
  if (!party || isPartyActive(partyId)) return;

  state.activePartyIds = getActivePartyIds().concat([partyId]);
  const newEffBase = computeEffectiveNationalBase();
  const baseVal = Math.max(0.01, Number((newEffBase[partyId] ?? party.base ?? 0.01).toFixed(2)));

  // Diğer, recomputeAndRender içinde otomatik olarak 100 − (diğer partiler) şeklinde yeniden hesaplanır
  state.targetVotes[partyId] = baseVal;

  if (!state.presTransfers[partyId]) state.presTransfers[partyId] = {};
  let trSum = 0;
  for (const id of getPresTransferColumnIds()) {
    trSum += Math.max(0, Number(state.presTransfers[partyId][id]) || 0);
  }
  if (trSum <= 1e-9 && state.presCandidates.length > 0) {
    const digerRow = state.presTransfers.diger || {};
    let dSum = 0;
    for (const id of getPresTransferColumnIds()) {
      const v = Number(digerRow[id]) || 0;
      state.presTransfers[partyId][id] = v;
      dSum += v;
    }
    if (dSum <= 1e-9) {
      state.presTransfers[partyId][state.presCandidates[0].id] = 100;
    }
  }

  sanitizeBaseMergesAndJointLists();
  populateMapPartySelectorsOnce();
  populatePresidentialStaticSelectorsOnce();
  recomputeAndRender();
  showToast(`${party.short} aktif partilere eklendi (Baz: %${baseVal.toFixed(2)}).`);
}

/*************************************************************************
 * OLUŞTURULAN PARTİLER: oluştur / düzenle / sil
 *************************************************************************/
const CUSTOM_PARTY_COLORS = ['#0F766E', '#7C3AED', '#DB2777', '#0369A1', '#65A30D', '#C2410C', '#4F46E5', '#BE185D'];

function afterCustomPartyChange(rebuildSelectors = true) {
  syncCustomPartyRegistry();
  const pc = document.getElementById('partyControlsList');
  if (pc) pc.removeAttribute('data-active-parties-key');
  if (rebuildSelectors) {
    sanitizePresidentialCandidatesForActiveParties();
    populateMapPartySelectorsOnce();
    populatePresidentialStaticSelectorsOnce();
  }
  recomputeAndRender();
}

function createCustomParty() {
  if (!Array.isArray(state.customParties)) state.customParties = [];
  const seq = state.nextCustomPartySeq || 1;
  state.nextCustomPartySeq = seq + 1;
  let id = `cp_${seq}`;
  while (PARTY_MAP[id]) id += '_';
  const cp = {
    id,
    name: `Yeni Parti ${seq}`,
    short: `YENİ${seq}`,
    color: CUSTOM_PARTY_COLORS[(seq - 1) % CUSTOM_PARTY_COLORS.length],
    base: 0.5,
    sources: {},
  };
  state.customParties.push(cp);
  state.targetVotes[id] = 0; // hedef 0'dan başlar
  if (!state.presTransfers[id]) state.presTransfers[id] = {}; // CB aktarımı boş
  state.addPartyDrawerOpen = true;
  afterCustomPartyChange();
  showToast(`${cp.short} oluşturuldu: taban %0,50 (kaynak seçin), hedef 0.`);
}

function updateCustomParty(id, patch) {
  const cp = getCustomParties().find((c) => c.id === id);
  if (!cp) return;
  if (patch.name !== undefined) cp.name = String(patch.name).trim().slice(0, 48) || cp.name;
  if (patch.short !== undefined) cp.short = String(patch.short).trim().slice(0, 8) || cp.short;
  if (patch.color !== undefined && /^#[0-9a-f]{6}$/i.test(patch.color)) cp.color = patch.color.toUpperCase();
  if (patch.base !== undefined) {
    const v = Number(patch.base);
    if (Number.isFinite(v)) cp.base = Math.max(0.01, Math.min(50, v));
  }
  if (patch.sourceAdd) {
    const pid = patch.sourceAdd;
    if (PARTY_MAP[pid] && !PARTY_MAP[pid].isCustom && cp.sources[pid] === undefined) {
      // Boş pay varsa onu alır; yoksa eşit pay (1/n) alır, mevcutlar oransal küçülür (ör. 100 → 50 / 50)
      const ids = Object.keys(cp.sources);
      const rest = Math.max(0, 100 - ids.reduce((a, k) => a + (Number(cp.sources[k]) || 0), 0));
      if (rest > 0.005 || ids.length === 0) {
        cp.sources[pid] = Number((ids.length === 0 ? 100 : rest).toFixed(2));
      } else {
        const n = ids.length + 1;
        for (const k of ids) cp.sources[k] = Number(((Number(cp.sources[k]) || 0) * (1 - 1 / n)).toFixed(2));
        cp.sources[pid] = Number((100 / n).toFixed(2));
      }
    }
  }
  if (patch.sourceRemove && cp.sources[patch.sourceRemove] !== undefined) {
    // Çıkarılan kaynağın payı kalanlara oransal dağıtılır (toplam korunur)
    const removed = Number(cp.sources[patch.sourceRemove]) || 0;
    delete cp.sources[patch.sourceRemove];
    const ids = Object.keys(cp.sources);
    const rem = ids.reduce((a, k) => a + (Number(cp.sources[k]) || 0), 0);
    if (rem > 1e-9) for (const k of ids) cp.sources[k] = Number(((Number(cp.sources[k]) || 0) * (1 + removed / rem)).toFixed(2));
  }
  if (patch.sourcePct) {
    const [pid, v] = patch.sourcePct;
    const n = Number(v);
    if (cp.sources[pid] !== undefined && Number.isFinite(n)) cp.sources[pid] = Math.max(0, Math.min(100, n));
  }
  afterCustomPartyChange(patch.name !== undefined || patch.short !== undefined || patch.color !== undefined);
}

function restoreNationalJointPartnersOnMainRemoval(mainPartyId) {
  if (!mainPartyId) return;
  for (const list of state.nationalJointLists || []) {
    if (!list || list.mainPartyId !== mainPartyId) continue;
    for (const m of list.members || []) {
      const pid = m && m.partyId;
      if (!pid || pid === mainPartyId || !isPartyActive(pid)) continue;
      const customP = PARTY_MAP[pid]?.isCustom ? getCustomParties().find((c) => c.id === pid) : null;
      const want = Math.max(0, Number(customP ? customP.base : PARTY_MAP[pid]?.base) || 0);
      const mainCur = Math.max(0, Number(state.targetVotes[mainPartyId]) || 0);
      const give = Math.min(mainCur, want);
      state.targetVotes[mainPartyId] = Number((mainCur - give).toFixed(2));
      state.targetVotes[pid] = Number(((Number(state.targetVotes[pid]) || 0) + give).toFixed(2));
    }
  }
}

function deleteCustomParty(id) {
  const cp = getCustomParties().find((c) => c.id === id);
  if (!cp) return;
  restoreNationalJointPartnersOnMainRemoval(id);
  state.customParties = getCustomParties().filter((c) => c.id !== id);
  syncCustomPartyRegistry();
  const prevTarget = Math.max(0, Number(state.targetVotes[id]) || 0);
  delete state.targetVotes[id];
  state.targetVotes.diger = Number(((Number(state.targetVotes.diger) || 0) + prevTarget).toFixed(2));
  for (const a of state.alliances || []) a.members = (a.members || []).filter((m) => m !== id);
  delete state.presTransfers[id];
  const cbInfo = sanitizePresidentialCandidatesForActiveParties();
  sanitizeBaseMergesAndJointLists();
  afterCustomPartyChange();
  const extra =
    cbInfo.detachedNames.length > 0
      ? ` · CB adayı (${cbInfo.detachedNames.join(', ')}) bağımsız yapıldı.`
      : '';
  showToast(`${cp.short} silindi; hedefi Diğer'e aktarıldı.${extra}`);
}

function deactivateParty(partyId) {
  const party = PARTY_MAP[partyId];
  if (party && party.isCustom) return deleteCustomParty(partyId);
  if (!party || partyId === 'diger' || !isPartyActive(partyId)) return;

  const nonDigerActive = getActivePartyIds().filter((id) => id !== 'diger');
  if (nonDigerActive.length <= 1) {
    showToast("Diğer dışında en az 1 aktif parti kalmalıdır.");
    return;
  }

  restoreNationalJointPartnersOnMainRemoval(partyId);
  const prevTarget = Math.max(0, Number(state.targetVotes[partyId]) || 0);
  state.activePartyIds = getActivePartyIds().filter((id) => id !== partyId);
  state.targetVotes[partyId] = 0;
  state.targetVotes.diger = Number(((Number(state.targetVotes.diger) || 0) + prevTarget).toFixed(2));

  const cbInfo = sanitizePresidentialCandidatesForActiveParties();
  sanitizeBaseMergesAndJointLists();

  populateMapPartySelectorsOnce();
  populatePresidentialStaticSelectorsOnce();
  recomputeAndRender();

  let extra = '';
  if (cbInfo.detachedNames.length > 0) {
    extra = ` · CB adayı (${cbInfo.detachedNames.join(', ')}) bağımsız yapıldı.`;
  }
  showToast(`${party.short} çıkarıldı; oyları Diğer havuzuna aktarıldı.${extra}`);
}

function resetActivePartiesToDefault() {
  state.activePartyIds = [...DEFAULT_ACTIVE_PARTY_IDS];
  state.targetVotes = { ...PRESETS.base2023 };
  sanitizePresidentialCandidatesForActiveParties();
  sanitizeBaseMergesAndJointLists();
  populateMapPartySelectorsOnce();
  populatePresidentialStaticSelectorsOnce();
  recomputeAndRender();
  showToast('Aktif parti listesi varsayılan 2023 partilerine sıfırlandı.');
}

/*************************************************************************
 * TABAN BİRLEŞTİRME & ORTAK LİSTE AKSİYONLARI
 *************************************************************************/
function sanitizeBaseMergesAndJointLists() {
  const activeSet = new Set(getActivePartyIds());

  // 1) Taban birleştirme: sadece pasif, custom olmayan -> aktif, custom olmayan
  const cleanBm = {};
  for (const [srcId, tgtId] of Object.entries(state.baseMerges || {})) {
    const sp = PARTY_MAP[srcId];
    const tp = PARTY_MAP[tgtId];
    if (!sp || !tp || sp.isCustom || tp.isCustom) continue;
    if (srcId === 'diger' || tgtId === 'diger') continue;
    if (activeSet.has(srcId) || !activeSet.has(tgtId)) continue;
    cleanBm[srcId] = tgtId;
  }
  state.baseMerges = cleanBm;

  // 2) Ulusal Ortak Liste: yalnızca aktif partiler; ana parti pasifleştirilirse liste silinir
  const cleanNjl = [];
  for (const list of state.nationalJointLists || []) {
    if (!list) continue;
    const mainPid = list.mainPartyId;
    if (!mainPid || !PARTY_MAP[mainPid] || mainPid === 'diger' || !activeSet.has(mainPid)) {
      continue;
    }
    const validMembers = [];
    const seen = new Set();
    for (const m of list.members || []) {
      if (!m || !m.partyId || !PARTY_MAP[m.partyId] || m.partyId === 'diger' || !activeSet.has(m.partyId)) continue;
      if (seen.has(m.partyId)) continue;
      seen.add(m.partyId);
      validMembers.push({ partyId: m.partyId, quota: Math.max(0, Math.round(Number(m.quota) || 0)) });
    }
    if (!seen.has(mainPid)) {
      validMembers.unshift({ partyId: mainPid, quota: 0 });
    }
    cleanNjl.push({ ...list, mainPartyId: mainPid, members: validMembers });
  }
  state.nationalJointLists = cleanNjl;

  // 3) Bölgesel Ortak Liste: sadece aktif partiler; bir bölgenin ana partisi pasifleştirilirse o bölge (veya liste) kaldırılır
  const njlPartnerSet = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
  );
  const cleanRjl = [];
  for (const rj of state.regionalJointLists || []) {
    if (!rj) continue;
    const validMem = (rj.members || []).filter(
      (pid, idx, arr) => pid && pid !== 'diger' && PARTY_MAP[pid] && activeSet.has(pid) && !njlPartnerSet.has(pid) && arr.indexOf(pid) === idx
    );
    const oldRegions = Array.isArray(rj.regions) ? rj.regions : [];
    const nextRegions = [];
    const nextPer = {};
    for (const rid of oldRegions) {
      const oldCfg = (rj.perRegion && rj.perRegion[rid]) || {};
      if (oldCfg.mainPartyId && !activeSet.has(oldCfg.mainPartyId)) continue;
      const rMain = validMem.includes(oldCfg.mainPartyId) ? oldCfg.mainPartyId : validMem[0] || '';
      const slots = Array.isArray(oldCfg.slots)
        ? oldCfg.slots.map((sp) => (validMem.includes(sp) ? sp : rMain))
        : [];
      nextRegions.push(rid);
      nextPer[rid] = { mainPartyId: rMain, slots };
    }
    if (oldRegions.length > 0 && nextRegions.length === 0) continue;
    cleanRjl.push({ ...rj, members: validMem, regions: nextRegions, perRegion: nextPer });
  }
  state.regionalJointLists = cleanRjl;

  // Ulusal Ortak Liste aktif ortaklarının hedef oyları her zaman 0 tutulur (ana partiye entegredir)
  for (const pid of njlPartnerSet) {
    state.targetVotes[pid] = 0;
  }
}

function addBaseMerge(srcId, tgtId) {
  const sp = PARTY_MAP[srcId];
  const tp = PARTY_MAP[tgtId];
  if (!sp || !tp) {
    showToast('Lütfen geçerli bir pasif parti ve hedef aktif parti seçin.');
    return;
  }
  if (sp.isCustom || tp.isCustom) {
    showToast('Sonradan oluşturulan partiler taban birleştirmede kullanılamaz.');
    return;
  }
  if (srcId === 'diger' || tgtId === 'diger' || isPartyActive(srcId) || !isPartyActive(tgtId)) {
    showToast('Kaynak parti pasif, hedef parti aktif olmalıdır.');
    return;
  }
  if (!state.baseMerges || typeof state.baseMerges !== 'object') state.baseMerges = {};
  state.baseMerges[srcId] = tgtId;
  recomputeAndRender();
  showToast(`${sp.short} tabanı ${tp.short} tabanına birleştirildi.`);
}

function removeBaseMerge(srcId) {
  if (!state.baseMerges || !state.baseMerges[srcId]) return;
  delete state.baseMerges[srcId];
  recomputeAndRender();
}

function addNationalJointList() {
  if (!Array.isArray(state.nationalJointLists)) state.nationalJointLists = [];
  const usedMains = new Set(state.nationalJointLists.map((l) => l.mainPartyId));
  const activeNonDiger = getActiveParties().filter((p) => p.id !== 'diger');
  const mainP = activeNonDiger.find((p) => !usedMains.has(p.id)) || activeNonDiger[0];
  if (!mainP) return;
  const seq = state.nextNationalJointListSeq || 1;
  state.nextNationalJointListSeq = seq + 1;
  state.nationalJointLists.push({
    id: `njl_${seq}_${Date.now()}`,
    name: `Ulusal Liste ${seq}`,
    mainPartyId: mainP.id,
    members: [{ partyId: mainP.id, quota: 600 }],
  });
  recomputeAndRender();
}

function setNationalJointListMainParty(listId, newMainPid) {
  const list = (state.nationalJointLists || []).find((l) => l.id === listId);
  if (!list || !PARTY_MAP[newMainPid] || newMainPid === 'diger' || !isPartyActive(newMainPid)) return;
  const oldMainPid = list.mainPartyId;
  for (const o of state.nationalJointLists || []) {
    if (o.id !== listId) {
      o.members = (o.members || []).filter((m) => m.partyId !== newMainPid);
    }
  }
  list.mainPartyId = newMainPid;
  if (!list.members.some((m) => m.partyId === newMainPid)) {
    list.members.unshift({ partyId: newMainPid, quota: 0 });
  }
  if (oldMainPid && oldMainPid !== newMainPid && isPartyActive(oldMainPid) && list.members.some((m) => m.partyId === oldMainPid)) {
    const prevOld = Math.max(0, Number(state.targetVotes[oldMainPid]) || 0);
    const prevNew = Math.max(0, Number(state.targetVotes[newMainPid]) || 0);
    state.targetVotes[newMainPid] = Number((prevNew + prevOld).toFixed(2));
    state.targetVotes[oldMainPid] = 0;
  }
  sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function toggleNationalJointListMember(listId, pid) {
  const list = (state.nationalJointLists || []).find((l) => l.id === listId);
  if (!list || !PARTY_MAP[pid] || pid === 'diger' || pid === list.mainPartyId) return;
  const idx = (list.members || []).findIndex((m) => m.partyId === pid);
  if (idx < 0 && !isPartyActive(pid)) {
    showToast('Ortak listeye yalnızca aktif partiler eklenebilir.');
    return;
  }
  if (idx >= 0) {
    list.members.splice(idx, 1);
    if (isPartyActive(pid) && isPartyActive(list.mainPartyId)) {
      const want = Math.max(0, Number(PARTY_MAP[pid].base) || 0);
      const mainCur = Math.max(0, Number(state.targetVotes[list.mainPartyId]) || 0);
      const give = Math.min(mainCur, want);
      state.targetVotes[list.mainPartyId] = Number((mainCur - give).toFixed(2));
      state.targetVotes[pid] = Number(give.toFixed(2));
    }
  } else {
    for (const o of state.nationalJointLists || []) {
      if (o.id !== listId) {
        o.members = (o.members || []).filter((m) => m.partyId !== pid);
      }
    }
    const defaultQuota = Math.max(5, Math.min(300, Math.round((PARTY_MAP[pid].base || 1) * 6)));
    list.members.push({ partyId: pid, quota: defaultQuota });
    if (isPartyActive(pid) && isPartyActive(list.mainPartyId)) {
      const prev = Math.max(0, Number(state.targetVotes[pid]) || 0);
      if (prev > 0) {
        state.targetVotes[list.mainPartyId] = Number(((Number(state.targetVotes[list.mainPartyId]) || 0) + prev).toFixed(2));
      }
      state.targetVotes[pid] = 0;
    }
  }
  sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function deleteNationalJointList(listId) {
  const list = (state.nationalJointLists || []).find((l) => l.id === listId);
  if (!list) return;
  const mainPid = list.mainPartyId;
  if (mainPid && isPartyActive(mainPid)) {
    for (const m of list.members || []) {
      const pid = m && m.partyId;
      if (!pid || pid === mainPid || !isPartyActive(pid)) continue;
      const want = Math.max(0, Number(PARTY_MAP[pid]?.base) || 0);
      const mainCur = Math.max(0, Number(state.targetVotes[mainPid]) || 0);
      const give = Math.min(mainCur, want);
      state.targetVotes[mainPid] = Number((mainCur - give).toFixed(2));
      state.targetVotes[pid] = Number(give.toFixed(2));
    }
  }
  state.nationalJointLists = (state.nationalJointLists || []).filter((l) => l.id !== listId);
  sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function normalizeNationalJointListQuotas(listId) {
  const list = (state.nationalJointLists || []).find((l) => l.id === listId);
  if (!list || !list.members || list.members.length === 0) return;
  const memberIds = list.members.map((m) => m.partyId);
  const rawMap = Object.fromEntries(list.members.map((m) => [m.partyId, Math.max(0, Number(m.quota) || 0)]));
  const res600 = typeof allocateIntegerQuotas600 === 'function' ? allocateIntegerQuotas600(rawMap, memberIds, 600) : rawMap;
  for (const m of list.members) {
    m.quota = res600[m.partyId] || 0;
  }
  recomputeAndRender();
}

function addRegionalJointList() {
  if (!Array.isArray(state.regionalJointLists)) state.regionalJointLists = [];
  const seq = state.nextRegionalJointListSeq || 1;
  state.nextRegionalJointListSeq = seq + 1;
  state.regionalJointLists.push({
    id: `rjl_${seq}_${Date.now()}`,
    name: `Bölgesel Liste ${seq}`,
    members: [],
    regions: [],
    perRegion: {},
  });
  recomputeAndRender();
}

function toggleRegionalJointListMember(listId, pid) {
  const rj = (state.regionalJointLists || []).find((l) => l.id === listId);
  if (!rj || !PARTY_MAP[pid] || pid === 'diger' || !isPartyActive(pid)) return;
  const idx = (rj.members || []).indexOf(pid);
  if (idx >= 0) {
    rj.members.splice(idx, 1);
  } else {
    rj.members.push(pid);
  }
  sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function addRegionalJointListRegion(listId, regionId) {
  const rj = (state.regionalJointLists || []).find((l) => l.id === listId);
  if (!rj || !regionId) return;
  if (!Array.isArray(rj.regions)) rj.regions = [];
  if (rj.regions.includes(regionId)) return;
  const meta = typeof getAllConstituencyMetaList === 'function' ? getAllConstituencyMetaList().find((c) => c.id === regionId) : null;
  const mv = meta ? meta.mv : 1;
  const mainPid = rj.members[0] || '';
  rj.regions.push(regionId);
  if (!rj.perRegion || typeof rj.perRegion !== 'object') rj.perRegion = {};
  rj.perRegion[regionId] = {
    mainPartyId: mainPid,
    slots: Array.from({ length: mv }, () => mainPid),
  };
  recomputeAndRender();
}

function removeRegionalJointListRegion(listId, regionId) {
  const rj = (state.regionalJointLists || []).find((l) => l.id === listId);
  if (!rj) return;
  rj.regions = (rj.regions || []).filter((r) => r !== regionId);
  if (rj.perRegion) delete rj.perRegion[regionId];
  recomputeAndRender();
}

function setRegionalJointListQuota(listId, regionId, pid, rawQuota) {
  const rj = (state.regionalJointLists || []).find((l) => l.id === listId);
  if (!rj || !rj.members.includes(pid)) return;
  const meta = typeof getAllConstituencyMetaList === 'function' ? getAllConstituencyMetaList().find((c) => c.id === regionId) : null;
  if (!meta) return;
  const mv = meta.mv;
  if (!rj.perRegion[regionId]) {
    rj.perRegion[regionId] = { mainPartyId: rj.members[0] || pid, slots: Array.from({ length: mv }, () => rj.members[0] || pid) };
  }
  const cfg = rj.perRegion[regionId];
  const rMain = rj.members.includes(cfg.mainPartyId) ? cfg.mainPartyId : rj.members[0];
  const desired = Math.max(0, Math.min(mv, Math.round(Number(rawQuota) || 0)));

  const currentSlots = [];
  for (let i = 0; i < mv; i++) {
    const sp = cfg.slots && cfg.slots[i];
    currentSlots.push(rj.members.includes(sp) ? sp : rMain);
  }
  const counts = Object.fromEntries(rj.members.map((m) => [m, 0]));
  for (const sp of currentSlots) counts[sp] += 1;

  const diff = desired - (counts[pid] || 0);
  if (diff > 0) {
    // Önce ana partiden (veya diğer partilerden sondan başa) eksiltip pid'e ekle
    let need = diff;
    const donors = [rMain, ...rj.members.filter((m) => m !== pid && m !== rMain)].filter((m) => m !== pid);
    for (const d of donors) {
      for (let i = mv - 1; i >= 0 && need > 0; i--) {
        if (currentSlots[i] === d) {
          currentSlots[i] = pid;
          need -= 1;
        }
      }
    }
  } else if (diff < 0) {
    // Fazlasını sondan başa ana partiye (yoksa ilk diğer üyeye) devret
    let drop = -diff;
    const fallback = rMain !== pid ? rMain : rj.members.find((m) => m !== pid) || pid;
    for (let i = mv - 1; i >= 0 && drop > 0; i--) {
      if (currentSlots[i] === pid) {
        currentSlots[i] = fallback;
        drop -= 1;
      }
    }
  }

  cfg.slots = currentSlots;
  recomputeAndRender();
}

function cycleRegionalJointListSlot(listId, regionId, slotIdx) {
  const rj = (state.regionalJointLists || []).find((l) => l.id === listId);
  if (!rj || !rj.members || rj.members.length === 0) return;
  const meta = typeof getAllConstituencyMetaList === 'function' ? getAllConstituencyMetaList().find((c) => c.id === regionId) : null;
  if (!meta) return;
  const mv = meta.mv;
  if (!rj.perRegion[regionId]) {
    rj.perRegion[regionId] = { mainPartyId: rj.members[0], slots: Array.from({ length: mv }, () => rj.members[0]) };
  }
  const cfg = rj.perRegion[regionId];
  while (cfg.slots.length < mv) cfg.slots.push(cfg.mainPartyId || rj.members[0]);
  const cur = cfg.slots[slotIdx];
  const curIdx = rj.members.indexOf(cur);
  cfg.slots[slotIdx] = rj.members[(curIdx + 1) % rj.members.length];
  recomputeAndRender();
}

/*************************************************************************
 * 14A. CUMHURBAŞKANLIĞI SEÇİMİ AKSİYONLARI
 *************************************************************************/
function setMapDataset(dataset) {
  if (dataset !== 'parliament' && dataset !== 'pres1' && dataset !== 'pres2') return;
  const targetView = dataset === 'parliament' ? 'parliament' : 'presidential';
  const targetRound = dataset === 'pres2' ? 2 : 1;

  const unchanged =
    state.electionView === targetView &&
    (targetView === 'parliament' || state.presRoundView === targetRound);
  if (unchanged) return;

  state.electionView = targetView;
  if (targetView === 'presidential') {
    state.presRoundView = targetRound;
    if (!state.presSim && state.sim) {
      state.presSim = runPresidentialSimulation(state.sim);
    }
    const activeData = getActivePresData();
    if (activeData && !activeData.candById[state.presMapCandId]) {
      state.presMapCandId = activeData.candIds[0];
    }
    if (activeData && !activeData.candById[state.presDistMapCandId]) {
      state.presDistMapCandId = activeData.candIds[0];
    }
  }

  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
}

function setElectionView(view) {
  if (view === 'parliament') setMapDataset('parliament');
  else if (view === 'presidential') setMapDataset(state.presRoundView === 2 ? 'pres2' : 'pres1');
}

function recomputePresidentialOnly(activeTransferKey = null) {
  // Cumhurbaşkanlığı ayarları da sonucu değiştirir: hesaplama Simüle Et'i bekler
  markSimDirty();
  renderPresidentialStudio(activeTransferKey);
}

function applyPresidentialPreset(presetKey) {
  const data = clonePresidentialPreset(presetKey, new Set(getActivePartyIds()));
  state.presCandidates = data.candidates;
  state.presTransfers = data.transfers;
  state.nextPresCandSeq = data.nextCandSeq;
  state.presNonVoterTransfers = { [PRES_NONE_ID]: 100 };
  state.presRunoffShares = {};
  state.presRunoffNone = {};
  state.presMapCandId = data.candidates[0]?.id || 'cand_1';
  state.presDistMapCandId = data.candidates[0]?.id || 'cand_1';
  recomputePresidentialOnly();
  const label = PRESIDENTIAL_PRESETS[presetKey]?.label || presetKey;
  showToast(`Cumhurbaşkanlığı şablonu yüklendi: ${label}`);
}

function addPresidentialCandidate(customName = '', directPartyId = '') {
  const seq = state.nextPresCandSeq || state.presCandidates.length + 1;
  const cleanParty = directPartyId && PARTY_MAP[directPartyId] && directPartyId !== 'diger' && isPartyActive(directPartyId) ? directPartyId : null;
  const defaultColor = cleanParty
    ? PARTY_MAP[cleanParty].color
    : PRESIDENTIAL_COLOR_PALETTE[(seq - 1) % PRESIDENTIAL_COLOR_PALETTE.length];
  const defaultName = cleanParty ? `${PARTY_MAP[cleanParty].short} Adayı` : `Aday ${seq}`;
  const name = String(customName || '').trim() || defaultName;
  const newId = `cand_${seq}_${Date.now()}`;

  // Aynı partinin başka bir direkt adayı varsa o aday partisiz yapılır
  if (cleanParty) {
    for (const c of state.presCandidates) {
      if (c.directPartyId === cleanParty) c.directPartyId = null;
    }
  }

  state.presCandidates.push({
    id: newId,
    name,
    color: defaultColor,
    directPartyId: cleanParty,
  });
  state.nextPresCandSeq = seq + 1;

  for (const p of PARTIES) {
    if (!state.presTransfers[p.id]) state.presTransfers[p.id] = {};
    state.presTransfers[p.id][newId] = 0;
  }

  recomputePresidentialOnly();
  showToast(`${name} aday olarak eklendi.`);
}

function deletePresidentialCandidate(candId) {
  if (state.presCandidates.length <= 2) {
    showToast('Cumhurbaşkanlığı simülasyonu için en az 2 aday gereklidir.');
    return;
  }
  const target = state.presCandidates.find((c) => c.id === candId);
  state.presCandidates = state.presCandidates.filter((c) => c.id !== candId);
  for (const p of PARTIES) {
    if (state.presTransfers[p.id]) {
      delete state.presTransfers[p.id][candId];
    }
  }
  if (state.presNonVoterTransfers) delete state.presNonVoterTransfers[candId];
  if (state.presMapCandId === candId) {
    state.presMapCandId = state.presCandidates[0]?.id || null;
  }
  if (state.presDistMapCandId === candId) {
    state.presDistMapCandId = state.presCandidates[0]?.id || null;
  }
  recomputePresidentialOnly();
  if (target) showToast(`${target.name} silindi.`);
}

function setPresidentialCandidateName(candId, newName) {
  const target = state.presCandidates.find((c) => c.id === candId);
  if (!target) return;
  target.name = String(newName || '').trim() || target.name;
  recomputePresidentialOnly();
}

function setPresidentialCandidateParty(candId, directPartyId) {
  const target = state.presCandidates.find((c) => c.id === candId);
  if (!target) return;
  const cleanParty = directPartyId && PARTY_MAP[directPartyId] && directPartyId !== 'diger' && isPartyActive(directPartyId) ? directPartyId : null;
  if (cleanParty) {
    for (const c of state.presCandidates) {
      if (c.id !== candId && c.directPartyId === cleanParty) {
        c.directPartyId = null;
      }
    }
  }
  target.directPartyId = cleanParty;
  recomputePresidentialOnly();
}

function setPresidentialCandidateColor(candId, hexColor, finalize = false) {
  const target = state.presCandidates.find((c) => c.id === candId);
  if (!target || !/^#[0-9a-f]{6}$/i.test(String(hexColor || ''))) return;
  target.color = hexColor.toUpperCase();

  // Renk seçici penceresini kapatmadan tüm görselleri canlı güncelle
  renderPresidentialTopCard();
  renderPresidentialRunoffPanel();
  renderMainMapPresLegend();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();

  if (finalize) {
    renderPresidentialStudio();
  }
}

/** Dağıtım matrisi satırı: parti satırı ya da Katılmayanlar satırı (PRES_NONPART_ID). */
function getPresTransferRowStore(rowId, create = true) {
  if (rowId === PRES_NONPART_ID) {
    if (!state.presNonVoterTransfers && create) state.presNonVoterTransfers = { [PRES_NONE_ID]: 100 };
    return state.presNonVoterTransfers || null;
  }
  if (!PARTY_MAP[rowId]) return null;
  if (!state.presTransfers[rowId] && create) state.presTransfers[rowId] = {};
  return state.presTransfers[rowId] || null;
}

function getPresTransferColumnIds() {
  return state.presCandidates.map((c) => c.id).concat([PRES_NONE_ID]);
}

function setPresidentialTransfer(rowId, colId, val) {
  const row = getPresTransferRowStore(rowId);
  if (!row) return;
  row[colId] = Math.max(0, Math.min(100, Number(val) || 0));
  recomputePresidentialOnly(`${rowId}|${colId}`);
}

function normalizePresTransferRowValues(rowId) {
  const row = getPresTransferRowStore(rowId);
  if (!row) return;
  const cols = getPresTransferColumnIds();
  let sum = 0;
  for (const id of cols) sum += Math.max(0, Number(row[id]) || 0);
  if (sum <= 1e-9) {
    let fallbackId = PRES_NONE_ID;
    if (rowId !== PRES_NONPART_ID) {
      const directC = state.presCandidates.find((c) => c.directPartyId === rowId) || state.presCandidates[0];
      fallbackId = directC ? directC.id : PRES_NONE_ID;
    }
    for (const id of cols) row[id] = id === fallbackId ? 100 : 0;
    return;
  }
  let running = 0;
  cols.forEach((id, i) => {
    if (i === cols.length - 1) {
      row[id] = Number(Math.max(0, 100 - running).toFixed(1));
    } else {
      const v = Number(((Math.max(0, Number(row[id]) || 0) / sum) * 100).toFixed(1));
      row[id] = v;
      running += v;
    }
  });
}

function normalizePresTransferRow(rowId) {
  normalizePresTransferRowValues(rowId);
  recomputePresidentialOnly();
}

function normalizeAllPresTransfers() {
  for (const p of PARTIES) normalizePresTransferRowValues(p.id);
  normalizePresTransferRowValues(PRES_NONPART_ID);
  recomputePresidentialOnly();
  showToast("Tüm dağıtım satırları (Hiçbiri dahil) %100'e dengelendi.");
}

function setMainPresMapMode(mode) {
  if (mode !== 'winner' && mode !== 'candidate' && mode !== 'turnout') return;
  state.presMapMode = mode;
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
}

function setMainPresMapCand(candId) {
  if (!getActivePresData()?.candById?.[candId]) return;
  state.presMapCandId = candId;
  state.presMapMode = 'candidate';
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
}

function focusPresCandOnMaps(candId) {
  const cand = state.presSim?.candById?.[candId];
  if (!cand) return;
  const already =
    state.electionView === 'presidential' &&
    state.presMapMode === 'candidate' &&
    state.presMapCandId === candId;

  state.electionView = 'presidential';
  if (state.presRoundView === 2 && !state.presSim?.runoff?.candById?.[candId]) {
    state.presRoundView = 1;
  }

  if (already) {
    state.presMapMode = 'winner';
    state.presDistMapMode = 'winner';
    renderSummaryCards();
    updateMapVisuals();
    renderDistrictDemoPanel();
    renderProvinceDetail();
    renderTableBody();
    showToast('CB haritası "Kazanan Aday" görünümüne döndürüldü.');
    return;
  }

  state.presMapMode = 'candidate';
  state.presMapCandId = candId;
  state.presDistMapMode = 'candidate';
  state.presDistMapCandId = candId;
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  showToast(`CB haritasında ${cand.name} oy dağılımı gösteriliyor.`);
}

function setPresRoundView(roundNum) {
  const r = Number(roundNum) === 2 ? 2 : 1;
  if (state.presRoundView === r) return;
  state.presRoundView = r;
  const activeData = getActivePresData();
  if (activeData && !activeData.candById[state.presMapCandId]) {
    state.presMapCandId = activeData.candIds[0];
  }
  if (activeData && !activeData.candById[state.presDistMapCandId]) {
    state.presDistMapCandId = activeData.candIds[0];
  }
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  showToast(r === 2 ? 'Haritalar ve tablolar 2. Tur görünümüne geçti.' : 'Haritalar ve tablolar 1. Tur görünümüne döndü.');
}

/**
 * 2. tur satırı güncelle: kind = 'a' | 'b' | 'none' | 'slider'.
 * A / B / Hiçbiri toplamı her zaman 100'dür. Hiçbiri değişince A:B oranı korunur;
 * A ya da B değişince Hiçbiri sabit kalır (sığmazsa Hiçbiri azaltılır).
 */
function setPresRunoffRow(rowId, kind, rawValue) {
  const runoff = state.presSim?.runoff;
  if (!runoff) return;
  const idA = runoff.finalistA.id;
  const idB = runoff.finalistB.id;
  const { pairKey, firstId } = getRunoffCanonicalPair(idA, idB);
  const x = Math.max(0, Math.min(100, Number(rawValue) || 0));

  let split = getRunoffShareToFinalistA(rowId, idA, idB); // katılanların A'ya giden %'si
  let n = getRunoffNoneShare(rowId, idA, idB);
  let a = ((100 - n) * split) / 100;
  let b = 100 - n - a;

  if (kind === 'a') {
    a = x;
    if (a + n > 100) n = 100 - a;
    b = 100 - a - n;
  } else if (kind === 'b') {
    b = x;
    if (b + n > 100) n = 100 - b;
    a = 100 - b - n;
  } else if (kind === 'none') {
    n = x;
    a = ((100 - n) * split) / 100;
    b = 100 - n - a;
  } else if (kind === 'slider') {
    // Kaydırıcı: katılanların B'ye giden yüzdesi
    split = 100 - x;
    a = ((100 - n) * split) / 100;
    b = 100 - n - a;
  }
  if (a + b > 1e-9) split = (a / (a + b)) * 100;

  if (!state.presRunoffShares[pairKey]) state.presRunoffShares[pairKey] = {};
  if (!state.presRunoffNone) state.presRunoffNone = {};
  if (!state.presRunoffNone[pairKey]) state.presRunoffNone[pairKey] = {};
  state.presRunoffShares[pairKey][rowId] = idA === firstId ? split : 100 - split;
  state.presRunoffNone[pairKey][rowId] = n;

  markSimDirty();
  syncRunoffInputsFromState(rowId, kind);
}

/** 2. tur dağıtım kutularını kaydedilmiş oranlarla eşitler (sonuçlara dokunmaz). */
function syncRunoffInputsFromState(activeRowId = null, activeInputKind = null) {
  const presSim = state.presSim;
  if (!presSim || !presSim.runoff) return;
  const preview = computePresidentialRunoff(presSim);
  const listEl = document.getElementById('presRunoffTransfersContainer');
  if (!preview || !listEl) return;
  for (const t of preview.transfersList || []) {
    const isActive = (k) => t.id === activeRowId && activeInputKind === k;
    const inpA = listEl.querySelector(`[data-runoff-input-a="${t.id}"]`);
    const inpB = listEl.querySelector(`[data-runoff-input-b="${t.id}"]`);
    const inpN = listEl.querySelector(`[data-runoff-input-none="${t.id}"]`);
    const sl = listEl.querySelector(`[data-runoff-slider="${t.id}"]`);
    if (inpA && !isActive('a')) inpA.value = Number(t.shareA.toFixed(1));
    if (inpB && !isActive('b')) inpB.value = Number(t.shareB.toFixed(1));
    if (inpN && !isActive('none')) inpN.value = Number(t.shareNone.toFixed(1));
    if (sl && !isActive('slider')) sl.value = Number((100 - t.splitA).toFixed(1));
  }
}

function applyPresRunoffQuickSplit(eliminatedShareToA) {
  const presSim = state.presSim;
  const runoff = presSim?.runoff;
  if (!runoff) return;
  const idA = runoff.finalistA.id;
  const idB = runoff.finalistB.id;
  const { pairKey, firstId } = getRunoffCanonicalPair(idA, idB);

  const clamped = Math.max(0, Math.min(100, Number(eliminatedShareToA) || 50));
  const canonElim = idA === firstId ? clamped : 100 - clamped;
  const store = { ...(state.presRunoffShares[pairKey] || {}) };
  for (const item of presSim.nationalRanked) {
    if (item.id === firstId) store[item.id] = 100;
    else if (item.id === idA || item.id === idB) store[item.id] = 0;
    else store[item.id] = canonElim;
  }
  state.presRunoffShares[pairKey] = store;

  markSimDirty();
  syncRunoffInputsFromState();
  showToast(`Elenen aday oylarının katılan kısmı %${clamped} / %${100 - clamped} olarak ayarlandı (Hiçbiri payları korunur).`);
}

function resetPresRunoffShares() {
  const presSim = state.presSim;
  const runoff = presSim?.runoff;
  if (!runoff) return;
  delete state.presRunoffShares[runoff.pairKey];
  if (state.presRunoffNone) delete state.presRunoffNone[runoff.pairKey];
  markSimDirty();
  syncRunoffInputsFromState();
  showToast('2. tur dağıtımı varsayılana sıfırlandı (finalistler %100, elenenler 50/50, 1. tura katılmayanlar %100 Hiçbiri).');
}

function setShowProvinceDistrictPanel(visible, scrollIntoView = false) {
  state.showProvinceDistrictPanel = Boolean(visible);
  renderSummaryCards();
  renderDistrictDemoPanel();
  if (visible && scrollIntoView) {
    const card = document.getElementById('provinceDistrictCard');
    if (card && !card.classList.contains('hidden')) {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

function applyPreset(presetName) {
  if (presetName === 'reset') {
    state.activePartyIds = [...DEFAULT_ACTIVE_PARTY_IDS];
    state.targetVotes = { ...PRESETS.base2023 };
    state.turnoutParty = Object.fromEntries([...TURNOUT_PARTY_IDS, 'diger'].map((id) => [id, 100]));
    state.turnoutNonVoters = 0;
    state.uncertaintyNational = 0;
    state.uncertaintyProvince = 0;
    state.uncertaintyDistrict = 0;
    state.ipfEnabled = true;
    state.alliances = [];
    state.baseMerges = {};
    state.nationalJointLists = [];
    state.nextNationalJointListSeq = 1;
    state.regionalJointLists = [];
    state.nextRegionalJointListSeq = 1;
    state.voteLayers = [
      { id: 'vl_1', name: 'Katman 1', weight: 100, swingSharpRatio: 50, swingSharpRatioGroups: 50, swingSharpRatioClusters: 50, swingSharpRatioSections: 50, groups: [], clusters: [] },
    ];
    state.nextVoteLayerSeq = 2;
    populateMapPartySelectorsOnce();
    populatePresidentialStaticSelectorsOnce();
  } else if (presetName === 'base2023') {
    const effBase = computeEffectiveNationalBase();
    const nextTargets = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    for (const pid of getActivePartyIds()) {
      nextTargets[pid] = Number((effBase[pid] || 0).toFixed(2));
    }
    state.targetVotes = nextTargets;
  } else if (PRESETS[presetName]) {
    const src = PRESETS[presetName];
    const activeIds = getActivePartyIds();
    const activeSet = new Set(activeIds);
    const nextTargets = Object.fromEntries(PARTIES.map((p) => [p.id, 0]));
    // Senaryoda tanımlı aktif partiler senaryo değerini, senaryoda olmayan aktif eklenebilir partiler
    // kendi 2023 ulusal bazını alır; Diğer recomputeAndRender içinde otomatik hesaplanır.
    for (const p of PARTIES) {
      if (p.id === 'diger' || !activeSet.has(p.id)) continue;
      // Oluşturulan partiler senaryolarda mevcut hedefini korur
      nextTargets[p.id] = p.isCustom
        ? Math.max(0, Number(state.targetVotes[p.id]) || 0)
        : !p.isPlaceholder
          ? Number(src[p.id]) || 0
          : Math.max(0.01, Number(p.base) || 0.01);
    }
    const njlPartnerMap =
      typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(activeIds) : {};
    for (const [partnerPid, mainPid] of Object.entries(njlPartnerMap)) {
      nextTargets[mainPid] = Number(((nextTargets[mainPid] || 0) + (nextTargets[partnerPid] || 0)).toFixed(2));
      nextTargets[partnerPid] = 0;
    }
    state.targetVotes = nextTargets;
  }
  recomputeAndRender();
}

/**
 * Diğer = 100 − (Diğer ve Ulusal Ortak Liste ortakları dışındaki aktif partilerin toplamı). Elle girilemez.
 * Toplam 100'ü aşarsa Diğer 0 olur.
 */
function syncDigerRemainder() {
  const njlPartnerMap =
    typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
  const others = getActiveParties()
    .filter((p) => p.id !== 'diger' && !njlPartnerMap[p.id])
    .reduce((acc, p) => acc + Math.max(0, Number(state.targetVotes[p.id]) || 0), 0);
  state.targetVotes.diger = Number(Math.max(0, 100 - others).toFixed(2));
}

/*************************************************************************
 * SİMÜLE ET: Sonucu değiştiren her ayar yalnızca girişleri günceller ve sonucu
 * "güncel değil" olarak işaretler; hesaplama yalnızca Simüle Et ile yapılır.
 *************************************************************************/
// Sonucu etkileyen ayarlar: gösterilen sonuçlar, hesaplandıkları andaki bu ayarlarla çizilir
const SIM_STATE_KEYS = [
  'targetVotes', 'activePartyIds', 'customParties', 'baseMerges', 'nationalJointLists', 'regionalJointLists',
  'seatSystem', 'thresholdEnabled', 'thresholdPct',
  'turnoutParty', 'turnoutNonVoters', 'alliances', 'allianceMode', 'voteLayers',
  'uncertaintyNational', 'uncertaintyProvince', 'uncertaintyDistrict',
  'ipfEnabled', 'simSeed', 'drawCount', 'presCandidates', 'presTransfers', 'presRunoffShares', 'presRunoffNone', 'presNonVoterTransfers',
];
let simStateSnapshot = null; // son hesaplamadaki ayarlar
let simRenderMode = 'live'; // 'live' | 'sim'
let simLiveSaved = null;

function pickSimState() {
  return Object.fromEntries(SIM_STATE_KEYS.map((k) => [k, state[k]]));
}

/** Sonuç çizimini son hesaplamanın ayarlarıyla yapar (girişler canlı kalır). */
function withSimState(fn, args) {
  // İlk Simüle Et'ten önce sonuç çizilmez: harita ve kartlar boş çerçeve olarak kalır
  if (!state.simHasRun) return undefined;
  if (!simStateSnapshot || simRenderMode === 'sim') return fn.apply(null, args);
  simLiveSaved = pickSimState();
  Object.assign(state, simStateSnapshot);
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  simRenderMode = 'sim';
  try {
    return fn.apply(null, args);
  } finally {
    simStateSnapshot = pickSimState();
    Object.assign(state, simLiveSaved);
    if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
    simLiveSaved = null;
    simRenderMode = 'live';
  }
}

/** Sonuç çizimi içinden çağrılan giriş panelleri her zaman canlı ayarları gösterir. */
function withLiveState(fn, args) {
  if (simRenderMode !== 'sim' || !simLiveSaved) return fn.apply(null, args);
  const snap = pickSimState();
  Object.assign(state, simLiveSaved);
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  simRenderMode = 'live';
  try {
    return fn.apply(null, args);
  } finally {
    simLiveSaved = pickSimState();
    Object.assign(state, snap);
    if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
    simRenderMode = 'sim';
  }
}

function updateSimStatusUI() {
  const pending = !state.simHasRun;
  const stale = state.simHasRun && state.simDirty;
  document.body.classList.toggle('sim-pending', pending);
  document.body.classList.toggle('sim-stale', stale);
  const banner = document.getElementById('simStatusBanner');
  const text = document.getElementById('simStatusText');
  if (banner && text) {
    if (pending) {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl border-2 border-emerald-300 bg-emerald-50 text-emerald-950 text-xs font-semibold';
      text.innerHTML = "Henüz sonuç yok. Ayarlarını yapıp parti listesinin altındaki <strong>▶ Simüle Et</strong>'e bas.";
    } else if (stale) {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl border-2 border-amber-400 bg-amber-50 text-amber-950 text-xs font-semibold';
      text.innerHTML = "⚠️ Ayarlar değişti; gösterilen sonuçlar <strong>güncel değil</strong>. Yeni sonuç için parti listesinin altındaki <strong>▶ Simüle Et</strong>'e bas.";
    } else {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-2xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold';
      text.innerHTML = '✓ Sonuçlar güncel ayarlarla hesaplandı.';
    }
  }
  document.querySelectorAll('[data-run-sim]').forEach((btn) => {
    btn.classList.toggle('sim-run-attention', pending || stale);
  });
}

/**
 * Model Ayarları ekranı: açıkken simülasyon ekranı (sonuçlar, harita, sol panel) gizlenir ve
 * tüm genişlik geçiş ayarı ile oy dağıtım gruplarına ayrılır (yalnızca görünüm; sonucu etkilemez).
 */
function setModelSettingsView(open) {
  state.modelSettingsOpen = Boolean(open);
  const simView = document.getElementById('simulationView');
  const modelView = document.getElementById('modelSettingsView');
  if (simView) simView.classList.toggle('hidden', state.modelSettingsOpen);
  if (modelView) modelView.classList.toggle('hidden', !state.modelSettingsOpen);
  const ON = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition';
  const OFF = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition';
  const simBtn = document.getElementById('simulationViewBtn');
  if (simBtn) {
    simBtn.setAttribute('aria-pressed', state.modelSettingsOpen ? 'false' : 'true');
    simBtn.className = state.modelSettingsOpen
      ? `${OFF} bg-white hover:bg-indigo-50 text-indigo-900 border-indigo-200`
      : `${ON} bg-indigo-700 hover:bg-indigo-800 border border-indigo-700`;
  }
  const modelBtn = document.getElementById('modelSettingsBtn');
  if (modelBtn) {
    modelBtn.setAttribute('aria-pressed', state.modelSettingsOpen ? 'true' : 'false');
    modelBtn.className = state.modelSettingsOpen
      ? `${ON} bg-teal-700 hover:bg-teal-800 border border-teal-700`
      : `${OFF} bg-teal-50 hover:bg-teal-100 text-teal-900 border-teal-200`;
  }
  window.scrollTo({ top: 0 });
}

/** Sonuç yokken haritayı veri göstermeden çiz (iller gri, ilçe katmanları gizli). */
function paintEmptyMap() {
  if (typeof mapRuntime === 'undefined' || !mapRuntime.initialized) return;
  mapRuntime.provincesG.selectAll('path.province-path').attr('fill', '#e2e8f0').attr('fill-opacity', 1);
  // Yalnızca updateMapVisuals'ın kendisinin yeniden açtığı katmanlar gizlenir
  for (const g of ['focusedDistrictsG', 'focusedDistrictLabelsG']) {
    if (mapRuntime[g]) mapRuntime[g].style('display', 'none');
  }
  const badge = document.getElementById('mapStatusBadge');
  if (badge) badge.textContent = "Sonuç yok · Simüle Et'e bas";
}

/** Sonucu değiştiren bir ayar değişti: girişleri güncelle, sonucu güncel değil olarak işaretle. */
function markSimDirty(activeInputPartyId = null) {
  syncDigerRemainder();
  state.simDirty = true;
  updatePartyControlsUI(activeInputPartyId);
  updateSimStatusUI();
}

function recomputeAndRender(activeInputPartyId = null) {
  markSimDirty(activeInputPartyId);
}

/** Simüle Et: o anki ayarlarla hesaplar ve bütün sonuçları çizer. */
function runSimulationAndRender() {
  syncDigerRemainder();
  // Belirsizlik açıksa her basışta yeni örneklem çekilir (eski "Yeni Örneklem" düğmesinin işlevi)
  if (state.simHasRun && (state.uncertaintyNational > 0 || state.uncertaintyProvince > 0 || state.uncertaintyDistrict > 0)) {
    state.simSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    state.drawCount += 1;
  }
  state.simHasRun = true; // çizimden önce: sonuç çizen fonksiyonlar bu bayrağa bakar
  state.simDirty = false;
  computeAndRenderResults();
  updateSimStatusUI();
}

function computeAndRenderResults(activeInputPartyId = null) {
  state.baseSeats = computeBaselineSeats(
    state.thresholdEnabled,
    state.seatSystem,
    state.alliances,
    state.allianceMode
  );
  state.sim = runSimulation();
  state.presSim = typeof runPresidentialSimulation === 'function' ? runPresidentialSimulation(state.sim) : null;
  simStateSnapshot = JSON.parse(JSON.stringify(pickSimState()));
  updatePartyControlsUI(activeInputPartyId);
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
}

/*************************************************************************
 * 15. OLAY DİNLEYİCİLERİ VE GÜVENLİ BAŞLATMA (safeBoot)
 *************************************************************************/
function bindAllEvents() {
  // Metodoloji çekmecesi
  document.getElementById('toggleMethodologyBtn').addEventListener('click', () => {
    const drawer = document.getElementById('methodologyDrawer');
    const chev = document.getElementById('methodologyChevron');
    const hidden = drawer.classList.toggle('hidden');
    chev.style.transform = hidden ? 'rotate(0deg)' : 'rotate(180deg)';
  });

  document.getElementById('topResetAllBtn').addEventListener('click', () => {
    applyPreset('reset');
    showToast('Tüm ayarlar 2023 başlangıç durumuna sıfırlandı.');
  });

  // Seçim sistemi & baraj
  document.querySelectorAll('.seat-system-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.seatSystem = btn.getAttribute('data-seat-system');
      recomputeAndRender();
    });
  });

  document.getElementById('thresholdToggle').addEventListener('change', (e) => {
    state.thresholdEnabled = e.target.checked;
    const pctEl = document.getElementById('thresholdPctInput');
    if (pctEl) pctEl.disabled = !state.thresholdEnabled;
    recomputeAndRender();
  });

  const resetTurnoutBtn = document.getElementById('resetTurnoutBtn');
  if (resetTurnoutBtn) {
    resetTurnoutBtn.addEventListener('click', () => {
      state.turnoutParty = Object.fromEntries([...TURNOUT_PARTY_IDS, 'diger'].map((id) => [id, 100]));
      state.turnoutNonVoters = 0;
      recomputeAndRender();
      showToast('Katılım ayarları 2023 bazına sıfırlandı.');
    });
  }

  const thresholdPctInput = document.getElementById('thresholdPctInput');
  if (thresholdPctInput) {
    thresholdPctInput.addEventListener('input', () => {
      const raw = String(thresholdPctInput.value).replace(',', '.');
      if (raw.trim() === '') return;
      const v = Number(raw);
      if (!Number.isFinite(v)) return;
      state.thresholdPct = Math.max(0, Math.min(50, v));
      recomputeAndRender();
    });
    thresholdPctInput.addEventListener('change', () => {
      thresholdPctInput.value = String(state.thresholdPct);
    });
  }

  // Hazır senaryo butonları
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPreset(btn.getAttribute('data-preset'));
    });
  });

  // Parti Ekle çekmecesi olayları
  const toggleAddPartyBtn = document.getElementById('toggleAddPartyDrawerBtn');
  const closeAddPartyBtn = document.getElementById('closeAddPartyDrawerBtn');
  const resetActivePartiesBtn = document.getElementById('resetActivePartiesDefaultBtn');
  const addPartySearchInp = document.getElementById('addPartySearchInput');
  const inactiveListEl = document.getElementById('inactivePartiesList');

  if (toggleAddPartyBtn) {
    toggleAddPartyBtn.addEventListener('click', () => {
      state.addPartyDrawerOpen = !state.addPartyDrawerOpen;
      renderAddPartyDrawer();
      if (state.addPartyDrawerOpen && addPartySearchInp) addPartySearchInp.focus();
    });
  }
  if (closeAddPartyBtn) {
    closeAddPartyBtn.addEventListener('click', () => {
      state.addPartyDrawerOpen = false;
      renderAddPartyDrawer();
    });
  }
  if (resetActivePartiesBtn) {
    resetActivePartiesBtn.addEventListener('click', resetActivePartiesToDefault);
  }
  if (addPartySearchInp) {
    addPartySearchInp.addEventListener('input', (e) => {
      state.addPartySearch = e.target.value;
      renderAddPartyDrawer();
    });
  }
  if (inactiveListEl) {
    inactiveListEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-activate-party]');
      if (btn) activateParty(btn.getAttribute('data-activate-party'));
    });
  }
  const customPanelEl = document.getElementById('customPartiesPanel');
  if (customPanelEl) {
    customPanelEl.addEventListener('click', (e) => {
      const el = e.target.closest('[data-cp-create],[data-cp-delete],[data-cp-src-remove]');
      if (!el) return;
      if (el.hasAttribute('data-cp-create')) createCustomParty();
      else if (el.hasAttribute('data-cp-delete')) deleteCustomParty(el.getAttribute('data-cp-delete'));
      else updateCustomParty(el.getAttribute('data-cp-id'), { sourceRemove: el.getAttribute('data-cp-src-remove') });
    });
    customPanelEl.addEventListener('change', (e) => {
      const el = e.target;
      const id = el.getAttribute('data-cp-id');
      if (!id) return;
      const f = el.getAttribute('data-cp-field');
      if (f === 'src-add') {
        if (el.value) updateCustomParty(id, { sourceAdd: el.value });
      } else if (f === 'src-pct') updateCustomParty(id, { sourcePct: [el.getAttribute('data-cp-src'), el.value] });
      else if (f) updateCustomParty(id, { [f]: el.value });
    });
  }

  // Belirsizlik & IPF olayları
  document.getElementById('uncertaintyNationalSlider').addEventListener('input', (e) => {
    state.uncertaintyNational = Number(e.target.value) || 0;
    recomputeAndRender();
  });
  document.getElementById('uncertaintyProvinceSlider').addEventListener('input', (e) => {
    state.uncertaintyProvince = Number(e.target.value) || 0;
    recomputeAndRender();
  });
  document.getElementById('uncertaintyDistrictSlider').addEventListener('input', (e) => {
    state.uncertaintyDistrict = Number(e.target.value) || 0;
    recomputeAndRender();
  });
  document.getElementById('ipfToggle').addEventListener('change', (e) => {
    state.ipfEnabled = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById('resetUncertaintyBtn').addEventListener('click', () => {
    state.uncertaintyNational = 0;
    state.uncertaintyProvince = 0;
    state.uncertaintyDistrict = 0;
    recomputeAndRender();
  });

  // Ana harita düzeyi (81 İl ↔ 973 İlçe TR) ve zoom kontrolleri
  document.querySelectorAll('.map-level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setMapLevel(btn.getAttribute('data-map-level'));
    });
  });
  const zoomInBtn = document.getElementById('mapZoomInBtn');
  const zoomOutBtn = document.getElementById('mapZoomOutBtn');
  const zoomResetBtn = document.getElementById('mapZoomResetBtn');
  const exitProvZoomBtn = document.getElementById('mapExitProvinceZoomBtn');
  const focusSelProvBtn = document.getElementById('focusSelectedProvinceMapBtn');
  if (zoomInBtn) zoomInBtn.addEventListener('click', () => zoomMainMap(1.5));
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => zoomMainMap(1 / 1.5));
  if (zoomResetBtn) zoomResetBtn.addEventListener('click', () => resetMainMapZoom(true));
  if (exitProvZoomBtn) exitProvZoomBtn.addEventListener('click', () => resetMainMapZoom(true));
  if (focusSelProvBtn) {
    focusSelProvBtn.addEventListener('click', () => {
      selectProvince(state.selectedProvinceId, null, true);
      document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  // Seçili il ilçe haritası paneli aç/kapa & kontroller
  const distPanelChk = document.getElementById('showProvinceDistrictPanelToggle');
  if (distPanelChk) {
    distPanelChk.addEventListener('change', (e) => {
      setShowProvinceDistrictPanel(e.target.checked, false);
    });
  }
  const closeDistBtn = document.getElementById('closeProvinceDistrictCardBtn');
  if (closeDistBtn) {
    closeDistBtn.addEventListener('click', () => setShowProvinceDistrictPanel(false, false));
  }
  const detailDistToggleBtn = document.getElementById('toggleDistrictPanelFromDetailBtn');
  if (detailDistToggleBtn) {
    detailDistToggleBtn.addEventListener('click', () => {
      setShowProvinceDistrictPanel(!state.showProvinceDistrictPanel, !state.showProvinceDistrictPanel);
    });
  }
  const distLblToggle = document.getElementById('showDistrictLabelsToggle');
  if (distLblToggle) {
    distLblToggle.addEventListener('change', (e) => {
      state.showDistrictLabels = e.target.checked;
      updateMapVisuals();
    });
  }

  // Harita yan paneli: İl Geneli'ne dön ve çoklu seçim bölgesi butonları
  const sideBackBtn = document.getElementById('sidePanelBackToProvinceBtn');
  if (sideBackBtn) {
    sideBackBtn.addEventListener('click', clearDistrictAndRegionSelection);
  }
  const sideRegBtns = document.getElementById('sidePanelRegionButtons');
  if (sideRegBtns) {
    sideRegBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-region]');
      if (!btn) return;
      const rid = btn.getAttribute('data-select-region') || null;
      selectElectoralRegion(rid);
    });
  }

  // Oy katmanları & katmanların oy dağıtım grupları olayları
  bindVoteLayerEvents();
  document.getElementById('addVoteLayerBtn').addEventListener('click', () => addVoteLayer());
  document.getElementById('toggleAllVoteLayersBtn').addEventListener('click', (e) => {
    setAllVoteLayersCollapsed(e.currentTarget.getAttribute('data-collapse-all') === '1');
  });

  // İttifak yönetimi olayları
  document.getElementById('alliancePreset2023Btn').addEventListener('click', applyAlliancePreset2023);
  document.getElementById('allianceClearBtn').addEventListener('click', () => {
    state.alliances = [];
    recomputeAndRender();
  });
  document.getElementById('addAllianceBtn').addEventListener('click', () => {
    const inp = document.getElementById('newAllianceNameInput');
    addAlliance(inp.value);
    inp.value = '';
  });
  document.getElementById('newAllianceNameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const inp = e.target;
      addAlliance(inp.value);
      inp.value = '';
    }
  });
  document.querySelectorAll('.alliance-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.allianceMode = btn.getAttribute('data-alliance-mode');
      recomputeAndRender();
    });
  });

  // Taban Birleştirme olayları
  document.getElementById('addBaseMergeBtn')?.addEventListener('click', () => {
    const srcSel = document.getElementById('baseMergeSourceSelect');
    const tgtSel = document.getElementById('baseMergeTargetSelect');
    addBaseMerge(srcSel?.value || '', tgtSel?.value || '');
  });
  document.getElementById('clearBaseMergesBtn')?.addEventListener('click', () => {
    state.baseMerges = {};
    recomputeAndRender();
  });
  document.getElementById('baseMergeListContainer')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bm-remove]');
    if (btn) removeBaseMerge(btn.getAttribute('data-bm-remove'));
  });

  // Ortak Liste (Ulusal & Bölgesel) olayları
  document.querySelectorAll('.jl-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.jointListUiTab = btn.getAttribute('data-jl-tab') === 'regional' ? 'regional' : 'national';
      if (typeof renderJointListsUI === 'function') renderJointListsUI();
    });
  });
  document.getElementById('addJointListBtn')?.addEventListener('click', () => {
    if (state.jointListUiTab === 'regional') addRegionalJointList();
    else addNationalJointList();
  });
  document.getElementById('clearJointListsBtn')?.addEventListener('click', () => {
    if (state.jointListUiTab === 'regional') state.regionalJointLists = [];
    else state.nationalJointLists = [];
    recomputeAndRender();
  });

  const jlContainer = document.getElementById('jointListsContainer');
  if (jlContainer) {
    jlContainer.addEventListener('click', (e) => {
      const btn = e.target.closest(
        '[data-njl-delete],[data-njl-toggle-member],[data-njl-normalize],[data-njl-inspect],[data-rj-delete],[data-rj-toggle-member],[data-rj-remove-region],[data-rj-slot]'
      );
      if (!btn) return;
      if (btn.hasAttribute('data-njl-delete')) {
        deleteNationalJointList(btn.getAttribute('data-njl-delete'));
      } else if (btn.hasAttribute('data-njl-toggle-member')) {
        toggleNationalJointListMember(btn.getAttribute('data-njl-toggle-member'), btn.getAttribute('data-party-id'));
      } else if (btn.hasAttribute('data-njl-normalize')) {
        normalizeNationalJointListQuotas(btn.getAttribute('data-njl-normalize'));
      } else if (btn.hasAttribute('data-njl-inspect')) {
        if (typeof openJointListInspectorModal === 'function') openJointListInspectorModal(btn.getAttribute('data-njl-inspect'));
      } else if (btn.hasAttribute('data-rj-delete')) {
        const rid = btn.getAttribute('data-rj-delete');
        state.regionalJointLists = (state.regionalJointLists || []).filter((l) => l.id !== rid);
        recomputeAndRender();
      } else if (btn.hasAttribute('data-rj-toggle-member')) {
        toggleRegionalJointListMember(btn.getAttribute('data-rj-toggle-member'), btn.getAttribute('data-party-id'));
      } else if (btn.hasAttribute('data-rj-remove-region')) {
        removeRegionalJointListRegion(btn.getAttribute('data-rj-remove-region'), btn.getAttribute('data-region-id'));
      } else if (btn.hasAttribute('data-rj-slot')) {
        cycleRegionalJointListSlot(
          btn.getAttribute('data-rj-slot'),
          btn.getAttribute('data-region-id'),
          Number(btn.getAttribute('data-slot-idx'))
        );
      }
    });

    jlContainer.addEventListener('change', (e) => {
      const el = e.target;
      if (el.matches('[data-njl-main]')) {
        setNationalJointListMainParty(el.getAttribute('data-njl-main'), el.value);
      } else if (el.matches('[data-njl-rename]')) {
        const list = (state.nationalJointLists || []).find((l) => l.id === el.getAttribute('data-njl-rename'));
        if (list) {
          list.name = el.value.trim() || list.name;
          recomputeAndRender();
        }
      } else if (el.matches('[data-njl-quota]')) {
        const list = (state.nationalJointLists || []).find((l) => l.id === el.getAttribute('data-njl-quota'));
        const pid = el.getAttribute('data-party-id');
        if (list) {
          const mem = (list.members || []).find((m) => m.partyId === pid);
          if (mem) mem.quota = Math.max(0, Math.round(Number(el.value) || 0));
          recomputeAndRender();
        }
      } else if (el.matches('[data-rj-rename]')) {
        const rj = (state.regionalJointLists || []).find((l) => l.id === el.getAttribute('data-rj-rename'));
        if (rj) {
          rj.name = el.value.trim() || rj.name;
          recomputeAndRender();
        }
      } else if (el.matches('[data-rj-add-region]')) {
        if (el.value) addRegionalJointListRegion(el.getAttribute('data-rj-add-region'), el.value);
      } else if (el.matches('[data-rj-reg-main]')) {
        const rj = (state.regionalJointLists || []).find((l) => l.id === el.getAttribute('data-rj-reg-main'));
        const rid = el.getAttribute('data-region-id');
        if (rj && rj.perRegion && rj.perRegion[rid]) {
          rj.perRegion[rid].mainPartyId = el.value;
          recomputeAndRender();
        }
      } else if (el.matches('[data-rj-reg-quota]')) {
        setRegionalJointListQuota(
          el.getAttribute('data-rj-reg-quota'),
          el.getAttribute('data-region-id'),
          el.getAttribute('data-party-id'),
          el.value
        );
      }
    });

    jlContainer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-njl-quota],[data-rj-reg-quota],[data-njl-rename],[data-rj-rename]')) {
        e.preventDefault();
        e.target.blur();
      }
    });
  }

  document.getElementById('closeJointListModalBtn')?.addEventListener('click', () => {
    if (typeof closeJointListInspectorModal === 'function') closeJointListInspectorModal();
  });
  document.getElementById('jointListInspectorModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'jointListInspectorModal' && typeof closeJointListInspectorModal === 'function') {
      closeJointListInspectorModal();
    }
  });

  // Dengeleme ve sıfırlama butonları
  document.getElementById('resetVotesBtn').addEventListener('click', () => applyPreset('base2023'));

  // Harita görünüm kontrolleri
  document.querySelectorAll('.map-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mapMode = btn.getAttribute('data-map-mode');
      renderSummaryCards();
      updateMapVisuals();
      renderProvinceDetail();
    });
  });

  // Tek parti oy dağılımı seçicileri ve hızlı parti rozetleri
  const mapPartySel = document.getElementById('mapPartySelect');
  if (mapPartySel) {
    mapPartySel.addEventListener('change', (e) => setMainMapParty(e.target.value));
  }
  const mainLegendBar = document.getElementById('mapPartyLegendBar');
  if (mainLegendBar) {
    mainLegendBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-main-party-pick]');
      if (btn) setMainMapParty(btn.getAttribute('data-main-party-pick'));
    });
  }
  const natVoteGrid = document.getElementById('nationalVoteGrid');
  if (natVoteGrid) {
    natVoteGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-national-party-card]');
      if (card) focusPartyOnMaps(card.getAttribute('data-national-party-card'));
    });
  }

  // Parti renklerini sıfırlama
  const resetColorsBtn = document.getElementById('resetPartyColorsBtn');
  if (resetColorsBtn) {
    resetColorsBtn.addEventListener('click', resetPartyColors);
  }

  // İttifak haritası hızlı seçici & 2023 ittifak şablonu bağlantıları
  const mainAllLegend = document.getElementById('mapAllianceLegendBar');
  if (mainAllLegend) {
    mainAllLegend.addEventListener('click', (e) => {
      if (e.target.closest('[data-load-preset-alliances]')) {
        applyAlliancePreset2023();
        return;
      }
      const btn = e.target.closest('[data-main-alliance-pick]');
      if (btn) setMainMapAllianceFocus(btn.getAttribute('data-main-alliance-pick'));
    });
  }

  const allSummaryBar = document.getElementById('allianceSummaryBar');
  if (allSummaryBar) {
    allSummaryBar.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-alliance-focus-chip]');
      if (chip) focusAllianceOnMaps(chip.getAttribute('data-alliance-focus-chip'));
    });
  }
  document.getElementById('seatDotSizeSelect').addEventListener('change', (e) => {
    state.seatDotSize = e.target.value;
    updateMapVisuals();
  });
  document.getElementById('showLabelsToggle').addEventListener('change', (e) => {
    state.showLabels = e.target.checked;
    updateMapVisuals();
  });

  // Milli Bakiye denetçisi sekmeleri & filtresi
  document.querySelectorAll('.mb-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mbTab = btn.getAttribute('data-mb-tab');
      renderMilliBakiyeInspector();
    });
  });
  document.getElementById('mbPartyFilterSelect').addEventListener('change', (e) => {
    state.mbPartyFilter = e.target.value;
    renderMilliBakiyeInspector();
  });

  // 81 il tablosu arama & filtre
  document.getElementById('tableSearchInput').addEventListener('input', (e) => {
    state.tableSearch = e.target.value;
    renderTableBody();
  });
  document.getElementById('tableFilterSelect').addEventListener('change', (e) => {
    state.tableFilter = e.target.value;
    renderTableBody();
  });

  // Harita üst düğmeleri: Milletvekili / CB 1. Tur / CB 2. Tur geçişi
  document.querySelectorAll('.map-dataset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setMapDataset(btn.getAttribute('data-map-dataset'));
    });
  });

  // Cumhurbaşkanlığı şablonları, aç/kapa, aday ekle, tümünü dengele
  document.querySelectorAll('.pres-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPresidentialPreset(btn.getAttribute('data-pres-preset'));
    });
  });
  const togglePresStudio = document.getElementById('togglePresStudioBtn');
  if (togglePresStudio) {
    togglePresStudio.addEventListener('click', () => {
      state.presStudioOpen = !state.presStudioOpen;
      renderPresidentialStudio();
    });
  }
  const addPresBtn = document.getElementById('addPresCandBtn');
  const newPresName = document.getElementById('newPresCandNameInput');
  const newPresParty = document.getElementById('newPresCandPartySelect');
  if (addPresBtn && newPresName) {
    const doAdd = () => {
      addPresidentialCandidate(newPresName.value, newPresParty ? newPresParty.value : '');
      newPresName.value = '';
      if (newPresParty) newPresParty.value = '';
    };
    addPresBtn.addEventListener('click', doAdd);
    newPresName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doAdd();
      }
    });
  }
  const normAllPresBtn = document.getElementById('normalizeAllPresTransfersBtn');
  if (normAllPresBtn) {
    normAllPresBtn.addEventListener('click', normalizeAllPresTransfers);
  }

  // Aday kartları (event delegation: renk, isim, ana parti, sil)
  const presCardsGrid = document.getElementById('presCandidatesGrid');
  if (presCardsGrid) {
    presCardsGrid.addEventListener('input', (e) => {
      const colInp = e.target.closest('[data-pres-cand-color]');
      if (colInp) {
        setPresidentialCandidateColor(colInp.getAttribute('data-pres-cand-color'), colInp.value, false);
      }
    });
    presCardsGrid.addEventListener('change', (e) => {
      const colInp = e.target.closest('[data-pres-cand-color]');
      if (colInp) {
        setPresidentialCandidateColor(colInp.getAttribute('data-pres-cand-color'), colInp.value, true);
        return;
      }
      const nameInp = e.target.closest('[data-pres-cand-name]');
      if (nameInp) {
        setPresidentialCandidateName(nameInp.getAttribute('data-pres-cand-name'), nameInp.value);
        return;
      }
      const partySel = e.target.closest('[data-pres-cand-party]');
      if (partySel) {
        setPresidentialCandidateParty(partySel.getAttribute('data-pres-cand-party'), partySel.value);
      }
    });
    presCardsGrid.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-pres-cand-delete]');
      if (delBtn) {
        deletePresidentialCandidate(delBtn.getAttribute('data-pres-cand-delete'));
      }
    });
  }

  // Parti -> Aday dağıtım matrisi (event delegation)
  const presMatEl = document.getElementById('presTransferMatrixContainer');
  if (presMatEl) {
    presMatEl.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-pres-transfer]');
      if (!inp) return;
      const [pid, cid] = inp.getAttribute('data-pres-transfer').split('|');
      setPresidentialTransfer(pid, cid, inp.value);
    });
    presMatEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pres-norm-row]');
      if (btn) normalizePresTransferRow(btn.getAttribute('data-pres-norm-row'));
    });
  }

  // CB Üst özet rozetleri -> haritada tek adaya odaklan
  const presLegEl = document.getElementById('presLegend');
  if (presLegEl) {
    presLegEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pres-focus-cand]');
      if (btn) focusPresCandOnMaps(btn.getAttribute('data-pres-focus-cand'));
    });
  }

  // CB Ana Harita mod & aday seçicileri
  document.querySelectorAll('.pres-map-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setMainPresMapMode(btn.getAttribute('data-pres-map-mode'));
    });
  });
  const presMapSel = document.getElementById('presMapCandSelect');
  if (presMapSel) {
    presMapSel.addEventListener('change', (e) => setMainPresMapCand(e.target.value));
  }
  const mapPresLeg = document.getElementById('mapPresLegendBar');
  if (mapPresLeg) {
    mapPresLeg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-main-pres-pick]');
      if (!btn) return;
      const val = btn.getAttribute('data-main-pres-pick');
      if (val === 'winner') setMainPresMapMode('winner');
      else setMainPresMapCand(val);
    });
  }

  // CB 1. Tur <-> 2. Tur görünüm geçiş butonları
  document.querySelectorAll('.pres-round-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPresRoundView(Number(btn.getAttribute('data-pres-round-view')));
    });
  });

  const toggleRunoffMapBtn = document.getElementById('toggleRunoffMapBtn');
  if (toggleRunoffMapBtn) {
    toggleRunoffMapBtn.addEventListener('click', () => {
      const isShowingR2 = state.electionView === 'presidential' && state.presRoundView === 2;
      if (isShowingR2) {
        setMapDataset('parliament');
        showToast('Harita Milletvekili görünümüne döndü.');
      } else {
        setMapDataset('pres2');
        document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        showToast('Haritada Cumhurbaşkanlığı 2. Tur sonuçları gösteriliyor.');
      }
    });
  }

  const toggleRunoffBodyBtn = document.getElementById('togglePresRunoffBodyBtn');
  if (toggleRunoffBodyBtn) {
    toggleRunoffBodyBtn.addEventListener('click', () => {
      state.presRunoffOpen = !state.presRunoffOpen;
      renderPresidentialRunoffPanel();
    });
  }

  document.querySelectorAll('[data-runoff-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPresRunoffQuickSplit(Number(btn.getAttribute('data-runoff-quick')));
    });
  });

  const resetRunoffBtn = document.getElementById('resetRunoffSharesBtn');
  if (resetRunoffBtn) {
    resetRunoffBtn.addEventListener('click', resetPresRunoffShares);
  }

  const runoffListEl = document.getElementById('presRunoffTransfersContainer');
  if (runoffListEl) {
    runoffListEl.addEventListener('input', (e) => {
      const sl = e.target.closest('[data-runoff-slider]');
      if (sl) {
        setPresRunoffRow(sl.getAttribute('data-runoff-slider'), 'slider', sl.value);
        return;
      }
      const inpA = e.target.closest('[data-runoff-input-a]');
      if (inpA) {
        if (inpA.value === '') return;
        setPresRunoffRow(inpA.getAttribute('data-runoff-input-a'), 'a', inpA.value);
        return;
      }
      const inpB = e.target.closest('[data-runoff-input-b]');
      if (inpB) {
        if (inpB.value === '') return;
        setPresRunoffRow(inpB.getAttribute('data-runoff-input-b'), 'b', inpB.value);
        return;
      }
      const inpN = e.target.closest('[data-runoff-input-none]');
      if (inpN) {
        if (inpN.value === '') return;
        setPresRunoffRow(inpN.getAttribute('data-runoff-input-none'), 'none', inpN.value);
      }
    });
    runoffListEl.addEventListener('change', () => syncRunoffInputsFromState());
  }
}

// Sonuç çizen fonksiyonlar son hesaplamanın ayarlarıyla, giriş panelleri canlı ayarlarla çizilir
(function wrapRenderersForSimSnapshot() {
  const resultFns = [
    'renderSummaryCards', 'updateMapVisuals', 'renderDistrictDemoPanel', 'renderProvinceDetail', 'renderTableBody',
    'renderNationalVotesCard', 'renderMilliBakiyeInspector', 'renderMapSideResultsPanel', 'renderPresidentialTopCard',
    'renderMainMapPartyLegend', 'renderMainMapAllianceLegend', 'renderMainMapPresLegend',
    'showMapTooltip', 'showDistrictTooltip',
  ];
  const liveFns = [
    'updatePartyControlsUI', 'updateTurnoutUI', 'updateSwingBlendUI', 'updateUncertaintyUI', 'renderVoteGroupsUI',
    'renderAlliancesUI', 'renderBaseMergesUI', 'renderJointListsUI',
    'renderPresidentialStudio', 'renderPresidentialRunoffPanel', 'renderAddPartyDrawer',
  ];
  for (const name of resultFns) {
    const orig = window[name];
    if (typeof orig === 'function') window[name] = function (...args) { return withSimState(orig, args); };
  }
  // İlk Simüle Et'ten önce harita veri göstermeden, nötr renkte çizilir
  const origMap = window.updateMapVisuals;
  window.updateMapVisuals = function (...args) {
    if (!state.simHasRun) return paintEmptyMap();
    return origMap.apply(null, args);
  };
  for (const name of liveFns) {
    const orig = window[name];
    if (typeof orig === 'function') window[name] = function (...args) { return withLiveState(orig, args); };
  }
})();

function safeBoot() {
  try {
    buildPartyControlsOnce();
    populateMapPartySelectorsOnce();
    populatePresidentialStaticSelectorsOnce();
    bindAllEvents();
    initMapCanvas();
    // Yapılar hazırlanır ama sonuçlar Simüle Et'e basılana kadar gizli kalır
    syncDigerRemainder();
    state.simHasRun = false;
    state.simDirty = true;
    computeAndRenderResults(); // sonuç çizimleri simHasRun=false iken atlanır, harita boş çizilir
    updateSimStatusUI();
    document.querySelectorAll('[data-run-sim]').forEach((btn) => btn.addEventListener('click', runSimulationAndRender));

    // Ekran düğmeleri (başlıkta: Simülasyon / Model Ayarları)
    document.getElementById('modelSettingsBtn')?.addEventListener('click', () => setModelSettingsView(true));
    document.getElementById('simulationViewBtn')?.addEventListener('click', () => setModelSettingsView(false));
    setModelSettingsView(false);
  } catch (err) {
    console.error('Simülasyon başlatma hatası:', err);
    showToast('Başlatma sırasında bir hata oluştu: ' + (err?.message || err));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', safeBoot);
} else {
  safeBoot();
}
