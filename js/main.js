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
  state.regionSideView = false;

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
  state.regionSideView = false;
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
  state.regionSideView = false;
  updateMapVisuals();
  renderProvinceDetail();
  renderDistrictDemoPanel();
}

function selectMainGeoRegion(regionName, zoomInto = true) {
  if (!regionName) return;
  state.selectedProvinceId = null;
  state.zoomedProvinceId = null;
  state.selectedDistrictId = null;
  state.selectedRegionId = null;
  state.mapRegionFocus = regionName;
  state.regionSideView = true;
  if (typeof mapRuntime !== 'undefined') mapRuntime.focusedProvId = null;
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
  if (typeof renderDistrictDemoPanel === 'function') renderDistrictDemoPanel();
  if (zoomInto && typeof zoomMainMapToGeoRegion === 'function') {
    zoomMainMapToGeoRegion(regionName);
  }
}

function resetMainGeoRegionFocus() {
  state.selectedProvinceId = null;
  state.zoomedProvinceId = null;
  state.selectedDistrictId = null;
  state.selectedRegionId = null;
  state.mapRegionFocus = 'all';
  state.regionSideView = false;
  if (typeof mapRuntime !== 'undefined') mapRuntime.focusedProvId = null;
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
  if (typeof renderDistrictDemoPanel === 'function') renderDistrictDemoPanel();
  if (typeof mapRuntime !== 'undefined' && mapRuntime.svg && mapRuntime.zoomBehavior) {
    mapRuntime.svg.transition().duration(280).call(mapRuntime.zoomBehavior.transform, d3.zoomIdentity);
  }
}

function setMapLevel(level) {
  if (level !== 'region' && level !== 'province' && level !== 'district') return;
  const prevLevel = state.mapLevel;
  const leavingParliament = state.electionView !== 'presidential' && state.mapMode === 'parliament';
  if (!leavingParliament && prevLevel === level && !state.zoomedProvinceId && !(level === 'region' && state.mapRegionFocus && state.mapRegionFocus !== 'all')) return;
  if (leavingParliament) state.mapMode = 'winner';
  state.mapLevel = level;
  if (level === 'region') {
    state.selectedProvinceId = null;
    state.zoomedProvinceId = null;
    state.selectedDistrictId = null;
    state.selectedRegionId = null;
    state.mapRegionFocus = 'all';
    state.regionSideView = false;
    if (typeof mapRuntime !== 'undefined') mapRuntime.focusedProvId = null;
    if (state.mapMode === 'region') state.mapMode = 'winner';
    if (state.presMapMode === 'region') state.presMapMode = 'winner';
    if (typeof mapRuntime !== 'undefined' && mapRuntime.svg && mapRuntime.zoomBehavior) {
      mapRuntime.svg.transition().duration(260).call(mapRuntime.zoomBehavior.transform, d3.zoomIdentity);
    }
  } else {
    if (prevLevel === 'region') {
      state.mapRegionFocus = 'all';
      state.regionSideView = false;
      if (!state.zoomedProvinceId && typeof mapRuntime !== 'undefined' && mapRuntime.svg && mapRuntime.zoomBehavior) {
        mapRuntime.svg.transition().duration(260).call(mapRuntime.zoomBehavior.transform, d3.zoomIdentity);
      }
    }
    if (level === 'district') {
      state.zoomedProvinceId = null;
    }
  }
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
  if (level === 'district') {
    showToast('Türkiye Geneli 973 İlçe Haritası açıldı. Yakınlaştırmak için fare tekerleğini kullanabilirsiniz.');
  } else if (level === 'region') {
    showToast('7 Coğrafi Bölge görünümü açıldı. Kazanan, Değişenler, Tek Parti, Oy Değişimi, İttifak ve Katılım modlarını kullanabilirsiniz.');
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
  if (partyId === 'diger' || !resolveSimOrLiveParty(partyId)) return;
  state.mapPartyId = partyId;
  if (state.mapMode !== 'partyDelta') state.mapMode = 'party';
  renderSummaryCards();
  updateMapVisuals();
  renderProvinceDetail();
}

function focusPartyOnMaps(partyId) {
  if (partyId === 'diger') {
    if (typeof showToast === 'function') showToast('Diğer oylar haritada odaklanamaz.');
    return;
  }
  const partyMeta = resolveSimOrLiveParty(partyId);
  if (!partyMeta) return;
  const alreadyFocused =
    state.electionView === 'parliament' &&
    (state.mapMode === 'party' || state.mapMode === 'partyDelta') &&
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

  state.mapMode = state.mapMode === 'partyDelta' ? 'partyDelta' : 'party';
  state.mapPartyId = partyId;
  state.districtMapMode = 'party';
  state.districtMapPartyId = partyId;
  renderSummaryCards();
  updateMapVisuals();
  renderDistrictDemoPanel();
  renderProvinceDetail();
  renderTableBody();
  showToast(
    state.mapMode === 'partyDelta'
      ? `MV haritasında ${partyMeta.short} oy değişimi gösteriliyor.`
      : `MV haritasında ${partyMeta.short} oy dağılımı gösteriliyor.`
  );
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
  if (typeof appendPartyToInputOrder === 'function') appendPartyToInputOrder(partyId);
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
  if (typeof appendPartyToInputOrder === 'function') appendPartyToInputOrder(id);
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

function getJointListPartyDefaultBase(pid) {
  if (!pid || !PARTY_MAP[pid]) return 0;
  if (PARTY_MAP[pid].isCustom) {
    const customP = typeof getCustomParties === 'function' ? getCustomParties().find((c) => c.id === pid) : null;
    return Math.max(0, Number(customP?.base) || 0);
  }
  return Math.max(0, Number(PARTY_MAP[pid].base) || 0);
}

function restoreNationalJointPartnerVotes(mainPartyId, pid) {
  if (!pid || !mainPartyId || pid === mainPartyId) return;
  if (!isPartyActive(pid) || !isPartyActive(mainPartyId)) return;
  const want = getJointListPartyDefaultBase(pid);
  const mainCur = Math.max(0, Number(state.targetVotes[mainPartyId]) || 0);
  const give = Math.min(mainCur, want);
  state.targetVotes[mainPartyId] = Number((mainCur - give).toFixed(2));
  state.targetVotes[pid] = Number(((Number(state.targetVotes[pid]) || 0) + give).toFixed(2));
}

function restoreNationalJointPartnersOnMainRemoval(mainPartyId) {
  if (!mainPartyId) return;
  for (const list of state.nationalJointLists || []) {
    if (!list || list.mainPartyId !== mainPartyId) continue;
    for (const m of list.members || []) {
      const pid = m && m.partyId;
      if (!pid || pid === mainPartyId) continue;
      restoreNationalJointPartnerVotes(mainPartyId, pid);
    }
  }
}

function deleteCustomParty(id) {
  const cp = getCustomParties().find((c) => c.id === id);
  if (!cp) return;
  restoreNationalJointPartnersOnMainRemoval(id);
  state.customParties = getCustomParties().filter((c) => c.id !== id);
  if (typeof removePartyFromInputOrder === 'function') removePartyFromInputOrder(id);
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
  if (typeof removePartyFromInputOrder === 'function') removePartyFromInputOrder(partyId);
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
  state.partyInputOrder = [];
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
  const activeIds = getActivePartyIds();
  const activeSet = new Set(activeIds);
  const { byParty, multiAlliances, multiById } =
    typeof getActiveAllianceRegistry === 'function'
      ? getActiveAllianceRegistry(activeIds)
      : { byParty: {}, multiAlliances: [], multiById: {} };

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

  // 2) Ulusal Ortak Liste: yalnızca aynı ittifak içindeki (en az 2 aktif üyeli) aktif partiler
  const cleanNjl = [];
  for (const list of state.nationalJointLists || []) {
    if (!list) continue;
    const mainPid = list.mainPartyId;
    const mainAll = mainPid && activeSet.has(mainPid) ? byParty[mainPid] : null;
    if (!mainPid || !PARTY_MAP[mainPid] || mainPid === 'diger' || !activeSet.has(mainPid) || !mainAll || mainAll.members.length < 2) {
      if (mainPid && activeSet.has(mainPid)) {
        for (const m of list.members || []) {
          if (m && m.partyId && m.partyId !== mainPid && activeSet.has(m.partyId)) {
            restoreNationalJointPartnerVotes(mainPid, m.partyId);
          }
        }
      }
      continue;
    }
    const validMembers = [];
    const seen = new Set();
    for (const m of list.members || []) {
      if (!m || !m.partyId || !PARTY_MAP[m.partyId] || m.partyId === 'diger' || !activeSet.has(m.partyId)) continue;
      if (m.partyId !== mainPid && byParty[m.partyId]?.id !== mainAll.id) {
        restoreNationalJointPartnerVotes(mainPid, m.partyId);
        continue;
      }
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

  // 3) Bölgesel Ortak Liste: yalnızca aynı ittifak içindeki (en az 2 müsait aktif üyeli) aktif partiler
  const njlPartnerSet = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap(activeIds) : {})
  );
  const cleanRjl = [];
  for (const rj of state.regionalJointLists || []) {
    if (!rj) continue;
    const candMem = (rj.members || []).filter(
      (pid, idx, arr) =>
        pid &&
        pid !== 'diger' &&
        PARTY_MAP[pid] &&
        activeSet.has(pid) &&
        !njlPartnerSet.has(pid) &&
        byParty[pid] &&
        multiById[byParty[pid].id] &&
        arr.indexOf(pid) === idx
    );
    const anchorAllId =
      rj.allianceId && multiById[rj.allianceId] ? rj.allianceId : candMem.length > 0 ? byParty[candMem[0]]?.id || null : null;
    const validMem = anchorAllId ? candMem.filter((pid) => byParty[pid]?.id === anchorAllId) : [];

    if (validMem.length === 0 && ((rj.members || []).length > 0 || (rj.regions || []).length > 0 || multiAlliances.length === 0)) {
      continue;
    }

    const oldRegions = Array.isArray(rj.regions) ? rj.regions : [];
    const nextRegions = [];
    const nextPer = {};
    for (const rid of oldRegions) {
      const oldCfg = (rj.perRegion && rj.perRegion[rid]) || {};
      if (oldCfg.mainPartyId && !validMem.includes(oldCfg.mainPartyId) && validMem.length === 0) continue;
      const rMain = validMem.includes(oldCfg.mainPartyId) ? oldCfg.mainPartyId : validMem[0] || '';
      const slots = Array.isArray(oldCfg.slots)
        ? oldCfg.slots.map((sp) => (validMem.includes(sp) ? sp : rMain))
        : [];
      nextRegions.push(rid);
      nextPer[rid] = { mainPartyId: rMain, slots };
    }
    if (oldRegions.length > 0 && nextRegions.length === 0) continue;
    cleanRjl.push({
      ...rj,
      allianceId: validMem.length > 0 ? anchorAllId : null,
      members: validMem,
      regions: nextRegions,
      perRegion: nextPer,
    });
  }
  state.regionalJointLists = cleanRjl;

  // Bölgesel Ortak Liste'nin kullandığı (bölge, parti) çiftlerini kaydet
  const usedPartyRegionPairs = new Set();
  for (const rj of cleanRjl) {
    for (const rid of rj.regions || []) {
      for (const pid of rj.members || []) usedPartyRegionPairs.add(`${rid}::${pid}`);
    }
  }

  // 4) Bölgesel Taban Birleştirme: aktif partiler (custom dahil, njlPartner hariç), ittifak şartsız, kontenjansız
  const cleanRbm = [];
  for (const rbm of state.regionalBaseMerges || []) {
    if (!rbm) continue;
    const validMem = (rbm.members || []).filter(
      (pid, idx, arr) =>
        pid &&
        pid !== 'diger' &&
        PARTY_MAP[pid] &&
        activeSet.has(pid) &&
        !njlPartnerSet.has(pid) &&
        arr.indexOf(pid) === idx
    );
    if (validMem.length === 0 && ((rbm.members || []).length > 0 || (rbm.regions || []).length > 0)) {
      continue;
    }

    const oldRegions = Array.isArray(rbm.regions) ? rbm.regions : [];
    const nextRegions = [];
    const nextPer = {};
    for (const rid of oldRegions) {
      if (validMem.some((pid) => usedPartyRegionPairs.has(`${rid}::${pid}`))) continue;
      const oldCfg = (rbm.perRegion && rbm.perRegion[rid]) || {};
      const rMain = validMem.includes(oldCfg.mainPartyId) ? oldCfg.mainPartyId : validMem[0] || '';
      nextRegions.push(rid);
      nextPer[rid] = { mainPartyId: rMain };
      for (const pid of validMem) usedPartyRegionPairs.add(`${rid}::${pid}`);
    }
    if (oldRegions.length > 0 && nextRegions.length === 0) continue;
    cleanRbm.push({
      ...rbm,
      members: validMem,
      regions: nextRegions,
      perRegion: nextPer,
    });
  }
  state.regionalBaseMerges = cleanRbm;

  // Ulusal Ortak Liste aktif ortaklarının hedef oyları her zaman 0 tutulur (ana partiye entegredir)
  for (const pid of njlPartnerSet) {
    state.targetVotes[pid] = 0;
  }
}

function hasRegionalPartyConflict(partyId, regionId, ignoreListId = null) {
  if (!partyId || !regionId) return false;
  for (const rj of state.regionalJointLists || []) {
    if (!rj || rj.id === ignoreListId) continue;
    if ((rj.regions || []).includes(regionId) && (rj.members || []).includes(partyId)) return true;
  }
  for (const rbm of state.regionalBaseMerges || []) {
    if (!rbm || rbm.id === ignoreListId) continue;
    if ((rbm.regions || []).includes(regionId) && (rbm.members || []).includes(partyId)) return true;
  }
  return false;
}

function addRegionalBaseMerge() {
  if (!Array.isArray(state.regionalBaseMerges)) state.regionalBaseMerges = [];
  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
  );
  const eligCount = getActiveParties().filter((p) => p.id !== 'diger' && !njlPartners.has(p.id)).length;
  if (eligCount < 2) {
    showToast('Bölgesel taban birleştirme için en az 2 müsait aktif parti olmalıdır.');
    return;
  }
  const seq = state.nextRegionalBaseMergeSeq || 1;
  state.nextRegionalBaseMergeSeq = seq + 1;
  state.regionalBaseMerges.push({
    id: `rbm_${seq}_${Date.now()}`,
    name: `Bölgesel Taban ${seq}`,
    members: [],
    regions: [],
    perRegion: {},
  });
  recomputeAndRender();
}

function toggleRegionalBaseMergeMember(listId, pid) {
  const rbm = (state.regionalBaseMerges || []).find((l) => l.id === listId);
  if (!rbm || !PARTY_MAP[pid] || pid === 'diger' || !isPartyActive(pid)) return;
  const idx = (rbm.members || []).indexOf(pid);
  if (idx >= 0) {
    rbm.members.splice(idx, 1);
  } else {
    const njlPartners = new Set(
      Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
    );
    if (njlPartners.has(pid)) {
      showToast('Ulusal ortak listedeki ortak partiler bölgesel taban birleştirmeye eklenemez.');
      return;
    }
    for (const rid of rbm.regions || []) {
      if (hasRegionalPartyConflict(pid, rid, rbm.id)) {
        showToast('Bu parti seçili bölgelerden birinde zaten başka bir bölgesel birleştirmede veya ortak listede kullanılıyor.');
        return;
      }
    }
    rbm.members.push(pid);
  }
  sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function addRegionalBaseMergeRegion(listId, regionId) {
  const rbm = (state.regionalBaseMerges || []).find((l) => l.id === listId);
  if (!rbm || !regionId) return;
  if (!Array.isArray(rbm.regions)) rbm.regions = [];
  if (rbm.regions.includes(regionId)) return;
  for (const m of rbm.members || []) {
    if (hasRegionalPartyConflict(m, regionId, rbm.id)) {
      showToast('Seçili partilerden biri bu bölgede zaten başka bir bölgesel birleştirmede veya ortak listede kullanılıyor.');
      return;
    }
  }
  const mainPid = rbm.members[0] || '';
  rbm.regions.push(regionId);
  if (!rbm.perRegion || typeof rbm.perRegion !== 'object') rbm.perRegion = {};
  rbm.perRegion[regionId] = { mainPartyId: mainPid };
  recomputeAndRender();
}

function removeRegionalBaseMergeRegion(listId, regionId) {
  const rbm = (state.regionalBaseMerges || []).find((l) => l.id === listId);
  if (!rbm) return;
  rbm.regions = (rbm.regions || []).filter((r) => r !== regionId);
  if (rbm.perRegion) delete rbm.perRegion[regionId];
  recomputeAndRender();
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
  const { byParty, multiAlliances } = getActiveAllianceRegistry();
  if (multiAlliances.length === 0) {
    showToast('Ortak liste için önce en az 2 aktif partili bir ittifak kurun.');
    return;
  }
  const usedMains = new Set(state.nationalJointLists.map((l) => l.mainPartyId));
  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
  );
  const eligibleMains = getActiveParties().filter(
    (p) => p.id !== 'diger' && byParty[p.id] && byParty[p.id].members.length >= 2 && !njlPartners.has(p.id)
  );
  const mainP = eligibleMains.find((p) => !usedMains.has(p.id)) || eligibleMains[0];
  if (!mainP) {
    showToast('Ortak liste için en az 2 aktif partili bir ittifak kurun.');
    return;
  }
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
  const { byParty } = getActiveAllianceRegistry();
  const newAll = byParty[newMainPid];
  if (!newAll || newAll.members.length < 2) {
    showToast('Ana parti en az 2 aktif partili bir ittifakta olmalıdır.');
    return;
  }
  const oldMainPid = list.mainPartyId;
  for (const o of state.nationalJointLists || []) {
    if (o.id !== listId && (o.members || []).some((m) => m.partyId === newMainPid)) {
      restoreNationalJointPartnerVotes(o.mainPartyId, newMainPid);
      o.members = (o.members || []).filter((m) => m.partyId !== newMainPid);
    }
  }
  const sameAlliance = oldMainPid && byParty[oldMainPid]?.id === newAll.id;
  if (!sameAlliance) {
    if (oldMainPid && isPartyActive(oldMainPid)) {
      for (const m of list.members || []) {
        if (m && m.partyId && m.partyId !== oldMainPid) {
          restoreNationalJointPartnerVotes(oldMainPid, m.partyId);
        }
      }
    }
    list.mainPartyId = newMainPid;
    list.members = [{ partyId: newMainPid, quota: 600 }];
  } else {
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
    restoreNationalJointPartnerVotes(list.mainPartyId, pid);
  } else {
    const { byParty } = getActiveAllianceRegistry();
    const mainAll = byParty[list.mainPartyId];
    const memberAll = byParty[pid];
    if (!mainAll || mainAll.members.length < 2 || !memberAll || memberAll.id !== mainAll.id) {
      showToast('Ortak listeye yalnızca aynı ittifaktaki partiler eklenebilir.');
      return;
    }
    for (const o of state.nationalJointLists || []) {
      if (o.id !== listId && (o.members || []).some((m) => m.partyId === pid)) {
        restoreNationalJointPartnerVotes(o.mainPartyId, pid);
        o.members = (o.members || []).filter((m) => m.partyId !== pid);
      }
    }
    const basePct = getJointListPartyDefaultBase(pid);
    const defaultQuota = Math.max(5, Math.min(300, Math.round((basePct || 1) * 6)));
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
      if (!pid || pid === mainPid) continue;
      restoreNationalJointPartnerVotes(mainPid, pid);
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
  const { multiAlliances } = getActiveAllianceRegistry();
  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
  );
  const hasEligibleAll = multiAlliances.some((a) => a.members.filter((m) => !njlPartners.has(m)).length >= 2);
  if (!hasEligibleAll) {
    showToast('Bölgesel ortak liste için aynı ittifakta en az 2 müsait aktif parti olmalıdır.');
    return;
  }
  const seq = state.nextRegionalJointListSeq || 1;
  state.nextRegionalJointListSeq = seq + 1;
  state.regionalJointLists.push({
    id: `rjl_${seq}_${Date.now()}`,
    name: `Bölgesel Liste ${seq}`,
    allianceId: null,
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
    if (rj.members.length === 0) rj.allianceId = null;
  } else {
    const { byParty, multiById } = getActiveAllianceRegistry();
    const njlPartners = new Set(
      Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
    );
    if (njlPartners.has(pid)) {
      showToast('Ulusal ortak listedeki ortak partiler bölgesel listeye eklenemez.');
      return;
    }
    const pAll = byParty[pid];
    if (!pAll || !multiById[pAll.id]) {
      showToast('Ortak liste için parti en az 2 aktif partili bir ittifakta olmalıdır.');
      return;
    }
    const currentAllId =
      rj.members.length > 0 ? (rj.allianceId && multiById[rj.allianceId] ? rj.allianceId : byParty[rj.members[0]]?.id) : null;
    if (currentAllId && pAll.id !== currentAllId) {
      showToast('Ortak listeye yalnızca aynı ittifaktaki partiler eklenebilir.');
      return;
    }
    for (const rid of rj.regions || []) {
      if (hasRegionalPartyConflict(pid, rid, rj.id)) {
        showToast('Bu parti seçili bölgelerden birinde zaten bölgesel taban birleştirmede kullanılıyor.');
        return;
      }
    }
    rj.allianceId = pAll.id;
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
  for (const m of rj.members || []) {
    if (hasRegionalPartyConflict(m, regionId, rj.id)) {
      showToast('Seçili partilerden biri bu bölgede zaten bölgesel taban birleştirmede kullanılıyor.');
      return;
    }
  }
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
  if (mode !== 'winner' && mode !== 'candidate' && mode !== 'turnout' && mode !== 'region') return;
  if (mode === 'region') {
    state.mapLevel = 'region';
    state.presMapMode = 'winner';
    state.zoomedProvinceId = null;
    state.selectedDistrictId = null;
    state.selectedRegionId = null;
    state.mapRegionFocus = 'all';
    state.regionSideView = false;
    if (typeof mapRuntime !== 'undefined' && mapRuntime.svg && mapRuntime.zoomBehavior) {
      mapRuntime.svg.transition().duration(260).call(mapRuntime.zoomBehavior.transform, d3.zoomIdentity);
    }
  } else {
    state.presMapMode = mode;
  }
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
    state.customParties = [];
    state.nextCustomPartySeq = 1;
    if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
    state.activePartyIds = [...DEFAULT_ACTIVE_PARTY_IDS];
    state.targetVotes = { ...PRESETS.base2023 };
    state.digerManual = false;
    state.seatSystem = 'dhondt';
    state.thresholdEnabled = true;
    state.thresholdPct = 7;
    state.turnoutParty = Object.fromEntries([...TURNOUT_PARTY_IDS, 'diger'].map((id) => [id, 100]));
    state.turnoutNonVoters = 0;
    state.uncertaintyNational = 0;
    state.uncertaintyProvince = 0;
    state.uncertaintyDistrict = 0;
    state.ipfEnabled = true;
    state.mcUncertaintyNational = 0;
    state.mcUncertaintyProvince = 0;
    state.mcUncertaintyDistrict = 0;
    state.mcIpfEnabled = true;
    state.alliances = [];
    state.allianceMode = 'thresholdOnly';
    state.mapWinnerStyle = 'default';
    state.mapAllianceStyle = 'default';
    state.presMapWinnerStyle = 'default';
    state.mapIntensityScale = { mode: 'auto', min: null, max: null, curve: 'soft' };
    state.presMapIntensityScale = { mode: 'auto', min: null, max: null, curve: 'soft' };
    state.nextAllianceSeq = 1;
    state.baseMerges = {};
    state.baseMergeUiTab = 'national';
    state.regionalBaseMerges = [];
    state.nextRegionalBaseMergeSeq = 1;
    state.nationalJointLists = [];
    state.nextNationalJointListSeq = 1;
    state.regionalJointLists = [];
    state.nextRegionalJointListSeq = 1;
    state.jointListUiTab = 'national';
    state.jointListSeatView = 'separate';
    state.parliamentDiagramOrderMode = 'seats';
    state.parliamentDiagramPartyOrder = [];
    state.voteLayers = [
      { id: 'vl_1', name: 'Katman 1', weight: 100, swingSharpRatio: 50, swingSharpRatioGroups: 50, swingSharpRatioClusters: 50, swingSharpRatioSections: 50, groups: [], clusters: [] },
    ];
    state.nextVoteLayerSeq = 2;
    state.nextVoteGroupSeq = 1;
    state.simSwingRules = [];
    state.simDemoTierOverrides = {};
    state.nextSimSwingRuleSeq = 1;
    state.simSwingPartyId = 'chp';
    state.simRegionSwings = typeof createDefaultRegionSwings === 'function' ? createDefaultRegionSwings() : {};
    state.simDemoSwings = typeof createDefaultDemoSwings === 'function' ? createDefaultDemoSwings() : { metropol: 0, sehir: 0, kucukSehir: 0, karma: 0, kirsal: 0 };
    state.simBattlePartyFilter = 'all';
    state.simBattleRegionFilter = 'all';
    state.simBattleCloseOnly = false;
    state.simBattleSearch = '';
    state.simBattleExpandedUnitId = null;
    state.simBattleShowAll = false;
    if (typeof clonePresidentialPreset === 'function') {
      const p23 = clonePresidentialPreset('preset2023');
      state.presCandidates = p23.candidates;
      state.presTransfers = p23.transfers;
      state.nextPresCandSeq = p23.nextCandSeq;
      state.presRunoffShares = {};
      state.presRunoffNone = {};
      state.presNonVoterTransfers = { __none: 100 };
    }
    const pc = document.getElementById('partyControlsList');
    if (pc) pc.removeAttribute('data-active-parties-key');
    const sc = document.getElementById('simSwingControlsContainer');
    if (sc) sc.removeAttribute('data-swing-controls-built');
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
    const namedOthers = PARTIES
      .filter((p) => p.id !== 'diger' && activeSet.has(p.id) && !njlPartnerMap[p.id])
      .reduce((acc, p) => acc + Math.max(0, Number(nextTargets[p.id]) || 0), 0);
    nextTargets.diger = Number(Math.max(0, 100 - namedOthers).toFixed(2));
    state.targetVotes = nextTargets;
  }
  recomputeAndRender();
}

/**
 * Diğer = 100 − (Diğer ve Ulusal Ortak Liste ortakları dışındaki aktif partilerin toplamı).
 * state.digerManual açıkken elle girilen değeri korur; toplam 100'ü aşarsa otomatik modda Diğer 0 olur.
 */
function syncDigerRemainder() {
  if (state.digerManual) return;
  const njlPartnerMap =
    typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
  const others = getActiveParties()
    .filter((p) => p.id !== 'diger' && !njlPartnerMap[p.id])
    .reduce((acc, p) => acc + Math.max(0, Number(state.targetVotes[p.id]) || 0), 0);
  state.targetVotes.diger = Number(Math.max(0, 100 - others).toFixed(2));
}

function toggleDigerManualMode() {
  const nextManual = !state.digerManual;
  if (nextManual) {
    state.digerManual = true;
    updatePartyControlsUI();
    if (state.appView === 'monteCarlo' && typeof renderMonteCarloView === 'function') {
      renderMonteCarloView();
    }
    const digerInput = document.querySelector('[data-party-num="diger"]');
    if (digerInput) {
      digerInput.focus();
      digerInput.select();
    }
    return;
  }
  const prevDiger = Number(state.targetVotes.diger) || 0;
  state.digerManual = false;
  syncDigerRemainder();
  const newDiger = Number(state.targetVotes.diger) || 0;
  if (Math.abs(newDiger - prevDiger) > 1e-6) {
    markSimDirty();
  } else {
    updatePartyControlsUI();
    if (state.appView === 'monteCarlo' && typeof renderMonteCarloView === 'function') {
      renderMonteCarloView();
    }
  }
}

/*************************************************************************
 * SİMÜLE ET: Sonucu değiştiren her ayar yalnızca girişleri günceller ve sonucu
 * "güncel değil" olarak işaretler; hesaplama yalnızca Simüle Et ile yapılır.
 *************************************************************************/
// Sonucu etkileyen ayarlar: gösterilen sonuçlar, hesaplandıkları andaki bu ayarlarla çizilir
const SIM_STATE_KEYS = [
  'targetVotes', 'activePartyIds', 'customParties', 'baseMerges', 'regionalBaseMerges', 'nationalJointLists', 'regionalJointLists',
  'seatSystem', 'thresholdEnabled', 'thresholdPct',
  'turnoutParty', 'turnoutNonVoters', 'alliances', 'allianceMode', 'voteLayers',
  'uncertaintyNational', 'uncertaintyProvince', 'uncertaintyDistrict',
  'ipfEnabled', 'simSeed', 'drawCount', 'presCandidates', 'presTransfers', 'presRunoffShares', 'presRunoffNone', 'presNonVoterTransfers',
  'simSwingRules', 'simDemoTierOverrides', 'simSwingPartyId', 'simRegionSwings', 'simDemoSwings',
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

function updateSimStatusUI(opts = null) {
  const skipSwingRebuild = Boolean(opts?.skipSwingRebuild);
  const pending = !state.simHasRun;
  const stale = state.simHasRun && state.simDirty;
  document.body.classList.toggle('sim-pending', pending);
  document.body.classList.toggle('sim-stale', stale);
  const banner = document.getElementById('simStatusBanner');
  const text = document.getElementById('simStatusText');
  if (banner && text) {
    if (pending) {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-[14px] border border-emerald-200/90 bg-emerald-50/75 text-emerald-950 text-xs font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.03)]';
      text.innerHTML = "Henüz sonuç yok. Ayarlarını yapıp parti listesinin altındaki <strong>▶ Simüle Et</strong>'e bas.";
    } else if (stale) {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-[14px] border border-amber-300/90 bg-amber-50/85 text-amber-950 text-xs font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.03)]';
      text.innerHTML = "⚠️ Ayarlar değişti; gösterilen sonuçlar <strong>güncel değil</strong>. Yeni sonuç için parti listesinin altındaki <strong>▶ Simüle Et</strong>'e bas.";
    } else {
      banner.className = 'flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-[14px] border border-slate-200/90 bg-white text-slate-600 text-xs font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.03)]';
      text.innerHTML = '✓ Sonuçlar güncel ayarlarla hesaplandı.';
    }
  }
  document.querySelectorAll('[data-run-sim]').forEach((btn) => {
    btn.classList.toggle('sim-run-attention', pending || stale);
  });
  document.querySelectorAll('[data-mobile-dirty-dot]').forEach((dot) => {
    dot.classList.toggle('hidden', !pending && !stale);
    dot.classList.toggle('bg-emerald-500', pending);
    dot.classList.toggle('bg-amber-500', !pending);
  });
  if (typeof syncSeatSystemUI === 'function') {
    syncSeatSystemUI();
  }
  if (pending) {
    if (!skipSwingRebuild && state.simSwingStudioOpen && typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
    if (!skipSwingRebuild && state.simSeatBattlesOpen !== false && typeof renderSimSeatBattles === 'function') renderSimSeatBattles();
  } else {
    if (typeof renderSimSwingStudioShell === 'function') {
      renderSimSwingStudioShell(skipSwingRebuild ? { skipTierStrip: true } : undefined);
    }
    if (!skipSwingRebuild && typeof renderSimSeatBattlesShell === 'function') renderSimSeatBattlesShell();
  }
}

const appViewScrollY = {
  simulation: 0,
  modelSettings: 0,
  monteCarlo: 0,
  electionNight: 0,
};

/**
 * Dörtlü ekran geçişi: 'simulation' | 'modelSettings' | 'monteCarlo' | 'electionNight'
 */
function setAppView(viewName) {
  const prevMode = state.appView || 'simulation';
  const mode =
    viewName === 'modelSettings' ||
    viewName === 'monteCarlo' ||
    viewName === 'electionNight'
      ? viewName
      : 'simulation';
  const changed = prevMode !== mode;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;
  if (changed && typeof window !== 'undefined' && typeof window.scrollY === 'number') {
    appViewScrollY[prevMode] = window.scrollY;
    if (isMobile && prevMode === 'simulation') {
      const activePane = state.mobileSimPane === 'controls' ? 'controls' : 'results';
      mobilePaneScrollY[activePane] = window.scrollY;
    }
  }
  if (prevMode === 'electionNight' && mode !== 'electionNight' && typeof onLeaveElectionNightView === 'function') {
    onLeaveElectionNightView();
  }
  state.appView = mode;
  state.modelSettingsOpen = mode === 'modelSettings';
  document.documentElement.dataset.appView = mode;

  const simView = document.getElementById('simulationView');
  const modelView = document.getElementById('modelSettingsView');
  const mcView = document.getElementById('monteCarloView');
  const enView = document.getElementById('electionNightView');
  if (simView) simView.classList.toggle('hidden', mode !== 'simulation');
  if (modelView) modelView.classList.toggle('hidden', mode !== 'modelSettings');
  if (mcView) mcView.classList.toggle('hidden', mode !== 'monteCarlo');
  if (enView) enView.classList.toggle('hidden', mode !== 'electionNight');

  const ON = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold text-white transition';
  const OFF = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold border transition';

  const simBtn = document.getElementById('simulationViewBtn');
  if (simBtn) {
    const active = mode === 'simulation';
    simBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    simBtn.className = active
      ? `${ON} bg-slate-900 hover:bg-slate-800 border border-slate-900 shadow-xs`
      : `${OFF} bg-white hover:bg-slate-50 text-slate-800 border-slate-200/90`;
  }

  const modelBtn = document.getElementById('modelSettingsBtn');
  if (modelBtn) {
    const active = mode === 'modelSettings';
    modelBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    modelBtn.className = active
      ? `${ON} bg-teal-700 hover:bg-teal-800 border border-teal-700 shadow-xs`
      : `${OFF} bg-white hover:bg-slate-50 text-teal-900 border-slate-200/90`;
  }

  const mcBtn = document.getElementById('monteCarloViewBtn');
  if (mcBtn) {
    const active = mode === 'monteCarlo';
    mcBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    mcBtn.className = active
      ? `${ON} bg-indigo-700 hover:bg-indigo-800 border border-indigo-700 shadow-xs`
      : `${OFF} bg-white hover:bg-indigo-50 text-indigo-900 border-slate-200/90`;
  }

  const enBtn = document.getElementById('electionNightViewBtn');
  if (enBtn) {
    const active = mode === 'electionNight';
    enBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    enBtn.className = active
      ? `${ON} bg-rose-700 hover:bg-rose-800 border border-rose-700 shadow-xs`
      : `${OFF} bg-white hover:bg-rose-50 text-rose-800 border-slate-200/90`;
  }

  if (mode === 'monteCarlo' && typeof renderMonteCarloView === 'function') {
    if (typeof syncDigerRemainder === 'function') syncDigerRemainder();
    renderMonteCarloView();
  } else if (mode === 'electionNight' && typeof onEnterElectionNightView === 'function') {
    if (typeof syncDigerRemainder === 'function') syncDigerRemainder();
    onEnterElectionNightView();
  }

  if (changed && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    const activePane = state.mobileSimPane === 'controls' ? 'controls' : 'results';
    const targetScrollY =
      isMobile && mode === 'simulation'
        ? (mobilePaneScrollY[activePane] ?? appViewScrollY.simulation ?? 0)
        : (appViewScrollY[mode] || 0);
    window.scrollTo({ top: targetScrollY, behavior: 'auto' });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (state.appView !== mode) return;
        if (Math.abs((window.scrollY || 0) - targetScrollY) > 2) {
          window.scrollTo({ top: targetScrollY, behavior: 'auto' });
        }
      });
    }
  }
}

function setModelSettingsView(open) {
  setAppView(open ? 'modelSettings' : 'simulation');
}

let mobilePaneLeaveTimer = null;
let mobilePaneEnterTimer = null;
let mobilePaneEnterRaf = null;
let mobilePaneTransitionSeq = 0;
const mobilePaneScrollY = { results: 0, controls: 0 };

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function clearMobilePaneTransitionTimers() {
  if (mobilePaneLeaveTimer) {
    clearTimeout(mobilePaneLeaveTimer);
    mobilePaneLeaveTimer = null;
  }
  if (mobilePaneEnterTimer) {
    clearTimeout(mobilePaneEnterTimer);
    mobilePaneEnterTimer = null;
  }
  if (mobilePaneEnterRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(mobilePaneEnterRaf);
    mobilePaneEnterRaf = null;
  }
}

function syncMobilePaneButtons(next) {
  document.querySelectorAll('[data-mobile-pane-switch]').forEach((btn) => {
    const active = btn.getAttribute('data-mobile-pane-switch') === next;
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function setMobileSimPane(pane = 'results', opts = {}) {
  const next = pane === 'controls' ? 'controls' : 'results';
  const prev = state.mobileSimPane === 'controls' ? 'controls' : 'results';
  const { animate = false, scrollBehavior = 'preserve' } = opts || {};
  const root = document.documentElement;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;
  const changed = next !== prev;

  const visiblePane = root.dataset.mobileSimPane === 'controls' ? 'controls' : 'results';
  if (isMobile && !mobilePaneLeaveTimer && visiblePane === prev && changed && typeof window.scrollY === 'number') {
    mobilePaneScrollY[visiblePane] = window.scrollY;
  }

  state.mobileSimPane = next;
  root.dataset.mobileTabActive = next;
  syncMobilePaneButtons(next);

  const shouldAnimate = Boolean(animate && changed && isMobile && !prefersReducedMotion());
  const seq = ++mobilePaneTransitionSeq;
  clearMobilePaneTransitionTimers();

  const targetScrollY =
    scrollBehavior === 'top'
      ? 0
      : scrollBehavior === 'preserve'
        ? (mobilePaneScrollY[next] || 0)
        : null;

  if (!shouldAnimate) {
    delete root.dataset.mobilePaneLeaving;
    delete root.dataset.mobilePaneEntering;
    root.dataset.mobileSimPane = next;
    if (isMobile && targetScrollY !== null && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: targetScrollY, behavior: 'auto' });
    }
    return;
  }

  // Çıkış animasyonu sırasında kullanıcı hâlâ görünür olan sekmeye dönerse doğrudan geri getir
  if (visiblePane === next) {
    delete root.dataset.mobilePaneLeaving;
    mobilePaneEnterRaf = requestAnimationFrame(() => {
      if (seq !== mobilePaneTransitionSeq) return;
      mobilePaneEnterRaf = null;
      root.dataset.mobilePaneEntering = next === 'controls' ? 'from-right' : 'from-left';
      mobilePaneEnterTimer = setTimeout(() => {
        if (seq !== mobilePaneTransitionSeq) return;
        mobilePaneEnterTimer = null;
        delete root.dataset.mobilePaneEntering;
      }, 270);
    });
    return;
  }

  delete root.dataset.mobilePaneEntering;
  root.dataset.mobilePaneLeaving = next === 'controls' ? 'to-controls' : 'to-results';

  mobilePaneLeaveTimer = setTimeout(() => {
    if (seq !== mobilePaneTransitionSeq) return;
    mobilePaneLeaveTimer = null;
    delete root.dataset.mobilePaneLeaving;
    root.dataset.mobileSimPane = next;

    if (targetScrollY !== null && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: targetScrollY, behavior: 'auto' });
    }

    mobilePaneEnterRaf = requestAnimationFrame(() => {
      if (seq !== mobilePaneTransitionSeq) return;
      mobilePaneEnterRaf = null;
      root.dataset.mobilePaneEntering = next === 'controls' ? 'from-right' : 'from-left';
      mobilePaneEnterTimer = setTimeout(() => {
        if (seq !== mobilePaneTransitionSeq) return;
        mobilePaneEnterTimer = null;
        delete root.dataset.mobilePaneEntering;
      }, 270);
    });
  }, 105);
}

/** Sonuç yokken haritayı veri göstermeden çiz (iller gri, ilçe katmanları gizli). */
function paintEmptyMap() {
  if (typeof mapRuntime === 'undefined' || !mapRuntime.initialized) return;
  if (typeof invalidateMainMapAttrCache === 'function') invalidateMainMapAttrCache();
  if (mapRuntime.regionsMergedG) mapRuntime.regionsMergedG.style('display', 'none');
  if (mapRuntime.provincesG) mapRuntime.provincesG.style('display', null);
  mapRuntime.provincesG.selectAll('path.province-path').attr('fill', '#e2e8f0').attr('fill-opacity', 1);
  // Yalnızca updateMapVisuals'ın kendisinin yeniden açtığı katmanlar gizlenir
  for (const g of ['focusedDistrictsG', 'focusedDistrictLabelsG']) {
    if (mapRuntime[g]) mapRuntime[g].style('display', 'none');
  }
  const badge = document.getElementById('mapStatusBadge');
  if (badge) badge.textContent = "Sonuç yok · Simüle Et'e bas";
}

/** Sonucu değiştiren bir ayar değişti: girişleri güncelle, sonucu güncel değil olarak işaretle. */
function markSimDirty(activeInputPartyId = null, opts = null) {
  syncDigerRemainder();
  state.simDirty = true;
  if (!opts || !opts.skipPartyControls) {
    updatePartyControlsUI(activeInputPartyId);
  }
  if ((!opts || !opts.skipSwingRebuild) && state.simSwingStudioOpen) {
    if (typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
  }
  if (typeof renderDiagramOrderSidebar === 'function') renderDiagramOrderSidebar(state.sim);
  updateSimStatusUI(opts);
  if (state.appView === 'monteCarlo' && typeof renderMonteCarloView === 'function') {
    renderMonteCarloView();
  }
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
  if (typeof window.triggerSeatCountUp === 'function') window.triggerSeatCountUp();
  computeAndRenderResults();
  updateSimStatusUI();
  if (typeof window !== 'undefined' && window.innerWidth < 1024 && state.mobileSimPane === 'controls') {
    setMobileSimPane('results', { animate: true, scrollBehavior: 'top' });
  }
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
  if (typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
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

  // Koyu / Açık Tema geçişi (localStorage ile kalıcı, 2023'e Sıfırla'dan etkilenmez)
  const THEME_STORAGE_KEY = 'ts_theme';
  let themeTransitionTimer = null;
  const syncThemeToggleBtn = (isDark) => {
    const btn = document.getElementById('themeToggleBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    btn.setAttribute('aria-label', isDark ? 'Açık temaya geç' : 'Koyu temaya geç');
    btn.setAttribute('title', isDark ? 'Açık temaya geç' : 'Koyu temaya geç');
  };
  const applyTheme = (theme, persist = false) => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    root.classList.add('dark-transition');
    if (themeTransitionTimer) clearTimeout(themeTransitionTimer);
    root.classList.toggle('dark', isDark);
    syncThemeToggleBtn(isDark);
    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
      } catch (e) {}
    }
    themeTransitionTimer = setTimeout(() => {
      root.classList.remove('dark-transition');
      themeTransitionTimer = null;
    }, 220);
  };
  syncThemeToggleBtn(document.documentElement.classList.contains('dark'));
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
      applyTheme(next, true);
    });
  }
  if (window.matchMedia) {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsTheme = (ev) => {
      try {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === 'dark' || saved === 'light') return;
      } catch (e) {}
      applyTheme(ev.matches ? 'dark' : 'light', false);
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleOsTheme);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleOsTheme);
    }
  }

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
  document.getElementById('openMcWithSimUncertaintyBtn')?.addEventListener('click', () => {
    state.mcUncertaintyNational = Math.max(0, Math.min(100, Number(state.uncertaintyNational) || 0));
    state.mcUncertaintyProvince = Math.max(0, Math.min(100, Number(state.uncertaintyProvince) || 0));
    state.mcUncertaintyDistrict = Math.max(0, Math.min(100, Number(state.uncertaintyDistrict) || 0));
    state.mcIpfEnabled = Boolean(state.ipfEnabled);
    setAppView('monteCarlo');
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
  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', () => {
      const isRegMode = state.mapLevel === 'region';
      if (isRegMode && state.mapRegionFocus && state.mapRegionFocus !== 'all') {
        resetMainGeoRegionFocus();
      } else {
        resetMainMapZoom(true);
      }
    });
  }
  if (exitProvZoomBtn) {
    exitProvZoomBtn.addEventListener('click', () => {
      if (state.zoomedProvinceId !== null || state.selectedProvinceId !== null) {
        resetMainMapZoom(true);
      } else if (state.mapRegionFocus && state.mapRegionFocus !== 'all') {
        resetMainGeoRegionFocus();
      }
    });
  }
  if (focusSelProvBtn) {
    focusSelProvBtn.addEventListener('click', () => {
      if (!state.selectedProvinceId) return;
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

  // Harita yan paneli: İl Geneli'ne / Bölge'ye / Tüm Türkiye'ye dön
  const sideBackBtn = document.getElementById('sidePanelBackToProvinceBtn');
  if (sideBackBtn) {
    sideBackBtn.addEventListener('click', () => {
      const isRegMode = state.mapLevel === 'region';
      if (state.regionSideView) {
        resetMainGeoRegionFocus();
      } else if (state.selectedDistrictId || state.selectedRegionId) {
        clearDistrictAndRegionSelection();
      } else if (isRegMode && state.mapRegionFocus && state.mapRegionFocus !== 'all') {
        if (state.zoomedProvinceId) {
          resetMainMapZoom(true);
        } else {
          selectMainGeoRegion(state.mapRegionFocus, true);
        }
      } else if (state.selectedProvinceId !== null) {
        resetMainMapZoom(true);
      }
    });
  }
  const sideFooterEl = document.getElementById('sidePanelFooter');
  if (sideFooterEl) {
    sideFooterEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-side-reg-prov]');
      if (!btn) return;
      const pid = Number(btn.getAttribute('data-side-reg-prov'));
      if (pid) selectProvince(pid, null, true);
    });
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
    sanitizeBaseMergesAndJointLists();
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

  // Taban Birleştirme (Ulusal & Bölgesel) olayları
  document.querySelectorAll('.bm-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.baseMergeUiTab = btn.getAttribute('data-bm-tab') === 'regional' ? 'regional' : 'national';
      if (typeof renderBaseMergesUI === 'function') renderBaseMergesUI();
    });
  });
  document.getElementById('addBaseMergeBtn')?.addEventListener('click', () => {
    const srcSel = document.getElementById('baseMergeSourceSelect');
    const tgtSel = document.getElementById('baseMergeTargetSelect');
    addBaseMerge(srcSel?.value || '', tgtSel?.value || '');
  });
  document.getElementById('addRegionalBaseMergeBtn')?.addEventListener('click', () => {
    addRegionalBaseMerge();
  });
  document.getElementById('clearBaseMergesBtn')?.addEventListener('click', () => {
    if (state.baseMergeUiTab === 'regional') state.regionalBaseMerges = [];
    else state.baseMerges = {};
    recomputeAndRender();
  });
  document.getElementById('baseMergeListContainer')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bm-remove]');
    if (btn) removeBaseMerge(btn.getAttribute('data-bm-remove'));
  });

  const rbmContainer = document.getElementById('regionalBaseMergeListContainer');
  if (rbmContainer) {
    rbmContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rbm-delete],[data-rbm-toggle-member],[data-rbm-remove-region]');
      if (!btn) return;
      if (btn.hasAttribute('data-rbm-delete')) {
        const rid = btn.getAttribute('data-rbm-delete');
        state.regionalBaseMerges = (state.regionalBaseMerges || []).filter((l) => l.id !== rid);
        recomputeAndRender();
      } else if (btn.hasAttribute('data-rbm-toggle-member')) {
        toggleRegionalBaseMergeMember(btn.getAttribute('data-rbm-toggle-member'), btn.getAttribute('data-party-id'));
      } else if (btn.hasAttribute('data-rbm-remove-region')) {
        removeRegionalBaseMergeRegion(btn.getAttribute('data-rbm-remove-region'), btn.getAttribute('data-region-id'));
      }
    });

    rbmContainer.addEventListener('change', (e) => {
      const el = e.target;
      if (el.matches('[data-rbm-rename]')) {
        const rbm = (state.regionalBaseMerges || []).find((l) => l.id === el.getAttribute('data-rbm-rename'));
        if (rbm) {
          rbm.name = el.value.trim() || rbm.name;
          recomputeAndRender();
        }
      } else if (el.matches('[data-rbm-add-region]')) {
        if (el.value) addRegionalBaseMergeRegion(el.getAttribute('data-rbm-add-region'), el.value);
      } else if (el.matches('[data-rbm-reg-main]')) {
        const rbm = (state.regionalBaseMerges || []).find((l) => l.id === el.getAttribute('data-rbm-reg-main'));
        const rid = el.getAttribute('data-region-id');
        if (rbm && rbm.perRegion && rbm.perRegion[rid]) {
          rbm.perRegion[rid].mainPartyId = el.value;
          recomputeAndRender();
        }
      }
    });

    rbmContainer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-rbm-rename]')) {
        e.preventDefault();
        e.target.blur();
      }
    });
  }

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
      const nextMode = btn.getAttribute('data-map-mode');
      if (nextMode === 'region') {
        setMapLevel('region');
        return;
      }
      if (nextMode !== 'parliament') {
        state.lastExportMapMode = nextMode;
      }
      state.mapMode = nextMode;
      renderSummaryCards();
      updateMapVisuals();
      renderProvinceDetail();
    });
  });

  document.querySelectorAll('.winner-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-winner-style');
      if (nextStyle !== 'default' && nextStyle !== 'solid' && nextStyle !== 'intensity') return;
      if (state.mapMode === 'alliance') {
        state.mapAllianceStyle = nextStyle;
        if (state.mapAllianceFocusId && state.mapAllianceFocusId !== 'all') {
          state.mapAllianceFocusId = 'all';
        }
      } else {
        state.mapMode = 'winner';
        state.mapWinnerStyle = nextStyle;
      }
      renderSummaryCards();
      updateMapVisuals();
      renderProvinceDetail();
    });
  });

  // Ana harita (TBMM & CB) yoğunluk skalası düzenleyici
  const getActiveMainScaleCfg = () => {
    const isPres = state.electionView === 'presidential';
    const key = isPres ? 'presMapIntensityScale' : 'mapIntensityScale';
    if (!state[key] || typeof state[key] !== 'object') {
      state[key] = { mode: 'auto', min: null, max: null, curve: 'soft' };
    }
    return state[key];
  };
  const refreshMainMapScaleUI = () => {
    updateMapVisuals();
    if (state.electionView === 'presidential') {
      if (typeof renderMainMapPresLegend === 'function') renderMainMapPresLegend();
      return;
    }
    if (state.mapMode === 'winner' && typeof renderMainMapWinnerLegend === 'function') {
      renderMainMapWinnerLegend();
    } else if (state.mapMode === 'party' && typeof renderMainMapPartyLegend === 'function') {
      renderMainMapPartyLegend();
    } else if (state.mapMode === 'alliance' && typeof renderMainMapAllianceLegend === 'function') {
      renderMainMapAllianceLegend();
    }
  };
  document.querySelectorAll('.map-scale-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-map-scale-mode');
      if (nextMode !== 'auto' && nextMode !== 'custom') return;
      const cfg = getActiveMainScaleCfg();
      cfg.mode = nextMode;
      if (nextMode === 'custom') {
        const minIn = document.getElementById('mapScaleMinInput');
        const maxIn = document.getElementById('mapScaleMaxInput');
        const mn = minIn && minIn.value !== '' ? Number(minIn.value) : null;
        const mx = maxIn && maxIn.value !== '' ? Number(maxIn.value) : null;
        if (cfg.min === null && Number.isFinite(mn)) cfg.min = Math.max(0, Math.min(100, mn));
        if (cfg.max === null && Number.isFinite(mx)) cfg.max = Math.max(0, Math.min(100, mx));
      } else {
        cfg.min = null;
        cfg.max = null;
      }
      refreshMainMapScaleUI();
    });
  });
  document.querySelectorAll('.map-scale-curve-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCurve = btn.getAttribute('data-map-scale-curve');
      if (nextCurve !== 'soft' && nextCurve !== 'linear' && nextCurve !== 'strong') return;
      const cfg = getActiveMainScaleCfg();
      cfg.curve = nextCurve;
      refreshMainMapScaleUI();
    });
  });
  const bindMainScaleInput = (inputId, field) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    const handleInput = () => {
      const cfg = getActiveMainScaleCfg();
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
        const otherId = field === 'min' ? 'mapScaleMaxInput' : 'mapScaleMinInput';
        const otherField = field === 'min' ? 'max' : 'min';
        const otherEl = document.getElementById(otherId);
        const otherVal = otherEl && otherEl.value !== '' ? Number(otherEl.value) : null;
        if (cfg[otherField] === null && Number.isFinite(otherVal)) {
          cfg[otherField] = Math.max(0, Math.min(100, otherVal));
        }
      }
      refreshMainMapScaleUI();
    };
    el.addEventListener('input', handleInput);
    el.addEventListener('change', handleInput);
  };
  bindMainScaleInput('mapScaleMinInput', 'min');
  bindMainScaleInput('mapScaleMaxInput', 'max');
  document.getElementById('mapScaleResetBtn')?.addEventListener('click', () => {
    const cfg = getActiveMainScaleCfg();
    cfg.mode = 'auto';
    cfg.min = null;
    cfg.max = null;
    cfg.curve = 'soft';
    refreshMainMapScaleUI();
  });

  document.querySelectorAll('.hc-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-hc-mode');
      if (nextMode !== 'party' && nextMode !== 'alliance') return;
      state.parliamentDiagramMode = nextMode;
      renderParliamentHemicycle(state.sim);
    });
  });
  document.querySelectorAll('.hc-thr-side-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSide = btn.getAttribute('data-hc-thr-side');
      if (nextSide !== 'left' && nextSide !== 'auto' && nextSide !== 'right') return;
      state.parliamentDiagramThresholdSide = nextSide;
      if (typeof renderParliamentHemicycle === 'function') renderParliamentHemicycle(state.sim);
    });
  });

  // Diyagram içi koalisyon kurucu etkileşimleri
  const syncCoalDiagram = () => {
    if (typeof renderDiagramOrderSidebar === 'function') renderDiagramOrderSidebar(state.sim);
    if (typeof renderParliamentHemicycle === 'function') renderParliamentHemicycle(state.sim);
  };
  document.getElementById('parliamentHcCoalitionToggleBtn')?.addEventListener('click', () => {
    if (!state.sim) return;
    state.parliamentDiagramCoalitionMode = !state.parliamentDiagramCoalitionMode;
    syncCoalDiagram();
  });
  document.getElementById('parliamentHcCoalClearQuickBtn')?.addEventListener('click', () => {
    if (!state.sim) return;
    if (typeof clearAllSimCoalitionGroups === 'function') {
      clearAllSimCoalitionGroups();
    } else {
      state.simCoalitionGroups = [{ id: 'g1', name: 'Grup 1', partyIds: [], accent: '#4f46e5' }];
      state.simCoalitionActiveGroupId = 'g1';
      state.simCoalitionPartyIds = [];
    }
    syncCoalDiagram();
  });
  const handleCoalPanelClick = (e) => {
    if (!state.sim) return;
    const addGrpBtn = e.target.closest('[data-hc-coal-add-group]');
    if (addGrpBtn) {
      if (typeof addSimCoalitionGroup === 'function') addSimCoalitionGroup(state.sim);
      syncCoalDiagram();
      return;
    }
    const delGrpBtn = e.target.closest('[data-hc-coal-remove-group]');
    if (delGrpBtn) {
      const gid = delGrpBtn.getAttribute('data-hc-coal-remove-group');
      if (gid && typeof removeSimCoalitionGroup === 'function') removeSimCoalitionGroup(gid, state.sim);
      syncCoalDiagram();
      return;
    }
    const selGrpBtn = e.target.closest('[data-hc-coal-select-group]');
    if (selGrpBtn) {
      const gid = selGrpBtn.getAttribute('data-hc-coal-select-group');
      if (gid && typeof selectSimCoalitionGroup === 'function') selectSimCoalitionGroup(gid, state.sim);
      syncCoalDiagram();
      return;
    }
    const clearGrpBtn = e.target.closest('[data-hc-coal-clear-group]');
    if (clearGrpBtn) {
      const gid = clearGrpBtn.getAttribute('data-hc-coal-clear-group');
      if (gid && typeof setSimCoalitionGroupParties === 'function') setSimCoalitionGroupParties(gid, [], state.sim);
      syncCoalDiagram();
      return;
    }
    const chartModeBtn = e.target.closest('[data-sim-coal-chart-mode]');
    if (chartModeBtn) {
      const nextMode = chartModeBtn.getAttribute('data-sim-coal-chart-mode');
      if (nextMode === 'donut' || nextMode === 'radar') {
        state.simCoalitionChartMode = nextMode;
        syncCoalDiagram();
      }
      return;
    }
    const presetBtn = e.target.closest('[data-hc-coal-preset]');
    if (presetBtn) {
      const raw = presetBtn.getAttribute('data-hc-coal-preset') || '';
      const ids = raw.split(',').filter(Boolean);
      if (typeof setActiveSimCoalitionParties === 'function') {
        setActiveSimCoalitionParties(ids, state.sim);
      } else {
        state.simCoalitionPartyIds = ids;
      }
      syncCoalDiagram();
      return;
    }
    if (e.target.closest('[data-hc-coal-group-left]')) {
      state.parliamentDiagramCoalitionGroupLeft = state.parliamentDiagramCoalitionGroupLeft === false;
      syncCoalDiagram();
      return;
    }
    if (e.target.closest('#parliamentHcCoalLeaderBtn')) {
      if (typeof setActiveSimCoalitionLeader === 'function') {
        setActiveSimCoalitionLeader(state.sim);
      } else {
        state.simCoalitionPartyIds = null;
      }
      syncCoalDiagram();
      return;
    }
    const togglePartyBtn = e.target.closest('[data-hc-coal-toggle-party]');
    if (togglePartyBtn) {
      const pid = togglePartyBtn.getAttribute('data-hc-coal-toggle-party');
      if (pid && typeof toggleDiagramCoalitionEntity === 'function') {
        toggleDiagramCoalitionEntity('party', pid, state.sim);
      }
      return;
    }
    const colorBtn = e.target.closest('[data-hc-coal-set-color]');
    if (colorBtn) {
      const gid = colorBtn.getAttribute('data-hc-coal-set-color');
      const colorHex = colorBtn.getAttribute('data-hc-coal-color');
      if (gid && colorHex && typeof setSimCoalitionGroupColor === 'function') {
        setSimCoalitionGroupColor(gid, colorHex, state.sim);
        syncCoalDiagram();
      }
      return;
    }
    if (e.target.closest('#parliamentHcCoalClearBtn')) {
      if (typeof setActiveSimCoalitionParties === 'function') {
        setActiveSimCoalitionParties([], state.sim);
      } else {
        state.simCoalitionPartyIds = [];
      }
      syncCoalDiagram();
    }
  };
  const handleCoalPanelChange = (e) => {
    if (!state.sim) return;
    const renameInput = e.target.closest && e.target.closest('[data-hc-coal-rename-group]');
    if (renameInput) {
      const gid = renameInput.getAttribute('data-hc-coal-rename-group');
      if (gid && typeof renameSimCoalitionGroup === 'function') {
        renameSimCoalitionGroup(gid, renameInput.value);
        syncCoalDiagram();
      }
      return;
    }
    const colorInput = e.target.closest && e.target.closest('[data-hc-coal-custom-color]');
    if (colorInput) {
      const gid = colorInput.getAttribute('data-hc-coal-custom-color');
      if (gid && typeof setSimCoalitionGroupColor === 'function') {
        setSimCoalitionGroupColor(gid, colorInput.value, state.sim);
        syncCoalDiagram();
      }
    }
  };
  const handleCoalPanelKeydown = (e) => {
    if (e.key !== 'Enter') return;
    const renameInput = e.target.closest && e.target.closest('[data-hc-coal-rename-group]');
    if (renameInput) {
      e.preventDefault();
      renameInput.blur();
    }
  };
  document.getElementById('parliamentHcCoalitionBar')?.addEventListener('click', handleCoalPanelClick);
  document.getElementById('parliamentHcCoalitionPanel')?.addEventListener('click', handleCoalPanelClick);
  document.getElementById('parliamentHcCoalitionPanel')?.addEventListener('change', handleCoalPanelChange);
  document.getElementById('parliamentHcCoalitionPanel')?.addEventListener('keydown', handleCoalPanelKeydown);

  // Sol panel: Diyagram parti sıralaması kontrolleri (oklar, sürükle-bırak, ters çevir, sıfırla)
  const syncDiagramOrderAndChart = () => {
    if (typeof renderDiagramOrderSidebar === 'function') renderDiagramOrderSidebar(state.sim);
    if (typeof renderParliamentHemicycle === 'function') renderParliamentHemicycle(state.sim);
  };
  document.querySelectorAll('.diagram-order-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-diagram-order-mode');
      if (nextMode !== 'seats' && nextMode !== 'custom') return;
      if (nextMode === 'custom' && (!Array.isArray(state.parliamentDiagramPartyOrder) || state.parliamentDiagramPartyOrder.length === 0)) {
        state.parliamentDiagramPartyOrder = typeof getIndependentDiagramPartyOrder === 'function'
          ? getIndependentDiagramPartyOrder(state.sim)
          : (typeof getResolvedDiagramPartyOrder === 'function' ? getResolvedDiagramPartyOrder(state.sim) : []);
      }
      state.parliamentDiagramOrderMode = nextMode;
      syncDiagramOrderAndChart();
    });
  });
  document.getElementById('diagramOrderReverseBtn')?.addEventListener('click', () => {
    const cur = typeof getIndependentDiagramPartyOrder === 'function'
      ? [...getIndependentDiagramPartyOrder(state.sim)]
      : (typeof getResolvedDiagramPartyOrder === 'function' ? [...getResolvedDiagramPartyOrder(state.sim)] : []);
    state.parliamentDiagramOrderMode = 'custom';
    state.parliamentDiagramPartyOrder = cur.reverse();
    syncDiagramOrderAndChart();
  });
  document.getElementById('diagramOrderResetBtn')?.addEventListener('click', () => {
    state.parliamentDiagramOrderMode = 'seats';
    state.parliamentDiagramPartyOrder = [];
    syncDiagramOrderAndChart();
  });
  const diagListEl = document.getElementById('diagramOrderListContainer');
  if (diagListEl) {
    const getIndependentCopy = () => (
      typeof getIndependentDiagramPartyOrder === 'function'
        ? [...getIndependentDiagramPartyOrder(state.sim)]
        : (typeof getResolvedDiagramPartyOrder === 'function' ? [...getResolvedDiagramPartyOrder(state.sim)] : [])
    );

    diagListEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-diag-move]');
      if (!btn || btn.disabled) return;
      const pid = btn.getAttribute('data-diag-party-id');
      const dir = btn.getAttribute('data-diag-move');
      if (!pid || (dir !== 'up' && dir !== 'down')) return;
      const cur = getIndependentCopy();
      const i = cur.indexOf(pid);
      if (i < 0) return;
      const j = dir === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= cur.length) return;
      [cur[i], cur[j]] = [cur[j], cur[i]];
      state.parliamentDiagramOrderMode = 'custom';
      state.parliamentDiagramPartyOrder = cur;
      syncDiagramOrderAndChart();
    });

    let dragPartyId = null;
    diagListEl.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.diagram-order-row');
      if (!row) return;
      dragPartyId = row.getAttribute('data-diag-party-id');
      row.classList.add('opacity-50');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', dragPartyId || ''); } catch (_) {}
      }
    });
    diagListEl.addEventListener('dragend', () => {
      dragPartyId = null;
      diagListEl.querySelectorAll('.diagram-order-row').forEach((r) => {
        r.classList.remove('opacity-50', 'border-indigo-500', 'ring-1', 'ring-indigo-400');
      });
    });
    diagListEl.addEventListener('dragover', (e) => {
      if (!dragPartyId) return;
      const row = e.target.closest('.diagram-order-row');
      if (!row) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      diagListEl.querySelectorAll('.diagram-order-row').forEach((r) => {
        r.classList.remove('border-indigo-500', 'ring-1', 'ring-indigo-400');
      });
      if (row.getAttribute('data-diag-party-id') !== dragPartyId) {
        row.classList.add('border-indigo-500', 'ring-1', 'ring-indigo-400');
      }
    });
    diagListEl.addEventListener('drop', (e) => {
      if (!dragPartyId) return;
      const row = e.target.closest('.diagram-order-row');
      if (!row) return;
      e.preventDefault();
      const targetId = row.getAttribute('data-diag-party-id');
      if (!targetId || targetId === dragPartyId) return;
      const cur = getIndependentCopy();
      const from = cur.indexOf(dragPartyId);
      const to = cur.indexOf(targetId);
      if (from < 0 || to < 0) return;
      const [moved] = cur.splice(from, 1);
      cur.splice(to, 0, moved);
      state.parliamentDiagramOrderMode = 'custom';
      state.parliamentDiagramPartyOrder = cur;
      syncDiagramOrderAndChart();
    });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.jl-seat-view-btn');
    if (!btn) return;
    const nextView = btn.getAttribute('data-jl-seat-view');
    if (nextView !== 'separate' && nextView !== 'merged') return;
    if (state.jointListSeatView === nextView) return;
    state.jointListSeatView = nextView;
    renderSummaryCards();
    updateMapVisuals();
    renderMapSideResultsPanel();
    renderProvinceDetail();
    renderTableBody();
    if (typeof renderAllianceManager === 'function') renderAllianceManager();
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
  const regionLegendBar = document.getElementById('mapRegionLegendBar');
  if (regionLegendBar) {
    regionLegendBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-main-region-pick]');
      if (!btn) return;
      const pick = btn.getAttribute('data-main-region-pick') || 'all';
      if (pick === 'all' || (state.mapRegionFocus === pick && !state.zoomedProvinceId)) {
        resetMainGeoRegionFocus();
      } else {
        selectMainGeoRegion(pick, true);
      }
    });
  }
  const natVoteGrid = document.getElementById('nationalVoteGrid');
  if (natVoteGrid) {
    natVoteGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-national-party-card]');
      if (card) focusPartyOnMaps(card.getAttribute('data-national-party-card'));
    });
  }

  // Sol panel çekmeceleri (oy girişi dışındaki tüm özellikler açılıp kapanabilir, başta kapalı)
  const syncSidebarDrawer = (key) => {
    const isOpen = !!(state.sidebarDrawersOpen && state.sidebarDrawersOpen[key]);
    const bodyEl = document.querySelector(`[data-sidebar-body="${CSS.escape(key)}"]`);
    const btnEl = document.querySelector(`[data-sidebar-toggle="${CSS.escape(key)}"]`);
    const chevEl = document.querySelector(`[data-sidebar-chevron="${CSS.escape(key)}"]`);
    if (bodyEl) {
      bodyEl.classList.toggle('is-open', isOpen);
      bodyEl.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    }
    if (btnEl) btnEl.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (chevEl) chevEl.classList.toggle('is-open', isOpen);
  };
  document.querySelectorAll('[data-sidebar-toggle]').forEach((btn) => {
    const key = btn.getAttribute('data-sidebar-toggle');
    if (!key) return;
    syncSidebarDrawer(key);
    btn.addEventListener('click', () => {
      if (!state.sidebarDrawersOpen || typeof state.sidebarDrawersOpen !== 'object') {
        state.sidebarDrawersOpen = {};
      }
      state.sidebarDrawersOpen[key] = !state.sidebarDrawersOpen[key];
      syncSidebarDrawer(key);
      if (state.sidebarDrawersOpen[key] && key === 'diagramOrder' && typeof renderDiagramOrderSidebar === 'function') {
        renderDiagramOrderSidebar(state.sim);
      }
    });
  });

  // Mobil Sonuçlar / Ayarlar sekme geçişi (< lg)
  document.querySelectorAll('[data-mobile-pane-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-mobile-pane-switch') || 'results';
      if (state.mobileSimPane === next) {
        if (typeof window !== 'undefined' && window.innerWidth < 1024 && window.scrollY > 12) {
          window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }
        return;
      }
      setMobileSimPane(next, { animate: true, scrollBehavior: 'preserve' });
    });
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1024) {
      mobilePaneTransitionSeq += 1;
      clearMobilePaneTransitionTimers();
      delete document.documentElement.dataset.mobilePaneLeaving;
      delete document.documentElement.dataset.mobilePaneEntering;
    }
  });

  // Bölge & Demografi Stüdyosu ve D'Hondt Koltuk Yarışları (bağımsız daraltılabilir bölümler)
  const toggleSimSwingStudio = () => {
    state.simSwingStudioOpen = state.simSwingStudioOpen === false;
    if (state.simSwingStudioOpen && typeof renderSimSwingStudioControls === 'function') {
      renderSimSwingStudioControls();
    } else if (typeof renderSimSwingStudioShell === 'function') {
      renderSimSwingStudioShell({ skipTierStrip: true });
    }
  };
  document.getElementById('simSwingStudioToggleBtn')?.addEventListener('click', toggleSimSwingStudio);
  document.getElementById('simSwingStudioHeader')?.addEventListener('click', (e) => {
    if (e.target.closest('#simSwingStudioToggleBtn')) return;
    toggleSimSwingStudio();
  });
  document.getElementById('simSeatBattlesToggleBtn')?.addEventListener('click', () => {
    state.simSeatBattlesOpen = state.simSeatBattlesOpen === false;
    if (state.simSeatBattlesOpen !== false && typeof renderSimSeatBattles === 'function') {
      renderSimSeatBattles();
    } else if (typeof renderSimSeatBattlesShell === 'function') {
      renderSimSeatBattlesShell();
    }
  });
  document.getElementById('simSwingResetBtn')?.addEventListener('click', () => {
    state.simSwingRules = [];
    state.nextSimSwingRuleSeq = 1;
    markSimDirty();
    showToast('Bölge ve demografi kuralları temizlendi.');
  });
  const addSwingRule = (kind = 'party') => {
    state.simSwingStudioOpen = true;
    const isTurnout = kind === 'turnout';
    const isCb = kind === 'cb';
    const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
    const njlPartnerMap =
      typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
    const eligible = activeParties.filter((p) => !njlPartnerMap[p.id]);
    const defaultParty = (eligible.find((p) => p.id !== 'diger') || eligible[0])?.id || 'chp';
    const defaultCand = Array.isArray(state.presCandidates) && state.presCandidates[0] ? state.presCandidates[0].id : null;
    const nextSeq = Math.max(1, Number(state.nextSimSwingRuleSeq) || 1);
    const id = `sr_${nextSeq}`;
    state.nextSimSwingRuleSeq = nextSeq + 1;
    const cur = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
    state.simSwingRules = [
      ...cur,
      {
        id,
        kind: isTurnout ? 'turnout' : isCb ? 'cb' : 'party',
        partyId: defaultParty,
        candidateId: defaultCand,
        scope: 'regionDemo',
        regions: ['Marmara'],
        tiers: ['metropol', 'sehir', 'kucukSehir', 'karma', 'kirsal'],
        provinceId: null,
        districtId: null,
        excludedProvinceIds: [],
        includedProvinceIds: [],
        excludedDistrictIds: [],
        includedDistrictIds: [],
        delta: isTurnout ? 5.0 : 2.0,
        enabled: true,
      },
    ];
    markSimDirty();
    const listEl = document.getElementById('simSwingControlsContainer');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  };
  document.getElementById('addSimSwingRuleBtn')?.addEventListener('click', () => addSwingRule('party'));
  document.getElementById('addSimCbRuleBtn')?.addEventListener('click', () => addSwingRule('cb'));
  document.getElementById('addSimTurnoutRuleBtn')?.addEventListener('click', () => addSwingRule('turnout'));
  document.getElementById('simSwingApplyBtn')?.addEventListener('click', () => {
    state.simSwingStudioOpen = true;
    runSimulationAndRender();
    const hasCb = Array.isArray(state.simSwingRules) && state.simSwingRules.some((r) => r && r.enabled !== false && r.kind === 'cb');
    showToast(hasCb ? 'Bölge ve demografi kuralları TBMM ve CB sonuçlarına dengelenerek uygulandı.' : 'Bölge ve demografi kuralları 973 ilçeden TBMM sonuçlarına uygulandı.');
  });

  // İlçe Demografi Kategorileri (Metropol / Şehir / Küçük Şehir / Karma / Kırsal) modal etkileşimleri
  const openDemoTierModal = (initialTier = 'all', initialView = null) => {
    state.demoTierModalOpen = true;
    state.demoTierFilterTier = initialTier || 'all';
    if (initialView === 'map' || initialView === 'list') {
      state.demoTierModalView = initialView;
    }
    if (typeof renderDemoTierEditorModal === 'function') {
      renderDemoTierEditorModal({ fitMap: state.demoTierModalView === 'map' });
    }
  };
  const closeDemoTierModal = () => {
    state.demoTierModalOpen = false;
    if (typeof hideMapTooltip === 'function') hideMapTooltip();
    if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
  };
  const setDistrictTierOverride = (distId, targetTier) => {
    if (!distId || (targetTier !== 'metropol' && targetTier !== 'sehir' && targetTier !== 'kucukSehir' && targetTier !== 'karma' && targetTier !== 'kirsal')) return false;
    const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
    let foundDist = null;
    if (allDistData) {
      for (const prov of PROVINCES) {
        const pd = allDistData[prov.id]?.districts;
        if (!pd) continue;
        const hit = pd.find((d) => d.id === distId);
        if (hit) { foundDist = hit; break; }
      }
    }
    if (!foundDist) return false;
    const defTier = typeof getDefaultDistrictDemographicTierId === 'function'
      ? getDefaultDistrictDemographicTierId(foundDist)
      : 'kirsal';
    const nextMap = { ...(state.simDemoTierOverrides || {}) };
    if (targetTier === defTier) {
      if (!(distId in nextMap)) return false;
      delete nextMap[distId];
    } else {
      if (nextMap[distId] === targetTier) return false;
      nextMap[distId] = targetTier;
    }
    state.simDemoTierOverrides = nextMap;
    return true;
  };

  document.getElementById('simDemoTierSummaryStrip')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-demo-tier-modal]');
    if (!btn) return;
    const reqTier = btn.getAttribute('data-open-demo-tier-modal') || 'all';
    const reqView = btn.getAttribute('data-open-demo-tier-view') || null;
    openDemoTierModal(reqTier, reqView);
  });

  window.handleDemoTierModalMapClick = (provId, distId, event) => {
    const dist = typeof lookupDistrictMetaForTier === 'function' ? lookupDistrictMetaForTier(provId, distId) : null;
    if (!dist) return;
    const def = typeof getDefaultDistrictDemographicTierId === 'function'
      ? getDefaultDistrictDemographicTierId(dist)
      : 'kirsal';
    const cur = typeof getDistrictDemographicTierId === 'function' ? getDistrictDemographicTierId(dist) : def;
    const next = typeof getDemoTierBrushNextTier === 'function' ? getDemoTierBrushNextTier(dist) : cur;
    if (next === cur) {
      if (event && typeof showDemoTierDistrictTooltip === 'function') showDemoTierDistrictTooltip(event, provId, distId);
      return;
    }
    if (setDistrictTierOverride(distId, next)) {
      if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
      markSimDirty();
    }
    if (event && typeof showDemoTierDistrictTooltip === 'function') showDemoTierDistrictTooltip(event, provId, distId);
  };

  const demoTierModalEl = document.getElementById('demoTierEditorModal');
  if (demoTierModalEl) {
    document.getElementById('closeDemoTierModalBtn')?.addEventListener('click', closeDemoTierModal);
    document.getElementById('demoTierModalCancelBtn')?.addEventListener('click', closeDemoTierModal);
    document.getElementById('demoTierModalApplyBtn')?.addEventListener('click', () => {
      closeDemoTierModal();
      state.simSwingStudioOpen = true;
      runSimulationAndRender();
      showToast('İlçe demografi kategorileri güncellendi ve simülasyon yeniden hesaplandı.');
    });
    demoTierModalEl.addEventListener('click', (e) => {
      if (e.target === demoTierModalEl) {
        closeDemoTierModal();
        return;
      }
      const viewBtn = e.target.closest('[data-dt-modal-view]');
      if (viewBtn) {
        const nextView = viewBtn.getAttribute('data-dt-modal-view') === 'map' ? 'map' : 'list';
        if (typeof hideMapTooltip === 'function') hideMapTooltip();
        state.demoTierModalView = nextView;
        if (typeof renderDemoTierEditorModal === 'function') {
          renderDemoTierEditorModal({ fitMap: nextView === 'map' });
        }
        return;
      }
      const brushBtn = e.target.closest('[data-dt-map-brush]');
      if (brushBtn) {
        state.demoTierMapBrush = brushBtn.getAttribute('data-dt-map-brush') || 'cycle';
        if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
        return;
      }
      if (e.target.closest('#dtModalZoomInBtn')) {
        if (typeof zoomDemoTierModalMapBy === 'function') zoomDemoTierModalMapBy(1.45);
        return;
      }
      if (e.target.closest('#dtModalZoomOutBtn')) {
        if (typeof zoomDemoTierModalMapBy === 'function') zoomDemoTierModalMapBy(1 / 1.45);
        return;
      }
      if (e.target.closest('#dtModalZoomResetBtn')) {
        if (typeof resetDemoTierModalMapZoom === 'function') resetDemoTierModalMapZoom();
        return;
      }
      const tabBtn = e.target.closest('[data-dt-filter-tier]');
      if (tabBtn) {
        state.demoTierFilterTier = tabBtn.getAttribute('data-dt-filter-tier') || 'all';
        if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
        return;
      }
      const setBtn = e.target.closest('[data-dt-set-row]');
      if (setBtn) {
        const distId = setBtn.getAttribute('data-dt-set-row');
        const nextTier = setBtn.getAttribute('data-tier');
        if (setDistrictTierOverride(distId, nextTier)) {
          if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
          markSimDirty();
        }
        return;
      }
      const resetRowBtn = e.target.closest('[data-dt-reset-row]');
      if (resetRowBtn) {
        const distId = resetRowBtn.getAttribute('data-dt-reset-row');
        if (state.simDemoTierOverrides && distId in state.simDemoTierOverrides) {
          const nextMap = { ...state.simDemoTierOverrides };
          delete nextMap[distId];
          state.simDemoTierOverrides = nextMap;
          if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
          markSimDirty();
        }
        return;
      }
      const bulkBtn = e.target.closest('[data-dt-bulk-tier]');
      if (bulkBtn) {
        const nextTier = bulkBtn.getAttribute('data-dt-bulk-tier');
        if (typeof getAllDistrictDemoRows === 'function' && typeof getFilteredDistrictDemoRows === 'function') {
          const targets = getFilteredDistrictDemoRows(getAllDistrictDemoRows());
          const nextMap = { ...(state.simDemoTierOverrides || {}) };
          let changed = 0;
          for (const r of targets) {
            if (nextTier === r.defaultTierId) {
              if (r.id in nextMap) { delete nextMap[r.id]; changed += 1; }
            } else if (nextMap[r.id] !== nextTier) {
              nextMap[r.id] = nextTier;
              changed += 1;
            }
          }
          if (changed > 0) {
            state.simDemoTierOverrides = nextMap;
            if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
            markSimDirty();
            const meta = typeof getSwingStudioTierMeta === 'function' ? getSwingStudioTierMeta(nextTier) : { label: nextTier };
            showToast(`${changed} ilçe "${meta.label}" kategorisine taşındı.`);
          }
        }
        return;
      }
      if (e.target.closest('#demoTierResetAllBtn')) {
        if (state.simDemoTierOverrides && Object.keys(state.simDemoTierOverrides).length > 0) {
          state.simDemoTierOverrides = {};
          if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
          markSimDirty();
          showToast('Tüm ilçeler varsayılan demografi kategorilerine döndürüldü.');
        }
      }
    });
    demoTierModalEl.addEventListener('change', (e) => {
      if (e.target.closest('#demoTierRegionSelect')) {
        state.demoTierFilterRegion = e.target.value;
        if (typeof renderDemoTierEditorModal === 'function') {
          renderDemoTierEditorModal({ fitMap: state.demoTierModalView === 'map' });
        }
      } else if (e.target.closest('#demoTierProvinceSelect')) {
        state.demoTierFilterProvince = e.target.value;
        if (typeof renderDemoTierEditorModal === 'function') {
          renderDemoTierEditorModal({ fitMap: state.demoTierModalView === 'map' });
        }
      } else if (e.target.closest('#demoTierModifiedOnlyChk')) {
        state.demoTierModifiedOnly = Boolean(e.target.checked);
        if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
      }
    });
    let demoTierSearchTimer = null;
    demoTierModalEl.addEventListener('input', (e) => {
      const sInp = e.target.closest('#demoTierSearchInput');
      if (!sInp) return;
      state.demoTierSearch = sInp.value;
      clearTimeout(demoTierSearchTimer);
      demoTierSearchTimer = setTimeout(() => {
        if (typeof renderDemoTierEditorModal === 'function') renderDemoTierEditorModal();
      }, 110);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.demoTierModalOpen) {
          closeDemoTierModal();
        }
        const dpdModal = document.getElementById('diagramPartyDetailModal');
        if (dpdModal && !dpdModal.classList.contains('hidden') && typeof closeDiagramPartyDetailModal === 'function') {
          closeDiagramPartyDetailModal();
        }
        const pcModal = document.getElementById('partyCompareModal');
        if (pcModal && !pcModal.classList.contains('hidden') && typeof closePartyCompareModal === 'function') {
          closePartyCompareModal();
        }
        const exModal = document.getElementById('exportSnapshotModal');
        if (exModal && !exModal.classList.contains('hidden') && typeof closeExportModal === 'function') {
          closeExportModal();
        }
      }
    });
  }

  document.getElementById('openPartyCompareTopBtn')?.addEventListener('click', () => {
    if (typeof openPartyCompareModal === 'function') openPartyCompareModal(null, 'party');
  });
  document.getElementById('openPresCompareTopBtn')?.addEventListener('click', () => {
    if (typeof openPartyCompareModal === 'function') {
      openPartyCompareModal(null, state.presRoundView === 2 ? 'pres2' : 'pres1');
    }
  });
  document.getElementById('openPartyCompareDiagramBtn')?.addEventListener('click', () => {
    if (typeof openPartyCompareModal === 'function') {
      openPartyCompareModal(null, state.parliamentDiagramMode === 'alliance' ? 'alliance' : 'party');
    }
  });
  document.getElementById('openPartyCompareMapBtn')?.addEventListener('click', () => {
    if (typeof openPartyCompareModal === 'function') {
      if (state.electionView === 'presidential') {
        openPartyCompareModal(null, state.presRoundView === 2 ? 'pres2' : 'pres1');
      } else {
        openPartyCompareModal(null, state.mapMode === 'alliance' ? 'alliance' : 'party');
      }
    }
  });
  document.getElementById('openExportModalBtn')?.addEventListener('click', () => {
    if (typeof openExportModal === 'function') openExportModal('both');
  });
  document.getElementById('openExportMapBtn')?.addEventListener('click', () => {
    if (typeof openExportModal === 'function') openExportModal('both');
  });
  document.getElementById('openExportDiagramBtn')?.addEventListener('click', () => {
    if (typeof openExportModal === 'function') openExportModal('both');
  });

  const swingCtrlEl = document.getElementById('simSwingControlsContainer');
  if (swingCtrlEl) {
    const updateRuleById = (ruleId, updater) => {
      const cur = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
      let changed = false;
      const next = cur.map((r) => {
        if (r.id !== ruleId) return r;
        changed = true;
        return updater(r);
      });
      if (changed) state.simSwingRules = next;
      return changed;
    };

    swingCtrlEl.addEventListener('change', (e) => {
      const partySel = e.target.closest('[data-sr-party]');
      if (partySel) {
        const rid = partySel.getAttribute('data-sr-party');
        if (updateRuleById(rid, (r) => ({ ...r, partyId: partySel.value }))) {
          markSimDirty();
        }
        return;
      }
      const candSel = e.target.closest('[data-sr-cand]');
      if (candSel) {
        const rid = candSel.getAttribute('data-sr-cand');
        if (updateRuleById(rid, (r) => ({ ...r, candidateId: candSel.value }))) {
          markSimDirty();
        }
        return;
      }
      const enChk = e.target.closest('[data-sr-enabled]');
      if (enChk) {
        const rid = enChk.getAttribute('data-sr-enabled');
        if (updateRuleById(rid, (r) => ({ ...r, enabled: !!enChk.checked }))) {
          markSimDirty();
        }
        return;
      }
      const deltaInp = e.target.closest('[data-sr-delta]');
      if (deltaInp) {
        const rid = deltaInp.getAttribute('data-sr-delta');
        const nextVal = Number(deltaInp.value) || 0;
        if (updateRuleById(rid, (r) => ({ ...r, delta: nextVal }))) {
          if (typeof syncSimSwingControlsInPlace === 'function') syncSimSwingControlsInPlace();
          markSimDirty(null, { skipSwingRebuild: true, skipPartyControls: true });
        }
        return;
      }
      const provSel = e.target.closest('[data-sr-province]');
      if (provSel) {
        const rid = provSel.getAttribute('data-sr-province');
        const nextProvId = Number(provSel.value) || 34;
        if (updateRuleById(rid, (r) => {
          const isDist = r.scope === 'district';
          const pDists = isDist && typeof getSortedDistrictsForProvinceSwing === 'function'
            ? getSortedDistrictsForProvinceSwing(nextProvId)
            : [];
          const nextProvPrefix = `${nextProvId}-`;
          const curInDists = Array.isArray(r.includedDistrictIds) ? r.includedDistrictIds : [];
          return {
            ...r,
            provinceId: nextProvId,
            districtId: isDist ? (pDists[0]?.id || null) : r.districtId,
            excludedDistrictIds: r.scope === 'province' ? [] : r.excludedDistrictIds,
            includedDistrictIds: r.scope === 'province'
              ? curInDists.filter((did) => !String(did).startsWith(nextProvPrefix))
              : r.includedDistrictIds,
          };
        })) {
          if (typeof _swingRuleDistSearch !== 'undefined') delete _swingRuleDistSearch[rid];
          markSimDirty();
        }
        return;
      }
      const distSel = e.target.closest('[data-sr-district]');
      if (distSel) {
        const rid = distSel.getAttribute('data-sr-district');
        const nextDistId = distSel.value || null;
        if (updateRuleById(rid, (r) => ({ ...r, districtId: nextDistId }))) {
          markSimDirty();
        }
        return;
      }
      const extraDistProvSel = e.target.closest('[data-sr-extra-dist-prov]');
      if (extraDistProvSel) {
        const rid = extraDistProvSel.getAttribute('data-sr-extra-dist-prov');
        if (typeof _swingRuleExtraProv !== 'undefined') _swingRuleExtraProv[rid] = Number(extraDistProvSel.value) || 1;
        if (typeof _swingRuleExtraDist !== 'undefined') delete _swingRuleExtraDist[rid];
        if (typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
        return;
      }
      const extraDistSel = e.target.closest('[data-sr-extra-dist-sel]');
      if (extraDistSel) {
        const rid = extraDistSel.getAttribute('data-sr-extra-dist-sel');
        if (typeof _swingRuleExtraDist !== 'undefined') _swingRuleExtraDist[rid] = extraDistSel.value || '';
        return;
      }
      const extraProvSel = e.target.closest('[data-sr-extra-prov-sel]');
      if (extraProvSel) {
        const rid = extraProvSel.getAttribute('data-sr-extra-prov-sel');
        if (typeof _swingRuleExtraProv !== 'undefined') _swingRuleExtraProv[rid] = Number(extraProvSel.value) || 0;
      }
    });

    swingCtrlEl.addEventListener('input', (e) => {
      const deltaInp = e.target.closest('[data-sr-delta]');
      if (deltaInp) {
        const rid = deltaInp.getAttribute('data-sr-delta');
        const nextVal = Number(deltaInp.value) || 0;
        if (updateRuleById(rid, (r) => ({ ...r, delta: nextVal }))) {
          if (typeof syncSimSwingControlsInPlace === 'function') syncSimSwingControlsInPlace();
          markSimDirty(null, { skipSwingRebuild: true, skipPartyControls: true });
        }
        return;
      }
      const searchInp = e.target.closest('[data-sr-dist-search]');
      if (searchInp) {
        const rid = searchInp.getAttribute('data-sr-dist-search');
        if (typeof _swingRuleDistSearch !== 'undefined') _swingRuleDistSearch[rid] = searchInp.value;
        const pos = searchInp.selectionStart ?? searchInp.value.length;
        if (typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
        const fresh = swingCtrlEl.querySelector(`[data-sr-dist-search="${typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rid) : rid}"]`);
        if (fresh) {
          fresh.focus();
          try { fresh.setSelectionRange(pos, pos); } catch (_) {}
        }
      }
    });

    swingCtrlEl.addEventListener('dblclick', (e) => {
      const badge = e.target.closest('[data-sr-delta-val]');
      if (!badge) return;
      const rid = badge.getAttribute('data-sr-delta-val');
      if (updateRuleById(rid, (r) => ({ ...r, delta: 0 }))) {
        if (typeof syncSimSwingControlsInPlace === 'function') syncSimSwingControlsInPlace();
        markSimDirty(null, { skipSwingRebuild: true, skipPartyControls: true });
      }
    });

    swingCtrlEl.addEventListener('click', (e) => {
      const customToggleBtn = e.target.closest('[data-sr-toggle-custom]');
      if (customToggleBtn) {
        const rid = customToggleBtn.getAttribute('data-sr-toggle-custom');
        if (typeof _swingRuleCustomOpen !== 'undefined') _swingRuleCustomOpen[rid] = !_swingRuleCustomOpen[rid];
        if (typeof renderSimSwingStudioControls === 'function') renderSimSwingStudioControls();
        return;
      }

      const toggleProvDistBtn = e.target.closest('[data-sr-toggle-prov-dist]');
      if (toggleProvDistBtn) {
        const rid = toggleProvDistBtn.getAttribute('data-sr-toggle-prov-dist');
        const did = toggleProvDistBtn.getAttribute('data-dist-id');
        if (updateRuleById(rid, (r) => {
          const list = Array.isArray(r.excludedDistrictIds) ? r.excludedDistrictIds.slice() : [];
          const idx = list.indexOf(did);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(did);
          return { ...r, excludedDistrictIds: list };
        })) {
          markSimDirty();
        }
        return;
      }

      const provDistsAllBtn = e.target.closest('[data-sr-prov-dists-all]');
      if (provDistsAllBtn) {
        const rid = provDistsAllBtn.getAttribute('data-sr-prov-dists-all');
        if (updateRuleById(rid, (r) => ({ ...r, excludedDistrictIds: [] }))) {
          markSimDirty();
        }
        return;
      }

      const provDistsNoneBtn = e.target.closest('[data-sr-prov-dists-none]');
      if (provDistsNoneBtn) {
        const rid = provDistsNoneBtn.getAttribute('data-sr-prov-dists-none');
        if (updateRuleById(rid, (r) => {
          const pDists = typeof getSortedDistrictsForProvinceSwing === 'function'
            ? getSortedDistrictsForProvinceSwing(r.provinceId)
            : [];
          return { ...r, excludedDistrictIds: pDists.map((d) => d.id) };
        })) {
          markSimDirty();
        }
        return;
      }

      const addExtraDistBtn = e.target.closest('[data-sr-add-extra-dist]');
      if (addExtraDistBtn) {
        const rid = addExtraDistBtn.getAttribute('data-sr-add-extra-dist');
        const escId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rid) : rid;
        const sel = swingCtrlEl.querySelector(`[data-sr-extra-dist-sel="${escId}"]`);
        const did = sel?.value || '';
        if (did && updateRuleById(rid, (r) => {
          const list = Array.isArray(r.includedDistrictIds) ? r.includedDistrictIds.slice() : [];
          if (!list.includes(did)) list.push(did);
          return { ...r, includedDistrictIds: list };
        })) {
          if (typeof _swingRuleExtraDist !== 'undefined') delete _swingRuleExtraDist[rid];
          markSimDirty();
        }
        return;
      }

      const rmExtraDistBtn = e.target.closest('[data-sr-rm-extra-dist]');
      if (rmExtraDistBtn) {
        const rid = rmExtraDistBtn.getAttribute('data-sr-rm-extra-dist');
        const did = rmExtraDistBtn.getAttribute('data-dist-id');
        if (updateRuleById(rid, (r) => ({
          ...r,
          includedDistrictIds: (Array.isArray(r.includedDistrictIds) ? r.includedDistrictIds : []).filter((x) => x !== did),
        }))) {
          markSimDirty();
        }
        return;
      }

      const toggleRegProvBtn = e.target.closest('[data-sr-toggle-reg-prov]');
      if (toggleRegProvBtn) {
        const rid = toggleRegProvBtn.getAttribute('data-sr-toggle-reg-prov');
        const pid = Number(toggleRegProvBtn.getAttribute('data-prov-id'));
        if (pid && updateRuleById(rid, (r) => {
          const list = Array.isArray(r.excludedProvinceIds) ? r.excludedProvinceIds.map(Number) : [];
          const idx = list.indexOf(pid);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(pid);
          return { ...r, excludedProvinceIds: list };
        })) {
          markSimDirty();
        }
        return;
      }

      const regProvsAllBtn = e.target.closest('[data-sr-reg-provs-all]');
      if (regProvsAllBtn) {
        const rid = regProvsAllBtn.getAttribute('data-sr-reg-provs-all');
        if (updateRuleById(rid, (r) => ({ ...r, excludedProvinceIds: [] }))) {
          markSimDirty();
        }
        return;
      }

      const regProvsNoneBtn = e.target.closest('[data-sr-reg-provs-none]');
      if (regProvsNoneBtn) {
        const rid = regProvsNoneBtn.getAttribute('data-sr-reg-provs-none');
        if (updateRuleById(rid, (r) => {
          const regSet = new Set(Array.isArray(r.regions) ? r.regions : []);
          const ids = (typeof PROVINCES !== 'undefined' ? PROVINCES : [])
            .filter((p) => regSet.has(p.region || 'Marmara'))
            .map((p) => Number(p.id));
          return { ...r, excludedProvinceIds: ids };
        })) {
          markSimDirty();
        }
        return;
      }

      const addExtraProvBtn = e.target.closest('[data-sr-add-extra-prov]');
      if (addExtraProvBtn) {
        const rid = addExtraProvBtn.getAttribute('data-sr-add-extra-prov');
        const escId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rid) : rid;
        const sel = swingCtrlEl.querySelector(`[data-sr-extra-prov-sel="${escId}"]`);
        const pid = Number(sel?.value);
        if (pid && updateRuleById(rid, (r) => {
          const list = Array.isArray(r.includedProvinceIds) ? r.includedProvinceIds.map(Number) : [];
          if (!list.includes(pid)) list.push(pid);
          return { ...r, includedProvinceIds: list };
        })) {
          if (typeof _swingRuleExtraProv !== 'undefined') delete _swingRuleExtraProv[rid];
          markSimDirty();
        }
        return;
      }

      const rmExtraProvBtn = e.target.closest('[data-sr-rm-extra-prov]');
      if (rmExtraProvBtn) {
        const rid = rmExtraProvBtn.getAttribute('data-sr-rm-extra-prov');
        const pid = Number(rmExtraProvBtn.getAttribute('data-prov-id'));
        if (updateRuleById(rid, (r) => ({
          ...r,
          includedProvinceIds: (Array.isArray(r.includedProvinceIds) ? r.includedProvinceIds.map(Number) : []).filter((x) => x !== pid),
        }))) {
          markSimDirty();
        }
        return;
      }

      const kindBtn = e.target.closest('[data-sr-kind]');
      if (kindBtn) {
        const rid = kindBtn.getAttribute('data-sr-kind');
        const rawKind = kindBtn.getAttribute('data-kind-mode');
        const nextKind = rawKind === 'turnout' ? 'turnout' : rawKind === 'cb' ? 'cb' : 'party';
        if (updateRuleById(rid, (r) => {
          const curKind = r.kind === 'turnout' ? 'turnout' : r.kind === 'cb' ? 'cb' : 'party';
          if (curKind === nextKind) return r;
          const clampedDelta = nextKind === 'turnout'
            ? Math.max(-25, Math.min(25, Number(r.delta) || 0))
            : Math.max(-15, Math.min(15, Number(r.delta) || 0));
          const cands = Array.isArray(state.presCandidates) ? state.presCandidates : [];
          const nextCandId = nextKind === 'cb'
            ? (cands.some((c) => c.id === r.candidateId) ? r.candidateId : (cands[0]?.id || r.candidateId || null))
            : r.candidateId;
          return { ...r, kind: nextKind, candidateId: nextCandId, delta: clampedDelta };
        })) {
          markSimDirty();
        }
        return;
      }

      const scopeBtn = e.target.closest('[data-sr-scope]');
      if (scopeBtn) {
        const rid = scopeBtn.getAttribute('data-sr-scope');
        const nextScope = scopeBtn.getAttribute('data-scope-mode') || 'regionDemo';
        if (updateRuleById(rid, (r) => {
          const fallbackProvId = Number(r.provinceId) ||
            (typeof r.districtId === 'string' && r.districtId.includes('-') ? Number(r.districtId.split('-')[0]) : 0) ||
            (typeof PROVINCE_MAP !== 'undefined' && PROVINCE_MAP[34] ? 34 : (typeof PROVINCES !== 'undefined' && PROVINCES[0]?.id ? PROVINCES[0].id : 1));
          let nextDistId = r.districtId || null;
          if (nextScope === 'district') {
            const pDists = typeof getSortedDistrictsForProvinceSwing === 'function'
              ? getSortedDistrictsForProvinceSwing(fallbackProvId)
              : [];
            if (!pDists.some((d) => d.id === nextDistId)) {
              nextDistId = pDists[0]?.id || null;
            }
          }
          return {
            ...r,
            scope: nextScope,
            provinceId: nextScope === 'regionDemo' ? r.provinceId : fallbackProvId,
            districtId: nextScope === 'district' ? nextDistId : r.districtId,
          };
        })) {
          markSimDirty();
        }
        return;
      }

      const rmBtn = e.target.closest('[data-sr-remove]');
      if (rmBtn) {
        const rid = rmBtn.getAttribute('data-sr-remove');
        const cur = Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
        state.simSwingRules = cur.filter((r) => r.id !== rid);
        if (typeof _swingRuleCustomOpen !== 'undefined') delete _swingRuleCustomOpen[rid];
        if (typeof _swingRuleDistSearch !== 'undefined') delete _swingRuleDistSearch[rid];
        if (typeof _swingRuleExtraProv !== 'undefined') delete _swingRuleExtraProv[rid];
        if (typeof _swingRuleExtraDist !== 'undefined') delete _swingRuleExtraDist[rid];
        markSimDirty();
        return;
      }

      const regBtn = e.target.closest('[data-sr-toggle-region]');
      if (regBtn) {
        const rid = regBtn.getAttribute('data-sr-toggle-region');
        const reg = regBtn.getAttribute('data-region');
        if (updateRuleById(rid, (r) => {
          const list = Array.isArray(r.regions) ? r.regions.slice() : [];
          const idx = list.indexOf(reg);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(reg);
          return { ...r, regions: list };
        })) {
          markSimDirty();
        }
        return;
      }

      const allRegBtn = e.target.closest('[data-sr-all-regions]');
      if (allRegBtn) {
        const rid = allRegBtn.getAttribute('data-sr-all-regions');
        const allRegs = typeof SIM_GEO_REGIONS !== 'undefined'
          ? SIM_GEO_REGIONS
          : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
        if (updateRuleById(rid, (r) => {
          const curLen = Array.isArray(r.regions) ? r.regions.filter((x) => allRegs.includes(x)).length : 0;
          return { ...r, regions: curLen === allRegs.length ? [] : allRegs.slice() };
        })) {
          markSimDirty();
        }
        return;
      }

      const tierBtn = e.target.closest('[data-sr-toggle-tier]');
      if (tierBtn) {
        const rid = tierBtn.getAttribute('data-sr-toggle-tier');
        const tid = tierBtn.getAttribute('data-tier');
        if (updateRuleById(rid, (r) => {
          const list = Array.isArray(r.tiers) ? r.tiers.slice() : [];
          const idx = list.indexOf(tid);
          if (idx >= 0) list.splice(idx, 1);
          else list.push(tid);
          return { ...r, tiers: list };
        })) {
          markSimDirty();
        }
        return;
      }

      const allTierBtn = e.target.closest('[data-sr-all-tiers]');
      if (allTierBtn) {
        const rid = allTierBtn.getAttribute('data-sr-all-tiers');
        const allTierIds = typeof SIM_DEMO_TIERS !== 'undefined'
          ? SIM_DEMO_TIERS.map((t) => t.id)
          : ['metropol', 'sehir', 'kucukSehir', 'karma', 'kirsal'];
        if (updateRuleById(rid, (r) => {
          const curLen = Array.isArray(r.tiers) ? r.tiers.filter((x) => allTierIds.includes(x)).length : 0;
          return { ...r, tiers: curLen === allTierIds.length ? [] : allTierIds.slice() };
        })) {
          markSimDirty();
        }
      }
    });
  }

  const battlesEl = document.getElementById('simSeatBattlesContainer');
  if (battlesEl) {
    const refreshBattles = () => {
      if (typeof renderSimSeatBattles === 'function') renderSimSeatBattles();
    };
    battlesEl.addEventListener('change', (e) => {
      if (e.target.closest('#simBattlePartyFilterSel')) {
        state.simBattlePartyFilter = e.target.value;
        refreshBattles();
      } else if (e.target.closest('#simBattleRegionFilterSel')) {
        state.simBattleRegionFilter = e.target.value;
        refreshBattles();
      } else if (e.target.closest('#simBattleSortSel')) {
        state.simBattleSortBy = e.target.value;
        refreshBattles();
      } else if (e.target.closest('#simBattleCloseOnlyChk')) {
        state.simBattleCloseOnly = Boolean(e.target.checked);
        refreshBattles();
      }
    });
    let battleSearchTimer = null;
    battlesEl.addEventListener('input', (e) => {
      const sInp = e.target.closest('#simBattleSearchInput');
      if (!sInp) return;
      state.simBattleSearch = sInp.value;
      clearTimeout(battleSearchTimer);
      battleSearchTimer = setTimeout(() => {
        const active = document.getElementById('simBattleSearchInput');
        const selStart = active ? (active.selectionStart ?? active.value.length) : state.simBattleSearch.length;
        const wasFocused = active && document.activeElement === active;
        refreshBattles();
        if (wasFocused) {
          const nextInp = document.getElementById('simBattleSearchInput');
          if (nextInp) {
            nextInp.focus();
            try { nextInp.setSelectionRange(selStart, selStart); } catch (_) {}
          }
        }
      }, 100);
    });
    battlesEl.addEventListener('click', (e) => {
      if (e.target.closest('#simBattleShowAllBtn')) {
        state.simBattleShowAll = !state.simBattleShowAll;
        refreshBattles();
        return;
      }
      const expBtn = e.target.closest('[data-sim-battle-expand]');
      if (expBtn) {
        const uid = expBtn.getAttribute('data-sim-battle-expand');
        state.simBattleExpandedUnitId = state.simBattleExpandedUnitId === uid ? null : uid;
        refreshBattles();
        return;
      }
      const mapBtn = e.target.closest('[data-sim-battle-open-map]');
      if (mapBtn) {
        const [pidStr, regId] = (mapBtn.getAttribute('data-sim-battle-open-map') || '').split('|');
        const pid = Number(pidStr);
        if (pid) {
          selectProvince(pid, null, true, regId || null);
          document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      const distBtn = e.target.closest('[data-sim-battle-focus-dist]');
      if (distBtn) {
        const [pidStr, distId] = (distBtn.getAttribute('data-sim-battle-focus-dist') || '').split('|');
        const pid = Number(pidStr);
        if (pid && distId) {
          selectProvinceAndDistrict(pid, distId);
          document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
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

  // 81 il tablosu arama & filtre & Parti/İttifak görünümü
  let tableSearchTimer = null;
  document.getElementById('tableSearchInput').addEventListener('input', (e) => {
    state.tableSearch = e.target.value;
    clearTimeout(tableSearchTimer);
    tableSearchTimer = setTimeout(() => {
      renderTableBody();
    }, 100);
  });
  document.getElementById('tableFilterSelect').addEventListener('change', (e) => {
    state.tableFilter = e.target.value;
    renderTableBody();
  });
  document.querySelectorAll('.sim-table-entity-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-sim-table-entity') === 'alliance' ? 'alliance' : 'party';
      if (state.tableEntityMode === nextMode) return;
      state.tableEntityMode = nextMode;
      renderMapSideResultsPanel();
      renderDistrictDemoPanel();
      renderTableBody();
    });
  });
  document.querySelectorAll('.sim-table-sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSort = btn.getAttribute('data-sim-table-sort') === 'seats' ? 'seats' : 'vote';
      if (state.tableSortBy === nextSort) return;
      state.tableSortBy = nextSort;
      renderSummaryCards();
      renderMapSideResultsPanel();
    });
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
  document.querySelectorAll('.pres-winner-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.getAttribute('data-pres-winner-style');
      if (nextStyle !== 'default' && nextStyle !== 'solid' && nextStyle !== 'intensity') return;
      state.presMapMode = 'winner';
      state.presMapWinnerStyle = nextStyle;
      renderSummaryCards();
      updateMapVisuals();
      renderProvinceDetail();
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
    'renderMainMapWinnerLegend', 'renderMainMapPartyLegend', 'renderMainMapAllianceLegend', 'renderMainMapPresLegend', 'renderParliamentHemicycle', 'toggleDiagramCoalitionEntity',
    'addSimCoalitionGroup', 'removeSimCoalitionGroup', 'selectSimCoalitionGroup', 'setSimCoalitionGroupParties', 'setSimCoalitionGroupColor', 'setActiveSimCoalitionParties', 'setActiveSimCoalitionLeader',
    'showMapTooltip', 'showDistrictTooltip',
  ];
  const liveFns = [
    'updatePartyControlsUI', 'updateTurnoutUI', 'updateSwingBlendUI', 'updateUncertaintyUI', 'renderVoteGroupsUI',
    'renderAlliancesUI', 'renderBaseMergesUI', 'renderJointListsUI',
    'renderPresidentialStudio', 'renderPresidentialRunoffPanel', 'renderAddPartyDrawer',
    'renderSimSwingStudioControls', 'syncSimSwingControlsInPlace', 'renderDiagramOrderSidebar',
  ];
  for (const name of resultFns) {
    const orig = window[name];
    if (typeof orig === 'function') window[name] = function (...args) { return withSimState(orig, args); };
  }
  for (const sName of ['renderSimSwingStudioShell', 'renderSimSeatBattlesShell', 'renderSimSeatBattles']) {
    const origFn = window[sName];
    if (typeof origFn === 'function') {
      window[sName] = function (...args) {
        if (!state.simHasRun) return origFn.apply(null, args);
        return withSimState(origFn, args);
      };
    }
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
    if (typeof renderDiagramOrderSidebar === 'function') renderDiagramOrderSidebar(state.sim);
    updateSimStatusUI();
    document.querySelectorAll('[data-run-sim]').forEach((btn) => btn.addEventListener('click', runSimulationAndRender));

    if (typeof initMonteCarloUI === 'function') initMonteCarloUI();
    if (typeof initExportModal === 'function') initExportModal();

    // Ekran düğmeleri (başlıkta: Simülasyon / Model Ayarları / Monte Carlo / Seçim Gecesi)
    document.getElementById('modelSettingsBtn')?.addEventListener('click', () => setAppView('modelSettings'));
    document.getElementById('simulationViewBtn')?.addEventListener('click', () => setAppView('simulation'));
    document.getElementById('monteCarloViewBtn')?.addEventListener('click', () => setAppView('monteCarlo'));
    document.getElementById('electionNightViewBtn')?.addEventListener('click', () => setAppView('electionNight'));
    setMobileSimPane(state.mobileSimPane || 'results', { animate: false, scrollBehavior: 'none' });
    setAppView('simulation');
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
