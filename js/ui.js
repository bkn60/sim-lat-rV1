'use strict';

function uiIsDigerId(id) {
  return id === 'diger' || id === 'solo_diger';
}

function uiDigerLastCmpById(aId, bId) {
  return (uiIsDigerId(aId) ? 1 : 0) - (uiIsDigerId(bId) ? 1 : 0);
}

function uiPickNonDiger(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item && !uiIsDigerId(item.id)) return item;
  }
  return list[0] || null;
}

const _barSegmentExitTimers = typeof WeakMap === 'function' ? new WeakMap() : null;
const _barSegmentSlideAnims = typeof WeakMap === 'function' ? new WeakMap() : null;

function prefersBarReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Yığılmış oy / sandalye çubuğu segmentlerini DOM düğümlerini yeniden kullanacak şekilde günceller.
 * Genişlik değişimlerini CSS transition ile, sıra değişimlerini ise FLIP kayma (slide) animasyonu ile akıcı oynatır.
 */
function syncStackedBarSegments(barEl, segments, options = {}) {
  if (!barEl) return;
  const list = Array.isArray(segments) ? segments : [];
  const defaultClass =
    options.defaultClass ||
    'h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden vote-dist-segment border-r border-white/25';

  // Boş yer tutucu gibi segId taşımayan çocukları temizle
  Array.from(barEl.children).forEach((child) => {
    if (!child.dataset || !child.dataset.segId) {
      child.remove();
    }
  });

  if (list.length === 0 && options.emptyHtml) {
    Array.from(barEl.children).forEach((child) => {
      if (_barSegmentExitTimers && _barSegmentExitTimers.has(child)) {
        clearTimeout(_barSegmentExitTimers.get(child));
        _barSegmentExitTimers.delete(child);
      }
      if (_barSegmentSlideAnims && _barSegmentSlideAnims.has(child)) {
        try {
          _barSegmentSlideAnims.get(child).cancel();
        } catch (err) {}
        _barSegmentSlideAnims.delete(child);
      }
    });
    barEl.innerHTML = options.emptyHtml;
    return;
  }

  const existingMap = new Map();
  Array.from(barEl.children).forEach((child) => {
    const id = child.dataset?.segId;
    if (id) existingMap.set(id, child);
  });

  const animateNewFromZero = existingMap.size > 0;
  const canAnimateSlide =
    animateNewFromZero &&
    !prefersBarReducedMotion() &&
    typeof barEl.getBoundingClientRect === 'function' &&
    barEl.offsetWidth > 0;

  // FLIP "First": mevcut görsel konumları oku ve devam eden slide animasyonunu sıfırla
  const oldLeftMap = new Map();
  if (canAnimateSlide) {
    existingMap.forEach((el) => {
      if (typeof el.getBoundingClientRect === 'function') {
        oldLeftMap.set(el, el.getBoundingClientRect().left);
      }
    });
    existingMap.forEach((el) => {
      if (_barSegmentSlideAnims && _barSegmentSlideAnims.has(el)) {
        try {
          _barSegmentSlideAnims.get(el).cancel();
        } catch (err) {}
        _barSegmentSlideAnims.delete(el);
      }
    });
  }

  const activeIds = new Set();
  const desiredNodes = [];
  const newEntries = [];

  for (let i = 0; i < list.length; i++) {
    const seg = list[i];
    const id = String(seg.id);
    activeIds.add(id);
    const isLast = i === list.length - 1;
    const widthStr = `${Math.max(0, Number(seg.pct) || 0).toFixed(3)}%`;
    const cls = seg.className || defaultClass;
    const labelTxt = seg.label || '';
    const titleTxt = seg.title || '';

    let el = existingMap.get(id);
    if (el) {
      if (_barSegmentExitTimers && _barSegmentExitTimers.has(el)) {
        clearTimeout(_barSegmentExitTimers.get(el));
        _barSegmentExitTimers.delete(el);
      }
      if (el.dataset.segExiting) delete el.dataset.segExiting;
      el.className = cls;
      el.style.backgroundColor = seg.color || '';
      el.style.opacity = '1';
      el.style.pointerEvents = '';
      el.style.borderRightWidth = isLast ? '0px' : '';
      el.style.paddingLeft = '';
      el.style.paddingRight = '';
      el.title = titleTxt;
      if (el.textContent !== labelTxt) el.textContent = labelTxt;
      el.style.width = widthStr;
    } else {
      el = document.createElement('div');
      el.dataset.segId = id;
      el.className = cls;
      el.style.backgroundColor = seg.color || '';
      el.style.borderRightWidth = isLast ? '0px' : '';
      el.title = titleTxt;
      el.textContent = labelTxt;
      if (animateNewFromZero) {
        el.style.width = '0%';
        el.style.opacity = '0';
        newEntries.push({ el, widthStr });
      } else {
        el.style.width = widthStr;
        el.style.opacity = '1';
      }
    }
    desiredNodes.push(el);
  }

  // Sıralamayı koru — sırası değişmeyen mevcut düğümlere dokunma (CSS transition kesilmez)
  const canMoveBefore = typeof barEl.moveBefore === 'function';
  let cursor = barEl.firstElementChild;
  for (let i = 0; i < desiredNodes.length; i++) {
    const node = desiredNodes[i];
    while (cursor && cursor.dataset && cursor.dataset.segExiting === '1') {
      cursor = cursor.nextElementSibling;
    }
    if (cursor === node) {
      cursor = cursor.nextElementSibling;
    } else if (canMoveBefore && node.parentNode === barEl) {
      barEl.moveBefore(node, cursor || null);
    } else {
      barEl.insertBefore(node, cursor || null);
    }
  }

  // Artık listede olmayan segmentleri 0 genişliğe indirip kaldır
  existingMap.forEach((el, id) => {
    if (activeIds.has(id)) return;
    el.dataset.segExiting = '1';
    el.style.width = '0%';
    el.style.opacity = '0';
    el.style.borderRightWidth = '0px';
    el.style.paddingLeft = '0px';
    el.style.paddingRight = '0px';
    el.style.pointerEvents = 'none';
    el.textContent = '';
    if (_barSegmentExitTimers) {
      if (_barSegmentExitTimers.has(el)) clearTimeout(_barSegmentExitTimers.get(el));
      const tid = setTimeout(() => {
        if (el.dataset && el.dataset.segExiting === '1' && el.parentNode === barEl) {
          el.remove();
        }
        _barSegmentExitTimers.delete(el);
      }, 500);
      _barSegmentExitTimers.set(el, tid);
    } else {
      el.remove();
    }
  });

  // Yeni eklenen segmentleri 0%'dan hedef genişliğe + hafif yatay kaymayla aç
  if (newEntries.length > 0) {
    void barEl.offsetWidth;
    for (let i = 0; i < newEntries.length; i++) {
      const { el, widthStr } = newEntries[i];
      el.style.width = widthStr;
      el.style.opacity = '1';
      if (canAnimateSlide && typeof el.animate === 'function') {
        try {
          const enterAnim = el.animate(
            [{ transform: 'translateX(-10px)' }, { transform: 'translateX(0px)' }],
            { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
          if (_barSegmentSlideAnims) {
            _barSegmentSlideAnims.set(el, enterAnim);
            enterAnim.onfinish = () => {
              if (_barSegmentSlideAnims.get(el) === enterAnim) _barSegmentSlideAnims.delete(el);
            };
          }
        } catch (err) {}
      }
    }
  }

  // FLIP "Last + Invert + Play": sıra değişiminde konumları kayan segmentleri akıcı kaydır
  if (canAnimateSlide && oldLeftMap.size > 0) {
    const pendingSlides = [];
    for (let i = 0; i < desiredNodes.length; i++) {
      const el = desiredNodes[i];
      if (!oldLeftMap.has(el) || typeof el.animate !== 'function') continue;
      const dx = oldLeftMap.get(el) - el.getBoundingClientRect().left;
      if (Math.abs(dx) >= 1.5) {
        pendingSlides.push({ el, dx });
      }
    }
    for (let i = 0; i < pendingSlides.length; i++) {
      const { el, dx } = pendingSlides[i];
      try {
        const anim = el.animate(
          [
            { transform: `translateX(${dx.toFixed(1)}px)` },
            { transform: 'translateX(0px)' },
          ],
          {
            duration: 480,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
        if (_barSegmentSlideAnims) {
          _barSegmentSlideAnims.set(el, anim);
          anim.onfinish = () => {
            if (_barSegmentSlideAnims.get(el) === anim) _barSegmentSlideAnims.delete(el);
          };
        }
      } catch (err) {}
    }
  }
}
if (typeof window !== 'undefined') {
  window.syncStackedBarSegments = syncStackedBarSegments;
}

const _rankFlipStore = typeof WeakMap === 'function' ? new WeakMap() : null;

function captureRankSnapshot(hostEl, slotKey, scopeKey, listSelector = null) {
  if (!hostEl || prefersBarReducedMotion()) return null;
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const prevListEl = listSelector ? hostEl.querySelector(listSelector) : hostEl;
  const hostMap = _rankFlipStore ? _rankFlipStore.get(hostEl) : null;
  const prevState = hostMap ? hostMap.get(slotKey) : null;

  if (!prevListEl || !prevState || prevState.scopeKey !== scopeKey) {
    return { hostEl, slotKey, scopeKey, listSelector, prevOrderKey: null, rects: null, prevIndexMap: null, inFlight: null, now };
  }
  if (typeof prevListEl.getClientRects === 'function' && prevListEl.getClientRects().length === 0) {
    return { hostEl, slotKey, scopeKey, listSelector, prevOrderKey: prevState.orderKey, rects: null, prevIndexMap: null, inFlight: null, now };
  }

  const rects = new Map();
  const prevIndexMap = new Map();
  const children = Array.from(prevListEl.children);
  let idx = 0;
  for (let i = 0; i < children.length; i++) {
    const el = children[i];
    const id = el.dataset?.rankId;
    if (!id || typeof el.getBoundingClientRect !== 'function') continue;
    const r = el.getBoundingClientRect();
    rects.set(id, { left: r.left, top: r.top });
    prevIndexMap.set(id, idx++);
  }

  const inFlight = new Map();
  if (prevState.anims) {
    prevState.anims.forEach((entry, id) => {
      if (now < entry.endTime) {
        inFlight.set(id, { endTime: entry.endTime, rankDelta: entry.rankDelta });
      }
    });
  }

  return {
    hostEl,
    slotKey,
    scopeKey,
    listSelector,
    prevOrderKey: prevState.orderKey,
    rects,
    prevIndexMap,
    inFlight,
    now,
  };
}

function playRankSnapshot(snap, options = {}) {
  if (!snap || !snap.hostEl) return;
  const listEl = snap.listSelector ? snap.hostEl.querySelector(snap.listSelector) : snap.hostEl;
  let hostMap = _rankFlipStore ? _rankFlipStore.get(snap.hostEl) : null;
  if (_rankFlipStore && !hostMap) {
    hostMap = new Map();
    _rankFlipStore.set(snap.hostEl, hostMap);
  }

  if (!listEl) {
    if (hostMap) hostMap.delete(snap.slotKey);
    return;
  }

  const items = Array.from(listEl.children).filter((el) => el.dataset && el.dataset.rankId);
  const newOrderIds = items.map((el) => el.dataset.rankId);
  const newOrderKey = newOrderIds.join('|');
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

  if (
    !snap.rects ||
    snap.rects.size === 0 ||
    (typeof listEl.getClientRects === 'function' && listEl.getClientRects().length === 0)
  ) {
    if (hostMap) {
      hostMap.set(snap.slotKey, { scopeKey: snap.scopeKey, orderKey: newOrderKey, anims: new Map() });
    }
    return;
  }

  const orderChanged = snap.prevOrderKey !== newOrderKey;
  if (!orderChanged && (!snap.inFlight || snap.inFlight.size === 0)) {
    if (hostMap) {
      hostMap.set(snap.slotKey, { scopeKey: snap.scopeKey, orderKey: newOrderKey, anims: new Map() });
    }
    return;
  }

  const newRects = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    newRects[i] = typeof items[i].getBoundingClientRect === 'function' ? items[i].getBoundingClientRect() : null;
  }

  const duration = Number(options.duration) > 0 ? Number(options.duration) : 440;
  const pending = [];
  const entering = [];
  const nextAnims = new Map();

  for (let i = 0; i < items.length; i++) {
    const el = items[i];
    const id = el.dataset.rankId;
    const nr = newRects[i];
    if (!nr || typeof el.animate !== 'function') continue;

    const pr = snap.rects.get(id);
    const prevIdx = snap.prevIndexMap ? snap.prevIndexMap.get(id) : undefined;
    if (!pr) {
      if (orderChanged) entering.push(el);
      continue;
    }

    const dx = pr.left - nr.left;
    const dy = pr.top - nr.top;
    const dist = Math.hypot(dx, dy);
    const rankDelta = prevIdx !== undefined ? prevIdx - i : 0;

    if (orderChanged) {
      if (rankDelta !== 0 || dist >= 4) {
        pending.push({
          el,
          nr,
          dx,
          dy,
          duration,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          rankDelta,
          isResumed: false,
        });
        nextAnims.set(id, { endTime: now + duration, rankDelta });
      }
    } else {
      const inf = snap.inFlight ? snap.inFlight.get(id) : null;
      if (inf && now < inf.endTime && dist >= 1) {
        const remaining = Math.max(60, inf.endTime - now);
        pending.push({
          el,
          nr,
          dx,
          dy,
          duration: remaining,
          easing: 'ease-out',
          rankDelta: 0,
          isResumed: true,
        });
        nextAnims.set(id, { endTime: inf.endTime, rankDelta: inf.rankDelta });
      }
    }
  }

  if (hostMap) {
    hostMap.set(snap.slotKey, { scopeKey: snap.scopeKey, orderKey: newOrderKey, anims: nextAnims });
  }

  const isLargeList = items.length > 36;
  const vh = typeof window !== 'undefined' ? (window.innerHeight || 900) : 900;
  for (let i = 0; i < pending.length; i++) {
    const { el, nr, dx, dy, duration: animDur, easing, rankDelta, isResumed } = pending[i];
    if (isLargeList) {
      const nearViewport = nr.bottom >= -120 && nr.top <= vh + 120;
      const prevTop = nr.top + dy;
      const prevNear = prevTop + nr.height >= -120 && prevTop <= vh + 120;
      if (!nearViewport && !prevNear) continue;
    }
    try {
      el.animate(
        [
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
          { transform: 'translate3d(0px, 0px, 0)' },
        ],
        { duration: animDur, easing }
      );
      if (rankDelta !== 0 && !isResumed && options.highlight !== false) {
        if (el.tagName === 'TR') {
          el.animate([{ opacity: 0.86 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
          const flashCls = rankDelta > 0 ? 'rank-row-flash-up' : 'rank-row-flash-down';
          const hadFlash = el.classList.contains('rank-row-flash-up') || el.classList.contains('rank-row-flash-down');
          el.classList.remove('rank-row-flash-up', 'rank-row-flash-down');
          if (el._rankFlashTimer) clearTimeout(el._rankFlashTimer);
          if (hadFlash && typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => el.classList.add(flashCls));
          } else {
            el.classList.add(flashCls);
          }
          el._rankFlashTimer = setTimeout(() => {
            el.classList.remove('rank-row-flash-up', 'rank-row-flash-down');
            el._rankFlashTimer = null;
          }, 840);
        } else {
          const glow =
            rankDelta > 0
              ? 'inset 0 0 0 1.5px rgba(16, 185, 129, 0.55), 0 4px 12px rgba(16, 185, 129, 0.14)'
              : 'inset 0 0 0 1.5px rgba(244, 63, 94, 0.42)';
          el.animate(
            [{ boxShadow: glow }, { boxShadow: 'inset 0 0 0 0px transparent' }],
            { duration: 640, easing: 'ease-out' }
          );
        }
      }
    } catch (err) {}
  }

  for (let i = 0; i < entering.length; i++) {
    try {
      entering[i].animate(
        [
          { opacity: 0, transform: 'translate3d(0px, 6px, 0)' },
          { opacity: 1, transform: 'translate3d(0px, 0px, 0)' },
        ],
        { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    } catch (err) {}
  }
}

function animateRankReorder(containerEl, scopeKey, renderFn, options = {}) {
  if (!containerEl) {
    if (typeof renderFn === 'function') renderFn();
    return;
  }
  const slotKey = options.slotKey || 'default';
  const snap = captureRankSnapshot(containerEl, slotKey, scopeKey, options.listSelector || null);
  if (typeof renderFn === 'function') renderFn();
  playRankSnapshot(snap, options);
}

if (typeof window !== 'undefined') {
  window.captureRankSnapshot = captureRankSnapshot;
  window.playRankSnapshot = playRankSnapshot;
  window.animateRankReorder = animateRankReorder;
}

/*************************************************************************
 * 9. PARTİ KONTROLLERİ, BELİRSİZLİK VE İTTİFAK YÖNETİMİ ARAYÜZÜ
 *************************************************************************/
function renderAddPartyDrawer() {
  const drawer = document.getElementById('addPartyDrawer');
  const countBadge = document.getElementById('inactivePartiesCountBadge');
  const listEl = document.getElementById('inactivePartiesList');
  const searchEl = document.getElementById('addPartySearchInput');

  const inactive = getInactiveParties();
  if (countBadge) countBadge.textContent = String(inactive.length);
  if (!drawer || !listEl) return;

  drawer.classList.toggle('hidden', !state.addPartyDrawerOpen);
  if (searchEl && document.activeElement !== searchEl && searchEl.value !== (state.addPartySearch || '')) {
    searchEl.value = state.addPartySearch || '';
  }

  if (!state.addPartyDrawerOpen) return;
  renderCustomPartiesPanel();

  const q = typeof normalizeTrName === 'function' ? normalizeTrName(state.addPartySearch || '') : String(state.addPartySearch || '').toLowerCase();
  const filtered = inactive.filter((p) => {
    if (!q) return true;
    const nShort = typeof normalizeTrName === 'function' ? normalizeTrName(p.short) : p.short.toLowerCase();
    const nName = typeof normalizeTrName === 'function' ? normalizeTrName(p.name) : p.name.toLowerCase();
    return nShort.includes(q) || nName.includes(q) || p.id.includes(q);
  });

  if (inactive.length === 0) {
    listEl.innerHTML = `<div class="text-[11px] text-emerald-900/75 py-1">Tüm partiler şu an aktif durumda.</div>`;
    return;
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="text-[11px] text-slate-500 py-1">Aramanızla eşleşen pasif parti bulunamadı.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((p) => {
      const baseTxt = `%${p.base.toFixed(2)}`;
      return `
        <button
          type="button"
          data-activate-party="${p.id}"
          title="${escapeHtml(p.name)} (Baz: ${baseTxt}) — Eklemek için tıklayın"
          class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-emerald-600 hover:text-white text-slate-800 border border-slate-200/90 hover:border-emerald-600 text-[10.5px] font-bold transition group"
        >
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
          <span>${escapeHtml(p.short)}</span>
          <span class="text-[9.5px] font-semibold text-slate-400 group-hover:text-emerald-100">${baseTxt}</span>
          <span class="text-emerald-600 group-hover:text-white font-black">+</span>
        </button>
      `;
    })
    .join('');
}

/** Oluşturulan partiler paneli (Parti Ekle çekmecesinde): ad, kısa ad, renk, taban, kaynaklar. */
function renderCustomPartiesPanel() {
  const el = document.getElementById('customPartiesPanel');
  if (!el) return;
  const cps = getCustomParties();
  // Kaynakların o anki ülke geneli hesap bazları (katılım dahil, oluşturulan partiler eklenmeden önce)
  let natSrc = {};
  let natCustom = {};
  try {
    const sm = computeTurnoutAdjustedData(getTurnoutSettings()).summary;
    natSrc = sm.customNatSrc || {};
    natCustom = sm.customNatBase || {};
  } catch (err) {
    natSrc = {};
  }
  const srcOptions = PARTIES.filter((p) => !p.isCustom);
  const inp =
    'px-1.5 py-0.5 rounded-md border border-slate-200/90 bg-white text-[10.5px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500';
  const cards = cps
    .map((cp) => {
      const srcIds = Object.keys(cp.sources || {}).filter((pid) => PARTY_MAP[pid]);
      const total = srcIds.reduce((a, pid) => a + (Number(cp.sources[pid]) || 0), 0);
      const w = getCustomPartySourceWeights(cp);
      const rows = srcIds
        .map((pid) => {
          const p = PARTY_MAP[pid];
          const pts = (Number(cp.base) || 0) * (w[pid] || 0);
          const n = natSrc[pid] || 0;
          const frac = n > 1e-9 ? (pts / n) * 100 : null;
          return `<div class="text-[10.5px]">
              <div class="flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
                <span class="font-bold text-slate-800 min-w-0 truncate" title="${escapeHtml(p.name)}${isPartyActive(pid) ? '' : ' (pasif)'}">${escapeHtml(p.short)}${isPartyActive(pid) ? '' : ' <span class="text-[8.5px] font-semibold text-slate-400">pasif</span>'}</span>
                <span class="ml-auto inline-flex items-center gap-0.5 shrink-0">
                  <input type="number" min="0" max="100" step="1" value="${fmtSharePct(Number(cp.sources[pid]) || 0)}" data-cp-id="${cp.id}" data-cp-field="src-pct" data-cp-src="${pid}" class="w-14 ${inp} text-right tabular-nums" aria-label="${escapeHtml(p.short)} kaynak payı (%)" />
                  <span class="text-slate-500">%</span>
                  <button type="button" data-cp-src-remove="${pid}" data-cp-id="${cp.id}" class="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50" title="Kaynağı çıkar (payı kalanlara dağıtılır)">✕</button>
                </span>
              </div>
              <div class="pl-3.5 text-[9.5px] text-slate-500 tabular-nums leading-snug">${pts.toFixed(2)} puan${
                frac !== null ? ` = ${escapeHtml(p.short)} ülke geneli oyunun %${frac.toFixed(2)} kadarı (her il ve ilçede)` : ' · bu partinin ülke bazı 0'
              }</div>
            </div>`;
        })
        .join('');
      const avail = srcOptions.filter((p) => !srcIds.includes(p.id));
      const totalNote =
        srcIds.length === 0
          ? '<span class="text-amber-700 font-bold">Kaynak seçilmedi: Diğer kaynak sayılır.</span>'
          : Math.abs(total - 100) > 0.05
            ? `<span class="text-amber-700 font-bold">Toplam %${fmtSharePct(total)} → %100'e oranlanır.</span>`
            : '<span class="text-emerald-800">Toplam %100</span>';
      return `<div class="p-2.5 ui-inner-card space-y-1.5" data-cp-card="${cp.id}">
          <div class="flex items-center gap-1.5">
            <input type="color" value="${cp.color}" data-cp-id="${cp.id}" data-cp-field="color" class="color-dot-input w-3.5 h-3.5 shrink-0" aria-label="Renk" />
            <input type="text" value="${escapeHtml(cp.short)}" maxlength="8" data-cp-id="${cp.id}" data-cp-field="short" class="w-16 ${inp} font-extrabold" aria-label="Kısa ad" />
            <input type="text" value="${escapeHtml(cp.name)}" maxlength="48" data-cp-id="${cp.id}" data-cp-field="name" class="flex-1 min-w-0 ${inp}" aria-label="Parti adı" />
            <button type="button" data-cp-delete="${cp.id}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Partiyi sil (hedefi Diğer'e aktarılır)">✕</button>
          </div>
          <div class="flex items-center justify-between gap-1.5 text-[10.5px] font-bold text-slate-700">
            <span>Taban (ülke geneli, hesap)</span>
            <span class="inline-flex items-center gap-0.5 shrink-0">
              <input type="number" min="0.01" max="50" step="0.05" value="${Number(cp.base)}" data-cp-id="${cp.id}" data-cp-field="base" class="w-16 ${inp} text-right tabular-nums" aria-label="Taban (%)" />
              <span class="text-slate-500">%</span><span class="w-4"></span>
            </span>
          </div>
          <div class="text-[9.5px] text-slate-500 leading-snug">100'e dengeleme sonrası hesapta ülke geneli: <strong class="text-slate-700 tabular-nums">%${(natCustom[cp.id] || 0).toFixed(2)}</strong> · 2023 bazı 0 · hedef oy üstteki listeden (0'dan başlar)</div>
          <div class="space-y-1">${rows}</div>
          <div class="text-[9.5px]">${totalNote}</div>
          ${
            avail.length
              ? `<select data-cp-id="${cp.id}" data-cp-field="src-add" class="w-full min-w-0 ${inp} border-dashed">
                  <option value="">+ Kaynak parti ekle...</option>
                  ${avail.map((p) => `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}${isPartyActive(p.id) ? '' : ' (pasif)'}</option>`).join('')}
                </select>`
              : ''
          }
        </div>`;
    })
    .join('');
  el.innerHTML = `
    <div class="flex items-center justify-between gap-1.5">
      <span class="text-[11px] font-extrabold text-emerald-950">Oluşturulan Partiler${cps.length ? ` (${cps.length})` : ''}</span>
      <button type="button" data-cp-create="1" class="text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition shadow-xs">+ Parti Oluştur</button>
    </div>
    ${cards}
    <p class="text-[9.5px] text-emerald-900/80 leading-snug">
      Tabanı kaynak partilerden türetilir: kaynağın payı kadar puan, o kaynağın ülke geneli (katılım dahil hesap) oyunun aynı oranı olarak her il ve ilçede partiye yazılır. Kaynakların bazından düşülmez, satır sonra %100'e dengelenir (yeni partiler dahil herkes aynı oranda küçülür). Bu dengeleme yalnızca parti seviyesindedir: kümeler, bölmeler ve gruplar arası hesap yeni partiler yokmuş gibi bazlarla yapılır, yeni parti grupların yalnızca yeni kısmını etkiler. Hedef 0'dan başlar; ittifaklara eklenebilir, gruplara kaynaklarının yeni taraftaki üyeliğine göre otomatik girer (grupsuz kaynaktan gelen kısım o kaynağın tekil biriminde sayılır).
    </p>`;
}

function getOrderedPartyControlParties() {
  const activeParties = getActiveParties();
  const digerParty = activeParties.find((p) => p.id === 'diger') || null;
  const nonDiger = activeParties.filter((p) => p.id !== 'diger');
  const order = Array.isArray(state.partyInputOrder) ? state.partyInputOrder : [];
  if (order.length > 0) {
    const rankMap = new Map();
    order.forEach((id, idx) => {
      if (id && id !== 'diger' && !rankMap.has(id)) rankMap.set(id, idx);
    });
    const indexed = nonDiger.map((p, origIdx) => ({ p, origIdx, rank: rankMap.has(p.id) ? rankMap.get(p.id) : Infinity }));
    indexed.sort((a, b) => (a.rank - b.rank) || (a.origIdx - b.origIdx));
    const ordered = indexed.map((x) => x.p);
    if (digerParty) ordered.push(digerParty);
    return ordered;
  }
  return digerParty ? nonDiger.concat([digerParty]) : nonDiger;
}

function appendPartyToInputOrder(partyId) {
  if (!partyId || partyId === 'diger') return;
  const cur = getOrderedPartyControlParties()
    .filter((p) => p.id !== 'diger' && p.id !== partyId)
    .map((p) => p.id);
  cur.push(partyId);
  state.partyInputOrder = cur;
}

function removePartyFromInputOrder(partyId) {
  if (!Array.isArray(state.partyInputOrder) || !partyId) return;
  state.partyInputOrder = state.partyInputOrder.filter((id) => id !== partyId);
}

function movePartyInputRow(partyId, targetIndex) {
  if (!partyId || partyId === 'diger') return;
  const curIds = getOrderedPartyControlParties()
    .filter((p) => p.id !== 'diger')
    .map((p) => p.id);
  const from = curIds.indexOf(partyId);
  if (from < 0) return;
  const to = Math.max(0, Math.min(curIds.length - 1, Number(targetIndex)));
  if (from === to) return;

  const container = document.getElementById('partyControlsList');
  const snap =
    container && typeof captureRankSnapshot === 'function'
      ? captureRankSnapshot(container, 'partyControlsOrder', 'partyControlsOrder')
      : null;

  const [moved] = curIds.splice(from, 1);
  curIds.splice(to, 0, moved);
  state.partyInputOrder = curIds;

  buildPartyControlsOnce();
  updatePartyControlsUI();

  if (snap && typeof playRankSnapshot === 'function') {
    playRankSnapshot(snap, { duration: 280 });
  }
}

function bindPartyControlsOrderEventsOnce(container) {
  if (!container || container.__partyOrderBound) return;
  container.__partyOrderBound = true;

  let dragPartyId = null;

  const clearDropMarks = () => {
    container.querySelectorAll('[data-party-row]').forEach((row) => {
      row.style.boxShadow = '';
      row.style.opacity = '';
    });
  };

  const dropPos = (row, e) => {
    const r = row.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
  };

  container.addEventListener('click', (e) => {
    const upBtn = e.target.closest && e.target.closest('[data-party-move-up]');
    if (upBtn) {
      const pid = upBtn.getAttribute('data-party-move-up');
      const nonDigerIds = getOrderedPartyControlParties().filter((p) => p.id !== 'diger').map((p) => p.id);
      const idx = nonDigerIds.indexOf(pid);
      if (idx > 0) movePartyInputRow(pid, idx - 1);
      return;
    }
    const downBtn = e.target.closest && e.target.closest('[data-party-move-down]');
    if (downBtn) {
      const pid = downBtn.getAttribute('data-party-move-down');
      const nonDigerIds = getOrderedPartyControlParties().filter((p) => p.id !== 'diger').map((p) => p.id);
      const idx = nonDigerIds.indexOf(pid);
      if (idx >= 0 && idx < nonDigerIds.length - 1) movePartyInputRow(pid, idx + 1);
    }
  });

  container.addEventListener('dragstart', (e) => {
    const handle = e.target.closest && e.target.closest('[data-party-drag]');
    if (!handle) return;
    const pid = handle.getAttribute('data-party-drag');
    if (!pid || pid === 'diger') {
      e.preventDefault();
      return;
    }
    dragPartyId = pid;
    const row = handle.closest('[data-party-row]');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', pid);
      if (row && e.dataTransfer.setDragImage) {
        const r = row.getBoundingClientRect();
        e.dataTransfer.setDragImage(row, Math.min(20, Math.max(0, r.width / 8)), r.height / 2);
      }
    }
    if (row) row.style.opacity = '0.45';
  });

  container.addEventListener('dragover', (e) => {
    if (!dragPartyId) return;
    const row = e.target.closest && e.target.closest('[data-party-row]');
    if (!row) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const targetPid = row.getAttribute('data-party-row');
    container.querySelectorAll('[data-party-row]').forEach((r) => {
      if (r !== row) r.style.boxShadow = '';
    });
    if (targetPid === dragPartyId) {
      row.style.boxShadow = '';
      return;
    }
    // 'Diğer' her zaman en altta kalır; üzerine bırakılınca üstüne yerleştirilir
    const pos = targetPid === 'diger' ? 'before' : dropPos(row, e);
    row.style.boxShadow = pos === 'before' ? '0 -2.5px 0 0 #0284C7' : '0 2.5px 0 0 #0284C7';
  });

  container.addEventListener('drop', (e) => {
    if (!dragPartyId) return;
    const row = e.target.closest && e.target.closest('[data-party-row]');
    e.preventDefault();
    const srcId = dragPartyId;
    dragPartyId = null;
    clearDropMarks();
    if (!row) return;
    const targetPid = row.getAttribute('data-party-row');
    if (!targetPid || targetPid === srcId) return;
    const nonDigerIds = getOrderedPartyControlParties().filter((p) => p.id !== 'diger').map((p) => p.id);
    const from = nonDigerIds.indexOf(srcId);
    if (from < 0) return;
    let to;
    if (targetPid === 'diger') {
      to = nonDigerIds.length - 1;
    } else {
      to = nonDigerIds.indexOf(targetPid);
      if (to < 0) return;
      if (dropPos(row, e) === 'after') to += 1;
      if (from < to) to -= 1;
    }
    movePartyInputRow(srcId, to);
  });

  container.addEventListener('dragend', () => {
    dragPartyId = null;
    clearDropMarks();
  });
}

function buildPartyControlsOnce() {
  const container = document.getElementById('partyControlsList');
  if (!container) return;

  bindPartyControlsOrderEventsOnce(container);

  const activeParties = getOrderedPartyControlParties();
  const key = activeParties.map((p) => p.id).join(',');
  if (container.getAttribute('data-active-parties-key') === key && container.children.length > 0) {
    return;
  }
  container.setAttribute('data-active-parties-key', key);

  const effNatBase = state.sim?.effectiveNationalBase || computeEffectiveNationalBase();
  const njlPartnerInfo =
    typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo() : {};
  const nonDigerParties = activeParties.filter((p) => p.id !== 'diger');
  const canDeactivateMore = nonDigerParties.length > 1;
  const nonDigerIdxMap = new Map(nonDigerParties.map((p, idx) => [p.id, idx]));

  const digerManual = Boolean(state.digerManual);

  container.innerHTML = activeParties
    .map((p) => {
      const isDiger = p.id === 'diger';
      const ndIdx = nonDigerIdxMap.has(p.id) ? nonDigerIdxMap.get(p.id) : -1;
      const canMoveUp = !isDiger && ndIdx > 0;
      const canMoveDown = !isDiger && ndIdx >= 0 && ndIdx < nonDigerParties.length - 1;
      const njlInfo = njlPartnerInfo[p.id] || null;
      const isLocked = (isDiger && !digerManual) || Boolean(njlInfo);
      const bVal = effNatBase[p.id] ?? p.base;
      const tVal = njlInfo ? 0 : Number(state.targetVotes[p.id] ?? bVal) || 0;
      const mainShort = njlInfo && PARTY_MAP[njlInfo.mainPartyId] ? PARTY_MAP[njlInfo.mainPartyId].short : '';

      const orderControlsHtml = isDiger
        ? `<span class="w-[22px] flex items-center justify-center text-slate-300 shrink-0 select-none" title="Diğer her zaman en altta kalır" aria-hidden="true">
            <svg class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          </span>`
        : `<div class="inline-flex items-center gap-0.5 shrink-0 select-none">
            <span
              draggable="true"
              data-party-drag="${p.id}"
              class="cursor-grab active:cursor-grabbing text-slate-300 hover:text-slate-600 text-[12px] leading-none px-0.5 py-0.5 transition"
              title="Sürükleyerek sırayı değiştir"
              aria-hidden="true"
            >⠿</span>
            <div class="flex flex-col leading-none">
              <button
                type="button"
                data-party-move-up="${p.id}"
                ${canMoveUp ? '' : 'disabled'}
                class="text-[7px] leading-[0.95] text-slate-400 hover:text-slate-800 disabled:opacity-25 disabled:cursor-not-allowed px-0.5 transition"
                title="${escapeHtml(p.short)} yukarı taşı"
                aria-label="${escapeHtml(p.short)} yukarı taşı"
              >▲</button>
              <button
                type="button"
                data-party-move-down="${p.id}"
                ${canMoveDown ? '' : 'disabled'}
                class="text-[7px] leading-[0.95] text-slate-400 hover:text-slate-800 disabled:opacity-25 disabled:cursor-not-allowed px-0.5 transition"
                title="${escapeHtml(p.short)} aşağı taşı"
                aria-label="${escapeHtml(p.short)} aşağı taşı"
              >▼</button>
            </div>
          </div>`;

      const removeBtn =
        isDiger
          ? `<button
              type="button"
              data-diger-mode-toggle="1"
              aria-pressed="${digerManual ? 'true' : 'false'}"
              class="text-[9px] font-bold px-1.5 py-0.5 rounded border transition shrink-0 cursor-pointer ${digerManual ? 'bg-amber-100 hover:bg-amber-200/80 text-amber-900 border-amber-300' : 'bg-slate-200/80 hover:bg-slate-300/80 text-slate-600 border-slate-300/80'}"
              title="${digerManual ? 'Manuel mod: Diğer oyu elle girilir. Otomatik (100 − diğerleri) moda dönmek için tıkla.' : 'Otomatik mod: 100 − diğer partilerin toplamı. Elle girmek için tıkla.'}"
            >${digerManual ? 'Manuel' : 'Oto'}</button>`
          : `<button
              type="button"
              data-party-deactivate="${p.id}"
              ${!canDeactivateMore ? 'disabled' : ''}
              class="w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition shrink-0 ${!canDeactivateMore ? 'opacity-30 cursor-not-allowed' : ''}"
              title="${p.isCustom ? `Oluşturulan ${escapeHtml(p.short)} partisini sil (hedefi Diğer'e aktarılır)` : `${escapeHtml(p.short)} partisini çıkar (oyları Diğer havuzuna aktarılır)`}"
              aria-label="${escapeHtml(p.short)} partisini ${p.isCustom ? 'sil' : 'çıkar'}"
            >✕</button>`;

      return `
      <div class="rank-flip-item px-1.5 py-1.5 rounded-[9px] border ${njlInfo ? 'border-fuchsia-200/90 bg-fuchsia-50/35' : 'border-slate-200/90 bg-slate-50/50 hover:bg-white hover:border-slate-300'} transition space-y-1" data-party-row="${p.id}" data-rank-id="${p.id}">
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1 min-w-0">
            ${orderControlsHtml}
            <input
              type="color"
              data-party-color="${p.id}"
              value="${p.color}"
              class="color-dot-input w-3.5 h-3.5 shrink-0"
              title="${escapeHtml(p.short)} rengini değiştir"
              aria-label="${escapeHtml(p.short)} rengini değiştir"
            />
            <span class="text-xs font-extrabold text-slate-900 shrink-0 max-w-[5rem] truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.short)}</span>
            <span data-party-badge="${p.id}" class="text-[9.5px] font-bold px-1.5 py-0.5 rounded-md hidden"></span>
          </div>
          <div class="flex items-center gap-1 shrink-0 tabular-nums">
            <span data-party-base-lbl="${p.id}" class="text-[10px] text-slate-400 hidden sm:inline lg:hidden 2xl:inline" ${p.isCustom ? 'title="Oluşturulan parti: 2023 bazı 0; hesap tabanı kaynak partilerden türetilir"' : ''}>${njlInfo ? `→ ${escapeHtml(mainShort)}` : p.isCustom ? 'Baz: yeni' : `Baz: %${bVal.toFixed(1)}`}</span>
            <input
              type="number"
              min="0"
              max="${isDiger ? '100' : '80'}"
              step="0.1"
              data-party-num="${p.id}"
              value="${tVal.toFixed(1)}"
              ${isDiger ? (digerManual ? `title="Manuel: Diğer oyu elle girilir (2023 bazı: %${bVal.toFixed(1)})"` : 'readonly tabindex="-1" title="Otomatik: 100 − diğer partilerin toplamı"') : njlInfo ? `disabled readonly tabindex="-1" title="${escapeHtml(njlInfo.listName)} Ulusal Ortak Listesi'nde (${escapeHtml(mainShort)}) olduğu için oy girilemez"` : ''}
              class="w-16 px-1.5 py-0.5 text-right text-xs font-bold border rounded-lg focus:outline-none ${isLocked ? 'text-slate-400 bg-slate-100 border-slate-200 cursor-not-allowed' : 'text-slate-900 bg-white border-slate-200/90 focus:border-slate-400 focus:ring-2 focus:ring-slate-900'}"
            />
            <span data-party-sim="${p.id}" class="text-[10px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded-md w-12 text-right" title="Simülasyonda çıkan ülke geneli oy oranı"></span>
            ${removeBtn}
          </div>
        </div>
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-party-num]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const pid = inp.getAttribute('data-party-num');
      const njlMap = typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
      if ((pid === 'diger' && !state.digerManual) || njlMap[pid]) return;
      // Kutu yazım sırasında boşken (ör. sayıyı silip yenisini yazarken) partiyi 0'a çekme
      const raw = String(inp.value).replace(',', '.').trim();
      if (raw === '') return;
      const num = Number(raw);
      if (!Number.isFinite(num)) return;
      state.targetVotes[pid] = Math.max(0, Math.min(100, num));
      recomputeAndRender(pid);
    });
    inp.addEventListener('change', () => {
      const pid = inp.getAttribute('data-party-num');
      const njlMap = typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
      if (njlMap[pid]) {
        inp.value = '0.0';
        return;
      }
      inp.value = (Number(state.targetVotes[pid]) || 0).toFixed(1);
    });
  });

  container.querySelectorAll('[data-party-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      setPartyColor(inp.getAttribute('data-party-color'), inp.value, false);
    });
    inp.addEventListener('change', () => {
      setPartyColor(inp.getAttribute('data-party-color'), inp.value, true);
    });
  });

  container.querySelectorAll('[data-party-deactivate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deactivateParty(btn.getAttribute('data-party-deactivate'));
    });
  });

  container.querySelectorAll('[data-diger-mode-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof toggleDigerManualMode === 'function') toggleDigerManualMode();
    });
  });
}

function updatePartyControlsUI(activeInputPartyId = null) {
  const sim = state.sim;
  if (!sim) return;

  buildPartyControlsOnce();
  renderAddPartyDrawer();

  const activeParties = getActiveParties();
  const effNatBase = sim.effectiveNationalBase || computeEffectiveNationalBase();
  const effMergedMap = typeof getEffectivePassiveMergeMap === 'function' ? getEffectivePassiveMergeMap() : {};
  const njlPartnerInfo =
    typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo() : {};

  const digerManual = Boolean(state.digerManual);
  const total = activeParties
    .filter((p) => !njlPartnerInfo[p.id])
    .reduce((acc, p) => acc + Math.max(0, Number(state.targetVotes[p.id]) || 0), 0);
  const badge = document.getElementById('totalVoteBadge');
  const diff100 = Math.abs(total - 100);
  if (badge) {
    badge.textContent = `Toplam: %${total.toFixed(1)}`;
    badge.className =
      diff100 <= 0.15
        ? 'text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/90 tabular-nums'
        : 'text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-300/90 tabular-nums';
  }
  const mobBadge = document.getElementById('mobileTotalVoteBadge');
  if (mobBadge) {
    const mobTxt = mobBadge.querySelector('[data-mobile-total-text]');
    if (mobTxt) mobTxt.textContent = `%${total.toFixed(1)}`;
    mobBadge.className =
      diff100 <= 0.15
        ? 'inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/90 tabular-nums shrink-0'
        : 'inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-300/90 tabular-nums shrink-0';
  }
  const overEl = document.getElementById('totalOverWarning');
  if (overEl) {
    const over = total > 100.05;
    const under = digerManual && total < 99.95;
    overEl.classList.toggle('hidden', !over && !under);
    if (over) {
      const ex = ((10 * 100) / total).toFixed(2).replace('.', ',');
      overEl.textContent = digerManual
        ? `Girilen oranların toplamı %${total.toFixed(1).replace('.', ',')}. 100'ü aştığı için bütün hedefler aynı oranda küçültülerek toplam %100'e oranlanır (ör. %10 girilen bir parti %${ex} olarak hesaplanır).`
        : `Girilen oranların toplamı %${total.toFixed(1).replace('.', ',')}. 100'ü aştığı için Diğer %0 oldu ve bütün hedefler aynı oranda küçültülerek toplam %100'e indirildi (ör. %10 girilen bir parti %${ex} olarak hesaplanır).`;
    } else if (under) {
      if (total <= 1e-6) {
        overEl.textContent = "Girilen oranların toplamı %0,0. Hesaplamada partilerin 2023 baz oranları kullanılır.";
      } else {
        const ex = ((10 * 100) / total).toFixed(2).replace('.', ',');
        overEl.textContent = `Girilen oranların toplamı %${total.toFixed(1).replace('.', ',')}. Diğer manuel modda olduğu için toplam %100'ün altında kaldı; hesaplamada bütün hedefler aynı oranda büyütülerek toplam %100'e oranlanır (ör. %10 girilen bir parti %${ex} olarak hesaplanır).`;
      }
    }
  }
  const thrWarn = document.getElementById('thresholdIgnoredWarning');
  if (thrWarn) thrWarn.classList.toggle('hidden', !sim.thresholdIgnored);
  const thrChk = document.getElementById('thresholdToggle');
  if (thrChk) thrChk.checked = Boolean(state.thresholdEnabled);
  const thrPctEl = document.getElementById('thresholdPctInput');
  if (thrPctEl) {
    thrPctEl.disabled = !state.thresholdEnabled;
    if (document.activeElement !== thrPctEl) thrPctEl.value = String(state.thresholdPct);
  }

  const eligibleSet = new Set(sim.eligibleParties);

  for (const p of activeParties) {
    const rowEl = document.querySelector(`[data-party-row="${p.id}"]`);
    const numEl = document.querySelector(`[data-party-num="${p.id}"]`);
    const simEl = document.querySelector(`[data-party-sim="${p.id}"]`);
    const baseEl = document.querySelector(`[data-party-base-lbl="${p.id}"]`);
    const bEl = document.querySelector(`[data-party-badge="${p.id}"]`);
    const colorEl = document.querySelector(`[data-party-color="${p.id}"]`);

    const njlInfo = njlPartnerInfo[p.id] || null;
    const njlMainParty = njlInfo ? PARTY_MAP[njlInfo.mainPartyId] : null;

    if (colorEl && colorEl.value.toLowerCase() !== p.color.toLowerCase()) {
      colorEl.value = p.color;
    }
    if (rowEl) {
      rowEl.className = njlInfo
        ? 'px-2 py-1.5 rounded-[9px] border border-fuchsia-200/90 bg-fuchsia-50/35 transition space-y-1'
        : 'px-2 py-1.5 rounded-[9px] border border-slate-200/90 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition space-y-1';
    }
    if (numEl) {
      if (njlInfo) {
        numEl.disabled = true;
        numEl.readOnly = true;
        numEl.tabIndex = -1;
        numEl.value = '0.0';
        numEl.className = 'w-16 px-1.5 py-0.5 text-right text-xs font-bold border rounded-lg focus:outline-none text-slate-400 bg-slate-100 border-slate-200 cursor-not-allowed';
        numEl.title = `${njlInfo.listName} Ulusal Ortak Listesi'nde (${njlMainParty?.short || njlInfo.mainPartyId} çatısı altında) olduğu için oy girilemez; tabanı ana partiye entegre edilir.`;
      } else if (p.id === 'diger') {
        numEl.disabled = false;
        numEl.readOnly = !digerManual;
        numEl.tabIndex = digerManual ? 0 : -1;
        numEl.className = digerManual
          ? 'w-16 px-1.5 py-0.5 text-right text-xs font-bold border rounded-lg focus:outline-none text-slate-900 bg-white border-slate-200/90 focus:border-slate-400 focus:ring-2 focus:ring-slate-900'
          : 'w-16 px-1.5 py-0.5 text-right text-xs font-bold border rounded-lg focus:outline-none text-slate-400 bg-slate-100 border-slate-200 cursor-not-allowed';
        if (activeInputPartyId !== 'diger') {
          numEl.value = (state.targetVotes.diger || 0).toFixed(1);
        }
        numEl.title = digerManual
          ? `Manuel: Diğer oyu elle girilir (2023 bazı: %${(effNatBase.diger ?? p.base).toFixed(1)})`
          : 'Otomatik: 100 − diğer partilerin toplamı';
        const modeBtn = rowEl ? rowEl.querySelector('[data-diger-mode-toggle]') : null;
        if (modeBtn) {
          modeBtn.textContent = digerManual ? 'Manuel' : 'Oto';
          modeBtn.setAttribute('aria-pressed', digerManual ? 'true' : 'false');
          modeBtn.className = digerManual
            ? 'text-[9px] font-bold px-1.5 py-0.5 rounded border transition shrink-0 cursor-pointer bg-amber-100 hover:bg-amber-200/80 text-amber-900 border-amber-300'
            : 'text-[9px] font-bold px-1.5 py-0.5 rounded border transition shrink-0 cursor-pointer bg-slate-200/80 hover:bg-slate-300/80 text-slate-600 border-slate-300/80';
          modeBtn.title = digerManual
            ? 'Manuel mod: Diğer oyu elle girilir. Otomatik (100 − diğerleri) moda dönmek için tıkla.'
            : 'Otomatik mod: 100 − diğer partilerin toplamı. Elle girmek için tıkla.';
        }
      } else {
        numEl.disabled = false;
        numEl.readOnly = false;
        numEl.tabIndex = 0;
        numEl.className = 'w-16 px-1.5 py-0.5 text-right text-xs font-bold border rounded-lg focus:outline-none text-slate-900 bg-white border-slate-200/90 focus:border-slate-400 focus:ring-2 focus:ring-slate-900';
        if (activeInputPartyId !== p.id) {
          numEl.value = (state.targetVotes[p.id] || 0).toFixed(1);
        }
        numEl.title = `2023 bazı: %${(effNatBase[p.id] ?? p.base).toFixed(1)}`;
      }
    }
    if (baseEl) {
      if (njlInfo && njlMainParty) {
        baseEl.textContent = `→ ${njlMainParty.short}`;
        baseEl.title = `Tabanı ${njlInfo.listName} ana partisi ${njlMainParty.name}'e entegre edildi`;
      } else {
        baseEl.textContent = p.isCustom ? 'Baz: yeni' : `Baz: %${(effNatBase[p.id] ?? p.base).toFixed(1)}`;
        baseEl.title = p.isCustom ? 'Oluşturulan parti: 2023 bazı 0; hesap tabanı kaynak partilerden türetilir' : '';
      }
    }
    if (simEl) {
      const w = sim.weightedNational[p.id] || 0;
      simEl.textContent = `%${w.toFixed(1)}`;
      simEl.title = njlInfo && njlMainParty
        ? `Oyu ${njlInfo.listName} ana partisi ${njlMainParty.short} içinde birleşir`
        : 'Simülasyonda çıkan ülke geneli oy oranı';
    }
    if (bEl) {
      const allId = sim.memberToAlliance[p.id];
      const allObj = allId ? state.alliances.find((a) => a.id === allId) : null;
      const mergedIntoThis = Object.entries(effMergedMap).filter(([, tid]) => tid === p.id).map(([sid]) => sid);
      const njlAsMain = (state.nationalJointLists || []).find((l) => l.mainPartyId === p.id && (l.members || []).length > 1);
      if (p.id === 'diger') {
        const inactiveCnt = getInactiveParties().filter((ip) => !effMergedMap[ip.id]).length;
        if (inactiveCnt > 0) {
          bEl.classList.remove('hidden');
          bEl.textContent = `+${inactiveCnt} Pasif`;
          bEl.title = '';
          bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200/80 text-slate-600 border border-slate-300';
        } else {
          bEl.classList.add('hidden');
        }
      } else if (njlInfo && njlMainParty) {
        bEl.classList.remove('hidden');
        bEl.textContent = `${njlInfo.listName} → ${njlMainParty.short}`;
        bEl.title = `Ulusal Ortak Liste: ${njlInfo.listName} · Ana Parti: ${njlMainParty.name} (oy girilemez, tabanı entegre)`;
        bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-300 max-w-[145px] truncate';
      } else if (state.thresholdEnabled && !eligibleSet.has(p.id)) {
        bEl.classList.remove('hidden');
        bEl.textContent = 'Baraj Altı';
        bEl.title = '';
        bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200';
      } else if (njlAsMain) {
        bEl.classList.remove('hidden');
        bEl.textContent = `${njlAsMain.name || 'OL'} (Ana · ${njlAsMain.members.length})`;
        bEl.title = `${njlAsMain.name || 'Ulusal Ortak Liste'} ana partisi`;
        bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-300 max-w-[145px] truncate';
      } else if (allObj) {
        bEl.classList.remove('hidden');
        bEl.textContent = allObj.name;
        bEl.title = '';
        bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 max-w-[100px] truncate';
      } else if (mergedIntoThis.length > 0) {
        bEl.classList.remove('hidden');
        bEl.textContent = `+${mergedIntoThis.length} Taban`;
        bEl.title = '';
        bEl.className = 'whitespace-nowrap text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-900 border border-teal-200 max-w-[100px] truncate';
      } else {
        bEl.classList.add('hidden');
      }
    }
  }

  updateSwingBlendUI();
  updateTurnoutUI();
  updateUncertaintyUI();
  renderVoteGroupsUI();
  renderAlliancesUI();
  if (typeof renderBaseMergesUI === 'function') renderBaseMergesUI();
  if (typeof renderJointListsUI === 'function') renderJointListsUI();
}

function formatUncertaintyLabel(val) {
  const n = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
  if (n === 0) return '0 · Sabit';
  if (n === 100) return '100 · Mutlak Rastgele';
  if (n <= 20) return `${n} · Düşük`;
  if (n <= 50) return `${n} · Orta`;
  if (n <= 85) return `${n} · Yüksek`;
  return `${n} · Kaotik`;
}

/*************************************************************************
 * 9A. KATILIM AYARLARI ARAYÜZÜ
 *************************************************************************/
/** Katılım panelinde YEP'in (id: chp) ayarı "CHP" olarak gösterilir; başka yerde ad değişmez. */
function turnoutLabel(pid) {
  return pid === 'chp' ? 'CHP' : getPartyMeta(pid).short;
}

function buildTurnoutControlsOnce() {
  const container = document.getElementById('turnoutControlsList');
  if (!container || container.children.length > 0) return;
  const ids = [...TURNOUT_PARTY_IDS, 'diger'];
  container.innerHTML = ids
    .map((pid) => {
      const p = PARTY_MAP[pid];
      return `
      <label class="flex items-center justify-between gap-1.5 p-1.5 ui-inner-card" data-turnout-row="${pid}">
        <span class="inline-flex items-center gap-1.5 min-w-0">
          <span data-turnout-dot="${pid}" class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
          <span data-turnout-name="${pid}" class="font-extrabold text-slate-900 truncate">${escapeHtml(turnoutLabel(pid))}</span>
          <span data-turnout-passive="${pid}" class="hidden text-[9px] font-bold px-1 rounded bg-slate-200/80 text-slate-500" title="Pasif: oyu Diğer'de sayılır, katılımı bu ayarla belirlenir">pasif</span>
        </span>
        <span class="inline-flex items-center gap-0.5 tabular-nums shrink-0">
          <span class="text-slate-400">%</span>
          <input type="number" min="0" max="100" step="1" inputmode="decimal" data-turnout-party="${pid}" value="100"
            class="w-12 px-1 py-0.5 text-right text-xs font-bold text-slate-900 bg-white border border-slate-200/90 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-600" />
        </span>
      </label>`;
    })
    .join('');

  const parse = (el) => {
    const raw = String(el.value).replace(',', '.').trim();
    if (raw === '') return null;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
  };
  container.querySelectorAll('[data-turnout-party]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const v = parse(inp);
      if (v === null) return;
      state.turnoutParty[inp.getAttribute('data-turnout-party')] = v;
      recomputeAndRender();
    });
    inp.addEventListener('change', () => {
      inp.value = String(state.turnoutParty[inp.getAttribute('data-turnout-party')] ?? 100);
    });
  });
  const nv = document.getElementById('turnoutNonVotersInput');
  if (nv) {
    nv.addEventListener('input', () => {
      const v = parse(nv);
      if (v === null) return;
      state.turnoutNonVoters = v;
      recomputeAndRender();
    });
    nv.addEventListener('change', () => {
      nv.value = String(state.turnoutNonVoters ?? 0);
    });
  }
}

function updateTurnoutUI() {
  const sim = state.sim;
  if (!sim) return;
  buildTurnoutControlsOnce();
  const focused = document.activeElement;
  for (const pid of [...TURNOUT_PARTY_IDS, 'diger']) {
    const inp = document.querySelector(`[data-turnout-party="${pid}"]`);
    if (inp && inp !== focused) inp.value = String(state.turnoutParty[pid] ?? 100);
    const dot = document.querySelector(`[data-turnout-dot="${pid}"]`);
    if (dot) dot.style.background = getPartyMeta(pid).color;
    const nameEl = document.querySelector(`[data-turnout-name="${pid}"]`);
    if (nameEl) nameEl.textContent = turnoutLabel(pid);
    const pas = document.querySelector(`[data-turnout-passive="${pid}"]`);
    if (pas) pas.classList.toggle('hidden', pid === 'diger' || isPartyActive(pid));
  }
  const nv = document.getElementById('turnoutNonVotersInput');
  if (nv && nv !== focused) nv.value = String(state.turnoutNonVoters ?? 0);

  const bar = document.getElementById('turnoutSummaryBar');
  const t = sim.turnoutSummary;
  if (!bar || !t) return;
  const fmt = (v) => (v === null || v === undefined ? '—' : `%${v.toFixed(2)}`);
  const fmtN = (v) => Math.round(v).toLocaleString('tr-TR');
  const delta = (a, b) => {
    if (a === null || b === null) return '';
    const d = b - a;
    const cls = Math.abs(d) < 0.005 ? 'text-slate-500' : d > 0 ? 'text-emerald-700' : 'text-rose-700';
    return `<span class="${cls}">(${d >= 0 ? '+' : ''}${d.toFixed(2)})</span>`;
  };
  const pr = sim.provinceResults[state.selectedProvinceId];
  const provLine = pr && pr.turnoutBase !== undefined
    ? `<div class="flex justify-between gap-2"><span>${escapeHtml(pr.province.name)}:</span><span>${fmt(pr.turnoutBase)} → ${fmt(pr.turnoutNew)} ${delta(pr.turnoutBase, pr.turnoutNew)}</span></div>`
    : '';
  const dSel = state.selectedDistrictId ? sim.districtDemos?.[state.selectedProvinceId]?.districtResults?.[state.selectedDistrictId] : null;
  const distLine = dSel && dSel.turnoutBase !== undefined
    ? `<div class="flex justify-between gap-2"><span>${escapeHtml(dSel.district.name)} (ilçe):</span><span>${fmt(dSel.turnoutBase)} → ${fmt(dSel.turnoutNew)} ${delta(dSel.turnoutBase, dSel.turnoutNew)}</span></div>`
    : '';
  bar.innerHTML = `
    <div class="flex justify-between gap-2"><span>Türkiye (yurt içi):</span><span>${fmt(t.turnoutBase)} → ${fmt(t.turnoutNew)} ${delta(t.turnoutBase, t.turnoutNew)}</span></div>
    ${provLine}
    ${distLine}
    <div class="flex justify-between gap-2 text-[10px] font-medium text-cyan-900/70"><span>Geçerli oy:</span><span>${fmtN(t.validBase)} → ${fmtN(t.validNew)}</span></div>
  `;
}

function updateUncertaintyUI() {
  const natEl = document.getElementById('uncertaintyNationalSlider');
  const provEl = document.getElementById('uncertaintyProvinceSlider');
  const distEl = document.getElementById('uncertaintyDistrictSlider');
  const natLbl = document.getElementById('uncertaintyNationalLabel');
  const provLbl = document.getElementById('uncertaintyProvinceLabel');
  const distLbl = document.getElementById('uncertaintyDistrictLabel');
  const ipfEl = document.getElementById('ipfToggle');

  if (natEl) natEl.value = state.uncertaintyNational;
  if (provEl) provEl.value = state.uncertaintyProvince;
  if (distEl) distEl.value = state.uncertaintyDistrict;
  if (natLbl) natLbl.textContent = formatUncertaintyLabel(state.uncertaintyNational);
  if (provLbl) provLbl.textContent = formatUncertaintyLabel(state.uncertaintyProvince);
  if (distLbl) distLbl.textContent = formatUncertaintyLabel(state.uncertaintyDistrict);
  if (ipfEl) ipfEl.checked = state.ipfEnabled;

  const bar = document.getElementById('uncertaintyStatsBar');
  if (!bar) return;
  const sim = state.sim;
  if (!sim) {
    bar.innerHTML = '<span>Tek çekiliş için Simüle Et\'e basın</span><span>Olasılık için alttan hesaplayın</span>';
    return;
  }

  const modeText = sim.isStochastic
    ? `Stokastik (#${state.drawCount || 1} · Tohum: ${state.simSeed})`
    : 'Deterministik (Belirsizlik: 0/100)';
  const ipfText = sim.ipfApplied
    ? sim.hasMultiMemberVoteGroup || sim.ipfStage2Iterations > 0
      ? `IPF (2 Aşama): ${sim.ipfStage1Iterations}+${sim.ipfStage2Iterations} adım (maks hata %${sim.ipfMaxErrPct.toFixed(3)})`
      : `IPF: ${sim.ipfIterations} adım (maks hata %${sim.ipfMaxErrPct.toFixed(3)})`
    : 'IPF: Kapalı';
  bar.innerHTML = `
    <span>${modeText}</span>
    <span>${ipfText} · ${sim.elapsedMs.toFixed(1)} ms</span>
  `;
}

/*************************************************************************
 * 9B. OY DAĞITIM GRUPLARI ARAYÜZÜ (EKLE / SİL / PARTİ ATA / ŞABLON)
 *************************************************************************/
function getVoteLayerById(layerId) {
  return (state.voteLayers || []).find((l) => l.id === layerId) || null;
}

function ensureVoteGroupBaseMembers(layer) {
  for (const g of layer.groups || []) {
    if (!Array.isArray(g.members)) g.members = [];
    if (!Array.isArray(g.baseMembers)) g.baseMembers = [...g.members];
  }
}

function getVoteGroupSideList(grp, side) {
  return side === 'base' ? (Array.isArray(grp.baseMembers) ? grp.baseMembers : grp.members || []) : grp.members || [];
}

// Grup baz gösterimi: 'calc' = hesapta kullanılan baz (varsayılan), '2023' = 2023 sonuçları.
// Model Ayarları kartları ve il paneli dökümü için ayrı seçilir (yalnızca gösterim; sonucu değiştirmez).
let voteGroupBaseViewCard = 'calc';
let voteGroupBaseViewPanel = 'calc';

/** "Baz: Hesap | 2023" seçici (target: 'card' | 'panel'). */
function renderVoteGroupBaseViewToggle(target, value) {
  const btn = (v, label, title) => `<button
      type="button"
      data-vg-baseview="${target}"
      data-value="${v}"
      aria-pressed="${value === v ? 'true' : 'false'}"
      class="px-1.5 py-0.5 text-[10px] font-bold transition ${
        value === v ? 'bg-teal-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'
      }"
      title="${title}"
    >${label}</button>`;
  return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
      Baz:
      <span class="inline-flex rounded-md border border-slate-300 overflow-hidden">${btn(
        'calc',
        'Hesap',
        'Grup bazlarını hesaplamada kullanılan veriyle göster (yeni il/ilçe verileri + katılım ayarları)'
      )}${btn('2023', '2023', 'Grup bazlarını 2023 seçim sonuçlarıyla göster')}</span>
    </span>`;
}

let voteGroupBaseViewBound = false;
function bindVoteGroupBaseViewToggles() {
  if (voteGroupBaseViewBound) return;
  voteGroupBaseViewBound = true;
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-vg-baseview]');
    if (!el) return;
    const v = el.getAttribute('data-value') === '2023' ? '2023' : 'calc';
    if (el.getAttribute('data-vg-baseview') === 'card') {
      voteGroupBaseViewCard = v;
      renderVoteGroupsUI();
    } else {
      voteGroupBaseViewPanel = v;
      if (typeof renderProvinceDetail === 'function') renderProvinceDetail();
    }
  });
}

/** Bölerek üyelik modu açık katmanlar (yalnızca arayüz tercihi; sonucu değiştirmez). */
const splitVoteLayerIds = new Set();

function voteGroupShareField(side) {
  return side === 'base' ? 'baseShares' : 'memberShares';
}

/** Partinin gruptaki payı (%; girilmemişse 100). */
function getVoteGroupUiShare(grp, side, pid) {
  const map = grp[voteGroupShareField(side)];
  const v = map && map[pid] !== undefined ? Number(map[pid]) : 100;
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 100;
}

function setVoteGroupUiShare(grp, side, pid, val) {
  const f = voteGroupShareField(side);
  if (val >= 100 - 1e-9) {
    if (grp[f]) {
      delete grp[f][pid];
      if (Object.keys(grp[f]).length === 0) delete grp[f];
    }
    return;
  }
  if (!grp[f]) grp[f] = {};
  grp[f][pid] = Math.round(val * 10) / 10;
}

/** Partinin bir katmanda bir taraftaki grup üyelikleri ve pay toplamı. */
function getPartySideSplit(layer, side, pid) {
  const list = (layer.groups || []).filter((g) => getVoteGroupSideList(g, side).includes(pid));
  const total = list.reduce((a, g) => a + getVoteGroupUiShare(g, side, pid), 0);
  return { groups: list, count: list.length, total };
}

const fmtSharePct = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

/** Bir katmanın Yumuşak ↔ Keskin kaydırıcıları (Partiler arası / Gruplar arası). */
function voteSwingKey(target) {
  return target === 'section'
    ? 'swingSharpRatioSections'
    : target === 'cluster'
      ? 'swingSharpRatioClusters'
      : target === 'group'
        ? 'swingSharpRatioGroups'
        : 'swingSharpRatio';
}

function renderLayerSwingBlock(layer, target) {
  const key = voteSwingKey(target);
  const sharp = clampSwingPct(layer[key] ?? (target === 'cluster' || target === 'section' ? 50 : layer.swingSharpRatio));
  const title = target === 'section' ? 'Bölmeler arası' : target === 'cluster' ? 'Kümeler arası' : target === 'group' ? 'Gruplar arası' : 'Partiler arası';
  const desc =
    target === 'section'
      ? 'Bir kümenin bölmeleri arasında (2. aşama); Yumuşak geçiş yönlüdür (Sol ↔ Merkez ↔ Sağ zinciri). Yalnızca bir kümede gruplu birden fazla bölme varken kullanılır'
      : target === 'cluster'
      ? 'Kümeler ve kümeye konmayan gruplar arasında (1. aşama); Yumuşak geçiş yönlüdür (Sol ↔ Merkez ↔ Sağ zinciri, kümesizler Merkez). Yalnızca bir kümede birden fazla grup varken kullanılır'
      : target === 'group'
        ? 'Bu katmanın oy grupları ve grupsuz partiler arasında (kümeler varsa küme içinde); yalnızca grup varken kullanılır'
        : 'Grup yokken partiler arasında ve grupların içinde, partiler arasında';
  const presetBtn = (val, label) => {
    const active = sharp === val;
    return `<button type="button" data-vl-swing-preset="${val}" data-vl-swing="${target}" data-layer-id="${layer.id}" class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
      active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/90'
    }">${label}</button>`;
  };
  return `
    <div class="p-2.5 ui-inner-card space-y-1.5">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <div class="min-w-0">
          <div class="text-[11px] font-extrabold text-slate-900">${title}</div>
          <div class="text-[9.5px] text-slate-500 leading-snug">${desc}</div>
        </div>
        <div class="flex items-center gap-1">
          ${presetBtn(0, 'Yumuşak')}${presetBtn(50, '50/50')}${presetBtn(100, 'Keskin')}
        </div>
      </div>
      <div class="flex items-center justify-between font-bold tabular-nums text-[11px]">
        <span data-vl-soft-label="${target}" data-layer-id="${layer.id}" class="text-emerald-800 bg-emerald-50 border border-emerald-200/90 px-2 py-0.5 rounded-md">Yumuşak: %${100 - sharp}</span>
        <span data-vl-sharp-label="${target}" data-layer-id="${layer.id}" class="text-sky-900 bg-sky-50/70 border border-sky-200/90 px-2 py-0.5 rounded-md">Keskin: %${sharp}</span>
      </div>
      <input type="range" min="0" max="100" step="1" value="${sharp}" data-vl-swing="${target}" data-layer-id="${layer.id}" aria-label="${title} Yumuşak ↔ Keskin oranı" class="w-full h-1.5 bg-slate-200 rounded-lg cursor-pointer" />
    </div>
  `;
}

/** Kaydırıcı sürüklenirken yalnızca etiketleri günceller (kartlar yeniden çizilmez). */
function updateSwingBlendUI() {
  for (const layer of state.voteLayers || []) {
    for (const target of ['party', 'group', 'cluster', 'section']) {
      const key = voteSwingKey(target);
      const sharp = clampSwingPct(layer[key] ?? (target === 'cluster' || target === 'section' ? 50 : layer.swingSharpRatio));
      const sel = `[data-layer-id="${layer.id}"]`;
      const soft = document.querySelector(`[data-vl-soft-label="${target}"]${sel}`);
      if (soft) soft.textContent = `Yumuşak: %${100 - sharp}`;
      const sh = document.querySelector(`[data-vl-sharp-label="${target}"]${sel}`);
      if (sh) sh.textContent = `Keskin: %${sharp}`;
    }
  }
}

/** Bir katmanın oy grubu kartları. */
function renderLayerGroupCards(layer, activeParties, inactiveParties, effNatBase, natSim, baseView = 'calc') {
  const groups = layer.groups || [];
  if (groups.length === 0) {
    return `
      <div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[11px] text-slate-600 leading-snug sm:col-span-2 2xl:col-span-3">
        Bu katmanda oy grubu yok: tüm partiler tek başına hesaplanıyor. <strong>Blok Şablonu</strong> ile hızlıca deneyebilirsiniz.
      </div>
    `;
  }
  const lid = layer.id;
  // Canlı ayarlarla grup bazı/hedefi (simülasyon oyları = son hesaplamanın ülke sonucu)
  // Hesap bazı görünümünde ulusal grup bazları illerin hesap bazlarıyla hesaplanır
  const njlAllInfo =
    typeof getNationalJointListAllPartnerInfo === 'function' ? getNationalJointListAllPartnerInfo() : {};
  const baseMergeMap = typeof getBaseMergeMap === 'function' ? getBaseMergeMap() : {};
  const simActiveParties = activeParties.filter((p) => !(njlAllInfo[p.id] && njlAllInfo[p.id].isActive));
  const calcGroups = injectCustomPartiesIntoGroups(groups);
  const ctx =
    baseView === 'calc'
      ? withCalcProvinceBases(() => buildVoteGroups(calcGroups, natSim, simActiveParties, effNatBaseLevel || effNatBase, layer.clusters || []), true)
      : buildVoteGroups(calcGroups, natSim, simActiveParties, effNatBase, layer.clusters || []);
  const autoCustom = computeCustomPartyGroupShares(groups);
  // Aktif tüm gerçek partiler (Ulusal Ortak Liste ortakları dahil) gruplara eklenebilir
  const pillParties = activeParties.filter((p) => !p.isCustom);
  const baseTag = `<span class="text-[8.5px] font-bold text-slate-400">${baseView === 'calc' ? 'hesap' : '2023'}</span>`;
  const ctxById = Object.fromEntries(ctx.allGroups.map((g) => [g.id, g]));
  const clusters = layer.clusters || [];
  const clusterOfGroup = {};
  for (const c of clusters) for (const gid of c.groupIds || []) if (!clusterOfGroup[gid]) clusterOfGroup[gid] = c;

  // Oluşturulan partiler: kaynaklarına göre otomatik (parçalı) yeni üyelik, elle değiştirilemez
  const autoCustomPills = (grp) =>
    Object.entries(autoCustom[grp.id] || {})
      .filter(([cid, sh]) => PARTY_MAP[cid] && sh > 0.005)
      .map(([cid, sh]) => {
        const p = PARTY_MAP[cid];
        const cp = getCustomParties().find((c) => c.id === cid);
        const srcTxt = cp
          ? Object.entries(getCustomPartySourceWeights(cp))
              .map(([pid, f]) => `${PARTY_MAP[pid] ? PARTY_MAP[pid].short : pid} %${fmtSharePct(f * 100)}`)
              .join(', ')
          : '';
        return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border border-dashed border-teal-700 bg-teal-50 text-teal-950" title="${escapeHtml(
          p.name
        )} (oluşturulan parti): kaynaklarının (${escapeHtml(srcTxt)}) bu gruptaki yeni üyeliğine göre otomatik eklenir; oyunun %${fmtSharePct(sh)}'i bu grupta. Elle eklenip çıkarılamaz.">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
            <span>${escapeHtml(p.short)}</span>${sh < 99.95 ? `<span class="tabular-nums">%${fmtSharePct(sh)}</span>` : ''}<span class="text-[8.5px] opacity-70">oto</span>
          </span>`;
      })
      .join('');

  const splitOn = splitVoteLayerIds.has(lid);
  const sidePills = (grp, side, partyList = pillParties, inactive = false) => {
    const list = getVoteGroupSideList(grp, side);
    const g = ctxById[grp.id];
    const half = new Set(g ? g.halfBaseMembers || [] : []);
    return partyList
      .map((p) => {
        const njl = njlAllInfo[p.id];
        const njlMainShort = njl && PARTY_MAP[njl.mainPartyId] ? PARTY_MAP[njl.mainPartyId].short : njl ? njl.mainPartyId : '';
        const bmTgt = !njl ? baseMergeMap[p.id] : null;
        const bmMainShort = bmTgt && PARTY_MAP[bmTgt] ? PARTY_MAP[bmTgt].short : bmTgt || '';
        const passiveOnThisSide = (inactive && !(side === 'base' && Boolean(bmTgt))) || (side === 'new' && Boolean(njl));
        const inThis = list.includes(p.id);
        const split = getPartySideSplit(layer, side, p.id);
        const share = inThis ? getVoteGroupUiShare(grp, side, p.id) : 100;
        const showShare = !(side === 'new' && passiveOnThisSide) && inThis && (splitOn || split.count > 1 || share < 100);
        const inOther = !inThis && groups.some((o) => o.id !== grp.id && getVoteGroupSideList(o, side).includes(p.id));
        const isHalf = side === 'base' && inThis && half.has(p.id);
        const restWhere = 'tekil grupta';
        const onCls = passiveOnThisSide
          ? 'bg-slate-100 text-slate-700 border-slate-500 border-dashed'
          : side === 'base'
            ? 'bg-slate-700 text-white border-slate-700 shadow-xs'
            : 'bg-teal-900 text-white border-teal-900 shadow-xs';
        const sideText = side === 'base' ? 'baz' : 'yeni';
        const shareBox = showShare
          ? `<input
                type="number"
                min="0"
                max="100"
                step="1"
                value="${fmtSharePct(share)}"
                data-vg-share="${grp.id}"
                data-layer-id="${lid}"
                data-vg-side="${side}"
                data-party-id="${p.id}"
                class="w-10 px-0.5 py-0 -ml-px rounded-r-md border text-[10px] font-bold tabular-nums text-right focus:outline-none focus:ring-1 focus:ring-teal-500 ${
                  side === 'base' ? 'border-slate-700 text-slate-800' : 'border-teal-900 text-teal-950'
                }"
                title="${escapeHtml(p.short)} ${sideText} oyunun bu gruptaki payı (%). Toplam: %${fmtSharePct(split.total)}${
                  split.total < 99.95 ? ` · kalan %${fmtSharePct(100 - split.total)} ${restWhere}` : ''
                }. 0 girilirse gruptan çıkar."
                aria-label="${escapeHtml(p.short)} ${sideText} payı"
              />`
          : '';
        let pillTag = '';
        if (inactive && njl) pillTag = '<span class="text-[8.5px] opacity-70">OL·pasif</span>';
        else if (inactive && bmTgt) pillTag = `<span class="text-[8.5px] opacity-70">${side === 'base' ? 'TB' : 'TB·pasif'}</span>`;
        else if (inactive) pillTag = '<span class="text-[8.5px] opacity-70">pasif</span>';
        else if (njl && side === 'new') pillTag = '<span class="text-[8.5px] opacity-70">OL·pasif</span>';
        else if (njl && side === 'base') pillTag = '<span class="text-[8.5px] opacity-70">OL</span>';

        let btnTitle = '';
        if (inThis && njl && side === 'new') {
          btnTitle = `${escapeHtml(p.name)} (${escapeHtml(njl.listName)}): oyu ${escapeHtml(njlMainShort)} ile birleşik olduğu için yeni tarafta pasif parti gibi davranır (hedefe katılmaz); listeden çıkarılırsa bu grubun yeni üyesi olur. Çıkarmak için tıklayın.`;
        } else if (inThis && njl && side === 'base') {
          btnTitle = `${escapeHtml(p.name)} (${escapeHtml(njl.listName)}): gruplamalarda birleşme öncesi kendi bazıyla hesaplanır; bu gruba eklenen pay grubun bazına sayılır (gruba verilmeyen pay kendi tekil bazında kalır). Çıkarmak için tıklayın.`;
        } else if (inactive && inThis && bmTgt) {
          btnTitle =
            side === 'base'
              ? `${escapeHtml(p.name)} (Taban Birleştirme → ${escapeHtml(bmMainShort)}): gruplamalarda birleşme öncesi kendi bazıyla hesaplanır; bu gruba eklenen pay grubun bazına sayılır (gruba verilmeyen pay kendi tekil bazında kalır). Çıkarmak için tıklayın.`
              : `${escapeHtml(p.name)} (Taban Birleştirme → ${escapeHtml(bmMainShort)}): pasif parti olduğu için yeni tarafta hesaba katılmaz; aktifleştirildiğinde bu grubun yeni üyesi olur. Çıkarmak için tıklayın.`;
        } else if (inactive && inThis) {
          btnTitle =
            side === 'base'
              ? `${escapeHtml(p.name)} (Pasif): 2023 oyu Diğer'den ayrılıp bu grubun bazına sayılır (gruplara verilmeyen payı kendi tekilinde); bu seçimde hedefi yoktur. Çıkarmak için tıklayın.`
              : `${escapeHtml(p.name)} (Pasif): şu an hesaba katılmaz; aktifleştirildiğinde bu grubun yeni üyesi olur. Çıkarmak için tıklayın.`;
        } else if (isHalf) {
          btnTitle = 'Yenide (kısmen) grupsuz: baz oyunun bir kısmı kendi tekil grubunda sayılır. Çıkarmak için tıklayın.';
        } else if (inThis) {
          btnTitle = `Grubun ${sideText} üyeliğinden çıkar`;
        } else if (inOther) {
          btnTitle = splitOn
            ? `Bölerek bu grubun ${sideText} üyeliğine de ekle (diğer gruptaki payı korunur)`
            : `Başka grubun ${sideText} üyeliğinden buraya taşı (bölmek için ✂ Bölerek üyelik)`;
        } else if (njl && side === 'new') {
          btnTitle = `Grubun yeni üyeliğine kaydet (${escapeHtml(njlMainShort)}'ye entegre olduğu için pasif parti gibi davranır)`;
        } else if (njl && side === 'base') {
          btnTitle = `Baz üyeliğine ekle (birleşme öncesi kendi bazıyla bu gruba yazılır)`;
        } else {
          btnTitle = `Grubun ${sideText} üyeliğine ekle`;
        }

        return `${showShare ? '<span class="inline-flex items-stretch">' : ''}
            <button
              type="button"
              data-vg-toggle="${grp.id}"
              data-layer-id="${lid}"
              data-vg-side="${side}"
              data-party-id="${p.id}"
              class="inline-flex items-center gap-1 px-1.5 py-0.5 ${showShare ? 'rounded-l-md' : 'rounded-md'} text-[10px] font-bold border transition ${
                inThis
                  ? onCls
                  : inOther
                    ? 'bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-teal-400'
              }"
              title="${btnTitle}"
            >
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
              <span>${escapeHtml(p.short)}</span>${isHalf && !showShare ? '<span class="text-[8.5px] opacity-80">½</span>' : ''}${pillTag}
            </button>${shareBox}${showShare ? '</span>' : ''}
          `;
      })
      .join('');
  };

  return groups
    .map((grp) => {
      const g = ctxById[grp.id];
      const newSavedPassiveCount = (grp.members || []).filter((m) => PARTY_MAP[m] && (!isPartyActive(m) || njlAllInfo[m])).length;
      const activeBase = getVoteGroupSideList(grp, 'base').filter((m) => PARTY_MAP[m]);
      const activeNew = (grp.members || []).filter((m) => PARTY_MAP[m]);
      const basePct = g ? g.base : 0;
      const simPct = g ? g.target : 0;
      const diffPct = simPct - basePct;
      const diffSign = diffPct > 0.005 ? '+' : '';
      const hasAny = g && (g.members.length > 0 || g.baseMembers.length > 0 || (g.inactiveBaseMembers || []).length > 0);
      const badgeCls =
        g && (g.isMulti || !g.simple || Math.abs((g.base || 0) - (g.memberBase || 0)) > 0.05)
          ? 'bg-teal-50 text-teal-900 border-teal-200'
          : 'bg-slate-50 text-slate-500 border-slate-200';
      const badgeText = !hasAny
        ? newSavedPassiveCount > 0
          ? `${newSavedInactiveLabel(newSavedPassiveCount)}`
          : 'Üye seçin'
        : `%${basePct.toFixed(1)} → %${simPct.toFixed(1)} (${diffSign}${diffPct.toFixed(1)})`;
      function newSavedInactiveLabel(n) {
        return `${n} Pasif/OL`;
      }
      const isSame =
        !Array.isArray(grp.baseMembers) ||
        (activeBase.length === activeNew.length &&
          activeBase.every(
            (m) => activeNew.includes(m) && getVoteGroupUiShare(grp, 'base', m) === getVoteGroupUiShare(grp, 'new', m)
          ));

      // Pasif partiler (Taban Birleştirme ve Ulusal Ortak Liste pasif ortakları dahil):
      // Baz'da 2023 oyu grubun bazına sayılır (TB'de hedef partiden ayrılır); Yeni'de yalnızca üyelik kaydıdır
      const inactiveSideList = (side) => inactiveParties.filter((p) => getVoteGroupSideList(grp, side).includes(p.id));
      const baseInactiveList = inactiveSideList('base');
      const newInactiveList = inactiveSideList('new');
      const inactivePillsFor = (side) => {
        const list = side === 'base' ? baseInactiveList : newInactiveList;
        return list.length ? sidePills(grp, side, list, true) : '';
      };
      const inactiveSelectFor = (side) => {
        const avail = inactiveParties.filter((p) => !getVoteGroupSideList(grp, side).includes(p.id));
        if (avail.length === 0) return '';
        return `<select
               data-vg-add-inactive="${grp.id}"
               data-layer-id="${lid}"
               data-vg-side="${side}"
               class="w-full min-w-0 px-2 py-0.5 rounded-md border border-dashed border-slate-300 bg-slate-50 text-[10px] font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-teal-500"
               title="${
                 side === 'base'
                   ? 'Pasif veya Taban Birleştirme partisi 2023 oyunu bu grubun bazına ekle (bu seçimde ayrı hedefi yoktur)'
                   : 'Pasif partiyi bu grubun yeni üyesi olarak kaydet (pasifken hesaba katılmaz; aktifleştirildiğinde geçerli olur)'
               }"
             >
               <option value="">+ Pasif / TB parti (${side === 'base' ? 'baz' : 'yeni'}) ekle (${avail.length})...</option>
               ${avail
                 .map((p) => {
                   const njl = njlAllInfo[p.id];
                   const bmTgt = !njl ? baseMergeMap[p.id] : null;
                   const njlTag = njl && PARTY_MAP[njl.mainPartyId]
                     ? ` [OL → ${PARTY_MAP[njl.mainPartyId].short}]`
                     : bmTgt && PARTY_MAP[bmTgt]
                       ? ` [TB → ${PARTY_MAP[bmTgt].short}]`
                       : '';
                   const otherGrp = groups.find((o) => o.id !== grp.id && getVoteGroupSideList(o, side).includes(p.id));
                   return `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}${escapeHtml(njlTag)}${otherGrp ? ` (${escapeHtml(otherGrp.name)})` : ''}</option>`;
                 })
                 .join('')}
             </select>`;
      };

      const notes = [];
      const baseAllPids = getVoteGroupSideList(grp, 'base').filter((pid) => PARTY_MAP[pid]);
      const baseOls = baseAllPids.filter((pid) => Boolean(njlAllInfo[pid])).map((pid) => PARTY_MAP[pid]);
      const baseTbs = baseAllPids.filter((pid) => !njlAllInfo[pid] && Boolean(baseMergeMap[pid])).map((pid) => PARTY_MAP[pid]);
      const baseInactiveRegular = baseInactiveList.filter((p) => !njlAllInfo[p.id] && !baseMergeMap[p.id]);
      if (baseInactiveRegular.length > 0) {
        notes.push(
          `Pasif <strong>${baseInactiveRegular.map((p) => escapeHtml(p.short)).join(', ')}</strong> (baz): 2023 oyu Diğer'den ayrılıp bu grubun bazına sayılır; bu seçimde hedefi yoktur (Diğer'in yeni oyunu gruplara vermek için Diğer'i bölün). Gruplara verilmeyen payı kendi tekilinde sayılır; Diğer'in grupsuz yeni oyu pasif tekillere bazlarına göre dağılır.`
        );
      }
      if (baseOls.length > 0) {
        notes.push(
          `Ortak Liste <strong>${baseOls
            .map((p) => {
              const ms = PARTY_MAP[njlAllInfo[p.id].mainPartyId]?.short || njlAllInfo[p.id].mainPartyId;
              return `${escapeHtml(p.short)} (${escapeHtml(ms)} ortak listesi)`;
            })
            .join(', ')}</strong> (baz): gruplamalarda birleşme öncesi kendi bazıyla hesaplanır; atanmayan payı kendi tekilinde kalır.`
        );
      }
      if (baseTbs.length > 0) {
        notes.push(
          `Taban Birleştirme <strong>${baseTbs
            .map((p) => {
              const ms = PARTY_MAP[baseMergeMap[p.id]]?.short || baseMergeMap[p.id];
              return `${escapeHtml(p.short)} (→ ${escapeHtml(ms)})`;
            })
            .join(', ')}</strong> (baz): gruplamalarda birleşme öncesi kendi bazıyla hesaplanır; atanmayan payı kendi tekilinde kalır.`
        );
      }
      const newAllPids = (grp.members || []).filter((pid) => PARTY_MAP[pid]);
      const newOls = newAllPids.filter((pid) => Boolean(njlAllInfo[pid])).map((pid) => PARTY_MAP[pid]);
      const newInactiveRegular = newInactiveList.filter((p) => !njlAllInfo[p.id]);
      if (newInactiveRegular.length > 0) {
        notes.push(
          `Pasif <strong>${newInactiveRegular.map((p) => escapeHtml(p.short)).join(', ')}</strong> (yeni): pasifken hesaba katılmaz; aktifleştirildiğinde bu grubun yeni üyesi olur.`
        );
      }
      if (newOls.length > 0) {
        notes.push(
          `Ortak Liste <strong>${newOls
            .map((p) => {
              const ms = PARTY_MAP[njlAllInfo[p.id].mainPartyId]?.short || njlAllInfo[p.id].mainPartyId;
              return `${escapeHtml(p.short)} (${escapeHtml(ms)} ile birleşik)`;
            })
            .join(', ')}</strong> (yeni): oyu ana partiye entegre olduğu için yeni tarafta pasif parti gibi davranır; listeden çıkarılırsa bu grubun yeni üyesi olur.`
        );
      }
      // Bölünmüş üyeler: taraf başına pay toplamı ve tekil grupta kalan pay
      for (const side of ['new', 'base']) {
        const parts = getVoteGroupSideList(grp, side)
          .filter((pid) => PARTY_MAP[pid] && (side === 'base' || (isPartyActive(pid) && !njlAllInfo[pid])))
          .map((pid) => ({ pid, sp: getPartySideSplit(layer, side, pid), sh: getVoteGroupUiShare(grp, side, pid) }))
          .filter((x) => x.sp.count > 1 || x.sh < 100);
        if (parts.length === 0) continue;
        notes.push(
          `Bölünmüş (${side === 'base' ? 'baz' : 'yeni'}): ${parts
            .map(({ pid, sp, sh }) => {
              const restTarget = 'tekil grupta';
              const rest =
                sp.total > 100.05
                  ? `toplam %${fmtSharePct(sp.total)} → %100'e oranlanır`
                  : sp.total < 99.95
                    ? `toplam %${fmtSharePct(sp.total)}, kalan %${fmtSharePct(100 - sp.total)} ${restTarget}`
                    : 'toplam %100';
              return `<strong>${escapeHtml(PARTY_MAP[pid].short)}</strong> bu grupta %${fmtSharePct(sh)} (${rest})`;
            })
            .join('; ')}.`
        );
      }
      for (const m of (g && g.halfBaseMembers) || []) {
        const info = (ctx.partInfo && ctx.partInfo[m]) || {};
        const rN = (info.rN ?? 1) * 100;
        const single = (info.sBase ?? 0.5) * 100;
        const inGrp = (g.baseWeights[m] || 0) * 100;
        const entered = getVoteGroupUiShare(grp, 'base', m);
        notes.push(
          rN >= 99.95 && entered >= 100
            ? `<strong>${escapeHtml(PARTY_MAP[m].short)}</strong> yenide grupsuz: baz oyunun yarısı bu grupta, yarısı kendi tekil grubunda sayılır.`
            : `<strong>${escapeHtml(PARTY_MAP[m].short)}</strong> yenide %${fmtSharePct(rN)} tekil kalıyor: baz oyunun %${fmtSharePct(single)}'i (yeni tekil payın yarısı) tekil grubunda sayılır; bu gruptaki baz payı %${fmtSharePct(entered)} → %${fmtSharePct(inGrp)}.`
        );
      }
      if (g) {
        const memberPids = [...new Set(g.members.map((m) => (g.memberParty && g.memberParty[m]) || m))].filter(
          (pid) => isPartyActive(pid) && !njlAllInfo[pid]
        );
        const remnants = memberPids.filter((pid) => {
          const info = ctx.partInfo && ctx.partInfo[pid];
          return info && info.rN <= 1e-9 && info.sBase > 1e-9;
        });
        if (remnants.length > 0) {
          notes.push(
            `<strong>${remnants
              .map((m) => {
                const sb = ctx.partInfo[m].sBase;
                return `${escapeHtml(PARTY_MAP[m].short)}${sb < 0.9995 ? ` (%${fmtSharePct(sb * 100)})` : ''}`;
              })
              .join(', ')}</strong> bazda (kısmen) grupsuz: bu baz oyu gruplar arası hesapta kendi başına (hedefi 0) sayılır, oyu yeni gruplarının hedefine katılır.`
          );
        }
        if (g.members.length === 0 && (g.baseMembers.length > 0 || (g.inactiveBaseMembers || []).length > 0)) {
          notes.push('Yeni tarafta aktif hedef üye yok: grubun baz oyunun tamamı diğer gruplara dağılır.');
        }
      }
      const notesHtml = notes.length
        ? `<div class="space-y-0.5 text-[9.5px] text-teal-900/75 leading-snug">${notes.map((n) => `<div>${n}</div>`).join('')}</div>`
        : '';

      return `
        <div class="p-2.5 ui-inner-card space-y-2" ${
          clusterOfGroup[grp.id] ? `style="box-shadow: inset 3px 0 0 ${clusterOfGroup[grp.id].color}"` : ''
        }>
          <div class="flex items-center justify-between gap-1.5">
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${grp.color}"></span>
              <input
                type="text"
                value="${escapeHtml(grp.name)}"
                data-vg-rename="${grp.id}"
                data-layer-id="${lid}"
                maxlength="28"
                class="w-full min-w-0 text-[11px] font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-teal-500 focus:outline-none truncate"
                aria-label="Oy grubu adı"
              />
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="px-1.5 py-0.5 rounded text-[10px] font-bold border tabular-nums ${badgeCls}" title="Grup bazı (baz üyeleri; ${
                baseView === 'calc' ? 'hesapta kullanılan veri' : '2023 sonuçları'
              }) → simülasyon (yeni üyeleri)">${badgeText}</span>
              <button
                type="button"
                data-vg-delete="${grp.id}"
                data-layer-id="${lid}"
                class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition"
                title="Grubu sil"
              >
                ✕
              </button>
            </div>
          </div>
          ${
            clusters.length > 0
              ? `<label class="flex items-center gap-1.5 text-[10px] font-bold text-slate-600">
                  Küme
                  <select
                    data-vg-cluster="${grp.id}"
                    data-layer-id="${lid}"
                    class="flex-1 min-w-0 px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500"
                  >
                    <option value="">Kümesiz (tek başına)</option>
                    ${clusters
                      .map(
                        (c) =>
                          `<option value="${c.id}" ${clusterOfGroup[grp.id] && clusterOfGroup[grp.id].id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
                      )
                      .join('')}
                  </select>
                </label>${
                  clusterOfGroup[grp.id] && getVoteClusterSections(clusterOfGroup[grp.id]).length > 1
                    ? `<label class="flex items-center gap-1.5 text-[10px] font-bold text-slate-600">
                  Bölme
                  <select
                    data-vg-section="${grp.id}"
                    data-layer-id="${lid}"
                    class="flex-1 min-w-0 px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500"
                  >
                    ${getVoteClusterSections(clusterOfGroup[grp.id])
                      .map(
                        (sec) =>
                          `<option value="${sec.id}" ${voteGroupSectionId(clusterOfGroup[grp.id], grp.id) === sec.id ? 'selected' : ''}>${escapeHtml(sec.name)}</option>`
                      )
                      .join('')}
                  </select>
                </label>`
                    : ''
                }`
              : ''
          }
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-1">
              <span class="text-[9.5px] font-extrabold uppercase tracking-wide text-slate-500">Baz · önceki seçim</span>
              <span class="text-[9.5px] tabular-nums text-slate-400">${baseTag} %${basePct.toFixed(1)}</span>
            </div>
            <div class="flex flex-wrap gap-1">${sidePills(grp, 'base')}${inactivePillsFor('base')}</div>
            ${inactiveSelectFor('base')}
          </div>
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-1">
              <span class="text-[9.5px] font-extrabold uppercase tracking-wide text-teal-800">Yeni · bu seçim</span>
              <span class="flex items-center gap-1.5">
                ${
                  isSame
                    ? '<span class="text-[9px] text-slate-400">bazla aynı</span>'
                    : `<button type="button" data-vg-copy-base="${grp.id}" data-layer-id="${lid}" class="text-[9px] font-bold text-teal-700 hover:text-teal-900 underline decoration-dotted" title="Yeni üyeleri baz üyeleriyle aynı yap">Bazı kopyala</button>`
                }
                <span class="text-[9.5px] tabular-nums text-teal-700">%${simPct.toFixed(1)}</span>
              </span>
            </div>
            <div class="flex flex-wrap gap-1">${sidePills(grp, 'new')}${inactivePillsFor('new')}${autoCustomPills(grp)}</div>
            ${inactiveSelectFor('new')}
          </div>
          ${notesHtml}
        </div>
      `;
    })
    .join('');
}

// Daraltılmış katman kartları (yalnızca görünüm; sayfa açık kaldıkça hatırlanır, sonucu etkilemez)
const collapsedVoteLayerIds = new Set();

/** Kapalı kartın özet satırı: geçiş oranları ve gruplar. */
function voteLayerSummaryText(layer) {
  const sp = clampSwingPct(layer.swingSharpRatio);
  const sg = clampSwingPct(layer.swingSharpRatioGroups ?? layer.swingSharpRatio);
  const blend = (v) => (v === 0 ? '%100 Yumuşak' : v === 100 ? '%100 Keskin' : `%${100 - v} Yumuşak / %${v} Keskin`);
  const groups = (layer.groups || []).filter((g) => (g.members || []).length > 0 || (g.baseMembers || []).length > 0);
  const groupText =
    groups.length === 0
      ? 'Grup yok'
      : `${groups.length} grup: ${groups
          .map(
            (g, i, arr) =>
              `<span class="inline-flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full" style="background:${g.color}"></span>${escapeHtml(g.name)}${i < arr.length - 1 ? ',' : ''}</span>`
          )
          .join(' ')}`;
  const clusters = (layer.clusters || []).filter((c) => (c.groupIds || []).length > 0);
  const sc = clampSwingPct(layer.swingSharpRatioClusters ?? 50);
  const clusterText = clusters.length
    ? `<span class="inline-flex flex-wrap items-center gap-1">Kümeler arası: <strong>${blend(sc)}</strong> · ${clusters
        .map(
          (c, i, arr) =>
            `<span class="inline-flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-sm" style="background:${c.color}"></span>${escapeHtml(c.name)} (${c.groupIds.length})${i < arr.length - 1 ? ',' : ''}</span>`
        )
        .join(' ')}</span>`
    : '';
  const hasSec = clusters.some((c) => getVoteClusterSections(c).length > 1);
  const sectionText = hasSec ? `<span>Bölmeler arası: <strong>${blend(clampSwingPct(layer.swingSharpRatioSections ?? 50))}</strong></span>` : '';
  return `<span>Partiler arası: <strong>${blend(sp)}</strong></span>${
    groups.length > 0 ? `<span>Gruplar arası: <strong>${blend(sg)}</strong></span>` : ''
  }${clusterText}${sectionText}<span class="inline-flex flex-wrap items-center gap-1">${groupText}</span>`;
}

function moveVoteLayer(layerId, toIndex) {
  const from = state.voteLayers.findIndex((l) => l.id === layerId);
  if (from < 0) return;
  const to = Math.max(0, Math.min(state.voteLayers.length - 1, toIndex));
  if (to === from) return;
  const [layer] = state.voteLayers.splice(from, 1);
  state.voteLayers.splice(to, 0, layer);
  // Sıra sonucu değiştirmez (birleşim ağırlıklıdır): yalnızca kartlar yeniden çizilir
  renderVoteGroupsUI();
}

function setAllVoteLayersCollapsed(collapsed) {
  collapsedVoteLayerIds.clear();
  if (collapsed) for (const l of state.voteLayers || []) collapsedVoteLayerIds.add(l.id);
  renderVoteGroupsUI();
}

let effNatBaseLevel = null; // grup kartları için grup seviyesi ülke bazları (renderVoteGroupsUI içinde güncellenir)

/** Model Ayarları: oy katmanı kartları (alt alta). Her kartta ad, ağırlık, geçiş ayarları ve oy grupları. */
function renderVoteGroupsUI() {
  const container = document.getElementById('voteLayersContainer');
  if (!container) return;
  if (!Array.isArray(state.voteLayers) || state.voteLayers.length === 0) {
    state.voteLayers = getNormalizedVoteLayers(null).map(({ share, ...l }) => l);
  }
  // Kartlar state gruplarıyla çizilir; oluşturulan partilerin otomatik üyelikleri hesapta (ctx) eklenir
  const layers = getNormalizedVoteLayers(state.voteLayers, false);
  const activeParties = getActiveParties();
  const inactiveParties = getInactiveParties();
  const sim = state.sim;
  const baseView = voteGroupBaseViewCard;
  const effNatBase2023 = (sim && sim.effectiveNationalBase) || computeEffectiveNationalBase();
  const effNatBase = baseView === 'calc' ? withCalcProvinceBases(() => computeEffectiveNationalBase()) : effNatBase2023;
  // Grup seviyesi (oluşturulan partiler yokmuş gibi) ülke geneli bazlar
  effNatBaseLevel = baseView === 'calc' ? withCalcProvinceBases(() => computeEffectiveNationalBase(), true) : effNatBase2023;
  const natSim = (sim && sim.weightedNational) || effNatBase;
  bindVoteGroupBaseViewToggles();
  const baseCtl = document.getElementById('voteGroupBaseViewCtl');
  if (baseCtl) baseCtl.innerHTML = renderVoteGroupBaseViewToggle('card', baseView);
  const multi = layers.length > 1;

  const summary = document.getElementById('voteLayersSummary');
  if (summary) {
    summary.innerHTML = layers
      .map(
        (l, i) => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200/90 text-[10px] font-bold text-slate-700 tabular-nums">
          <span class="w-1.5 h-1.5 rounded-full" style="background:${VOTE_GROUP_COLORS[i % VOTE_GROUP_COLORS.length]}"></span>${escapeHtml(l.name)}: %${(l.share * 100).toFixed(1)}</span>`
      )
      .join('');
  }

  // Görünümden kalkmış katmanların daraltma kaydını temizle
  for (const id of [...collapsedVoteLayerIds]) if (!layers.some((l) => l.id === id)) collapsedVoteLayerIds.delete(id);
  const toggleAllBtn = document.getElementById('toggleAllVoteLayersBtn');
  if (toggleAllBtn) {
    const allCollapsed = layers.every((l) => collapsedVoteLayerIds.has(l.id));
    toggleAllBtn.textContent = allCollapsed ? 'Tümünü aç' : 'Tümünü daralt';
    toggleAllBtn.setAttribute('data-collapse-all', allCollapsed ? '0' : '1');
  }

  const moveBtnCls =
    'w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold border border-slate-200/90 bg-white text-slate-600 hover:bg-slate-100 transition disabled:opacity-30 disabled:cursor-not-allowed';

  container.innerHTML = layers
    .map((layer, i) => {
      const accent = VOTE_GROUP_COLORS[i % VOTE_GROUP_COLORS.length];
      const weightVal = Number.isFinite(Number(layer.weight)) ? Number(layer.weight) : 0;
      const sharePct = layer.share * 100;
      const collapsed = collapsedVoteLayerIds.has(layer.id);
      return `
        <div class="ui-card overflow-hidden transition" data-layer-card="${layer.id}" data-layer-index="${i}">
          <div class="h-1" style="background:${accent}"></div>
          <div class="${collapsed ? 'px-4 py-2.5 space-y-1.5' : 'p-4 space-y-3'}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0 flex-1">
                <span
                  draggable="true"
                  data-vl-drag="${layer.id}"
                  class="cursor-grab active:cursor-grabbing select-none text-slate-400 hover:text-slate-700 text-base leading-none px-0.5"
                  title="Sürükleyerek sırasını değiştir"
                  aria-hidden="true"
                >⠿</span>
                <button
                  type="button"
                  data-vl-collapse="${layer.id}"
                  class="w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold text-slate-600 hover:bg-slate-100 transition shrink-0"
                  title="${collapsed ? 'Katmanı aç' : 'Katmanı daralt'}"
                  aria-expanded="${collapsed ? 'false' : 'true'}"
                >${collapsed ? '▸' : '▾'}</button>
                <span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400 shrink-0">Katman ${i + 1}</span>
                <input
                  type="text"
                  value="${escapeHtml(layer.name)}"
                  data-vl-rename="${layer.id}"
                  maxlength="32"
                  class="min-w-0 flex-1 text-sm font-extrabold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-sky-500 focus:outline-none"
                  aria-label="Katman adı"
                />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                  Ağırlık
                  <input
                    type="number"
                    min="0"
                    max="1000"
                    step="1"
                    value="${weightVal}"
                    data-vl-weight="${layer.id}"
                    class="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 text-right tabular-nums text-[11px] font-bold focus:outline-none focus:ring-2 focus:ring-sky-500"
                    aria-label="Katman ağırlığı"
                  />
                </label>
                <span class="px-1.5 py-0.5 rounded-md text-[10.5px] font-extrabold tabular-nums border ${
                  sharePct > 0.05 ? 'bg-sky-50 text-sky-900 border-sky-200' : 'bg-slate-50 text-slate-400 border-slate-200'
                }" title="Ağırlıklar otomatik olarak %100'e oranlanır">Sonuca etkisi: %${sharePct.toFixed(1)}</span>
                <span class="inline-flex items-center gap-0.5">
                  <button type="button" data-vl-move="${layer.id}" data-vl-move-to="${i - 1}" class="${moveBtnCls}" title="Yukarı taşı" aria-label="Yukarı taşı" ${i === 0 ? 'disabled' : ''}>↑</button>
                  <button type="button" data-vl-move="${layer.id}" data-vl-move-to="${i + 1}" class="${moveBtnCls}" title="Aşağı taşı" aria-label="Aşağı taşı" ${i === layers.length - 1 ? 'disabled' : ''}>↓</button>
                </span>
                <button type="button" data-vl-duplicate="${layer.id}" class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition" title="Bu katmanın kopyasını ekle">Kopyala</button>
                ${
                  multi
                    ? `<button type="button" data-vl-delete="${layer.id}" class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 transition" title="Katmanı sil">Sil</button>`
                    : ''
                }
              </div>
            </div>

            ${
              collapsed
                ? `<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-600 pl-1">${voteLayerSummaryText(layer)}</div>`
                : ''
            }
            <div class="grid gap-3 lg:grid-cols-3 items-start ${collapsed ? 'hidden' : ''}">
              <div class="space-y-3 lg:col-span-1 min-w-0">
              <div class="p-3 ui-subcard space-y-2">
                <div class="flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full bg-sky-600"></span>
                  <span class="text-xs font-extrabold text-slate-900">Oy Geçişi (Yumuşak ↔ Keskin)</span>
                </div>
                ${renderLayerSwingBlock(layer, 'party')}
                ${renderLayerSwingBlock(layer, 'group')}
                ${(layer.clusters || []).length > 0 ? renderLayerSwingBlock(layer, 'cluster') : ''}
                ${(layer.clusters || []).some((c) => getVoteClusterSections(c).length > 1) ? renderLayerSwingBlock(layer, 'section') : ''}
                <div class="flex justify-between text-[9.5px] text-slate-500">
                  <span>%100 Yumuşak (Kayıp-Paylaşım)</span>
                  <span>%100 Keskin (Katsayılı)</span>
                </div>
              </div>
              ${collapsed ? '' : renderVoteLayerMapBox(layer)}
              </div>

              <div class="p-3 ui-subcard space-y-2.5 lg:col-span-2">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <div class="flex items-center gap-1.5">
                    <span class="w-2 h-2 rounded-full bg-teal-600"></span>
                    <span class="text-xs font-extrabold text-slate-900">Oy Dağıtım Grupları</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      data-vl-split="${layer.id}"
                      aria-pressed="${splitVoteLayerIds.has(layer.id) ? 'true' : 'false'}"
                      class="px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                        splitVoteLayerIds.has(layer.id)
                          ? 'bg-teal-700 text-white border-teal-700 hover:bg-teal-800'
                          : 'bg-white text-slate-700 border-slate-200/90 hover:border-teal-400 hover:text-teal-900'
                      }"
                      title="Açıkken başka gruptaki partiye tıklamak onu taşımaz, bu gruba da ekler; partinin her gruptaki payı % kutusuyla ayarlanır (baz ve yeni ayrı). Toplam %100'den azsa kalan pay partinin tekil grubunda kalır."
                    >✂ Bölerek üyelik</button>
                    <button type="button" data-vl-preset="${layer.id}" class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 hover:border-teal-400 transition">Blok Şablonu</button>
                    <button type="button" data-vl-clear="${layer.id}" class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white hover:bg-slate-100 text-slate-600 border border-slate-200/90 transition">Temizle</button>
                  </div>
                </div>
                <div class="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxlength="28"
                    data-vl-newgroup="${layer.id}"
                    placeholder="Yeni grup adı (örn. Milliyetçi Blok)..."
                    class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200/90 bg-white text-[11px] font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <button type="button" data-vl-addgroup="${layer.id}" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-teal-600 hover:bg-teal-700 text-white transition shrink-0">+ Ekle</button>
                </div>
                ${renderLayerClustersBar(layer)}
                <div class="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3 items-start">
                  ${renderLayerGroupCards(layer, activeParties, inactiveParties, effNatBase, natSim, baseView)}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
  mountVoteLayerMaps();
}

/*************************************************************************
 * KATMAN KARTI · İL BAZLARI HARİTASI
 * Açık katman kartında seçilen kümenin / bölmenin / grubun il bazları (Hesap ya da 2023, kart
 * anahtarına göre) renk tonuyla gösterilir. Harita şablonu bir kez kurulur, kartlara kopyalanır.
 *************************************************************************/
const voteLayerMapSel = new Map();
const voteLayerMapLevel = new Map();
let voteLayerMapTemplate = null;
let voteLayerDistrictMapTemplate = null;
let voteLayerMapCache = new Map();
let voteLayerDistMapCache = new Map();
const voteLayerMapZoomMap = new Map();

/** Katmanın haritada seçilebilen birimleri: kümeler, bölmeler (birden fazlaysa), gruplar. */
function voteLayerMapUnits(layer) {
  const groups = (layer.groups || []).filter((g) => (g.baseMembers || g.members || []).length > 0 || (g.members || []).length > 0);
  const gIds = new Set(groups.map((g) => g.id));
  const units = [];
  for (const c of layer.clusters || []) {
    const gids = (c.groupIds || []).filter((gid) => gIds.has(gid));
    if (gids.length === 0) continue;
    units.push({ key: `c:${c.id}`, label: `Küme · ${c.name}`, color: c.color, groupIds: gids });
    const secs = getVoteClusterSections(c);
    if (secs.length > 1) {
      for (const sec of secs) {
        const sg = gids.filter((gid) => voteGroupSectionId(c, gid) === sec.id);
        if (sg.length > 0) units.push({ key: `s:${sec.id}`, label: `Bölme · ${c.name} / ${sec.name}`, color: c.color, groupIds: sg });
      }
    }
  }
  for (const g of groups) units.push({ key: `g:${g.id}`, label: `Grup · ${g.name}`, color: g.color, groupIds: [g.id] });
  return units;
}

function getVoteLayerMapLevel(layerId) {
  return voteLayerMapLevel.get(layerId) === 'district' ? 'district' : 'province';
}

function renderVoteLayerMapBox(layer) {
  const units = voteLayerMapUnits(layer);
  if (units.length === 0) return '';
  let sel = voteLayerMapSel.get(layer.id);
  if (!units.some((u) => u.key === sel)) sel = units[0].key;
  voteLayerMapSel.set(layer.id, sel);
  const lvl = getVoteLayerMapLevel(layer.id);
  const isDist = lvl === 'district';
  return `
    <div class="p-3 ui-subcard space-y-1.5" data-vl-mapbox="${layer.id}">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
          <span class="w-2 h-2 rounded-full bg-teal-600 shrink-0"></span>
          <span data-vl-maptitle="${layer.id}">${isDist ? 'İlçe Bazları Haritası' : 'İl Bazları Haritası'}</span>
        </span>
        <div class="flex items-center gap-1.5 shrink-0">
          <div class="inline-flex rounded-md p-0.5 bg-slate-100 border border-slate-200/90 text-[9.5px]" role="group" aria-label="Baz harita düzeyi">
            <button
              type="button"
              data-vl-maplevel="${layer.id}"
              data-level="province"
              aria-pressed="${!isDist ? 'true' : 'false'}"
              class="px-1.5 py-0.5 rounded font-bold transition ${!isDist ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/70'}"
            >İl</button>
            <button
              type="button"
              data-vl-maplevel="${layer.id}"
              data-level="district"
              aria-pressed="${isDist ? 'true' : 'false'}"
              class="px-1.5 py-0.5 rounded font-bold transition ${isDist ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/70'}"
            >İlçe</button>
          </div>
          <span class="text-[9.5px] font-bold text-slate-500">${voteGroupBaseViewCard === 'calc' ? 'Hesap bazı' : '2023 bazı'}</span>
        </div>
      </div>
      <select data-vl-mapsel="${layer.id}" aria-label="Haritada gösterilecek birim" class="w-full px-1.5 py-1 rounded-md border border-slate-200 bg-white text-[10.5px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500">
        ${units.map((u) => `<option value="${escapeHtml(u.key)}" ${u.key === sel ? 'selected' : ''}>${escapeHtml(u.label)}</option>`).join('')}
      </select>
      <div class="relative w-full aspect-[22/10] rounded-lg bg-slate-50 border border-slate-200 overflow-hidden">
        <div data-vl-map="${layer.id}" class="w-full h-full"></div>
        <div data-vl-mapzoom="${layer.id}" class="${isDist ? '' : 'hidden '}absolute top-1.5 right-1.5 flex items-center gap-0.5 bg-white/95 p-0.5 rounded-md border border-slate-200/90 shadow-xs text-[10px] font-bold">
          <button type="button" data-vl-zoom-btn="in" data-layer-id="${layer.id}" class="w-5 h-5 rounded hover:bg-slate-100 text-slate-800 flex items-center justify-center" title="Yakınlaştır">+</button>
          <button type="button" data-vl-zoom-btn="out" data-layer-id="${layer.id}" class="w-5 h-5 rounded hover:bg-slate-100 text-slate-800 flex items-center justify-center" title="Uzaklaştır">−</button>
          <button type="button" data-vl-zoom-btn="reset" data-layer-id="${layer.id}" class="px-1 h-5 rounded hover:bg-slate-100 text-slate-600 text-[9px]" title="Yakınlaştırmayı sıfırla">↺</button>
        </div>
      </div>
      <div data-vl-maplegend="${layer.id}" class="flex items-center justify-between gap-1 text-[9.5px] font-semibold text-slate-600 tabular-nums"></div>
      <div data-vl-mapinfo="${layer.id}" class="text-[9.5px] text-slate-500 leading-snug min-h-[1.2em]">${isDist ? 'İlçenin üzerine gelin (tekerlekle yakınlaştırabilirsiniz).' : 'İlin üzerine gelin.'}</div>
    </div>`;
}

function getVoteLayerMapTemplate() {
  if (voteLayerMapTemplate) return voteLayerMapTemplate;
  if (typeof TURKEY_SVG_PROVINCES === 'undefined') return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660');
  svg.setAttribute('class', 'w-full h-full block');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  for (const [pid, obj] of Object.entries(TURKEY_SVG_PROVINCES)) {
    if (!obj || !obj.d) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', obj.d);
    path.setAttribute('data-prov', pid);
    path.setAttribute('stroke', '#ffffff');
    path.setAttribute('stroke-width', '1.2');
    path.setAttribute('fill', '#e2e8f0');
    svg.appendChild(path);
  }
  voteLayerMapTemplate = svg;
  return svg;
}

function getVoteLayerDistrictMapTemplate() {
  if (voteLayerDistrictMapTemplate) return voteLayerDistrictMapTemplate;
  const allDistData = typeof getProvinceDistrictsDataMap === 'function'
    ? getProvinceDistrictsDataMap()
    : (typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : null);
  if (!allDistData) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660');
  svg.setAttribute('class', 'w-full h-full block');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  const rootG = document.createElementNS(NS, 'g');
  rootG.setAttribute('class', 'vl-dist-root');
  const distsG = document.createElementNS(NS, 'g');
  distsG.setAttribute('stroke-linecap', 'round');
  distsG.setAttribute('stroke-linejoin', 'round');

  for (const provKey of Object.keys(allDistData)) {
    const cfg = allDistData[provKey];
    if (!cfg || !Array.isArray(cfg.districts)) continue;
    for (const d of cfg.districts) {
      if (!d || !d.d) continue;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d.d);
      path.setAttribute('data-dist', d.id);
      path.setAttribute('data-prov', String(cfg.provId));
      path.setAttribute('data-dist-name', d.name || d.id);
      path.setAttribute('stroke', '#ffffff');
      path.setAttribute('stroke-width', '0.35');
      path.setAttribute('fill', '#e2e8f0');
      distsG.appendChild(path);
    }
  }
  rootG.appendChild(distsG);

  if (typeof TURKEY_SVG_PROVINCES !== 'undefined') {
    const bordersG = document.createElementNS(NS, 'g');
    bordersG.setAttribute('pointer-events', 'none');
    bordersG.setAttribute('stroke-linecap', 'round');
    bordersG.setAttribute('stroke-linejoin', 'round');
    for (const obj of Object.values(TURKEY_SVG_PROVINCES)) {
      if (!obj || !obj.d) continue;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', obj.d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', '#ffffff');
      path.setAttribute('stroke-width', '1.05');
      bordersG.appendChild(path);
    }
    rootG.appendChild(bordersG);
  }

  svg.appendChild(rootG);
  voteLayerDistrictMapTemplate = svg;
  return svg;
}

function getVoteLayerMapCacheKey(layer) {
  return JSON.stringify([
    voteGroupBaseViewCard,
    layer.groups,
    layer.clusters,
    getActivePartyIds(),
    state.alliances,
    state.nationalJointLists,
    state.baseMerges,
    state.turnoutParty,
    state.turnoutNonVoters,
    getCustomParties(),
  ]);
}

/** Katmanın il grup bazları (önbellekli: katman yapısı, aktif partiler, ittifaklar, katılım, baz görünümü). */
function getVoteLayerMapBases(layer) {
  const mode = voteGroupBaseViewCard;
  const key = getVoteLayerMapCacheKey(layer);
  const hit = voteLayerMapCache.get(layer.id);
  if (hit && hit.key === key) return hit.data;
  const data = computeLayerProvinceGroupBases(layer, mode);
  voteLayerMapCache.set(layer.id, { key, data });
  return data;
}

/** Katmanın 973 ilçe grup bazları (önbellekli). */
function getVoteLayerDistrictMapBases(layer) {
  const mode = voteGroupBaseViewCard;
  const key = getVoteLayerMapCacheKey(layer);
  const hit = voteLayerDistMapCache.get(layer.id);
  if (hit && hit.key === key) return hit.data;
  const data = computeLayerDistrictGroupBases(layer, mode);
  voteLayerDistMapCache.set(layer.id, { key, data });
  return data;
}

function attachVoteLayerDistrictZoom(layerId, svg) {
  if (typeof d3 === 'undefined' || !svg) return;
  const d3Svg = d3.select(svg);
  const rootG = d3Svg.select('g.vl-dist-root');
  if (rootG.empty()) return;
  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([
      [-80, -80],
      [1540, 720],
    ]);
  if (typeof window.configureSmoothMapZoom === 'function') {
    window.configureSmoothMapZoom(d3Svg, rootG, zoomBehavior);
  } else {
    zoomBehavior.on('zoom', (event) => {
      rootG.attr('transform', event.transform);
    });
    d3Svg.call(zoomBehavior);
    d3Svg.on('dblclick.zoom', null);
  }
  voteLayerMapZoomMap.set(layerId, { d3Svg, zoomBehavior });
}

function mountSingleVoteLayerMap(layer) {
  const host = document.querySelector(`[data-vl-map="${layer.id}"]`);
  if (!host) return;
  const isDist = getVoteLayerMapLevel(layer.id) === 'district';
  const tpl = isDist ? getVoteLayerDistrictMapTemplate() : getVoteLayerMapTemplate();
  if (!tpl) return;
  const svg = tpl.cloneNode(true);
  host.replaceChildren(svg);
  if (isDist) {
    attachVoteLayerDistrictZoom(layer.id, svg);
  } else {
    voteLayerMapZoomMap.delete(layer.id);
  }
  const titleEl = document.querySelector(`[data-vl-maptitle="${layer.id}"]`);
  if (titleEl) titleEl.textContent = isDist ? 'İlçe Bazları Haritası' : 'İl Bazları Haritası';
  const zoomWrap = document.querySelector(`[data-vl-mapzoom="${layer.id}"]`);
  if (zoomWrap) zoomWrap.classList.toggle('hidden', !isDist);
  const infoEl = document.querySelector(`[data-vl-mapinfo="${layer.id}"]`);
  if (infoEl) {
    infoEl.textContent = isDist
      ? 'İlçenin üzerine gelin (tekerlekle yakınlaştırabilirsiniz).'
      : 'İlin üzerine gelin.';
  }
  document.querySelectorAll(`[data-vl-maplevel="${layer.id}"]`).forEach((btn) => {
    const active = btn.getAttribute('data-level') === (isDist ? 'district' : 'province');
    btn.className = active
      ? 'px-1.5 py-0.5 rounded font-bold transition bg-slate-900 text-white shadow-2xs'
      : 'px-1.5 py-0.5 rounded font-bold transition text-slate-600 hover:bg-slate-200/70';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  updateVoteLayerMap(layer);
}

function mountVoteLayerMaps() {
  const activeIds = new Set((state.voteLayers || []).map((l) => l.id));
  for (const id of [...voteLayerMapCache.keys()]) if (!activeIds.has(id)) voteLayerMapCache.delete(id);
  for (const id of [...voteLayerDistMapCache.keys()]) if (!activeIds.has(id)) voteLayerDistMapCache.delete(id);
  for (const id of [...voteLayerMapLevel.keys()]) if (!activeIds.has(id)) voteLayerMapLevel.delete(id);
  for (const id of [...voteLayerMapZoomMap.keys()]) if (!activeIds.has(id)) voteLayerMapZoomMap.delete(id);
  for (const host of document.querySelectorAll('[data-vl-map]')) {
    const layer = getVoteLayerById(host.getAttribute('data-vl-map'));
    if (!layer) continue;
    mountSingleVoteLayerMap(layer);
  }
}

function updateVoteLayerMap(layer) {
  const host = document.querySelector(`[data-vl-map="${layer.id}"]`);
  if (!host || !host.firstChild) return;
  const units = voteLayerMapUnits(layer);
  const unit = units.find((u) => u.key === voteLayerMapSel.get(layer.id)) || units[0];
  if (!unit) return;
  const isDist = getVoteLayerMapLevel(layer.id) === 'district';
  let data;
  try {
    data = isDist ? getVoteLayerDistrictMapBases(layer) : getVoteLayerMapBases(layer);
  } catch (err) {
    console.error(err);
    return;
  }
  const vals = {};
  let mn = Infinity;
  let mx = -Infinity;
  if (isDist) {
    const byDist = data.byDist || {};
    for (const [did, row] of Object.entries(byDist)) {
      const v = unit.groupIds.reduce((a, gid) => a + (row[gid] || 0), 0);
      vals[did] = v;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
  } else {
    for (const prov of PROVINCES) {
      const row = (data.byProv && data.byProv[prov.id]) || {};
      const v = unit.groupIds.reduce((a, gid) => a + (row[gid] || 0), 0);
      vals[prov.id] = v;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
  }
  if (!Number.isFinite(mn) || !Number.isFinite(mx)) {
    mn = 0;
    mx = 0;
  }
  const nat = unit.groupIds.reduce((a, gid) => a + ((data.nat && data.nat[gid]) || 0), 0);
  const span = mx - mn > 1e-9 ? mx - mn : 1;
  const baseColor = unit.color || '#0f766e';
  const lowColor = d3.interpolateRgb ? d3.interpolateRgb('#f1f5f9', baseColor)(0.08) : `${baseColor}14`;
  const paintFill = (path, v) => {
    const t = 0.08 + 0.92 * ((v - mn) / span);
    const fillHex = d3.interpolateRgb ? d3.interpolateRgb('#f1f5f9', baseColor)(t) : baseColor;
    path.setAttribute('fill', fillHex);
    path.setAttribute('fill-opacity', '0.98');
    path.setAttribute('data-val', v.toFixed(1));
  };
  if (isDist) {
    for (const path of host.querySelectorAll('path[data-dist]')) {
      const did = path.getAttribute('data-dist');
      const v = vals[did];
      if (v === undefined) continue;
      paintFill(path, v);
    }
  } else {
    for (const path of host.querySelectorAll('path[data-prov]')) {
      const pid = Number(path.getAttribute('data-prov'));
      const v = vals[pid];
      if (v === undefined) continue;
      paintFill(path, v);
    }
  }
  const legend = document.querySelector(`[data-vl-maplegend="${layer.id}"]`);
  if (legend) {
    legend.innerHTML = `<span>%${mn.toFixed(1)}</span>
      <span class="flex-1 h-1.5 mx-1.5 rounded-full" style="background:linear-gradient(90deg, ${lowColor}, ${baseColor})"></span>
      <span>%${mx.toFixed(1)}</span>
      <span class="ml-2 text-slate-500">Türkiye %${nat.toFixed(1)}</span>`;
  }
}

/** Harita olayları: birim seçimi, il/ilçe geçişi, zoom düğmeleri ve hover değeri. */
function bindVoteLayerMapEvents(container) {
  container.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('[data-vl-mapsel]')) return;
    const layer = getVoteLayerById(el.getAttribute('data-vl-mapsel'));
    if (!layer) return;
    voteLayerMapSel.set(layer.id, el.value);
    updateVoteLayerMap(layer);
  });
  container.addEventListener('click', (e) => {
    const lvlBtn = e.target.closest && e.target.closest('[data-vl-maplevel]');
    if (lvlBtn) {
      const layer = getVoteLayerById(lvlBtn.getAttribute('data-vl-maplevel'));
      if (!layer) return;
      const nextLvl = lvlBtn.getAttribute('data-level') === 'district' ? 'district' : 'province';
      if (getVoteLayerMapLevel(layer.id) === nextLvl) return;
      voteLayerMapLevel.set(layer.id, nextLvl);
      mountSingleVoteLayerMap(layer);
      return;
    }
    const zBtn = e.target.closest && e.target.closest('[data-vl-zoom-btn]');
    if (zBtn) {
      const lid = zBtn.getAttribute('data-layer-id');
      const z = voteLayerMapZoomMap.get(lid);
      if (!z || typeof d3 === 'undefined') return;
      const act = zBtn.getAttribute('data-vl-zoom-btn');
      if (act === 'in') z.d3Svg.transition().duration(180).call(z.zoomBehavior.scaleBy, 1.45);
      else if (act === 'out') z.d3Svg.transition().duration(180).call(z.zoomBehavior.scaleBy, 1 / 1.45);
      else if (act === 'reset') z.d3Svg.transition().duration(220).call(z.zoomBehavior.transform, d3.zoomIdentity);
    }
  });
  container.addEventListener('mouseover', (e) => {
    const distPath = e.target.closest && e.target.closest('[data-vl-map] path[data-dist]');
    if (distPath) {
      const host = distPath.closest('[data-vl-map]');
      const lid = host.getAttribute('data-vl-map');
      const info = document.querySelector(`[data-vl-mapinfo="${lid}"]`);
      const prov = PROVINCE_MAP[Number(distPath.getAttribute('data-prov'))];
      const dName = distPath.getAttribute('data-dist-name') || distPath.getAttribute('data-dist');
      if (info) {
        info.innerHTML = `${prov ? `<span class="text-slate-500">${escapeHtml(prov.name)} /</span> ` : ''}<strong class="text-slate-800">${escapeHtml(dName)}</strong>: %${distPath.getAttribute('data-val') || '0.0'}`;
      }
      for (const p of host.querySelectorAll('path[data-dist][stroke="#0f172a"]')) {
        p.setAttribute('stroke', '#ffffff');
        p.setAttribute('stroke-width', '0.35');
      }
      distPath.setAttribute('stroke', '#0f172a');
      distPath.setAttribute('stroke-width', '1.4');
      distPath.parentNode.appendChild(distPath);
      return;
    }
    const path = e.target.closest && e.target.closest('[data-vl-map] path[data-prov]');
    if (!path) return;
    const host = path.closest('[data-vl-map]');
    const lid = host.getAttribute('data-vl-map');
    const info = document.querySelector(`[data-vl-mapinfo="${lid}"]`);
    const prov = PROVINCE_MAP[Number(path.getAttribute('data-prov'))];
    if (info && prov) info.innerHTML = `<strong class="text-slate-800">${escapeHtml(prov.name)}</strong>: %${path.getAttribute('data-val') || '0.0'}`;
    for (const p of host.querySelectorAll('path[stroke="#0f172a"]')) {
      p.setAttribute('stroke', '#ffffff');
      p.setAttribute('stroke-width', '1.2');
    }
    path.setAttribute('stroke', '#0f172a');
    path.setAttribute('stroke-width', '2.4');
    path.parentNode.appendChild(path);
  });
}

function addVoteLayer(sourceLayerId = null) {
  const src = sourceLayerId ? getVoteLayerById(sourceLayerId) : null;
  const seq = state.nextVoteLayerSeq || state.voteLayers.length + 1;
  const layer = src
    ? {
        ...JSON.parse(JSON.stringify(src)),
        id: `vl_${seq}_${Date.now()}`,
        name: `${src.name} (kopya)`.slice(0, 32),
      }
    : {
        id: `vl_${seq}_${Date.now()}`,
        name: `Katman ${seq}`,
        weight: 100,
        swingSharpRatio: 50,
        swingSharpRatioGroups: 50,
        swingSharpRatioClusters: 50,
        swingSharpRatioSections: 50,
        groups: [],
        clusters: [],
      };
  if (src) {
    // Kopyadaki grupların kimlikleri yenilenir (katmanlar bağımsızdır)
    const idMap = {};
    layer.groups = layer.groups.map((g, i) => {
      const id = `vg_custom_${state.nextVoteGroupSeq + i}_${Date.now()}`;
      idMap[g.id] = id;
      return { ...g, id };
    });
    state.nextVoteGroupSeq += layer.groups.length;
    layer.clusters = (layer.clusters || []).map((c, i) => {
      const id = `vc_${i + 1}_${Date.now()}`;
      const secMap = {};
      const sections = getVoteClusterSections(c).map((sec, j) => {
        secMap[sec.id] = `${id}__s${j + 1}`;
        return { id: secMap[sec.id], name: sec.name };
      });
      const groupSection = {};
      for (const [gid, sid] of Object.entries(c.groupSection || {})) if (idMap[gid] && secMap[sid]) groupSection[idMap[gid]] = secMap[sid];
      return { ...c, id, groupIds: (c.groupIds || []).map((gid) => idMap[gid]).filter(Boolean), sections, groupSection };
    });
  }
  state.voteLayers.push(layer);
  state.nextVoteLayerSeq = seq + 1;
  recomputeAndRender();
}

function deleteVoteLayer(layerId) {
  if (state.voteLayers.length <= 1) return;
  state.voteLayers = state.voteLayers.filter((l) => l.id !== layerId);
  recomputeAndRender();
}

const VOTE_CLUSTER_COLORS = ['#0F766E', '#7C3AED', '#B45309'];

/** Kümenin bölmelerini (yoksa varsayılan Bölme 1) ve grup → bölme eşlemesini garanti eder. */
function ensureVoteClusterSections(c) {
  if (!Array.isArray(c.sections) || c.sections.length === 0) c.sections = getVoteClusterSections(c).map((x) => ({ ...x }));
  if (!c.groupSection || typeof c.groupSection !== 'object') c.groupSection = {};
  return c.sections;
}

/** Grubun kümedeki bölmesi (seçilmemişse / geçersizse ilk bölme). */
function voteGroupSectionId(c, gid) {
  const secs = getVoteClusterSections(c);
  const sid = c.groupSection && c.groupSection[gid];
  return secs.some((x) => x.id === sid) ? sid : secs[0].id;
}

/** Katmanın küme çubuğu: kümeler (ad, grup sayısı, sil), her kümenin bölmeleri ve "+ Küme" (en fazla 3). */
function renderLayerClustersBar(layer) {
  const clusters = layer.clusters || [];
  const groupIds = new Set((layer.groups || []).map((g) => g.id));
  const canAdd = clusters.length < MAX_VOTE_CLUSTERS && (layer.groups || []).length > 0;
  const nC = Math.min(3, clusters.length);
  const posBadge = (name) =>
    `<span class="px-1 rounded text-[8.5px] font-extrabold uppercase tracking-wide ${
      name === 'Sol' ? 'bg-rose-50 text-rose-700 border border-rose-200' : name === 'Sağ' ? 'bg-sky-50 text-sky-800 border border-sky-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
    }" title="Yumuşak geçiş zincirindeki konum (sıraya göre)">${name}</span>`;
  const moveBtn = (attr, id, dir, extra, enabled, title) =>
    `<button type="button" ${attr}="${id}" data-dir="${dir}" ${extra} class="w-3.5 h-3.5 rounded flex items-center justify-center text-[9px] ${
      enabled ? 'text-slate-500 hover:text-teal-800 hover:bg-teal-50' : 'text-slate-300 cursor-not-allowed'
    }" ${enabled ? '' : 'disabled'} title="${title}">${dir < 0 ? '◀' : '▶'}</button>`;
  const boxes = clusters
    .map((c, ci) => {
      const cPos = VOTE_POS_NAMES[VOTE_CLUSTER_POS[nC][ci]] || 'Sağ';
      const gids = (c.groupIds || []).filter((gid) => groupIds.has(gid));
      const n = gids.length;
      const secs = getVoteClusterSections(c);
      const canAddSec = secs.length < MAX_VOTE_SECTIONS;
      const nS = Math.min(3, secs.length);
      const secChips = secs
        .map((sec, j) => {
          const sn = gids.filter((gid) => voteGroupSectionId(c, gid) === sec.id).length;
          const sExtra = `data-cluster-id="${c.id}" data-layer-id="${layer.id}"`;
          return `<span class="inline-flex items-center gap-1 pl-0.5 pr-0.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[9.5px] font-semibold" data-vs-chip="${sec.id}">
              ${nS > 1 ? moveBtn('data-vs-move', sec.id, -1, sExtra, j > 0, 'Bölmeyi sola taşı') : ''}
              ${posBadge(VOTE_POS_NAMES[VOTE_SECTION_POS[nS][j]] || 'Sağ')}
              <input
                type="text"
                value="${escapeHtml(sec.name)}"
                data-vs-rename="${sec.id}"
                data-cluster-id="${c.id}"
                data-layer-id="${layer.id}"
                maxlength="20"
                class="w-16 min-w-0 bg-transparent border-b border-transparent focus:border-teal-500 focus:outline-none text-slate-800"
                aria-label="Bölme adı"
              />
              <span class="text-[9px] ${sn > 0 ? 'text-teal-800' : 'text-slate-400'}">${sn} grup</span>
              ${
                j > 0
                  ? `<button type="button" data-vs-delete="${sec.id}" data-cluster-id="${c.id}" data-layer-id="${layer.id}" class="w-3.5 h-3.5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50" title="Bölmeyi sil (grupları ${escapeHtml(secs[0].name)}'e geçer)">✕</button>`
                  : ''
              }
              ${nS > 1 ? moveBtn('data-vs-move', sec.id, 1, sExtra, j < nS - 1, 'Bölmeyi sağa taşı') : ''}
            </span>`;
        })
        .join('');
      return `<div class="flex flex-col gap-1 p-1.5 rounded-lg border bg-white" style="border-color:${c.color}" data-vc-box="${c.id}">
          <div class="flex items-center gap-1 text-[10px] font-bold">
            ${nC > 1 ? moveBtn('data-vc-move', c.id, -1, `data-layer-id="${layer.id}"`, ci > 0, 'Kümeyi sola taşı') : ''}
            ${posBadge(cPos)}
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${c.color}"></span>
            <input
              type="text"
              value="${escapeHtml(c.name)}"
              data-vc-rename="${c.id}"
              data-layer-id="${layer.id}"
              maxlength="20"
              class="w-20 min-w-0 bg-transparent border-b border-transparent focus:border-teal-500 focus:outline-none text-slate-900"
              aria-label="Küme adı"
            />
            <span class="text-[9px] font-semibold ${n > 0 ? 'text-teal-800' : 'text-slate-400'}" title="${
              n > 0 ? 'Bu kümedeki grup sayısı' : 'Küme boş — en az 1 grup ekleyin'
            }">${n} grup</span>
            <button type="button" data-vc-delete="${c.id}" data-layer-id="${layer.id}" class="ml-auto w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50" title="Kümeyi sil (gruplar kümesiz kalır)">✕</button>
            ${nC > 1 ? moveBtn('data-vc-move', c.id, 1, `data-layer-id="${layer.id}"`, ci < nC - 1, 'Kümeyi sağa taşı') : ''}
          </div>
          <div class="flex flex-wrap items-center gap-1">
            <span class="text-[9px] font-extrabold uppercase tracking-wide text-slate-500" title="Bölmeler küme ile grup arasındaki seviyedir: kümenin oyu önce bölmeler arasında, sonra bölmenin içinde gruplar arasında dağıtılır. Bölmesi seçilmeyen gruplar ilk bölmededir.">Bölmeler</span>
            ${secChips}
            <button
              type="button"
              data-vs-add="${c.id}"
              data-layer-id="${layer.id}"
              class="px-1.5 py-0.5 rounded text-[9.5px] font-bold border transition ${
                canAddSec ? 'bg-white hover:bg-teal-100 text-teal-900 border-teal-300' : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
              }"
              ${canAddSec ? '' : 'disabled'}
              title="${canAddSec ? 'Bu kümeye yeni bölme ekle' : 'Bir kümede en fazla 3 bölme'}"
            >+ Bölme (${secs.length}/${MAX_VOTE_SECTIONS})</button>
          </div>
        </div>`;
    })
    .join('');
  return `<div class="flex flex-wrap items-start gap-1.5 p-2 rounded-[10px] bg-white/80 border border-dashed border-slate-300">
      <span class="self-center text-[10px] font-extrabold uppercase tracking-wide text-slate-700" title="Kümeler grupların üst seviyesidir: önce kümeler arası, sonra küme içinde bölmeler arası, sonra bölme içinde gruplar arası, sonra grup içinde partiler arası hesaplanır. Kümeye konmayan gruplar ve grupsuz partiler kendi başlarına sayılır. Konum (Sol / Merkez / Sağ) sıraya göredir ve Yumuşak geçişin yönünü belirler; ◀ ▶ ile sıra değiştirilir. Kümesizler Yumuşak geçişte Merkez kümenin Merkez bölmesi sayılır.">Kümeler</span>
      ${boxes || '<span class="self-center text-[10px] text-slate-500">Yok — grupları en fazla 3 kümede toplayabilirsiniz (3 aşamalı hesap); kümeler en fazla 3 bölmeye ayrılabilir.</span>'}
      <button
        type="button"
        data-vc-add="${layer.id}"
        class="ml-auto self-center px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
          canAdd ? 'bg-white hover:bg-teal-100 text-teal-900 border-teal-300' : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
        }"
        ${canAdd ? '' : 'disabled'}
        title="${clusters.length >= MAX_VOTE_CLUSTERS ? 'En fazla 3 küme' : (layer.groups || []).length === 0 ? 'Önce grup ekleyin' : 'Yeni küme ekle'}"
      >+ Küme (${clusters.length}/${MAX_VOTE_CLUSTERS})</button>
    </div>`;
}

/** Kümenin sırasını değiştirir (konum: Sol / Merkez / Sağ sıraya göre). */
function moveVoteCluster(layerId, clusterId, dir) {
  const layer = getVoteLayerById(layerId);
  if (!layer || !Array.isArray(layer.clusters)) return;
  const i = layer.clusters.findIndex((c) => c.id === clusterId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= layer.clusters.length) return;
  [layer.clusters[i], layer.clusters[j]] = [layer.clusters[j], layer.clusters[i]];
  recomputeAndRender();
}

/** Bölmenin sırasını değiştirir; grupların bölmeleri korunur (ilk bölme değişse bile). */
function moveVoteSection(layerId, clusterId, sectionId, dir) {
  const layer = getVoteLayerById(layerId);
  const c = layer ? (layer.clusters || []).find((x) => x.id === clusterId) : null;
  if (!c) return;
  const secs = ensureVoteClusterSections(c);
  const i = secs.findIndex((x) => x.id === sectionId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= secs.length) return;
  for (const gid of c.groupIds || []) c.groupSection[gid] = voteGroupSectionId(c, gid);
  [secs[i], secs[j]] = [secs[j], secs[i]];
  for (const gid of Object.keys(c.groupSection)) if (c.groupSection[gid] === secs[0].id) delete c.groupSection[gid];
  recomputeAndRender();
}

/** Kümeye yeni bölme ekler (en fazla 3); boş bölme sonucu değiştirmez. */
function addVoteSection(layerId, clusterId) {
  const layer = getVoteLayerById(layerId);
  const c = layer ? (layer.clusters || []).find((x) => x.id === clusterId) : null;
  if (!c) return;
  const secs = ensureVoteClusterSections(c);
  if (secs.length >= MAX_VOTE_SECTIONS) return;
  const used = new Set(secs.map((x) => x.id));
  let k = secs.length + 1;
  while (used.has(`${c.id}__s${k}`)) k++;
  const names = new Set(secs.map((x) => x.name));
  let m = secs.length + 1;
  while (names.has(`Bölme ${m}`)) m++;
  secs.push({ id: `${c.id}__s${k}`, name: `Bölme ${m}` });
  renderVoteGroupsUI();
}

/** Bölmeyi siler (ilk bölme silinemez); grupları ilk bölmeye geçer. */
function deleteVoteSection(layerId, clusterId, sectionId) {
  const layer = getVoteLayerById(layerId);
  const c = layer ? (layer.clusters || []).find((x) => x.id === clusterId) : null;
  if (!c) return;
  const secs = ensureVoteClusterSections(c);
  if (secs.length <= 1 || secs[0].id === sectionId) return;
  c.sections = secs.filter((x) => x.id !== sectionId);
  let moved = false;
  for (const gid of Object.keys(c.groupSection)) {
    if (c.groupSection[gid] === sectionId) {
      delete c.groupSection[gid];
      if ((c.groupIds || []).includes(gid)) moved = true;
    }
  }
  if (moved) recomputeAndRender();
  else renderVoteGroupsUI();
}

/** Grubu kümesinin bir bölmesine koyar. */
function setVoteGroupSection(layerId, groupId, sectionId) {
  const layer = getVoteLayerById(layerId);
  const c = layer ? (layer.clusters || []).find((x) => (x.groupIds || []).includes(groupId)) : null;
  if (!c) return;
  const secs = ensureVoteClusterSections(c);
  if (!secs.some((x) => x.id === sectionId) || secs[0].id === sectionId) delete c.groupSection[groupId];
  else c.groupSection[groupId] = sectionId;
  recomputeAndRender();
}

function addVoteCluster(layerId) {
  const layer = getVoteLayerById(layerId);
  if (!layer) return;
  if (!Array.isArray(layer.clusters)) layer.clusters = [];
  if (layer.clusters.length >= MAX_VOTE_CLUSTERS) return;
  const used = new Set(layer.clusters.map((c) => c.color));
  const color = VOTE_CLUSTER_COLORS.find((c) => !used.has(c)) || VOTE_CLUSTER_COLORS[0];
  const n = layer.clusters.length + 1;
  const id = `vc_${n}_${Date.now()}`;
  layer.clusters.push({ id, name: `Küme ${n}`, color, groupIds: [], sections: [{ id: `${id}__s1`, name: 'Bölme 1' }], groupSection: {} });
  // Küme eklemek sonucu değiştirmez (boş küme); yalnızca kartlar yeniden çizilir
  renderVoteGroupsUI();
}

function setVoteGroupCluster(layerId, groupId, clusterId) {
  const layer = getVoteLayerById(layerId);
  if (!layer || !Array.isArray(layer.clusters)) return;
  for (const c of layer.clusters) {
    c.groupIds = (c.groupIds || []).filter((gid) => gid !== groupId);
    if (c.groupSection) delete c.groupSection[groupId];
  }
  const target = layer.clusters.find((c) => c.id === clusterId);
  if (target) target.groupIds.push(groupId);
  recomputeAndRender();
}

/** Silinen / değişen grupların kimliklerini kümelerden temizler. */
function pruneVoteClusters(layer) {
  if (!layer || !Array.isArray(layer.clusters)) return;
  const ids = new Set((layer.groups || []).map((g) => g.id));
  for (const c of layer.clusters) {
    c.groupIds = (c.groupIds || []).filter((gid) => ids.has(gid));
    if (c.groupSection) {
      const secIds = new Set(getVoteClusterSections(c).map((x) => x.id));
      for (const gid of Object.keys(c.groupSection)) if (!c.groupIds.includes(gid) || !secIds.has(c.groupSection[gid])) delete c.groupSection[gid];
    }
  }
}

function addVoteGroup(layerId, customName = '') {
  const layer = getVoteLayerById(layerId);
  if (!layer) return;
  const idx = layer.groups.length;
  const color = VOTE_GROUP_COLORS[(state.nextVoteGroupSeq - 1 + idx) % VOTE_GROUP_COLORS.length];
  const name = customName.trim() || `Grup ${state.nextVoteGroupSeq}`;
  layer.groups.push({
    id: `vg_custom_${state.nextVoteGroupSeq}_${Date.now()}`,
    name,
    color,
    members: [],
    baseMembers: [],
  });
  state.nextVoteGroupSeq += 1;
  recomputeAndRender();
}

/**
 * Partiyi bir katmandaki grubun baz ('base'), yeni ('new') ya da iki ('both') üyeliğine ekler/çıkarır.
 * Normalde parti tıklanan gruba taşınır; "Bölerek üyelik" açıkken diğer gruplarda kalır ve bu gruba bir payla eklenir
 * (her tarafta paylar ayrı; katmanlar birbirinden bağımsızdır). Çıkarma yalnızca tıklanan gruptan yapılır.
 */
function togglePartyInVoteGroup(layerId, groupId, partyId, side = 'both') {
  const layer = getVoteLayerById(layerId);
  if (!layer) return;
  const targetGrp = layer.groups.find((g) => g.id === groupId);
  if (!targetGrp) return;
  ensureVoteGroupBaseMembers(layer);

  const fields = side === 'base' ? ['baseMembers'] : side === 'new' ? ['members'] : ['members', 'baseMembers'];
  const sideOf = (f) => (f === 'baseMembers' ? 'base' : 'new');
  const alreadyIn = fields.some((f) => targetGrp[f].includes(partyId));

  // Bölerek üyelik: parti diğer gruplarda kalır, bu gruba boşta kalan payla (yoksa en büyük payın yarısıyla) eklenir
  if (!alreadyIn && side !== 'both' && splitVoteLayerIds.has(layerId)) {
    const f = fields[0];
    const sd = sideOf(f);
    const sp = getPartySideSplit(layer, sd, partyId);
    if (sp.count > 0) {
      let share = 100 - sp.total;
      if (share < 1) {
        const largest = sp.groups.reduce((a, g) =>
          getVoteGroupUiShare(g, sd, partyId) > getVoteGroupUiShare(a, sd, partyId) ? g : a
        );
        const x = getVoteGroupUiShare(largest, sd, partyId);
        share = Math.round(x * 5) / 10;
        setVoteGroupUiShare(largest, sd, partyId, x - share);
      }
      targetGrp[f].push(partyId);
      setVoteGroupUiShare(targetGrp, sd, partyId, share);
      recomputeAndRender();
      return;
    }
  }

  for (const f of fields) {
    const sd = sideOf(f);
    if (alreadyIn && side !== 'both') {
      // Çıkarma yalnızca bu gruptan (bölünmüş partinin diğer gruplardaki payları korunur)
      targetGrp[f] = targetGrp[f].filter((m) => m !== partyId);
      setVoteGroupUiShare(targetGrp, sd, partyId, 100);
      continue;
    }
    for (const g of layer.groups) {
      g[f] = g[f].filter((m) => m !== partyId);
      setVoteGroupUiShare(g, sd, partyId, 100);
    }
    if (!alreadyIn) targetGrp[f].push(partyId);
  }
  recomputeAndRender();
}

/** % kutusu: partinin gruptaki payını ayarlar (0 → gruptan çıkar). */
function setPartyShareInVoteGroup(layerId, groupId, partyId, side, value) {
  const layer = getVoteLayerById(layerId);
  const grp = layer ? layer.groups.find((g) => g.id === groupId) : null;
  if (!grp) return;
  ensureVoteGroupBaseMembers(layer);
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) {
    renderVoteGroupsUI();
    return;
  }
  const v = Math.max(0, Math.min(100, n));
  if (v <= 0) {
    const f = side === 'base' ? 'baseMembers' : 'members';
    grp[f] = grp[f].filter((m) => m !== partyId);
    setVoteGroupUiShare(grp, side, partyId, 100);
  } else {
    setVoteGroupUiShare(grp, side, partyId, v);
  }
  recomputeAndRender();
}

function copyVoteGroupBaseToNew(layerId, groupId) {
  const layer = getVoteLayerById(layerId);
  if (!layer) return;
  const targetGrp = layer.groups.find((g) => g.id === groupId);
  if (!targetGrp) return;
  ensureVoteGroupBaseMembers(layer);
  const base = [...targetGrp.baseMembers];
  // Bazda tam (%100) üye olan partiler diğer grupların yeni üyeliğinden çıkar; bölünmüşler orada kalır
  const full = base.filter((m) => getVoteGroupUiShare(targetGrp, 'base', m) >= 100);
  for (const g of layer.groups) {
    if (g.id === groupId) continue;
    g.members = g.members.filter((m) => !full.includes(m));
    for (const m of full) setVoteGroupUiShare(g, 'new', m, 100);
  }
  targetGrp.members = base;
  const bs = Object.fromEntries(Object.entries(targetGrp.baseShares || {}).filter(([m]) => base.includes(m)));
  if (Object.keys(bs).length > 0) targetGrp.memberShares = bs;
  else delete targetGrp.memberShares;
  recomputeAndRender();
}

function applyVoteGroupPresetBlocks(layerId) {
  const layer = getVoteLayerById(layerId);
  if (!layer) return;
  layer.groups = VOTE_GROUP_PRESET_BLOCKS.map((g) => ({
    ...g,
    id: `${g.id}_${layer.id}`,
    members: [...g.members],
    baseMembers: [...g.members],
  }));
  pruneVoteClusters(layer);
  recomputeAndRender();
  showToast(`${layer.name}: siyasi blok şablonu (Muhafazakar, Milliyetçi, Sol/Sosyal Demokrat) yüklendi; baz ve yeni üyelikler aynı.`);
}

/** Model Ayarları katman kartlarının olayları (kapsayıcıya bir kez bağlanır). */
function bindVoteLayerEvents() {
  const container = document.getElementById('voteLayersContainer');
  if (!container || container.dataset.bound === '1') return;
  container.dataset.bound = '1';
  const lidOf = (el) => el.getAttribute('data-layer-id');
  const swingKey = voteSwingKey;
  bindVoteLayerMapEvents(container);

  container.addEventListener('click', (e) => {
    const el = e.target.closest(
      '[data-vg-toggle],[data-vc-add],[data-vc-delete],[data-vs-add],[data-vs-delete],[data-vc-move],[data-vs-move],[data-vl-split],[data-vg-copy-base],[data-vg-delete],[data-vl-swing-preset],[data-vl-preset],[data-vl-clear],[data-vl-addgroup],[data-vl-duplicate],[data-vl-delete],[data-vl-collapse],[data-vl-move]'
    );
    if (!el || !container.contains(el)) return;
    if (el.hasAttribute('data-vg-toggle')) {
      togglePartyInVoteGroup(lidOf(el), el.getAttribute('data-vg-toggle'), el.getAttribute('data-party-id'), el.getAttribute('data-vg-side') || 'both');
    } else if (el.hasAttribute('data-vc-add')) {
      addVoteCluster(el.getAttribute('data-vc-add'));
    } else if (el.hasAttribute('data-vc-move')) {
      moveVoteCluster(lidOf(el), el.getAttribute('data-vc-move'), Number(el.getAttribute('data-dir')));
    } else if (el.hasAttribute('data-vs-move')) {
      moveVoteSection(lidOf(el), el.getAttribute('data-cluster-id'), el.getAttribute('data-vs-move'), Number(el.getAttribute('data-dir')));
    } else if (el.hasAttribute('data-vs-add')) {
      addVoteSection(lidOf(el), el.getAttribute('data-vs-add'));
    } else if (el.hasAttribute('data-vs-delete')) {
      deleteVoteSection(lidOf(el), el.getAttribute('data-cluster-id'), el.getAttribute('data-vs-delete'));
    } else if (el.hasAttribute('data-vc-delete')) {
      const layer = getVoteLayerById(lidOf(el));
      if (layer) {
        const c = (layer.clusters || []).find((x) => x.id === el.getAttribute('data-vc-delete'));
        layer.clusters = (layer.clusters || []).filter((x) => x.id !== el.getAttribute('data-vc-delete'));
        // Gruplu küme silinince sonuç değişir; boş küme silmek yalnızca görünümü değiştirir
        if (c && (c.groupIds || []).length > 0) recomputeAndRender();
        else renderVoteGroupsUI();
      }
    } else if (el.hasAttribute('data-vl-split')) {
      const id = el.getAttribute('data-vl-split');
      if (splitVoteLayerIds.has(id)) splitVoteLayerIds.delete(id);
      else splitVoteLayerIds.add(id);
      renderVoteGroupsUI();
    } else if (el.hasAttribute('data-vg-copy-base')) {
      copyVoteGroupBaseToNew(lidOf(el), el.getAttribute('data-vg-copy-base'));
    } else if (el.hasAttribute('data-vg-delete')) {
      const layer = getVoteLayerById(lidOf(el));
      if (layer) {
        layer.groups = layer.groups.filter((g) => g.id !== el.getAttribute('data-vg-delete'));
        pruneVoteClusters(layer);
        recomputeAndRender();
      }
    } else if (el.hasAttribute('data-vl-swing-preset')) {
      const layer = getVoteLayerById(lidOf(el));
      if (layer) {
        layer[swingKey(el.getAttribute('data-vl-swing'))] = clampSwingPct(el.getAttribute('data-vl-swing-preset'));
        recomputeAndRender();
      }
    } else if (el.hasAttribute('data-vl-preset')) {
      applyVoteGroupPresetBlocks(el.getAttribute('data-vl-preset'));
    } else if (el.hasAttribute('data-vl-clear')) {
      const layer = getVoteLayerById(el.getAttribute('data-vl-clear'));
      if (layer) {
        layer.groups = [];
        pruneVoteClusters(layer);
        recomputeAndRender();
      }
    } else if (el.hasAttribute('data-vl-addgroup')) {
      const lid = el.getAttribute('data-vl-addgroup');
      const inp = container.querySelector(`[data-vl-newgroup="${lid}"]`);
      addVoteGroup(lid, inp ? inp.value : '');
    } else if (el.hasAttribute('data-vl-duplicate')) {
      addVoteLayer(el.getAttribute('data-vl-duplicate'));
    } else if (el.hasAttribute('data-vl-delete')) {
      deleteVoteLayer(el.getAttribute('data-vl-delete'));
    } else if (el.hasAttribute('data-vl-collapse')) {
      const id = el.getAttribute('data-vl-collapse');
      if (collapsedVoteLayerIds.has(id)) collapsedVoteLayerIds.delete(id);
      else collapsedVoteLayerIds.add(id);
      renderVoteGroupsUI();
    } else if (el.hasAttribute('data-vl-move')) {
      moveVoteLayer(el.getAttribute('data-vl-move'), Number(el.getAttribute('data-vl-move-to')));
    }
  });

  // Sürükle-bırak: ⠿ tutamacından tutulan kart, bırakıldığı kartın üstüne / altına taşınır
  let dragLayerId = null;
  const clearDropMarks = () => {
    container.querySelectorAll('[data-layer-card]').forEach((c) => {
      c.style.boxShadow = '';
      c.style.opacity = '';
    });
  };
  const dropPos = (card, e) => {
    const r = card.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
  };
  container.addEventListener('dragstart', (e) => {
    const handle = e.target.closest && e.target.closest('[data-vl-drag]');
    if (!handle) return;
    dragLayerId = handle.getAttribute('data-vl-drag');
    const card = handle.closest('[data-layer-card]');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragLayerId);
      if (card && e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(card, 24, 24);
    }
    if (card) card.style.opacity = '0.5';
  });
  container.addEventListener('dragover', (e) => {
    if (!dragLayerId) return;
    const card = e.target.closest && e.target.closest('[data-layer-card]');
    if (!card) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    container.querySelectorAll('[data-layer-card]').forEach((c) => {
      if (c !== card) c.style.boxShadow = '';
    });
    if (card.getAttribute('data-layer-card') !== dragLayerId) {
      card.style.boxShadow = dropPos(card, e) === 'before' ? '0 -3px 0 0 #0284C7' : '0 3px 0 0 #0284C7';
    }
  });
  container.addEventListener('drop', (e) => {
    if (!dragLayerId) return;
    const card = e.target.closest && e.target.closest('[data-layer-card]');
    e.preventDefault();
    const srcId = dragLayerId;
    dragLayerId = null;
    clearDropMarks();
    if (!card) return;
    const targetId = card.getAttribute('data-layer-card');
    if (targetId === srcId) return;
    const from = state.voteLayers.findIndex((l) => l.id === srcId);
    let to = state.voteLayers.findIndex((l) => l.id === targetId);
    if (from < 0 || to < 0) return;
    if (dropPos(card, e) === 'after') to += 1;
    if (from < to) to -= 1;
    moveVoteLayer(srcId, to);
  });
  container.addEventListener('dragend', () => {
    dragLayerId = null;
    clearDropMarks();
  });

  // Kaydırıcı sürüklenirken kartlar yeniden çizilmez; bırakınca (change) ayarlar güncellenir
  container.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches('input[type="range"][data-vl-swing]')) {
      const layer = getVoteLayerById(lidOf(el));
      if (!layer) return;
      layer[swingKey(el.getAttribute('data-vl-swing'))] = clampSwingPct(el.value);
      updateSwingBlendUI();
      state.simDirty = true;
      if (typeof updateSimStatusUI === 'function') updateSimStatusUI();
    }
  });

  container.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('input[type="range"][data-vl-swing]')) {
      recomputeAndRender();
    } else if (el.matches('[data-vl-weight]')) {
      const layer = getVoteLayerById(el.getAttribute('data-vl-weight'));
      if (!layer) return;
      const n = Number(el.value);
      layer.weight = Number.isFinite(n) && n > 0 ? Math.min(1000, n) : 0;
      recomputeAndRender();
    } else if (el.matches('[data-vl-rename]')) {
      const layer = getVoteLayerById(el.getAttribute('data-vl-rename'));
      if (!layer) return;
      layer.name = el.value.trim().slice(0, 32) || layer.name;
      recomputeAndRender();
    } else if (el.matches('[data-vg-rename]')) {
      const layer = getVoteLayerById(lidOf(el));
      const grp = layer ? layer.groups.find((g) => g.id === el.getAttribute('data-vg-rename')) : null;
      if (!grp) return;
      grp.name = el.value.trim() || grp.name;
      recomputeAndRender();
    } else if (el.matches('[data-vg-cluster]')) {
      setVoteGroupCluster(lidOf(el), el.getAttribute('data-vg-cluster'), el.value);
    } else if (el.matches('[data-vg-section]')) {
      setVoteGroupSection(lidOf(el), el.getAttribute('data-vg-section'), el.value);
    } else if (el.matches('[data-vs-rename]')) {
      const layer = getVoteLayerById(lidOf(el));
      const c = layer ? (layer.clusters || []).find((x) => x.id === el.getAttribute('data-cluster-id')) : null;
      if (!c) return;
      const sec = ensureVoteClusterSections(c).find((x) => x.id === el.getAttribute('data-vs-rename'));
      if (!sec) return;
      sec.name = el.value.trim().slice(0, 20) || sec.name;
      recomputeAndRender();
    } else if (el.matches('[data-vc-rename]')) {
      const layer = getVoteLayerById(lidOf(el));
      const c = layer ? (layer.clusters || []).find((x) => x.id === el.getAttribute('data-vc-rename')) : null;
      if (!c) return;
      c.name = el.value.trim().slice(0, 20) || c.name;
      recomputeAndRender();
    } else if (el.matches('[data-vg-share]')) {
      setPartyShareInVoteGroup(lidOf(el), el.getAttribute('data-vg-share'), el.getAttribute('data-party-id'), el.getAttribute('data-vg-side'), el.value);
    } else if (el.matches('[data-vg-add-inactive]')) {
      if (el.value) togglePartyInVoteGroup(lidOf(el), el.getAttribute('data-vg-add-inactive'), el.value, el.getAttribute('data-vg-side') || 'base');
    }
  });

  container.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key === 'Enter' && el.matches('[data-vg-share]')) {
      e.preventDefault();
      el.blur();
    } else if (e.key === 'Enter' && el.matches('[data-vl-newgroup]')) {
      e.preventDefault();
      addVoteGroup(el.getAttribute('data-vl-newgroup'), el.value);
    }
  });
}

/*************************************************************************
 * 10. İTTİFAK YÖNETİMİ ARAYÜZÜ (EKLE / SİL / PARTİ ATA / MOD SEÇ)
 *************************************************************************/
function renderAlliancesUI() {
  const container = document.getElementById('alliancesListContainer');
  if (!container || !state.sim) return;

  document.querySelectorAll('.alliance-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-alliance-mode') === state.allianceMode;
    btn.className = active
      ? 'alliance-mode-btn px-2 py-1 rounded-md font-bold bg-amber-600 text-white shadow-xs transition text-center'
      : 'alliance-mode-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-amber-50 transition text-center';
  });

  if (state.alliances.length === 0) {
    container.innerHTML = `
      <div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[11px] text-slate-600 leading-snug">
        Henüz ittifak oluşturulmadı. Yukarıdan <strong>2023 İttifakları</strong>'nı tek tıkla yükleyebilir veya kendi ittifakınızı ekleyebilirsiniz.
      </div>
    `;
    return;
  }

  const njlPartnerInfo =
    typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo() : {};
  const assignableParties = getActiveParties().filter((p) => p.id !== 'diger');
  const sim = state.sim;

  container.innerHTML = state.alliances
    .map((all) => {
      const activeAllMembers = all.members.filter((m) => isPartyActive(m));
      const natForAll = sim.seatWeightedNational || sim.weightedNational;
      const totalPct = activeAllMembers.reduce((acc, m) => acc + (natForAll[m] || 0), 0);
      const effSimSeats = typeof getEffectiveSeatsTotal === 'function' ? getEffectiveSeatsTotal(sim) : (sim.seatsTotal || {});
      const totalMV = activeAllMembers.reduce((acc, m) => acc + (effSimSeats[m] || 0), 0);
      const passed = !state.thresholdEnabled || totalPct >= getThresholdPct();
      const badgeCls = passed
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-rose-50 text-rose-800 border-rose-200';
      const badgeText = !state.thresholdEnabled
        ? `%${totalPct.toFixed(2)} · ${totalMV} MV`
        : passed
          ? `%${totalPct.toFixed(2)} ✓ · ${totalMV} MV`
          : `%${totalPct.toFixed(2)} (Baraj Altı)`;

      const selectedParties = all.members
        .map((mid) => PARTY_MAP[mid])
        .filter((p) => p && isPartyActive(p.id) && p.id !== 'diger');
      const selectedIdSet = new Set(selectedParties.map((p) => p.id));

      const memberChipsHtml =
        selectedParties.length > 0
          ? selectedParties
              .map((p) => {
                const njlInfo = njlPartnerInfo[p.id] || null;
                const mainShort = njlInfo ? (PARTY_MAP[njlInfo.mainPartyId]?.short || njlInfo.mainPartyId) : '';
                const olTag = njlInfo ? '<span class="text-[8.5px] opacity-75">OL</span>' : '';
                const titleText = njlInfo
                  ? `${p.name} (${mainShort} ile ortak listede: ${njlInfo.listName}) — ittifaktan ve ortak listeden çıkarmak için tıklayın`
                  : `${p.name} — ittifaktan çıkar`;
                return `
                  <button
                    type="button"
                    data-all-remove="${all.id}"
                    data-party-id="${p.id}"
                    class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-900 text-white border border-slate-900 shadow-xs hover:bg-rose-700 hover:border-rose-700 transition group"
                    title="${escapeHtml(titleText)}"
                  >
                    <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
                    <span>${escapeHtml(p.short)}</span>
                    ${olTag}
                    <span class="text-[9px] text-white/65 group-hover:text-white leading-none ml-0.5">✕</span>
                  </button>
                `;
              })
              .join('')
          : `<span class="text-[10px] text-slate-400 italic">Henüz parti seçilmedi.</span>`;

      const otherOwnerByParty = {};
      for (const o of state.alliances) {
        if (o.id === all.id) continue;
        for (const mid of o.members || []) {
          otherOwnerByParty[mid] = o;
        }
      }
      const availableParties = assignableParties
        .filter((p) => !selectedIdSet.has(p.id))
        .slice()
        .sort((a, b) => (natForAll[b.id] || 0) - (natForAll[a.id] || 0));
      const freeParties = availableParties.filter((p) => !otherOwnerByParty[p.id]);
      const movableParties = availableParties.filter((p) => Boolean(otherOwnerByParty[p.id]));

      const formatOpt = (p, ownerAll) => {
        const pct = natForAll[p.id] || 0;
        const njlInfo = njlPartnerInfo[p.id] || null;
        const extraParts = [];
        if (p.isCustom) extraParts.push('Yeni');
        if (ownerAll) extraParts.push(ownerAll.name);
        if (njlInfo) extraParts.push('OL');
        const pctStr = pct >= 0.05 ? ` (%${pct.toFixed(1)})` : '';
        const extraStr = extraParts.length > 0 ? ` · ${extraParts.join(' · ')}` : '';
        return `<option value="${escapeHtml(p.id)}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}${pctStr}${escapeHtml(extraStr)}</option>`;
      };

      let addOptionsHtml = '';
      if (availableParties.length === 0) {
        addOptionsHtml = '<option value="">Tüm partiler bu ittifakta</option>';
      } else {
        addOptionsHtml = '<option value="">+ Parti seç ve ekle...</option>';
        if (freeParties.length > 0) {
          addOptionsHtml += `<optgroup label="Uygun Partiler">${freeParties.map((p) => formatOpt(p, null)).join('')}</optgroup>`;
        }
        if (movableParties.length > 0) {
          addOptionsHtml += `<optgroup label="Diğer İttifaklardan Taşı">${movableParties.map((p) => formatOpt(p, otherOwnerByParty[p.id])).join('')}</optgroup>`;
        }
      }

      return `
        <div class="p-2.5 ui-inner-card space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <div class="flex items-center gap-1.5 min-w-0 flex-1">
              <input
                type="color"
                value="${all.color}"
                data-all-color="${all.id}"
                class="color-dot-input w-3.5 h-3.5 shrink-0"
                title="İttifak rengini değiştir"
                aria-label="${escapeHtml(all.name)} rengini değiştir"
              />
              <input
                type="text"
                value="${escapeHtml(all.name)}"
                data-all-rename="${all.id}"
                maxlength="28"
                class="w-full min-w-0 text-[11px] font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-amber-500 focus:outline-none truncate"
                aria-label="İttifak adı"
              />
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="px-1.5 py-0.5 rounded text-[10px] font-bold border tabular-nums ${badgeCls}">${badgeText}</span>
              <button
                type="button"
                data-all-delete="${all.id}"
                class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition"
                title="İttifakı sil"
              >
                ✕
              </button>
            </div>
          </div>
          <div class="flex flex-wrap gap-1 items-center">${memberChipsHtml}</div>
          <select
            data-all-add-select="${all.id}"
            ${availableParties.length === 0 ? 'disabled' : ''}
            aria-label="${escapeHtml(all.name)} ittifakına parti ekle"
            class="w-full text-[10.5px] font-semibold bg-white border border-slate-200/90 rounded-md px-2 py-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            ${addOptionsHtml}
          </select>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-all-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      togglePartyInAlliance(btn.getAttribute('data-all-remove'), btn.getAttribute('data-party-id'));
    });
  });

  container.querySelectorAll('[data-all-add-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const partyId = sel.value;
      if (!partyId) return;
      addPartyToAlliance(sel.getAttribute('data-all-add-select'), partyId);
    });
  });

  container.querySelectorAll('[data-all-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const allId = btn.getAttribute('data-all-delete');
      state.alliances = state.alliances.filter((a) => a.id !== allId);
      if (typeof sanitizeBaseMergesAndJointLists === 'function') sanitizeBaseMergesAndJointLists();
      recomputeAndRender();
    });
  });

  container.querySelectorAll('[data-all-rename]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const allId = inp.getAttribute('data-all-rename');
      const targetAll = state.alliances.find((a) => a.id === allId);
      if (targetAll) {
        targetAll.name = inp.value.trim() || targetAll.name;
        recomputeAndRender();
      }
    });
  });

  container.querySelectorAll('[data-all-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      setAllianceColor(inp.getAttribute('data-all-color'), inp.value, false);
    });
    inp.addEventListener('change', () => {
      setAllianceColor(inp.getAttribute('data-all-color'), inp.value, true);
    });
  });
}

function addAlliance(customName = '') {
  const idx = state.alliances.length;
  const color = ALLIANCE_COLORS[(state.nextAllianceSeq - 1 + idx) % ALLIANCE_COLORS.length];
  const name = customName.trim() || `İttifak ${state.nextAllianceSeq}`;
  state.alliances.push({
    id: `all_custom_${state.nextAllianceSeq}_${Date.now()}`,
    name,
    color,
    members: [],
  });
  state.nextAllianceSeq += 1;
  recomputeAndRender();
}

function addPartyToAlliance(allianceId, partyId) {
  const targetAll = state.alliances.find((a) => a.id === allianceId);
  if (!targetAll || !partyId) return;
  for (const a of state.alliances) {
    a.members = a.members.filter((m) => m !== partyId);
  }
  targetAll.members.push(partyId);
  if (typeof sanitizeBaseMergesAndJointLists === 'function') sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function togglePartyInAlliance(allianceId, partyId) {
  const targetAll = state.alliances.find((a) => a.id === allianceId);
  if (!targetAll) return;

  const alreadyIn = targetAll.members.includes(partyId);
  for (const a of state.alliances) {
    a.members = a.members.filter((m) => m !== partyId);
  }
  if (!alreadyIn) {
    targetAll.members.push(partyId);
  }
  if (typeof sanitizeBaseMergesAndJointLists === 'function') sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
}

function applyAlliancePreset2023() {
  state.alliances = ALLIANCE_PRESET_2023.map((a) => ({
    ...a,
    members: [...a.members],
  }));
  if (typeof sanitizeBaseMergesAndJointLists === 'function') sanitizeBaseMergesAndJointLists();
  recomputeAndRender();
  showToast('2023 ittifak şablonu (Cumhur, Millet, Emek ve Özgürlük) yüklendi.');
}

/*************************************************************************
 * 10B. TABAN BİRLEŞTİRME VE ORTAK LİSTE (ULUSAL / BÖLGESEL) ARAYÜZÜ
 *************************************************************************/
function getAllConstituencyMetaList() {
  const list = [];
  for (const prov of PROVINCES) {
    const regs = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(prov.id) : null;
    if (regs && regs.length > 1) {
      for (const r of regs) {
        list.push({
          id: r.id,
          provId: prov.id,
          plate: prov.plate,
          name: r.name,
          mv: r.mv,
          isMultiRegion: true,
        });
      }
    } else {
      list.push({
        id: String(prov.id),
        provId: prov.id,
        plate: prov.plate,
        name: prov.name,
        mv: prov.mv,
        isMultiRegion: false,
      });
    }
  }
  return list;
}

function renderBaseMergesUI() {
  const tab = state.baseMergeUiTab === 'regional' ? 'regional' : 'national';
  document.querySelectorAll('.bm-tab-btn').forEach((btn) => {
    const isAct = btn.getAttribute('data-bm-tab') === tab;
    btn.className = isAct
      ? 'bm-tab-btn px-2 py-1 rounded-md font-bold bg-teal-600 text-white shadow-xs transition text-center'
      : 'bm-tab-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-teal-50 transition text-center';
  });

  const natSec = document.getElementById('baseMergeNationalSection');
  const regSec = document.getElementById('baseMergeRegionalSection');
  if (natSec) natSec.classList.toggle('hidden', tab !== 'national');
  if (regSec) regSec.classList.toggle('hidden', tab !== 'regional');

  const srcSel = document.getElementById('baseMergeSourceSelect');
  const tgtSel = document.getElementById('baseMergeTargetSelect');
  const listEl = document.getElementById('baseMergeListContainer');
  if (srcSel && tgtSel && listEl) {
    const activeSet = new Set(getActivePartyIds());
    const bmMap = typeof getBaseMergeMap === 'function' ? getBaseMergeMap() : {};
    const passiveNjlMap = typeof getPassiveNationalJointMergeMap === 'function' ? getPassiveNationalJointMergeMap() : {};

    // Pasif + custom olmayan + halihazırda eşlenmemiş partiler
    const availSources = PARTIES.filter(
      (p) => p.id !== 'diger' && !p.isCustom && !activeSet.has(p.id) && !bmMap[p.id] && !passiveNjlMap[p.id]
    );
    // Aktif + custom olmayan hedefler
    const availTargets = getActiveParties().filter((p) => p.id !== 'diger' && !p.isCustom);

    const prevSrc = srcSel.value;
    srcSel.innerHTML = [
      `<option value="">Pasif parti seçin (${availSources.length})...</option>`,
      ...availSources.map((p) => `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)} (%${p.base.toFixed(2)})</option>`),
    ].join('');
    if (availSources.some((p) => p.id === prevSrc)) srcSel.value = prevSrc;

    const prevTgt = tgtSel.value;
    tgtSel.innerHTML = [
      `<option value="">Hedef aktif parti seçin...</option>`,
      ...availTargets.map((p) => `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}</option>`),
    ].join('');
    if (availTargets.some((p) => p.id === prevTgt)) tgtSel.value = prevTgt;

    const entries = Object.entries(bmMap);
    if (entries.length === 0) {
      listEl.innerHTML = `<div class="p-2 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[10.5px] text-slate-600 leading-snug">Henüz ulusal taban birleştirme eklenmedi. Pasif partiler seçilmedikçe otomatik <strong>Diğer</strong>'e gider.</div>`;
    } else {
      listEl.innerHTML = entries
        .map(([srcId, tgtId]) => {
          const sp = PARTY_MAP[srcId];
          const tp = PARTY_MAP[tgtId];
          if (!sp || !tp) return '';
          return `
            <div class="flex items-center justify-between gap-1.5 px-2 py-1.5 ui-inner-card text-[10.5px]">
              <div class="flex items-center gap-1 min-w-0">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${sp.color}"></span>
                <span class="font-extrabold text-slate-900 truncate">${escapeHtml(sp.short)}</span>
                <span class="text-[9.5px] text-slate-400 tabular-nums">(%${sp.base.toFixed(2)})</span>
                <span class="text-teal-700 font-black">→</span>
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${tp.color}"></span>
                <span class="font-extrabold text-teal-950 truncate">${escapeHtml(tp.short)}</span>
              </div>
              <button type="button" data-bm-remove="${srcId}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Taban birleştirmeyi kaldır">✕</button>
            </div>
          `;
        })
        .join('');
    }
  }

  renderRegionalBaseMergesTab();
}

function renderRegionalBaseMergesTab() {
  const container = document.getElementById('regionalBaseMergeListContainer');
  const addBtn = document.getElementById('addRegionalBaseMergeBtn');
  if (!container) return;

  const njlPartners = new Set(
    Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
  );
  // Kural: Bölgesel taban birleştirmede sadece aktif partiler (yeni partiler dahil) yer alır; ittifak şartı yoktur.
  const eligibleParties = getActiveParties().filter((p) => p.id !== 'diger' && !njlPartners.has(p.id));
  if (addBtn) {
    const ok = eligibleParties.length >= 2;
    addBtn.className = ok
      ? 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-teal-600 hover:bg-teal-700 text-white transition shrink-0 shadow-xs'
      : 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-teal-600/60 hover:bg-teal-600 text-white transition shrink-0 shadow-xs';
    addBtn.title = ok ? 'Yeni bölgesel taban birleştirme ekle' : 'En az 2 müsait aktif parti gerekir';
  }

  const lists = Array.isArray(state.regionalBaseMerges) ? state.regionalBaseMerges : [];
  if (lists.length === 0) {
    container.innerHTML = `<div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[10.5px] text-slate-600 leading-snug">Henüz Bölgesel Taban Birleştirme yok. <strong>+ Ekle</strong> ile farklı veya aynı ittifaktaki aktif partileri kontenjan vermeden seçili bölgelerde birleştirin.</div>`;
    return;
  }

  const allConsts = getAllConstituencyMetaList();
  const constById = Object.fromEntries(allConsts.map((c) => [c.id, c]));
  const { byParty } = typeof getActiveAllianceRegistry === 'function' ? getActiveAllianceRegistry() : { byParty: {} };

  container.innerHTML = lists
    .map((rbm) => {
      const members = (rbm.members || []).filter((pid) => eligibleParties.some((p) => p.id === pid));
      const regions = (rbm.regions || []).filter((rid) => constById[rid]);

      const memberPillsHtml = eligibleParties
        .map((p) => {
          const inList = members.includes(p.id);
          const allName = byParty[p.id]?.name;
          return `
            <button
              type="button"
              data-rbm-toggle-member="${rbm.id}"
              data-party-id="${p.id}"
              class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
                inList
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-teal-500'
              }"
              title="${escapeHtml(p.name)}${allName ? ` · ${escapeHtml(allName)}` : ''}"
            >
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
              <span>${escapeHtml(p.short)}</span>
              ${p.isCustom ? '<span class="text-[8.5px] opacity-75">(y)</span>' : ''}
            </button>
          `;
        })
        .join('');

      const availRegions = allConsts.filter((c) => {
        if (regions.includes(c.id)) return false;
        if (typeof hasRegionalPartyConflict === 'function' && members.some((m) => hasRegionalPartyConflict(m, c.id, rbm.id))) {
          return false;
        }
        return true;
      });
      const regSelectOpts = [
        `<option value="">+ Seçim bölgesi ekle (${availRegions.length})...</option>`,
        ...availRegions.map((c) => `<option value="${c.id}">${escapeHtml(c.plate)} · ${escapeHtml(c.name)} (${c.mv} MV)</option>`),
      ].join('');

      const regConfigsHtml = regions
        .map((rid) => {
          const c = constById[rid];
          if (!c) return '';
          const cfg = (rbm.perRegion && rbm.perRegion[rid]) || {};
          const rMain = members.includes(cfg.mainPartyId) ? cfg.mainPartyId : members[0] || '';
          const mainSelOpts = members
            .map((pid) => `<option value="${pid}" ${pid === rMain ? 'selected' : ''}>${escapeHtml(PARTY_MAP[pid]?.short || pid)}</option>`)
            .join('');
          const mainMeta = PARTY_MAP[rMain];

          return `
            <div class="p-2 ui-subcard space-y-1.5">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[10.5px] font-extrabold text-slate-900 truncate">${escapeHtml(c.name)} <span class="text-slate-500 font-semibold">(${c.mv} MV)</span></span>
                <button type="button" data-rbm-remove-region="${rbm.id}" data-region-id="${rid}" class="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Bölgeyi çıkar">✕</button>
              </div>
              ${
                members.length >= 2
                  ? `<div class="flex items-center justify-between gap-1.5 text-[10px]">
                       <span class="font-bold text-slate-600 shrink-0">Ana Parti:</span>
                       <select data-rbm-reg-main="${rbm.id}" data-region-id="${rid}" class="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-slate-200/90 bg-white font-bold text-slate-900">
                         ${mainSelOpts}
                       </select>
                     </div>
                     <div class="text-[9.5px] text-teal-900 bg-teal-50/70 border border-teal-200/80 rounded px-1.5 py-1 leading-snug">
                       Kontenjansız: oylar ayrı hesaplanıp <strong>${escapeHtml(mainMeta?.short || rMain)}</strong> çatısında birleşir; çıkan tüm vekiller bu partiye yazılır.
                     </div>`
                  : `<div class="text-[9.5px] text-amber-800">En az 2 aktif parti seçin.</div>`
              }
            </div>
          `;
        })
        .join('');

      return `
        <div class="p-2.5 ui-inner-card space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <input
              type="text"
              value="${escapeHtml(rbm.name || 'Bölgesel Taban')}"
              data-rbm-rename="${rbm.id}"
              maxlength="32"
              class="flex-1 min-w-0 text-[11px] font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-teal-600 focus:outline-none truncate"
              aria-label="Bölgesel taban birleştirme adı"
            />
            <button type="button" data-rbm-delete="${rbm.id}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Birleştirmeyi sil">✕</button>
          </div>

          <div class="space-y-1">
            <div class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">Birleşecek Partiler (Aktif · İttifak Şartsız)</div>
            <div class="flex flex-wrap gap-1">${memberPillsHtml}</div>
          </div>

          <div class="space-y-1.5">
            <select data-rbm-add-region="${rbm.id}" class="w-full px-2 py-1 rounded-md border border-slate-200/90 bg-white text-[10.5px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-600">
              ${regSelectOpts}
            </select>
            ${
              regions.length > 0
                ? `<div class="space-y-1.5">${regConfigsHtml}</div>`
                : `<div class="text-[10px] text-slate-500">Birleştirmenin uygulanacağı seçim bölgesini seçin.</div>`
            }
          </div>
        </div>
      `;
    })
    .join('');
}

function renderJointListsUI() {
  const container = document.getElementById('jointListsContainer');
  const descEl = document.getElementById('jointListTabDesc');
  const addBtn = document.getElementById('addJointListBtn');
  if (!container) return;

  const tab = state.jointListUiTab === 'regional' ? 'regional' : 'national';
  document.querySelectorAll('.jl-tab-btn').forEach((btn) => {
    const isAct = btn.getAttribute('data-jl-tab') === tab;
    btn.className = isAct
      ? 'jl-tab-btn px-2 py-1 rounded-md font-bold bg-fuchsia-700 text-white shadow-xs transition text-center'
      : 'jl-tab-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-fuchsia-50 transition text-center';
  });

  if (descEl) {
    descEl.innerHTML =
      tab === 'national'
        ? 'Yalnızca <strong>aynı ittifaktaki</strong> aktif partileri (yeni partiler dahil) ana partide birleştirir. Kontenjanlar <strong>HESAP</strong> bazıyla 87 bölgeye otomatik dağıtılır.'
        : 'Seçili bölgelerde <strong>aynı ittifaktaki</strong> aktif partilerin oyları ve vekil hesabı ana partide birleşir. Ülke geneli ve diğer bölgeler normal hesapta korunur.';
  }

  if (addBtn) {
    const { multiAlliances } = typeof getActiveAllianceRegistry === 'function' ? getActiveAllianceRegistry() : { multiAlliances: [] };
    const njlPartners = new Set(
      Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {})
    );
    const hasEligibleAll =
      tab === 'national'
        ? multiAlliances.length > 0
        : multiAlliances.some((a) => a.members.filter((m) => !njlPartners.has(m)).length >= 2);
    addBtn.className = hasEligibleAll
      ? 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-fuchsia-700 hover:bg-fuchsia-800 text-white transition shrink-0 shadow-xs'
      : 'px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-fuchsia-700/60 hover:bg-fuchsia-700 text-white transition shrink-0 shadow-xs';
    addBtn.title = hasEligibleAll
      ? tab === 'national'
        ? 'Yeni ulusal ortak liste ekle'
        : 'Yeni bölgesel ortak liste ekle'
      : 'Önce en az 2 aktif partili bir ittifak kurun';
  }

  if (tab === 'national') {
    renderNationalJointListsTab(container);
  } else {
    renderRegionalJointListsTab(container);
  }
}

function renderNationalJointListsTab(container) {
  const lists = Array.isArray(state.nationalJointLists) ? state.nationalJointLists : [];
  const { byParty, multiAlliances } =
    typeof getActiveAllianceRegistry === 'function' ? getActiveAllianceRegistry() : { byParty: {}, multiAlliances: [] };

  if (lists.length === 0) {
    container.innerHTML =
      multiAlliances.length === 0
        ? `<div class="p-2.5 rounded-[10px] bg-amber-50/70 border border-dashed border-amber-300 text-[11px] text-amber-900 leading-snug">Ortak liste yalnızca <strong>aynı ittifaktaki</strong> en az 2 aktif parti arasında kurulabilir. Önce yukarıdan bir ittifak kurun.</div>`
        : `<div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[11px] text-slate-600 leading-snug">Henüz Ulusal Ortak Liste yok. <strong>+ Liste Ekle</strong> ile aynı ittifaktaki partileri kontenjan vererek tek listede birleştirin.</div>`;
    return;
  }

  const activeMains = getActiveParties().filter((p) => p.id !== 'diger' && byParty[p.id] && byParty[p.id].members.length >= 2);
  let livePlans = {};
  try {
    livePlans = typeof computeNationalJointListPlans === 'function' ? computeNationalJointListPlans() : {};
  } catch (err) {
    livePlans = {};
  }
  const simElected = state.sim && !state.simDirty ? state.sim.jointListElectedSummary || {} : {};

  container.innerHTML = lists
    .map((list) => {
      const mainPid =
        PARTY_MAP[list.mainPartyId] && isPartyActive(list.mainPartyId) && byParty[list.mainPartyId]?.members.length >= 2
          ? list.mainPartyId
          : activeMains[0]?.id || '';
      const mainAll = mainPid ? byParty[mainPid] || null : null;
      const sameAllianceIds = new Set(mainAll ? mainAll.members : []);
      const allCandidates = activeMains.filter((p) => sameAllianceIds.has(p.id));
      const members = Array.isArray(list.members)
        ? list.members.filter((m) => m && isPartyActive(m.partyId) && sameAllianceIds.has(m.partyId))
        : [];
      const memberIds = members.map((m) => m.partyId);
      const totalQuota = members.reduce((a, m) => a + Math.max(0, Number(m.quota) || 0), 0);
      const plan = livePlans[list.id] || null;
      const simSum = simElected[list.id] || null;

      const usedElsewhere = new Set();
      for (const o of lists) {
        if (o.id === list.id) continue;
        for (const m of o.members || []) usedElsewhere.add(m.partyId);
      }

      const mainOpts = activeMains
        .map(
          (p) =>
            `<option value="${p.id}" ${p.id === mainPid ? 'selected' : ''}>${escapeHtml(p.short)} — ${escapeHtml(p.name)}${p.isCustom ? ' (Yeni)' : ''}${byParty[p.id] ? ` · ${escapeHtml(byParty[p.id].name)}` : ''}</option>`
        )
        .join('');

      const memberPills = allCandidates
        .map((p) => {
          const isMain = p.id === mainPid;
          const inList = memberIds.includes(p.id);
          const inOther = !inList && usedElsewhere.has(p.id);
          const tag = p.isCustom ? 'y' : '';
          return `
            <button
              type="button"
              data-njl-toggle-member="${list.id}"
              data-party-id="${p.id}"
              ${isMain ? 'disabled' : ''}
              class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
                isMain
                  ? 'bg-fuchsia-800 text-white border-fuchsia-800 cursor-default'
                  : inList
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : inOther
                      ? 'bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-fuchsia-400'
              }"
              title="${isMain ? 'Ana parti' : inList ? 'Listeden çıkar' : 'Listeye ekle'}"
            >
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
              <span>${escapeHtml(p.short)}</span>
              ${tag ? `<span class="text-[8.5px] opacity-75">(${tag})</span>` : ''}
            </button>
          `;
        })
        .join('');

      const quotaRows = members
        .map((m) => {
          const p = PARTY_MAP[m.partyId];
          if (!p) return '';
          const qVal = Math.max(0, Number(m.quota) || 0);
          const qPct = plan ? plan.quotaPctByParty[m.partyId] || 0 : totalQuota > 0 ? (qVal / totalQuota) * 100 : 0;
          const bPct = plan ? plan.basePctByParty[m.partyId] || 0 : 0;
          const natC = plan ? plan.natCalcBase[m.partyId] || 0 : 0;
          const fac = plan ? plan.factorByParty[m.partyId] || 1 : 1;
          const wonCnt = simSum ? simSum.electedByParty[m.partyId] || 0 : null;
          return `
            <div class="p-1.5 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-1">
              <div class="flex items-center justify-between gap-1.5">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span class="text-[10.5px] font-extrabold text-slate-900 truncate">${escapeHtml(p.short)}</span>
                  ${m.partyId === mainPid ? '<span class="px-1 rounded bg-fuchsia-100 text-fuchsia-900 text-[8.5px] font-extrabold">ANA</span>' : ''}
                  ${p.isCustom ? '<span class="px-1 rounded bg-emerald-100 text-emerald-900 text-[8.5px] font-bold">Yeni</span>' : ''}
                </div>
                <div class="flex items-center gap-1 shrink-0 tabular-nums">
                  <input
                    type="number"
                    min="0"
                    max="600"
                    step="1"
                    value="${qVal}"
                    data-njl-quota="${list.id}"
                    data-party-id="${m.partyId}"
                    class="w-14 px-1.5 py-0.5 text-right text-[10.5px] font-bold bg-white border border-slate-200/90 rounded-md focus:outline-none focus:ring-1 focus:ring-fuchsia-600"
                    aria-label="${escapeHtml(p.short)} kontenjan"
                  />
                  <span class="text-[9.5px] text-slate-500 font-semibold">MV</span>
                </div>
              </div>
              ${
                plan
                  ? `<div class="flex flex-wrap items-center justify-between gap-1 text-[9.5px] text-slate-600 tabular-nums">
                       <span>Oran: <strong>%${qPct.toFixed(1)}</strong> · Baz: <strong>%${bPct.toFixed(1)}</strong> <span class="text-slate-400">(HESAP %${natC.toFixed(2)})</span></span>
                       <span class="font-mono font-bold text-fuchsia-900" title="Oran / İç Baz Oranı">${fac.toFixed(2)}×${wonCnt !== null ? ` · <span class="text-emerald-700">${wonCnt} MV</span>` : ''}</span>
                     </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('');

      return `
        <div class="p-2.5 ui-inner-card space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <input
              type="text"
              value="${escapeHtml(list.name || 'Ulusal Ortak Liste')}"
              data-njl-rename="${list.id}"
              maxlength="32"
              class="flex-1 min-w-0 text-[11px] font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-fuchsia-600 focus:outline-none truncate"
              aria-label="Ulusal ortak liste adı"
            />
            <button type="button" data-njl-delete="${list.id}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Listeyi sil">✕</button>
          </div>

          <label class="block space-y-0.5">
            <span class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">Ana Parti (Oy &amp; Seçim Çatısı)</span>
            <select data-njl-main="${list.id}" class="w-full px-2 py-1 rounded-md border border-slate-200/90 bg-white text-[10.5px] font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-fuchsia-600">
              ${mainOpts}
            </select>
          </label>

          <div class="space-y-1">
            <div class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">Ortak Liste Partileri ${mainAll ? `(${escapeHtml(mainAll.name)})` : '(Aynı İttifak)'}</div>
            <div class="flex flex-wrap gap-1 max-h-24 overflow-y-auto custom-scroll p-0.5">${memberPills}</div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-1">
              <span class="text-[9.5px] font-bold text-slate-600">Kontenjanlar <span class="px-1 py-0.2 rounded tabular-nums ${totalQuota === 600 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}">${totalQuota} / 600</span></span>
              <button type="button" data-njl-normalize="${list.id}" class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-200 transition" title="Kontenjanları oransal olarak 600 MV'ye tamamla">600'e Oranla</button>
            </div>
            <div class="space-y-1">${quotaRows}</div>
          </div>

          ${
            plan
              ? `<button type="button" data-njl-inspect="${list.id}" class="w-full py-1.5 rounded-lg text-[10.5px] font-extrabold bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-200 transition">
                   87 Bölge Liste Sırası &amp; Katsayı Önizleme →
                 </button>`
              : `<div class="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">Dağıtım için aynı ittifaktan en az 1 ortak parti seçin.</div>`
          }
        </div>
      `;
    })
    .join('');
}

function renderRegionalJointListsTab(container) {
  const lists = Array.isArray(state.regionalJointLists) ? state.regionalJointLists : [];
  const { byParty, multiAlliances, multiById } =
    typeof getActiveAllianceRegistry === 'function' ? getActiveAllianceRegistry() : { byParty: {}, multiAlliances: [], multiById: {} };
  const njlPartners = new Set(Object.keys(typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {}));
  // Kural: Bölgesel ortak listede sadece aynı ittifak içindeki aktif partiler olabilir (NJL ortakları hariç)
  const eligibleParties = getActiveParties().filter(
    (p) => p.id !== 'diger' && !njlPartners.has(p.id) && byParty[p.id] && multiById[byParty[p.id].id]
  );
  const eligAlliances = multiAlliances.filter((a) => a.members.filter((m) => !njlPartners.has(m)).length >= 2);

  if (lists.length === 0) {
    container.innerHTML =
      eligAlliances.length === 0
        ? `<div class="p-2.5 rounded-[10px] bg-amber-50/70 border border-dashed border-amber-300 text-[11px] text-amber-900 leading-snug">Bölgesel ortak liste için aynı ittifakta en az 2 müsait aktif parti olmalıdır. Önce yukarıdan bir ittifak kurun.</div>`
        : `<div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[11px] text-slate-600 leading-snug">Henüz Bölgesel Ortak Liste yok. <strong>+ Liste Ekle</strong> ile aynı ittifaktaki partiler için seçili seçim çevrelerinde ortak liste kurun.</div>`;
    return;
  }

  const allConsts = getAllConstituencyMetaList();
  const constById = Object.fromEntries(allConsts.map((c) => [c.id, c]));

  const usedRegionsElsewhere = new Set();
  for (const rj of lists) {
    for (const rid of rj.regions || []) usedRegionsElsewhere.add(rid);
  }

  const renderRjPill = (rjId, p, inList) => `
    <button
      type="button"
      data-rj-toggle-member="${rjId}"
      data-party-id="${p.id}"
      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
        inList
          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
          : 'bg-white text-slate-700 border-slate-200 hover:border-fuchsia-400'
      }"
    >
      <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
      <span>${escapeHtml(p.short)}</span>
      ${p.isCustom ? '<span class="text-[8.5px] opacity-75">(y)</span>' : ''}
    </button>
  `;

  container.innerHTML = lists
    .map((rj) => {
      const rawMembers = (rj.members || []).filter((pid) => eligibleParties.some((p) => p.id === pid));
      const anchorAllId =
        rj.allianceId && multiById[rj.allianceId] && eligAlliances.some((a) => a.id === rj.allianceId)
          ? rj.allianceId
          : rawMembers[0] && byParty[rawMembers[0]]
            ? byParty[rawMembers[0]].id
            : null;
      const members = anchorAllId ? rawMembers.filter((pid) => byParty[pid]?.id === anchorAllId) : [];
      const anchorAll = anchorAllId ? multiById[anchorAllId] || null : null;
      const regions = (rj.regions || []).filter((rid) => constById[rid]);

      let memberSelectionHtml = '';
      if (anchorAll) {
        const candParties = eligibleParties.filter((p) => byParty[p.id]?.id === anchorAll.id);
        memberSelectionHtml = `<div class="flex flex-wrap gap-1">${candParties.map((p) => renderRjPill(rj.id, p, members.includes(p.id))).join('')}</div>`;
      } else if (eligAlliances.length > 0) {
        memberSelectionHtml = `<div class="space-y-1.5">${eligAlliances
          .map((all) => {
            const cands = eligibleParties.filter((p) => byParty[p.id]?.id === all.id);
            return `
              <div class="p-1.5 rounded-md bg-slate-50/80 border border-slate-200/80 space-y-1">
                <div class="flex items-center gap-1 text-[9.5px] font-bold text-slate-700">
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${all.color}"></span>
                  <span class="truncate">${escapeHtml(all.name)}</span>
                </div>
                <div class="flex flex-wrap gap-1">${cands.map((p) => renderRjPill(rj.id, p, false)).join('')}</div>
              </div>
            `;
          })
          .join('')}</div>`;
      } else {
        memberSelectionHtml = `<div class="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">Uygun ittifak bulunamadı (en az 2 müsait aktif partili ittifak gerekir).</div>`;
      }

      const availRegions = allConsts.filter((c) => {
        if (regions.includes(c.id) || usedRegionsElsewhere.has(c.id)) return false;
        if (typeof hasRegionalPartyConflict === 'function' && members.some((m) => hasRegionalPartyConflict(m, c.id, rj.id))) {
          return false;
        }
        return true;
      });
      const regSelectOpts = [
        `<option value="">+ Seçim bölgesi ekle (${availRegions.length})...</option>`,
        ...availRegions.map((c) => `<option value="${c.id}">${escapeHtml(c.plate)} · ${escapeHtml(c.name)} (${c.mv} MV)</option>`),
      ].join('');

      const regConfigsHtml = regions
        .map((rid) => {
          const c = constById[rid];
          if (!c) return '';
          const cfg = (rj.perRegion && rj.perRegion[rid]) || {};
          const rMain = members.includes(cfg.mainPartyId) ? cfg.mainPartyId : members[0] || '';
          const slots = [];
          const rawSlots = Array.isArray(cfg.slots) ? cfg.slots : [];
          for (let i = 0; i < c.mv; i++) {
            const sp = rawSlots[i];
            slots.push(members.includes(sp) ? sp : rMain);
          }

          const quotaByMem = Object.fromEntries(members.map((m) => [m, 0]));
          for (const sp of slots) {
            if (quotaByMem[sp] !== undefined) quotaByMem[sp] += 1;
          }

          const mainSelOpts = members
            .map((pid) => `<option value="${pid}" ${pid === rMain ? 'selected' : ''}>${escapeHtml(PARTY_MAP[pid]?.short || pid)}</option>`)
            .join('');

          const quotaInputsHtml = members
            .map((pid) => {
              const p = PARTY_MAP[pid];
              if (!p) return '';
              return `
                <label class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px]">
                  <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
                  <span class="font-bold text-slate-800">${escapeHtml(p.short)}</span>
                  <input
                    type="number"
                    min="0"
                    max="${c.mv}"
                    step="1"
                    value="${quotaByMem[pid] || 0}"
                    data-rj-reg-quota="${rj.id}"
                    data-region-id="${rid}"
                    data-party-id="${pid}"
                    class="w-10 px-1 py-0 text-right font-bold bg-slate-50 border border-slate-300 rounded text-[10px] tabular-nums"
                  />
                </label>
              `;
            })
            .join('');

          const slotButtonsHtml = slots
            .map((sp, idx) => {
              const p = PARTY_MAP[sp];
              if (!p) return '';
              return `
                <button
                  type="button"
                  data-rj-slot="${rj.id}"
                  data-region-id="${rid}"
                  data-slot-idx="${idx}"
                  title="Tıklayarak ${idx + 1}. sıra partisini değiştir"
                  class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:border-fuchsia-400 text-[9.5px] font-bold text-slate-800 tabular-nums transition"
                >
                  <span class="text-slate-400 font-mono">${idx + 1}.</span>
                  <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
                  <span>${escapeHtml(p.short)}</span>
                </button>
              `;
            })
            .join('');

          return `
            <div class="p-2 ui-subcard space-y-1.5">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[10.5px] font-extrabold text-slate-900 truncate">${escapeHtml(c.name)} <span class="text-slate-500 font-semibold">(${c.mv} MV)</span></span>
                <button type="button" data-rj-remove-region="${rj.id}" data-region-id="${rid}" class="w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Bölgeyi çıkar">✕</button>
              </div>
              ${
                members.length >= 2
                  ? `<div class="flex items-center justify-between gap-1.5 text-[10px]">
                       <span class="font-bold text-slate-600 shrink-0">Ana Parti:</span>
                       <select data-rj-reg-main="${rj.id}" data-region-id="${rid}" class="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-slate-200/90 bg-white font-bold text-slate-900">
                         ${mainSelOpts}
                       </select>
                     </div>
                     <div class="space-y-1">
                       <div class="text-[9.5px] font-bold text-slate-500">Kontenjanlar (Toplam ${c.mv} MV):</div>
                       <div class="flex flex-wrap gap-1">${quotaInputsHtml}</div>
                     </div>
                     <div class="space-y-1">
                       <div class="text-[9.5px] font-bold text-slate-500">Liste Sırası (tıklayıp değiştir):</div>
                       <div class="flex flex-wrap gap-1 max-h-24 overflow-y-auto custom-scroll">${slotButtonsHtml}</div>
                     </div>`
                  : `<div class="text-[9.5px] text-amber-800">En az 2 aktif parti seçin.</div>`
              }
            </div>
          `;
        })
        .join('');

      return `
        <div class="p-2.5 ui-inner-card space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <input
              type="text"
              value="${escapeHtml(rj.name || 'Bölgesel Ortak Liste')}"
              data-rj-rename="${rj.id}"
              maxlength="32"
              class="flex-1 min-w-0 text-[11px] font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-fuchsia-600 focus:outline-none truncate"
              aria-label="Bölgesel ortak liste adı"
            />
            <button type="button" data-rj-delete="${rj.id}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0" title="Listeyi sil">✕</button>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">Ortak Partiler (Aynı İttifak)</span>
              ${
                anchorAll
                  ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[9px] font-bold text-slate-700"><span class="w-1.5 h-1.5 rounded-full" style="background:${anchorAll.color}"></span>${escapeHtml(anchorAll.name)}</span>`
                  : ''
              }
            </div>
            ${memberSelectionHtml}
          </div>

          <div class="space-y-1.5">
            <select data-rj-add-region="${rj.id}" class="w-full px-2 py-1 rounded-md border border-slate-200/90 bg-white text-[10.5px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-fuchsia-600">
              ${regSelectOpts}
            </select>
            ${
              regions.length > 0
                ? `<div class="space-y-1.5">${regConfigsHtml}</div>`
                : `<div class="text-[10px] text-slate-500">Ortak liste uygulanacak seçim bölgesini seçin.</div>`
            }
          </div>
        </div>
      `;
    })
    .join('');
}

let activeInspectorListId = null;

function openJointListInspectorModal(listId) {
  const modal = document.getElementById('jointListInspectorModal');
  const titleEl = document.getElementById('jlModalTitle');
  const subEl = document.getElementById('jlModalSub');
  const bodyEl = document.getElementById('jointListModalBody');
  if (!modal || !bodyEl) return;

  activeInspectorListId = listId;
  let plans = {};
  try {
    plans = computeNationalJointListPlans();
  } catch (err) {
    plans = {};
  }
  const plan = plans[listId];
  if (!plan) {
    modal.classList.add('hidden');
    return;
  }

  const mainP = PARTY_MAP[plan.mainPartyId];
  const sim = state.simHasRun && !state.simDirty ? state.sim : null;

  // Simülasyon güncelse her birim için kazanılan toplam sandalye sayısını bul
  const wonByUnit = {};
  if (sim) {
    for (const pr of PROVINCES) {
      const res = sim.provinceResults[pr.id];
      if (!res) continue;
      if (res.regions && res.regions.length > 1) {
        for (const rg of res.regions) {
          const det = (rg.jointListDetails || []).find((d) => d.listId === listId);
          if (det) wonByUnit[rg.id] = det.wonTotal;
        }
      } else {
        const det = (res.jointListDetails || []).find((d) => d.listId === listId);
        if (det) wonByUnit[String(pr.id)] = det.wonTotal;
      }
    }
  }

  if (titleEl) titleEl.textContent = `${plan.name} · 87 Seçim Çevresi Liste Sırası`;
  if (subEl) {
    subEl.textContent = `Ana Parti: ${mainP ? mainP.short : plan.mainPartyId} · 600 Kontenjan HESAP bazlarıyla il/bölge sıralarına dağıtıldı`;
  }

  const jlSortBy = window.__jlSummarySortBy === 'vote' ? 'vote' : 'seats';
  const sortedMemberIds = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(plan.memberIds, jlSortBy, {
        getId: (pid) => pid,
        getSeats: (pid) => plan.targetSeats600[pid] || 0,
        getVal: (pid) => plan.quotaPctByParty[pid] || 0,
        isDiger: (pid) => uiIsDigerId(pid),
      })
    : plan.memberIds;

  const summaryRows = sortedMemberIds
    .map((pid) => {
      const p = PARTY_MAP[pid];
      if (!p) return '';
      return `
        <tr class="border-b border-slate-100 last:border-0 tabular-nums">
          <td class="py-1.5 px-2 font-bold text-slate-900 flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${p.color}"></span>
            <span>${escapeHtml(p.short)}</span>
            ${pid === plan.mainPartyId ? '<span class="text-[9px] px-1 rounded bg-fuchsia-100 text-fuchsia-900 font-extrabold">ANA</span>' : ''}
          </td>
          <td class="py-1.5 px-2 text-right font-semibold">${plan.requestedQuotas[pid] || 0}</td>
          <td class="py-1.5 px-2 text-right font-black text-slate-950">${plan.targetSeats600[pid] || 0}</td>
          <td class="py-1.5 px-2 text-right">%${(plan.quotaPctByParty[pid] || 0).toFixed(2)}</td>
          <td class="py-1.5 px-2 text-right text-slate-500">%${(plan.natCalcBase[pid] || 0).toFixed(2)}</td>
          <td class="py-1.5 px-2 text-right">%${(plan.basePctByParty[pid] || 0).toFixed(2)}</td>
          <td class="py-1.5 px-2 text-right font-mono font-bold text-fuchsia-900">${(plan.factorByParty[pid] || 1).toFixed(3)}×</td>
          <td class="py-1.5 px-2 text-right">${plan.directTotal[pid] || 0}</td>
          <td class="py-1.5 px-2 text-right text-rose-700">${plan.deductedByParty[pid] || 0}</td>
          <td class="py-1.5 px-2 text-right text-indigo-700 font-bold">${plan.remainderByParty[pid] || 0}</td>
        </tr>
      `;
    })
    .join('');

  const constCards = getAllConstituencyMetaList()
    .map((c) => {
      const u = plan.byUnit[c.id];
      if (!u) return '';
      const won = wonByUnit[c.id] !== undefined ? wonByUnit[c.id] : null;
      const coefBadges = plan.memberIds
        .map((pid) => {
          const p = PARTY_MAP[pid];
          return `<span class="text-[9.5px] font-mono text-slate-600">${escapeHtml(p?.short || pid)}: <strong>${(u.coefByParty[pid] || 0).toFixed(2)}</strong></span>`;
        })
        .join(' · ');

      const slotBadges = (u.slots || [])
        .map((sl) => {
          const p = PARTY_MAP[sl.partyId];
          const isElected = won !== null && sl.slotNo <= won;
          return `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold tabular-nums ${
              isElected
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : won !== null
                  ? 'bg-slate-50 border-slate-200 text-slate-400'
                  : sl.isDirect
                    ? 'bg-white border-fuchsia-200 text-slate-800'
                    : 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
            }" title="${sl.isDirect ? "Kotayı geçen direkt sıra (D'Hondt)" : `Bakiye sırası (#${sl.assignOrder}, Kota %${((sl.proximity || 0) * 100).toFixed(1)})`}">
              <span class="font-mono text-[9px] opacity-70">${sl.slotNo}.</span>
              <span class="w-1.5 h-1.5 rounded-full" style="background:${p?.color || '#64748b'}"></span>
              <span>${escapeHtml(p?.short || sl.partyId)}</span>
              <span class="text-[8.5px] opacity-75">${sl.isDirect ? 'D' : 'B'}</span>
              ${isElected ? '<span class="text-emerald-700 font-black">✓</span>' : ''}
            </span>
          `;
        })
        .join('');

      return `
        <div class="p-2.5 ui-subcard space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <div class="font-extrabold text-slate-900 text-[11px]">
              <span class="font-mono text-slate-400 mr-1">${escapeHtml(c.plate)}</span>${escapeHtml(c.name)}
              <span class="text-slate-500 font-semibold">(${c.mv} MV)</span>
            </div>
            <div class="flex items-center gap-2 text-[10px] tabular-nums">
              ${won !== null ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold">Liste Kazandı: ${won} MV</span>` : ''}
              <span class="text-slate-500 font-mono">Katsayılar: ${coefBadges}</span>
            </div>
          </div>
          <div class="flex flex-wrap gap-1">${slotBadges}</div>
        </div>
      `;
    })
    .join('');

  bodyEl.innerHTML = `
    <div class="rounded-[10px] border border-slate-200/90 bg-white overflow-x-auto">
      <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-200/80 bg-slate-50/70">
        <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Ortak Liste Özeti</span>
        <div class="ui-segmented inline-flex text-[10px] font-bold">
          <button type="button" data-jl-summary-sort="vote" class="px-2 py-0.5 rounded-[6px] transition ${jlSortBy === 'vote' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">Oy</button>
          <button type="button" data-jl-summary-sort="seats" class="px-2 py-0.5 rounded-[6px] transition ${jlSortBy === 'seats' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">MV</button>
        </div>
      </div>
      <table class="w-full text-left border-collapse text-[11px]">
        <thead class="bg-slate-50 text-slate-700 font-extrabold text-[10px] uppercase border-b border-slate-200/80">
          <tr>
            <th class="py-1.5 px-2">Parti</th>
            <th class="py-1.5 px-2 text-right">Girilen</th>
            <th data-jl-summary-sort="seats" class="py-1.5 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${jlSortBy === 'seats' ? 'text-slate-950' : ''}">600 Hedef${jlSortBy === 'seats' ? ' ↓' : ''}</th>
            <th data-jl-summary-sort="vote" class="py-1.5 px-2 text-right cursor-pointer select-none hover:text-slate-950 ${jlSortBy === 'vote' ? 'text-slate-950' : ''}">Oran %${jlSortBy === 'vote' ? ' ↓' : ''}</th>
            <th class="py-1.5 px-2 text-right">HESAP Baz</th>
            <th class="py-1.5 px-2 text-right">Baz İç %</th>
            <th class="py-1.5 px-2 text-right">Çarpan</th>
            <th class="py-1.5 px-2 text-right">Direkt</th>
            <th class="py-1.5 px-2 text-right">Eksiltme</th>
            <th class="py-1.5 px-2 text-right">Bakiye</th>
          </tr>
        </thead>
        <tbody>${summaryRows}</tbody>
      </table>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">${constCards}</div>
  `;

  bodyEl.querySelectorAll('[data-jl-summary-sort]').forEach((el) => {
    el.addEventListener('click', () => {
      const nextSort = el.getAttribute('data-jl-summary-sort') === 'vote' ? 'vote' : 'seats';
      if (window.__jlSummarySortBy === nextSort) return;
      window.__jlSummarySortBy = nextSort;
      openJointListInspectorModal(listId);
    });
  });

  modal.classList.remove('hidden');
}

function closeJointListInspectorModal() {
  activeInspectorListId = null;
  document.getElementById('jointListInspectorModal')?.classList.add('hidden');
}

/*************************************************************************
 * 11. TBMM ÖZET KARTLARI VE MİLLİ BAKİYE DENETÇİSİ
 *************************************************************************/
function populateMapPartySelectorsOnce() {
  const rawActiveParties = getActiveParties();
  const nonDigerParties = rawActiveParties.filter((p) => !uiIsDigerId(p.id));
  const activeParties = nonDigerParties.length > 0 ? nonDigerParties : rawActiveParties;
  if (!isPartyActive(state.mapPartyId) || (nonDigerParties.length > 0 && uiIsDigerId(state.mapPartyId))) {
    state.mapPartyId = activeParties[0].id;
  }
  if (!isPartyActive(state.districtMapPartyId) || (nonDigerParties.length > 0 && uiIsDigerId(state.districtMapPartyId))) {
    state.districtMapPartyId = activeParties[0].id;
  }
  const optionsHtml = activeParties.map(
    (p) => `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}</option>`
  ).join('');

  const mainSel = document.getElementById('mapPartySelect');
  if (mainSel) {
    mainSel.innerHTML = optionsHtml;
    mainSel.setAttribute('data-party-opts-key', activeParties.map((p) => `${p.id}:${p.short}`).join('|'));
    mainSel.value = state.mapPartyId;
  }
}

function syncMainMapIntensityScaleUI(isVisible, isPres, autoMinVal, autoMaxVal) {
  const wrap = document.getElementById('mapIntensityScaleWrap');
  if (!wrap) return;
  wrap.classList.toggle('hidden', !isVisible);
  if (!isVisible) return;

  const cfg = isPres ? state.presMapIntensityScale : state.mapIntensityScale;
  const mode = cfg?.mode === 'custom' ? 'custom' : 'auto';
  const curve = cfg?.curve === 'linear' || cfg?.curve === 'strong' ? cfg.curve : 'soft';
  const aMin = Number.isFinite(Number(autoMinVal)) ? Number(autoMinVal) : 0;
  const aMax = Number.isFinite(Number(autoMaxVal)) ? Number(autoMaxVal) : 0;
  const isDirty = mode === 'custom' || curve !== 'soft';

  const activeModeCls = isPres
    ? 'map-scale-mode-btn px-2 py-0.5 rounded-md font-bold bg-violet-700 text-white shadow-xs transition'
    : 'map-scale-mode-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition';
  const idleModeCls = 'map-scale-mode-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
  document.querySelectorAll('.map-scale-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-map-scale-mode') === mode;
    btn.className = active ? activeModeCls : idleModeCls;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const activeCurveCls = isPres
    ? 'map-scale-curve-btn px-1.5 py-0.5 rounded-md font-bold bg-violet-700 text-white shadow-xs transition'
    : 'map-scale-curve-btn px-1.5 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition';
  const idleCurveCls = 'map-scale-curve-btn px-1.5 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
  document.querySelectorAll('.map-scale-curve-btn').forEach((btn) => {
    const active = btn.getAttribute('data-map-scale-curve') === curve;
    btn.className = active ? activeCurveCls : idleCurveCls;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const minInput = document.getElementById('mapScaleMinInput');
  const maxInput = document.getElementById('mapScaleMaxInput');
  if (minInput && document.activeElement !== minInput) {
    minInput.value = mode === 'custom' && Number.isFinite(Number(cfg?.min)) ? String(cfg.min) : aMin.toFixed(1);
    minInput.classList.toggle('text-slate-400', mode !== 'custom');
    minInput.classList.toggle('text-slate-900', mode === 'custom');
  }
  if (maxInput && document.activeElement !== maxInput) {
    maxInput.value = mode === 'custom' && Number.isFinite(Number(cfg?.max)) ? String(cfg.max) : aMax.toFixed(1);
    maxInput.classList.toggle('text-slate-400', mode !== 'custom');
    maxInput.classList.toggle('text-slate-900', mode === 'custom');
  }

  const hintEl = document.getElementById('mapScaleAutoHint');
  if (hintEl) hintEl.textContent = `Oto: %${aMin.toFixed(1)} – %${aMax.toFixed(1)}`;
  const resetBtn = document.getElementById('mapScaleResetBtn');
  if (resetBtn) resetBtn.classList.toggle('hidden', !isDirty);
}

function syncMainMapStyleWrapUI() {
  const wrapEl = document.getElementById('mapWinnerStyleWrap');
  const isWinnerMode = state.mapMode === 'winner';
  const isAllianceMode = state.mapMode === 'alliance';
  const hasFocusedAlliance =
    isAllianceMode &&
    Boolean(
      state.mapAllianceFocusId &&
        state.mapAllianceFocusId !== 'all' &&
        (state.alliances || []).some((a) => a.id === state.mapAllianceFocusId && (a.members || []).length > 0)
    );
  const showWrap = state.electionView !== 'presidential' && (isWinnerMode || (isAllianceMode && !hasFocusedAlliance));
  const curStyleRaw = isAllianceMode ? state.mapAllianceStyle : state.mapWinnerStyle;
  const curStyle = curStyleRaw === 'solid' || curStyleRaw === 'intensity' ? curStyleRaw : 'default';

  if (wrapEl) {
    wrapEl.classList.toggle('hidden', !showWrap);
    wrapEl.title = isAllianceMode
      ? 'İttifak haritası renklendirme görünümü'
      : 'Kazanan haritası renklendirme görünümü';
  }
  document.querySelectorAll('.winner-style-btn').forEach((btn) => {
    const active = btn.getAttribute('data-winner-style') === curStyle;
    btn.className = active
      ? 'winner-style-btn px-2 py-1 rounded-md font-bold bg-slate-900 text-white transition'
      : 'winner-style-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function renderMainMapWinnerLegend() {
  const sim = state.sim;
  const legendEl = document.getElementById('mapWinnerLegendBar');
  const isWinnerMode = state.mapMode === 'winner';
  const curStyle =
    state.mapWinnerStyle === 'solid' || state.mapWinnerStyle === 'intensity'
      ? state.mapWinnerStyle
      : 'default';

  syncMainMapStyleWrapUI();

  if (!legendEl) return;
  if (!sim || state.electionView === 'presidential' || !isWinnerMode || curStyle !== 'intensity') {
    legendEl.classList.add('hidden');
    if (state.electionView !== 'presidential' && isWinnerMode) {
      syncMainMapIntensityScaleUI(false, false, 0, 0);
    }
    return;
  }

  const isDistLevel = state.mapLevel === 'district';
  const isRegLevel = state.mapLevel === 'region';
  const hasRegFocus = isRegLevel && Boolean(state.mapRegionFocus && state.mapRegionFocus !== 'all');
  const zoomedPid = !isDistLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
  const statsLevel = isRegLevel && !hasRegFocus ? 'region' : isDistLevel ? 'district' : 'province';
  const stats =
    typeof computeMainMapWinnerIntensityStats === 'function'
      ? computeMainMapWinnerIntensityStats(sim, statsLevel, hasRegFocus ? state.mapRegionFocus : null, zoomedPid, null)
      : null;

  if (!stats || stats.totalCount === 0) {
    legendEl.classList.add('hidden');
    syncMainMapIntensityScaleUI(false, false, 0, 0);
    return;
  }

  const unitName = zoomedPid
    ? `${PROVINCE_MAP[zoomedPid]?.name || 'İl'} ilçesi`
    : statsLevel === 'district'
      ? 'ilçe'
      : statsLevel === 'region'
        ? 'bölge'
        : 'il';
  const minP = stats.minPartyId ? getPartyMeta(stats.minPartyId) : null;
  const maxP = stats.maxPartyId ? getPartyMeta(stats.maxPartyId) : null;
  const midVal = (stats.minVal + stats.maxVal) / 2;
  const sampleGrad = stats.gradientCss || 'linear-gradient(90deg, #f8fafc 0%, #cbd5e1 26%, #64748b 68%, #0f172a 100%)';

  legendEl.classList.remove('hidden');
  legendEl.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-extrabold text-slate-900">
          <span>Kazanan · Yoğunluk Skalası</span>
          <span class="text-slate-500 font-semibold">· ${stats.totalCount} ${escapeHtml(unitName)}</span>
          ${stats.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[9.5px] font-bold">Özel</span>' : ''}
        </span>
        <span class="text-slate-600">
          En yüksek 1. oy:
          ${maxP ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${maxP.color}"></span><strong class="text-slate-900">${escapeHtml(maxP.short)}</strong>` : ''}
          <strong class="text-slate-900">%${stats.autoMaxVal.toFixed(2)}</strong> (${escapeHtml(stats.maxLabel)})
        </span>
        <span class="text-slate-600">
          · En düşük 1. oy:
          ${minP ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${minP.color}"></span><strong class="text-slate-900">${escapeHtml(minP.short)}</strong>` : ''}
          <strong class="text-slate-900">%${stats.autoMinVal.toFixed(2)}</strong> (${escapeHtml(stats.minLabel)})
        </span>
      </div>

      <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
        <span class="text-[10px] font-bold text-slate-500">%${stats.minVal.toFixed(1)}</span>
        <div class="flex-1">
          <div class="party-scale-bar w-full" style="background:${sampleGrad}"></div>
          <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
            <span>Düşük</span>
            <span>%${midVal.toFixed(1)}</span>
            <span>Yüksek</span>
          </div>
        </div>
        <span class="text-[10px] font-bold text-slate-800">%${stats.maxVal.toFixed(1)}</span>
      </div>
    </div>
  `;
  syncMainMapIntensityScaleUI(true, false, stats.autoMinVal, stats.autoMaxVal);
}

function renderMainMapPartyLegend() {
  const sim = state.sim;
  const wrapEl = document.getElementById('mapPartySelectWrap');
  const dotEl = document.getElementById('mapPartySelectDot');
  const selEl = document.getElementById('mapPartySelect');
  const legendEl = document.getElementById('mapPartyLegendBar');
  if (!sim || !legendEl) return;

  const isPartyMode = state.mapMode === 'party';
  const isDeltaMode = state.mapMode === 'partyDelta';
  const isPartyOrDelta = isPartyMode || isDeltaMode;
  const rawActiveList = getActiveParties();
  const nonDigerActiveList = rawActiveList.filter((p) => !uiIsDigerId(p.id));
  const activeList = nonDigerActiveList.length > 0 ? nonDigerActiveList : rawActiveList;
  const activePid =
    PARTY_MAP[state.mapPartyId] && isPartyActive(state.mapPartyId) && !(nonDigerActiveList.length > 0 && uiIsDigerId(state.mapPartyId))
      ? state.mapPartyId
      : activeList[0].id;
  if (state.mapPartyId !== activePid) state.mapPartyId = activePid;
  const party = getPartyMeta(activePid);

  if (wrapEl) wrapEl.classList.toggle('hidden', !isPartyOrDelta);
  if (dotEl && party) dotEl.style.background = party.color;
  if (selEl) {
    const listKey = activeList.map((p) => `${p.id}:${p.short}`).join('|');
    if (selEl.getAttribute('data-party-opts-key') !== listKey) {
      selEl.innerHTML = activeList
        .map((p) => `<option value="${p.id}">${escapeHtml(p.short)} — ${escapeHtml(p.name)}</option>`)
        .join('');
      selEl.setAttribute('data-party-opts-key', listKey);
    }
    if (selEl.value !== activePid) selEl.value = activePid;
  }

  if (!isPartyOrDelta) {
    legendEl.classList.add('hidden');
    return;
  }

  const isDistLevel = state.mapLevel === 'district';
  const isRegLevel = state.mapLevel === 'region';
  const hasRegFocus = isRegLevel && Boolean(state.mapRegionFocus && state.mapRegionFocus !== 'all');
  const statsLevel = isRegLevel && !hasRegFocus ? 'region' : isDistLevel ? 'district' : 'province';
  const unitName = statsLevel === 'district' ? 'ilçe' : statsLevel === 'region' ? 'bölge' : 'il';

  const quickPillsHtml = activeList.map((p) => {
    const active = p.id === activePid;
    return `
      <button
        type="button"
        data-main-party-pick="${p.id}"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
          active
            ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
        }"
      >
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
        <span>${escapeHtml(p.short)}</span>
      </button>
    `;
  }).join('');

  legendEl.classList.remove('hidden');

  if (isDeltaMode) {
    const stats = computeMainMapPartyDeltaStats(sim, activePid, statsLevel);
    const scale = buildPartyDeltaColorScale(stats.minVal, stats.maxVal);
    const fmtSigned = (v) => {
      const n = Number(v || 0);
      if (Math.abs(n) < 0.005) return '0.00';
      return `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`;
    };
    const natDiffCls =
      stats.nationalDiff > 0.005 ? 'text-emerald-700' : stats.nationalDiff < -0.005 ? 'text-rose-700' : 'text-slate-600';

    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-extrabold text-slate-900">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${party.color}"></span>
            <span>${escapeHtml(party.short)} Oy Değişimi</span>
            <span class="${natDiffCls} font-extrabold">· Ulusal ${fmtSigned(stats.nationalDiff)} puan</span>
            <span class="text-slate-500 font-semibold">(%${stats.nationalBasePct.toFixed(1)} → %${stats.nationalPct.toFixed(1)})</span>
          </span>
          <span class="text-slate-600">
            Artan: <strong class="text-emerald-700">${stats.gainCount}</strong> · Düşen: <strong class="text-rose-700">${stats.lossCount}</strong> / ${stats.totalCount} ${unitName}
          </span>
          <span class="text-slate-300">|</span>
          <span class="text-slate-600">
            En çok artış: <strong class="text-emerald-700">${fmtSigned(stats.maxVal)}</strong> (${escapeHtml(stats.maxLabel)})
          </span>
          <span class="text-slate-600">
            · En çok düşüş: <strong class="text-rose-700">${fmtSigned(stats.minVal)}</strong> (${escapeHtml(stats.minLabel)})
          </span>
        </div>

        <div class="flex items-center gap-2 min-w-[210px] sm:min-w-[260px]">
          <span class="text-[10px] font-bold text-rose-700">−${scale.maxAbs.toFixed(1)}</span>
          <div class="flex-1">
            <div class="party-scale-bar w-full" style="background:${scale.gradientCss}"></div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
              <span>Düşüş</span>
              <span>0 puan</span>
              <span>Artış</span>
            </div>
          </div>
          <span class="text-[10px] font-bold text-emerald-700">+${scale.maxAbs.toFixed(1)}</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/70">
        <span class="text-[10px] font-bold text-slate-500 mr-1">Parti Değiştir:</span>
        ${quickPillsHtml}
      </div>
    `;
    syncMainMapIntensityScaleUI(false, false, 0, 0);
    return;
  }

  const stats = computeMainMapPartyStats(sim, activePid, statsLevel);
  const resolved = typeof resolveIntensityScaleBounds === 'function'
    ? resolveIntensityScaleBounds(stats.minVal, stats.maxVal, state.mapIntensityScale)
    : { minVal: stats.minVal, maxVal: stats.maxVal, autoMinVal: stats.minVal, autoMaxVal: stats.maxVal, gamma: 1, isCustom: false };
  const scale = buildPartyColorScale(party.color, resolved.minVal, resolved.maxVal, resolved.gamma);
  const midVal = (resolved.minVal + resolved.maxVal) / 2;

  legendEl.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-extrabold text-slate-900">
          <span class="w-2.5 h-2.5 rounded-full" style="background:${party.color}"></span>
          <span>${escapeHtml(party.short)}</span>
          <span class="text-slate-500 font-semibold">· Ulusal %${stats.nationalPct.toFixed(2)}</span>
          ${!isDistLevel ? `<span class="text-indigo-700 font-bold">· ${stats.totalSeats} MV</span>` : ''}
          ${resolved.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[9.5px] font-bold">Özel</span>' : ''}
        </span>
        <span class="text-slate-600">
          1. olduğu ${unitName}: <strong class="text-slate-900">${stats.firstCount} / ${stats.totalCount}</strong>
        </span>
        <span class="text-slate-300">|</span>
        <span class="text-slate-600">
          En yüksek: <strong class="text-slate-900">%${stats.maxVal.toFixed(2)}</strong> (${escapeHtml(stats.maxLabel)})
        </span>
        <span class="text-slate-600">
          · En düşük: <strong class="text-slate-900">%${stats.minVal.toFixed(2)}</strong> (${escapeHtml(stats.minLabel)})
        </span>
      </div>

      <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
        <span class="text-[10px] font-bold text-slate-500">%${resolved.minVal.toFixed(1)}</span>
        <div class="flex-1">
          <div class="party-scale-bar w-full" style="background:${scale.gradientCss}"></div>
          <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
            <span>Düşük</span>
            <span>%${midVal.toFixed(1)}</span>
            <span>Yüksek</span>
          </div>
        </div>
        <span class="text-[10px] font-bold text-slate-800">%${resolved.maxVal.toFixed(1)}</span>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/70">
      <span class="text-[10px] font-bold text-slate-500 mr-1">Parti Değiştir:</span>
      ${quickPillsHtml}
    </div>
  `;
  syncMainMapIntensityScaleUI(true, false, resolved.autoMinVal, resolved.autoMaxVal);
}

function renderMainMapAllianceLegend() {
  const sim = state.sim;
  const legendEl = document.getElementById('mapAllianceLegendBar');
  if (!sim || !legendEl) return;

  if (state.mapMode !== 'alliance') {
    legendEl.classList.add('hidden');
    return;
  }

  const isDistLevel = state.mapLevel === 'district';
  const isRegLevel = state.mapLevel === 'region';
  const hasRegFocus = isRegLevel && Boolean(state.mapRegionFocus && state.mapRegionFocus !== 'all');
  const zoomedPid = !isDistLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
  const statsLevel = isRegLevel && !hasRegFocus ? 'region' : isDistLevel ? 'district' : 'province';
  const unitName = zoomedPid
    ? `${PROVINCE_MAP[zoomedPid]?.name || 'İl'} ilçesi`
    : statsLevel === 'district'
      ? 'ilçe'
      : statsLevel === 'region'
        ? 'bölge'
        : 'il';
  const allianceStyle =
    state.mapAllianceStyle === 'solid' || state.mapAllianceStyle === 'intensity'
      ? state.mapAllianceStyle
      : 'default';
  const stats = computeMainMapAllianceStats(
    sim,
    statsLevel,
    state.mapAllianceFocusId,
    hasRegFocus ? state.mapRegionFocus : null,
    zoomedPid,
    null
  );
  if (state.mapAllianceFocusId !== stats.focusId) {
    state.mapAllianceFocusId = stats.focusId;
  }
  syncMainMapStyleWrapUI();

  const buildAllianceWinnerIntensityHtml = (wi) => {
    if (!wi || wi.totalCount === 0) return '';
    const minB = wi.minBlockId ? stats.ctx.blockById[wi.minBlockId] : null;
    const maxB = wi.maxBlockId ? stats.ctx.blockById[wi.maxBlockId] : null;
    const midVal = (wi.minVal + wi.maxVal) / 2;
    const sampleGrad = wi.gradientCss || 'linear-gradient(90deg, #f8fafc 0%, #cbd5e1 26%, #64748b 68%, #0f172a 100%)';
    return `
      <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-200/70">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-extrabold text-slate-900">
            <span>İttifak · Yoğunluk Skalası</span>
            <span class="text-slate-500 font-semibold">· ${wi.totalCount} ${escapeHtml(unitName)}</span>
            ${wi.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[9.5px] font-bold">Özel</span>' : ''}
          </span>
          <span class="text-slate-600">
            En yüksek 1. oy:
            ${maxB ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${maxB.color}"></span><strong class="text-slate-900">${escapeHtml(maxB.short)}</strong>` : ''}
            <strong class="text-slate-900">%${wi.autoMaxVal.toFixed(2)}</strong> (${escapeHtml(wi.maxLabel)})
          </span>
          <span class="text-slate-600">
            · En düşük 1. oy:
            ${minB ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${minB.color}"></span><strong class="text-slate-900">${escapeHtml(minB.short)}</strong>` : ''}
            <strong class="text-slate-900">%${wi.autoMinVal.toFixed(2)}</strong> (${escapeHtml(wi.minLabel)})
          </span>
        </div>

        <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
          <span class="text-[10px] font-bold text-slate-500">%${wi.minVal.toFixed(1)}</span>
          <div class="flex-1">
            <div class="party-scale-bar w-full" style="background:${sampleGrad}"></div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
              <span>Düşük</span>
              <span>%${midVal.toFixed(1)}</span>
              <span>Yüksek</span>
            </div>
          </div>
          <span class="text-[10px] font-bold text-slate-800">%${wi.maxVal.toFixed(1)}</span>
        </div>
      </div>
    `;
  };

  legendEl.classList.remove('hidden');

  if (!stats.ctx.hasActiveAlliances) {
    const wi = allianceStyle === 'intensity' ? stats.winnerIntensity : null;
    const wiHtml = wi && wi.totalCount > 0 ? buildAllianceWinnerIntensityHtml(wi) : '';
    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-amber-950 leading-snug">
          <strong>Henüz aktif ittifak yok:</strong> Sol panelden ittifak oluşturabilir veya <strong>2023 İttifakları</strong>'nı tek tıkla yükleyerek ittifak bazlı haritayı görebilirsiniz. (Şu an tüm partiler tekil blok olarak gösteriliyor.)
        </span>
        <button
          type="button"
          data-load-preset-alliances="1"
          class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10.5px] transition shadow-xs shrink-0"
        >
          2023 İttifaklarını Yükle
        </button>
      </div>
      ${wiHtml}
    `;
    if (wi && wi.totalCount > 0) {
      syncMainMapIntensityScaleUI(true, false, wi.autoMinVal, wi.autoMaxVal);
    } else {
      syncMainMapIntensityScaleUI(false, false, 0, 0);
    }
    return;
  }

  const pillsHtml = [
    `<button
      type="button"
      data-main-alliance-pick="all"
      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
        stats.focusId === 'all'
          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
          : 'bg-white text-slate-700 border-slate-200/90 hover:border-amber-400'
      }"
    >
      <span>Tümü (Kazanan)</span>
    </button>`,
    ...stats.ctx.activeAlliances.map((a) => {
      const active = stats.focusId === a.id;
      return `
        <button
          type="button"
          data-main-alliance-pick="${escapeHtml(a.id)}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
            active
              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
              : 'bg-white text-slate-700 border-slate-200/90 hover:border-amber-400'
          }"
        >
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${a.color}"></span>
          <span>${escapeHtml(a.name)}</span>
        </button>
      `;
    }),
  ].join('');

  if (stats.focusBlock) {
    const blk = stats.focusBlock;
    const resolved = typeof resolveIntensityScaleBounds === 'function'
      ? resolveIntensityScaleBounds(stats.minVal, stats.maxVal, state.mapIntensityScale)
      : { minVal: stats.minVal, maxVal: stats.maxVal, autoMinVal: stats.minVal, autoMaxVal: stats.maxVal, gamma: 1, isCustom: false };
    const scale = buildPartyColorScale(blk.color, resolved.minVal, resolved.maxVal, resolved.gamma);
    const midVal = (resolved.minVal + resolved.maxVal) / 2;
    const membersTxt = blk.members.map((m) => PARTY_MAP[m]?.short || m).join(' + ');

    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200/90 font-extrabold text-slate-900">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${blk.color}"></span>
            <span>${escapeHtml(blk.name)}</span>
            <span class="text-slate-500 font-semibold">· Ulusal %${stats.nationalPct.toFixed(2)}</span>
            ${!isDistLevel ? `<span class="text-indigo-700 font-bold">· ${stats.totalSeats} MV</span>` : ''}
            ${resolved.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[9.5px] font-bold">Özel</span>' : ''}
          </span>
          <span class="text-[10px] text-slate-500">(${membersTxt})</span>
          <span class="text-slate-600">
            1. olduğu ${unitName}: <strong class="text-slate-900">${stats.firstCount} / ${stats.totalCount}</strong>
          </span>
          <span class="text-slate-300">|</span>
          <span class="text-slate-600">
            En yüksek: <strong class="text-slate-900">%${stats.maxVal.toFixed(2)}</strong> (${escapeHtml(stats.maxLabel)})
          </span>
          <span class="text-slate-600">
            · En düşük: <strong class="text-slate-900">%${stats.minVal.toFixed(2)}</strong> (${escapeHtml(stats.minLabel)})
          </span>
        </div>

        <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
          <span class="text-[10px] font-bold text-slate-500">%${resolved.minVal.toFixed(1)}</span>
          <div class="flex-1">
            <div class="party-scale-bar w-full" style="background:${scale.gradientCss}"></div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
              <span>Düşük</span>
              <span>%${midVal.toFixed(1)}</span>
              <span>Yüksek</span>
            </div>
          </div>
          <span class="text-[10px] font-bold text-slate-800">%${resolved.maxVal.toFixed(1)}</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/80">
        <span class="text-[10px] font-bold text-amber-900 mr-1">İttifak Görünümü:</span>
        ${pillsHtml}
      </div>
    `;
    syncMainMapIntensityScaleUI(true, false, resolved.autoMinVal, resolved.autoMaxVal);
  } else {
    const wi = allianceStyle === 'intensity' ? stats.winnerIntensity : null;
    const wiHtml = wi && wi.totalCount > 0 ? buildAllianceWinnerIntensityHtml(wi) : '';
    const winChipsHtml = stats.ctx.blocks
      .filter((b) => !uiIsDigerId(b.id) && (stats.winnersCount[b.id] || 0) > 0)
      .sort((a, b) => (stats.winnersCount[b.id] || 0) - (stats.winnersCount[a.id] || 0))
      .map(
        (b) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200/90 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${b.color}"></span>
            <span>${escapeHtml(b.short)}: ${stats.winnersCount[b.id]}</span>
          </span>
        `
      )
      .join('');

    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-extrabold text-amber-950">${statsLevel === 'district' ? '973 İlçe' : statsLevel === 'region' ? '7 Bölge' : '81 İl'} İttifak Birincilikleri:</span>
          ${winChipsHtml}
        </div>
        <span class="text-[10.5px] font-semibold text-amber-900">
          El Değiştiren Blok: <strong>${stats.flippedCount} / ${stats.totalCount}</strong>
        </span>
      </div>
      ${wiHtml}

      <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/80">
        <span class="text-[10px] font-bold text-amber-900 mr-1">Tek İttifak Odakla:</span>
        ${pillsHtml}
      </div>
    `;
    if (wi && wi.totalCount > 0) {
      syncMainMapIntensityScaleUI(true, false, wi.autoMinVal, wi.autoMaxVal);
    } else {
      syncMainMapIntensityScaleUI(false, false, 0, 0);
    }
  }
}

function renderMainMapRegionLegend() {
  const sim = state.sim;
  const legendEl = document.getElementById('mapRegionLegendBar');
  if (!sim || !legendEl) return;

  const isPres = state.electionView === 'presidential' && Boolean(getActivePresData());
  const active = state.mapLevel === 'region' && (isPres || state.mapMode !== 'parliament');
  if (!active || typeof computeMainMapRegionStats !== 'function') {
    legendEl.classList.add('hidden');
    return;
  }

  const presSim = isPres ? getActivePresData() : null;
  const stats = computeMainMapRegionStats(sim, presSim, isPres);
  const focusReg = state.mapRegionFocus && state.mapRegionFocus !== 'all' ? state.mapRegionFocus : 'all';

  legendEl.classList.remove('hidden');

  const cardsHtml = stats.list.map((rSt) => {
    const isSel = focusReg === rSt.id;
    const top0 = rSt.ranked?.[0];
    const top1 = rSt.ranked?.[1];
    const wName = isPres ? (top0?.cand?.name || '—') : (top0?.party?.short || '—');
    const wCol = (isPres ? top0?.cand?.color : top0?.party?.color) || '#64748b';
    const wVal = top0 ? `%${top0.val.toFixed(1)}` : '—';
    const diffNum = !isPres && top0 ? top0.diff : null;
    const diffTxt = diffNum !== null
      ? `<span class="${diffNum > 0.05 ? 'text-emerald-700' : diffNum < -0.05 ? 'text-rose-700' : 'text-slate-500'} font-bold">${diffNum > 0.05 ? '+' : ''}${diffNum.toFixed(1)}</span>`
      : (top1 ? `<span class="text-slate-500 font-semibold">2. ${escapeHtml(top1.cand?.name || '')} %${top1.val.toFixed(1)}</span>` : '');
    const mvLine = !isPres
      ? `<div class="text-[9.5px] text-slate-500 truncate">${rSt.totalSeats} MV${rSt.seatLeader ? ` · ${escapeHtml(rSt.seatLeader.party.short)} ${rSt.seatLeader.seats} MV` : ''}</div>`
      : `<div class="text-[9.5px] text-slate-500 truncate">${rSt.provCount} İl</div>`;

    return `
      <button
        type="button"
        data-main-region-pick="${escapeHtml(rSt.id)}"
        class="text-left rounded-lg p-2 border transition ${
          isSel
            ? 'bg-sky-50 border-sky-500 shadow-xs ring-1 ring-sky-400/50'
            : 'bg-white hover:bg-slate-50 border-slate-200/90'
        }"
      >
        <div class="pointer-events-none flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-slate-900 truncate">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${rSt.color}"></span>
            <span class="truncate">${escapeHtml(rSt.id)}</span>
          </span>
          <span class="text-[9.5px] font-bold text-slate-400">${rSt.provCount} İl</span>
        </div>
        <div class="pointer-events-none flex items-center justify-between gap-1 mt-1 text-[10.5px]">
          <span class="inline-flex items-center gap-1 font-extrabold text-slate-900 truncate">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${wCol}"></span>
            <span class="truncate">${escapeHtml(wName)}</span>
          </span>
          <span class="font-black text-slate-900 shrink-0">${wVal}</span>
        </div>
        <div class="pointer-events-none flex items-center justify-between gap-1 mt-0.5 text-[9.5px]">
          ${mvLine}
          ${diffTxt}
        </div>
      </button>
    `;
  }).join('');

  legendEl.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-extrabold text-slate-900">🧭 Bölgesel Bakış (7 Coğrafi Bölge)</span>
        ${focusReg !== 'all'
          ? `<button type="button" data-main-region-pick="all" class="px-2 py-0.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold transition">← Tüm Bölgeler (Odak: ${escapeHtml(focusReg)})</button>`
          : '<span class="text-[10px] text-slate-500">İller ve bölge sonucunu açmak için haritadan veya alttan bir bölgeye tıklayın</span>'}
      </div>
      <span class="text-[10px] font-semibold text-slate-500">${
        focusReg !== 'all'
          ? `${escapeHtml(focusReg)} bölgesi illeri kendi sonuçlarıyla gösteriliyor · İlçeler için bir ile tıklayın`
          : `Aynı bölgedeki iller birleşik gösterilir; bir bölgeye tıklayınca o bölgenin illeri ve sonucu açılır`
      }</span>
    </div>
    <div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5">${cardsHtml}</div>
  `;
}

/*************************************************************************
 * 10B. CUMHURBAŞKANLIĞI ARAYÜZÜ (ÖZET, ADAY STÜDYOSU, MATRİS VE SKALA)
 *************************************************************************/
function populatePresidentialStaticSelectorsOnce() {
  const newPartySel = document.getElementById('newPresCandPartySelect');
  if (newPartySel) {
    const prev = newPartySel.value;
    const activeNonDiger = getActiveParties().filter((p) => p.id !== 'diger');
    newPartySel.innerHTML =
      '<option value="">Partisiz (Bağımsız)</option>' +
      activeNonDiger.map((p) => `<option value="${p.id}">Ana Parti: ${p.short} (${escapeHtml(p.name)})</option>`).join('');
    if (prev && activeNonDiger.some((p) => p.id === prev)) {
      newPartySel.value = prev;
    } else {
      newPartySel.value = '';
    }
  }
}

function renderPresidentialTopCard() {
  const presSim = state.presSim;
  if (!presSim) return;

  const ranked = presSim.nationalRanked;
  const top1 = presSim.top1;
  const top2 = presSim.top2;

  const runoff = presSim.runoff;
  const roundBadge = document.getElementById('presRoundStatusBadge');
  if (roundBadge) {
    if (presSim.firstRoundWinner) {
      roundBadge.textContent = `🏆 1. Turda Kazandı: ${presSim.firstRoundWinner.cand.name} (%${presSim.firstRoundWinner.pct.toFixed(2)})`;
      roundBadge.className =
        'text-xs font-extrabold px-3 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200/90 tabular-nums';
    } else if (runoff && runoff.winner) {
      roundBadge.textContent = `🏆 2. Turda Kazandı: ${runoff.winner.cand.name} (%${runoff.winner.pct.toFixed(2)}) · (1. Turda %50 Geçilemedi)`;
      roundBadge.className =
        'text-xs font-extrabold px-3 py-1 rounded-lg bg-indigo-50 text-indigo-950 border border-indigo-200/90 tabular-nums';
    } else if (top1 && top2) {
      roundBadge.textContent = `2. Tura Kaldı: ${top1.cand.name} (%${top1.pct.toFixed(1)}) vs ${top2.cand.name} (%${top2.pct.toFixed(1)})`;
      roundBadge.className =
        'text-xs font-extrabold px-3 py-1 rounded-lg bg-amber-50 text-amber-950 border border-amber-200/90 tabular-nums';
    } else {
      roundBadge.textContent = '—';
    }
  }

  const barEl = document.getElementById('presBar');
  if (barEl) {
    syncStackedBarSegments(
      barEl,
      ranked
        .filter((item) => item.pct > 0.05)
        .map((item) => ({
          id: item.id,
          pct: item.pct,
          color: item.cand.color,
          title: `${item.cand.name}: %${item.pct.toFixed(2)}`,
          label: item.pct >= 7.0 ? `${item.cand.name} %${item.pct.toFixed(1)}` : '',
          className:
            'h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden vote-dist-segment border-r border-white/25',
        }))
    );
  }

  const ipfEl = document.getElementById('presIpfSummaryBar');
  if (ipfEl) {
    ipfEl.innerHTML = `
      <span><strong>81 İl → Ulusal Hedef IPF:</strong> ${presSim.provIpfIterations} adım (maks hata %${presSim.provIpfMaxErrPct.toFixed(3)})</span>
      <span>${presSim.candidates.length} Aday · ~${(presSim.totalValidVotes / 1e6).toFixed(1)}M geçerli oy${presSim.turnoutSummary?.turnout != null ? ` · Katılım %${presSim.turnoutSummary.turnout.toFixed(2)}` : ''} · ${presSim.elapsedMs.toFixed(1)} ms</span>
    `;
  }

  const legEl = document.getElementById('presLegend');
  if (legEl) {
    const presLegScope = `presLegend:${presSim.isRunoff ? '2' : '1'}`;
    animateRankReorder(legEl, presLegScope, () => {
      legEl.innerHTML = ranked
        .map((item) => {
          const dp = item.cand.directPartyId ? PARTY_MAP[item.cand.directPartyId] : null;
          const tagTxt = dp ? dp.short : 'Partisiz';
          const isFocused = state.electionView === 'presidential' && state.presMapMode === 'candidate' && state.presMapCandId === item.id;
          return `
            <button
              type="button"
              data-rank-id="${escapeHtml(item.id)}"
              data-pres-focus-cand="${escapeHtml(item.id)}"
              title="${escapeHtml(item.cand.name)} oy dağılımını haritada görmek için tıklayın"
              class="rank-flip-item inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                isFocused
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50/80 text-slate-900 border-slate-200/90 hover:border-violet-400 hover:bg-white'
              }"
            >
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.cand.color}"></span>
              <span class="font-extrabold">${escapeHtml(item.cand.name)}</span>
              <span class="font-black">%${item.pct.toFixed(2)}</span>
              <span class="text-[10px] ${isFocused ? 'text-slate-300' : 'text-slate-500'}">· ${tagTxt} · ${item.provinceWins} İl</span>
            </button>
          `;
        })
        .join('');
    });
  }

  // 4 CB KPI Kartı
  if (top1) {
    document.getElementById('kpiPresLeaderValue').innerHTML = `
      <span class="inline-flex items-center gap-1.5 min-w-0">
        <span class="w-3 h-3 rounded-full shrink-0" style="background:${top1.cand.color}"></span>
        <span class="truncate">${escapeHtml(top1.cand.name)}</span>
      </span>
    `;
    document.getElementById('kpiPresLeaderSub').textContent = `Ülke Geneli: %${top1.pct.toFixed(2)} · ${top1.provinceWins} İl Birinciliği`;
  }

  const roundValEl = document.getElementById('kpiPresRoundValue');
  const roundSubEl = document.getElementById('kpiPresRoundSub');
  if (presSim.firstRoundWinner) {
    roundValEl.innerHTML = `<span class="text-emerald-700">1. Turda Kazandı</span>`;
    roundSubEl.textContent = runoff?.winner
      ? `Olası 2. Tur: ${runoff.winner.cand.name} (%${runoff.winner.pct.toFixed(1)})`
      : `%50 eşiğinin +${(top1.pct - 50).toFixed(2)} puan üzerinde`;
  } else if (runoff?.winner) {
    roundValEl.innerHTML = `<span class="text-indigo-700">2. Turda Kazandı</span>`;
    roundSubEl.textContent = `${runoff.winner.cand.name} (%${runoff.winner.pct.toFixed(2)}) · 1. turda %50 altı`;
  } else if (top1) {
    roundValEl.innerHTML = `<span class="text-amber-700">2. Tura Kaldı</span>`;
    roundSubEl.textContent = `%50'ye ${(50 - top1.pct).toFixed(2)} puan eksik`;
  }

  if (top1 && top2) {
    const gap = top1.pct - top2.pct;
    document.getElementById('kpiPresGapValue').textContent = `+${gap.toFixed(2)} puan`;
    document.getElementById('kpiPresGapSub').textContent = `${top1.cand.name} (${top1.pct.toFixed(1)}) – ${top2.cand.name} (${top2.pct.toFixed(1)})`;
  } else {
    document.getElementById('kpiPresGapValue').textContent = '—';
    document.getElementById('kpiPresGapSub').textContent = '—';
  }

  const kpiPresProvEl = document.getElementById('kpiPresProvinceWinners');
  if (kpiPresProvEl) {
    animateRankReorder(kpiPresProvEl, `kpiPresProv:${presSim.isRunoff ? '2' : '1'}`, () => {
      kpiPresProvEl.innerHTML = ranked
        .filter((item) => item.provinceWins > 0)
        .sort((a, b) => b.provinceWins - a.provinceWins)
        .map(
          (item) => `
            <span data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${item.cand.color}"></span>
              <span class="max-w-[85px] truncate" title="${escapeHtml(item.cand.name)}">${escapeHtml(item.cand.name)}:</span><span class="shrink-0">${item.provinceWins}</span>
            </span>
          `
        )
        .join('');
    });
  }
}

function renderPresidentialRunoffPanel(activeCandId = null, activeInputKind = null) {
  const sec = document.getElementById('presidentialRunoffSection');
  const presSim = state.presSim;
  const runoff = presSim?.runoff;
  if (!sec) return;

  if (!runoff) {
    sec.classList.add('hidden');
    return;
  }

  sec.classList.remove('hidden');

  const fA = runoff.finalistA;
  const fB = runoff.finalistB;
  const wonR1 = runoff.wonInFirstRound;
  const r2Win = runoff.winner;
  const r2Gap = Math.abs(fA.pct - fB.pct);

  // Başlık & Hangi Turda Kazanıldı Rozeti
  const titleEl = document.getElementById('presRunoffTitle');
  if (titleEl) {
    titleEl.textContent = `🗳️ 2. Tur Paneli: ${fA.cand.name} vs ${fB.cand.name}`;
  }

  const decBadge = document.getElementById('presRunoffDecisionBadge');
  if (decBadge) {
    if (wonR1 && runoff.firstRoundWinner) {
      decBadge.textContent = `🏆 1. Turda Kazandı: ${runoff.firstRoundWinner.cand.name} (%${runoff.firstRoundWinner.pct.toFixed(2)}) · Olası 2. Tur`;
      decBadge.className =
        'text-[10.5px] font-extrabold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200/90 tabular-nums';
    } else {
      decBadge.textContent = `🏆 2. Turda Kazandı: ${r2Win.cand.name} (%${r2Win.pct.toFixed(2)})`;
      decBadge.className =
        'text-[10.5px] font-extrabold px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-950 border border-indigo-200/90 tabular-nums';
    }
  }

  // Haritada 2. Turu Göster butonu & 2. Tur Dağıtım Matrisi aç/kapa
  const isShowingRunoffMap = state.electionView === 'presidential' && state.presRoundView === 2;
  const mapBtn = document.getElementById('toggleRunoffMapBtn');
  if (mapBtn) {
    if (isShowingRunoffMap) {
      mapBtn.textContent = '🗺️ Haritada 2. Tur Aktif (MV Haritasına Dön)';
      mapBtn.className =
        'px-2.5 py-1 rounded-lg font-bold bg-slate-900 hover:bg-slate-800 text-white transition shadow-xs';
    } else {
      mapBtn.textContent = '🗺️ Haritada 2. Turu Göster';
      mapBtn.className =
        'px-2.5 py-1 rounded-lg font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition shadow-xs';
    }
  }

  const bodyEl = document.getElementById('presRunoffBody');
  const collapseEl = document.getElementById('presRunoffCollapse');
  const toggleBodyBtn = document.getElementById('togglePresRunoffBodyBtn');
  const isRunoffOpen = !!state.presRunoffOpen;
  if (collapseEl) {
    collapseEl.classList.toggle('is-open', isRunoffOpen);
    collapseEl.setAttribute('aria-hidden', isRunoffOpen ? 'false' : 'true');
  } else if (bodyEl) {
    bodyEl.classList.toggle('hidden', !isRunoffOpen);
  }
  if (toggleBodyBtn) {
    toggleBodyBtn.setAttribute('aria-expanded', isRunoffOpen ? 'true' : 'false');
    const chevEl = toggleBodyBtn.querySelector('[data-collapse-chevron="presRunoff"]');
    const lblEl = toggleBodyBtn.querySelector('[data-collapse-label="presRunoff"]');
    if (chevEl) chevEl.classList.toggle('is-open', isRunoffOpen);
    if (lblEl) lblEl.textContent = isRunoffOpen ? '2. Tur Dağıtım Matrisini Gizle' : '2. Tur Dağıtım Matrisini Aç';
    else toggleBodyBtn.textContent = isRunoffOpen ? '▲ 2. Tur Dağıtım Matrisini Gizle' : '▼ 2. Tur Dağıtım Matrisini Aç';
    toggleBodyBtn.className = isRunoffOpen
      ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition'
      : 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold bg-white hover:bg-indigo-50 text-indigo-900 border border-indigo-300 transition';
  }

  // 1. Turda %50 geçildiyse açıklayıcı üst bilgi şeridi (panel yine tam görünür)
  const hypoEl = document.getElementById('presRunoffHypotheticalBanner');
  if (hypoEl) {
    if (wonR1 && runoff.firstRoundWinner) {
      hypoEl.classList.remove('hidden');
      hypoEl.innerHTML = `
        <span>
          <strong>Seçim 1. Turda Sonuçlandı:</strong> <strong>${escapeHtml(runoff.firstRoundWinner.cand.name)}</strong> ilk turda <strong>%${runoff.firstRoundWinner.pct.toFixed(2)}</strong> ile %50'yi geçti. Aşağıdaki sonuçlar <strong>olası bir 2. tur</strong> senaryosunu göstermektedir.
        </span>
        <span class="font-extrabold text-emerald-800">Olası 2. Tur: ${escapeHtml(r2Win.cand.name)} %${r2Win.pct.toFixed(2)}</span>
      `;
    } else {
      hypoEl.classList.add('hidden');
    }
  }

  // Başa baş finalist kartları
  const h2hEl = document.getElementById('presRunoffHeadToHead');
  if (h2hEl) {
    const renderFinalistCard = (entry, slotLabel) => {
      const isR2Win = r2Win.id === entry.id;
      const isR1Win = wonR1 && runoff.firstRoundWinner?.id === entry.id;
      const gainSign = entry.gain >= -0.005 ? '+' : '';
      let statusPill = '';
      if (isR1Win) {
        statusPill = `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200/90">🏆 1. Turda Kazandı</span>`;
      } else if (!wonR1 && isR2Win) {
        statusPill = `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-950 border border-indigo-200/90">🏆 2. Turda Kazandı</span>`;
      } else if (wonR1 && isR2Win) {
        statusPill = `<span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200/90">Olası 2. Tur Lideri</span>`;
      } else {
        statusPill = `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200/90">${slotLabel}</span>`;
      }

      return `
        <div class="p-3 rounded-[10px] border ${
          isR2Win ? 'border-indigo-300/90 bg-indigo-50/35' : 'border-slate-200/90 bg-slate-50/60'
        } flex items-center justify-between gap-2">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="w-3 h-3 rounded-full shrink-0" style="background:${entry.cand.color}"></span>
              <span class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">${escapeHtml(entry.cand.name)}</span>
              ${statusPill}
            </div>
            <div class="text-[10.5px] text-slate-500">
              1. Tur: <strong class="text-slate-700">%${entry.r1Pct.toFixed(2)}</strong>
              <span class="${entry.gain >= 0 ? 'text-emerald-700' : 'text-rose-700'} font-bold">(${gainSign}${entry.gain.toFixed(2)})</span>
              · ${entry.provinceWins} İl · ${entry.districtWins} İlçe
            </div>
          </div>
          <div class="text-right shrink-0">
            <div class="text-lg sm:text-xl font-black text-slate-950">%${entry.pct.toFixed(2)}</div>
            <div class="text-[10px] font-bold ${isR2Win ? 'text-indigo-700' : 'text-slate-400'}">
              ${isR2Win ? `+${r2Gap.toFixed(2)} puan fark` : `-${r2Gap.toFixed(2)} puan`}
            </div>
          </div>
        </div>
      `;
    };

    h2hEl.innerHTML = renderFinalistCard(fA, '1. Tur Birincisi') + renderFinalistCard(fB, '1. Tur İkincisi');
  }

  // %50 Barajlı 2. Tur Yığılmış Çubuğu
  const barEl = document.getElementById('presRunoffBar');
  if (barEl) {
    syncStackedBarSegments(barEl, [
      {
        id: fA.id,
        pct: fA.pct,
        color: fA.cand.color,
        title: `${fA.cand.name}: %${fA.pct.toFixed(2)}`,
        label: fA.pct >= 14 ? `${fA.cand.name} %${fA.pct.toFixed(2)}` : fA.pct >= 3.5 ? `%${fA.pct.toFixed(1)}` : '',
        className: `h-full flex items-center justify-start ${fA.pct >= 5 ? 'px-2.5' : 'px-0'} text-[11px] font-black text-white overflow-hidden vote-dist-segment border-r border-white/30`,
      },
      {
        id: fB.id,
        pct: fB.pct,
        color: fB.cand.color,
        title: `${fB.cand.name}: %${fB.pct.toFixed(2)}`,
        label: fB.pct >= 14 ? `%${fB.pct.toFixed(2)} ${fB.cand.name}` : fB.pct >= 3.5 ? `%${fB.pct.toFixed(1)}` : '',
        className: `h-full flex items-center justify-end ${fB.pct >= 5 ? 'px-2.5' : 'px-0'} text-[11px] font-black text-white overflow-hidden vote-dist-segment`,
      },
    ]);
  }

  if (!state.presRunoffOpen) return;

  // 1. Tur aday oylarını 2. tura dağıtma satırları (odak korumalı)
  const listEl = document.getElementById('presRunoffTransfersContainer');
  if (!listEl) return;

  // Elenen adaylar üstte, finalistler ortada, 1. tura katılmayanlar en altta
  const orderedTransfers = [
    ...runoff.transfersList.filter((t) => !t.isFinalist && !t.isNonPart),
    ...runoff.transfersList.filter((t) => t.isFinalist),
    ...runoff.transfersList.filter((t) => t.isNonPart),
  ];
  const ptsText = (t) => `+${formatVotesMillions(t.votesToA)} / +${formatVotesMillions(t.votesToB)}`;

  const structKey = `${runoff.pairKey}|${fA.id}:${fA.cand.name}:${fA.cand.color}|${fB.id}:${fB.cand.name}:${fB.cand.color}|${orderedTransfers.map((t) => `${t.id}:${t.cand.name}:${t.cand.color}`).join(',')}`;

  if (activeCandId && listEl.getAttribute('data-runoff-struct-key') === structKey) {
    for (const t of orderedTransfers) {
      const isActive = (k) => t.id === activeCandId && activeInputKind === k;
      const inpA = listEl.querySelector(`[data-runoff-input-a="${t.id}"]`);
      const inpB = listEl.querySelector(`[data-runoff-input-b="${t.id}"]`);
      const inpN = listEl.querySelector(`[data-runoff-input-none="${t.id}"]`);
      const sl = listEl.querySelector(`[data-runoff-slider="${t.id}"]`);
      const ptsEl = listEl.querySelector(`[data-runoff-pts="${t.id}"]`);
      if (inpA && !isActive('a')) inpA.value = Number(t.shareA.toFixed(1));
      if (inpB && !isActive('b')) inpB.value = Number(t.shareB.toFixed(1));
      if (inpN && !isActive('none')) inpN.value = Number(t.shareNone.toFixed(1));
      if (sl && !isActive('slider')) sl.value = Number((100 - t.splitA).toFixed(1));
      if (ptsEl) ptsEl.textContent = ptsText(t);
    }
    return;
  }

  listEl.setAttribute('data-runoff-struct-key', structKey);

  const headerRowHtml = `
    <div class="hidden md:grid grid-cols-12 items-center gap-2 px-2.5 py-1 text-[10px] font-bold text-slate-500 uppercase">
      <div class="col-span-3">1. Tur Satırı</div>
      <div class="col-span-5 flex items-center justify-between px-1">
        <span class="inline-flex items-center gap-1 text-slate-800 normal-case">
          <span class="w-2 h-2 rounded-full" style="background:${fA.cand.color}"></span>
          <span>${escapeHtml(fA.cand.name)} (%)</span>
        </span>
        <span class="inline-flex items-center gap-1 text-slate-800 normal-case">
          <span>${escapeHtml(fB.cand.name)} (%)</span>
          <span class="w-2 h-2 rounded-full" style="background:${fB.cand.color}"></span>
        </span>
      </div>
      <div class="col-span-2 text-center normal-case text-slate-800" title="Sandığa gitmeyecek yüzde">Hiçbiri (%)</div>
      <div class="col-span-2 text-right">Katkı (Oy)</div>
    </div>
  `;

  const rowsHtml = orderedTransfers
    .map((t) => {
      const rolePill = t.isNonPart
        ? `<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 border border-slate-300" title="Sandığa gitmeyen seçmen + 1. turda Hiçbiri diyenler">Katılmadı</span>`
        : t.isFinalist
          ? `<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">${t.finalistSlot}. Finalist</span>`
          : `<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">Elendi</span>`;
      const sizeLbl = t.isNonPart ? `(${formatVotesMillions(t.r1Votes)})` : `(%${t.r1Pct.toFixed(2)})`;
      const rowCls = t.isNonPart
        ? 'border-slate-300 bg-slate-100/60'
        : t.isFinalist
          ? 'border-slate-200/80 bg-slate-50/50'
          : 'border-indigo-200/80 bg-indigo-50/25';
      const inpCls =
        'pres-transfer-input w-14 px-1.5 py-0.5 text-right text-xs font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600';

      return `
        <div class="grid grid-cols-1 md:grid-cols-12 items-center gap-2 p-2 rounded-[10px] border ${rowCls} tabular-nums">
          <div class="md:col-span-3 flex items-center justify-between md:justify-start gap-1.5 min-w-0">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${t.cand.color}"></span>
              <span class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(t.cand.name)}</span>
              <span class="text-[11px] font-bold text-slate-500 shrink-0">${sizeLbl}</span>
            </div>
            ${rolePill}
          </div>

          <div class="md:col-span-5 flex items-center gap-2">
            <div class="flex items-center gap-1 shrink-0">
              <span class="w-2 h-2 rounded-full md:hidden" style="background:${fA.cand.color}"></span>
              <input type="number" min="0" max="100" step="1"
                data-runoff-input-a="${escapeHtml(t.id)}"
                value="${Number(t.shareA.toFixed(1))}"
                class="${inpCls}"
                title="${escapeHtml(t.cand.name)} satırından ${escapeHtml(fA.cand.name)} adayına gidecek %"
              />
            </div>
            <input type="range" min="0" max="100" step="1"
              data-runoff-slider="${escapeHtml(t.id)}"
              value="${Number((100 - t.splitA).toFixed(1))}"
              class="flex-1 min-w-[40px] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
              title="Oy verecek kısmın bölüşümü: sola ${escapeHtml(fA.cand.name)}, sağa ${escapeHtml(fB.cand.name)} (Hiçbiri payı değişmez)"
            />
            <div class="flex items-center gap-1 shrink-0">
              <input type="number" min="0" max="100" step="1"
                data-runoff-input-b="${escapeHtml(t.id)}"
                value="${Number(t.shareB.toFixed(1))}"
                class="${inpCls}"
                title="${escapeHtml(t.cand.name)} satırından ${escapeHtml(fB.cand.name)} adayına gidecek %"
              />
              <span class="w-2 h-2 rounded-full md:hidden" style="background:${fB.cand.color}"></span>
            </div>
          </div>

          <div class="md:col-span-2 flex items-center justify-start md:justify-center gap-1">
            <span class="text-[10px] font-bold text-slate-500 md:hidden">Hiçbiri</span>
            <input type="number" min="0" max="100" step="1"
              data-runoff-input-none="${escapeHtml(t.id)}"
              value="${Number(t.shareNone.toFixed(1))}"
              class="${inpCls} text-slate-600"
              title="${escapeHtml(t.cand.name)} satırından sandığa gitmeyecek %"
            />
          </div>

          <div class="md:col-span-2 text-right text-[10.5px] font-semibold text-slate-600 whitespace-nowrap" data-runoff-pts="${escapeHtml(t.id)}" title="${escapeHtml(fA.cand.name)} / ${escapeHtml(fB.cand.name)} adaylarına giden oy">
            ${ptsText(t)}
          </div>
        </div>
      `;
    })
    .join('');

  const ts2 = runoff.turnoutSummary;
  const noteHtml = ts2
    ? `
      <div class="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px] text-slate-600 leading-snug tabular-nums">
        <strong class="text-slate-800">CB 2. tur katılımı: %${(ts2.turnout ?? 0).toFixed(2)}</strong>
        <span class="text-slate-500">(1. tur: %${(ts2.r1Turnout ?? 0).toFixed(2)} · Meclis: %${(ts2.mvTurnout ?? 0).toFixed(2)})</span>
        · Geçerli oy: ${formatVotesMillions(ts2.valid)}
        ${ts2.valid < 1 ? '<div class="mt-1 font-bold text-rose-700">⚠️ 2. turda hiç geçerli oy kalmadı: tüm satırlar Hiçbiri.</div>' : ''}
        <div class="text-[10px] text-slate-400 mt-0.5">Her satırda A + B + Hiçbiri = %100. Hiçbiri = sandığa gitmez. Kaydırıcı, oy verecek kısmın iki finalist arasındaki bölüşümünü değiştirir.</div>
      </div>
    `
    : '';

  listEl.innerHTML = headerRowHtml + rowsHtml + noteHtml;
}

function formatVotesMillions(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} bin`;
  return Math.round(n).toLocaleString('tr-TR');
}

function getPresMatrixColumns() {
  return state.presCandidates.concat([PRES_NONE_PSEUDO]);
}

function getPresTransferCellValue(rowId, colId) {
  if (rowId === PRES_NONPART_ID) {
    const row = state.presNonVoterTransfers || {};
    if (row[colId] === undefined) return colId === PRES_NONE_ID && Object.keys(row).length === 0 ? 100 : 0;
    return Number(row[colId]) || 0;
  }
  return Number(state.presTransfers?.[rowId]?.[colId]) || 0;
}

/** Girilen (canlı) satır toplamı: adaylar + Hiçbiri. */
function presTransferLiveRowSum(rowId) {
  let sum = 0;
  for (const c of getPresMatrixColumns()) sum += Math.max(0, getPresTransferCellValue(rowId, c.id));
  return sum;
}

function renderPresidentialStudio(activeTransferKey = null) {
  const bodyEl = document.getElementById('presStudioBody');
  const collapseEl = document.getElementById('presStudioCollapse');
  const toggleBtn = document.getElementById('togglePresStudioBtn');
  const isStudioOpen = !!state.presStudioOpen;
  if (collapseEl) {
    collapseEl.classList.toggle('is-open', isStudioOpen);
    collapseEl.setAttribute('aria-hidden', isStudioOpen ? 'false' : 'true');
  } else if (bodyEl) {
    bodyEl.classList.toggle('hidden', !isStudioOpen);
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', isStudioOpen ? 'true' : 'false');
    const chevEl = toggleBtn.querySelector('[data-collapse-chevron="presStudio"]');
    const lblEl = toggleBtn.querySelector('[data-collapse-label="presStudio"]');
    if (chevEl) chevEl.classList.toggle('is-open', isStudioOpen);
    if (lblEl) lblEl.textContent = isStudioOpen ? 'Matrisi Gizle' : 'Aday & Dağıtım Matrisini Aç';
    else toggleBtn.textContent = isStudioOpen ? '▲ Matrisi Gizle' : '▼ Aday & Dağıtım Matrisini Aç';
    toggleBtn.className = isStudioOpen
      ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition'
      : 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold bg-violet-700 hover:bg-violet-800 text-white border border-violet-700 transition shadow-xs';
  }

  const presSim = state.presSim;
  if (!presSim) return;
  if (!isStudioOpen) return;

  // 1) Aday Kartları
  const cardsEl = document.getElementById('presCandidatesGrid');
  if (cardsEl) {
    const activeNonDiger = getActiveParties().filter((p) => p.id !== 'diger');
    const partyOptionsBase =
      '<option value="">Partisiz (Bağımsız)</option>' +
      activeNonDiger.map((p) => `<option value="${p.id}">${p.short} (${escapeHtml(p.name)})</option>`).join('');

    const canDelete = state.presCandidates.length > 2;
    cardsEl.innerHTML = state.presCandidates
      .map((c) => {
        const natPct = presSim.weightedNational[c.id] || 0;
        const provWins = presSim.provinceWinnersCount[c.id] || 0;
        const indirectList = presSim.candidateIndirectParties[c.id] || [];
        const directP = c.directPartyId ? PARTY_MAP[c.directPartyId] : null;

        const directBadge = directP
          ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-950 border border-violet-200 text-[10px] font-bold">
               <span class="w-1.5 h-1.5 rounded-full" style="background:${directP.color}"></span>
               Ana: ${directP.short}
             </span>`
          : `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">Partisiz</span>`;

        const indirectBadges =
          indirectList.length > 0
            ? indirectList
                .map((pid) => {
                  const mp = PARTY_MAP[pid];
                  const asn = presSim.partyAssignment[pid];
                  const viaAll = asn?.viaAlliance ? ' ★' : '';
                  const title = asn?.viaAlliance
                    ? `${mp.short} (İttifak önceliğiyle dolaylı: ${asn.allianceName})`
                    : `${mp.short} (Oy çoğunluğuyla dolaylı)`;
                  return `<span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-950 border border-amber-200 text-[9.5px] font-semibold" title="${escapeHtml(title)}">
                    <span class="w-1.5 h-1.5 rounded-full" style="background:${mp.color}"></span>
                    ${mp.short}${viaAll}
                  </span>`;
                })
                .join('')
            : '<span class="text-[9.5px] text-slate-400">Dolaylı parti yok</span>';

        return `
          <div class="p-2.5 ui-inner-card space-y-2">
            <div class="flex items-center justify-between gap-1.5">
              <div class="flex items-center gap-1.5 min-w-0 flex-1">
                <input
                  type="color"
                  value="${c.color}"
                  data-pres-cand-color="${escapeHtml(c.id)}"
                  class="color-dot-input w-4 h-4 shrink-0"
                  title="Aday rengini değiştir"
                />
                <input
                  type="text"
                  value="${escapeHtml(c.name)}"
                  data-pres-cand-name="${escapeHtml(c.id)}"
                  maxlength="28"
                  class="w-full min-w-0 text-xs font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-violet-500 focus:outline-none truncate"
                  aria-label="Aday adı"
                />
              </div>
              <div class="flex items-center gap-1 shrink-0 tabular-nums">
                <span class="text-xs font-black text-violet-900 bg-white border border-violet-200 px-1.5 py-0.5 rounded-md">%${natPct.toFixed(2)}</span>
                ${
                  canDelete
                    ? `<button type="button" data-pres-cand-delete="${escapeHtml(c.id)}" class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition" title="Adayı sil">✕</button>`
                    : ''
                }
              </div>
            </div>

            <div class="flex items-center justify-between gap-1.5 text-[10.5px]">
              <label class="text-slate-500 font-semibold shrink-0">Ana Parti:</label>
              <select
                data-pres-cand-party="${escapeHtml(c.id)}"
                class="flex-1 min-w-0 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-violet-500"
              >
                ${partyOptionsBase}
              </select>
            </div>

            <div class="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-200/70">
              ${directBadge}
              ${indirectBadges}
              <span class="ml-auto text-[10px] font-bold text-slate-500 tabular-nums">${provWins} İl</span>
            </div>
          </div>
        `;
      })
      .join('');

    // Select değerlerini ayarla
    cardsEl.querySelectorAll('[data-pres-cand-party]').forEach((sel) => {
      const cid = sel.getAttribute('data-pres-cand-party');
      const cand = state.presCandidates.find((c) => c.id === cid);
      if (cand) sel.value = cand.directPartyId || '';
    });
  }

  // 2) Parti Tabanı -> Aday Dağıtım Matrisi (odak kaybı önleme destekli)
  const matEl = document.getElementById('presTransferMatrixContainer');
  if (!matEl) return;

  const existingColsKey = matEl.getAttribute('data-cand-cols-key');
  const activeParties = getActiveParties();
  const currentColsKey = state.presCandidates.map((c) => `${c.id}:${c.name}:${c.color}:${c.directPartyId || ''}`).join('|') + '||' + activeParties.map((p) => p.id).join(',');

  if (activeTransferKey && existingColsKey === currentColsKey && matEl.querySelector('table')) {
    // Sadece satır toplamlarını, direkt/dolaylı rozetlerini ve odaklanmayan girdileri anlık güncelle
    const fastRows = activeParties.map((p) => p.id).concat([PRES_NONPART_ID]);
    for (const rowId of fastRows) {
      const p = { id: rowId };
      const sum = rowId === PRES_NONPART_ID ? presTransferLiveRowSum(rowId) : presTransferLiveRowSum(p.id);
      const sumBadge = matEl.querySelector(`[data-pres-row-sum="${p.id}"]`);
      if (sumBadge) {
        const ok = Math.abs(sum - 100) <= 0.15;
        sumBadge.textContent = `%${sum.toFixed(0)}`;
        sumBadge.className = ok
          ? 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 tabular-nums'
          : 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-300 tabular-nums';
      }
      const asnCell = matEl.querySelector(`[data-pres-row-assign="${p.id}"]`);
      if (asnCell) {
        asnCell.innerHTML = formatPartyAssignmentPill(presSim, p.id);
      }
      for (const c of getPresMatrixColumns()) {
        const key = `${p.id}|${c.id}`;
        if (key === activeTransferKey) continue;
        const inp = matEl.querySelector(`[data-pres-transfer="${key}"]`);
        if (inp) {
          inp.value = Number(getPresTransferCellValue(p.id, c.id).toFixed(1));
        }
      }
    }
    return;
  }

  matEl.setAttribute('data-cand-cols-key', currentColsKey);

  const headCols = state.presCandidates
    .map((c) => {
      const dp = c.directPartyId ? PARTY_MAP[c.directPartyId] : null;
      return `
        <th class="py-2 px-2 text-center min-w-[92px]">
          <div class="inline-flex items-center justify-center gap-1 max-w-[115px]">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${c.color}"></span>
            <span class="truncate font-extrabold text-slate-800">${escapeHtml(c.name)}</span>
          </div>
          <div class="text-[9px] font-semibold text-slate-400 normal-case">${dp ? dp.short : 'Partisiz'}</div>
        </th>
      `;
    })
    .join('') + `
        <th class="py-2 px-2 text-center min-w-[80px] bg-slate-100/70">
          <div class="inline-flex items-center justify-center gap-1">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${PRES_NONE_COLOR}"></span>
            <span class="font-extrabold text-slate-800 normal-case">Hiçbiri</span>
          </div>
          <div class="text-[9px] font-semibold text-slate-400 normal-case">Sandığa gitmez</div>
        </th>
      `;

  const noneCellHtml = (rowId, rowLabel) => {
    const val = getPresTransferCellValue(rowId, PRES_NONE_ID);
    return `
          <td class="py-1.5 px-1.5 text-center bg-slate-50/70">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              data-pres-transfer="${rowId}|${PRES_NONE_ID}"
              value="${Number(val.toFixed(1))}"
              class="pres-transfer-input w-16 px-1.5 py-1 text-right text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-600 focus:ring-slate-900 focus:outline-none focus:ring-2 tabular-nums"
              title="${rowLabel} içinden sandığa gitmeyecek (hiçbir adaya oy vermeyecek) yüzde"
            />
          </td>
        `;
  };

  const rowsHtml = activeParties.map((p) => {
    const natPct = state.sim?.weightedNational?.[p.id] || 0;
    const sum = presTransferLiveRowSum(p.id);
    const sumOk = Math.abs(sum - 100) <= 0.15;
    const assign = presSim.partyAssignment[p.id];

    const cellsHtml = state.presCandidates
      .map((c) => {
        const val = getPresTransferCellValue(p.id, c.id);
        const isHome = assign && assign.candId === c.id;
        return `
          <td class="py-1.5 px-1.5 text-center ${isHome ? 'bg-violet-50/50' : ''}">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              data-pres-transfer="${p.id}|${escapeHtml(c.id)}"
              value="${Number(val.toFixed(1))}"
              class="pres-transfer-input w-16 px-1.5 py-1 text-right text-xs font-bold rounded-lg border ${
                isHome
                  ? 'border-violet-300 bg-white text-violet-950 focus:ring-violet-600'
                  : 'border-slate-200 bg-white text-slate-800 focus:ring-slate-900'
              } focus:outline-none focus:ring-2 tabular-nums"
              title="${p.short} seçmeninin ${escapeHtml(c.name)} adayına gidecek yüzdesi${isHome ? ' (Kendi/Dolaylı Adayı)' : ''}"
            />
          </td>
        `;
      })
      .join('');

    return `
      <tr class="hover:bg-slate-50/70">
        <td class="py-1.5 px-2.5 whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
            <span class="font-extrabold text-slate-900">${p.short}</span>
            <span class="text-[10px] font-semibold text-slate-400 tabular-nums">(%${natPct.toFixed(1)})</span>
          </div>
        </td>
        <td class="py-1.5 px-2 whitespace-nowrap" data-pres-row-assign="${p.id}">
          ${formatPartyAssignmentPill(presSim, p.id)}
        </td>
        ${cellsHtml}
        ${noneCellHtml(p.id, `${p.short} seçmeni`)}
        <td class="py-1.5 px-2 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <span data-pres-row-sum="${p.id}" class="text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
              sumOk
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-300'
            }">%${sum.toFixed(0)}</span>
            <button
              type="button"
              data-pres-norm-row="${p.id}"
              class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition"
              title="Bu satırı %100'e orantılı dengele"
            >
              100
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Katılmayanlar satırı (seçmen − meclis simülasyonunda oy kullanan)
  const ts = presSim.turnoutSummary || null;
  const nvSum = presTransferLiveRowSum(PRES_NONPART_ID);
  const nvOk = Math.abs(nvSum - 100) <= 0.15;
  const nonPartCells = state.presCandidates
    .map((c) => {
      const val = getPresTransferCellValue(PRES_NONPART_ID, c.id);
      return `
          <td class="py-1.5 px-1.5 text-center">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              data-pres-transfer="${PRES_NONPART_ID}|${escapeHtml(c.id)}"
              value="${Number(val.toFixed(1))}"
              class="pres-transfer-input w-16 px-1.5 py-1 text-right text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-800 focus:ring-slate-900 focus:outline-none focus:ring-2 tabular-nums"
              title="Meclis seçiminde oy kullanmayan seçmenlerin ${escapeHtml(c.name)} adayına gidecek yüzdesi"
            />
          </td>
        `;
    })
    .join('');
  const nonPartRowHtml = `
      <tr class="bg-slate-50/80 border-t-2 border-slate-200">
        <td class="py-1.5 px-2.5 whitespace-nowrap">
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${PRES_NONE_COLOR}"></span>
            <span class="font-extrabold text-slate-900">Katılmayanlar</span>
            <span class="text-[10px] font-semibold text-slate-400 tabular-nums">${ts ? `(${formatVotesMillions(ts.nonVoterPool)} seçmen)` : ''}</span>
          </div>
        </td>
        <td class="py-1.5 px-2 whitespace-nowrap text-[10px] text-slate-500" title="Seçmen sayısından meclis simülasyonunda oy kullananlar çıkarılır; kalan kitle bu satırdaki oranlarla dağıtılır">MV'de oy kullanmayan</td>
        ${nonPartCells}
        ${noneCellHtml(PRES_NONPART_ID, 'Meclis seçiminde oy kullanmayanlar')}
        <td class="py-1.5 px-2 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <span data-pres-row-sum="${PRES_NONPART_ID}" class="text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
              nvOk ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-900 border-amber-300'
            }">%${nvSum.toFixed(0)}</span>
            <button
              type="button"
              data-pres-norm-row="${PRES_NONPART_ID}"
              class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition"
              title="Bu satırı %100'e orantılı dengele"
            >
              100
            </button>
          </div>
        </td>
      </tr>
    `;

  const footerCols = state.presCandidates
    .map(
      (c) => `
        <td class="py-2 px-2 text-center font-black text-violet-950 tabular-nums" data-pres-col-total="${escapeHtml(c.id)}">
          %${(presSim.nationalTargets[c.id] || 0).toFixed(2)}
        </td>
      `
    )
    .join('') + `
        <td class="py-2 px-2 text-center font-bold text-slate-600 tabular-nums bg-slate-100/60" title="Sandığa gitmeyen toplam seçmen (Hiçbiri diyen parti seçmenleri + gelmeyen katılmayanlar)">
          ${ts ? formatVotesMillions(ts.noneTotal) : '—'}
        </td>
      `;
  const turnoutNoteHtml = ts
    ? `
      <div class="mt-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px] text-slate-600 leading-snug tabular-nums">
        <strong class="text-slate-800">CB 1. tur katılımı: %${(ts.turnout ?? 0).toFixed(2)}</strong>
        <span class="text-slate-500">(Meclis: %${(ts.mvTurnout ?? 0).toFixed(2)})</span>
        · Geçerli oy: ${formatVotesMillions(ts.valid)}
        · Hiçbiri diyen parti seçmeni: ${formatVotesMillions(ts.nonePartyVotes)}
        · Katılmayanlardan oy veren: ${formatVotesMillions(ts.nonVoterJoined)}
        ${ts.valid < 1 ? '<div class="mt-1 font-bold text-rose-700">⚠️ Hiç geçerli oy kalmadı: tüm satırlar Hiçbiri. Sonuçlar anlamsızdır; en az bir satırda adaylara pay verin.</div>' : ''}
        <div class="text-[10px] text-slate-400 mt-0.5">Hiçbiri = sandığa gitmez. Geçersiz oy oranı meclis simülasyonundakiyle aynı kabul edilir. Aday yüzdeleri geçerli oylar üzerindendir.</div>
      </div>
    `
    : '';

  matEl.innerHTML = `
    <table class="w-full text-xs text-left border-collapse tabular-nums">
      <thead class="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
        <tr>
          <th class="py-2 px-2.5">Parti (Ulusal)</th>
          <th class="py-2 px-2">Atanan Aday</th>
          ${headCols}
          <th class="py-2 px-2 text-right">Toplam</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100">${rowsHtml}${nonPartRowHtml}</tbody>
      <tfoot class="bg-violet-50/70 border-t-2 border-violet-200 text-xs">
        <tr>
          <td class="py-2 px-2.5 font-extrabold text-violet-950" colspan="2">Ülke Geneli CB 1. Tur (Geçerli Oy %)</td>
          ${footerCols}
          <td class="py-2 px-2 text-right font-extrabold text-violet-950">%100.0</td>
        </tr>
      </tfoot>
    </table>
    ${turnoutNoteHtml}
  `;
}

function formatPartyAssignmentPill(presSim, partyId) {
  const asn = presSim.partyAssignment[partyId];
  if (!asn) return '<span class="text-[10px] text-slate-400">—</span>';
  const cand = presSim.candById[asn.candId];
  if (!cand) return '—';
  if (asn.type === 'direct') {
    return `
      <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-950 border border-violet-200 text-[10px] font-bold">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${cand.color}"></span>
        <span>Direkt: ${escapeHtml(cand.name)}</span>
      </span>
    `;
  }
  const allTag = asn.viaAlliance ? ` · İttifak` : '';
  return `
    <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-950 border border-amber-200 text-[10px] font-semibold" title="${asn.viaAlliance ? `İttifak önceliği (${escapeHtml(asn.allianceName)})` : 'En çok oy verdiği aday'}">
      <span class="w-2 h-2 rounded-full shrink-0" style="background:${cand.color}"></span>
      <span>Dolaylı${allTag}: ${escapeHtml(cand.name)}</span>
    </span>
  `;
}

function renderMainMapPresLegend() {
  const presSim = getActivePresData();
  const legendEl = document.getElementById('mapPresLegendBar');
  const selWrap = document.getElementById('presMapCandSelectWrap');
  const selDot = document.getElementById('presMapCandSelectDot');
  const selEl = document.getElementById('presMapCandSelect');
  if (!legendEl || !presSim) return;

  if (state.electionView !== 'presidential') {
    legendEl.classList.add('hidden');
    return;
  }

  document.querySelectorAll('.pres-map-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-pres-map-mode') === state.presMapMode;
    btn.className = active
      ? 'pres-map-mode-btn px-2 py-1 rounded-md font-bold bg-violet-700 text-white shadow-xs transition'
      : 'pres-map-mode-btn px-2 py-1 rounded-md font-semibold text-violet-900 hover:bg-violet-100 transition';
  });

  const isSingle = state.presMapMode === 'candidate';
  const isPresWinner = state.presMapMode === 'winner';
  const isPresSpecial = state.presMapMode === 'turnout';
  const presWinnerStyle =
    state.presMapWinnerStyle === 'solid' || state.presMapWinnerStyle === 'intensity'
      ? state.presMapWinnerStyle
      : 'default';
  const presStyleWrap = document.getElementById('presMapWinnerStyleWrap');
  if (presStyleWrap) presStyleWrap.classList.toggle('hidden', !isPresWinner);
  document.querySelectorAll('.pres-winner-style-btn').forEach((btn) => {
    const active = btn.getAttribute('data-pres-winner-style') === presWinnerStyle;
    btn.className = active
      ? 'pres-winner-style-btn px-2 py-1 rounded-md font-bold bg-violet-700 text-white shadow-xs transition'
      : 'pres-winner-style-btn px-2 py-1 rounded-md font-semibold text-violet-900 hover:bg-violet-100 transition';
  });
  const activeCid = presSim.candById[state.presMapCandId] ? state.presMapCandId : presSim.candIds[0];
  if (state.presMapCandId !== activeCid) state.presMapCandId = activeCid;
  const activeCand = presSim.candById[activeCid];

  if (selEl) {
    selEl.innerHTML = presSim.candidates
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`)
      .join('');
    selEl.value = activeCid;
  }
  if (selWrap) selWrap.classList.toggle('hidden', !isSingle);
  if (selDot && activeCand) selDot.style.background = activeCand.color;

  if (isPresSpecial) {
    legendEl.classList.add('hidden');
    syncMainMapIntensityScaleUI(false, true, 0, 0);
    return;
  }

  const isDistLevel = state.mapLevel === 'district';
  const isRegLevel = state.mapLevel === 'region';
  const hasRegFocus = isRegLevel && Boolean(state.mapRegionFocus && state.mapRegionFocus !== 'all');
  const statsLevel = isRegLevel && !hasRegFocus ? 'region' : isDistLevel ? 'district' : 'province';
  const unitName = statsLevel === 'district' ? 'ilçe' : statsLevel === 'region' ? 'bölge' : 'il';
  const pillsHtml = [
    `<button
      type="button"
      data-main-pres-pick="winner"
      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
        state.presMapMode === 'winner'
          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
          : 'bg-white text-slate-700 border-violet-200 hover:border-violet-400'
      }"
    >
      <span>Kazanan Aday</span>
    </button>`,
    ...presSim.candidates.map((c) => {
      const active = isSingle && c.id === activeCid;
      return `
        <button
          type="button"
          data-main-pres-pick="${escapeHtml(c.id)}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition ${
            active
              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
              : 'bg-white text-slate-700 border-violet-200 hover:border-violet-400'
          }"
        >
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${c.color}"></span>
          <span>${escapeHtml(c.name)}</span>
        </button>
      `;
    }),
  ].join('');

  legendEl.classList.remove('hidden');

  if (isSingle && activeCand) {
    const stats = computeMainMapPresStats(presSim, activeCid, statsLevel);
    const resolved = typeof resolveIntensityScaleBounds === 'function'
      ? resolveIntensityScaleBounds(stats.minVal, stats.maxVal, state.presMapIntensityScale)
      : { minVal: stats.minVal, maxVal: stats.maxVal, autoMinVal: stats.minVal, autoMaxVal: stats.maxVal, gamma: 1, isCustom: false };
    const scale = buildPartyColorScale(activeCand.color, resolved.minVal, resolved.maxVal, resolved.gamma);
    const midVal = (resolved.minVal + resolved.maxVal) / 2;

    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200/90 font-extrabold text-slate-900">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${activeCand.color}"></span>
            <span>${escapeHtml(activeCand.name)}</span>
            <span class="text-slate-500 font-semibold">· Ulusal %${stats.nationalPct.toFixed(2)}</span>
            ${resolved.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-violet-100 text-violet-700 text-[9.5px] font-bold">Özel</span>' : ''}
          </span>
          <span class="text-slate-600">
            1. olduğu ${unitName}: <strong class="text-slate-900">${stats.firstCount} / ${stats.totalCount}</strong>
          </span>
          <span class="text-slate-300">|</span>
          <span class="text-slate-600">
            En yüksek: <strong class="text-slate-900">%${stats.maxVal.toFixed(2)}</strong> (${escapeHtml(stats.maxLabel)})
          </span>
          <span class="text-slate-600">
            · En düşük: <strong class="text-slate-900">%${stats.minVal.toFixed(2)}</strong> (${escapeHtml(stats.minLabel)})
          </span>
        </div>

        <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
          <span class="text-[10px] font-bold text-slate-500">%${resolved.minVal.toFixed(1)}</span>
          <div class="flex-1">
            <div class="party-scale-bar w-full" style="background:${scale.gradientCss}"></div>
            <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
              <span>Düşük</span>
              <span>%${midVal.toFixed(1)}</span>
              <span>Yüksek</span>
            </div>
          </div>
          <span class="text-[10px] font-bold text-slate-800">%${resolved.maxVal.toFixed(1)}</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/80">
        <span class="text-[10px] font-bold text-violet-900 mr-1">CB Harita Görünümü:</span>
        ${pillsHtml}
      </div>
    `;
    syncMainMapIntensityScaleUI(true, true, resolved.autoMinVal, resolved.autoMaxVal);
  } else {
    let winCounts;
    if (statsLevel === 'district') {
      winCounts = presSim.districtSummary.winnersCount;
    } else if (statsLevel === 'region') {
      winCounts = {};
      const rStats = computeMainMapRegionStats(state.sim, presSim, true);
      for (const rSt of rStats.list) {
        if (rSt.winnerId) winCounts[rSt.winnerId] = (winCounts[rSt.winnerId] || 0) + 1;
      }
    } else {
      winCounts = presSim.provinceWinnersCount;
    }
    const winChips = presSim.candidates
      .filter((c) => (winCounts[c.id] || 0) > 0)
      .sort((a, b) => (winCounts[b.id] || 0) - (winCounts[a.id] || 0))
      .map(
        (c) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200/90 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${c.color}"></span>
            <span>${escapeHtml(c.name)}: ${winCounts[c.id]}</span>
          </span>
        `
      )
      .join('');

    const zoomedPid = !isDistLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
    let intensityBarHtml = '';
    let presScaleShown = false;
    if (presWinnerStyle === 'intensity' && typeof computeMainMapPresWinnerIntensityStats === 'function') {
      const iStats = computeMainMapPresWinnerIntensityStats(
        presSim,
        statsLevel,
        hasRegFocus ? state.mapRegionFocus : null,
        zoomedPid,
        null
      );
      if (iStats && iStats.totalCount > 0) {
        const minC = iStats.minCandId ? presSim.candById[iStats.minCandId] : null;
        const maxC = iStats.maxCandId ? presSim.candById[iStats.maxCandId] : null;
        const midVal = (iStats.minVal + iStats.maxVal) / 2;
        const unitLbl = zoomedPid
          ? `${PROVINCE_MAP[zoomedPid]?.name || 'İl'} ilçesi`
          : unitName;
        const sampleGrad = iStats.gradientCss || 'linear-gradient(90deg, #f8fafc 0%, #cbd5e1 26%, #64748b 68%, #0f172a 100%)';
        intensityBarHtml = `
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
            <div class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-extrabold text-slate-900">
                <span>Kazanan · Yoğunluk Skalası</span>
                <span class="text-slate-500 font-semibold">· ${iStats.totalCount} ${escapeHtml(unitLbl)}</span>
                ${iStats.isCustom ? '<span class="px-1.5 py-0.2 rounded bg-violet-100 text-violet-700 text-[9.5px] font-bold">Özel</span>' : ''}
              </span>
              <span class="text-slate-600">
                En yüksek 1. oy:
                ${maxC ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${maxC.color}"></span><strong class="text-slate-900">${escapeHtml(maxC.name)}</strong>` : ''}
                <strong class="text-slate-900">%${iStats.autoMaxVal.toFixed(2)}</strong> (${escapeHtml(iStats.maxLabel)})
              </span>
              <span class="text-slate-600">
                · En düşük 1. oy:
                ${minC ? `<span class="inline-block w-2 h-2 rounded-full align-middle mr-0.5" style="background:${minC.color}"></span><strong class="text-slate-900">${escapeHtml(minC.name)}</strong>` : ''}
                <strong class="text-slate-900">%${iStats.autoMinVal.toFixed(2)}</strong> (${escapeHtml(iStats.minLabel)})
              </span>
            </div>
            <div class="flex items-center gap-2 min-w-[200px] sm:min-w-[240px]">
              <span class="text-[10px] font-bold text-slate-500">%${iStats.minVal.toFixed(1)}</span>
              <div class="flex-1">
                <div class="party-scale-bar w-full" style="background:${sampleGrad}"></div>
                <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
                  <span>Düşük</span>
                  <span>%${midVal.toFixed(1)}</span>
                  <span>Yüksek</span>
                </div>
              </div>
              <span class="text-[10px] font-bold text-slate-800">%${iStats.maxVal.toFixed(1)}</span>
            </div>
          </div>
        `;
        presScaleShown = true;
        syncMainMapIntensityScaleUI(true, true, iStats.autoMinVal, iStats.autoMaxVal);
      }
    }
    if (!presScaleShown) syncMainMapIntensityScaleUI(false, true, 0, 0);

    legendEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-extrabold text-violet-950">${statsLevel === 'district' ? '973 İlçe' : statsLevel === 'region' ? '7 Bölge' : '81 İl'} CB Birincilikleri:</span>
          ${winChips}
        </div>
        <span class="text-[10.5px] font-semibold text-violet-900">
          ${
            presSim.isRunoff
              ? presSim.wonInFirstRound
                ? `1. Turda Kazandı (${escapeHtml(presSim.firstRoundWinner.cand.name)}) · Olası 2. Tur: ${escapeHtml(presSim.winner.cand.name)} (%${presSim.winner.pct.toFixed(2)})`
                : `2. Turda Kazandı: ${escapeHtml(presSim.winner.cand.name)} (%${presSim.winner.pct.toFixed(2)})`
              : presSim.firstRoundWinner
                ? `1. Turda Kazandı: ${escapeHtml(presSim.firstRoundWinner.cand.name)} (%${presSim.firstRoundWinner.pct.toFixed(2)})`
                : '1. Turda %50 Geçilemedi (2. Tura Kaldı)'
          }
        </span>
      </div>
      ${intensityBarHtml}
      <div class="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/80">
        <span class="text-[10px] font-bold text-violet-900 mr-1">Tek Aday Odakla:</span>
        ${pillsHtml}
      </div>
    `;
  }
}

function syncSeatSystemUI() {
  const activeSystem = state.seatSystem === 'milliBakiye' ? 'milliBakiye' : 'dhondt';
  document.querySelectorAll('.seat-system-btn').forEach((btn) => {
    const active = btn.getAttribute('data-seat-system') === activeSystem;
    btn.className = active
      ? 'seat-system-btn px-2.5 py-1 rounded-lg font-bold bg-slate-900 text-white shadow-xs transition'
      : 'seat-system-btn px-2.5 py-1 rounded-lg font-semibold text-slate-600 hover:bg-slate-200/70 transition';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  if (!state.simHasRun) {
    const titleEl = document.getElementById('parliamentCardTitle');
    if (titleEl) {
      titleEl.textContent = activeSystem === 'milliBakiye'
        ? 'TBMM Tahmini (600 MV · Milli Bakiye)'
        : "TBMM Tahmini (600 MV · D'Hondt)";
    }
  }
}

const _hemicycleLayoutCache = {};

function computeHemicycleLayout(totalSeats = 600) {
  const n = Math.max(1, Math.round(Number(totalSeats) || 600));
  if (_hemicycleLayoutCache[n]) return _hemicycleLayoutCache[n];

  const cx = 300;
  const cy = 294;
  const rInner = 108;
  const rOuter = 266;
  const numRows = n > 660 ? 13 : n >= 400 ? 12 : Math.max(6, Math.round(n / 45));
  const rowStep = numRows > 1 ? (rOuter - rInner) / (numRows - 1) : 0;

  const radii = [];
  let sumR = 0;
  for (let i = 0; i < numRows; i++) {
    const r = rInner + i * rowStep;
    radii.push(r);
    sumR += r;
  }

  // Largest-remainder seat distribution across concentric arcs
  const rawCounts = radii.map((r) => (r / sumR) * n);
  const rowCounts = rawCounts.map((c) => Math.max(1, Math.floor(c)));
  let diff = n - rowCounts.reduce((a, b) => a + b, 0);
  const order = rawCounts
    .map((c, idx) => ({ idx, frac: c - Math.floor(c) }))
    .sort((a, b) => (diff >= 0 ? b.frac - a.frac : a.frac - b.frac));
  let ptr = 0;
  while (diff !== 0 && order.length > 0) {
    const target = order[ptr % order.length].idx;
    if (diff > 0) {
      rowCounts[target] += 1;
      diff -= 1;
    } else if (rowCounts[target] > 1) {
      rowCounts[target] -= 1;
      diff += 1;
    }
    ptr += 1;
  }

  const startAngle = Math.PI - 0.018;
  const endAngle = 0.018;
  const seats = [];
  let minArcSpacing = Infinity;
  for (let row = 0; row < numRows; row++) {
    const r = radii[row];
    const cnt = rowCounts[row];
    const span = startAngle - endAngle;
    const arcSpacing = cnt > 1 ? (span * r) / (cnt - 1) : span * r;
    if (arcSpacing < minArcSpacing) minArcSpacing = arcSpacing;
    for (let j = 0; j < cnt; j++) {
      const t = cnt > 1 ? j / (cnt - 1) : 0.5;
      const angle = startAngle - t * span;
      seats.push({
        x: cx + r * Math.cos(angle),
        y: cy - r * Math.sin(angle),
        angle,
        r,
      });
    }
  }

  // Sort left-to-right by angle descending, then inner-to-outer for crisp radial wedges
  seats.sort((a, b) => (b.angle - a.angle) || (a.r - b.r));

  const seatRadius = Math.max(2.4, Math.min(5.6, Math.min(minArcSpacing, rowStep || minArcSpacing) * 0.41));
  const neighborGraph = buildHemicycleNeighborGraph(seats);
  const layout = { cx, cy, rInner, rOuter, seatRadius, seats, neighborGraph };
  _hemicycleLayoutCache[n] = layout;
  return layout;
}

function buildHemicycleNeighborGraph(seats) {
  const n = seats.length;
  const byR = new Map();
  for (let i = 0; i < n; i++) {
    const rk = Math.round(seats[i].r * 10);
    if (!byR.has(rk)) byR.set(rk, []);
    byR.get(rk).push(i);
  }
  const rKeys = [...byR.keys()].sort((a, b) => a - b);
  const rowLists = rKeys.map((k) => byR.get(k).sort((a, b) => seats[b].angle - seats[a].angle));
  const rowStep = rKeys.length > 1 ? (rKeys[1] - rKeys[0]) / 10 : 14.36;
  const tightAdj = Array.from({ length: n }, () => []);
  const hexAdj = Array.from({ length: n }, () => []);

  const addEdge = (arr, a, b) => {
    if (a === b) return;
    if (!arr[a].includes(b)) arr[a].push(b);
    if (!arr[b].includes(a)) arr[b].push(a);
  };

  for (let r = 0; r < rowLists.length; r++) {
    const cur = rowLists[r];
    for (let c = 0; c + 1 < cur.length; c++) {
      addEdge(tightAdj, cur[c], cur[c + 1]);
      addEdge(hexAdj, cur[c], cur[c + 1]);
    }
    if (r + 1 < rowLists.length) {
      const nxt = rowLists[r + 1];
      for (let c = 0; c < cur.length; c++) {
        const i = cur[c];
        let best1 = -1;
        let d1 = Infinity;
        let best2 = -1;
        let d2 = Infinity;
        for (let nc = 0; nc < nxt.length; nc++) {
          const j = nxt[nc];
          const d = Math.hypot(seats[i].x - seats[j].x, seats[i].y - seats[j].y);
          if (d < d1) {
            d2 = d1;
            best2 = best1;
            d1 = d;
            best1 = j;
          } else if (d < d2) {
            d2 = d;
            best2 = j;
          }
        }
        if (best1 >= 0 && d1 <= rowStep * 1.35) {
          addEdge(tightAdj, i, best1);
          addEdge(hexAdj, i, best1);
        }
        if (best2 >= 0 && d2 <= rowStep * 1.48) {
          addEdge(hexAdj, i, best2);
        }
      }
      for (let nc = 0; nc < nxt.length; nc++) {
        const j = nxt[nc];
        let best1 = -1;
        let d1 = Infinity;
        for (let c = 0; c < cur.length; c++) {
          const i = cur[c];
          const d = Math.hypot(seats[i].x - seats[j].x, seats[i].y - seats[j].y);
          if (d < d1) {
            d1 = d;
            best1 = i;
          }
        }
        if (best1 >= 0 && d1 <= rowStep * 1.35) {
          addEdge(tightAdj, j, best1);
          addEdge(hexAdj, j, best1);
        }
      }
    }
  }
  return { tightAdj, hexAdj, rowStep };
}

function _hcCountComponentsForRun(runSeats, adj) {
  if (runSeats.length <= 1) return runSeats.length;
  const set = new Set(runSeats);
  const seen = new Set();
  let comps = 0;
  const stack = [];
  for (let i = 0; i < runSeats.length; i++) {
    const start = runSeats[i];
    if (seen.has(start)) continue;
    comps += 1;
    seen.add(start);
    stack.push(start);
    while (stack.length > 0) {
      const u = stack.pop();
      const nbs = adj[u];
      for (let j = 0; j < nbs.length; j++) {
        const v = nbs[j];
        if (set.has(v) && !seen.has(v)) {
          seen.add(v);
          stack.push(v);
        }
      }
    }
  }
  return comps;
}

function assignSeatMetaByNeighbors(layout, rawSeatMeta) {
  const seats = layout?.seats;
  if (!Array.isArray(seats) || !Array.isArray(rawSeatMeta) || rawSeatMeta.length === 0) {
    return rawSeatMeta;
  }
  const n = seats.length;
  const graph = layout.neighborGraph || buildHemicycleNeighborGraph(seats);
  const { tightAdj, hexAdj } = graph;

  // Bitişik aynı parti/koalisyon dilimlerini grupla (orijinal soldan sağa sıra korunur)
  const runs = [];
  const totalToAssign = Math.min(n, rawSeatMeta.length);
  for (let i = 0; i < totalToAssign; i++) {
    const m = rawSeatMeta[i];
    const key = m ? `${m.id}|${m.coalSlot ?? -1}|${m.inCoalSeat ? 1 : 0}` : '__empty__';
    const last = runs[runs.length - 1];
    if (last && last.key === key) {
      last.items.push(m);
    } else {
      runs.push({ key, items: [m] });
    }
  }
  if (runs.length <= 1) return rawSeatMeta;

  const assigned = new Int32Array(n).fill(-1);
  const freeDeg = new Int32Array(n);
  for (let i = 0; i < n; i++) freeDeg[i] = tightAdj[i].length;

  const isTightNb = new Uint8Array(n);
  const runSeatsList = runs.map(() => []);
  const out = new Array(n).fill(null);
  let firstFree = 0;

  const placeSeat = (idx, rIdx, item, tightFrontier, hexFrontier) => {
    assigned[idx] = rIdx;
    out[idx] = item;
    runSeatsList[rIdx].push(idx);
    tightFrontier.delete(idx);
    hexFrontier.delete(idx);
    const tList = tightAdj[idx];
    for (let k = 0; k < tList.length; k++) {
      const nb = tList[k];
      freeDeg[nb] -= 1;
      if (assigned[nb] === -1) {
        isTightNb[nb] = 1;
        tightFrontier.add(nb);
      }
    }
    const hList = hexAdj[idx];
    for (let k = 0; k < hList.length; k++) {
      const nb = hList[k];
      if (assigned[nb] === -1) {
        hexFrontier.add(nb);
      }
    }
    while (firstFree < n && assigned[firstFree] !== -1) firstFree += 1;
  };

  const minInFrontier = (frontier) => {
    let best = n;
    for (const idx of frontier) {
      if (idx < best) best = idx;
    }
    return best < n ? best : -1;
  };

  for (let rIdx = 0; rIdx < runs.length; rIdx++) {
    const run = runs[rIdx];
    const count = run.items.length;
    if (count <= 0) continue;
    const tightFrontier = new Set();
    const hexFrontier = new Set();

    // İlk nokta: orijinal sıralamadaki ilk boş konum (veya kapanmış tekil cep varsa o)
    let seed = firstFree;
    for (let i = firstFree; i < n; i++) {
      if (assigned[i] === -1 && freeDeg[i] === 0) {
        seed = i;
        break;
      }
    }
    if (seed >= n || assigned[seed] !== -1) break;
    placeSeat(seed, rIdx, run.items[0], tightFrontier, hexFrontier);

    // Orijinal nokta koyma sıralamasında imleç
    let cursor = seed + 1;

    while (runSeatsList[rIdx].length < count) {
      while (cursor < n && assigned[cursor] !== -1) cursor += 1;

      // Optimizasyon: Etrafı tamamen kapanmış (1'li ada bırakacak) bir komşu cep varsa hemen doldur
      let pick = -1;
      if (tightFrontier.size > 0) {
        let trappedIdx = n;
        for (const cand of tightFrontier) {
          if (freeDeg[cand] === 0 && cand < trappedIdx) trappedIdx = cand;
        }
        if (trappedIdx < n) {
          pick = trappedIdx;
        }
      }

      if (pick === -1) {
        if (cursor < n && isTightNb[cursor]) {
          // Orijinal sıradaki sonraki nokta komşuysa doğrudan yerleştir ve ileri devam et
          pick = cursor;
          placeSeat(pick, rIdx, run.items[runSeatsList[rIdx].length], tightFrontier, hexFrontier);
          cursor = pick + 1;
          continue;
        }
        // Komşu değilse: orijinal sıralamada en başta bulunan boş komşuya koy, sonra imleci en başa döndür
        const earliestTight = minInFrontier(tightFrontier);
        if (earliestTight !== -1) {
          pick = earliestTight;
        } else {
          // Yedek 1: en baştaki çapraz komşu
          const earliestHex = minInFrontier(hexFrontier);
          if (earliestHex !== -1) {
            pick = earliestHex;
          } else {
            // Yedek 2: tamamen sıkışmışsa orijinal sıradaki ilk boş nokta
            pick = cursor < n ? cursor : firstFree;
          }
        }
      }

      if (pick < 0 || pick >= n || assigned[pick] !== -1) break;
      placeSeat(pick, rIdx, run.items[runSeatsList[rIdx].length], tightFrontier, hexFrontier);
      // Orijinal nokta koyma sıralamasının en başına (ilk boş konuma) dön
      cursor = firstFree;
    }

    const placed = runSeatsList[rIdx];
    for (let k = 0; k < placed.length; k++) {
      const tList = tightAdj[placed[k]];
      for (let j = 0; j < tList.length; j++) isTightNb[tList[j]] = 0;
    }
  }

  // Optimizasyon: Sadece bölünme kalmışsa (ör. sağ kenar köşesi), bitişik partiyle tek nokta takasıyla birleştir
  const getRunComps = (rIdx) => _hcCountComponentsForRun(runSeatsList[rIdx], tightAdj);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const curList = runSeatsList[rIdx];
      if (curList.length <= 1) continue;
      let curComps = getRunComps(rIdx);
      if (curComps <= 1) continue;

      const curSet = new Set(curList);
      // Her bağlantısız bileşendeki adayları dene
      let repaired = false;
      for (let ai = 0; ai < curList.length && !repaired; ai++) {
        const seatA = curList[ai];
        const aNbs = tightAdj[seatA];
        for (let ni = 0; ni < aNbs.length && !repaired; ni++) {
          const seatB = aNbs[ni];
          const donorIdx = assigned[seatB];
          if (donorIdx < 0 || donorIdx === rIdx) continue;
          // Yalnızca komşu sıradaki partilerle/aynı koalisyon dilimiyle takas et (makro sırayı bozma)
          if (Math.abs(donorIdx - rIdx) > 1) continue;
          const itemA = out[seatA];
          const itemB = out[seatB];
          if ((itemA?.coalSlot ?? -1) !== (itemB?.coalSlot ?? -1)) continue;
          const donorList = runSeatsList[donorIdx];
          const donorBefore = getRunComps(donorIdx);

          // seatB'yi rIdx'e, seatA'yı donorIdx'e vermek yerine:
          // rIdx'in diğer bileşenindeki seatC ile donor'daki seatB'yi takas et
          for (let ci = 0; ci < curList.length && !repaired; ci++) {
            const seatC = curList[ci];
            if (seatC === seatA) continue;
            // seatC, seatB ile komşu değilse ama donor'daki bir noktaya komşuysa takas et
            const touchesDonor = tightAdj[seatC].some((nb) => assigned[nb] === donorIdx);
            if (!touchesDonor) continue;

            const nextCur = curList.map((x) => (x === seatC ? seatB : x));
            const nextDonor = donorList.map((x) => (x === seatB ? seatC : x));
            const cAfter = _hcCountComponentsForRun(nextCur, tightAdj);
            const dAfter = _hcCountComponentsForRun(nextDonor, tightAdj);
            if (cAfter < curComps && dAfter <= donorBefore && curSet.size === nextCur.length) {
              // Takası uygula
              runSeatsList[rIdx] = nextCur;
              runSeatsList[donorIdx] = nextDonor;
              assigned[seatB] = rIdx;
              assigned[seatC] = donorIdx;
              out[seatB] = itemA;
              out[seatC] = itemB;
              curComps = cAfter;
              repaired = true;
              improved = true;
            }
          }
        }
      }
    }
    if (!improved) break;
  }

  return out;
}

function _diagHexRgba(hex, alpha) {
  const raw = String(hex || '#64748b').replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(100,116,139,${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * İttifaktan tamamen bağımsız ham parti sırasını döndürür.
 * Sol paneldeki Diyagram Sıralaması ayarı bu bağımsız listeyi düzenler;
 * böylece ittifaklar değiştirilse veya kaldırılsa bile kullanıcının parti sırası bozulmaz.
 */
function getIndependentDiagramPartyOrder(sim) {
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  const allList = Array.isArray(PARTIES) ? PARTIES : [];
  const allIds = allList.map((p) => p.id);
  const allSet = new Set(allIds);
  const effSeatsTotal = sim ? getEffectiveSeatsTotal(sim) : null;
  const activeCheck = (pid) => (typeof isPartyActive === 'function' ? isPartyActive(pid) : true);

  const defaultOrderRaw = [...allIds].sort((a, b) => {
    if (effSeatsTotal) {
      const diff = (effSeatsTotal[b] || 0) - (effSeatsTotal[a] || 0);
      if (diff !== 0) return diff;
    }
    const aActive = activeCheck(a) ? 0 : 1;
    const bActive = activeCheck(b) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const pa = allList.findIndex((p) => p.id === a);
    const pb = allList.findIndex((p) => p.id === b);
    return pa - pb;
  });
  const natJlP2M = sim && typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
  const defaultOrder = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(defaultOrderRaw, natJlP2M, {
        getId: (pid) => pid,
        getSeats: (pid) => (effSeatsTotal ? effSeatsTotal[pid] || 0 : 0),
        getVal: (pid) => (sim?.weightedNational?.[pid] || 0),
        isDiger: (pid) => pid === 'diger' || pid === 'solo_diger',
      })
    : defaultOrderRaw;

  if (state.parliamentDiagramOrderMode !== 'custom') {
    return defaultOrder;
  }

  const saved = Array.isArray(state.parliamentDiagramPartyOrder) ? state.parliamentDiagramPartyOrder : [];
  const seen = new Set();
  const ordered = [];
  for (const pid of saved) {
    if (allSet.has(pid) && !seen.has(pid)) {
      seen.add(pid);
      ordered.push(pid);
    }
  }
  for (const pid of defaultOrder) {
    if (!seen.has(pid)) {
      seen.add(pid);
      ordered.push(pid);
    }
  }
  return ordered;
}

/**
 * Diyagramda (pratikte) kullanılan ittifak bloklarını üretir.
 * - Aynı ittifaktaki partiler daima yan yana tek blok olarak dizilir.
 * - Her ittifak bloğunun konumu, en büyük üye partisinin (★) sırasına göre belirlenir.
 * - Özel Sıra modunda ittifak içi göreli sıra ve blok konumu kullanıcının ittifaktan bağımsız sırasından alınır.
 */
function orderDiagramMembersWithJlClusters(memberIds, partnerToMain, rankMap, tieRankMap) {
  if (!Array.isArray(memberIds) || memberIds.length <= 1) return Array.isArray(memberIds) ? memberIds.slice() : [];
  if (!partnerToMain || typeof partnerToMain !== 'object' || Object.keys(partnerToMain).length === 0) {
    return memberIds.slice().sort((x, y) => ((rankMap[x] ?? 999) - (rankMap[y] ?? 999)) || ((tieRankMap[x] ?? 999) - (tieRankMap[y] ?? 999)));
  }
  const memberSet = new Set(memberIds);
  const clusters = new Map();
  for (const pid of memberIds) {
    let root = pid;
    if (!isDigerAnyId(pid)) {
      let cur = partnerToMain[pid];
      const visited = new Set([pid]);
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        if (memberSet.has(cur) && !isDigerAnyId(cur)) root = cur;
        cur = partnerToMain[cur];
      }
    }
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(pid);
  }
  const cmp = (x, y) => ((rankMap[x] ?? 999) - (rankMap[y] ?? 999)) || ((tieRankMap[x] ?? 999) - (tieRankMap[y] ?? 999));
  const grouped = [];
  for (const [root, mems] of clusters.entries()) {
    mems.sort(cmp);
    grouped.push({ root, mems });
  }
  grouped.sort((a, b) => cmp(a.root, b.root));
  return grouped.flatMap((g) => g.mems);
}

function getDiagramAllianceBlocks(sim) {
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  const allList = Array.isArray(PARTIES) ? PARTIES : [];
  const allIds = allList.map((p) => p.id);
  const allSet = new Set(allIds);
  const effSeatsTotal = sim ? getEffectiveSeatsTotal(sim) : null;
  const activeCheck = (pid) => (typeof isPartyActive === 'function' ? isPartyActive(pid) : true);
  const isCustom = state.parliamentDiagramOrderMode === 'custom';

  const baseOrderRaw = [...allIds].sort((a, b) => {
    if (effSeatsTotal) {
      const diff = (effSeatsTotal[b] || 0) - (effSeatsTotal[a] || 0);
      if (diff !== 0) return diff;
    }
    const aActive = activeCheck(a) ? 0 : 1;
    const bActive = activeCheck(b) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const pa = allList.findIndex((p) => p.id === a);
    const pb = allList.findIndex((p) => p.id === b);
    return pa - pb;
  });
  const natJlP2MBlk = sim && typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
  const baseOrder = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(baseOrderRaw, natJlP2MBlk, {
        getId: (pid) => pid,
        getSeats: (pid) => (effSeatsTotal ? effSeatsTotal[pid] || 0 : 0),
        getVal: (pid) => (sim?.weightedNational?.[pid] || 0),
        isDiger: (pid) => pid === 'diger' || pid === 'solo_diger',
      })
    : baseOrderRaw;
  const baseRank = {};
  baseOrder.forEach((pid, i) => { baseRank[pid] = i; });

  const rawOrder = getIndependentDiagramPartyOrder(sim);
  const rawRank = {};
  rawOrder.forEach((pid, i) => { rawRank[pid] = i; });
  const effRank = isCustom ? rawRank : baseRank;

  const alliances = Array.isArray(state.alliances) ? state.alliances : [];
  const allianceByParty = {};
  const allianceBlockByParty = {};
  const blocks = [];

  for (const a of alliances) {
    if (!a || !a.id) continue;
    const mems = [];
    const seenMem = new Set();
    for (const mid of a.members || []) {
      if (allSet.has(mid) && !seenMem.has(mid) && !allianceByParty[mid]) {
        seenMem.add(mid);
        allianceByParty[mid] = a;
        mems.push(mid);
      }
    }
    if (mems.length === 0) continue;
    mems.sort((x, y) => (baseRank[x] ?? 999) - (baseRank[y] ?? 999));
    const anchorId = mems[0];
    const blk = {
      key: `a:${a.id}`,
      alliance: a,
      members: mems,
      anchorId,
      anchorSeats: effSeatsTotal ? (effSeatsTotal[anchorId] || 0) : 0,
      totalSeats: effSeatsTotal ? mems.reduce((sum, m) => sum + (effSeatsTotal[m] || 0), 0) : 0,
      sortKey: isCustom ? (rawRank[anchorId] ?? 999) : (baseRank[anchorId] ?? 999),
    };
    for (const mid of mems) allianceBlockByParty[mid] = blk;
    blocks.push(blk);
  }

  // İttifak üyesi olmasa da ortak liste ortaklarını ana partilerinin ittifak bloğuna dahil et
  for (const pid of baseOrder) {
    if (allianceByParty[pid] || isDigerAnyId(pid)) continue;
    const rootMain = typeof resolveJointListRootMainId === 'function'
      ? resolveJointListRootMainId(pid, natJlP2MBlk)
      : (natJlP2MBlk[pid] || null);
    if (rootMain && allianceBlockByParty[rootMain]) {
      const targetBlk = allianceBlockByParty[rootMain];
      if (!targetBlk.members.includes(pid)) {
        targetBlk.members.push(pid);
        targetBlk.totalSeats += effSeatsTotal ? (effSeatsTotal[pid] || 0) : 0;
        allianceByParty[pid] = targetBlk.alliance;
        allianceBlockByParty[pid] = targetBlk;
      }
    }
  }

  // Her ittifak bloğu içinde ortak liste kümelerini ana partilerinin konumuna ve göreli sıralarına göre diz
  for (const blk of blocks) {
    blk.members = orderDiagramMembersWithJlClusters(blk.members, natJlP2MBlk, effRank, baseRank);
  }

  // İttifak dışı partilerde de ortak liste ortaklarını ana partileriyle tek küme olarak grupla
  const nonAllIds = baseOrder.filter((pid) => !allianceByParty[pid]);
  const nonAllSet = new Set(nonAllIds);
  const nonAllClusters = new Map();
  for (const pid of nonAllIds) {
    let root = pid;
    if (!isDigerAnyId(pid)) {
      let cur = natJlP2MBlk[pid];
      const visited = new Set([pid]);
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        if (nonAllSet.has(cur) && !isDigerAnyId(cur)) root = cur;
        cur = natJlP2MBlk[cur];
      }
    }
    if (!nonAllClusters.has(root)) nonAllClusters.set(root, []);
    nonAllClusters.get(root).push(pid);
  }

  for (const [root, clusterMems] of nonAllClusters.entries()) {
    const orderedCluster = clusterMems.slice().sort(
      (x, y) => ((effRank[x] ?? 999) - (effRank[y] ?? 999)) || ((baseRank[x] ?? 999) - (baseRank[y] ?? 999))
    );
    blocks.push({
      key: `p:${root}`,
      alliance: null,
      members: orderedCluster,
      anchorId: root,
      anchorSeats: effSeatsTotal ? (effSeatsTotal[root] || 0) : 0,
      totalSeats: effSeatsTotal ? orderedCluster.reduce((sum, m) => sum + (effSeatsTotal[m] || 0), 0) : 0,
      sortKey: isCustom ? (rawRank[root] ?? 999) : (baseRank[root] ?? 999),
    });
  }

  blocks.sort((a, b) => (a.sortKey - b.sortKey) || ((baseRank[a.anchorId] ?? 999) - (baseRank[b.anchorId] ?? 999)));
  return blocks;
}

function getResolvedDiagramPartyOrder(sim) {
  return getDiagramAllianceBlocks(sim).flatMap((b) => b.members);
}

/**
 * Koalisyon gruplarının diyagramda sol/sağ kanat sıralamasını ittifak bloklarıyla aynı prosedüre göre belirler.
 * - Her grubun konumu, en büyük üye partisinin (★) sırasına göre belirlenir.
 * - Otomatik modda koltuk sayısına göre (baseRank), Özel Sıra modunda kullanıcının soldan sağa sırasına göre (rawRank) sıralanır.
 * - Tamamen koltuksuz/boş gruplar, koltuklu grupların önüne geçmez.
 */
function getDiagramCoalitionOrder(sim, coalGroups) {
  const safeGroups = Array.isArray(coalGroups) ? coalGroups.filter(Boolean) : [];
  if (safeGroups.length === 0) {
    return { orderedGroups: [], leftGroup: null, rightGroup: null, metaByParty: {} };
  }
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  const allList = Array.isArray(PARTIES) ? PARTIES : [];
  const allIds = allList.map((p) => p.id);
  const allSet = new Set(allIds);
  const effSeatsTotal = sim ? getEffectiveSeatsTotal(sim) : null;
  const activeCheck = (pid) => (typeof isPartyActive === 'function' ? isPartyActive(pid) : true);

  const baseOrder = [...allIds].sort((a, b) => {
    if (effSeatsTotal) {
      const diff = (effSeatsTotal[b] || 0) - (effSeatsTotal[a] || 0);
      if (diff !== 0) return diff;
    }
    const aActive = activeCheck(a) ? 0 : 1;
    const bActive = activeCheck(b) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const pa = allList.findIndex((p) => p.id === a);
    const pb = allList.findIndex((p) => p.id === b);
    return pa - pb;
  });
  const baseRank = {};
  baseOrder.forEach((pid, i) => { baseRank[pid] = i; });

  const rawOrder = getIndependentDiagramPartyOrder(sim);
  const rawRank = {};
  rawOrder.forEach((pid, i) => { rawRank[pid] = i; });
  const isCustom = state.parliamentDiagramOrderMode === 'custom';

  const ranked = safeGroups.map((grp) => {
    const validIds = (Array.isArray(grp.selectedIds) ? grp.selectedIds : []).filter((id) => allSet.has(id));
    const seatedIds = effSeatsTotal ? validIds.filter((id) => (effSeatsTotal[id] || 0) > 0) : validIds;
    const pool = seatedIds.length > 0 ? seatedIds : validIds;
    pool.sort((x, y) => (baseRank[x] ?? 999) - (baseRank[y] ?? 999));
    const anchorId = pool[0] || null;
    const sortKey = anchorId === null
      ? 99999
      : (isCustom ? (rawRank[anchorId] ?? 999) : (baseRank[anchorId] ?? 999));
    return {
      grp,
      anchorId,
      hasSeats: grp.sumSeats > 0 ? 0 : 1,
      sortKey,
      anchorBaseRank: anchorId === null ? 99999 : (baseRank[anchorId] ?? 999),
      slot: grp.slot ?? 0,
    };
  });

  ranked.sort((a, b) =>
    (a.hasSeats - b.hasSeats) ||
    (a.sortKey - b.sortKey) ||
    (a.anchorBaseRank - b.anchorBaseRank) ||
    (a.slot - b.slot)
  );

  const orderedGroups = ranked.map((r) => r.grp);
  const leftId = orderedGroups[0] ? orderedGroups[0].id : null;
  const metaByParty = {};
  for (const r of ranked) {
    const validIds = (Array.isArray(r.grp.selectedIds) ? r.grp.selectedIds : []).filter((id) => allSet.has(id));
    for (const mid of validIds) {
      metaByParty[mid] = {
        group: r.grp,
        isAnchor: mid === r.anchorId,
        memberCount: validIds.length,
        side: orderedGroups.length >= 2 ? (r.grp.id === leftId ? 'left' : 'right') : 'left',
      };
    }
  }

  return {
    orderedGroups,
    leftGroup: orderedGroups[0] || null,
    rightGroup: orderedGroups[1] || null,
    metaByParty,
  };
}

function renderDiagramOrderSidebar(sim) {
  if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
  const listEl = document.getElementById('diagramOrderListContainer');
  const pillEl = document.getElementById('diagramOrderSummaryPill');
  const isCustom = state.parliamentDiagramOrderMode === 'custom';

  if (pillEl) {
    pillEl.textContent = isCustom ? 'Özel' : 'Otomatik';
    pillEl.className = isCustom
      ? 'px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold shrink-0'
      : 'px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/90 text-[10px] font-bold shrink-0';
  }

  document.querySelectorAll('.diagram-order-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-diagram-order-mode') === (isCustom ? 'custom' : 'seats');
    btn.className = active
      ? 'diagram-order-mode-btn px-2 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition text-center'
      : 'diagram-order-mode-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition text-center';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  if (!state.sidebarDrawersOpen?.diagramOrder) return;
  if (!listEl) return;
  const effSeatsTotal = sim ? getEffectiveSeatsTotal(sim) : {};
  const independentIds = getIndependentDiagramPartyOrder(sim);
  const blocks = getDiagramAllianceBlocks(sim);
  const natJlP2MSidebar = sim && typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
  const metaByParty = {};
  for (const b of blocks) {
    if (!b.alliance) continue;
    const realMembers = Array.isArray(b.alliance.members) ? b.alliance.members : [];
    for (const mid of b.members) {
      if (!realMembers.includes(mid)) continue;
      metaByParty[mid] = {
        alliance: b.alliance,
        isAnchor: realMembers.length >= 2 && mid === b.anchorId,
        memberCount: realMembers.length,
      };
    }
  }

  const hasStoredCoalForSidebar =
    Boolean(sim) && (
      (Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.length >= 2 && state.simCoalitionGroups.some((g) => Array.isArray(g.partyIds) && g.partyIds.length > 0))
    );
  const coalSidebarData = hasStoredCoalForSidebar && typeof getSimCoalitionGroupsData === 'function'
    ? getSimCoalitionGroupsData(sim, false)
    : null;
  const coalSidebarOrder = coalSidebarData && coalSidebarData.groups.length === 2 && coalSidebarData.hasAnySelection
    ? getDiagramCoalitionOrder(sim, coalSidebarData.groups)
    : null;
  const coalMetaByParty = coalSidebarOrder ? coalSidebarOrder.metaByParty : {};

  const rowsHtml = independentIds
    .map((pid, idx) => {
      const p = PARTY_MAP[pid];
      if (!p) return '';
      const seats = effSeatsTotal[pid] || 0;
      const isActive = typeof isPartyActive === 'function' ? isPartyActive(pid) : true;
      const isCustomPartyFlag = Boolean(p.isCustom);
      const allMeta = metaByParty[pid] || null;
      const cMeta = coalMetaByParty[pid] || null;
      const isFirst = idx === 0;
      const isLast = idx === independentIds.length - 1;
      const statusBadge = isCustomPartyFlag
        ? '<span class="px-1 py-px rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[8.5px] font-extrabold shrink-0 leading-tight">Yeni</span>'
        : !isActive
          ? '<span class="px-1 py-px rounded bg-slate-100 text-slate-500 border border-slate-200/80 text-[8.5px] font-bold shrink-0 leading-tight">Pasif</span>'
          : '';
      const jlMainId = natJlP2MSidebar[pid] || null;
      const jlBadge = jlMainId
        ? `<span class="px-1 py-px rounded bg-fuchsia-50 text-fuchsia-800 border border-fuchsia-200/90 text-[8.5px] font-bold shrink-0 leading-tight" title="Ortak liste ortağı (${escapeHtml(PARTY_MAP[jlMainId]?.short || jlMainId)}) — diyagramda ana partisinin konumuna göre sağ/soluna yerleşir">OL</span>`
        : '';
      const allianceBadge = allMeta
        ? `<span class="inline-flex items-center gap-0.5 px-1 py-px rounded text-[8.5px] font-bold shrink-0 leading-tight border max-w-[78px]" style="background:${_diagHexRgba(allMeta.alliance.color, 0.10)}; border-color:${_diagHexRgba(allMeta.alliance.color, 0.35)}; color:#334155;" title="${escapeHtml(allMeta.alliance.name || allMeta.alliance.id)}${allMeta.isAnchor ? ' · En büyük üye (★), ittifakın diyagram sırasını belirler' : ' · Diyagramda en büyük üyesinin yanına yerleşir'}"><span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${escapeHtml(allMeta.alliance.color || '#64748b')}"></span><span class="truncate">${escapeHtml(allMeta.alliance.name || allMeta.alliance.id)}</span>${allMeta.isAnchor ? '<span class="text-emerald-700 shrink-0">★</span>' : ''}</span>`
        : '';
      const coalSideLabel = cMeta ? (cMeta.side === 'left' ? 'Sol' : 'Sağ') : '';
      const coalBadge = cMeta
        ? `<span class="inline-flex items-center gap-0.5 px-1 py-px rounded text-[8.5px] font-bold shrink-0 leading-tight border max-w-[66px]" style="background:${_diagHexRgba(cMeta.group.accent, 0.10)}; border-color:${_diagHexRgba(cMeta.group.accent, 0.4)}; color:#1e293b;" title="${escapeHtml(cMeta.group.name)} (${coalSideLabel} kanat)${cMeta.isAnchor ? ' · En büyük üye (★), grubun sağ/sol kanadını belirler' : ' · Diyagramda en büyük üyesinin bulunduğu kanada yerleşir'}"><span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${escapeHtml(cMeta.group.accent)}"></span><span class="truncate">${escapeHtml(cMeta.group.name)}</span>${cMeta.isAnchor ? '<span class="text-amber-600 shrink-0">★</span>' : ''}</span>`
        : '';
      const borderLeftStyle = allMeta
        ? `border-left: 3px solid ${escapeHtml(allMeta.alliance.color || '#64748b')};`
        : '';
      return `
        <div
          class="diagram-order-row flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg ${!isActive ? 'bg-slate-50/90 border-dashed border-slate-300/85' : 'bg-white border-slate-200/90'} border text-[11px] transition ${seats > 0 ? '' : !isActive ? 'opacity-60' : 'opacity-75'}"
          style="${borderLeftStyle}"
          draggable="true"
          data-diag-party-id="${escapeHtml(pid)}"
          title="${escapeHtml(p.name || p.short || pid)}${allMeta ? ` · ${escapeHtml(allMeta.alliance.name || allMeta.alliance.id)}` : ''}${cMeta ? ` · ${escapeHtml(cMeta.group.name)} (${coalSideLabel})` : ''}"
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-slate-400 cursor-grab select-none text-[11px] leading-none" title="Sürükleyerek sırala">⋮⋮</span>
            <span class="text-[9.5px] font-bold text-slate-400 w-3.5 text-right tabular-nums">${idx + 1}.</span>
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
            <span class="font-bold ${!isActive ? 'text-slate-600' : 'text-slate-800'} truncate">${escapeHtml(p.short)}</span>
            ${statusBadge}
            ${jlBadge}
            ${allianceBadge}
            ${coalBadge}
          </div>
          <div class="flex items-center gap-1 shrink-0 tabular-nums">
            <span class="text-[10px] font-semibold ${seats > 0 ? 'text-slate-600' : 'text-slate-400'} mr-0.5">${seats} MV</span>
            <button type="button" data-diag-move="up" data-diag-party-id="${escapeHtml(pid)}" ${isFirst ? 'disabled' : ''} class="w-5 h-5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-200/80 text-slate-700 text-[10px] font-bold flex items-center justify-center transition ${isFirst ? 'opacity-30 cursor-not-allowed' : ''}" title="Sola al">↑</button>
            <button type="button" data-diag-move="down" data-diag-party-id="${escapeHtml(pid)}" ${isLast ? 'disabled' : ''} class="w-5 h-5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-200/80 text-slate-700 text-[10px] font-bold flex items-center justify-center transition ${isLast ? 'opacity-30 cursor-not-allowed' : ''}" title="Sağa al">↓</button>
          </div>
        </div>
      `;
    })
    .join('');

  const multiAllBlocks = blocks.filter((b) => b.members.length >= 2);
  let previewHtml = '';
  if (multiAllBlocks.length > 0) {
    const shownBlocks = blocks.filter((b) => b.totalSeats > 0 || (b.members.some((m) => (effSeatsTotal[m] || 0) > 0)));
    const sourceBlocks = shownBlocks.length > 0 ? shownBlocks : blocks.slice(0, 8);
    const hasSoloJl = multiAllBlocks.some((b) => !b.alliance);
    const chips = sourceBlocks.map((b) => {
      if (b.members.length >= 2) {
        const inner = b.members
          .filter((m) => shownBlocks.length === 0 || (effSeatsTotal[m] || 0) > 0)
          .map((m) => escapeHtml(PARTY_MAP[m]?.short || m))
          .join('+');
        if (!inner) return '';
        if (b.alliance) {
          return `<span class="inline-flex items-center px-1 py-px rounded text-[8.5px] font-bold border" style="background:${_diagHexRgba(b.alliance.color, 0.11)}; border-color:${_diagHexRgba(b.alliance.color, 0.35)}; color:#1e293b;" title="${escapeHtml(b.alliance.name || b.alliance.id)}">${inner}</span>`;
        }
        return `<span class="inline-flex items-center px-1 py-px rounded text-[8.5px] font-bold border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900" title="Ortak liste">${inner}</span>`;
      }
      const m = b.members[0];
      return `<span class="text-[8.5px] font-semibold text-slate-600">${escapeHtml(PARTY_MAP[m]?.short || m)}</span>`;
    }).filter(Boolean).join('<span class="text-slate-300 text-[8.5px]">›</span>');
    if (chips) {
      previewHtml = `
        <div class="mt-2 pt-2 border-t border-slate-200/75 px-1">
          <div class="text-[8.5px] font-bold text-slate-500 uppercase tracking-wide mb-1">${hasSoloJl ? 'Diyagramda (ittifak / ortak liste)' : 'Diyagramda (ittifaka göre)'}</div>
          <div class="flex flex-wrap items-center gap-1 leading-tight">${chips}</div>
        </div>
      `;
    }
  }
  if (coalSidebarOrder && coalSidebarOrder.leftGroup && coalSidebarOrder.rightGroup) {
    const lg = coalSidebarOrder.leftGroup;
    const rg = coalSidebarOrder.rightGroup;
    previewHtml += `
      <div class="mt-2 pt-2 border-t border-slate-200/75 px-1">
        <div class="text-[8.5px] font-bold text-slate-500 uppercase tracking-wide mb-1">Koalisyon kanatları (★ sırasına göre)</div>
        <div class="flex flex-wrap items-center gap-1 leading-tight text-[8.5px] font-bold">
          <span class="inline-flex items-center gap-1 px-1.5 py-px rounded border" style="background:${_diagHexRgba(lg.accent, 0.10)}; border-color:${_diagHexRgba(lg.accent, 0.4)}; color:#1e293b;">Sol: ${escapeHtml(lg.name)} (${lg.sumSeats})</span>
          <span class="text-slate-300">›</span>
          <span class="text-slate-500 font-semibold">Tarafsız</span>
          <span class="text-slate-300">›</span>
          <span class="inline-flex items-center gap-1 px-1.5 py-px rounded border" style="background:${_diagHexRgba(rg.accent, 0.10)}; border-color:${_diagHexRgba(rg.accent, 0.4)}; color:#1e293b;">Sağ: ${escapeHtml(rg.name)} (${rg.sumSeats})</span>
        </div>
      </div>
    `;
  }

  listEl.innerHTML = rowsHtml + previewHtml;
}

const COAL_GROUP_MAX = 2;
const COAL_GROUP_THEMES = [
  { id: 'g1', defaultName: 'Grup 1', accent: '#4f46e5', darkBg: '#312e81', darkBorder: '#4338ca' },
  { id: 'g2', defaultName: 'Grup 2', accent: '#e11d48', darkBg: '#881337', darkBorder: '#9f1239' },
];
const COAL_GROUP_PALETTE = [
  { hex: '#4f46e5', label: 'İndigo' },
  { hex: '#e11d48', label: 'Kırmızı' },
  { hex: '#0284c7', label: 'Mavi' },
  { hex: '#059669', label: 'Zümrüt' },
  { hex: '#d97706', label: 'Kehribar' },
  { hex: '#7c3aed', label: 'Mor' },
  { hex: '#0f766e', label: 'Petrol' },
  { hex: '#334155', label: 'Füme' },
];

function sanitizeCoalGroupColor(color, fallback) {
  const s = String(color || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function coalHexToRgba(hex, alpha) {
  const safe = sanitizeCoalGroupColor(hex, '#4f46e5');
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function coalDarkenHex(hex, factor = 0.62) {
  const safe = sanitizeCoalGroupColor(hex, '#4f46e5');
  const r = Math.max(0, Math.round(parseInt(safe.slice(1, 3), 16) * factor));
  const g = Math.max(0, Math.round(parseInt(safe.slice(3, 5), 16) * factor));
  const b = Math.max(0, Math.round(parseInt(safe.slice(5, 7), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function coalLightenHex(hex, amount = 0.22) {
  const safe = sanitizeCoalGroupColor(hex, '#4f46e5');
  const t = Math.max(0, Math.min(1, amount));
  const r = Math.min(255, Math.round(parseInt(safe.slice(1, 3), 16) + (255 - parseInt(safe.slice(1, 3), 16)) * t));
  const g = Math.min(255, Math.round(parseInt(safe.slice(3, 5), 16) + (255 - parseInt(safe.slice(3, 5), 16)) * t));
  const b = Math.min(255, Math.round(parseInt(safe.slice(5, 7), 16) + (255 - parseInt(safe.slice(5, 7), 16)) * t));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function getCoalitionGroupTheme(slot) {
  return COAL_GROUP_THEMES[slot === 1 ? 1 : 0];
}

function buildCoalitionItems(safeSim) {
  const natVotes = safeSim.seatWeightedNational || safeSim.weightedNational || {};
  const seatsTotal = getEffectiveSeatsTotal(safeSim);
  const baseSeats = state.baseSeats || {};
  const activeCheck = (pid) => (typeof isPartyActive === 'function' ? isPartyActive(pid) : true);
  const items = PARTIES
    .map((p) => {
      const seats = seatsTotal[p.id] || 0;
      const pct = Number(natVotes[p.id] || 0);
      const bSeats = baseSeats[p.id] || 0;
      return {
        id: p.id,
        name: p.short,
        fullName: p.name,
        color: p.color || '#64748b',
        seats,
        pct,
        baseSeats: bSeats,
        seatDelta: seats - bSeats,
        isActive: activeCheck(p.id),
      };
    })
    .filter((it) => it.seats > 0 || (it.isActive && it.id !== 'diger'))
    .sort((a, b) => b.seats - a.seats || b.pct - a.pct || a.name.localeCompare(b.name, 'tr'));
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  return { items, byId };
}

function buildCoalitionGroupSummary(group, slot, items, byId) {
  const theme = getCoalitionGroupTheme(slot);
  const seen = new Set();
  const cleanIds = [];
  for (const id of group.partyIds || []) {
    if (!seen.has(id) && byId[id]) {
      seen.add(id);
      cleanIds.push(id);
    }
  }
  const selSet = new Set(cleanIds);
  const selected = items.filter((it) => selSet.has(it.id));
  let sumSeats = 0;
  let sumBaseSeats = 0;
  let sumPct = 0;
  for (const it of selected) {
    sumSeats += it.seats;
    sumBaseSeats += it.baseSeats;
    sumPct += it.pct;
  }
  return {
    id: group.id || theme.id,
    name: String(group.name || '').trim() || theme.defaultName,
    accent: sanitizeCoalGroupColor(group.accent, theme.accent),
    slot,
    selectedIds: cleanIds,
    selSet,
    selected,
    sumSeats,
    sumBaseSeats,
    seatDelta: sumSeats - sumBaseSeats,
    sumPct,
  };
}

/**
 * Aktif ittifaklardan parti -> ittifak grubu eşlemesini üretir.
 * Aynı ittifaktaki tüm geçerli partiler tek bir bölünmez birim kabul edilir.
 */
function getCoalitionAllianceUnitMap(validById = null) {
  const alliances = Array.isArray(state.alliances) ? state.alliances : [];
  const byParty = {};
  const claimed = new Set();
  for (const a of alliances) {
    if (!a || !a.id) continue;
    const members = [];
    const seen = new Set();
    for (const mid of Array.isArray(a.members) ? a.members : []) {
      if (!mid || seen.has(mid) || claimed.has(mid)) continue;
      if (validById && !validById[mid]) continue;
      seen.add(mid);
      claimed.add(mid);
      members.push(mid);
    }
    if (members.length < 2) continue;
    const unit = {
      id: a.id,
      name: String(a.name || a.id).trim(),
      color: a.color || '#64748b',
      members,
    };
    for (const mid of members) {
      byParty[mid] = unit;
    }
  }
  return byParty;
}

function expandCoalitionIdsByAlliance(partyIds, validById = null, unitMap = null) {
  const map = unitMap || getCoalitionAllianceUnitMap(validById);
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(partyIds) ? partyIds : []) {
    if (!id || (validById && !validById[id])) continue;
    const unit = map[id];
    const groupIds = unit ? unit.members : [id];
    for (const gid of groupIds) {
      if (validById && !validById[gid]) continue;
      if (!seen.has(gid)) {
        seen.add(gid);
        out.push(gid);
      }
    }
  }
  return out;
}

function getSimCoalitionGroupsData(sim, allowInit = true) {
  const safeSim = sim || state.sim;
  if (!safeSim) {
    return {
      items: [],
      byId: {},
      groups: [],
      activeGroup: null,
      ownerByPartyId: {},
      allianceUnitByParty: {},
      hasAnySelection: false,
    };
  }
  const { items, byId } = buildCoalitionItems(safeSim);
  const allianceUnitByParty = getCoalitionAllianceUnitMap(byId);

  const hasExistingGroups = Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.length > 0;
  if (!hasExistingGroups && allowInit) {
    let initIds = [];
    if (Array.isArray(state.simCoalitionPartyIds)) {
      initIds = state.simCoalitionPartyIds.filter((id) => Boolean(byId[id]));
    } else {
      const firstWithSeat = items.find((it) => it.seats > 0) || items[0];
      initIds = firstWithSeat ? [firstWithSeat.id] : [];
    }
    initIds = expandCoalitionIdsByAlliance(initIds, byId, allianceUnitByParty);
    state.simCoalitionGroups = [{
      id: 'g1',
      name: COAL_GROUP_THEMES[0].defaultName,
      partyIds: initIds,
      accent: COAL_GROUP_THEMES[0].accent,
    }];
    state.simCoalitionActiveGroupId = 'g1';
  }

  let rawGroups = Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.length > 0
    ? state.simCoalitionGroups.slice(0, COAL_GROUP_MAX)
    : (Array.isArray(state.simCoalitionPartyIds) && state.simCoalitionPartyIds.length > 0
      ? [{
        id: 'g1',
        name: COAL_GROUP_THEMES[0].defaultName,
        partyIds: state.simCoalitionPartyIds.slice(),
        accent: COAL_GROUP_THEMES[0].accent,
      }]
      : []);

  // Aynı partinin veya aynı ittifaktaki partilerin farklı gruplara bölünmesini engelle (ilk grup sahibi olur)
  const claimed = new Set();
  const ownerByPartyId = {};
  rawGroups = rawGroups.map((g, slot) => {
    const theme = getCoalitionGroupTheme(slot);
    const cleaned = [];
    for (const id of Array.isArray(g.partyIds) ? g.partyIds : []) {
      if (!byId[id] || claimed.has(id)) continue;
      const unit = allianceUnitByParty[id];
      const unitMembers = unit ? unit.members : [id];
      // İttifakın herhangi bir üyesi önceki bir grupta sahiplenilmişse tüm ittifak o gruba aittir
      if (unitMembers.some((mid) => claimed.has(mid))) continue;
      for (const mid of unitMembers) {
        if (byId[mid] && !claimed.has(mid)) {
          claimed.add(mid);
          ownerByPartyId[mid] = slot;
          cleaned.push(mid);
        }
      }
    }
    return {
      id: g.id || theme.id,
      name: String(g.name || '').trim() || theme.defaultName,
      partyIds: cleaned,
      accent: sanitizeCoalGroupColor(g.accent, theme.accent),
    };
  });

  if (Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.length > 0) {
    state.simCoalitionGroups = rawGroups;
  }

  const summaries = rawGroups.map((g, slot) => buildCoalitionGroupSummary(g, slot, items, byId));
  let activeGroup = summaries.find((g) => g.id === state.simCoalitionActiveGroupId) || summaries[0] || null;
  if (activeGroup) {
    state.simCoalitionActiveGroupId = activeGroup.id;
    state.simCoalitionPartyIds = activeGroup.selectedIds.slice();
  }

  const hasAnySelection = summaries.some((g) => g.selected.length > 0);
  return {
    items,
    byId,
    groups: summaries,
    activeGroup,
    ownerByPartyId,
    allianceUnitByParty,
    hasAnySelection,
  };
}

function getSimCoalitionData(sim) {
  const gd = getSimCoalitionGroupsData(sim, true);
  const active = gd.activeGroup || {
    selectedIds: [],
    selSet: new Set(),
    selected: [],
    sumSeats: 0,
    sumBaseSeats: 0,
    seatDelta: 0,
    sumPct: 0,
  };
  return {
    items: gd.items,
    byId: gd.byId,
    selectedIds: active.selectedIds.slice(),
    selSet: active.selSet,
    selected: active.selected,
    sumSeats: active.sumSeats,
    sumBaseSeats: active.sumBaseSeats,
    seatDelta: active.seatDelta,
    sumPct: active.sumPct,
  };
}

function addSimCoalitionGroup(sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  if (gd.groups.length >= COAL_GROUP_MAX) return;
  const usedIds = new Set(state.simCoalitionGroups.map((g) => g.id));
  const newId = usedIds.has('g2') ? 'g1' : 'g2';
  const theme = getCoalitionGroupTheme(state.simCoalitionGroups.length);
  state.simCoalitionGroups.push({
    id: newId,
    name: theme.defaultName,
    partyIds: [],
    accent: theme.accent,
  });
  state.simCoalitionActiveGroupId = newId;
  state.simCoalitionPartyIds = [];
}

function removeSimCoalitionGroup(groupId, sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  getSimCoalitionGroupsData(safeSim, true);
  if (!Array.isArray(state.simCoalitionGroups) || state.simCoalitionGroups.length <= 1) return;
  state.simCoalitionGroups = state.simCoalitionGroups.filter((g) => g.id !== groupId);
  if (state.simCoalitionGroups.length > 0) {
    state.simCoalitionGroups[0].accent = sanitizeCoalGroupColor(state.simCoalitionGroups[0].accent, COAL_GROUP_THEMES[0].accent);
    state.simCoalitionActiveGroupId = state.simCoalitionGroups[0].id;
    state.simCoalitionPartyIds = (state.simCoalitionGroups[0].partyIds || []).slice();
  }
}

function selectSimCoalitionGroup(groupId, sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  const target = gd.groups.find((g) => g.id === groupId);
  if (!target) return;
  state.simCoalitionActiveGroupId = target.id;
  state.simCoalitionPartyIds = target.selectedIds.slice();
}

function renameSimCoalitionGroup(groupId, newName) {
  if (!Array.isArray(state.simCoalitionGroups)) return;
  const idx = state.simCoalitionGroups.findIndex((g) => g.id === groupId);
  if (idx < 0) return;
  const cleaned = String(newName || '').trim().slice(0, 22);
  state.simCoalitionGroups[idx].name = cleaned || getCoalitionGroupTheme(idx).defaultName;
}

function setSimCoalitionGroupColor(groupId, newColor, sim) {
  const safeSim = sim || state.sim;
  if (safeSim && (!Array.isArray(state.simCoalitionGroups) || state.simCoalitionGroups.length === 0)) {
    getSimCoalitionGroupsData(safeSim, true);
  }
  if (!Array.isArray(state.simCoalitionGroups)) return;
  const idx = state.simCoalitionGroups.findIndex((g) => g.id === groupId);
  if (idx < 0) return;
  const fallback = getCoalitionGroupTheme(idx).accent;
  state.simCoalitionGroups[idx].accent = sanitizeCoalGroupColor(newColor, fallback);
}

function setSimCoalitionGroupParties(groupId, partyIds, sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  const target = state.simCoalitionGroups.find((g) => g.id === groupId);
  if (!target) return;
  const cleanIds = expandCoalitionIdsByAlliance(partyIds, gd.byId, gd.allianceUnitByParty);
  const cleanSet = new Set(cleanIds);
  for (const g of state.simCoalitionGroups) {
    if (g.id === groupId) {
      g.partyIds = cleanIds;
    } else {
      g.partyIds = (g.partyIds || []).filter((id) => !cleanSet.has(id));
    }
  }
  if (state.simCoalitionActiveGroupId === groupId) {
    state.simCoalitionPartyIds = cleanIds.slice();
  }
}

function setActiveSimCoalitionParties(partyIds, sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  if (!gd.activeGroup) return;
  setSimCoalitionGroupParties(gd.activeGroup.id, partyIds, safeSim);
}

function setActiveSimCoalitionLeader(sim) {
  const safeSim = sim || state.sim;
  if (!safeSim) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  const firstWithSeat = gd.items.find((it) => it.seats > 0) || gd.items[0];
  setActiveSimCoalitionParties(firstWithSeat ? [firstWithSeat.id] : [], safeSim);
}

function clearAllSimCoalitionGroups() {
  state.simCoalitionGroups = [{
    id: 'g1',
    name: COAL_GROUP_THEMES[0].defaultName,
    partyIds: [],
    accent: COAL_GROUP_THEMES[0].accent,
  }];
  state.simCoalitionActiveGroupId = 'g1';
  state.simCoalitionPartyIds = [];
}

function toggleDiagramCoalitionEntity(kind, rawId, sim) {
  const safeSim = sim || state.sim;
  if (!safeSim || !rawId) return;
  const gd = getSimCoalitionGroupsData(safeSim, true);
  if (!gd.activeGroup) return;
  const activeId = gd.activeGroup.id;
  const curSet = new Set(gd.activeGroup.selectedIds);

  if (kind === 'alliance') {
    const aObj = (state.alliances || []).find((a) => a.id === rawId)
      || (safeSim.allianceStats || []).find((a) => a.id === rawId);
    if (!aObj) return;
    const targetMems = (aObj.members || []).filter((id) => Boolean(gd.byId[id]));
    if (!targetMems.length) return;
    const allSelected = targetMems.every((id) => curSet.has(id));
    if (allSelected) {
      targetMems.forEach((id) => curSet.delete(id));
    } else {
      targetMems.forEach((id) => curSet.add(id));
    }
  } else {
    const unit = gd.allianceUnitByParty ? gd.allianceUnitByParty[rawId] : null;
    const targetMems = unit ? unit.members.filter((id) => Boolean(gd.byId[id])) : (gd.byId[rawId] ? [rawId] : []);
    if (!targetMems.length) return;
    const allSelected = targetMems.every((id) => curSet.has(id));
    if (allSelected) {
      targetMems.forEach((id) => curSet.delete(id));
    } else {
      targetMems.forEach((id) => curSet.add(id));
    }
  }

  setSimCoalitionGroupParties(activeId, Array.from(curSet), safeSim);
  if (typeof renderDiagramOrderSidebar === 'function') {
    renderDiagramOrderSidebar(safeSim);
  }
  if (typeof window !== 'undefined' && typeof window.renderParliamentHemicycle === 'function') {
    window.renderParliamentHemicycle(safeSim);
  } else {
    renderParliamentHemicycle(safeSim);
  }
}

function selectHemicycleCenterEntity(sim, effSeatsTotal, coalGroups, showCoalOnDiagram, thresholdDefs) {
  const candidates = [];

  for (const p of PARTIES) {
    if (!p || p.id === 'diger') continue;
    const mv = effSeatsTotal[p.id] || 0;
    if (mv > 0) {
      candidates.push({
        kind: 'party',
        rank: 1, // en küçük yapı: parti < ittifak < koalisyon grubu
        partyId: p.id,
        memberIds: [p.id],
        label: p.name || p.short,
        short: p.short || p.name,
        seats: mv,
        pct: Number(sim?.weightedNational?.[p.id] || 0),
        color: p.color || '#0f172a',
      });
    }
  }

  for (const a of sim?.allianceStats || []) {
    const mems = (a.members || []).filter(Boolean);
    const mv = mems.reduce((acc, m) => acc + (effSeatsTotal[m] || 0), 0);
    if (mv > 0) {
      candidates.push({
        kind: 'alliance',
        rank: 2,
        allianceId: a.id,
        memberIds: mems,
        label: a.name,
        short: a.name,
        seats: mv,
        pct: Number(a.totalPct || 0),
        color: a.color || '#0f172a',
      });
    }
  }

  if (showCoalOnDiagram && Array.isArray(coalGroups)) {
    for (const grp of coalGroups) {
      if (!grp || !Array.isArray(grp.selected) || grp.selected.length === 0) continue;
      const mv = Number(grp.sumSeats || 0);
      if (mv > 0) {
        candidates.push({
          kind: 'coalition',
          rank: 3,
          coalSlot: grp.slot,
          memberIds: Array.isArray(grp.selectedIds) ? grp.selectedIds.slice() : grp.selected.map((it) => it.id),
          label: grp.name,
          short: grp.name,
          seats: mv,
          pct: Number(grp.sumPct || 0),
          color: grp.accent || '#0f172a',
        });
      }
    }
  }

  if (candidates.length === 0) {
    const digerSeats = effSeatsTotal.diger || 0;
    if (digerSeats > 0) {
      const digerParty = PARTIES.find((p) => p.id === 'diger');
      return {
        entity: {
          kind: 'party',
          rank: 1,
          partyId: 'diger',
          memberIds: ['diger'],
          label: digerParty?.name || 'Diğer',
          short: digerParty?.short || 'Diğer',
          seats: digerSeats,
          pct: Number(sim?.weightedNational?.diger || 0),
          color: digerParty?.color || '#64748b',
        },
        threshold: (thresholdDefs || []).find((t) => digerSeats >= t.count) || null,
      };
    }
    return { entity: null, threshold: null };
  }

  // Öncelik: en yüksek sınırı (400 > 360 > 301) geçen en küçük yapı (parti < ittifak < koalisyon grubu)
  for (const thr of thresholdDefs || []) {
    const passing = candidates.filter((c) => c.seats >= thr.count);
    if (passing.length > 0) {
      passing.sort((a, b) => (a.rank - b.rank) || (b.seats - a.seats) || (b.pct - a.pct));
      return { entity: passing[0], threshold: thr };
    }
  }

  // Hiçbir sınır geçilmiyorsa en büyük ittifak (veya eşitlik/ittifak yoksa parti)
  const fallbackPool = candidates.filter((c) => c.rank <= 2);
  const pool = fallbackPool.length > 0 ? fallbackPool : candidates;
  pool.sort((a, b) => (b.seats - a.seats) || (a.rank - b.rank) || (b.pct - a.pct));
  return { entity: pool[0], threshold: null };
}

function resolveAutoThresholdSide(centerEntity, layout, seatMeta, sim) {
  if (!centerEntity || !layout || !Array.isArray(layout.seats) || !Array.isArray(seatMeta)) {
    return 'right';
  }
  const memberSet = new Set(Array.isArray(centerEntity.memberIds) ? centerEntity.memberIds : []);
  let parentAllianceId = null;
  if (centerEntity.kind === 'party' && centerEntity.partyId) {
    for (const a of sim?.allianceStats || []) {
      if (Array.isArray(a.members) && a.members.includes(centerEntity.partyId)) {
        parentAllianceId = a.id;
        break;
      }
    }
  }
  let leftCount = 0;
  let rightCount = 0;
  let xOffsetSum = 0;
  const cx = layout.cx;
  const len = Math.min(layout.seats.length, seatMeta.length);
  for (let i = 0; i < len; i++) {
    const s = seatMeta[i];
    if (!s) continue;
    let match = false;
    if (centerEntity.kind === 'coalition') {
      match = s.inCoalSeat && s.coalSlot === centerEntity.coalSlot;
    } else if (centerEntity.kind === 'alliance') {
      match = (s.kind === 'alliance' && s.rawId === centerEntity.allianceId) ||
        (s.kind === 'party' && memberSet.has(s.rawId));
    } else if (centerEntity.kind === 'party') {
      match = (s.kind === 'party' && s.rawId === centerEntity.partyId) ||
        (parentAllianceId && s.kind === 'alliance' && s.rawId === parentAllianceId);
    }
    if (!match) continue;
    const dx = layout.seats[i].x - cx;
    xOffsetSum += dx;
    if (dx < -0.001) leftCount++;
    else if (dx > 0.001) rightCount++;
  }
  // Çoğunluk soldaysa sınır çizgileri sağda, sağdaysa solda yer alır
  if (leftCount > rightCount) return 'right';
  if (rightCount > leftCount) return 'left';
  if (xOffsetSum < 0) return 'right';
  if (xOffsetSum > 0) return 'left';
  return 'right';
}

function renderParliamentHemicycle(sim, opts = null) {
  const svg = document.getElementById('parliamentHemicycleSvg');
  if (!svg || !sim) return;

  const hasAlliances = Boolean(sim.allianceStats && sim.allianceStats.length > 0);
  const modeWrap = document.getElementById('parliamentHcModeWrap');
  if (modeWrap) modeWrap.classList.toggle('hidden', !hasAlliances);

  let mode = state.parliamentDiagramMode === 'alliance' && hasAlliances ? 'alliance' : 'party';
  if (!hasAlliances && state.parliamentDiagramMode === 'alliance') {
    mode = 'party';
  }
  document.querySelectorAll('.hc-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-hc-mode') === mode;
    btn.className = active
      ? 'hc-mode-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white transition'
      : 'hc-mode-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
  });

  const isCoalMode = Boolean(state.parliamentDiagramCoalitionMode);
  const groupCoalLeft = state.parliamentDiagramCoalitionGroupLeft !== false;
  const hasStoredCoalGroups =
    (Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.some((g) => Array.isArray(g.partyIds) && g.partyIds.length > 0)) ||
    (Array.isArray(state.simCoalitionPartyIds) && state.simCoalitionPartyIds.length > 0);
  const coalGroupsData = isCoalMode || hasStoredCoalGroups ? getSimCoalitionGroupsData(sim, isCoalMode) : null;
  const coalGroups = coalGroupsData ? coalGroupsData.groups : [];
  const activeCoalGroup = coalGroupsData ? coalGroupsData.activeGroup : null;
  const ownerByPartyId = coalGroupsData ? coalGroupsData.ownerByPartyId : {};
  const allianceUnitByParty = coalGroupsData ? (coalGroupsData.allianceUnitByParty || {}) : {};
  const hasTwoCoalGroups = coalGroups.length === 2;
  const g1Data = coalGroups[0] || null;
  const g2Data = coalGroups[1] || null;
  const coalOrder = hasTwoCoalGroups ? getDiagramCoalitionOrder(sim, coalGroups) : null;
  const leftCoalGroup = hasTwoCoalGroups && coalOrder ? coalOrder.leftGroup : g1Data;
  const rightCoalGroup = hasTwoCoalGroups && coalOrder ? coalOrder.rightGroup : null;
  const coalData = activeCoalGroup
    ? {
      items: coalGroupsData.items,
      byId: coalGroupsData.byId,
      ...activeCoalGroup,
    }
    : null;
  const hasSavedCoalition = Boolean(coalGroupsData && coalGroupsData.hasAnySelection);
  const showCoalOnDiagram = isCoalMode || hasSavedCoalition;
  const dimNonCoal = isCoalMode && showCoalOnDiagram;
  const coalActiveChanged =
    (typeof svg.__hcCoalActive === 'boolean' && svg.__hcCoalActive !== showCoalOnDiagram) ||
    (typeof svg.__hcCoalDim === 'boolean' && svg.__hcCoalDim !== dimNonCoal);
  const coalSet = activeCoalGroup ? activeCoalGroup.selSet : new Set();

  const stageWrapEl = document.getElementById('parliamentHemicycleWrap');
  if (stageWrapEl && stageWrapEl.classList) {
    stageWrapEl.classList.toggle('is-coal-mode', isCoalMode);
  }
  const coalToggleBtn = document.getElementById('parliamentHcCoalitionToggleBtn');
  const coalToggleBadge = document.getElementById('parliamentHcCoalitionToggleBadge');
  const coalClearQuickBtn = document.getElementById('parliamentHcCoalClearQuickBtn');
  if (coalToggleBtn) {
    coalToggleBtn.classList.toggle('is-active', isCoalMode);
    coalToggleBtn.classList.toggle('has-coalition', !isCoalMode && hasSavedCoalition);
    coalToggleBtn.setAttribute('aria-pressed', isCoalMode ? 'true' : 'false');
    const summaryBadgeTxt = hasTwoCoalGroups
      ? `${g1Data.sumSeats} | ${g2Data.sumSeats}`
      : (g1Data ? `${g1Data.sumSeats} MV` : '');
    coalToggleBtn.setAttribute(
      'title',
      !isCoalMode && hasSavedCoalition
        ? `Oluşturulan koalisyon diyagramda gösteriliyor (${summaryBadgeTxt}) — düzenlemek için aç`
        : 'Diyagram üzerinde koltuklara veya etiketlere tıklayarak koalisyon kur (maks. 2 grup)'
    );
  }
  if (coalToggleBadge) {
    if (showCoalOnDiagram && g1Data) {
      coalToggleBadge.textContent = hasTwoCoalGroups
        ? `${g1Data.sumSeats} | ${g2Data.sumSeats}`
        : String(g1Data.sumSeats);
      coalToggleBadge.classList.remove('hidden');
    } else {
      coalToggleBadge.classList.add('hidden');
    }
  }
  if (coalClearQuickBtn) {
    coalClearQuickBtn.classList.toggle('hidden', isCoalMode || !hasSavedCoalition);
  }

  // Build seat groups sorted by seats or custom left-to-right party order
  const effSeatsTotal = getEffectiveSeatsTotal(sim);
  const orderedIds = getResolvedDiagramPartyOrder(sim);
  const orderIdx = {};
  orderedIds.forEach((pid, i) => { orderIdx[pid] = i; });
  const groups = [];
  if (mode === 'alliance') {
    const covered = new Set();
    for (const a of sim.allianceStats || []) {
      const mems = (a.members || []).filter(Boolean);
      mems.forEach((m) => covered.add(m));
      const allSeats = mems.reduce((acc, m) => acc + (effSeatsTotal[m] || 0), 0);
      if (allSeats > 0) {
        const rankMems = mems.filter((m) => (effSeatsTotal[m] || 0) > 0);
        const minOrder = (rankMems.length ? rankMems : mems).reduce(
          (best, m) => Math.min(best, orderIdx[m] ?? 999),
          999
        );
        const g1MemberSeats = rankMems.reduce((acc, m) => acc + (ownerByPartyId[m] === 0 ? (effSeatsTotal[m] || 0) : 0), 0);
        const g2MemberSeats = rankMems.reduce((acc, m) => acc + (ownerByPartyId[m] === 1 ? (effSeatsTotal[m] || 0) : 0), 0);
        const coalMemberSeats = rankMems.reduce((acc, m) => acc + (coalSet.has(m) ? (effSeatsTotal[m] || 0) : 0), 0);
        const inCoalAll = rankMems.length > 0 && rankMems.every((m) => coalSet.has(m));
        const inCoalPartial = !inCoalAll && coalMemberSeats > 0;
        const g1All = rankMems.length > 0 && rankMems.every((m) => ownerByPartyId[m] === 0);
        const g2All = rankMems.length > 0 && rankMems.every((m) => ownerByPartyId[m] === 1);
        const coalOwner = g1All ? 'g1' : g2All ? 'g2' : (g1MemberSeats > 0 && g2MemberSeats > 0) ? 'mixed' : g1MemberSeats > 0 ? 'g1p' : g2MemberSeats > 0 ? 'g2p' : 'none';
        groups.push({
          id: `a:${a.id}`,
          rawId: a.id,
          kind: 'alliance',
          label: a.name,
          short: a.name,
          color: a.color || '#64748b',
          seats: allSeats,
          pct: Number(a.totalPct || 0),
          orderKey: minOrder,
          coalSeats: coalMemberSeats,
          g1Seats: g1MemberSeats,
          g2Seats: g2MemberSeats,
          coalOwner,
          inCoalAll,
          inCoalPartial,
          coalState: inCoalAll ? 'on' : inCoalPartial ? 'partial' : 'off',
        });
      }
    }
    for (const p of PARTIES) {
      if (covered.has(p.id)) continue;
      const mv = effSeatsTotal[p.id] || 0;
      if (mv > 0) {
        const owner = ownerByPartyId[p.id] ?? -1;
        const on = coalSet.has(p.id);
        groups.push({
          id: `p:${p.id}`,
          rawId: p.id,
          kind: 'party',
          label: p.name,
          short: p.short,
          color: p.color || '#64748b',
          seats: mv,
          pct: Number(sim.weightedNational?.[p.id] || 0),
          orderKey: orderIdx[p.id] ?? 999,
          coalSeats: on ? mv : 0,
          g1Seats: owner === 0 ? mv : 0,
          g2Seats: owner === 1 ? mv : 0,
          coalOwner: owner === 0 ? 'g1' : owner === 1 ? 'g2' : 'none',
          inCoalAll: on,
          inCoalPartial: false,
          coalState: on ? 'on' : 'off',
        });
      }
    }
  } else {
    for (const p of PARTIES) {
      const mv = effSeatsTotal[p.id] || 0;
      if (mv > 0) {
        const owner = ownerByPartyId[p.id] ?? -1;
        const on = coalSet.has(p.id);
        groups.push({
          id: `p:${p.id}`,
          rawId: p.id,
          kind: 'party',
          label: p.name,
          short: p.short,
          color: p.color || '#64748b',
          seats: mv,
          pct: Number(sim.weightedNational?.[p.id] || 0),
          orderKey: orderIdx[p.id] ?? 999,
          coalSeats: on ? mv : 0,
          g1Seats: owner === 0 ? mv : 0,
          g2Seats: owner === 1 ? mv : 0,
          coalOwner: owner === 0 ? 'g1' : owner === 1 ? 'g2' : 'none',
          inCoalAll: on,
          inCoalPartial: false,
          coalState: on ? 'on' : 'off',
        });
      }
    }
  }
  groups.sort((a, b) => (a.orderKey - b.orderKey) || (b.seats - a.seats));

  const totalSeats = groups.reduce((acc, g) => acc + g.seats, 0);
  const layoutSeatsCount = totalSeats > 0 ? totalSeats : 600;
  const majorityNum = Math.floor(layoutSeatsCount / 2) + 1;
  const referendumNum = Math.round(layoutSeatsCount * 0.6);
  const constitutionNum = Math.ceil((layoutSeatsCount * 2) / 3);
  const thresholds = [
    { key: 'majority', count: majorityNum, short: 'Çoğunluk', label: 'Salt Çoğunluk', color: '#000000', strokeOpacity: 0.92, width: 1.8 },
    { key: 'referendum', count: referendumNum, short: 'Referandum', label: 'Referandum / Erken Seçim', color: '#000000', strokeOpacity: 0.92, width: 1.8 },
    { key: 'constitution', count: constitutionNum, short: 'Anayasa', label: 'Anayasa Değişikliği', color: '#000000', strokeOpacity: 0.92, width: 1.8 },
  ].filter((t, idx, arr) => t.count >= 1 && t.count < layoutSeatsCount && arr.findIndex((o) => o.count === t.count) === idx);

  const metaEl = document.getElementById('parliamentHcMeta');
  if (metaEl) {
    metaEl.textContent = `${layoutSeatsCount} sandalye · ${thresholds.map((t) => t.count).join(' / ')}`;
    metaEl.title = thresholds.map((t) => `${t.count}: ${t.label}`).join(' · ');
  }

  const layout = computeHemicycleLayout(layoutSeatsCount);
  const groupByKey = {};
  const seatMeta = [];
  for (const g of groups) {
    groupByKey[g.id] = g;
  }

  let g1TotalSeats = 0;
  let g2TotalSeats = 0;
  let leftCoalTotalSeats = 0;
  let rightCoalTotalSeats = 0;
  if (showCoalOnDiagram && groupCoalLeft) {
    if (hasTwoCoalGroups && leftCoalGroup && rightCoalGroup) {
      // İttifak prosedürüyle aynı şekilde en büyük üye partisinin (★) sırasına göre
      // öndeki grup sol kanatta, tarafsızlar ortada, arkadaki grup sağ kanatta kesintisiz dizilir
      const leftSlot = leftCoalGroup.slot;
      const rightSlot = rightCoalGroup.slot;
      for (const g of groups) {
        const cnt = leftSlot === 0 ? g.g1Seats : g.g2Seats;
        for (let k = 0; k < cnt; k++) {
          seatMeta.push({ ...g, inCoalSeat: true, coalSlot: leftSlot });
          leftCoalTotalSeats++;
          if (leftSlot === 0) g1TotalSeats++;
          else g2TotalSeats++;
        }
      }
      for (const g of groups) {
        const rem = g.seats - g.g1Seats - g.g2Seats;
        for (let k = 0; k < rem; k++) {
          seatMeta.push({ ...g, inCoalSeat: false, coalSlot: -1 });
        }
      }
      for (const g of groups) {
        const cnt = rightSlot === 0 ? g.g1Seats : g.g2Seats;
        for (let k = 0; k < cnt; k++) {
          seatMeta.push({ ...g, inCoalSeat: true, coalSlot: rightSlot });
          rightCoalTotalSeats++;
          if (rightSlot === 0) g1TotalSeats++;
          else g2TotalSeats++;
        }
      }
    } else {
      // Tek grup: sol kanatta kesintisiz topla ki 301/360/400 çizgileriyle doğrudan hizalansın
      for (const g of groups) {
        for (let k = 0; k < g.g1Seats; k++) {
          seatMeta.push({ ...g, inCoalSeat: true, coalSlot: 0 });
          g1TotalSeats++;
          leftCoalTotalSeats++;
        }
      }
      for (const g of groups) {
        const rem = g.seats - g.g1Seats;
        for (let k = 0; k < rem; k++) {
          seatMeta.push({ ...g, inCoalSeat: false, coalSlot: -1 });
        }
      }
    }
  } else {
    for (const g of groups) {
      let assigned = 0;
      for (let k = 0; k < g.g1Seats; k++) {
        seatMeta.push({ ...g, inCoalSeat: showCoalOnDiagram, coalSlot: showCoalOnDiagram ? 0 : -1 });
        g1TotalSeats++;
        assigned++;
      }
      for (let k = 0; k < g.g2Seats; k++) {
        seatMeta.push({ ...g, inCoalSeat: showCoalOnDiagram, coalSlot: showCoalOnDiagram ? 1 : -1 });
        g2TotalSeats++;
        assigned++;
      }
      for (let k = assigned; k < g.seats; k++) {
        seatMeta.push({ ...g, inCoalSeat: !showCoalOnDiagram, coalSlot: -1 });
      }
    }
  }
  const orderedSeatMeta = assignSeatMetaByNeighbors(layout, seatMeta);
  seatMeta.length = 0;
  for (let i = 0; i < orderedSeatMeta.length; i++) seatMeta.push(orderedSeatMeta[i]);

  const centerPriorityThresholds = [
    { key: 'constitution', count: constitutionNum, title: 'Anayasa Çoğunluğu' },
    { key: 'referendum', count: referendumNum, title: 'Referandum Çoğunluğu' },
    { key: 'majority', count: majorityNum, title: 'Salt Çoğunluk' },
  ];
  const centerPick = selectHemicycleCenterEntity(sim, effSeatsTotal, coalGroups, showCoalOnDiagram, centerPriorityThresholds);
  const centerEntity = centerPick.entity;
  const centerThreshold = centerPick.threshold;
  const defaultCountTxt = centerEntity ? String(centerEntity.seats) : (totalSeats > 0 ? String(totalSeats) : '—');
  const defaultCountFill = centerEntity ? (centerEntity.color || '#0f172a') : '#0f172a';
  const defaultCountSize = 40;
  const defaultLabelTxt = centerEntity
    ? centerEntity.short
    : (isCoalMode && g1Data && !hasSavedCoalition ? `${g1Data.name} İçin Parti Seçin` : 'Simülasyon Bekleniyor');
  const defaultLabelSize = defaultLabelTxt.length > 22 ? 10.5 : defaultLabelTxt.length > 16 ? 11.5 : 12.5;
  const defaultSubTxt = centerEntity
    ? centerThreshold
      ? `${centerThreshold.title} · %${centerEntity.pct.toFixed(1)}`
      : `${majorityNum}'e ${Math.max(0, majorityNum - centerEntity.seats)} eksik · %${centerEntity.pct.toFixed(1)}`
    : `Sınırlar: ${thresholds.map((t) => t.count).join(' / ')}`;

  const calcProvStats = (selSet) => {
    let provLeadCount = 0;
    let provSeatMajCount = 0;
    if (typeof PROVINCES !== 'undefined' && Array.isArray(PROVINCES) && selSet && selSet.size > 0) {
      for (const prov of PROVINCES) {
        const pr = sim.provinceResults?.[prov.id];
        if (!pr) continue;
        let coalVote = 0;
        let coalSeats = 0;
        let bestOtherVote = 0;
        const effCoalPrSeats = typeof getEffectiveUnitSeats === 'function' ? getEffectiveUnitSeats(pr) : {};
        for (const p of PARTIES) {
          const v = pr.simVotes?.[p.id] || 0;
          if (selSet.has(p.id)) {
            coalVote += v;
            coalSeats += effCoalPrSeats[p.id] || 0;
          } else if (v > bestOtherVote) {
            bestOtherVote = v;
          }
        }
        if (coalVote > bestOtherVote) provLeadCount++;
        if (coalSeats > prov.mv / 2) provSeatMajCount++;
      }
    }
    return { provLeadCount, provSeatMajCount };
  };

  // Diyagram içi koalisyon araç çubuğu (akıcı açılış/kapanış için içeriği kapatırken koru)
  const coalBarEl = document.getElementById('parliamentHcCoalitionBar');
  const coalBarContentEl = document.getElementById('parliamentHcCoalitionBarContent') || coalBarEl;
  if (coalBarEl) {
    if (coalBarEl.classList) {
      coalBarEl.classList.remove('hidden');
      coalBarEl.classList.toggle('is-open', isCoalMode);
    }
    if (typeof coalBarEl.setAttribute === 'function') {
      coalBarEl.setAttribute('aria-hidden', isCoalMode ? 'false' : 'true');
    }
    if (isCoalMode && coalData && coalBarContentEl) {
      const cs = coalData.sumSeats;
      const curKey = coalData.selectedIds.slice().sort().join(',');
      const { min301, min360 } = solveSimMinimalCoalitions(coalData.items);
      const compactPresets = [
        ...min301.slice(0, 2).map((sol) => ({ sol, badge: `${majorityNum}+` })),
        ...min360
          .filter((sol) => !min301.slice(0, 2).some((m) => m.mask === sol.mask))
          .slice(0, 1)
          .map((sol) => ({ sol, badge: `${referendumNum}+` })),
      ];

      const groupTabsHtml = coalGroups
        .map((grp) => {
          const isAct = activeCoalGroup && grp.id === activeCoalGroup.id;
          const delBtnHtml = hasTwoCoalGroups
            ? `<button type="button" data-hc-coal-remove-group="${escapeHtml(grp.id)}" class="ml-0.5 w-3.5 h-3.5 inline-flex items-center justify-center rounded-full text-[10px] leading-none opacity-75 hover:opacity-100 hover:bg-black/15 transition cursor-pointer" title="${escapeHtml(`${grp.name} grubunu sil`)}" aria-label="${escapeHtml(`${grp.name} grubunu sil`)}">×</button>`
            : '';
          return `
            <span class="inline-flex items-center rounded-md border text-[10px] font-bold hc-coal-group-tab ${
              isAct
                ? 'text-white shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }" style="${isAct ? `background:${grp.accent};border-color:${grp.accent}` : ''}">
              <button
                type="button"
                data-hc-coal-select-group="${escapeHtml(grp.id)}"
                aria-pressed="${isAct ? 'true' : 'false'}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 cursor-pointer"
                title="${escapeHtml(`${grp.name} grubunu düzenle (${grp.sumSeats} MV · %${grp.sumPct.toFixed(1)})`)}"
              >
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${isAct ? '#ffffff' : grp.accent}"></span>
                <span class="max-w-[78px] truncate">${escapeHtml(grp.name)}</span>
                <span class="${isAct ? 'text-white/90' : 'text-slate-500'} font-black">${grp.sumSeats}</span>
              </button>
              ${delBtnHtml}
            </span>
          `;
        })
        .join('');
      const addGroupBtnHtml = coalGroups.length < COAL_GROUP_MAX
        ? `
          <button
            type="button"
            data-hc-coal-add-group="1"
            class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-dashed border-rose-300 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-[10px] font-bold transition cursor-pointer"
            title="İkinci bir koalisyon grubu oluştur (maks. 2 grup)"
          >
            <span>+ Grup 2</span>
          </button>
        `
        : '';

      const thrBadgesHtml = thresholds
        .map((t) => {
          const ok = cs >= t.count;
          const diff = cs - t.count;
          return `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-bold ${
              ok
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-slate-50/90 text-slate-500 border-slate-200'
            }" title="${escapeHtml(`${coalData.name} · ${t.count} MV · ${t.label}`)}">
              <span class="font-extrabold text-slate-800">${t.count}</span>
              <span>${ok ? `+${diff} ✓` : `−${Math.abs(diff)}`}</span>
            </span>
          `;
        })
        .join('');
      const presetsHtml = compactPresets.length
        ? compactPresets
          .map(({ sol, badge }) => {
            const ids = sol.members.map((m) => m.id).join(',');
            const sortedIds = sol.members.map((m) => m.id).sort().join(',');
            const isActivePreset = curKey && curKey === sortedIds;
            const label = sol.members.map((m) => m.name).join('+');
            return `
              <button
                type="button"
                data-hc-coal-preset="${escapeHtml(ids)}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
                  isActivePreset
                    ? 'text-white border-transparent shadow-xs'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                }"
                style="${isActivePreset ? `background:${coalData.accent}` : ''}"
                title="${escapeHtml(`${coalData.name} için ${badge} kombinasyonu: ${label} (${sol.sum} MV · %${sol.pctSum.toFixed(1)})`)}"
              >
                <span class="${isActivePreset ? 'text-white/85' : 'text-indigo-600'} font-black">${escapeHtml(badge)}</span>
                <span class="truncate max-w-[110px]">${escapeHtml(label)}</span>
              </button>
            `;
          })
          .join('')
        : '<span class="text-[10px] text-slate-400 font-semibold">Öneri yok</span>';

      coalBarContentEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          <div class="inline-flex flex-wrap items-center gap-1" role="group" aria-label="Koalisyon grupları (maks. 2)">
            ${groupTabsHtml}
            ${addGroupBtnHtml}
          </div>
          <span class="hidden sm:inline-block w-px h-3.5 bg-slate-300/80 mx-0.5" aria-hidden="true"></span>
          ${thrBadgesHtml}
          <span class="hidden md:inline-block w-px h-3.5 bg-slate-300/80 mx-0.5" aria-hidden="true"></span>
          <div class="flex flex-wrap items-center gap-1 min-w-0">${presetsHtml}</div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-hc-coal-group-left="1"
            aria-pressed="${groupCoalLeft ? 'true' : 'false'}"
            class="px-2 py-0.5 rounded-md border font-bold text-[10px] transition cursor-pointer ${
              groupCoalLeft
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }"
            title="${escapeHtml(hasTwoCoalGroups ? `Koalisyon gruplarını en büyük üye partisinin (★) sırasına göre kanatlarda topla (Sol: ${leftCoalGroup ? leftCoalGroup.name : '—'} · Sağ: ${rightCoalGroup ? rightCoalGroup.name : '—'})` : 'Seçili koalisyon koltuklarını sol kanatta toplayarak 301 / 360 / 400 çizgileriyle doğrudan karşılaştır')}"
          >
            ${hasTwoCoalGroups ? 'Kanatlarda Topla' : 'Sola Topla'}
          </button>
          <button
            id="parliamentHcCoalLeaderBtn"
            type="button"
            class="px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200 transition cursor-pointer"
            title="${escapeHtml(`Aktif gruba (${coalData.name}) yalnızca 1. partiyi seç`)}"
          >
            1. Parti
          </button>
          <button
            id="parliamentHcCoalClearBtn"
            type="button"
            class="px-2 py-0.5 rounded-md bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-bold text-[10px] border border-slate-200 hover:border-rose-200 transition cursor-pointer"
            title="${escapeHtml(`Aktif grubun (${coalData.name}) seçimini temizle`)}"
          >
            Temizle
          </button>
        </div>
      `;
    }
  }

  // Diyagram altı Koalisyon Özeti, 2-Grup Karşılaştırma, Mini Pasta/Radar Grafiği & Hazır Kombinasyonlar Paneli
  const coalPanelEl = document.getElementById('parliamentHcCoalitionPanel');
  const coalPanelContentEl = document.getElementById('parliamentHcCoalitionPanelContent');
  if (coalPanelEl) {
    const showPanel = isCoalMode && state.electionView !== 'presidential' && state.mapMode === 'parliament';
    if (coalPanelEl.classList) {
      coalPanelEl.classList.toggle('is-open', showPanel);
    }
    if (typeof coalPanelEl.setAttribute === 'function') {
      coalPanelEl.setAttribute('aria-hidden', showPanel ? 'false' : 'true');
    }
    if (isCoalMode && coalData && coalPanelContentEl) {
      const { min301, min360 } = solveSimMinimalCoalitions(coalData.items);
      const curKey = coalData.selectedIds.slice().sort().join(',');

      const renderPanelPresets = (list, emptyText) => {
        if (!list.length) return `<div class="text-[10.5px] text-slate-400 py-1">${emptyText}</div>`;
        return list
          .map((sol) => {
            const ids = sol.members.map((m) => m.id).join(',');
            const sortedIds = sol.members.map((m) => m.id).sort().join(',');
            const isCur = curKey && curKey === sortedIds;
            const badges = sol.members
              .map(
                (m) => `
                  <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-800">
                    <span class="w-1.5 h-1.5 rounded-full" style="background:${m.color}"></span>
                    <span>${escapeHtml(m.name)} (${m.seats})</span>
                  </span>
                `
              )
              .join('');
            return `
              <button type="button" data-hc-coal-preset="${escapeHtml(ids)}" class="w-full text-left px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-2 cursor-pointer ${
                isCur
                  ? 'bg-indigo-50 border-indigo-400 ring-1 ring-indigo-300/60'
                  : 'bg-slate-50 hover:bg-indigo-50/60 border-slate-200/90 hover:border-indigo-300'
              }">
                <div class="flex flex-wrap items-center gap-1 min-w-0">${badges}</div>
                <div class="text-right shrink-0 tabular-nums">
                  <div class="font-black text-slate-900 text-[11px]">${sol.sum} MV</div>
                  <div class="text-[9.5px] text-slate-500">%${sol.pctSum.toFixed(1)}</div>
                </div>
              </button>
            `;
          })
          .join('');
      };

      const renderGroupColorPalette = (grp) => {
        const cur = sanitizeCoalGroupColor(grp.accent, getCoalitionGroupTheme(grp.slot).accent);
        const swatches = COAL_GROUP_PALETTE.map((c) => {
          const active = cur === c.hex.toLowerCase();
          return `<button type="button" data-hc-coal-set-color="${escapeHtml(grp.id)}" data-hc-coal-color="${c.hex}" aria-pressed="${active ? 'true' : 'false'}" aria-label="${escapeHtml(`${grp.name} rengi: ${c.label}`)}" title="${escapeHtml(`${c.label} (${c.hex})`)}" class="hc-coal-swatch${active ? ' is-active' : ''}" style="background:${c.hex}"></button>`;
        }).join('');
        return `
          <div class="inline-flex flex-wrap items-center gap-1" role="group" aria-label="${escapeHtml(`${grp.name} renk paleti`)}">
            ${swatches}
            <label class="hc-coal-custom-color" title="Özel renk seç">
              <input type="color" value="${cur}" data-hc-coal-custom-color="${escapeHtml(grp.id)}" aria-label="${escapeHtml(`${grp.name} özel rengi`)}" class="sr-only" />
              <span class="hc-coal-custom-color-dot" style="background:conic-gradient(#ef4444,#f59e0b,#10b981,#0284c7,#7c3aed,#ec4899,#ef4444)"></span>
            </label>
          </div>
        `;
      };

      let summaryStripHtml = '';
      if (hasTwoCoalGroups) {
        const barLeftGrp = leftCoalGroup || g1Data;
        const barRightGrp = rightCoalGroup || g2Data;
        const sL = barLeftGrp.sumSeats;
        const sR = barRightGrp.sumSeats;
        const remSeats = Math.max(0, totalSeats - sL - sR);
        const pctL = totalSeats > 0 ? (sL / totalSeats) * 100 : 0;
        const pctR = totalSeats > 0 ? (sR / totalSeats) * 100 : 0;
        const pctRem = Math.max(0, 100 - pctL - pctR);
        const majLinePct = (majorityNum / Math.max(1, layoutSeatsCount)) * 100;

        const renderGroupCard = (grp) => {
          const isAct = activeCoalGroup && grp.id === activeCoalGroup.id;
          const pStats = calcProvStats(grp.selSet);
          const sd = grp.seatDelta || 0;
          const sdText = sd === 0 ? '2023 ile aynı' : `2023: ${sd > 0 ? '+' : '−'}${Math.abs(sd)} MV`;
          const sdCls = sd > 0 ? 'text-emerald-700' : sd < 0 ? 'text-rose-700' : 'text-slate-500';
          const names = grp.selected.length ? grp.selected.map((it) => it.name).join(' + ') : 'Parti seçilmedi';
          const majHit = grp.sumSeats >= constitutionNum
            ? 'Anayasa'
            : grp.sumSeats >= referendumNum
              ? 'Referandum'
              : grp.sumSeats >= majorityNum
                ? 'Çoğunluk'
                : `${majorityNum - grp.sumSeats} eksik`;
          return `
            <div class="rounded-xl border p-2.5 transition ${isAct ? 'bg-white shadow-sm' : 'bg-slate-50/80 border-slate-200/80'}" style="${isAct ? `border-color:${grp.accent};box-shadow:0 0 0 1px ${coalHexToRgba(grp.accent, 0.2)}` : ''}">
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="hc-coal-grp-badge shrink-0" style="background:${grp.accent}">${grp.slot + 1}</span>
                  <input
                    type="text"
                    value="${escapeHtml(grp.name)}"
                    data-hc-coal-rename-group="${escapeHtml(grp.id)}"
                    maxlength="22"
                    placeholder="${escapeHtml(getCoalitionGroupTheme(grp.slot).defaultName)}"
                    aria-label="Koalisyon grubu adı"
                    class="min-w-0 w-28 sm:w-36 rounded-md bg-white border border-slate-200 hover:border-slate-300 focus:border-slate-500 focus:ring-2 focus:ring-slate-900/10 outline-none text-[11px] font-extrabold text-slate-900 px-1.5 py-0.5 transition"
                    title="Grup adını düzenle (Enter veya dışarı tıkla)"
                  />
                  ${isAct ? `<span class="text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded text-white shrink-0" style="background:${grp.accent}">Aktif</span>` : ''}
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  ${!isAct ? `<button type="button" data-hc-coal-select-group="${escapeHtml(grp.id)}" class="px-1.5 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[9.5px] font-bold text-slate-700 cursor-pointer">Düzenle</button>` : ''}
                  <button type="button" data-hc-coal-clear-group="${escapeHtml(grp.id)}" class="px-1.5 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-[9.5px] font-semibold text-slate-500 cursor-pointer" title="Grubun seçimini boşalt">Boşalt</button>
                  <button type="button" data-hc-coal-remove-group="${escapeHtml(grp.id)}" class="px-1.5 py-0.5 rounded bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-[9.5px] font-bold text-rose-600 cursor-pointer" title="Grubu sil">Sil</button>
                </div>
              </div>
              <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[10.5px]">
                <div class="flex items-baseline gap-2">
                  <span class="text-base font-black leading-none" style="color:${grp.accent}">${grp.sumSeats} MV</span>
                  <span class="font-bold text-slate-600">%${grp.sumPct.toFixed(1)}</span>
                  <span class="font-bold ${sdCls}">${sdText}</span>
                </div>
                <span class="font-bold text-slate-700">${escapeHtml(majHit)}</span>
              </div>
              <div class="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span class="truncate"><strong class="text-slate-700">${escapeHtml(names)}</strong></span>
                <span class="shrink-0">81 İlde: <strong class="text-slate-800">${pStats.provLeadCount}</strong> 1. · <strong class="text-slate-800">${pStats.provSeatMajCount}</strong> MV çoğ.</span>
              </div>
              <div class="mt-1.5 pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-1.5">
                <span class="text-[9.5px] font-bold text-slate-500">Renk:</span>
                ${renderGroupColorPalette(grp)}
              </div>
            </div>
          `;
        };

        summaryStripHtml = `
          <div class="ui-strip px-3 py-2.5 space-y-2 text-[11px]">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
              ${renderGroupCard(barLeftGrp)}
              ${renderGroupCard(barRightGrp)}
            </div>
            <div>
              <div class="relative h-2.5 rounded-full overflow-hidden bg-slate-200/80 flex" aria-label="İki koalisyon grubu sandalye karşılaştırması">
                <div style="width:${pctL.toFixed(2)}%;background:${barLeftGrp.accent}" class="h-full transition-all duration-300"></div>
                <div style="width:${pctRem.toFixed(2)}%" class="h-full bg-slate-200/90 transition-all duration-300"></div>
                <div style="width:${pctR.toFixed(2)}%;background:${barRightGrp.accent}" class="h-full transition-all duration-300"></div>
                <div class="absolute top-0 bottom-0 w-0.5 bg-slate-900" style="left:${majLinePct.toFixed(2)}%" title="${majorityNum} MV salt çoğunluk"></div>
              </div>
              <div class="mt-1 flex items-center justify-between text-[9.5px] font-bold text-slate-500 tabular-nums">
                <span style="color:${barLeftGrp.accent}">${escapeHtml(barLeftGrp.name)}: ${sL} MV</span>
                <span class="text-slate-600">Tarafsız: ${remSeats} MV · Çoğunluk: ${majorityNum}</span>
                <span style="color:${barRightGrp.accent}">${escapeHtml(barRightGrp.name)}: ${sR} MV</span>
              </div>
            </div>
          </div>
        `;
      } else {
        const pStats = calcProvStats(coalData.selSet);
        const sd = coalData.seatDelta || 0;
        const sdText = sd === 0 ? '2023 ile aynı' : `2023 bazına göre ${sd > 0 ? '+' : '−'}${Math.abs(sd)} MV`;
        const sdCls = sd > 0 ? 'text-emerald-700' : sd < 0 ? 'text-rose-700' : 'text-slate-500';
        const selectedNames = coalData.selected.map((it) => it.name).join(' + ');
        summaryStripHtml = `
          <div class="ui-strip px-3 py-2 space-y-2 text-[11px]">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-baseline gap-2.5 min-w-0">
                <span class="text-base sm:text-lg font-black leading-none" style="color:${coalData.accent}">${coalData.sumSeats} / ${layoutSeatsCount} MV</span>
                <span class="font-bold text-slate-600">%${coalData.sumPct.toFixed(1)} Ulusal Oy</span>
                <span class="font-extrabold ${sdCls}">${sdText}</span>
                <span class="text-slate-500">Seçili: <strong class="text-slate-900">${escapeHtml(coalData.selected.length ? selectedNames : 'Seçim yapılmadı')}</strong></span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-slate-600 font-semibold">
                  81 İlde: <strong class="text-slate-900">${pStats.provLeadCount}</strong> ilde 1. sıra · <strong class="text-slate-900">${pStats.provSeatMajCount}</strong> ilde MV çoğunluğu
                </span>
                <button
                  type="button"
                  data-hc-coal-add-group="1"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-rose-300 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-[10px] font-bold transition cursor-pointer"
                  title="İkinci bir koalisyon grubu oluştur (maks. 2 grup)"
                >
                  + Grup 2 Ekle
                </button>
              </div>
            </div>
            <div class="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="hc-coal-grp-badge shrink-0" style="background:${coalData.accent}">1</span>
                <label class="text-[10px] font-bold text-slate-500 shrink-0" for="parliamentHcCoalRenameG1">Grup adı:</label>
                <input
                  id="parliamentHcCoalRenameG1"
                  type="text"
                  value="${escapeHtml(coalData.name)}"
                  data-hc-coal-rename-group="${escapeHtml(coalData.id)}"
                  maxlength="22"
                  placeholder="Grup 1"
                  class="min-w-0 w-36 sm:w-44 rounded-md bg-white border border-slate-200 hover:border-slate-300 focus:border-slate-500 focus:ring-2 focus:ring-slate-900/10 outline-none text-[11px] font-extrabold text-slate-900 px-2 py-0.5 transition"
                  title="Grup adını düzenle (Enter veya dışarı tıkla)"
                />
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-bold text-slate-500">Renk:</span>
                ${renderGroupColorPalette(coalData)}
              </div>
            </div>
          </div>
        `;
      }

      const chartHtml = typeof buildCoalitionMiniChartHtml === 'function'
        ? buildCoalitionMiniChartHtml(coalData.selected, coalData.sumSeats, coalData.sumPct, {
          title: `${coalData.name} — Pay Dağılımı`,
          subtitle: hasTwoCoalGroups
            ? 'Aktif gruptaki partilerin blok içi oy ve sandalye payları'
            : 'Partilerin koalisyon içi oy ve sandalye payları',
          accentColor: coalData.accent,
        })
        : '';

      const zeroSeatItems = (coalData.items || []).filter((it) => it.seats <= 0 && it.id !== 'diger');
      const zeroSeatStripHtml = zeroSeatItems.length
        ? (() => {
          const g1Col = g1Data ? g1Data.accent : '#4f46e5';
          const g2Col = g2Data ? g2Data.accent : '#e11d48';
          const actName = coalData.name;
          const chips = zeroSeatItems
            .map((it) => {
              const owner = ownerByPartyId[it.id] ?? -1;
              const isG1 = owner === 0;
              const isG2 = owner === 1;
              const inAct = coalSet.has(it.id);
              const chipStyle = isG1
                ? `background:${coalDarkenHex(g1Col, 0.58)};border-color:${g1Col};color:#ffffff`
                : isG2
                  ? `background:${coalDarkenHex(g2Col, 0.58)};border-color:${g2Col};color:#ffffff`
                  : '';
              const markHtml = hasTwoCoalGroups
                ? (isG1
                  ? `<span class="hc-coal-grp-badge" style="background:${g1Col}">1</span>`
                  : isG2
                    ? `<span class="hc-coal-grp-badge" style="background:${g2Col}">2</span>`
                    : '<span class="text-[9.5px] font-black text-slate-400">+</span>')
                : (inAct
                  ? '<span class="text-[9.5px] font-black text-white/90">✓</span>'
                  : '<span class="text-[9.5px] font-black text-slate-400">+</span>');
              const pctCls = (isG1 || isG2) ? 'text-white/80' : 'text-slate-500';
              const aUnit = allianceUnitByParty[it.id] || null;
              const allNote = aUnit ? ` (${aUnit.name} ile birlikte)` : '';
              const actionTxt = (inAct
                ? `${actName} grubundan çıkar`
                : (hasTwoCoalGroups && (isG1 || isG2))
                  ? `${isG1 ? g1Data.name : g2Data.name}'den ${actName} grubuna taşı`
                  : `${actName} grubuna ekle`) + allNote;
              return `
                <button
                  type="button"
                  data-hc-coal-toggle-party="${escapeHtml(it.id)}"
                  aria-pressed="${inAct ? 'true' : 'false'}"
                  class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10.5px] font-bold transition cursor-pointer ${
                    (isG1 || isG2) ? '' : 'bg-white hover:bg-slate-50 border-slate-200/90 text-slate-700'
                  }"
                  style="${chipStyle}"
                  title="${escapeHtml(`${it.fullName}: 0 MV (%${it.pct.toFixed(2)}) — ${actionTxt}`)}"
                >
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${it.color}"></span>
                  <span>${escapeHtml(it.name)}</span>
                  <span class="${pctCls} font-semibold tabular-nums">%${it.pct.toFixed(1)}</span>
                  ${markHtml}
                </button>
              `;
            })
            .join('');
          return `
            <div class="ui-inner-card px-3 py-2 flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-bold text-slate-500 mr-1 shrink-0" title="Vekil çıkaramayan ancak seçimde aktif olan partiler (oy payları ve il verileri koalisyona eklenir)">Meclis Dışı Aktif Partiler (0 MV):</span>
              ${chips}
            </div>
          `;
        })()
        : '';

      coalPanelContentEl.innerHTML = `
        ${summaryStripHtml}
        ${zeroSeatStripHtml}
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-start">
          <div class="xl:col-span-7 ui-inner-card p-3">
            ${chartHtml}
          </div>
          <div class="xl:col-span-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
            <div class="ui-inner-card p-2.5 space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-extrabold text-slate-900">En Az Partili ${majorityNum}+</span>
                <span class="text-[9.5px] text-slate-400">${escapeHtml(hasTwoCoalGroups ? `${coalData.name}'e uygular` : 'Tıklayınca uygular')}</span>
              </div>
              <div class="space-y-1">${renderPanelPresets(min301, `${majorityNum}+ kombinasyonu oluşmadı.`)}</div>
            </div>
            <div class="ui-inner-card p-2.5 space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-extrabold text-slate-900">En Az Partili ${referendumNum}+</span>
                <span class="text-[9.5px] text-slate-400">${escapeHtml(hasTwoCoalGroups ? `${coalData.name}'e uygular` : 'Tıklayınca uygular')}</span>
              </div>
              <div class="space-y-1">${renderPanelPresets(min360, `${referendumNum}+ kombinasyonu oluşmadı.`)}</div>
            </div>
          </div>
        </div>
      `;
    }
  }

  const getThresholdAngle = (count) => {
    const seats = layout.seats || [];
    if (count > 0 && count < seats.length) {
      return (seats[count - 1].angle + seats[count].angle) / 2;
    }
    const startAngle = Math.PI - 0.018;
    const endAngle = 0.018;
    const frac = Math.max(0, Math.min(1, count / Math.max(1, layoutSeatsCount)));
    return startAngle - frac * (startAngle - endAngle);
  };

  const rawSide = state.parliamentDiagramThresholdSide;
  const thrMode = rawSide === 'left' ? 'left' : rawSide === 'right' ? 'right' : 'auto';
  const thrSide = thrMode === 'auto'
    ? resolveAutoThresholdSide(centerEntity, layout, seatMeta, sim)
    : thrMode;
  document.querySelectorAll('.hc-thr-side-btn').forEach((btn) => {
    const btnSide = btn.getAttribute('data-hc-thr-side');
    const active = btnSide === thrMode;
    btn.className = active
      ? 'hc-thr-side-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white transition cursor-pointer'
      : 'hc-thr-side-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (btnSide === 'auto') {
      btn.setAttribute(
        'title',
        `Oto: ortadaki yapının çoğunluğunun tersi (${thrSide === 'left' ? 'şu an Sol' : 'şu an Sağ'})`
      );
    }
  });

  const hcSvgSig = [
    mode,
    layoutSeatsCount,
    state.parliamentDiagramOrderMode || 'seats',
    orderedIds.join(','),
    thrSide,
    isCoalMode ? 1 : 0,
    groupCoalLeft ? 1 : 0,
    showCoalOnDiagram ? 1 : 0,
    dimNonCoal ? 1 : 0,
    defaultCountTxt,
    defaultCountFill,
    defaultLabelTxt,
    defaultSubTxt,
    groups.map((g) => `${g.id}:${g.seats}:${g.color}:${g.g1Seats}:${g.g2Seats}:${g.pct.toFixed(2)}`).join(';'),
    coalGroups.map((g) => `${g.id}:${g.name}:${g.accent}:${g.sumSeats}`).join(';'),
  ].join('|');

  const hcHidden = Boolean(stageWrapEl && stageWrapEl.classList && stageWrapEl.classList.contains('hidden') && !opts?.force);
  const hcSameSig = Boolean(!hcHidden && !opts?.force && svg.__hcRenderSig === hcSvgSig && typeof svg.querySelector === 'function' && svg.querySelector('#parliamentHcSeatsG'));

  if (!hcHidden && !hcSameSig) {
  const buildThresholdsHtml = () => {
    const rLineIn = layout.rInner - 10;
    const rLineOut = layout.rOuter + 14;
    const rBadge = layout.rOuter + 24.5;
    const renderOne = (t, theta, titleTxt, sideKey) => {
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const x1 = layout.cx + rLineIn * cos;
      const y1 = layout.cy - rLineIn * sin;
      const x2 = layout.cx + rLineOut * cos;
      const y2 = layout.cy - rLineOut * sin;
      const bx = Math.max(20, Math.min(580, layout.cx + rBadge * cos));
      const by = Math.max(9, Math.min(308, layout.cy - rBadge * sin));
      const rectW = String(t.count).length >= 3 ? 34 : 28;
      const rectH = 14.5;
      return `
        <g class="hc-threshold" data-hc-threshold="${t.key}" data-hc-side="${sideKey}">
          <title>${escapeHtml(titleTxt)}</title>
          <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(255,255,255,0.86)" stroke-width="3.2" stroke-linecap="round" />
          <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${t.color}" stroke-opacity="${t.strokeOpacity}" stroke-width="${t.width}" stroke-linecap="round" />
          <rect x="${(bx - rectW / 2).toFixed(1)}" y="${(by - rectH / 2).toFixed(1)}" width="${rectW}" height="${rectH}" rx="7.25" fill="${t.color}" stroke="rgba(255,255,255,0.85)" stroke-width="0.9" />
          <text x="${bx.toFixed(1)}" y="${(by + 3.2).toFixed(1)}" text-anchor="middle" font-size="8.6" font-weight="800" fill="#ffffff" style="font-variant-numeric:tabular-nums">${t.count}</text>
        </g>
      `;
    };
    return thresholds
      .map((t) => {
        const theta = getThresholdAngle(t.count);
        if (t.key === 'majority') {
          return renderOne(t, theta, `${t.count} MV · ${t.label}`, 'center');
        }
        if (thrSide === 'left') {
          return renderOne(t, Math.PI - theta, `${t.count} MV (sağdan) · ${t.label}`, 'left');
        }
        return renderOne(t, theta, `${t.count} MV (soldan) · ${t.label}`, 'right');
      })
      .join('');
  };

  const arcPath = (cx, cy, r) => {
    const x1 = (cx - r).toFixed(1);
    const x2 = (cx + r).toFixed(1);
    const y = cy.toFixed(1);
    return `M ${x1} ${y} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x2} ${y}`;
  };
  const bandPath = (cx, cy, rOut, rIn) => {
    const xo1 = (cx - rOut).toFixed(1);
    const xo2 = (cx + rOut).toFixed(1);
    const xi1 = (cx + rIn).toFixed(1);
    const xi2 = (cx - rIn).toFixed(1);
    const y = cy.toFixed(1);
    return `M ${xo1} ${y} A ${rOut.toFixed(1)} ${rOut.toFixed(1)} 0 0 1 ${xo2} ${y} L ${xi1} ${y} A ${rIn.toFixed(1)} ${rIn.toFixed(1)} 0 0 0 ${xi2} ${y} Z`;
  };
  const spokeLines = [30, 60, 120, 150]
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const r1 = layout.rInner - 10;
      const r2 = layout.rOuter + 11;
      const x1 = (layout.cx - Math.cos(rad) * r1).toFixed(1);
      const y1 = (layout.cy - Math.sin(rad) * r1).toFixed(1);
      const x2 = (layout.cx - Math.cos(rad) * r2).toFixed(1);
      const y2 = (layout.cy - Math.sin(rad) * r2).toFixed(1);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
    })
    .join('');
  const rBandOuter = layout.rOuter + 11;
  const rBandInner = layout.rInner - 11;
  const rMid = (layout.rInner + layout.rOuter) / 2;
  const rPodium = layout.rInner - 18;

  const buildGroupArcsHtml = () => {
    if (!showCoalOnDiagram || !groupCoalLeft) return '';
    const rArc = layout.rOuter + 11.2;
    const rSheen = rArc + 1.15;
    const rTickIn = layout.rOuter + 5.2;
    const rTickOut = rArc - 2.6;
    const defsParts = [
      '<filter id="hcCoalArcShadow" x="-6%" y="-8%" width="112%" height="122%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.6" flood-color="#0f172a" flood-opacity="0.22" /></filter>',
    ];
    const drawArc = (startCount, endCount, color, labelTxt, gradKey) => {
      if (endCount <= startCount) return '';
      const t1 = getThresholdAngle(Math.max(0, startCount));
      const t2 = getThresholdAngle(Math.min(layoutSeatsCount, endCount));
      const span = Math.abs(t1 - t2);
      if (span < 0.004) return '';
      const safeCol = sanitizeCoalGroupColor(color, '#4f46e5');
      const colDeep = coalDarkenHex(safeCol, 0.82);
      const colBright = coalLightenHex(safeCol, 0.24);
      const gradId = `hcCoalArcGrad_${gradKey}`;
      const x1 = layout.cx + rArc * Math.cos(t1);
      const y1 = layout.cy - rArc * Math.sin(t1);
      const x2 = layout.cx + rArc * Math.cos(t2);
      const y2 = layout.cy - rArc * Math.sin(t2);
      const sx1 = layout.cx + rSheen * Math.cos(t1);
      const sy1 = layout.cy - rSheen * Math.sin(t1);
      const sx2 = layout.cx + rSheen * Math.cos(t2);
      const sy2 = layout.cy - rSheen * Math.sin(t2);
      const tx1a = layout.cx + rTickIn * Math.cos(t1);
      const ty1a = layout.cy - rTickIn * Math.sin(t1);
      const tx1b = layout.cx + rTickOut * Math.cos(t1);
      const ty1b = layout.cy - rTickOut * Math.sin(t1);
      const tx2a = layout.cx + rTickIn * Math.cos(t2);
      const ty2a = layout.cy - rTickIn * Math.sin(t2);
      const tx2b = layout.cx + rTickOut * Math.cos(t2);
      const ty2b = layout.cy - rTickOut * Math.sin(t2);
      const arcD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rArc.toFixed(1)} ${rArc.toFixed(1)} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const sheenD = `M ${sx1.toFixed(1)} ${sy1.toFixed(1)} A ${rSheen.toFixed(1)} ${rSheen.toFixed(1)} 0 0 1 ${sx2.toFixed(1)} ${sy2.toFixed(1)}`;
      defsParts.push(
        `<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}">
          <stop offset="0%" stop-color="${colDeep}" />
          <stop offset="48%" stop-color="${safeCol}" />
          <stop offset="100%" stop-color="${colBright}" />
        </linearGradient>`
      );
      const capsHtml = span >= 0.045
        ? `<circle class="hc-coal-arc-cap" cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="1.35" fill="#ffffff" fill-opacity="0.92" />
           <circle class="hc-coal-arc-cap" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="1.35" fill="#ffffff" fill-opacity="0.92" />`
        : '';
      return `
        <g class="hc-coal-group-arc" filter="url(#hcCoalArcShadow)">
          <title>${escapeHtml(labelTxt)}</title>
          <path class="hc-coal-arc-glow" d="${arcD}" fill="none" stroke="${safeCol}" stroke-width="10.4" stroke-linecap="round" opacity="0.14" />
          <line class="hc-coal-arc-tick-casing" x1="${tx1a.toFixed(1)}" y1="${ty1a.toFixed(1)}" x2="${tx1b.toFixed(1)}" y2="${ty1b.toFixed(1)}" stroke="rgba(255,255,255,0.92)" stroke-width="3.2" stroke-linecap="round" />
          <line class="hc-coal-arc-tick-casing" x1="${tx2a.toFixed(1)}" y1="${ty2a.toFixed(1)}" x2="${tx2b.toFixed(1)}" y2="${ty2b.toFixed(1)}" stroke="rgba(255,255,255,0.92)" stroke-width="3.2" stroke-linecap="round" />
          <line class="hc-coal-arc-tick" x1="${tx1a.toFixed(1)}" y1="${ty1a.toFixed(1)}" x2="${tx1b.toFixed(1)}" y2="${ty1b.toFixed(1)}" stroke="${safeCol}" stroke-width="1.65" stroke-linecap="round" opacity="0.92" />
          <line class="hc-coal-arc-tick" x1="${tx2a.toFixed(1)}" y1="${ty2a.toFixed(1)}" x2="${tx2b.toFixed(1)}" y2="${ty2b.toFixed(1)}" stroke="${safeCol}" stroke-width="1.65" stroke-linecap="round" opacity="0.92" />
          <path class="hc-coal-arc-casing" d="${arcD}" fill="none" stroke="rgba(255,255,255,0.95)" stroke-width="8.4" stroke-linecap="round" />
          <path class="hc-coal-arc-band" d="${arcD}" fill="none" stroke="url(#${gradId})" stroke-width="5.8" stroke-linecap="round" opacity="0.98" />
          <path class="hc-coal-arc-sheen" d="${sheenD}" fill="none" stroke="rgba(255,255,255,0.44)" stroke-width="1.35" stroke-linecap="round" />
          ${capsHtml}
        </g>
      `;
    };
    const parts = [];
    if (hasTwoCoalGroups) {
      if (leftCoalGroup && leftCoalTotalSeats > 0) {
        parts.push(drawArc(0, leftCoalTotalSeats, leftCoalGroup.accent, `${leftCoalGroup.name}: ${leftCoalGroup.sumSeats} MV`, 'left'));
      }
      if (rightCoalGroup && rightCoalTotalSeats > 0) {
        parts.push(drawArc(layoutSeatsCount - rightCoalTotalSeats, layoutSeatsCount, rightCoalGroup.accent, `${rightCoalGroup.name}: ${rightCoalGroup.sumSeats} MV`, 'right'));
      }
    } else if (g1Data && g1TotalSeats > 0) {
      parts.push(drawArc(0, g1TotalSeats, g1Data.accent, `${g1Data.name}: ${g1Data.sumSeats} MV`, 'single'));
    }
    if (!parts.length) return '';
    return `<defs>${defsParts.join('')}</defs>${parts.join('')}`;
  };

  const canReuseSeats =
    svg.__hcLayoutCount === layoutSeatsCount &&
    typeof svg.querySelector === 'function' &&
    Boolean(svg.querySelector('#parliamentHcSeatsG')) &&
    Boolean(svg.querySelector('#parliamentHcGroupArcsG')) &&
    Boolean(svg.querySelector('#parliamentHcThresholdsG'));

  const seatDelayMs = (idx) => {
    const ratio = layout.seats.length > 1 ? idx / (layout.seats.length - 1) : 0;
    return Math.round(ratio * 260);
  };

  const seatCoalTitleHint = (g) => {
    if (!g) return '';
    if (isCoalMode) {
      const actName = activeCoalGroup ? activeCoalGroup.name : 'Koalisyon';
      const aUnit = g.kind === 'party' ? (allianceUnitByParty[g.rawId] || null) : null;
      const allNote = aUnit ? ` (${aUnit.name} ile birlikte)` : '';
      if (g.inCoalAll) return ` · ${actName} grubundan çıkarmak için tıklayın${allNote}`;
      if (hasTwoCoalGroups && (g.coalOwner === 'g1' || g.coalOwner === 'g2')) {
        const other = g.coalOwner === 'g1' ? g1Data : g2Data;
        return ` · ${other.name} grubunda (${actName} grubuna taşımak için tıklayın${allNote})`;
      }
      return ` · ${actName} grubuna eklemek için tıklayın${allNote}`;
    }
    if (showCoalOnDiagram) {
      if (g.coalOwner === 'g1' && g1Data) return ` · ${g1Data.name} grubunda`;
      if (g.coalOwner === 'g2' && g2Data) return ` · ${g2Data.name} grubunda`;
      if (g.coalOwner === 'mixed') return ' · İki grupta da üyesi var';
      if (g.coalOwner === 'g1p' && g1Data) return ` · Kısmen ${g1Data.name} grubunda`;
      if (g.coalOwner === 'g2p' && g2Data) return ` · Kısmen ${g2Data.name} grubunda`;
    }
    return '';
  };

  if (!canReuseSeats) {
    const dotsHtml = layout.seats
      .map((pt, idx) => {
        const g = seatMeta[idx];
        const delayStyle = `style="--hc-delay:${seatDelayMs(idx)}ms${g && dimNonCoal && !g.inCoalSeat ? ';opacity:0.17' : ''}"`;
        if (!g) {
          return `<circle class="hc-seat hc-seat-enter" ${delayStyle} data-hc-idx="${idx}" data-hc-group="" data-hc-kind="" data-hc-raw="" data-hc-coal="" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${layout.seatRadius.toFixed(2)}" fill="#cbd5e1" fill-opacity="0.5" stroke="#94a3b8" stroke-opacity="0.22" stroke-width="0.45"><title></title></circle>`;
        }
        const coalCls = isCoalMode && showCoalOnDiagram && g.inCoalSeat ? ' hc-seat-coal-on' : '';
        const coalAttr = showCoalOnDiagram ? (g.inCoalSeat ? (g.coalSlot === 1 ? '2' : '1') : '0') : '';
        const titleText = `${g.label}: ${g.seats} MV (%${g.pct.toFixed(2)})${seatCoalTitleHint(g)}`;
        return `<circle class="hc-seat hc-seat-enter cursor-pointer${coalCls}" ${delayStyle} data-hc-idx="${idx}" data-hc-group="${escapeHtml(g.id)}" data-hc-kind="${g.kind}" data-hc-raw="${escapeHtml(g.rawId)}" data-hc-coal="${coalAttr}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${layout.seatRadius.toFixed(2)}" fill="${g.color}" stroke="${isCoalMode && showCoalOnDiagram && g.inCoalSeat ? 'rgba(255,255,255,0.88)' : 'rgba(15,23,42,0.16)'}" stroke-width="${isCoalMode && showCoalOnDiagram && g.inCoalSeat ? '0.92' : '0.5'}"><title>${escapeHtml(titleText)}</title></circle>`;
      })
      .join('');

    svg.innerHTML = `
      <defs>
        <radialGradient id="hcArchBandGrad" cx="50%" cy="100%" r="100%">
          <stop offset="36%" stop-color="#e2e8f0" stop-opacity="0.34" />
          <stop offset="72%" stop-color="#f8fafc" stop-opacity="0.72" />
          <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0.28" />
        </radialGradient>
        <radialGradient id="hcPodiumGrad" cx="50%" cy="22%" r="86%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.96" />
          <stop offset="68%" stop-color="#f1f5f9" stop-opacity="0.90" />
          <stop offset="100%" stop-color="#e2e8f0" stop-opacity="0.78" />
        </radialGradient>
        <linearGradient id="hcRimGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#94a3b8" stop-opacity="0.18" />
          <stop offset="50%" stop-color="#475569" stop-opacity="0.38" />
          <stop offset="100%" stop-color="#94a3b8" stop-opacity="0.18" />
        </linearGradient>
        <linearGradient id="hcDividerGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0f172a" stop-opacity="0.62" />
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.18" />
        </linearGradient>
        <filter id="hcSeatGroupShadow" x="-4%" y="-6%" width="108%" height="116%">
          <feDropShadow dx="0" dy="1.2" stdDeviation="1.4" flood-color="#0f172a" flood-opacity="0.20" />
        </filter>
      </defs>
      <g pointer-events="none">
        <path d="${bandPath(layout.cx, layout.cy, rBandOuter, rBandInner)}" fill="url(#hcArchBandGrad)" stroke="url(#hcRimGrad)" stroke-width="0.9" />
        <path d="${arcPath(layout.cx, layout.cy, rMid)}" fill="none" stroke="#64748b" stroke-opacity="0.16" stroke-width="0.75" stroke-dasharray="3 4" />
        <path d="${arcPath(layout.cx, layout.cy, layout.rOuter + 17)}" fill="none" stroke="#64748b" stroke-opacity="0.18" stroke-width="0.75" stroke-dasharray="1.5 5" />
        <g stroke="#64748b" stroke-opacity="0.14" stroke-width="0.75" stroke-dasharray="2 3">${spokeLines}</g>
        <path d="${arcPath(layout.cx, layout.cy, rPodium)} L ${(layout.cx - rPodium).toFixed(1)} ${layout.cy.toFixed(1)} Z" fill="url(#hcPodiumGrad)" stroke="#cbd5e1" stroke-opacity="0.8" stroke-width="0.9" />
        <line x1="${(layout.cx - rBandOuter - 8).toFixed(1)}" y1="${layout.cy.toFixed(1)}" x2="${(layout.cx + rBandOuter + 8).toFixed(1)}" y2="${layout.cy.toFixed(1)}" stroke="#94a3b8" stroke-opacity="0.32" stroke-width="0.9" />
      </g>
      <g id="parliamentHcSeatsG" filter="url(#hcSeatGroupShadow)">${dotsHtml}</g>
      <g id="parliamentHcGroupArcsG" pointer-events="none">${buildGroupArcsHtml()}</g>
      <g id="parliamentHcThresholdsG" pointer-events="none">${buildThresholdsHtml()}</g>
      <g id="parliamentHcCenterG" pointer-events="none">
        <text id="parliamentHcCenterCount" x="300" y="242" text-anchor="middle" font-size="${defaultCountSize}" font-weight="900" fill="${defaultCountFill}" style="font-variant-numeric:tabular-nums">${escapeHtml(defaultCountTxt)}</text>
        <text id="parliamentHcCenterLabel" x="300" y="264" text-anchor="middle" font-size="${defaultLabelSize}" font-weight="800" fill="#334155">${escapeHtml(defaultLabelTxt)}</text>
        <text id="parliamentHcCenterSub" x="300" y="281" text-anchor="middle" font-size="10.5" font-weight="600" fill="#64748b">${escapeHtml(defaultSubTxt)}</text>
      </g>
    `;
    svg.__hcLayoutCount = layoutSeatsCount;
  } else {
    // Mevcut 600 koltuk düğümünü koru -> CSS fill geçişi ve değişen koltuklarda akıcı dalga animasyonu oynat
    const arcsG = svg.querySelector('#parliamentHcGroupArcsG');
    if (arcsG) arcsG.innerHTML = buildGroupArcsHtml();
    const thrG = svg.querySelector('#parliamentHcThresholdsG');
    if (thrG) thrG.innerHTML = buildThresholdsHtml();

    const prevDefs = svg.__hcDefaults || {};
    const defsChanged =
      prevDefs.count !== defaultCountTxt ||
      prevDefs.label !== defaultLabelTxt ||
      prevDefs.sub !== defaultSubTxt ||
      prevDefs.fill !== defaultCountFill ||
      prevDefs.size !== defaultCountSize ||
      prevDefs.labelSize !== defaultLabelSize;

    const countEl = svg.querySelector('#parliamentHcCenterCount');
    const labelEl = svg.querySelector('#parliamentHcCenterLabel');
    const subEl = svg.querySelector('#parliamentHcCenterSub');
    if (countEl) {
      countEl.textContent = defaultCountTxt;
      countEl.setAttribute('fill', defaultCountFill);
      countEl.setAttribute('font-size', String(defaultCountSize));
    }
    if (labelEl) {
      labelEl.textContent = defaultLabelTxt;
      labelEl.setAttribute('font-size', String(defaultLabelSize));
    }
    if (subEl) subEl.textContent = defaultSubTxt;

    if (defsChanged) {
      const centerG = svg.querySelector('#parliamentHcCenterG');
      if (centerG && centerG.classList) {
        centerG.classList.remove('hc-center-swap');
        const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
        schedule(() => centerG.classList.add('hc-center-swap'));
      }
    }

    const seatsG = svg.querySelector('#parliamentHcSeatsG');
    const circles = seatsG ? seatsG.querySelectorAll('circle.hc-seat') : [];
    const shifted = [];
    circles.forEach((c, idx) => {
      const g = seatMeta[idx];
      const prevGroup = c.getAttribute('data-hc-group') || '';
      const prevFill = c.getAttribute('fill') || '';
      const prevCoal = c.getAttribute('data-hc-coal') || '';
      const nextGroup = g ? g.id : '';
      const nextFill = g ? g.color : '#cbd5e1';
      const nextCoal = g && showCoalOnDiagram ? (g.inCoalSeat ? (g.coalSlot === 1 ? '2' : '1') : '0') : '';

      if (c.classList) {
        c.classList.remove('hc-seat-enter', 'hc-seat-shift', 'hc-seat-clicked', 'hc-seat-coal-on', 'hc-seat-mode-wave');
      }

      if (!g) {
        c.setAttribute('data-hc-group', '');
        c.setAttribute('data-hc-kind', '');
        c.setAttribute('data-hc-raw', '');
        c.setAttribute('data-hc-coal', '');
        c.setAttribute('fill', '#cbd5e1');
        c.setAttribute('fill-opacity', '0.5');
        c.setAttribute('stroke', '#94a3b8');
        c.setAttribute('stroke-opacity', '0.22');
        c.setAttribute('stroke-width', '0.45');
        if (c.style) c.style.opacity = '';
        if (c.classList) c.classList.remove('cursor-pointer');
        const t = c.querySelector('title');
        if (t) t.textContent = '';
      } else {
        c.setAttribute('data-hc-group', g.id);
        c.setAttribute('data-hc-kind', g.kind);
        c.setAttribute('data-hc-raw', g.rawId);
        c.setAttribute('data-hc-coal', nextCoal);
        c.setAttribute('fill', g.color);
        c.setAttribute('fill-opacity', '1');
        if (isCoalMode && showCoalOnDiagram && g.inCoalSeat) {
          c.setAttribute('stroke', 'rgba(255,255,255,0.88)');
          c.setAttribute('stroke-opacity', '1');
          c.setAttribute('stroke-width', '0.92');
          if (c.classList) c.classList.add('hc-seat-coal-on');
          if (c.style) c.style.opacity = '1';
        } else if (dimNonCoal) {
          c.setAttribute('stroke', 'rgba(15,23,42,0.16)');
          c.setAttribute('stroke-opacity', '1');
          c.setAttribute('stroke-width', '0.5');
          if (c.style) c.style.opacity = '0.17';
        } else {
          c.setAttribute('stroke', 'rgba(15,23,42,0.16)');
          c.setAttribute('stroke-opacity', '1');
          c.setAttribute('stroke-width', '0.5');
          if (c.style) c.style.opacity = '1';
        }
        if (c.classList) c.classList.add('cursor-pointer');
        const titleText = `${g.label}: ${g.seats} MV (%${g.pct.toFixed(2)})${seatCoalTitleHint(g)}`;
        const t = c.querySelector('title');
        if (t) t.textContent = titleText;
      }

      if (coalActiveChanged) {
        if (c.style && typeof c.style.setProperty === 'function') {
          c.style.setProperty('--hc-delay', `${Math.round((idx / Math.max(1, circles.length)) * 210)}ms`);
        }
        shifted.push(c);
      } else if (prevGroup !== nextGroup || prevFill.toLowerCase() !== nextFill.toLowerCase() || prevCoal !== nextCoal) {
        if (c.style && typeof c.style.setProperty === 'function') {
          c.style.setProperty('--hc-delay', `${Math.min(240, Math.round((shifted.length % 36) * 6 + (idx / Math.max(1, circles.length)) * 100))}ms`);
        }
        shifted.push(c);
      }
    });

    if (coalActiveChanged && svg.classList) {
      svg.classList.remove('hc-svg-mode-swap');
      const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
      schedule(() => svg.classList.add('hc-svg-mode-swap'));
    }

    if (shifted.length > 0) {
      const waveCls = coalActiveChanged ? 'hc-seat-mode-wave' : 'hc-seat-shift';
      const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
      schedule(() => {
        shifted.forEach((c) => {
          if (c.classList) c.classList.add(waveCls);
        });
      });
    }
  }
  svg.__hcRenderSig = hcSvgSig;
  } else if (hcHidden) {
    svg.__hcRenderSig = null;
  }

  svg.__hcGroups = groupByKey;
  svg.__hcCoalMode = isCoalMode;
  svg.__hcCoalActive = showCoalOnDiagram;
  svg.__hcCoalDim = dimNonCoal;
  if (typeof svg.setAttribute === 'function') {
    svg.setAttribute('data-hc-coal-dim', dimNonCoal ? '1' : '0');
  }
  svg.__hcCoalMeta = {
    hasTwo: hasTwoCoalGroups,
    activeSlot: activeCoalGroup ? activeCoalGroup.slot : 0,
    activeName: activeCoalGroup ? activeCoalGroup.name : 'Koalisyon',
    g1Name: g1Data ? g1Data.name : 'Grup 1',
    g2Name: g2Data ? g2Data.name : 'Grup 2',
  };
  svg.__hcDefaults = { count: defaultCountTxt, fill: defaultCountFill, size: defaultCountSize, label: defaultLabelTxt, labelSize: defaultLabelSize, sub: defaultSubTxt };

  if (!svg.__hcEventsBound) {
    svg.__hcEventsBound = true;
    let activeKey = null;

    const triggerCenterSwap = () => {
      const centerG = svg.querySelector('#parliamentHcCenterG');
      if (!centerG || !centerG.classList) return;
      centerG.classList.remove('hc-center-swap');
      const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
      schedule(() => centerG.classList.add('hc-center-swap'));
    };

    const syncLegendActive = (key) => {
      const leg = document.getElementById('parliamentHcLegend');
      if (!leg) return;
      leg.querySelectorAll('button[data-hc-group]').forEach((btn) => {
        if (btn.classList) {
          btn.classList.toggle('is-active', Boolean(key && btn.getAttribute('data-hc-group') === key));
        }
      });
    };

    const isCoalSeatOn = (c) => {
      const v = c.getAttribute('data-hc-coal');
      return v === '1' || v === '2';
    };

    const restoreBaseSeats = () => {
      const coalDim = Boolean(svg.__hcCoalDim);
      svg.querySelectorAll('circle.hc-seat').forEach((c) => {
        const hasGroup = Boolean(c.getAttribute('data-hc-group'));
        if (!hasGroup) {
          c.style.opacity = '';
          return;
        }
        if (coalDim) {
          c.style.opacity = isCoalSeatOn(c) ? '1' : '0.17';
        } else {
          c.style.opacity = '1';
        }
      });
    };

    const restoreDefaultCenter = () => {
      const defs = svg.__hcDefaults || { count: '600', fill: '#0f172a', size: 40, label: 'TBMM', labelSize: 12.5, sub: '' };
      const countEl = svg.querySelector('#parliamentHcCenterCount');
      const labelEl = svg.querySelector('#parliamentHcCenterLabel');
      const subEl = svg.querySelector('#parliamentHcCenterSub');
      if (countEl) {
        countEl.textContent = defs.count;
        countEl.setAttribute('fill', defs.fill || '#0f172a');
        countEl.setAttribute('font-size', String(defs.size || 40));
      }
      if (labelEl) {
        labelEl.textContent = defs.label;
        labelEl.setAttribute('font-size', String(defs.labelSize || 12.5));
      }
      if (subEl) subEl.textContent = defs.sub;
    };

    const applyHighlight = (key) => {
      if (activeKey === key) return;
      activeKey = key;
      svg.__hcActiveKey = key;
      const gMap = svg.__hcGroups || {};
      const coalModeOn = Boolean(svg.__hcCoalMode);
      const coalActive = Boolean(svg.__hcCoalActive);
      const cMeta = svg.__hcCoalMeta || { hasTwo: false, activeSlot: 0, activeName: 'Koalisyon', g1Name: 'Grup 1', g2Name: 'Grup 2' };
      const countEl = svg.querySelector('#parliamentHcCenterCount');
      const labelEl = svg.querySelector('#parliamentHcCenterLabel');
      const subEl = svg.querySelector('#parliamentHcCenterSub');
      const seats = svg.querySelectorAll('circle.hc-seat');
      syncLegendActive(key);
      if (!key || !gMap[key]) {
        restoreBaseSeats();
        restoreDefaultCenter();
        triggerCenterSwap();
        return;
      }
      const g = gMap[key];
      if (countEl) countEl.setAttribute('font-size', '40');
      if (labelEl) labelEl.setAttribute('font-size', '12.5');
      if (coalModeOn) {
        seats.forEach((c) => {
          const gId = c.getAttribute('data-hc-group');
          if (!gId) return;
          if (gId === key) {
            c.style.opacity = g.inCoalAll ? '1' : '0.88';
          } else {
            c.style.opacity = isCoalSeatOn(c) ? '0.62' : '0.12';
          }
        });
        const otherOwner = g.coalOwner === 'g1' && cMeta.activeSlot === 1
          ? cMeta.g1Name
          : g.coalOwner === 'g2' && cMeta.activeSlot === 0
            ? cMeta.g2Name
            : null;
        const actionShort = g.inCoalAll ? 'Çıkar −' : otherOwner ? `Taşı → ${cMeta.activeName}` : 'Ekle +';
        const actionLong = g.inCoalAll
          ? `${cMeta.activeName} grubundan çıkar`
          : otherOwner
            ? `${otherOwner}'den ${cMeta.activeName} grubuna taşı`
            : `${cMeta.activeName} grubuna ekle`;
        if (countEl) { countEl.textContent = String(g.seats); countEl.setAttribute('fill', g.color || '#0f172a'); }
        if (labelEl) labelEl.textContent = `${g.short || g.label} (${actionShort})`;
        if (subEl) subEl.textContent = `${g.label} · %${g.pct.toFixed(2)} · Tıklayınca ${actionLong}`;
      } else if (coalActive) {
        seats.forEach((c) => {
          const gId = c.getAttribute('data-hc-group');
          if (!gId) return;
          c.style.opacity = gId === key ? '1' : '0.18';
        });
        const coalNote = g.coalOwner === 'g1'
          ? ` · ${cMeta.g1Name}'de`
          : g.coalOwner === 'g2'
            ? ` · ${cMeta.g2Name}'de`
            : g.coalOwner === 'mixed'
              ? ' · İki grupta da üye'
              : g.coalOwner === 'g1p'
                ? ` · Kısmen ${cMeta.g1Name}'de`
                : g.coalOwner === 'g2p'
                  ? ` · Kısmen ${cMeta.g2Name}'de`
                  : '';
        if (countEl) { countEl.textContent = String(g.seats); countEl.setAttribute('fill', g.color || '#0f172a'); }
        if (labelEl) labelEl.textContent = g.short || g.label;
        if (subEl) subEl.textContent = `${g.label} · %${g.pct.toFixed(2)}${coalNote}`;
      } else {
        seats.forEach((c) => {
          const gId = c.getAttribute('data-hc-group');
          if (!gId) return;
          c.style.opacity = gId === key ? '1' : '0.18';
        });
        if (countEl) { countEl.textContent = String(g.seats); countEl.setAttribute('fill', g.color || '#0f172a'); }
        if (labelEl) labelEl.textContent = g.short || g.label;
        if (subEl) subEl.textContent = `${g.label} · %${g.pct.toFixed(2)}`;
      }
      triggerCenterSwap();
    };

    const pulseClickedGroup = (groupKey) => {
      const seats = svg.querySelectorAll('circle.hc-seat');
      seats.forEach((c) => {
        if (c.classList) c.classList.remove('hc-seat-clicked');
      });
      if (!groupKey) return;
      const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
      schedule(() => {
        seats.forEach((c) => {
          const gId = c.getAttribute('data-hc-group');
          if (!gId) return;
          if (gId === groupKey) {
            c.style.opacity = '1';
            if (c.classList) c.classList.add('hc-seat-clicked');
          } else {
            c.style.opacity = '0.22';
          }
        });
      });
    };

    svg.__hcApplyHighlight = applyHighlight;
    svg.__hcPulseClickedGroup = pulseClickedGroup;
    svg.__hcResetClickedState = () => {
      activeKey = null;
      syncLegendActive(null);
      restoreDefaultCenter();
      svg.querySelectorAll('circle.hc-seat').forEach((c) => {
        if (c.classList) c.classList.remove('hc-seat-clicked');
      });
      restoreBaseSeats();
    };

    svg.addEventListener('mouseover', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('circle.hc-seat') : null;
      const gId = target ? target.getAttribute('data-hc-group') : null;
      applyHighlight(gId || null);
    });
    svg.addEventListener('mouseleave', () => {
      if (!_dpdModalState.open) applyHighlight(null);
    });
    svg.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('circle.hc-seat') : null;
      if (!target) return;
      const kind = target.getAttribute('data-hc-kind');
      const rawId = target.getAttribute('data-hc-raw');
      const gKey = target.getAttribute('data-hc-group');
      if (!rawId) return;
      if (svg.__hcCoalMode && !e.shiftKey) {
        activeKey = null;
        toggleDiagramCoalitionEntity(kind || 'party', rawId, state.sim);
        return;
      }
      if (typeof svg.__hcPulseClickedGroup === 'function') {
        svg.__hcPulseClickedGroup(gKey);
      }
      openDiagramPartyDetailModal(kind || 'party', rawId);
    });
  } else if (typeof svg.__hcApplyHighlight === 'function') {
    svg.__hcApplyHighlight(null);
  }

  const legEl = document.getElementById('parliamentHcLegend');
  if (legEl) {
    if (!hcHidden && (opts?.force || legEl.__hcLegSig !== hcSvgSig)) {
      legEl.__hcLegSig = hcSvgSig;
      if (groups.length === 0) {
        legEl.innerHTML = '<span class="text-slate-400 font-semibold">Henüz meclis dağılımı hesaplanmadı.</span>';
      } else {
      const thresholdKeyHtml = thresholds.length
        ? `<span class="hidden sm:inline-block w-px h-3.5 bg-slate-300/80 mx-1 shrink-0" aria-hidden="true"></span>` +
          thresholds
            .map(
              (t) => `
                <span class="inline-flex items-center gap-1 text-[9.5px] font-bold text-slate-600 shrink-0" title="${escapeHtml(`${t.count} MV · ${t.label}`)}">
                  <span class="inline-block w-3 border-t-2" style="border-color:${t.color}"></span>
                  <span class="tabular-nums" style="color:${t.color}">${t.count}</span>
                  <span class="font-semibold text-slate-500">${escapeHtml(t.short)}</span>
                </span>
              `
            )
            .join('')
        : '';
      legEl.innerHTML = groups
        .map((g, gIdx) => {
          const delayAttr = coalActiveChanged ? ` style="--hc-chip-delay:${Math.min(200, gIdx * 22)}ms"` : '';
          if (showCoalOnDiagram) {
            const isG2Solid = g.coalOwner === 'g2';
            const isG1Solid = g.coalOwner === 'g1';
            const isMixed = g.coalOwner === 'mixed';
            const isG2Part = g.coalOwner === 'g2p';
            const isG1Part = g.coalOwner === 'g1p';
            let cls = 'is-coal-unselected';
            let seatsCls = 'text-slate-500';
            let inlineChipStyle = '';
            const g1Col = g1Data ? g1Data.accent : '#4f46e5';
            const g2Col = g2Data ? g2Data.accent : '#e11d48';
            if (isG1Solid) {
              cls = 'is-coal-selected';
              seatsCls = 'text-white/80';
              inlineChipStyle = `background:${coalDarkenHex(g1Col, 0.58)};border-color:${g1Col};color:#ffffff;box-shadow:0 3px 10px -4px ${coalHexToRgba(g1Col, 0.52)}`;
            } else if (isG2Solid) {
              cls = 'is-coal-selected-g2';
              seatsCls = 'text-white/80';
              inlineChipStyle = `background:${coalDarkenHex(g2Col, 0.58)};border-color:${g2Col};color:#ffffff;box-shadow:0 3px 10px -4px ${coalHexToRgba(g2Col, 0.52)}`;
            } else if (isMixed) {
              cls = 'is-coal-mixed';
              inlineChipStyle = `background:linear-gradient(90deg, ${coalHexToRgba(g1Col, 0.14)} 0%, ${coalHexToRgba(g2Col, 0.14)} 100%);border-color:${coalHexToRgba(g1Col, 0.36)};color:#1e293b`;
            } else if (isG1Part) {
              cls = 'is-coal-partial';
              inlineChipStyle = `background:${coalHexToRgba(g1Col, 0.11)};border-color:${coalHexToRgba(g1Col, 0.45)};color:${coalDarkenHex(g1Col, 0.65)}`;
            } else if (isG2Part) {
              cls = 'is-coal-partial-g2';
              inlineChipStyle = `background:${coalHexToRgba(g2Col, 0.11)};border-color:${coalHexToRgba(g2Col, 0.45)};color:${coalDarkenHex(g2Col, 0.65)}`;
            }

            let markHtml = '';
            if (hasTwoCoalGroups) {
              if (isG1Solid || isG1Part) {
                markHtml = `<span class="hc-coal-grp-badge" style="background:${g1Col}">1</span>`;
              } else if (isG2Solid || isG2Part) {
                markHtml = `<span class="hc-coal-grp-badge" style="background:${g2Col}">2</span>`;
              } else if (isMixed) {
                markHtml = `<span class="inline-flex gap-0.5"><span class="hc-coal-grp-badge" style="background:${g1Col}">1</span><span class="hc-coal-grp-badge" style="background:${g2Col}">2</span></span>`;
              } else if (isCoalMode) {
                markHtml = `<span class="text-[9.5px] font-black text-slate-400">+</span>`;
              }
            } else {
              if (g.coalState === 'on') {
                markHtml = `<span class="text-[9.5px] font-black text-white/90">✓</span>`;
              } else if (g.coalState === 'partial') {
                markHtml = `<span class="text-[9.5px] font-black" style="color:${g1Col}">◐</span>`;
              } else if (isCoalMode) {
                markHtml = `<span class="text-[9.5px] font-black text-slate-400">+</span>`;
              }
            }

            let tip = '';
            if (isCoalMode) {
              const actName = activeCoalGroup ? activeCoalGroup.name : 'Koalisyon';
              const aUnit = g.kind === 'party' ? (allianceUnitByParty[g.rawId] || null) : null;
              const allNote = aUnit ? ` (${aUnit.name} ile birlikte)` : '';
              const action = g.inCoalAll ? `${actName} grubundan çıkarmak` : `${actName} grubuna eklemek/taşımak`;
              tip = `${g.label}: ${g.seats} MV (%${g.pct.toFixed(2)}) — ${action} için tıklayın${allNote} (detay: Shift+Tık)`;
            } else {
              const ownerNote = isG1Solid
                ? `${g1Data.name}'de · `
                : isG2Solid
                  ? `${g2Data.name}'de · `
                  : isMixed
                    ? 'iki grupta da · '
                    : isG1Part
                      ? `kısmen ${g1Data.name}'de · `
                      : isG2Part
                        ? `kısmen ${g2Data.name}'de · `
                        : '';
              tip = `${g.label}: ${g.seats} MV (%${g.pct.toFixed(2)}) — ${ownerNote}ülke geneli detayları görmek için tıklayın`;
            }

            const combinedStyle = [
              coalActiveChanged ? `--hc-chip-delay:${Math.min(200, gIdx * 22)}ms` : '',
              inlineChipStyle,
            ].filter(Boolean).join(';');
            const chipStyleAttr = combinedStyle ? ` style="${combinedStyle}"` : '';

            return `
              <button type="button"${chipStyleAttr} data-hc-group="${escapeHtml(g.id)}" data-hc-kind="${g.kind}" data-hc-raw="${escapeHtml(g.rawId)}" ${isCoalMode ? `aria-pressed="${g.coalState === 'on' ? 'true' : 'false'}"` : ''} class="hc-leg-chip inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-bold cursor-pointer ${cls}" title="${escapeHtml(tip)}">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.color}"></span>
                <span>${escapeHtml(g.short)}</span>
                <span data-cu-hc-group="${escapeHtml(g.id)}" class="${seatsCls} font-semibold tabular-nums">${g.seats}</span>
                ${markHtml}
              </button>
            `;
          }
          return `
            <button type="button"${delayAttr} data-hc-group="${escapeHtml(g.id)}" data-hc-kind="${g.kind}" data-hc-raw="${escapeHtml(g.rawId)}" class="hc-leg-chip inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200/90 font-bold text-slate-800 cursor-pointer" title="${escapeHtml(`${g.label}: ${g.seats} MV (%${g.pct.toFixed(2)}) — ülke geneli detayları görmek için tıklayın`)}">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.color}"></span>
              <span>${escapeHtml(g.short)}</span>
              <span data-cu-hc-group="${escapeHtml(g.id)}" class="text-slate-500 font-semibold tabular-nums">${g.seats}</span>
            </button>
          `;
        })
        .join('') + thresholdKeyHtml;
      if (coalActiveChanged && legEl.classList) {
        legEl.classList.remove('hc-leg-mode-swap');
        const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
        schedule(() => legEl.classList.add('hc-leg-mode-swap'));
      }
      }
    } else if (hcHidden) {
      legEl.__hcLegSig = null;
    }
    if (!legEl.__hcLegBound) {
      legEl.__hcLegBound = true;
      legEl.addEventListener('mouseover', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-hc-group]') : null;
        if (!btn) return;
        const svgEl = document.getElementById('parliamentHemicycleSvg');
        if (svgEl && typeof svgEl.__hcApplyHighlight === 'function') {
          svgEl.__hcApplyHighlight(btn.getAttribute('data-hc-group'));
        }
      });
      legEl.addEventListener('mouseleave', () => {
        if (_dpdModalState.open) return;
        const svgEl = document.getElementById('parliamentHemicycleSvg');
        if (svgEl && typeof svgEl.__hcApplyHighlight === 'function') {
          svgEl.__hcApplyHighlight(null);
        }
      });
      legEl.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button[data-hc-raw]') : null;
        if (!btn) return;
        const kind = btn.getAttribute('data-hc-kind');
        const rawId = btn.getAttribute('data-hc-raw');
        const gKey = btn.getAttribute('data-hc-group');
        if (!rawId) return;
        const svgEl = document.getElementById('parliamentHemicycleSvg');
        if (svgEl && svgEl.__hcCoalMode && !e.shiftKey) {
          toggleDiagramCoalitionEntity(kind || 'party', rawId, state.sim);
          return;
        }
        if (svgEl && typeof svgEl.__hcPulseClickedGroup === 'function') {
          svgEl.__hcPulseClickedGroup(gKey);
        }
        openDiagramPartyDetailModal(kind || 'party', rawId);
      });
    }
  }
}

let _dpdModalState = {
  open: false,
  kind: 'party',
  rawId: null,
  filter: 'all',
  sortBy: 'seats',
  sortDir: 'desc',
  search: '',
  rows: [],
  color: '#64748b',
};

function _dpdFormatSignedPct(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.005) return '0.00';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
}

function _dpdFormatSignedInt(val) {
  const n = Math.round(Number(val) || 0);
  if (n === 0) return '0';
  return `${n > 0 ? '+' : ''}${n}`;
}

let _dpdCloseTimer = null;

function closeDiagramPartyDetailModal() {
  _dpdModalState.open = false;
  const modal = document.getElementById('diagramPartyDetailModal');
  const svgEl = document.getElementById('parliamentHemicycleSvg');
  if (svgEl && typeof svgEl.__hcResetClickedState === 'function') {
    svgEl.__hcResetClickedState();
  }
  if (!modal) return;
  if (_dpdCloseTimer) {
    clearTimeout(_dpdCloseTimer);
    _dpdCloseTimer = null;
  }
  modal.classList.remove('is-open');
  _dpdCloseTimer = setTimeout(() => {
    if (!_dpdModalState.open) {
      modal.classList.add('hidden');
    }
    _dpdCloseTimer = null;
  }, 220);
}

function ensureDiagramPartyDetailModalBound() {
  const modal = document.getElementById('diagramPartyDetailModal');
  if (!modal || modal.__dpdBound) return;
  modal.__dpdBound = true;

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeDiagramPartyDetailModal();
    }
  });

  document.getElementById('dpdCloseBtn')?.addEventListener('click', () => {
    closeDiagramPartyDetailModal();
  });

  document.getElementById('dpdCompareBtn')?.addEventListener('click', () => {
    const kind = _dpdModalState.kind;
    const rawId = _dpdModalState.rawId;
    closeDiagramPartyDetailModal();
    if (kind === 'alliance' && rawId) {
      const pool = _pcGetCandidateEntities(state.sim, 'alliance');
      const other = pool.find((item) => item.id !== rawId);
      openPartyCompareModal(other ? [rawId, other.id] : [rawId], 'alliance');
    } else if (kind === 'party' && rawId) {
      const pool = _pcGetCandidateEntities(state.sim, 'party');
      const other = pool.find((item) => item.id !== rawId);
      openPartyCompareModal(other ? [rawId, other.id] : [rawId], 'party');
    } else {
      openPartyCompareModal(null, kind === 'alliance' ? 'alliance' : 'party');
    }
  });

  document.getElementById('dpdFocusMapBtn')?.addEventListener('click', () => {
    const kind = _dpdModalState.kind;
    const rawId = _dpdModalState.rawId;
    closeDiagramPartyDetailModal();
    if (!rawId) return;
    if (kind === 'party' && typeof focusPartyOnMaps === 'function') {
      focusPartyOnMaps(rawId);
    } else if (kind === 'alliance') {
      state.electionView = 'parliament';
      state.mapMode = 'alliance';
      state.mapAllianceFocusId = rawId;
      renderSummaryCards();
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
    }
  });

  document.getElementById('dpdMetaStrip')?.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-dpd-open-kind]') : null;
    if (!btn) return;
    const nextKind = btn.getAttribute('data-dpd-open-kind');
    const nextRawId = btn.getAttribute('data-dpd-open-id');
    if (nextRawId) openDiagramPartyDetailModal(nextKind || 'party', nextRawId);
  });

  modal.querySelectorAll('button[data-dpd-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextFilter = btn.getAttribute('data-dpd-filter') || 'all';
      _dpdModalState.filter = nextFilter;
      renderDiagramPartyDetailTable();
    });
  });

  const searchEl = document.getElementById('dpdProvSearch');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      _dpdModalState.search = searchEl.value || '';
      renderDiagramPartyDetailTable();
    });
  }

  modal.querySelectorAll('th[data-dpd-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-dpd-sort');
      if (!col) return;
      if (_dpdModalState.sortBy === col) {
        _dpdModalState.sortDir = _dpdModalState.sortDir === 'desc' ? 'asc' : 'desc';
      } else {
        _dpdModalState.sortBy = col;
        _dpdModalState.sortDir = col === 'name' ? 'asc' : 'desc';
      }
      renderDiagramPartyDetailTable();
    });
  });

  document.getElementById('dpdProvTableBody')?.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('tr[data-dpd-prov-id]') : null;
    if (!tr) return;
    const provId = Number(tr.getAttribute('data-dpd-prov-id'));
    if (!Number.isFinite(provId)) return;
    closeDiagramPartyDetailModal();
    state.electionView = 'parliament';
    if (state.mapMode === 'parliament') {
      state.mapMode = 'winner';
    }
    state.selectedProvinceId = provId;
    state.selectedRegionId = null;
    state.selectedDistrictId = null;
    renderSummaryCards();
    if (typeof updateMapVisuals === 'function') updateMapVisuals();
    if (typeof renderProvinceDetail === 'function') renderProvinceDetail();
  });
}

function renderDiagramPartyDetailTable() {
  const modal = document.getElementById('diagramPartyDetailModal');
  if (!modal) return;
  const { filter, sortBy, sortDir, search, rows, color } = _dpdModalState;

  modal.querySelectorAll('button[data-dpd-filter]').forEach((btn) => {
    const isActive = btn.getAttribute('data-dpd-filter') === filter;
    btn.className = isActive
      ? 'px-2 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });

  modal.querySelectorAll('th[data-dpd-sort]').forEach((th) => {
    const col = th.getAttribute('data-dpd-sort');
    const baseLabel = th.getAttribute('data-base-label') || th.textContent.replace(/[▲▼]\s*$/, '').trim();
    if (!th.getAttribute('data-base-label')) th.setAttribute('data-base-label', baseLabel);
    if (col === sortBy) {
      th.textContent = `${baseLabel} ${sortDir === 'asc' ? '▲' : '▼'}`;
      th.classList.add('text-slate-900');
    } else {
      th.textContent = baseLabel;
      th.classList.remove('text-slate-900');
    }
  });

  const q = typeof normalizeTrName === 'function' ? normalizeTrName(search || '') : String(search || '').toLowerCase().trim();
  let filtered = rows.filter((r) => {
    if (filter === 'hasSeats' && r.seats <= 0) return false;
    if (filter === 'won' && !r.isFirst) return false;
    if (q) {
      const nName = typeof normalizeTrName === 'function' ? normalizeTrName(r.name) : r.name.toLowerCase();
      if (!nName.includes(q) && !String(r.plate).includes(q)) return false;
    }
    return true;
  });

  const dir = sortDir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'name') cmp = a.name.localeCompare(b.name, 'tr');
    else if (sortBy === 'provMv') cmp = a.provMv - b.provMv;
    else if (sortBy === 'basePct') cmp = a.basePct - b.basePct;
    else if (sortBy === 'simPct') cmp = a.simPct - b.simPct;
    else if (sortBy === 'diffPct') cmp = a.diffPct - b.diffPct;
    else cmp = a.seats - b.seats;
    if (cmp === 0) cmp = (b.simPct - a.simPct) || a.name.localeCompare(b.name, 'tr');
    return cmp * dir;
  });

  const countEl = document.getElementById('dpdProvCount');
  if (countEl) countEl.textContent = `${filtered.length} / ${rows.length} il`;

  const tbody = document.getElementById('dpdProvTableBody');
  if (!tbody) return;
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400 font-semibold">Seçilen filtreye uygun il bulunamadı.</td></tr>';
    return;
  }

  animateRankReorder(
    tbody,
    `dpdProv:${_dpdModalState.kind}:${_dpdModalState.rawId || ''}:${filter}:${search}`,
    () => {
      tbody.innerHTML = filtered
        .map((r) => {
          const diffCls = r.diffPct > 0.005 ? 'text-emerald-600' : r.diffPct < -0.005 ? 'text-rose-600' : 'text-slate-400';
          const seatSharePct = r.provMv > 0 ? Math.min(100, (r.seats / r.provMv) * 100) : 0;
          return `
            <tr data-rank-id="${r.id}" data-dpd-prov-id="${r.id}" class="rank-flip-item hover:bg-slate-50 cursor-pointer transition" title="${escapeHtml(`${r.name} ilini haritada seç`)}">
              <td class="py-1.5 px-3 whitespace-nowrap">
                <span class="font-mono text-[10px] text-slate-400 mr-1">${escapeHtml(r.plate)}</span>
                <span class="font-bold text-slate-900">${escapeHtml(r.name)}</span>
                ${r.isFirst ? '<span class="ml-1 text-[9px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">1.</span>' : ''}
              </td>
              <td class="py-1.5 px-2 text-center font-semibold text-slate-600">${r.provMv}</td>
              <td class="py-1.5 px-2 text-right font-mono text-slate-500">%${r.basePct.toFixed(2)}</td>
              <td class="py-1.5 px-2 text-right font-mono font-bold text-slate-900">%${r.simPct.toFixed(2)}</td>
              <td class="py-1.5 px-2 text-right font-mono font-bold ${diffCls}">${_dpdFormatSignedPct(r.diffPct)}</td>
              <td class="py-1.5 px-3 text-right whitespace-nowrap">
                <div class="inline-flex items-center justify-end gap-2">
                  <div class="hidden sm:block w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div class="h-full rounded-full" style="width:${seatSharePct.toFixed(1)}%;background:${color}"></div>
                  </div>
                  <span class="font-black ${r.seats > 0 ? 'text-slate-900' : 'text-slate-300'} min-w-[1.5rem] text-right">${r.seats}</span>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }
  );
}

function openDiagramPartyDetailModal(kind, rawId) {
  const sim = state.sim;
  const modal = document.getElementById('diagramPartyDetailModal');
  if (!sim || !modal || !rawId) return;
  ensureDiagramPartyDetailModalBound();

  const effSeatsTotal = getEffectiveSeatsTotal(sim);
  const effNatBase = sim.effectiveNationalBase || (typeof computeEffectiveNationalBase === 'function' ? computeEffectiveNationalBase() : {});
  const baseSeatsMap = state.baseSeats || {};
  const { stage1: effNatStage1, stage3: effNatStage3 } =
    typeof getEffectiveNationalStageSeats === 'function'
      ? getEffectiveNationalStageSeats(sim)
      : { stage1: sim.stage1SeatsByParty || {}, stage3: sim.nationalRemainderSeats || {} };

  let entityKind = kind === 'alliance' ? 'alliance' : 'party';
  let title = '';
  let shortName = '';
  let color = '#64748b';
  let memberIds = [];
  let allianceObj = null;
  let parentAlliance = null;

  if (entityKind === 'alliance') {
    allianceObj = (sim.allianceStats || []).find((a) => a.id === rawId) || null;
    if (!allianceObj) return;
    memberIds = (allianceObj.members || []).filter(Boolean);
    title = allianceObj.name || rawId;
    shortName = allianceObj.name || rawId;
    color = allianceObj.color || '#64748b';
  } else {
    const p = PARTY_MAP[rawId] || getPartyMeta(rawId);
    if (!p) return;
    memberIds = [rawId];
    title = p.name || rawId;
    shortName = p.short || rawId;
    color = p.color || '#64748b';
    parentAlliance = (sim.allianceStats || []).find((a) => (a.members || []).includes(rawId)) || null;
  }

  const totalSeats = memberIds.reduce((sum, id) => sum + (effSeatsTotal[id] || 0), 0);
  const baseSeatsTotal = memberIds.reduce((sum, id) => sum + (baseSeatsMap[id] || 0), 0);
  const seatDiff = totalSeats - baseSeatsTotal;
  const seatPct = (totalSeats / 600) * 100;

  const natVotePct = entityKind === 'alliance'
    ? memberIds.reduce((sum, id) => sum + Number(sim.weightedNational?.[id] || 0), 0)
    : Number(sim.weightedNational?.[rawId] || 0);
  const natBasePct = memberIds.reduce((sum, id) => sum + Number(effNatBase[id] ?? PARTY_MAP[id]?.base ?? 0), 0);
  const natVoteDiff = natVotePct - natBasePct;

  const stage1Sum = memberIds.reduce((sum, id) => sum + Number(effNatStage1[id] || 0), 0);
  const stage3Sum = memberIds.reduce((sum, id) => sum + Number(effNatStage3[id] || 0), 0);

  // Province-level aggregation for exact won/seats/region breakdown
  const memberSet = new Set(memberIds);
  const otherAllianceByParty = {};
  for (const a of sim.allianceStats || []) {
    if (entityKind === 'alliance' && a.id === rawId) continue;
    for (const mid of a.members || []) {
      otherAllianceByParty[mid] = a.id;
    }
  }

  let totalValidVotes = 0;
  let entityValidVotes = 0;
  let wonProvCount = 0;
  let seatProvCount = 0;
  let wonProvSeatTotal = 0;
  let bestProv = null;

  const regionNames =
    typeof SIM_GEO_REGIONS !== 'undefined'
      ? SIM_GEO_REGIONS
      : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  const regionColors = typeof SIM_GEO_REGION_COLORS !== 'undefined' ? SIM_GEO_REGION_COLORS : {};
  const regionAgg = {};
  for (const rn of regionNames) {
    regionAgg[rn] = { name: rn, color: regionColors[rn] || '#64748b', validSum: 0, simWeighted: 0, baseWeighted: 0, seats: 0, totalMv: 0, provCount: 0, wonCount: 0 };
  }

  const rows = [];
  for (const prov of PROVINCES) {
    const res = sim.provinceResults?.[prov.id];
    const w = Math.max(0, Number(res?.validVotes ?? prov.votes ?? 0));
    const effPrSeats = res ? getEffectiveUnitSeats(res) : {};
    const simPct = memberIds.reduce((sum, id) => sum + Number(res?.simVotes?.[id] || 0), 0);
    const basePct = memberIds.reduce((sum, id) => sum + Number(res?.effBase?.[id] ?? prov.base?.[id] ?? 0), 0);
    const seats = memberIds.reduce((sum, id) => sum + Number(effPrSeats[id] || 0), 0);

    let isFirst = false;
    if (res) {
      if (entityKind === 'party') {
        isFirst = res.winnerId === rawId;
      } else {
        const groupedVotes = {};
        for (const [pid, pctRaw] of Object.entries(res.simVotes || {})) {
          const pct = Number(pctRaw || 0);
          if (memberSet.has(pid)) {
            groupedVotes.__target = (groupedVotes.__target || 0) + pct;
          } else {
            const gKey = otherAllianceByParty[pid] ? `a:${otherAllianceByParty[pid]}` : `p:${pid}`;
            groupedVotes[gKey] = (groupedVotes[gKey] || 0) + pct;
          }
        }
        const targetVote = groupedVotes.__target || 0;
        let maxOther = -1;
        for (const [k, v] of Object.entries(groupedVotes)) {
          if (k === '__target') continue;
          if (v > maxOther) maxOther = v;
        }
        isFirst = targetVote > 0 && targetVote >= maxOther - 1e-9;
      }
    }

    totalValidVotes += w;
    entityValidVotes += (simPct / 100) * w;
    if (isFirst) {
      wonProvCount += 1;
      wonProvSeatTotal += Number(prov.mv) || 0;
    }
    if (seats > 0) seatProvCount += 1;
    if (!bestProv || simPct > bestProv.simPct) {
      bestProv = { name: prov.name, simPct, seats };
    }

    const rName = prov.region || 'Marmara';
    if (!regionAgg[rName]) {
      regionAgg[rName] = { name: rName, color: regionColors[rName] || '#64748b', validSum: 0, simWeighted: 0, baseWeighted: 0, seats: 0, totalMv: 0, provCount: 0, wonCount: 0 };
    }
    const rg = regionAgg[rName];
    rg.validSum += w;
    rg.simWeighted += simPct * w;
    rg.baseWeighted += basePct * w;
    rg.seats += seats;
    rg.totalMv += Number(prov.mv) || 0;
    rg.provCount += 1;
    if (isFirst) rg.wonCount += 1;

    rows.push({
      id: prov.id,
      plate: prov.plate || String(prov.id).padStart(2, '0'),
      name: prov.name,
      region: rName,
      provMv: Number(prov.mv) || 0,
      basePct,
      simPct,
      diffPct: simPct - basePct,
      seats,
      isFirst,
    });
  }

  // Update header
  const badgeEl = document.getElementById('dpdColorBadge');
  if (badgeEl) badgeEl.style.background = color;
  const titleEl = document.getElementById('dpdModalTitle');
  if (titleEl) titleEl.textContent = title;
  const subEl = document.getElementById('dpdModalSub');
  if (subEl) {
    const parts = [entityKind === 'alliance' ? `İttifak · ${memberIds.length} parti` : shortName];
    if (entityKind === 'party' && parentAlliance) parts.push(`${parentAlliance.name} üyesi`);
    if (typeof isJointListMergedView === 'function' && hasJointListSeats(sim)) {
      parts.push(state.jointListSeatView === 'merged' ? 'Ortak Liste: Birleşik' : 'Ortak Liste: Ayrı');
    }
    if (state.electionSystem === 'milli_bakiye') parts.push('Milli Bakiye');
    subEl.textContent = parts.join(' · ');
  }
  const compareBtn = document.getElementById('dpdCompareBtn');
  if (compareBtn) {
    compareBtn.classList.remove('hidden');
    compareBtn.title = entityKind === 'alliance'
      ? 'Bu ittifakı diğer ittifaklarla yan yana karşılaştır'
      : 'Bu partiyi diğer partilerle yan yana karşılaştır';
  }
  const focusBtn = document.getElementById('dpdFocusMapBtn');
  if (focusBtn) {
    focusBtn.textContent = entityKind === 'alliance' ? 'İttifak Haritasında Göster' : 'Haritada Göster';
  }

  // Update KPI cards
  const kpiGrid = document.getElementById('dpdKpiGrid');
  if (kpiGrid) {
    const seatDiffCls = seatDiff > 0 ? 'text-emerald-600' : seatDiff < 0 ? 'text-rose-600' : 'text-slate-500';
    const voteDiffCls = natVoteDiff > 0.005 ? 'text-emerald-600' : natVoteDiff < -0.005 ? 'text-rose-600' : 'text-slate-500';
    const approxVotesText = totalValidVotes > 0
      ? `≈ ${Math.round(entityValidVotes).toLocaleString('tr-TR')} oy`
      : '—';
    kpiGrid.innerHTML = `
      <div class="dpd-kpi-card rounded-xl border border-slate-200/90 bg-slate-50/70 p-3" style="animation-delay:0ms">
        <div class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">Milletvekili</div>
        <div class="mt-1 flex items-baseline gap-1.5">
          <span class="text-xl font-black text-slate-900 leading-none">${totalSeats}</span>
          <span class="text-[11px] font-bold text-slate-500">/ 600</span>
        </div>
        <div class="mt-1 text-[10.5px] font-semibold text-slate-600 flex items-center justify-between gap-1">
          <span>Meclis %${seatPct.toFixed(1)}</span>
          <span class="${seatDiffCls} font-bold">${_dpdFormatSignedInt(seatDiff)} (baz ${baseSeatsTotal})</span>
        </div>
      </div>
      <div class="dpd-kpi-card rounded-xl border border-slate-200/90 bg-slate-50/70 p-3" style="animation-delay:40ms">
        <div class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">Ulusal Oy Oranı</div>
        <div class="mt-1 flex items-baseline gap-1.5">
          <span class="text-xl font-black text-slate-900 leading-none">%${natVotePct.toFixed(2)}</span>
        </div>
        <div class="mt-1 text-[10.5px] font-semibold text-slate-600 flex items-center justify-between gap-1">
          <span class="truncate">${escapeHtml(approxVotesText)}</span>
          <span class="${voteDiffCls} font-bold shrink-0">${_dpdFormatSignedPct(natVoteDiff)} puan</span>
        </div>
      </div>
      <div class="dpd-kpi-card rounded-xl border border-slate-200/90 bg-slate-50/70 p-3" style="animation-delay:80ms">
        <div class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">1. Olduğu İl</div>
        <div class="mt-1 flex items-baseline gap-1.5">
          <span class="text-xl font-black text-slate-900 leading-none">${wonProvCount}</span>
          <span class="text-[11px] font-bold text-slate-500">/ 81 il</span>
        </div>
        <div class="mt-1 text-[10.5px] font-semibold text-slate-600 truncate">
          ${wonProvCount > 0 ? `Bu iller toplam ${wonProvSeatTotal} MV` : 'Birincilik yok'}
        </div>
      </div>
      <div class="dpd-kpi-card rounded-xl border border-slate-200/90 bg-slate-50/70 p-3" style="animation-delay:120ms">
        <div class="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">MV Çıkardığı İl</div>
        <div class="mt-1 flex items-baseline gap-1.5">
          <span class="text-xl font-black text-slate-900 leading-none">${seatProvCount}</span>
          <span class="text-[11px] font-bold text-slate-500">/ 81 il</span>
        </div>
        <div class="mt-1 text-[10.5px] font-semibold text-slate-600 truncate">
          ${bestProv ? `En yüksek: ${escapeHtml(bestProv.name)} (%${bestProv.simPct.toFixed(1)})` : '—'}
        </div>
      </div>
    `;
  }

  // Optional meta strip: Milli Bakiye stage split & alliance member chips
  const metaStrip = document.getElementById('dpdMetaStrip');
  if (metaStrip) {
    const chips = [];
    if (state.electionSystem === 'milli_bakiye' && stage3Sum > 0) {
      chips.push(`<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-bold">1. Aşama: ${stage1Sum} MV</span>`);
      chips.push(`<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 border border-indigo-300 text-indigo-950 font-extrabold">Milli Bakiye: +${stage3Sum} MV</span>`);
    }
    if (entityKind === 'alliance' && memberIds.length > 0) {
      chips.push('<span class="text-slate-500 font-bold mr-0.5">Üye partiler:</span>');
      memberIds.forEach((mid) => {
        const mp = PARTY_MAP[mid] || getPartyMeta(mid);
        const mv = effSeatsTotal[mid] || 0;
        const pct = Number(sim.weightedNational?.[mid] || 0);
        chips.push(`
          <button type="button" data-dpd-open-kind="party" data-dpd-open-id="${escapeHtml(mid)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200/90 text-slate-800 font-bold transition cursor-pointer">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${mp.color || '#64748b'}"></span>
            <span>${escapeHtml(mp.short || mid)}</span>
            <span class="text-slate-500 font-semibold">${mv} MV · %${pct.toFixed(1)}</span>
          </button>
        `);
      });
    } else if (entityKind === 'party' && parentAlliance) {
      chips.push('<span class="text-slate-500 font-bold mr-0.5">İttifak:</span>');
      chips.push(`
        <button type="button" data-dpd-open-kind="alliance" data-dpd-open-id="${escapeHtml(parentAlliance.id)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200/90 text-slate-800 font-bold transition cursor-pointer">
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${parentAlliance.color || '#64748b'}"></span>
          <span>${escapeHtml(parentAlliance.name)}</span>
          <span class="text-slate-500 font-semibold">detayı →</span>
        </button>
      `);
    }
    if (chips.length > 0) {
      metaStrip.innerHTML = chips.join('');
      metaStrip.classList.remove('hidden');
    } else {
      metaStrip.classList.add('hidden');
      metaStrip.innerHTML = '';
    }
  }

  // Update 7 geographic region grid
  const regMeta = document.getElementById('dpdRegionMeta');
  if (regMeta) {
    regMeta.textContent = entityKind === 'alliance' ? 'Toplam ittifak oyu ve vekili' : 'Ağırlıklı oy ortalaması ve vekil sayısı';
  }
  const regGrid = document.getElementById('dpdRegionGrid');
  if (regGrid) {
    const regList = Object.values(regionAgg);
    regGrid.innerHTML = regList
      .map((rg) => {
        const avgSim = rg.validSum > 0 ? rg.simWeighted / rg.validSum : 0;
        const avgBase = rg.validSum > 0 ? rg.baseWeighted / rg.validSum : 0;
        const diff = avgSim - avgBase;
        const diffCls = diff > 0.005 ? 'text-emerald-600' : diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
        const barW = Math.min(100, Math.max(0, avgSim));
        return `
          <div class="rounded-xl border border-slate-200/90 bg-white p-2.5 flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-1.5">
              <span class="inline-flex items-center gap-1.5 font-extrabold text-slate-800 text-[11px] truncate">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${rg.color}"></span>
                <span class="truncate">${escapeHtml(rg.name)}</span>
              </span>
              <span class="text-[10.5px] font-black text-slate-900 shrink-0">${rg.seats}<span class="text-slate-400 font-semibold">/${rg.totalMv}</span></span>
            </div>
            <div class="flex items-baseline justify-between gap-1.5">
              <span class="font-mono text-[13px] font-black text-slate-900">%${avgSim.toFixed(2)}</span>
              <span class="font-mono text-[10px] font-bold ${diffCls}">${_dpdFormatSignedPct(diff)}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div class="dpd-reg-bar h-full rounded-full" style="width:${barW.toFixed(1)}%;background:${color}"></div>
            </div>
            <div class="text-[10px] text-slate-500 font-semibold flex items-center justify-between">
              <span>${rg.provCount} il</span>
              <span>${rg.wonCount > 0 ? `${rg.wonCount} ilde 1.` : '1. il yok'}</span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  _dpdModalState = {
    open: true,
    kind: entityKind,
    rawId,
    filter: 'all',
    sortBy: 'seats',
    sortDir: 'desc',
    search: '',
    rows,
    color,
  };
  const searchEl = document.getElementById('dpdProvSearch');
  if (searchEl) searchEl.value = '';
  renderDiagramPartyDetailTable();
  if (_dpdCloseTimer) {
    clearTimeout(_dpdCloseTimer);
    _dpdCloseTimer = null;
  }
  modal.classList.remove('hidden');
  if (typeof modal.getBoundingClientRect === 'function') modal.getBoundingClientRect();
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
  schedule(() => {
    if (_dpdModalState.open) modal.classList.add('is-open');
  });
}


let _pcModalState = {
  open: false,
  entityMode: 'party', // 'party' | 'alliance' | 'pres1' | 'pres2'
  selectedPartyIds: [],
  selectedAllianceIds: [],
  selectedPres1Ids: [],
  selectedPres2Ids: [],
  mapMode: 'winner', // 'winner' | 'seats' | 'margin'
  mapLevel: 'province', // 'province' | 'district'
  focusedProvId: null, // il tıklanınca o ilin ilçelerine odaklan
  selectedRegionId: null, // çok bölgeli illerde seçili seçim bölgesi
  selectedDistId: null,
  mapScales: {
    winner: { mode: 'auto', min: null, max: null, curve: 'soft' },
    seats: { mode: 'auto', min: null, max: null, curve: 'soft' },
    margin: { mode: 'auto', min: null, max: null, curve: 'soft' },
  },
  regionMetric: 'vote',
  statsSortBy: 'vote', // 'vote' | 'seats'
  filter: 'all',
  search: '',
  sortBy: 'margin',
  sortDir: 'asc',
};
let _pcCloseTimer = null;
const _pcMapRuntime = {
  initialized: false,
  districtsBuilt: false,
  focusedProvId: null,
  lastZoomedProvId: null,
  svg: null,
  rootG: null,
  provincesG: null,
  districtsG: null,
  focusedDistrictsG: null,
  bordersG: null,
  zoomBehavior: null,
  viewBox: typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660',
  currentTransform: null,
};

function _pcIsPresMode(modeInput = null) {
  const m = modeInput || _pcModalState.entityMode;
  return m === 'pres1' || m === 'pres2';
}

function _pcNormalizeEntityMode(modeInput) {
  if (modeInput === 'alliance' || modeInput === 'pres1' || modeInput === 'pres2') return modeInput;
  return 'party';
}

function _pcEnsurePresSimLoaded() {
  if (!state.presSim && state.sim && typeof runPresidentialSimulation === 'function') {
    state.presSim = runPresidentialSimulation(state.sim);
  }
  return state.presSim || null;
}

function _pcGetActivePresSim(modeInput = null) {
  const m = modeInput || _pcModalState.entityMode;
  if (m !== 'pres1' && m !== 'pres2') return null;
  const r1 = _pcEnsurePresSimLoaded();
  if (!r1) return null;
  return m === 'pres2' ? (r1.runoff || null) : r1;
}

function _pcGetSelectedIds() {
  if (_pcModalState.entityMode === 'alliance') return _pcModalState.selectedAllianceIds;
  if (_pcModalState.entityMode === 'pres1') return _pcModalState.selectedPres1Ids;
  if (_pcModalState.entityMode === 'pres2') return _pcModalState.selectedPres2Ids;
  return _pcModalState.selectedPartyIds;
}

function _pcSetSelectedIds(ids) {
  if (_pcModalState.entityMode === 'alliance') {
    _pcModalState.selectedAllianceIds = ids;
  } else if (_pcModalState.entityMode === 'pres1') {
    _pcModalState.selectedPres1Ids = ids;
  } else if (_pcModalState.entityMode === 'pres2') {
    _pcModalState.selectedPres2Ids = ids;
  } else {
    _pcModalState.selectedPartyIds = ids;
  }
}

function _pcGetCandidateEntities(sim, modeInput = null) {
  const mode = _pcNormalizeEntityMode(modeInput || _pcModalState.entityMode);
  if (mode === 'pres1' || mode === 'pres2') {
    const presSim = _pcGetActivePresSim(mode);
    if (!presSim || !Array.isArray(presSim.nationalRanked)) return [];
    const r1Ref = mode === 'pres2' ? state.presSim : presSim;
    const isRunoff = mode === 'pres2';
    return presSim.nationalRanked.map((entry) => {
      const c = entry.cand || presSim.candById?.[entry.id] || { id: entry.id, name: entry.id, color: '#64748b' };
      const indirect = Array.isArray(entry.indirectParties) ? entry.indirectParties : (r1Ref?.candidateIndirectParties?.[entry.id] || []);
      const directMeta = c.directPartyId ? (PARTY_MAP[c.directPartyId] || getPartyMeta(c.directPartyId)) : null;
      const indirectShorts = indirect.map((pid) => PARTY_MAP[pid]?.short || pid).filter(Boolean);
      const subParts = [];
      if (isRunoff) subParts.push('2. Tur Finalisti');
      else if (directMeta) subParts.push(`${directMeta.short} adayı`);
      else subParts.push('Bağımsız aday');
      if (indirectShorts.length > 0 && !isRunoff) {
        subParts.push(`destek: ${indirectShorts.slice(0, 3).join(', ')}${indirectShorts.length > 3 ? ` +${indirectShorts.length - 3}` : ''}`);
      }
      return {
        id: entry.id,
        kind: mode,
        name: c.name || entry.id,
        short: c.name || entry.id,
        subLabel: subParts.join(' · '),
        color: c.color || '#64748b',
        memberIds: [entry.id],
        seats: 0,
        baseSeats: 0,
        votePct: Number(entry.pct || 0),
        basePct: isRunoff && Number.isFinite(Number(entry.r1Pct)) ? Number(entry.r1Pct) : null,
        r1Pct: isRunoff && Number.isFinite(Number(entry.r1Pct)) ? Number(entry.r1Pct) : null,
        gain: isRunoff && Number.isFinite(Number(entry.gain)) ? Number(entry.gain) : null,
        validVotes: Number(entry.votes || 0),
        districtWinsFromSim: Number(presSim.districtSummary?.winnersCount?.[entry.id] || entry.districtWins || 0),
        directPartyId: c.directPartyId || null,
        indirectParties: indirect,
        isUnaligned: false,
      };
    });
  }
  const effSeatsTotal = getEffectiveSeatsTotal(sim);
  const effNatBase = sim?.effectiveNationalBase || (typeof computeEffectiveNationalBase === 'function' ? computeEffectiveNationalBase() : {});
  const baseSeatsMap = state.baseSeats || {};

  if (mode === 'alliance') {
    const alliances = Array.isArray(sim?.allianceStats) ? sim.allianceStats : [];
    const covered = new Set();
    const list = alliances.map((a) => {
      const mems = (a.members || []).filter(Boolean);
      mems.forEach((m) => covered.add(m));
      const seats = mems.reduce((acc, m) => acc + (effSeatsTotal[m] || 0), 0);
      const baseSeats = mems.reduce((acc, m) => acc + (baseSeatsMap[m] || 0), 0);
      const votePct = mems.reduce((acc, m) => acc + Number(sim?.weightedNational?.[m] || 0), 0);
      const basePct = mems.reduce((acc, m) => acc + Number(effNatBase[m] ?? PARTY_MAP[m]?.base ?? 0), 0);
      const memberShorts = mems.map((m) => PARTY_MAP[m]?.short || m).join(', ');
      return {
        id: a.id,
        kind: 'alliance',
        name: a.name || a.id,
        short: a.name || a.id,
        subLabel: `${mems.length} parti · ${memberShorts}`,
        color: a.color || '#64748b',
        memberIds: mems,
        seats,
        baseSeats,
        votePct,
        basePct,
        isUnaligned: false,
      };
    });

    // İttifaksız her partiyi ayrı bir ittifak bloğu gibi listeye ekle
    const activeSet = new Set((typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).map((p) => p.id));
    PARTIES.forEach((p) => {
      if (covered.has(p.id) || p.id === 'diger') return;
      const seats = effSeatsTotal[p.id] || 0;
      const votePct = Number(sim?.weightedNational?.[p.id] || 0);
      if (!activeSet.has(p.id) && seats <= 0 && votePct <= 0.05) return;
      list.push({
        id: `solo_${p.id}`,
        kind: 'alliance',
        partyId: p.id,
        name: p.name || p.short || p.id,
        short: p.short || p.id,
        subLabel: `${p.name || p.short || p.id} · İttifaksız (tek parti)`,
        color: p.color || '#64748b',
        memberIds: [p.id],
        seats,
        baseSeats: baseSeatsMap[p.id] || 0,
        votePct,
        basePct: Number(effNatBase[p.id] ?? p.base ?? 0),
        isSolo: true,
        isUnaligned: false,
      });
    });

    return list.sort((a, b) => (b.seats - a.seats) || (b.votePct - a.votePct));
  }

  const activeSet = new Set((typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).map((p) => p.id));
  return PARTIES
    .filter((p) => p.id !== 'diger' && (activeSet.has(p.id) || (effSeatsTotal[p.id] || 0) > 0 || (sim?.weightedNational?.[p.id] || 0) > 0.05))
    .map((p) => ({
      id: p.id,
      kind: 'party',
      name: p.name || p.id,
      short: p.short || p.id,
      subLabel: p.name || p.id,
      color: p.color || '#64748b',
      memberIds: [p.id],
      seats: effSeatsTotal[p.id] || 0,
      baseSeats: baseSeatsMap[p.id] || 0,
      votePct: Number(sim?.weightedNational?.[p.id] || 0),
      basePct: Number(effNatBase[p.id] ?? p.base ?? 0),
      isUnaligned: false,
    }))
    .sort((a, b) => (b.seats - a.seats) || (b.votePct - a.votePct));
}

function closePartyCompareModal() {
  _pcModalState.open = false;
  if (typeof hideMapTooltip === 'function') hideMapTooltip();
  const modal = document.getElementById('partyCompareModal');
  if (!modal) return;
  if (_pcCloseTimer) {
    clearTimeout(_pcCloseTimer);
    _pcCloseTimer = null;
  }
  modal.classList.remove('is-open');
  _pcCloseTimer = setTimeout(() => {
    if (!_pcModalState.open) {
      modal.classList.add('hidden');
    }
    _pcCloseTimer = null;
  }, 220);
}

function ensurePartyCompareModalBound() {
  const modal = document.getElementById('partyCompareModal');
  if (!modal || modal.__pcBound) return;
  modal.__pcBound = true;

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closePartyCompareModal();
  });
  document.getElementById('pcCloseBtn')?.addEventListener('click', closePartyCompareModal);

  modal.querySelectorAll('button[data-pc-entity]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = _pcNormalizeEntityMode(btn.getAttribute('data-pc-entity'));
      if (_pcModalState.entityMode === nextMode) return;
      _pcModalState.entityMode = nextMode;
      if (_pcIsPresMode(nextMode)) {
        if (_pcModalState.mapMode === 'seats') _pcModalState.mapMode = 'winner';
        _pcModalState.regionMetric = 'vote';
        if (nextMode === 'pres1' && _pcModalState.filter === 'flipped') {
          _pcModalState.filter = 'all';
        }
        if (_pcModalState.sortBy === 'provMv') _pcModalState.sortBy = 'margin';
      }
      renderPartyCompareModal();
    });
  });

  document.getElementById('pcPartyChips')?.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-pc-party-id]') : null;
    if (!btn) return;
    const pid = btn.getAttribute('data-pc-party-id');
    if (!pid) return;
    const cur = _pcGetSelectedIds().slice();
    const idx = cur.indexOf(pid);
    if (idx >= 0) {
      if (cur.length <= 1) return; // En az 1 öğe seçili kalmalı
      cur.splice(idx, 1);
    } else {
      if (cur.length >= 6) cur.shift(); // En fazla 6 öğe
      cur.push(pid);
    }
    _pcSetSelectedIds(cur);
    renderPartyCompareModal();
  });

  modal.querySelectorAll('button[data-pc-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = Math.max(1, Math.min(6, Number(btn.getAttribute('data-pc-preset')) || 2));
      const pool = _pcGetCandidateEntities(state.sim, _pcModalState.entityMode);
      _pcSetSelectedIds(pool.slice(0, n).map((p) => p.id));
      renderPartyCompareModal();
    });
  });

  modal.querySelectorAll('button[data-pc-map-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-pc-map-mode') || 'winner';
      if (next === 'winner' || next === 'seats' || next === 'margin') {
        _pcModalState.mapMode = next;
        renderPartyCompareMap();
      }
    });
  });

  modal.querySelectorAll('button[data-pc-map-level]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-pc-map-level') === 'district' ? 'district' : 'province';
      if (_pcModalState.mapLevel === next) return;
      _pcModalState.mapLevel = next;
      _pcModalState.focusedProvId = null;
      _pcModalState.selectedRegionId = null;
      _pcModalState.selectedDistId = null;
      if (next === 'district' && _pcModalState.mapMode === 'seats') {
        _pcModalState.mapMode = 'winner';
      }
      _pcResetCompareMapZoom(true);
      renderPartyCompareMap();
    });
  });

  document.getElementById('pcMapBackTurkeyBtn')?.addEventListener('click', () => {
    _pcClearCompareProvinceFocus();
  });
  document.getElementById('pcMapOpenMainBtn')?.addEventListener('click', () => {
    if (_pcModalState.focusedProvId !== null) {
      _pcFocusMainMapOnProvince(_pcModalState.focusedProvId);
    }
  });

  document.getElementById('pcMapZoomInBtn')?.addEventListener('click', () => {
    if (_pcMapRuntime.initialized && _pcMapRuntime.svg && _pcMapRuntime.zoomBehavior) {
      _pcMapRuntime.svg.transition().duration(180).call(_pcMapRuntime.zoomBehavior.scaleBy, 1.35);
    }
  });
  document.getElementById('pcMapZoomOutBtn')?.addEventListener('click', () => {
    if (_pcMapRuntime.initialized && _pcMapRuntime.svg && _pcMapRuntime.zoomBehavior) {
      _pcMapRuntime.svg.transition().duration(180).call(_pcMapRuntime.zoomBehavior.scaleBy, 1 / 1.35);
    }
  });
  document.getElementById('pcMapZoomResetBtn')?.addEventListener('click', () => {
    _pcClearCompareProvinceFocus();
  });

  document.getElementById('pcMapSelectionStats')?.addEventListener('click', (e) => {
    const pickRegBtn = e.target.closest('button[data-pc-stats-region]');
    if (pickRegBtn) {
      const rid = pickRegBtn.getAttribute('data-pc-stats-region');
      const pid = Number(pickRegBtn.getAttribute('data-pc-stats-prov'));
      if (Number.isFinite(pid)) {
        _pcModalState.focusedProvId = pid;
        _pcModalState.selectedRegionId = rid && rid !== '__all__' ? rid : null;
        _pcModalState.selectedDistId = null;
        if (typeof hideMapTooltip === 'function') hideMapTooltip();
        renderPartyCompareMap();
      }
      return;
    }
    const pickDistBtn = e.target.closest('button[data-pc-stats-dist]');
    if (pickDistBtn) {
      const did = pickDistBtn.getAttribute('data-pc-stats-dist');
      const pid = Number(pickDistBtn.getAttribute('data-pc-stats-prov'));
      if (did && Number.isFinite(pid)) {
        _pcFocusCompareProvince(pid, did);
      }
      return;
    }
    const backProvBtn = e.target.closest('button[data-pc-stats-clear-dist]');
    if (backProvBtn) {
      _pcModalState.selectedDistId = null;
      if (backProvBtn.getAttribute('data-pc-stats-clear-dist') === 'all') {
        _pcModalState.selectedRegionId = null;
      }
      if (typeof hideMapTooltip === 'function') hideMapTooltip();
      renderPartyCompareMap();
      return;
    }
    const sortEl = e.target.closest('[data-pc-stats-sort]');
    if (sortEl) {
      const nextSort = sortEl.getAttribute('data-pc-stats-sort') === 'seats' ? 'seats' : 'vote';
      if (_pcModalState.statsSortBy !== nextSort) {
        _pcModalState.statsSortBy = nextSort;
        renderPartyCompareMapSelectionStats(
          _pcModalState.focusedProvId,
          _pcModalState.selectedRegionId,
          _pcModalState.selectedDistId
        );
      }
    }
  });

  const getActivePcScaleCfg = () => {
    const level = _pcModalState.mapLevel === 'district' ? 'district' : 'province';
    const isDistView = level === 'district' || _pcModalState.focusedProvId !== null;
    const effMode = isDistView && _pcModalState.mapMode === 'seats' ? 'winner' : _pcModalState.mapMode;
    if (!_pcModalState.mapScales) _pcModalState.mapScales = {};
    if (!_pcModalState.mapScales[effMode]) {
      _pcModalState.mapScales[effMode] = { mode: 'auto', min: null, max: null, curve: 'soft' };
    }
    return { effMode, cfg: _pcModalState.mapScales[effMode] };
  };

  modal.querySelectorAll('button[data-pc-scale-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-pc-scale-mode') === 'custom' ? 'custom' : 'auto';
      const { cfg } = getActivePcScaleCfg();
      cfg.mode = next;
      if (next === 'custom') {
        const minInput = document.getElementById('pcMapScaleMinInput');
        const maxInput = document.getElementById('pcMapScaleMaxInput');
        if (cfg.min === null && minInput && minInput.value !== '') {
          const v = Number(minInput.value);
          if (Number.isFinite(v)) cfg.min = Math.max(0, Math.min(100, v));
        }
        if (cfg.max === null && maxInput && maxInput.value !== '') {
          const v = Number(maxInput.value);
          if (Number.isFinite(v)) cfg.max = Math.max(0, Math.min(100, v));
        }
      }
      renderPartyCompareMap();
    });
  });

  modal.querySelectorAll('button[data-pc-scale-curve]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.getAttribute('data-pc-scale-curve');
      if (c !== 'soft' && c !== 'linear' && c !== 'strong') return;
      const { cfg } = getActivePcScaleCfg();
      cfg.curve = c;
      renderPartyCompareMap();
    });
  });

  const bindPcScaleInput = (inputId, field) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    el.addEventListener('input', () => {
      const { cfg } = getActivePcScaleCfg();
      const raw = el.value.trim();
      if (raw === '') {
        cfg[field] = null;
      } else {
        const v = Number(raw);
        if (!Number.isFinite(v)) return;
        cfg[field] = Math.max(0, Math.min(100, v));
        cfg.mode = 'custom';
      }
      renderPartyCompareMap();
    });
    el.addEventListener('blur', () => {
      renderPartyCompareMap();
    });
  };
  bindPcScaleInput('pcMapScaleMinInput', 'min');
  bindPcScaleInput('pcMapScaleMaxInput', 'max');

  document.getElementById('pcMapScaleResetBtn')?.addEventListener('click', () => {
    const { effMode } = getActivePcScaleCfg();
    _pcModalState.mapScales[effMode] = { mode: 'auto', min: null, max: null, curve: 'soft' };
    renderPartyCompareMap();
  });

  modal.querySelectorAll('button[data-pc-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-pc-metric') === 'seats' ? 'seats' : 'vote';
      _pcModalState.regionMetric = next;
      renderPartyCompareRegionBars();
    });
  });

  modal.querySelectorAll('button[data-pc-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      _pcModalState.filter = btn.getAttribute('data-pc-filter') || 'all';
      renderPartyCompareProvTable();
    });
  });

  const searchEl = document.getElementById('pcProvSearch');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      _pcModalState.search = searchEl.value || '';
      renderPartyCompareProvTable();
    });
  }

  document.getElementById('pcProvTableHead')?.addEventListener('click', (e) => {
    const th = e.target && e.target.closest ? e.target.closest('th[data-pc-sort]') : null;
    if (!th) return;
    const col = th.getAttribute('data-pc-sort');
    if (!col) return;
    if (_pcModalState.sortBy === col) {
      _pcModalState.sortDir = _pcModalState.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      _pcModalState.sortBy = col;
      _pcModalState.sortDir = col === 'name' || col === 'margin' ? 'asc' : 'desc';
    }
    renderPartyCompareProvTable();
  });

  document.getElementById('pcProvTableBody')?.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('tr[data-pc-prov-id]') : null;
    if (!tr) return;
    const provId = Number(tr.getAttribute('data-pc-prov-id'));
    if (!Number.isFinite(provId)) return;
    _pcFocusMainMapOnProvince(provId);
  });
}

function _pcComputeData(pool) {
  const sim = state.sim;
  if (!sim) return null;
  const mode = _pcNormalizeEntityMode(_pcModalState.entityMode);
  const isPres = _pcIsPresMode(mode);
  const presSim = isPres ? _pcGetActivePresSim(mode) : null;
  const r1PresSim = mode === 'pres2' ? state.presSim : null;
  if (isPres && !presSim) return null;
  const ids = _pcGetSelectedIds();
  const poolById = {};
  pool.forEach((item) => { poolById[item.id] = item; });
  const selectedItems = ids.map((id) => poolById[id]).filter(Boolean);
  if (selectedItems.length < 1) return null;

  const regionNames =
    typeof SIM_GEO_REGIONS !== 'undefined'
      ? SIM_GEO_REGIONS
      : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];
  const regionColors = typeof SIM_GEO_REGION_COLORS !== 'undefined' ? SIM_GEO_REGION_COLORS : {};

  const regions = regionNames.map((name) => ({
    name,
    color: regionColors[name] || '#64748b',
    validSum: 0,
    totalMv: 0,
    byParty: {},
  }));
  const regionByName = {};
  regions.forEach((rg) => {
    regionByName[rg.name] = rg;
    selectedItems.forEach((item) => { rg.byParty[item.id] = { voteSum: 0, seats: 0 }; });
  });

  const statsById = {};
  selectedItems.forEach((item) => {
    statsById[item.id] = {
      ...item,
      wonProvs: 0,
      wonDists: Number(item.districtWinsFromSim || 0),
      seatProvs: 0,
      bestProv: null,
    };
  });

  const effSeatsTotal = isPres ? {} : getEffectiveSeatsTotal(sim);
  const provRows = [];
  let headToHeadCount = 0;

  // İttifak modunda 1.'lik kontrolü için tüm gerçek ittifak haritası
  const allianceByParty = {};
  if (mode === 'alliance') {
    for (const a of sim.allianceStats || []) {
      for (const mid of a.members || []) allianceByParty[mid] = a.id;
    }
  }

  for (const prov of PROVINCES) {
    const res = isPres ? presSim.provinceResults?.[prov.id] : sim.provinceResults?.[prov.id];
    const w = Math.max(0, Number(isPres ? (res?.turnout?.valid ?? prov.votes ?? 0) : (res?.validVotes ?? prov.votes ?? 0)));
    const effPrSeats = !isPres && res ? getEffectiveUnitSeats(res) : {};
    const rg = regionByName[prov.region || 'Marmara'] || regions[0];
    if (rg) {
      rg.validSum += w;
      rg.totalMv += Number(prov.mv) || 0;
    }

    const partyData = {};
    let topId = null;
    let topVote = -1;
    let secondVote = -1;
    let provGroupTopKey = null;

    if (mode === 'alliance' && res) {
      const grpVotes = {};
      for (const [pid, pctRaw] of Object.entries(res.simVotes || {})) {
        if (pid === 'diger') continue;
        const pct = Number(pctRaw || 0);
        const gKey = allianceByParty[pid] ? allianceByParty[pid] : `solo_${pid}`;
        grpVotes[gKey] = (grpVotes[gKey] || 0) + pct;
      }
      let bestG = -1;
      for (const [k, v] of Object.entries(grpVotes)) {
        if (v > bestG) { bestG = v; provGroupTopKey = k; }
      }
      if (selectedItems.length === 2) {
        const sortedG = Object.entries(grpVotes).sort((a, b) => b[1] - a[1]);
        const t2 = new Set(sortedG.slice(0, 2).map((x) => x[0]));
        if (t2.has(selectedItems[0].id) && t2.has(selectedItems[1].id)) headToHeadCount += 1;
      }
    }

    for (const item of selectedItems) {
      const vote = item.memberIds.reduce((sum, mid) => sum + Number(res?.simVotes?.[mid] || 0), 0);
      const seat = isPres ? 0 : item.memberIds.reduce((sum, mid) => sum + Number(effPrSeats[mid] || 0), 0);
      partyData[item.id] = { vote, seat };
      if (rg && rg.byParty[item.id]) {
        rg.byParty[item.id].voteSum += vote * w;
        rg.byParty[item.id].seats += seat;
      }
      const isProvFirst = mode === 'alliance' ? provGroupTopKey === item.id : res?.winnerId === item.id;
      if (isProvFirst) statsById[item.id].wonProvs += 1;
      if (!isPres && seat > 0) statsById[item.id].seatProvs += 1;
      if (!statsById[item.id].bestProv || vote > statsById[item.id].bestProv.vote) {
        statsById[item.id].bestProv = { name: prov.name, vote };
      }
      if (vote > topVote) {
        secondVote = topVote;
        topVote = vote;
        topId = item.id;
      } else if (vote > secondVote) {
        secondVote = vote;
      }
    }

    const margin = Math.max(0, topVote - Math.max(0, secondVote));
    if (!isPres && mode === 'party' && selectedItems.length === 2 && res) {
      const sortedAll = Object.entries(res.simVotes || {})
        .filter(([pid]) => !uiIsDigerId(pid))
        .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0));
      const t2 = new Set(sortedAll.slice(0, 2).map((x) => x[0]));
      if (t2.has(selectedItems[0].id) && t2.has(selectedItems[1].id)) headToHeadCount += 1;
    } else if (isPres && selectedItems.length === 2 && res) {
      const sortedAll = Object.entries(res.simVotes || {}).sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0));
      const t2 = new Set(sortedAll.slice(0, 2).map((x) => x[0]));
      if (t2.has(selectedItems[0].id) && t2.has(selectedItems[1].id)) headToHeadCount += 1;
    }

    const r1WinnerId = mode === 'pres2' ? r1PresSim?.provinceResults?.[prov.id]?.winnerId || null : null;
    const isFlipped = isPres
      ? (mode === 'pres2' && Boolean(r1WinnerId && res?.winnerId && r1WinnerId !== res.winnerId))
      : Boolean(res?.flipped);

    provRows.push({
      id: prov.id,
      plate: prov.plate || String(prov.id).padStart(2, '0'),
      name: prov.name,
      region: prov.region || 'Marmara',
      provMv: Number(prov.mv) || 0,
      validVotes: w,
      winnerId: topId,
      r1WinnerId,
      margin,
      flipped: isFlipped,
      partyData,
    });
  }

  return {
    mode,
    isPres,
    presSim,
    effSeatsTotal,
    parties: selectedItems.map((item) => statsById[item.id]),
    regions: regions.map((rg) => {
      const out = { name: rg.name, color: rg.color, totalMv: rg.totalMv, validSum: rg.validSum, values: {} };
      selectedItems.forEach((item) => {
        const b = rg.byParty[item.id];
        out.values[item.id] = {
          vote: rg.validSum > 0 ? b.voteSum / rg.validSum : 0,
          seats: b.seats,
        };
      });
      return out;
    }),
    provRows,
    headToHeadCount,
  };
}

let _pcCachedData = null;

function _pcHexToRgb(hex) {
  const s = String(hex || '#64748b').trim().replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [100, 116, 139];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function _pcMixWithWhite(hex, colorWeight) {
  const w = Math.max(0, Math.min(1, Number(colorWeight) || 0));
  const [r, g, b] = _pcHexToRgb(hex);
  const rr = Math.round(255 * (1 - w) + r * w);
  const gg = Math.round(255 * (1 - w) + g * w);
  const bb = Math.round(255 * (1 - w) + b * w);
  return `rgb(${rr}, ${gg}, ${bb})`;
}

function _pcFocusMainMapOnProvince(provId) {
  const pid = Number(provId);
  if (!Number.isFinite(pid)) return;
  const mode = _pcNormalizeEntityMode(_pcModalState.entityMode);
  closePartyCompareModal();
  if (mode === 'pres1' || mode === 'pres2') {
    state.electionView = 'presidential';
    state.presRoundView = mode === 'pres2' ? 2 : 1;
    _pcEnsurePresSimLoaded();
    const activeData = typeof getActivePresData === 'function' ? getActivePresData() : null;
    if (activeData && !activeData.candById?.[state.presMapCandId]) {
      state.presMapCandId = activeData.candIds?.[0];
    }
    if (activeData && !activeData.candById?.[state.presDistMapCandId]) {
      state.presDistMapCandId = activeData.candIds?.[0];
    }
  } else {
    state.electionView = 'parliament';
    if (state.mapMode === 'parliament') state.mapMode = 'winner';
  }
  state.selectedProvinceId = pid;
  state.selectedRegionId = null;
  state.selectedDistrictId = null;
  renderSummaryCards();
  if (typeof updateMapVisuals === 'function') updateMapVisuals();
  if (typeof renderProvinceDetail === 'function') renderProvinceDetail();
}

function _pcInitCompareMapIfNeeded() {
  const svgEl = document.getElementById('pcCompareMapSvg');
  if (!svgEl || typeof d3 === 'undefined') return false;
  if (_pcMapRuntime.initialized && _pcMapRuntime.svg && _pcMapRuntime.svg.node() === svgEl) {
    return true;
  }

  const svgData = typeof TURKEY_SVG_PROVINCES !== 'undefined' ? TURKEY_SVG_PROVINCES : {};
  const vb = typeof TURKEY_SVG_VIEWBOX === 'string' ? TURKEY_SVG_VIEWBOX : '-15 -15 1470 660';
  _pcMapRuntime.viewBox = vb;

  const svg = d3.select(svgEl);
  svg.attr('viewBox', vb).attr('preserveAspectRatio', 'xMidYMid meet');
  svg.selectAll('*').remove();

  const rootG = svg.append('g').attr('class', 'pc-map-root');
  const provincesG = rootG
    .append('g')
    .attr('class', 'pc-provinces-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');
  const districtsG = rootG
    .append('g')
    .attr('class', 'pc-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  const focusedDistrictsG = rootG
    .append('g')
    .attr('class', 'pc-focused-districts-layer')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .style('display', 'none');
  const bordersG = rootG
    .append('g')
    .attr('class', 'pc-borders-layer pointer-events-none')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round');

  const provItems = PROVINCES.filter((p) => svgData[p.id] && svgData[p.id].d).map((p) => ({
    id: p.id,
    name: p.name,
    d: svgData[p.id].d,
  }));

  provincesG
    .selectAll('path.pc-prov-path')
    .data(provItems, (d) => d.id)
    .join('path')
    .attr('class', 'pc-prov-path cursor-pointer')
    .attr('data-pc-map-prov', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.15)
    .on('mouseenter', (event, d) => _pcShowCompareMapTooltip(event, 'province', d.id, null))
    .on('mousemove', (event) => {
      if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
    })
    .on('mouseleave', () => {
      if (typeof hideMapTooltip === 'function') hideMapTooltip();
    })
    .on('click', (event, d) => {
      event.stopPropagation();
      _pcFocusCompareProvince(d.id, null);
    });

  bordersG
    .selectAll('path.pc-border-path')
    .data(provItems, (d) => d.id)
    .join('path')
    .attr('class', 'pc-border-path')
    .attr('data-pc-border-prov', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('fill', 'none')
    .attr('stroke', '#ffffff')
    .attr('stroke-width', 1.15)
    .style('display', 'none');

  svg.on('click', () => {
    if (_pcModalState.focusedProvId !== null) {
      _pcClearCompareProvinceFocus();
    }
  });

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 14])
    .translateExtent([
      [-80, -80],
      [1540, 720],
    ]);

  if (typeof window.configureSmoothMapZoom === 'function') {
    window.configureSmoothMapZoom(svg, rootG, zoomBehavior, {
      onTransform: (t) => {
        _pcMapRuntime.currentTransform = t;
      },
    });
  } else {
    zoomBehavior.on('zoom', (event) => {
      _pcMapRuntime.currentTransform = event.transform;
      rootG.attr('transform', event.transform);
    });
    svg.call(zoomBehavior);
    svg.on('dblclick.zoom', null);
  }

  if (typeof window.attachMapTouchLongPressTooltips === 'function') {
    window.attachMapTouchLongPressTooltips(svg.node(), {
      onLongPressTarget: (ev, target) => {
        const distEl = target.closest('[data-pc-map-dist]');
        if (distEl) {
          const pId = Number(distEl.getAttribute('data-pc-prov-id'));
          const dId = distEl.getAttribute('data-pc-map-dist');
          if (Number.isFinite(pId) && dId) {
            _pcShowCompareMapTooltip(ev, 'district', pId, dId);
            return true;
          }
        }
        const provEl = target.closest('[data-pc-map-prov]');
        if (provEl) {
          const pId = Number(provEl.getAttribute('data-pc-map-prov'));
          if (Number.isFinite(pId)) {
            _pcShowCompareMapTooltip(ev, 'province', pId, null);
            return true;
          }
        }
        return false;
      },
    });
  }

  _pcMapRuntime.svg = svg;
  _pcMapRuntime.rootG = rootG;
  _pcMapRuntime.provincesG = provincesG;
  _pcMapRuntime.districtsG = districtsG;
  _pcMapRuntime.focusedDistrictsG = focusedDistrictsG;
  _pcMapRuntime.bordersG = bordersG;
  _pcMapRuntime.zoomBehavior = zoomBehavior;
  _pcMapRuntime.currentTransform = d3.zoomIdentity;
  _pcMapRuntime.districtsBuilt = false;
  _pcMapRuntime.focusedProvId = null;
  _pcMapRuntime.lastZoomedProvId = null;
  _pcMapRuntime.initialized = true;
  return true;
}

function _pcGetCompareDistrictDataMap() {
  return typeof getProvinceDistrictsDataMap === 'function'
    ? getProvinceDistrictsDataMap()
    : (typeof PROVINCE_DISTRICTS_DATA !== 'undefined' ? PROVINCE_DISTRICTS_DATA : window.PROVINCE_DISTRICTS_DATA);
}

function _pcResetCompareMapZoom(animate = true) {
  _pcMapRuntime.lastZoomedProvId = null;
  if (!_pcMapRuntime.initialized || !_pcMapRuntime.svg || !_pcMapRuntime.zoomBehavior || typeof d3 === 'undefined') return;
  if (animate) {
    _pcMapRuntime.svg.transition().duration(260).call(_pcMapRuntime.zoomBehavior.transform, d3.zoomIdentity);
  } else {
    _pcMapRuntime.svg.call(_pcMapRuntime.zoomBehavior.transform, d3.zoomIdentity);
  }
}

function _pcZoomCompareMapToProvince(provId) {
  if (!_pcMapRuntime.initialized || !_pcMapRuntime.svg || !_pcMapRuntime.zoomBehavior || typeof d3 === 'undefined') return;
  const vbParts = String(_pcMapRuntime.viewBox || '-15 -15 1470 660').split(/\s+/).map(Number);
  const vbX = Number.isFinite(vbParts[0]) ? vbParts[0] : -15;
  const vbY = Number.isFinite(vbParts[1]) ? vbParts[1] : -15;
  const vbW = vbParts[2] > 0 ? vbParts[2] : 1470;
  const vbH = vbParts[3] > 0 ? vbParts[3] : 660;

  let bbox = null;
  const tryBBox = (node) => {
    if (!node || typeof node.getBBox !== 'function') return null;
    try {
      const b = node.getBBox();
      return b && b.width > 0 && b.height > 0 ? b : null;
    } catch (_) {
      return null;
    }
  };

  const provHidden = _pcMapRuntime.provincesG.style('display') === 'none';
  if (!provHidden) {
    const provPathNode = _pcMapRuntime.provincesG
      .selectAll('path.pc-prov-path')
      .filter(function () {
        return Number(this.getAttribute('data-pc-map-prov')) === Number(provId);
      })
      .node();
    bbox = tryBBox(provPathNode);
  }
  if (!bbox && _pcMapRuntime.bordersG) {
    const borderPathNode = _pcMapRuntime.bordersG
      .selectAll('path.pc-border-path')
      .filter(function () {
        return Number(this.getAttribute('data-pc-border-prov')) === Number(provId);
      })
      .node();
    bbox = tryBBox(borderPathNode);
  }
  if (!bbox && _pcMapRuntime.districtsG) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    _pcMapRuntime.districtsG
      .selectAll('path.pc-dist-path')
      .filter(function () {
        return Number(this.getAttribute('data-pc-prov-id')) === Number(provId);
      })
      .each(function () {
        const b = tryBBox(this);
        if (!b) return;
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.width > maxX) maxX = b.x + b.width;
        if (b.y + b.height > maxY) maxY = b.y + b.height;
      });
    if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
      bbox = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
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
  _pcMapRuntime.lastZoomedProvId = Number(provId);
  _pcMapRuntime.svg.transition().duration(360).call(_pcMapRuntime.zoomBehavior.transform, transform);
}

function _pcFocusCompareProvince(provId, distId) {
  const pid = Number(provId);
  if (!Number.isFinite(pid)) return;
  const sameProv = _pcModalState.focusedProvId === pid;
  _pcModalState.focusedProvId = pid;
  _pcModalState.selectedDistId = distId || null;
  if (!sameProv) {
    _pcModalState.selectedRegionId = null;
    _pcMapRuntime.lastZoomedProvId = null;
  } else if (distId && typeof DISTRICT_TO_ELECTORAL_REGION !== 'undefined' && DISTRICT_TO_ELECTORAL_REGION?.[distId]) {
    const distRegId = DISTRICT_TO_ELECTORAL_REGION[distId].id;
    if (_pcModalState.selectedRegionId && _pcModalState.selectedRegionId !== distRegId) {
      _pcModalState.selectedRegionId = distRegId;
    }
  }
  renderPartyCompareMap();
}

function _pcClearCompareProvinceFocus() {
  if (typeof hideMapTooltip === 'function') hideMapTooltip();
  _pcModalState.focusedProvId = null;
  _pcModalState.selectedRegionId = null;
  _pcModalState.selectedDistId = null;
  _pcResetCompareMapZoom(true);
  renderPartyCompareMap();
}

function _pcEnsureFocusedProvinceDistricts(provId) {
  if (!_pcMapRuntime.initialized || !_pcMapRuntime.focusedDistrictsG) return null;
  const allDistData = _pcGetCompareDistrictDataMap();
  const cfg = allDistData ? allDistData[provId] : null;
  if (!cfg || !Array.isArray(cfg.districts)) {
    _pcMapRuntime.focusedDistrictsG.selectAll('*').remove();
    _pcMapRuntime.focusedProvId = null;
    return null;
  }
  if (_pcMapRuntime.focusedProvId !== Number(provId)) {
    _pcMapRuntime.focusedDistrictsG.selectAll('*').remove();
    _pcMapRuntime.focusedDistrictsG
      .selectAll('path.pc-focused-dist-path')
      .data(cfg.districts, (d) => d.id)
      .join('path')
      .attr('class', 'pc-focused-dist-path cursor-pointer')
      .attr('data-pc-prov-id', cfg.provId)
      .attr('data-pc-map-dist', (d) => d.id)
      .attr('d', (d) => d.d)
      .on('mouseenter', (event, d) => _pcShowCompareMapTooltip(event, 'district', cfg.provId, d.id))
      .on('mousemove', (event) => {
        if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
      })
      .on('mouseleave', () => {
        if (typeof hideMapTooltip === 'function') hideMapTooltip();
      })
      .on('click', (event, d) => {
        event.stopPropagation();
        _pcModalState.selectedDistId = d.id;
        _pcShowCompareMapTooltip(event, 'district', cfg.provId, d.id);
        renderPartyCompareMap();
      });
    _pcMapRuntime.focusedProvId = Number(provId);
  }
  return cfg;
}

function _pcEnsureCompareDistrictsBuilt() {
  if (!_pcMapRuntime.initialized || _pcMapRuntime.districtsBuilt) return _pcMapRuntime.districtsBuilt;
  const allDistData = _pcGetCompareDistrictDataMap();
  if (!allDistData || !_pcMapRuntime.districtsG) return false;

  const flat = [];
  for (const pk of Object.keys(allDistData)) {
    const cfg = allDistData[pk];
    if (!cfg || !Array.isArray(cfg.districts)) continue;
    for (const d of cfg.districts) {
      flat.push({ id: d.id, provId: cfg.provId, name: d.name, d: d.d });
    }
  }

  _pcMapRuntime.districtsG
    .selectAll('path.pc-dist-path')
    .data(flat, (d) => d.id)
    .join('path')
    .attr('class', 'pc-dist-path cursor-pointer')
    .attr('data-pc-prov-id', (d) => d.provId)
    .attr('data-pc-map-dist', (d) => d.id)
    .attr('d', (d) => d.d)
    .attr('stroke', 'rgba(255,255,255,0.65)')
    .attr('stroke-width', 0.45)
    .on('mouseenter', (event, d) => _pcShowCompareMapTooltip(event, 'district', d.provId, d.id))
    .on('mousemove', (event) => {
      if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
    })
    .on('mouseleave', () => {
      if (typeof hideMapTooltip === 'function') hideMapTooltip();
    })
    .on('click', (event, d) => {
      event.stopPropagation();
      _pcFocusCompareProvince(d.provId, d.id);
      _pcShowCompareMapTooltip(event, 'district', d.provId, d.id);
    });

  _pcMapRuntime.districtsBuilt = true;
  return true;
}

function _pcComputeUnitResult(entities, votesMap, seatsMap, isSeatsMode) {
  let top = null;
  let topVal = -1;
  let secondVal = -1;
  let tie = false;

  const ranked = entities.map((item) => {
    const vote = item.memberIds.reduce((sum, mid) => sum + Number(votesMap?.[mid] || 0), 0);
    const seat = seatsMap
      ? item.memberIds.reduce((sum, mid) => sum + Number(seatsMap?.[mid] || 0), 0)
      : 0;
    const metric = isSeatsMode ? seat : vote;
    return { item, vote, seat, metric };
  });

  ranked.sort((a, b) => (b.metric - a.metric) || (b.vote - a.vote));
  if (ranked.length > 0) {
    top = ranked[0];
    topVal = ranked[0].metric;
    secondVal = ranked.length > 1 ? ranked[1].metric : 0;
    if (ranked.length > 1 && Math.abs(ranked[0].metric - ranked[1].metric) < 1e-6) {
      tie = true;
    }
  }
  const hasWinner = Boolean(top && topVal > 0 && !tie);
  const margin = top ? Math.max(0, topVal - Math.max(0, secondVal)) : 0;
  return { ranked, top, topVal, secondVal, tie, hasWinner, margin };
}

function _pcMixRgb(rgbA, rgbB, t) {
  const w = Math.max(0, Math.min(1, Number(t) || 0));
  return [
    Math.round(rgbA[0] + (rgbB[0] - rgbA[0]) * w),
    Math.round(rgbA[1] + (rgbB[1] - rgbA[1]) * w),
    Math.round(rgbA[2] + (rgbB[2] - rgbA[2]) * w),
  ];
}

function _pcDarkenHex(hex, factor = 0.28) {
  const [r, g, b] = _pcHexToRgb(hex);
  const f = Math.max(0, Math.min(1, 1 - factor));
  return [Math.round(r * f), Math.round(g * f), Math.round(b * f)];
}

function _pcResolveMapScale(autoMin, autoMax, cfg) {
  if (typeof resolveIntensityScaleBounds === 'function') {
    return resolveIntensityScaleBounds(autoMin, autoMax, cfg);
  }
  const aMin = Number.isFinite(Number(autoMin)) ? Number(autoMin) : 0;
  const aMax = Number.isFinite(Number(autoMax)) ? Number(autoMax) : 0;
  const mode = cfg?.mode === 'custom' ? 'custom' : 'auto';
  const curve = cfg?.curve === 'linear' || cfg?.curve === 'strong' ? cfg.curve : 'soft';
  const gamma = curve === 'soft' ? 0.65 : curve === 'strong' ? 1.6 : 1;
  let minVal = mode === 'custom' && cfg?.min !== null && cfg?.min !== undefined && Number.isFinite(Number(cfg.min)) ? Math.max(0, Math.min(100, Number(cfg.min))) : aMin;
  let maxVal = mode === 'custom' && cfg?.max !== null && cfg?.max !== undefined && Number.isFinite(Number(cfg.max)) ? Math.max(0, Math.min(100, Number(cfg.max))) : aMax;
  if (maxVal < minVal + 0.05) {
    if (minVal + 0.1 <= 100) maxVal = minVal + 0.1;
    else minVal = Math.max(0, maxVal - 0.1);
  }
  return { minVal, maxVal, autoMinVal: aMin, autoMaxVal: aMax, mode, curve, gamma, isCustom: mode === 'custom' || curve !== 'soft' };
}

function _pcBuildScaleGradientCss(gamma, mapMode) {
  const g = Number.isFinite(Number(gamma)) && Number(gamma) > 0 ? Number(gamma) : 1;
  if (mapMode === 'margin' && typeof buildNeutralIntensityGradient === 'function') {
    return buildNeutralIntensityGradient(g);
  }
  const stops = [0, 0.25, 0.5, 0.75, 1];
  const lowRgb = mapMode === 'winner' ? [203, 213, 225] : mapMode === 'seats' ? [148, 163, 184] : [248, 250, 252];
  const highRgb = [15, 23, 42];
  const parts = stops.map((s) => {
    const u = Math.pow(s, g);
    const [r, gr, b] = _pcMixRgb(lowRgb, highRgb, u);
    return `rgb(${r}, ${gr}, ${b}) ${Math.round(s * 100)}%`;
  });
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

function _pcSyncCompareMapScaleUI(mapMode, resolved) {
  const modal = document.getElementById('partyCompareModal');
  if (!modal || !resolved) return;
  const isSeats = mapMode === 'seats';
  const unit = isSeats ? ' MV' : 'p';
  const fmt = (v) => (isSeats ? String(Math.round(v * 10) / 10) : v.toFixed(1));

  modal.querySelectorAll('button[data-pc-scale-mode]').forEach((btn) => {
    const active = btn.getAttribute('data-pc-scale-mode') === resolved.mode;
    btn.className = active
      ? 'pc-scale-mode-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'pc-scale-mode-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  modal.querySelectorAll('button[data-pc-scale-curve]').forEach((btn) => {
    const active = btn.getAttribute('data-pc-scale-curve') === resolved.curve;
    btn.className = active
      ? 'pc-scale-curve-btn px-1.5 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'pc-scale-curve-btn px-1.5 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const minLbl = document.getElementById('pcScaleMinLabel');
  const maxLbl = document.getElementById('pcScaleMaxLabel');
  if (minLbl) minLbl.textContent = isSeats ? 'Alt MV' : 'Alt p';
  if (maxLbl) maxLbl.textContent = isSeats ? 'Üst MV' : 'Üst p';

  const cfg = _pcModalState.mapScales?.[mapMode];
  const minInput = document.getElementById('pcMapScaleMinInput');
  const maxInput = document.getElementById('pcMapScaleMaxInput');
  const stepVal = isSeats ? '1' : '0.5';
  if (minInput) {
    minInput.step = stepVal;
    if (document.activeElement !== minInput) {
      minInput.value =
        resolved.mode === 'custom' && cfg?.min !== null && cfg?.min !== undefined && Number.isFinite(Number(cfg.min))
          ? String(cfg.min)
          : fmt(resolved.autoMinVal);
      minInput.classList.toggle('text-slate-400', resolved.mode !== 'custom');
      minInput.classList.toggle('text-slate-900', resolved.mode === 'custom');
    }
  }
  if (maxInput) {
    maxInput.step = stepVal;
    if (document.activeElement !== maxInput) {
      maxInput.value =
        resolved.mode === 'custom' && cfg?.max !== null && cfg?.max !== undefined && Number.isFinite(Number(cfg.max))
          ? String(cfg.max)
          : fmt(resolved.autoMaxVal);
      maxInput.classList.toggle('text-slate-400', resolved.mode !== 'custom');
      maxInput.classList.toggle('text-slate-900', resolved.mode === 'custom');
    }
  }

  const hintEl = document.getElementById('pcMapScaleAutoHint');
  if (hintEl) hintEl.textContent = `Oto: ${fmt(resolved.autoMinVal)}${unit} – ${fmt(resolved.autoMaxVal)}${unit}`;
  const resetBtn = document.getElementById('pcMapScaleResetBtn');
  if (resetBtn) resetBtn.classList.toggle('hidden', !resolved.isCustom);
}

function _pcPickCompareFill(res, mapMode, scaleResolved) {
  if (!res || !res.top || res.topVal <= 0) return '#e2e8f0';
  if (res.tie) return '#94a3b8';
  const color = res.top.item.color || '#64748b';
  const minVal = scaleResolved ? scaleResolved.minVal : 0;
  const maxVal = scaleResolved ? scaleResolved.maxVal : 22;
  const gamma = scaleResolved ? scaleResolved.gamma : 1;
  const span = Math.max(0.05, maxVal - minVal);
  const rawT = Math.max(0, Math.min(1, (res.margin - minVal) / span));
  const u = Math.pow(rawT, gamma);

  const baseRgb = _pcHexToRgb(color);
  const darkRgb = _pcDarkenHex(color, mapMode === 'margin' ? 0.34 : 0.2);

  if (mapMode === 'margin') {
    const paleRgb = _pcMixRgb([248, 250, 252], baseRgb, 0.14);
    const out = u <= 0.65 ? _pcMixRgb(paleRgb, baseRgb, u / 0.65) : _pcMixRgb(baseRgb, darkRgb, (u - 0.65) / 0.35);
    return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
  }
  if (mapMode === 'seats') {
    const softRgb = _pcMixRgb([255, 255, 255], baseRgb, 0.48);
    const out = u <= 0.7 ? _pcMixRgb(softRgb, baseRgb, u / 0.7) : _pcMixRgb(baseRgb, darkRgb, (u - 0.7) / 0.3);
    return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
  }
  // 'winner': en dar farkta bile parti rengi rahat seçilir, yüksek farkta koyulaşır
  const softRgb = _pcMixRgb([255, 255, 255], baseRgb, 0.32);
  const out = u <= 0.72 ? _pcMixRgb(softRgb, baseRgb, u / 0.72) : _pcMixRgb(baseRgb, darkRgb, (u - 0.72) / 0.28);
  return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
}

function _pcShowCompareMapTooltip(event, level, provId, distId) {
  if (event && event.type === 'mouseenter' && !event._fromLongPress && typeof window.isTouchTooltipBlocked === 'function' && window.isTouchTooltipBlocked()) {
    return;
  }
  const tipEl = document.getElementById('mapTooltip');
  if (!tipEl || !_pcCachedData || !state.sim) return;
  const { parties, mode, isPres, presSim } = _pcCachedData;
  const srcSim = isPres ? presSim : state.sim;
  if (!srcSim) return;
  const isSeatsMode = !isPres && level === 'province' && _pcModalState.mapMode === 'seats';

  const prov = PROVINCE_MAP[provId];
  let title = prov ? `${String(prov.plate || prov.id).padStart(2, '0')} · ${prov.name}` : `İl ${provId}`;
  let sub = prov ? `${prov.region || ''}${isPres ? '' : ` · ${prov.mv || 0} MV`}` : '';
  let votesMap = {};
  let seatsMap = null;

  if (level === 'district' && distId) {
    const dSim = srcSim.districtDemos?.[provId];
    const dMeta = (dSim?.districts || []).find((x) => x.id === distId);
    const dRes = dSim?.districtResults?.[distId];
    const regTag = typeof DISTRICT_TO_ELECTORAL_REGION !== 'undefined' ? DISTRICT_TO_ELECTORAL_REGION?.[distId] : null;
    votesMap = dRes?.simVotes || {};
    title = dMeta?.name || distId;
    sub = prov
      ? `${prov.name}${regTag?.shortName ? ` · ${regTag.shortName}` : ''} · İlçe`
      : 'İlçe';
  } else {
    const pRes = srcSim.provinceResults?.[provId];
    votesMap = pRes?.simVotes || {};
    seatsMap = !isPres && pRes ? getEffectiveUnitSeats(pRes) : null;
    if (isPres && pRes?.turnout?.valid) {
      sub = `${prov?.region || ''}${prov?.region ? ' · ' : ''}~${Math.round(pRes.turnout.valid).toLocaleString('tr-TR')} oy`;
    }
  }

  const res = _pcComputeUnitResult(parties, votesMap, seatsMap, isSeatsMode);
  const rowsHtml = res.ranked
    .map((r, i) => {
      const leadCls = i === 0 && !res.tie && r.metric > 0 ? 'font-extrabold text-white' : 'text-slate-200';
      const rightVal =
        !isPres && level === 'province'
          ? `%${r.vote.toFixed(1)} <span class="ml-1 px-1 rounded text-[9.5px] font-bold ${r.seat > 0 ? 'text-white' : 'bg-slate-700 text-slate-300'}" style="${r.seat > 0 ? `background:${r.item.color}` : ''}">${r.seat} MV</span>`
          : `%${r.vote.toFixed(1)}`;
      return `
        <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
          <span class="inline-flex items-center gap-1.5 min-w-0">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${r.item.color}"></span>
            <span class="truncate ${leadCls}">${escapeHtml(r.item.short)}</span>
          </span>
          <span class="shrink-0 font-mono ${leadCls}">${rightVal}</span>
        </div>
      `;
    })
    .join('');

  const isSoloCompare = parties.length === 1;
  const marginBadge = res.tie
    ? '<span class="text-slate-300 font-bold">Eşitlik</span>'
    : res.top && res.topVal > 0
      ? isSoloCompare
        ? `<span class="font-bold" style="color:#ffffff">${escapeHtml(res.top.item.short)}</span> <span class="text-emerald-300 font-mono font-bold">${isSeatsMode ? `${res.top.seat} MV` : `%${res.top.vote.toFixed(1)}`}</span>`
        : `<span class="font-bold" style="color:#ffffff">${escapeHtml(res.top.item.short)}</span> <span class="text-emerald-300 font-mono font-bold">+${isSeatsMode ? `${res.margin} MV` : `${res.margin.toFixed(1)}p`}</span>`
      : '<span class="text-slate-400">Veri yok</span>';

  const modeBadge = mode === 'pres2' ? 'CB 2. Tur' : mode === 'pres1' ? 'CB 1. Tur' : mode === 'alliance' ? 'İttifak' : 'Parti';
  tipEl.innerHTML = `
    <div class="flex items-start justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-700/80">
      <div class="min-w-0">
        <div class="font-extrabold text-white text-[12px] truncate">${escapeHtml(title)}</div>
        <div class="text-[10px] text-slate-400 truncate">${escapeHtml(sub)}</div>
      </div>
      <span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 shrink-0">${modeBadge}</span>
    </div>
    <div class="space-y-1">${rowsHtml}</div>
    <div class="mt-1.5 pt-1.5 border-t border-slate-700/80 flex items-center justify-between gap-2 text-[10.5px]">
      <span class="text-slate-400">${isSoloCompare ? (isSeatsMode ? 'Vekil sayısı:' : 'Oy oranı:') : 'Fark (seçililer):'}</span>
      <span>${marginBadge}</span>
    </div>
  `;
  tipEl._cachedW = 0;
  tipEl._cachedH = 0;
  tipEl.classList.remove('hidden');
  if (typeof moveMapTooltip === 'function') moveMapTooltip(event);
}

function renderPartyCompareMap() {
  const modal = document.getElementById('partyCompareModal');
  if (!modal || !_pcCachedData || !state.sim) return;
  if (!_pcInitCompareMapIfNeeded()) return;

  const { parties, mode, isPres, presSim } = _pcCachedData;
  const srcSim = isPres ? presSim : state.sim;
  if (!srcSim) return;
  const level = _pcModalState.mapLevel === 'district' ? 'district' : 'province';
  const focusedPid =
    _pcModalState.focusedProvId !== null && Number.isFinite(Number(_pcModalState.focusedProvId))
      ? Number(_pcModalState.focusedProvId)
      : null;
  const focusedProv = focusedPid !== null ? PROVINCE_MAP[focusedPid] || null : null;
  const effectiveFocusedPid = focusedProv ? focusedPid : null;
  if (focusedPid !== null && !focusedProv) {
    _pcModalState.focusedProvId = null;
    _pcModalState.selectedRegionId = null;
    _pcModalState.selectedDistId = null;
  }

  const focusedProvRes = effectiveFocusedPid !== null ? srcSim.provinceResults?.[effectiveFocusedPid] || null : null;
  const activeRegionObj =
    effectiveFocusedPid !== null &&
    _pcModalState.selectedRegionId &&
    focusedProvRes?.regionById?.[_pcModalState.selectedRegionId]
      ? focusedProvRes.regionById[_pcModalState.selectedRegionId]
      : null;
  if (_pcModalState.selectedRegionId && !activeRegionObj) {
    _pcModalState.selectedRegionId = null;
  }
  const activeRegionDistSet = activeRegionObj ? new Set(activeRegionObj.districtIds || []) : null;

  const isDistrictDataView = level === 'district' || effectiveFocusedPid !== null;
  const mapMode = (isPres || isDistrictDataView) && _pcModalState.mapMode === 'seats' ? 'winner' : _pcModalState.mapMode;
  const isSeatsMode = !isPres && !isDistrictDataView && mapMode === 'seats';

  modal.querySelectorAll('button[data-pc-map-mode]').forEach((btn) => {
    const id = btn.getAttribute('data-pc-map-mode');
    const disabled = (isPres || isDistrictDataView) && id === 'seats';
    const active = id === mapMode;
    btn.disabled = disabled;
    btn.className = disabled
      ? 'pc-map-mode-btn px-2 py-0.5 rounded-md font-semibold text-slate-300 cursor-not-allowed opacity-60 transition'
      : active
        ? 'pc-map-mode-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'pc-map-mode-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (disabled) {
      btn.title = isPres
        ? 'CB sonuçlarında milletvekili hesabı olmadığı için kullanılamaz'
        : 'İlçe bazında vekil hesabı olmadığı için yalnızca il düzeyinde kullanılabilir';
    } else btn.removeAttribute('title');
  });

  modal.querySelectorAll('button[data-pc-map-level]').forEach((btn) => {
    const active = btn.getAttribute('data-pc-map-level') === level;
    btn.className = active
      ? 'pc-map-level-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'pc-map-level-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const focusBar = document.getElementById('pcMapFocusBar');
  const focusBadge = document.getElementById('pcMapFocusedProvBadge');
  if (focusBar) focusBar.classList.toggle('hidden', effectiveFocusedPid === null);
  if (focusBadge && focusedProv) {
    focusBadge.textContent = activeRegionObj
      ? `${String(focusedProv.plate || focusedProv.id).padStart(2, '0')} ${focusedProv.name} · ${activeRegionObj.shortName || `${activeRegionObj.regionNo}. Bölge`}`
      : `${String(focusedProv.plate || focusedProv.id).padStart(2, '0')} ${focusedProv.name} İlçeleri`;
  }

  const subBadge = document.getElementById('pcMapSubBadge');
  if (subBadge) {
    const isSolo = parties.length === 1;
    const modeLabel =
      isSolo
        ? (mapMode === 'seats' ? 'Vekil Dağılımı' : 'Oy Yoğunluğu')
        : mapMode === 'seats'
          ? 'Vekil Lideri'
          : mapMode === 'margin'
            ? 'Fark Yoğunluğu'
            : 'Oy Lideri';
    const scopeLabel = activeRegionObj
      ? `${activeRegionObj.name}`
      : effectiveFocusedPid !== null && focusedProv
        ? `${focusedProv.name} ilçeleri`
        : level === 'district'
          ? '973 ilçe'
          : '81 il';
    const entityNoun = isPres ? (mode === 'pres2' ? 'finalist' : 'aday') : mode === 'alliance' ? 'ittifak' : 'parti';
    subBadge.textContent = isSolo
      ? `${parties[0].short} · ${scopeLabel} · ${modeLabel}`
      : `${parties.length} ${entityNoun} · ${scopeLabel} · ${modeLabel}`;
  }

  const hintBadge = document.getElementById('pcMapHintBadge');
  if (hintBadge) {
    hintBadge.textContent =
      effectiveFocusedPid !== null
        ? 'Başka ile dönmek için boş alana veya "Tüm Türkiye" düğmesine tıklayın'
        : level === 'district'
          ? 'İlçeye tıklayarak bağlı olduğu ilin ilçelerine odaklanın'
          : 'İle tıklayarak ilçelerini görebilirsiniz · yakınlaştırmak için kaydırın';
  }

  const winCounts = {};
  parties.forEach((p) => { winCounts[p.id] = 0; });
  let tieCount = 0;
  let emptyCount = 0;

  const isDistrictRender = level === 'district' && _pcEnsureCompareDistrictsBuilt();
  const focusedDistCfg =
    !isDistrictRender && effectiveFocusedPid !== null
      ? _pcEnsureFocusedProvinceDistricts(effectiveFocusedPid)
      : null;

  const unitResults = [];
  let autoMinMargin = Infinity;
  let autoMaxMargin = -Infinity;

  const trackRes = (res) => {
    if (!res.top || res.topVal <= 0) emptyCount += 1;
    else if (res.tie) tieCount += 1;
    else {
      winCounts[res.top.item.id] = (winCounts[res.top.item.id] || 0) + 1;
      if (res.margin < autoMinMargin) autoMinMargin = res.margin;
      if (res.margin > autoMaxMargin) autoMaxMargin = res.margin;
    }
  };

  if (isDistrictRender) {
    _pcMapRuntime.provincesG.style('display', 'none');
    _pcMapRuntime.focusedDistrictsG.style('display', 'none');
    _pcMapRuntime.districtsG.style('display', null);

    _pcMapRuntime.districtsG
      .selectAll('path.pc-dist-path')
      .each(function (d) {
        const dRes = srcSim.districtDemos?.[d.provId]?.districtResults?.[d.id];
        const res = _pcComputeUnitResult(parties, dRes?.simVotes || {}, null, false);
        const inProv = effectiveFocusedPid === null || Number(d.provId) === effectiveFocusedPid;
        const inScope = inProv && (!activeRegionDistSet || activeRegionDistSet.has(d.id));
        if (inScope) trackRes(res);
        unitResults.push({ node: this, res, kind: 'dist', provId: Number(d.provId), distId: d.id, inScope });
      });

    _pcMapRuntime.bordersG
      .selectAll('path.pc-border-path')
      .style('display', null)
      .attr('stroke', (d) =>
        effectiveFocusedPid !== null && Number(d.id) === effectiveFocusedPid ? '#0f172a' : '#ffffff'
      )
      .attr('stroke-width', (d) =>
        effectiveFocusedPid !== null && Number(d.id) === effectiveFocusedPid ? 1.85 : 1.15
      )
      .attr('stroke-opacity', (d) =>
        effectiveFocusedPid !== null && Number(d.id) !== effectiveFocusedPid ? 0.55 : 1
      );
    if (effectiveFocusedPid !== null) {
      _pcMapRuntime.bordersG
        .selectAll('path.pc-border-path')
        .filter((d) => Number(d.id) === effectiveFocusedPid)
        .raise();
    }
  } else {
    _pcMapRuntime.provincesG.style('display', null);
    _pcMapRuntime.districtsG.style('display', 'none');
    _pcMapRuntime.bordersG.selectAll('path.pc-border-path').style('display', 'none');

    _pcMapRuntime.provincesG.selectAll('path.pc-prov-path').each(function (d) {
      const pRes = srcSim.provinceResults?.[d.id];
      const effSeats = !isPres && pRes ? getEffectiveUnitSeats(pRes) : {};
      const res = _pcComputeUnitResult(parties, pRes?.simVotes || {}, effSeats, isSeatsMode);
      if (effectiveFocusedPid === null) trackRes(res);
      unitResults.push({ node: this, res, kind: 'prov', provId: Number(d.id), distId: null });
    });

    if (focusedDistCfg && effectiveFocusedPid !== null) {
      const vbParts = (focusedDistCfg.viewBox || '0 0 180 120').split(/\s+/).map(Number);
      const vbScale = Math.max(vbParts[2] || 180, vbParts[3] || 120);
      const baseStroke = Math.max(0.28, Math.min(0.95, vbScale * 0.0042));
      const regStroke = Math.max(0.65, Math.min(1.65, vbScale * 0.0072));
      const selStroke = Math.max(0.85, Math.min(2.3, vbScale * 0.01));

      _pcMapRuntime.focusedDistrictsG.style('display', null);
      _pcMapRuntime.focusedDistrictsG
        .selectAll('path.pc-focused-dist-path')
        .each(function (d) {
          const dRes = srcSim.districtDemos?.[effectiveFocusedPid]?.districtResults?.[d.id];
          const res = _pcComputeUnitResult(parties, dRes?.simVotes || {}, null, false);
          const inReg = !activeRegionDistSet || activeRegionDistSet.has(d.id);
          if (inReg) trackRes(res);
          unitResults.push({
            node: this,
            res,
            kind: 'focusedDist',
            provId: effectiveFocusedPid,
            distId: d.id,
            inReg,
            baseStroke,
            regStroke,
            selStroke,
          });
        });
    } else {
      _pcMapRuntime.focusedDistrictsG.style('display', 'none');
    }
  }

  if (!Number.isFinite(autoMinMargin)) autoMinMargin = 0;
  if (!Number.isFinite(autoMaxMargin) || autoMaxMargin <= autoMinMargin) autoMaxMargin = autoMinMargin + (isSeatsMode ? 1 : 10);

  if (!_pcModalState.mapScales) _pcModalState.mapScales = {};
  if (!_pcModalState.mapScales[mapMode]) {
    _pcModalState.mapScales[mapMode] = { mode: 'auto', min: null, max: null, curve: 'soft' };
  }
  const scaleResolved = _pcResolveMapScale(autoMinMargin, autoMaxMargin, _pcModalState.mapScales[mapMode]);

  for (let i = 0; i < unitResults.length; i++) {
    const entry = unitResults[i];
    const sel = d3.select(entry.node);
    sel.attr('fill', _pcPickCompareFill(entry.res, mapMode, scaleResolved));
    if (entry.kind === 'prov') {
      const isFocused = effectiveFocusedPid !== null && entry.provId === effectiveFocusedPid;
      sel
        .attr('fill-opacity', effectiveFocusedPid === null ? 1 : isFocused ? 0.12 : 0.32)
        .attr('stroke', isFocused ? '#0f172a' : '#ffffff')
        .attr('stroke-width', isFocused ? 1.85 : 1.15);
    } else if (entry.kind === 'dist') {
      const isSel = _pcModalState.selectedDistId && entry.distId === _pcModalState.selectedDistId;
      const inProv = effectiveFocusedPid === null || entry.provId === effectiveFocusedPid;
      const op = !inProv ? 0.24 : entry.inScope ? 1 : 0.22;
      sel
        .attr('fill-opacity', op)
        .attr('stroke', isSel || (activeRegionDistSet && entry.inScope) ? '#0f172a' : 'rgba(255,255,255,0.65)')
        .attr('stroke-width', isSel ? 1.05 : (activeRegionDistSet && entry.inScope) ? 0.72 : 0.45);
    } else if (entry.kind === 'focusedDist') {
      const isSel = _pcModalState.selectedDistId && entry.distId === _pcModalState.selectedDistId;
      const op = activeRegionDistSet ? (entry.inReg ? 1 : 0.22) : 1;
      const strokeColor = isSel
        ? '#0f172a'
        : activeRegionDistSet
          ? (entry.inReg ? '#0f172a' : 'rgba(255,255,255,0.65)')
          : '#ffffff';
      const sw = isSel
        ? entry.selStroke
        : activeRegionDistSet && entry.inReg
          ? entry.regStroke
          : entry.baseStroke;
      sel
        .attr('fill-opacity', op)
        .attr('stroke', strokeColor)
        .attr('stroke-width', sw);
    }
  }

  if (effectiveFocusedPid !== null && !isDistrictRender) {
    _pcMapRuntime.provincesG
      .selectAll('path.pc-prov-path')
      .filter((d) => Number(d.id) === effectiveFocusedPid)
      .raise();
    if (activeRegionDistSet) {
      _pcMapRuntime.focusedDistrictsG
        .selectAll('path.pc-focused-dist-path')
        .filter((d) => activeRegionDistSet.has(d.id))
        .raise();
    }
    if (_pcModalState.selectedDistId) {
      _pcMapRuntime.focusedDistrictsG
        .selectAll('path.pc-focused-dist-path')
        .filter((d) => d.id === _pcModalState.selectedDistId)
        .raise();
    }
  } else if (effectiveFocusedPid !== null && isDistrictRender) {
    if (activeRegionDistSet) {
      _pcMapRuntime.districtsG
        .selectAll('path.pc-dist-path')
        .filter((d) => activeRegionDistSet.has(d.id))
        .raise();
    }
    if (_pcModalState.selectedDistId) {
      _pcMapRuntime.districtsG
        .selectAll('path.pc-dist-path')
        .filter((d) => d.id === _pcModalState.selectedDistId)
        .raise();
    }
  }

  if (effectiveFocusedPid !== null && _pcMapRuntime.lastZoomedProvId !== effectiveFocusedPid) {
    _pcZoomCompareMapToProvince(effectiveFocusedPid);
  }

  _pcSyncCompareMapScaleUI(mapMode, scaleResolved);

  const legendEl = document.getElementById('pcMapLegend');
  if (legendEl) {
    const unit = isDistrictDataView ? 'ilçe' : 'il';
    const itemsHtml = parties
      .map((p) => {
        const cnt = winCounts[p.id] || 0;
        return `
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-slate-200/90 font-bold text-slate-800">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
            <span>${escapeHtml(p.short)}</span>
            <span class="text-slate-500 font-semibold">${cnt} ${unit}</span>
          </span>
        `;
      })
      .join('');
    const tieHtml = tieCount > 0
      ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/90 font-semibold text-slate-600"><span class="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0"></span>Eşitlik ${tieCount} ${unit}</span>`
      : '';
    const emptyHtml = emptyCount > 0 && isSeatsMode
      ? `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200/80 font-semibold text-slate-500"><span class="w-2.5 h-2.5 rounded-full bg-slate-200 shrink-0"></span>MV yok ${emptyCount} ${unit}</span>`
      : '';
    const gradCss = _pcBuildScaleGradientCss(scaleResolved.gamma, mapMode);
    const scaleUnit = isSeatsMode ? ' MV' : 'p';
    const fmtBound = (v) => (isSeatsMode ? String(Math.round(v * 10) / 10) : v.toFixed(1));
    const scaleHint = `
      <span class="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 ml-auto tabular-nums">
        <span>${fmtBound(scaleResolved.minVal)}${scaleUnit}</span>
        <span class="w-20 h-2 rounded-full border border-slate-200" style="background:${gradCss}"></span>
        <span>${fmtBound(scaleResolved.maxVal)}${scaleUnit}+</span>
        ${scaleResolved.isCustom ? '<span class="px-1 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[9px] font-bold">Özel</span>' : ''}
      </span>
    `;
    legendEl.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${itemsHtml}${tieHtml}${emptyHtml}</div>${scaleHint}`;
  }

  renderPartyCompareMapSelectionStats(effectiveFocusedPid, _pcModalState.selectedRegionId, _pcModalState.selectedDistId);
}

function _pcSumEntityVote(entity, votesMap) {
  if (!entity || !votesMap) return 0;
  return entity.memberIds.reduce((sum, mid) => sum + Number(votesMap[mid] || 0), 0);
}

function _pcRenderDeltaBadge(diff) {
  if (!Number.isFinite(diff) || Math.abs(diff) < 0.05) {
    return '<span class="text-slate-400 font-semibold">0.0p</span>';
  }
  const cls = diff > 0 ? 'text-emerald-700 bg-emerald-50 border-emerald-200/80' : 'text-rose-700 bg-rose-50 border-rose-200/80';
  const sign = diff > 0 ? '+' : '';
  return `<span class="inline-flex items-center px-1.5 py-0.2 rounded border text-[9.5px] font-bold ${cls}">${sign}${diff.toFixed(1)}p</span>`;
}

function _pcFmtValidVotes(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n).toLocaleString('tr-TR') : null;
}

function _pcFmtTurnoutPct(obj) {
  if (obj && obj.turnout && Number.isFinite(Number(obj.turnout.turnout))) {
    return {
      pct: `%${Number(obj.turnout.turnout).toFixed(1)}`,
      electorate: Number(obj.turnout.electorate) || 0,
      used: Number(obj.turnout.valid) || 0,
      turnout: Number(obj.turnout.turnout),
    };
  }
  if (typeof mvTurnoutInfo === 'function') {
    const t = mvTurnoutInfo(obj);
    if (t && Number.isFinite(Number(t.turnout))) {
      return {
        pct: `%${Number(t.turnout).toFixed(1)}`,
        electorate: t.electorate,
        used: t.used,
      };
    }
  }
  if (obj && Number.isFinite(Number(obj.turnoutNew))) {
    return {
      pct: `%${Number(obj.turnoutNew).toFixed(1)}`,
      electorate: Number(obj.electorate) || 0,
      used: obj.electorate ? (obj.electorate * Number(obj.turnoutNew)) / 100 : 0,
    };
  }
  return null;
}

function _pcBuildRegionChipsBar(pid, prov, regions, parties, activeRegionId, highlightRegionId, isPres = false) {
  if (!Array.isArray(regions) || regions.length <= 1) return '';
  const allActive = !activeRegionId && !highlightRegionId;
  const totalDists = regions.reduce((s, r) => s + (r.districtIds?.length || 0), 0);
  const allSub = isPres ? `${totalDists} ilçe` : `${prov.mv || 0} MV`;
  const allBtn = `
    <button type="button" data-pc-stats-prov="${pid}" data-pc-stats-region="__all__" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer shrink-0 ${allActive ? 'bg-slate-900 text-white border-slate-900 shadow-xs' : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-100'}">
      Tümü <span class="${allActive ? 'text-slate-300' : 'text-slate-500'} font-semibold">(${allSub})</span>
    </button>
  `;
  const regBtns = regions
    .map((rg) => {
      const isSelected = activeRegionId === rg.id;
      const isDistOwner = !isSelected && highlightRegionId === rg.id;
      const rgSeats = isPres ? {} : getEffectiveUnitSeats(rg);
      const rgEv = _pcComputeUnitResult(parties, rg.simVotes || {}, rgSeats, false);
      const dotColor = rgEv.top && !rgEv.tie && rgEv.topVal > 0 ? rgEv.top.item.color : '#94a3b8';
      const label = rg.shortName || `${rg.regionNo}. Bölge`;
      const rgSub = isPres ? `${rg.districtIds?.length || 0} ilçe` : `${rg.mv} MV`;
      const cls = isSelected
        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
        : isDistOwner
          ? 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
          : 'bg-white text-slate-700 border-slate-200/90 hover:bg-slate-100';
      return `
        <button type="button" data-pc-stats-prov="${pid}" data-pc-stats-region="${escapeHtml(rg.id)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer shrink-0 ${cls}" title="${escapeHtml(rg.name)}${isPres ? '' : ` · ${rg.mv} MV`} · ${rg.districtIds?.length || 0} ilçe">
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${dotColor}"></span>
          <span>${escapeHtml(label)}</span>
          <span class="${isSelected ? 'text-slate-300' : 'text-slate-500'} font-semibold">(${rgSub})</span>
        </button>
      `;
    })
    .join('');
  return `
    <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Seçim bölgeleri">
      <span class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide shrink-0">Seçim Bölgesi:</span>
      ${allBtn}${regBtns}
    </div>
  `;
}

function _pcComputeDistrictScopeSummary(parties, dResMap, dMetaList, restrictIdsSet) {
  const distWins = {};
  parties.forEach((p) => { distWins[p.id] = 0; });
  let distTieCount = 0;
  let totalCount = 0;
  let closestDist = null;
  let widestDist = null;
  let biggestDist = null;

  const ids = restrictIdsSet ? Array.from(restrictIdsSet) : Object.keys(dResMap);
  for (const dId of ids) {
    const dr = dResMap[dId];
    if (!dr) continue;
    totalCount += 1;
    const dm = dMetaList.find((x) => x.id === dId) || dr.district || { id: dId, name: dId };
    const ev = _pcComputeUnitResult(parties, dr.simVotes || {}, null, false);
    const electVal = Number(dr.turnout?.electorate || dr.electorate || 0);
    const size = electVal > 0 ? electVal : Number(dr.turnout?.valid || dr.votes || dm.votes || 0);
    const sizeKind = electVal > 0 ? 'seçmen' : 'oy';
    if (!biggestDist || size > biggestDist.size) {
      biggestDist = { id: dId, name: dm.name, size, sizeKind, ev };
    }
    if (!ev.top || ev.topVal <= 0) continue;
    if (ev.tie) {
      distTieCount += 1;
      if (!closestDist || ev.margin < closestDist.margin) {
        closestDist = { id: dId, name: dm.name, margin: 0, tie: true, winner: null };
      }
    } else {
      distWins[ev.top.item.id] = (distWins[ev.top.item.id] || 0) + 1;
      if (!closestDist || ev.margin < closestDist.margin) {
        closestDist = { id: dId, name: dm.name, margin: ev.margin, tie: false, winner: ev.top.item };
      }
      if (!widestDist || ev.margin > widestDist.margin) {
        widestDist = { id: dId, name: dm.name, margin: ev.margin, tie: false, winner: ev.top.item };
      }
    }
  }
  return { distWins, distTieCount, totalCount, closestDist, widestDist, biggestDist };
}

function renderPartyCompareMapSelectionStats(focusedPid, selectedRegionId, selectedDistId) {
  const box = document.getElementById('pcMapSelectionStats');
  if (!box) return;
  if (!_pcCachedData || !state.sim || focusedPid === null || focusedPid === undefined) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }

  const { parties, mode, isPres, presSim } = _pcCachedData;
  const srcSim = isPres ? presSim : state.sim;
  if (!srcSim) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const pid = Number(focusedPid);
  const prov = PROVINCE_MAP[pid];
  const pRes = srcSim.provinceResults?.[pid];
  if (!prov || !pRes) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }

  const distSim = srcSim.districtDemos?.[pid] || null;
  const dMetaList = Array.isArray(distSim?.districts) ? distSim.districts : [];
  const dResMap = distSim?.districtResults || {};
  const regions = Array.isArray(pRes.regions) && pRes.regions.length > 1 ? pRes.regions : null;
  const validRegion = regions && selectedRegionId && pRes.regionById?.[selectedRegionId]
    ? pRes.regionById[selectedRegionId]
    : null;
  const validDistId = selectedDistId && dResMap[selectedDistId] ? selectedDistId : null;
  const entityLabel = isPres ? (mode === 'pres2' ? 'finalist' : 'aday') : mode === 'alliance' ? 'ittifak' : 'parti';
  const r1ProvRes = mode === 'pres2' ? state.presSim?.provinceResults?.[pid] || null : null;
  const r1DistResMap = mode === 'pres2' ? state.presSim?.districtDemos?.[pid]?.districtResults || {} : {};

  const makeHighlightHtml = (scopeSum) => {
    const highlightChip = (title, item, detailHtml) => {
      if (!item) return '';
      return `
        <button type="button" data-pc-stats-prov="${pid}" data-pc-stats-dist="${escapeHtml(item.id)}" class="text-left px-2 py-1.5 rounded-lg bg-white hover:bg-indigo-50/60 border border-slate-200/80 hover:border-indigo-300 transition cursor-pointer min-w-0">
          <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide truncate">${escapeHtml(title)}</div>
          <div class="font-extrabold text-slate-900 text-[11px] truncate mt-0.5">${escapeHtml(item.name)}</div>
          <div class="text-[10px] font-semibold text-slate-600 truncate">${detailHtml}</div>
        </button>
      `;
    };
    const items = [
      scopeSum.closestDist
        ? highlightChip(
            'En Çekişmeli İlçe',
            scopeSum.closestDist,
            scopeSum.closestDist.tie
              ? 'Eşitlik'
              : `${escapeHtml(scopeSum.closestDist.winner.short)} +${scopeSum.closestDist.margin.toFixed(1)}p`
          )
        : '',
      scopeSum.widestDist
        ? highlightChip(
            'En Yüksek Fark',
            scopeSum.widestDist,
            `${escapeHtml(scopeSum.widestDist.winner.short)} +${scopeSum.widestDist.margin.toFixed(1)}p`
          )
        : '',
      scopeSum.biggestDist && scopeSum.biggestDist.size > 0
        ? highlightChip(
            'En Büyük İlçe',
            scopeSum.biggestDist,
            `${Math.round(scopeSum.biggestDist.size).toLocaleString('tr-TR')} ${scopeSum.biggestDist.sizeKind}${scopeSum.biggestDist.ev?.top ? ` · ${escapeHtml(scopeSum.biggestDist.ev.top.item.short)}` : ''}`
          )
        : '',
    ].filter(Boolean);
    return items.length ? `<div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">${items.join('')}</div>` : '';
  };

  if (validDistId) {
    const dRes = dResMap[validDistId];
    const dMeta = dMetaList.find((x) => x.id === validDistId) || dRes.district || { id: validDistId, name: validDistId };
    const distRegTag = regions && typeof DISTRICT_TO_ELECTORAL_REGION !== 'undefined'
      ? DISTRICT_TO_ELECTORAL_REGION?.[validDistId] || null
      : null;
    const distRegObj = distRegTag && pRes.regionById?.[distRegTag.id] ? pRes.regionById[distRegTag.id] : null;
    const compareRefVotes = distRegObj?.simVotes || pRes.simVotes || {};
    const compareRefLabel = distRegObj ? `${distRegObj.shortName || `${distRegObj.regionNo}.B`} Farkı` : 'İl Farkı';

    const distEval = _pcComputeUnitResult(parties, dRes.simVotes || {}, null, false);
    const turnoutInfo = _pcFmtTurnoutPct(dRes);
    const validVotesTxt = _pcFmtValidVotes(isPres ? dRes.turnout?.valid : (dRes.votes ?? dMeta.votes));
    const totalSelVote = distEval.ranked.reduce((s, r) => s + r.vote, 0);
    const maxRowVote = Math.max(1, ...distEval.ranked.map((r) => r.vote));

    const leadTxt = distEval.tie
      ? '<span class="text-slate-600 font-bold">Eşitlik</span>'
      : distEval.top && distEval.topVal > 0
        ? `<span class="inline-flex items-center gap-1 font-extrabold text-slate-900"><span class="w-2 h-2 rounded-full shrink-0" style="background:${distEval.top.item.color}"></span>${escapeHtml(distEval.top.item.short)}</span> <span class="text-emerald-700 font-bold">+${distEval.margin.toFixed(1)}p</span>`
        : '<span class="text-slate-400">Veri yok</span>';

    const r1RefVotes = mode === 'pres2' ? r1DistResMap[validDistId]?.simVotes || null : null;
    const rowsHtml = distEval.ranked
      .map((r, i) => {
        const baseVote = isPres
          ? (r1RefVotes && Number.isFinite(Number(r1RefVotes[r.item.id])) ? Number(r1RefVotes[r.item.id]) : NaN)
          : (dRes.effBase ? _pcSumEntityVote(r.item, dRes.effBase) : NaN);
        const diff = Number.isFinite(baseVote) ? r.vote - baseVote : NaN;
        const refVote = _pcSumEntityVote(r.item, compareRefVotes);
        const vsRef = r.vote - refVote;
        const barW = Math.max(2, Math.min(100, (r.vote / maxRowVote) * 100));
        const vsRefCls = vsRef > 0.05 ? 'text-indigo-700' : vsRef < -0.05 ? 'text-slate-500' : 'text-slate-400';
        const vsRefSign = vsRef > 0.05 ? '+' : '';
        return `
          <tr class="border-t border-slate-200/70 ${i === 0 && !distEval.tie && r.vote > 0 ? 'bg-white/90' : 'hover:bg-white/60'}">
            <td class="py-1.5 pr-2 font-bold text-slate-800 whitespace-nowrap">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${r.item.color}"></span>
                <span>${escapeHtml(r.item.short)}</span>
              </span>
            </td>
            <td class="py-1.5 px-2 min-w-[90px] sm:min-w-[130px]">
              <div class="flex items-center gap-2">
                <div class="flex-1 h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                  <div class="h-full rounded-full" style="width:${barW.toFixed(1)}%;background:${r.item.color}"></div>
                </div>
                <span class="font-extrabold text-slate-900 w-12 text-right">%${r.vote.toFixed(1)}</span>
              </div>
            </td>
            <td class="py-1.5 px-2 text-right text-slate-500 hidden sm:table-cell">${Number.isFinite(baseVote) ? `%${baseVote.toFixed(1)}` : '—'}</td>
            <td class="py-1.5 px-2 text-right">${_pcRenderDeltaBadge(diff)}</td>
            <td class="py-1.5 pl-2 text-right font-semibold ${vsRefCls} whitespace-nowrap">${vsRefSign}${vsRef.toFixed(1)}p</td>
          </tr>
        `;
      })
      .join('');

    const regChipsHtml = regions
      ? _pcBuildRegionChipsBar(pid, prov, regions, parties, null, distRegTag?.id || null, isPres)
      : '';
    const backBtnTarget = validRegion ? 'region' : 'all';
    const backBtnLabel = validRegion ? `← ${validRegion.shortName || `${validRegion.regionNo}. Bölge`}` : `← ${prov.name} Geneli`;

    box.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
        <div class="flex items-center gap-2 min-w-0">
          <span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black shrink-0">${String(prov.plate || prov.id).padStart(2, '0')}</span>
          <div class="min-w-0">
            <div class="font-extrabold text-slate-900 text-[12px] truncate">${escapeHtml(dMeta.name)} İlçesi</div>
            <div class="text-[10px] font-semibold text-slate-500 truncate">${escapeHtml(prov.name)}${!isPres && distRegTag ? ` · ${escapeHtml(distRegTag.shortName)} (${distRegTag.mv} MV)` : ''}${prov.region ? ` · ${escapeHtml(prov.region)}` : ''}</div>
          </div>
        </div>
        <button type="button" data-pc-stats-clear-dist="${backBtnTarget}" class="px-2 py-1 rounded-lg text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/90 transition cursor-pointer shrink-0">${escapeHtml(backBtnLabel)}</button>
      </div>

      ${regChipsHtml}

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
          <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">İlçe Lideri</div>
          <div class="text-[11px] mt-0.5 truncate">${leadTxt}</div>
        </div>
        <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
          <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Seçili Toplam</div>
          <div class="text-[11.5px] font-extrabold text-slate-900 mt-0.5">%${totalSelVote.toFixed(1)}</div>
        </div>
        <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
          <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Katılım</div>
          <div class="text-[11.5px] font-extrabold text-slate-900 mt-0.5">${turnoutInfo ? turnoutInfo.pct : '—'}</div>
        </div>
        <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
          <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Geçerli Oy</div>
          <div class="text-[11.5px] font-extrabold text-slate-900 mt-0.5">${validVotesTxt ? `~${validVotesTxt}` : '—'}</div>
        </div>
      </div>

      <div class="overflow-x-auto -mx-0.5 px-0.5">
        <table class="w-full text-[10.5px] border-collapse">
          <thead>
            <tr class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">
              <th class="py-1 pr-2 text-left">${escapeHtml(isPres ? 'Aday' : mode === 'alliance' ? 'İttifak' : 'Parti')}</th>
              <th class="py-1 px-2 text-left">İlçe Oyu</th>
              <th class="py-1 px-2 text-right hidden sm:table-cell">${mode === 'pres2' ? '1. Tur' : 'Baz'}</th>
              <th class="py-1 px-2 text-right">${mode === 'pres2' ? '1T→2T' : 'Değişim'}</th>
              <th class="py-1 pl-2 text-right whitespace-nowrap">${escapeHtml(compareRefLabel)}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
    box.classList.remove('hidden');
    return;
  }

  // Seçim Bölgesi veya İl Geneli istatistikleri
  const scopeUnit = validRegion || pRes;
  const scopeSeats = isPres ? {} : getEffectiveUnitSeats(scopeUnit);
  const scopeMvTotal = validRegion ? validRegion.mv : (prov.mv || 0);
  const scopeVoteEval = _pcComputeUnitResult(parties, scopeUnit.simVotes || {}, scopeSeats, false);
  const scopeSeatEval = isPres ? null : _pcComputeUnitResult(parties, scopeUnit.simVotes || {}, scopeSeats, true);
  const turnoutInfo = !isPres && validRegion && typeof mvRegionTurnoutInfo === 'function'
    ? mvRegionTurnoutInfo(distSim, validRegion.districtIds)
    : _pcFmtTurnoutPct(scopeUnit) || _pcFmtTurnoutPct(pRes);
  const turnoutPctTxt = turnoutInfo && Number.isFinite(Number(turnoutInfo.turnout))
    ? `%${Number(turnoutInfo.turnout).toFixed(1)}`
    : (turnoutInfo?.pct || null);
  const validVotesTxt = _pcFmtValidVotes(isPres ? (scopeUnit.turnout?.valid ?? turnoutInfo?.used) : (scopeUnit.validVotes ?? scopeUnit.votes ?? (turnoutInfo ? turnoutInfo.used : 0)));
  const totalSelVote = scopeVoteEval.ranked.reduce((s, r) => s + r.vote, 0);
  const totalSelSeats = scopeVoteEval.ranked.reduce((s, r) => s + r.seat, 0);
  const maxRowVote = Math.max(1, ...scopeVoteEval.ranked.map((r) => r.vote));

  const scopeDistSet = validRegion ? new Set(validRegion.districtIds || []) : null;
  const scopeSum = _pcComputeDistrictScopeSummary(parties, dResMap, dMetaList, scopeDistSet);

  const voteLeadTxt = scopeVoteEval.tie
    ? '<span class="text-slate-600 font-bold">Eşitlik</span>'
    : scopeVoteEval.top && scopeVoteEval.topVal > 0
      ? `<span class="inline-flex items-center gap-1 font-extrabold text-slate-900"><span class="w-2 h-2 rounded-full shrink-0" style="background:${scopeVoteEval.top.item.color}"></span>${escapeHtml(scopeVoteEval.top.item.short)}</span> <span class="text-emerald-700 font-bold">+${scopeVoteEval.margin.toFixed(1)}p</span>`
      : '<span class="text-slate-400">Veri yok</span>';

  const seatLeadTxt = !scopeSeatEval || scopeSeatEval.tie
    ? '<span class="text-slate-600 font-bold">Eşitlik</span>'
    : scopeSeatEval.top && scopeSeatEval.topVal > 0
      ? `<span class="inline-flex items-center gap-1 font-extrabold text-slate-900"><span class="w-2 h-2 rounded-full shrink-0" style="background:${scopeSeatEval.top.item.color}"></span>${escapeHtml(scopeSeatEval.top.item.short)}</span> <span class="text-emerald-700 font-bold">+${scopeSeatEval.margin} MV</span>`
      : '<span class="text-slate-400">MV yok</span>';

  const totalDistCount = scopeSum.totalCount || (validRegion ? validRegion.districtIds?.length || 0 : dMetaList.length);
  const statsSortBy = isPres ? 'vote' : (_pcModalState.statsSortBy === 'seats' ? 'seats' : 'vote');
  const sortedScopeRanked = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(scopeVoteEval.ranked, statsSortBy, {
        getId: (r) => r.item?.id,
        getSeats: (r) => r.seat || 0,
        getVal: (r) => r.vote || 0,
        isDiger: (r) => !isPres && uiIsDigerId(r.item?.id),
      })
    : scopeVoteEval.ranked;
  const r1ScopeVotes = mode === 'pres2'
    ? ((validRegion ? r1ProvRes?.regionById?.[validRegion.id]?.simVotes : r1ProvRes?.simVotes) || null)
    : null;
  const rowsHtml = sortedScopeRanked
    .map((r, i) => {
      const baseVote = isPres
        ? (r1ScopeVotes && Number.isFinite(Number(r1ScopeVotes[r.item.id])) ? Number(r1ScopeVotes[r.item.id]) : NaN)
        : (scopeUnit.effBase ? _pcSumEntityVote(r.item, scopeUnit.effBase) : NaN);
      const diff = Number.isFinite(baseVote) ? r.vote - baseVote : NaN;
      const barW = Math.max(2, Math.min(100, (r.vote / maxRowVote) * 100));
      const wCnt = scopeSum.distWins[r.item.id] || 0;
      const midCell = isPres
        ? (mode === 'pres2' ? `<td class="py-1.5 px-2 text-right">${_pcRenderDeltaBadge(diff)}</td>` : '')
        : `<td class="py-1.5 px-2 text-right">${_pcRenderDeltaBadge(diff)}</td>
           <td class="py-1.5 px-2 text-right whitespace-nowrap">
             <span class="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold ${r.seat > 0 ? 'text-white' : 'bg-slate-200/80 text-slate-500'}" style="${r.seat > 0 ? `background:${r.item.color}` : ''}">${r.seat} MV</span>
           </td>`;
      return `
        <tr data-rank-id="${escapeHtml(r.item.id)}" class="rank-flip-item border-t border-slate-200/70 ${i === 0 && (statsSortBy === 'seats' ? r.seat > 0 : !scopeVoteEval.tie && r.vote > 0) ? 'bg-white/90' : 'hover:bg-white/60'}">
          <td class="py-1.5 pr-2 font-bold text-slate-800 whitespace-nowrap">
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${r.item.color}"></span>
              <span>${escapeHtml(r.item.short)}</span>
            </span>
          </td>
          <td class="py-1.5 px-2 min-w-[90px] sm:min-w-[130px]">
            <div class="flex items-center gap-2">
              <div class="flex-1 h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                <div class="h-full rounded-full" style="width:${barW.toFixed(1)}%;background:${r.item.color}"></div>
              </div>
              <span class="font-extrabold text-slate-900 w-12 text-right">%${r.vote.toFixed(1)}</span>
            </div>
          </td>
          ${midCell}
          <td class="py-1.5 pl-2 text-right font-bold text-slate-700 whitespace-nowrap">${totalDistCount > 0 ? `${wCnt} ilçe` : '—'}</td>
        </tr>
      `;
    })
    .join('');

  const regChipsHtml = regions
    ? _pcBuildRegionChipsBar(pid, prov, regions, parties, validRegion?.id || null, null, isPres)
    : '';
  const badgeCode = validRegion ? `${validRegion.regionNo}.B` : String(prov.plate || prov.id).padStart(2, '0');
  const headingTitle = validRegion ? `${validRegion.name}` : `${prov.name} İl Özeti`;
  const headingSub = `${escapeHtml(prov.region || '')}${isPres ? '' : ` · ${scopeMvTotal} MV`}${!validRegion && regions ? ` (${regions.length} seçim bölgesi)` : ''}${totalDistCount > 0 ? ` · ${totalDistCount} ilçe` : ''}${scopeSum.distTieCount > 0 ? ` · ${scopeSum.distTieCount} eşit` : ''}`;
  const voteColLabel = validRegion ? 'Bölge Oyu' : 'İl Oyu';

  const statsSnap = captureRankSnapshot(
    box,
    'pcStats',
    `pcStats:${pid}:${validRegion?.id || 'all'}:${mode}`,
    'tbody[data-pc-stats-body]'
  );
  box.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
      <div class="flex items-center gap-2 min-w-0">
        <span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md ${validRegion ? 'bg-indigo-700' : 'bg-slate-900'} text-white text-[10px] font-black shrink-0">${escapeHtml(badgeCode)}</span>
        <div class="min-w-0">
          <div class="font-extrabold text-slate-900 text-[12px] truncate">${escapeHtml(headingTitle)}</div>
          <div class="text-[10px] font-semibold text-slate-500 truncate">${headingSub}</div>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        ${isPres ? '' : `<div class="ui-segmented inline-flex text-[10px] font-bold">
          <button type="button" data-pc-stats-sort="vote" class="px-2 py-0.5 rounded-[6px] transition cursor-pointer ${statsSortBy === 'vote' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">Oy</button>
          <button type="button" data-pc-stats-sort="seats" class="px-2 py-0.5 rounded-[6px] transition cursor-pointer ${statsSortBy === 'seats' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}">MV</button>
        </div>`}
        <span class="text-[10px] font-semibold text-slate-500">${parties.length} ${entityLabel} seçili</span>
      </div>
    </div>

    ${regChipsHtml}

    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
      <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
        <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Oy Lideri</div>
        <div class="text-[11px] mt-0.5 truncate">${voteLeadTxt}</div>
      </div>
      ${
        isPres
          ? `<div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
              <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Lider İlçe</div>
              <div class="text-[11px] font-extrabold text-slate-900 mt-0.5 truncate">${totalDistCount > 0 && scopeVoteEval.top ? `${scopeSum.distWins[scopeVoteEval.top.item.id] || 0}/${totalDistCount} ilçe` : '—'}</div>
            </div>
            <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
              <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Seçili Toplam</div>
              <div class="text-[11px] font-extrabold text-slate-900 mt-0.5 truncate">%${totalSelVote.toFixed(1)}</div>
            </div>`
          : `<div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
              <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Vekil Lideri</div>
              <div class="text-[11px] mt-0.5 truncate">${seatLeadTxt}</div>
            </div>
            <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
              <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Seçili Toplam</div>
              <div class="text-[11px] font-extrabold text-slate-900 mt-0.5 truncate">%${totalSelVote.toFixed(1)} · ${totalSelSeats}/${scopeMvTotal} MV</div>
            </div>`
      }
      <div class="px-2 py-1.5 rounded-lg bg-white border border-slate-200/80">
        <div class="text-[9.5px] font-semibold text-slate-500 uppercase tracking-wide">Katılım${validVotesTxt ? ' / Oy' : ''}</div>
        <div class="text-[11px] font-extrabold text-slate-900 mt-0.5 truncate">${turnoutPctTxt || '—'}${validVotesTxt ? ` <span class="text-[9.5px] font-semibold text-slate-500">· ~${validVotesTxt}</span>` : ''}</div>
      </div>
    </div>

    <div class="overflow-x-auto -mx-0.5 px-0.5">
      <table class="w-full text-[10.5px] border-collapse">
        <thead>
          <tr class="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide">
            <th class="py-1 pr-2 text-left">${escapeHtml(isPres ? 'Aday' : mode === 'alliance' ? 'İttifak' : 'Parti')}</th>
            <th data-pc-stats-sort="vote" class="py-1 px-2 text-left ${isPres ? '' : 'cursor-pointer select-none hover:text-slate-900'} ${statsSortBy === 'vote' ? 'text-slate-900' : ''}">${voteColLabel}${!isPres && statsSortBy === 'vote' ? ' ↓' : ''}</th>
            ${isPres
              ? (mode === 'pres2' ? '<th class="py-1 px-2 text-right">1T→2T</th>' : '')
              : `<th class="py-1 px-2 text-right">Değişim</th>
                 <th data-pc-stats-sort="seats" class="py-1 px-2 text-right cursor-pointer select-none hover:text-slate-900 ${statsSortBy === 'seats' ? 'text-slate-900' : ''}">MV${statsSortBy === 'seats' ? ' ↓' : ''}</th>`
            }
            <th class="py-1 pl-2 text-right whitespace-nowrap">Önde İlçe</th>
          </tr>
        </thead>
        <tbody data-pc-stats-body="1">${rowsHtml}</tbody>
      </table>
    </div>

    ${makeHighlightHtml(scopeSum)}
  `;
  box.classList.remove('hidden');
  playRankSnapshot(statsSnap);
}

function renderPartyCompareRegionBars() {
  const modal = document.getElementById('partyCompareModal');
  const container = document.getElementById('pcRegionBars');
  if (!modal || !container || !_pcCachedData) return;

  const { parties, regions, isPres } = _pcCachedData;
  const metric = !isPres && _pcModalState.regionMetric === 'seats' ? 'seats' : 'vote';
  modal.querySelectorAll('button[data-pc-metric]').forEach((btn) => {
    const id = btn.getAttribute('data-pc-metric');
    const isSeatsBtn = id === 'seats';
    btn.classList.toggle('hidden', isPres && isSeatsBtn);
    const active = id === metric;
    btn.className = `${isPres && isSeatsBtn ? 'hidden ' : ''}pc-metric-btn px-2.5 py-0.5 rounded-md transition cursor-pointer ${
      active
        ? 'font-bold bg-slate-900 text-white shadow-xs'
        : 'font-semibold text-slate-600 hover:bg-slate-200/70'
    }`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  let globalMax = 1;
  regions.forEach((rg) => {
    parties.forEach((p) => {
      const v = metric === 'seats' ? rg.values[p.id].seats : rg.values[p.id].vote;
      if (v > globalMax) globalMax = v;
    });
  });

  container.innerHTML = regions
    .map((rg) => {
      const ranked = parties
        .map((p) => ({ p, val: metric === 'seats' ? rg.values[p.id].seats : rg.values[p.id].vote }))
        .sort((a, b) => b.val - a.val);
      const leaderId = ranked[0]?.val > 0 ? ranked[0].p.id : null;

      const barsHtml = parties
        .map((p) => {
          const val = metric === 'seats' ? rg.values[p.id].seats : rg.values[p.id].vote;
          const pctW = Math.min(100, Math.max(0, (val / globalMax) * 100));
          const valLabel = metric === 'seats' ? `${val} MV` : `%${val.toFixed(1)}`;
          const isLeader = p.id === leaderId;
          return `
            <div class="grid grid-cols-[100px_1fr_54px] items-center gap-2 text-[10.5px]">
              <span class="font-bold truncate ${isLeader ? 'text-slate-900' : 'text-slate-600'}" title="${escapeHtml(p.name)}">${escapeHtml(p.short)}</span>
              <div class="h-2.5 rounded-full bg-slate-100 border border-slate-200/60 overflow-hidden">
                <div class="pc-bar-fill h-full rounded-full" style="width:${pctW.toFixed(1)}%;background:${p.color};opacity:${isLeader ? '1' : '0.82'}"></div>
              </div>
              <span class="font-mono text-right ${isLeader ? 'font-black text-slate-900' : 'font-semibold text-slate-600'}">${valLabel}</span>
            </div>
          `;
        })
        .join('');

      const regMeta = isPres
        ? (rg.validSum > 0 ? `~${Math.round(rg.validSum).toLocaleString('tr-TR')} oy` : '')
        : `Toplam ${rg.totalMv} MV`;
      return `
        <div class="rounded-xl border border-slate-200/80 bg-white/85 p-2.5 space-y-1.5">
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="inline-flex items-center gap-1.5 font-extrabold text-slate-800">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${rg.color}"></span>
              <span>${escapeHtml(rg.name)}</span>
            </span>
            <span class="text-[10px] font-semibold text-slate-500">${regMeta}</span>
          </div>
          <div class="space-y-1">${barsHtml}</div>
        </div>
      `;
    })
    .join('');
}

function renderPartyCompareProvTable() {
  const modal = document.getElementById('partyCompareModal');
  const thead = document.getElementById('pcProvTableHead');
  const tbody = document.getElementById('pcProvTableBody');
  if (!modal || !thead || !tbody || !_pcCachedData) return;

  const { parties, provRows, mode, isPres } = _pcCachedData;
  let { filter, search, sortBy, sortDir } = _pcModalState;
  if (mode === 'pres1' && filter === 'flipped') {
    filter = 'all';
    _pcModalState.filter = 'all';
  }
  if (isPres && sortBy === 'provMv') {
    sortBy = 'validVotes';
    _pcModalState.sortBy = 'validVotes';
  } else if (!isPres && sortBy === 'validVotes') {
    sortBy = 'provMv';
    _pcModalState.sortBy = 'provMv';
  }

  modal.querySelectorAll('button[data-pc-filter]').forEach((btn) => {
    const id = btn.getAttribute('data-pc-filter');
    const hideBtn = mode === 'pres1' && id === 'flipped';
    if (id === 'flipped') {
      btn.textContent = mode === 'pres2' ? '1T→2T Değişen' : '1. Değişen';
    }
    const active = id === filter;
    btn.className = `${hideBtn ? 'hidden ' : ''}pc-filter-btn px-2 py-1 rounded-md transition cursor-pointer ${
      active
        ? 'font-bold bg-slate-900 text-white shadow-xs'
        : 'font-semibold text-slate-600 hover:bg-slate-200/70'
    }`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const isSolo = parties.length === 1;
  const sortArrow = (col) => (sortBy === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');
  const midColKey = isPres ? 'validVotes' : 'provMv';
  const midColLabel = isPres ? 'Geçerli Oy' : 'MV';
  thead.innerHTML = `
    <tr>
      <th data-pc-sort="name" class="py-2 px-3 font-bold cursor-pointer hover:text-slate-900 select-none whitespace-nowrap">İl${sortArrow('name')}</th>
      <th data-pc-sort="${midColKey}" class="py-2 px-2 ${isPres ? 'text-right' : 'text-center'} font-bold cursor-pointer hover:text-slate-900 select-none whitespace-nowrap">${midColLabel}${sortArrow(midColKey)}</th>
      ${parties
        .map(
          (p) => `
            <th data-pc-sort="p:${escapeHtml(p.id)}" class="py-2 px-2 text-right font-bold cursor-pointer hover:text-slate-900 select-none whitespace-nowrap" title="${escapeHtml(p.name)}">
              <span class="inline-flex items-center justify-end gap-1">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
                <span>${escapeHtml(p.short)}${sortArrow(`p:${p.id}`)}</span>
              </span>
            </th>
          `
        )
        .join('')}
      ${isSolo ? '' : `<th data-pc-sort="margin" class="py-2 px-3 text-right font-bold cursor-pointer hover:text-slate-900 select-none whitespace-nowrap">Fark${sortArrow('margin')}</th>`}
    </tr>
  `;

  const q = typeof normalizeTrName === 'function' ? normalizeTrName(search || '') : String(search || '').toLowerCase().trim();
  const filtered = provRows.filter((r) => {
    if (filter === 'close' && !isSolo && r.margin >= 5) return false;
    if (filter === 'flipped' && !r.flipped) return false;
    if (q) {
      const nName = typeof normalizeTrName === 'function' ? normalizeTrName(r.name) : r.name.toLowerCase();
      if (!nName.includes(q) && !String(r.plate).includes(q)) return false;
    }
    return true;
  });

  const dir = sortDir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'name') cmp = a.name.localeCompare(b.name, 'tr');
    else if (sortBy === 'provMv') cmp = a.provMv - b.provMv;
    else if (sortBy === 'validVotes') cmp = (a.validVotes || 0) - (b.validVotes || 0);
    else if (sortBy === 'margin') cmp = a.margin - b.margin;
    else if (sortBy.startsWith('p:')) {
      const pid = sortBy.slice(2);
      cmp = (a.partyData[pid]?.vote || 0) - (b.partyData[pid]?.vote || 0);
    }
    if (cmp === 0) cmp = a.name.localeCompare(b.name, 'tr');
    return cmp * dir;
  });

  const countEl = document.getElementById('pcProvCount');
  if (countEl) countEl.textContent = `${filtered.length} / ${provRows.length} il`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${parties.length + (isSolo ? 2 : 3)}" class="py-6 text-center text-slate-400 font-semibold">Seçilen filtreye uygun il bulunamadı.</td></tr>`;
    return;
  }

  animateRankReorder(
    tbody,
    `pcProv:${mode}:${filter}:${search}:${parties.map((p) => p.id).join(',')}`,
    () => {
      tbody.innerHTML = filtered
        .map((r) => {
          const winP = parties.find((p) => p.id === r.winnerId) || null;
          const flipBadge = r.flipped
            ? `<span class="ml-1 text-[9px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">${mode === 'pres2' ? '1T→2T' : 'Değişti'}</span>`
            : '';
          const midCell = isPres
            ? `<td class="py-1.5 px-2 text-right font-mono font-semibold text-slate-500 whitespace-nowrap">${r.validVotes > 0 ? Math.round(r.validVotes).toLocaleString('tr-TR') : '—'}</td>`
            : `<td class="py-1.5 px-2 text-center font-semibold text-slate-500">${r.provMv}</td>`;
          return `
            <tr data-rank-id="${r.id}" data-pc-prov-id="${r.id}" class="rank-flip-item hover:bg-slate-50 cursor-pointer transition" title="${escapeHtml(`${r.name} ilini haritada göster`)}">
              <td class="py-1.5 px-3 whitespace-nowrap">
                <span class="font-mono text-[10px] text-slate-400 mr-1">${escapeHtml(r.plate)}</span>
                <span class="font-bold text-slate-900">${escapeHtml(r.name)}</span>
                ${flipBadge}
              </td>
              ${midCell}
              ${parties
                .map((p) => {
                  const d = r.partyData[p.id];
                  const isWin = p.id === r.winnerId;
                  return `
                    <td class="py-1.5 px-2 text-right whitespace-nowrap">
                      <span class="font-mono ${isWin ? 'font-black text-slate-900' : 'font-semibold text-slate-600'}">%${d.vote.toFixed(1)}</span>
                      ${isPres ? '' : `<span class="ml-1 inline-block min-w-[1.25rem] text-center px-1 rounded text-[9.5px] font-bold ${d.seat > 0 ? 'text-white' : 'bg-slate-100 text-slate-400'}" style="${d.seat > 0 ? `background:${p.color}` : ''}">${d.seat}</span>`}
                    </td>
                  `;
                })
                .join('')}
              ${
                isSolo
                  ? ''
                  : `<td class="py-1.5 px-3 text-right whitespace-nowrap">
                      ${
                        winP
                          ? `<span class="inline-flex items-center gap-1 font-mono font-bold text-slate-800"><span class="w-1.5 h-1.5 rounded-full" style="background:${winP.color}"></span>+${r.margin.toFixed(1)}p</span>`
                          : '<span class="text-slate-400">—</span>'
                      }
                    </td>`
              }
            </tr>
          `;
        })
        .join('');
    }
  );
}

function renderPartyCompareModal() {
  const sim = state.sim;
  const modal = document.getElementById('partyCompareModal');
  if (!sim || !modal) return;

  const mode = _pcNormalizeEntityMode(_pcModalState.entityMode);
  const isAllianceMode = mode === 'alliance';
  const isPres = _pcIsPresMode(mode);
  const presSim = isPres ? _pcGetActivePresSim(mode) : null;

  modal.querySelectorAll('button[data-pc-entity]').forEach((btn) => {
    const active = btn.getAttribute('data-pc-entity') === mode;
    btn.className = active
      ? 'pc-entity-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
      : 'pc-entity-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const titleTextEl = document.getElementById('pcModalTitleText');
  if (titleTextEl) {
    titleTextEl.textContent = mode === 'pres2'
      ? 'Cumhurbaşkanlığı 2. Tur Karşılaştırma'
      : mode === 'pres1'
        ? 'Cumhurbaşkanlığı 1. Tur Karşılaştırma'
        : isAllianceMode
          ? 'İttifak Karşılaştırma'
          : 'Parti Karşılaştırma';
  }

  const selTitleEl = document.getElementById('pcSelectionTitle');
  if (selTitleEl) {
    selTitleEl.textContent = mode === 'pres2'
      ? 'Karşılaştırılacak Finalistler'
      : mode === 'pres1'
        ? 'Karşılaştırılacak Adaylar'
        : isAllianceMode
          ? 'Karşılaştırılacak İttifaklar'
          : 'Karşılaştırılacak Partiler';
  }

  const pool = _pcGetCandidateEntities(sim, mode);
  const emptyEl = document.getElementById('pcEmptyState');
  const emptyTitleEl = document.getElementById('pcEmptyStateTitle');
  const emptyDescEl = document.getElementById('pcEmptyStateDesc');
  const contentEl = document.getElementById('pcContentWrap');
  if (pool.length < 1) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (contentEl) contentEl.classList.add('hidden');
    if (emptyTitleEl) {
      emptyTitleEl.textContent = isPres
        ? 'Karşılaştırma için CB sonucu bulunamadı'
        : isAllianceMode
          ? 'Karşılaştırma için yeterli ittifak bulunamadı'
          : 'Karşılaştırma için parti bulunamadı';
    }
    if (emptyDescEl) {
      emptyDescEl.textContent = isPres
        ? 'Cumhurbaşkanlığı adaylarını karşılaştırabilmek için önce bir simülasyon çalıştırın veya CB aday ayarlarını kontrol edin.'
        : isAllianceMode
          ? 'İttifakları yan yana karşılaştırabilmek için sol paneldeki ittifak ayarlarından en az iki ittifak (veya bir ittifak ve dışındaki partileri) tanımlayın.'
          : 'Önce en az bir aktif parti seçerek simülasyonu çalıştırın.';
    }
    const subEl = document.getElementById('pcModalSub');
    if (subEl) subEl.textContent = isPres ? 'CB verisi bulunamadı' : isAllianceMode ? 'Karşılaştırma için ittifak bulunamadı' : 'Karşılaştırma için parti bulunamadı';
    return;
  }
  if (emptyEl) emptyEl.classList.add('hidden');
  if (contentEl) contentEl.classList.remove('hidden');

  const validSet = new Set(pool.map((p) => p.id));
  let sel = _pcGetSelectedIds().filter((id) => validSet.has(id));
  if (sel.length < 1) {
    for (const p of pool) {
      if (sel.length >= Math.min(2, pool.length)) break;
      if (!sel.includes(p.id)) sel.push(p.id);
    }
  }
  _pcSetSelectedIds(sel);

  const subEl = document.getElementById('pcModalSub');
  if (subEl) {
    const noun = mode === 'pres2' ? 'finalist' : mode === 'pres1' ? 'aday' : isAllianceMode ? 'ittifak' : 'parti';
    const parts = sel.length === 1
      ? [`${pool.find((p) => p.id === sel[0])?.short || ''} tekil görünümü`]
      : [`${sel.length} ${noun} yan yana karşılaştırılıyor`];
    if (mode === 'pres2' && presSim?.wonInFirstRound && presSim?.firstRoundWinner) {
      parts.push(`Olası 2. Tur (1. Tur: ${presSim.firstRoundWinner.cand?.name || ''} %${presSim.firstRoundWinner.pct.toFixed(1)})`);
    } else if (mode === 'pres1' && presSim?.firstRoundWinner) {
      parts.push(`1. Turda Kazandı: ${presSim.firstRoundWinner.cand?.name || ''}`);
    } else if (mode === 'pres1') {
      parts.push('2. Tura Kaldı');
    } else if (!isPres) {
      if (typeof hasJointListSeats === 'function' && hasJointListSeats(sim)) {
        parts.push(state.jointListSeatView === 'merged' ? 'Ortak Liste: Birleşik' : 'Ortak Liste: Ayrı');
      }
      if (state.electionSystem === 'milli_bakiye') parts.push('Milli Bakiye');
    }
    subEl.textContent = parts.join(' · ');
  }

  const hintEl = document.getElementById('pcSelectionHint');
  if (hintEl) hintEl.textContent = `${sel.length} seçili (1–${Math.min(6, pool.length)})`;

  const chipsEl = document.getElementById('pcPartyChips');
  if (chipsEl) {
    chipsEl.innerHTML = pool
      .map((p) => {
        const active = sel.includes(p.id);
        return `
          <button
            type="button"
            data-pc-party-id="${escapeHtml(p.id)}"
            aria-pressed="${active ? 'true' : 'false'}"
            title="${escapeHtml(p.subLabel || p.name)}"
            class="pc-party-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
              active
                ? 'bg-white text-slate-900 border-slate-900/60 shadow-xs ring-1 ring-slate-900/10'
                : 'bg-slate-50/70 text-slate-500 border-slate-200/80 hover:bg-white hover:text-slate-800 opacity-80'
            }"
          >
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color};opacity:${active ? '1' : '0.45'}"></span>
            <span>${escapeHtml(p.short)}</span>
            ${active ? '<span class="text-[9.5px] text-slate-400 font-black">✓</span>' : ''}
          </button>
        `;
      })
      .join('');
  }

  modal.querySelectorAll('button[data-pc-preset]').forEach((btn) => {
    const n = Number(btn.getAttribute('data-pc-preset'));
    const canShow = pool.length >= n || n === 1;
    btn.classList.toggle('hidden', !canShow);
    const topN = pool.slice(0, n).map((p) => p.id);
    const matches = topN.length === sel.length && topN.every((id) => sel.includes(id));
    btn.className = `${canShow ? '' : 'hidden '}pc-preset-btn px-2 py-0.5 rounded-md font-bold transition cursor-pointer ${
      matches ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/70'
    }`;
  });

  const data = _pcComputeData(pool);
  _pcCachedData = data;
  if (!data) return;

  const { parties, headToHeadCount, effSeatsTotal } = data;
  const maxSeats = Math.max(...parties.map((p) => p.seats));
  const maxVote = Math.max(...parties.map((p) => p.votePct));

  const gridEl = document.getElementById('pcSummaryGrid');
  if (gridEl) {
    const colsClass =
      parties.length === 1
        ? 'grid grid-cols-1 gap-2.5'
        : parties.length === 2
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
          : parties.length === 3
            ? 'grid grid-cols-1 sm:grid-cols-3 gap-2.5'
            : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5';
    gridEl.className = colsClass;
    gridEl.innerHTML = parties
      .map((p, idx) => {
        if (isPres) {
          const isTop = parties.length > 1 && p.votePct === maxVote;
          const isR1Win = mode === 'pres1' && presSim?.firstRoundWinner?.id === p.id;
          const isR2Win = mode === 'pres2' && presSim?.winner?.id === p.id;
          const gainCls = p.gain > 0.005 ? 'text-emerald-600' : p.gain < -0.005 ? 'text-rose-600' : 'text-slate-400';
          const statusSub = mode === 'pres2'
            ? `<div class="text-[10px] font-bold tabular-nums ${gainCls}">${_dpdFormatSignedPct(p.gain)} puan (1T %${(p.r1Pct ?? 0).toFixed(2)})</div>`
            : `<div class="text-[10px] font-bold tabular-nums ${isR1Win ? 'text-emerald-600' : 'text-slate-500'}">${isR1Win ? '%50+1 geçildi' : `Eşiğe ${Math.max(0, 50.01 - p.votePct).toFixed(2)}p`}</div>`;
          const supportParties = [p.directPartyId, ...(p.indirectParties || [])].filter(Boolean);
          const supportHtml = mode === 'pres1' && supportParties.length > 0
            ? `<div class="pt-1.5 border-t border-slate-100 flex flex-wrap gap-1">${supportParties
                .slice(0, 6)
                .map((pid) => {
                  const mp = PARTY_MAP[pid] || getPartyMeta(pid);
                  return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-[9.5px] font-bold text-slate-700"><span class="w-1.5 h-1.5 rounded-full" style="background:${mp?.color || '#64748b'}"></span>${escapeHtml(mp?.short || pid)}</span>`;
                })
                .join('')}</div>`
            : '';
          const badgeHtml = isR1Win
            ? '<span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold shrink-0">Kazandı</span>'
            : isR2Win
              ? `<span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[9px] font-extrabold shrink-0">${presSim?.wonInFirstRound ? '2T Önde' : 'Kazandı'}</span>`
              : isTop
                ? '<span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[9px] font-extrabold shrink-0">Önde</span>'
                : '';
          return `
            <div class="dpd-kpi-card ui-inner-card p-3 space-y-2 relative overflow-hidden" style="animation-delay:${idx * 35}ms">
              <div class="absolute top-0 left-0 right-0 h-1" style="background:${p.color}"></div>
              <div class="flex items-start justify-between gap-2 pt-0.5">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                    <span class="font-extrabold text-slate-900 truncate text-[12.5px]">${escapeHtml(p.short)}</span>
                  </div>
                  <div class="text-[10px] text-slate-500 truncate">${escapeHtml(p.subLabel || p.name)}</div>
                </div>
                ${badgeHtml}
              </div>
              <div class="grid grid-cols-2 gap-2 pt-0.5">
                <div>
                  <div class="text-[9.5px] font-bold text-slate-500 uppercase">Ulusal Oy</div>
                  <div class="text-lg font-black text-slate-900 tabular-nums leading-tight">%${p.votePct.toFixed(2)}</div>
                  ${statusSub}
                </div>
                <div>
                  <div class="text-[9.5px] font-bold text-slate-500 uppercase">Tahmini Oy</div>
                  <div class="text-[15px] font-black text-slate-900 tabular-nums leading-tight mt-0.5">${p.validVotes > 0 ? Math.round(p.validVotes).toLocaleString('tr-TR') : '—'}</div>
                  <div class="text-[10px] font-semibold text-slate-500 tabular-nums">İl: ${p.wonProvs}/81</div>
                </div>
              </div>
              <div class="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600 font-semibold">
                <span>1. il: <strong class="text-slate-900">${p.wonProvs}</strong></span>
                <span>1. ilçe: <strong class="text-slate-900">${p.wonDists}</strong></span>
                <span class="truncate">${p.bestProv ? `${escapeHtml(p.bestProv.name)} %${p.bestProv.vote.toFixed(1)}` : '—'}</span>
              </div>
              ${supportHtml}
            </div>
          `;
        }

        const seatDiff = p.seats - p.baseSeats;
        const voteDiff = p.votePct - p.basePct;
        const seatDiffCls = seatDiff > 0 ? 'text-emerald-600' : seatDiff < 0 ? 'text-rose-600' : 'text-slate-400';
        const voteDiffCls = voteDiff > 0.005 ? 'text-emerald-600' : voteDiff < -0.005 ? 'text-rose-600' : 'text-slate-400';
        const isTop = parties.length > 1 && p.seats === maxSeats && p.votePct === maxVote;
        const memberHtml = isAllianceMode && !p.isSolo && p.memberIds.length > 1
          ? `<div class="pt-1.5 border-t border-slate-100 flex flex-wrap gap-1">${p.memberIds
              .map((mid) => {
                const mp = PARTY_MAP[mid] || getPartyMeta(mid);
                const ms = effSeatsTotal[mid] || 0;
                const mv = Number(sim?.weightedNational?.[mid] || 0);
                return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200/80 text-[9.5px] font-bold text-slate-700"><span class="w-1.5 h-1.5 rounded-full" style="background:${mp?.color || '#64748b'}"></span>${escapeHtml(mp?.short || mid)} <span class="text-slate-500">${ms} · %${mv.toFixed(1)}</span></span>`;
              })
              .join('')}</div>`
          : isAllianceMode && p.isSolo
            ? `<div class="pt-1.5 border-t border-slate-100 text-[9.5px] font-semibold text-slate-400">İttifaksız (tek parti)</div>`
            : '';
        return `
          <div class="dpd-kpi-card ui-inner-card p-3 space-y-2 relative overflow-hidden" style="animation-delay:${idx * 35}ms">
            <div class="absolute top-0 left-0 right-0 h-1" style="background:${p.color}"></div>
            <div class="flex items-start justify-between gap-2 pt-0.5">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span class="font-extrabold text-slate-900 truncate text-[12.5px]">${escapeHtml(p.short)}</span>
                </div>
                <div class="text-[10px] text-slate-500 truncate">${escapeHtml(p.subLabel || p.name)}</div>
              </div>
              ${isTop ? '<span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[9px] font-extrabold shrink-0">Önde</span>' : ''}
            </div>
            <div class="grid grid-cols-2 gap-2 pt-0.5">
              <div>
                <div class="text-[9.5px] font-bold text-slate-500 uppercase">Ulusal Oy</div>
                <div class="text-lg font-black text-slate-900 tabular-nums leading-tight">%${p.votePct.toFixed(2)}</div>
                <div class="text-[10px] font-bold tabular-nums ${voteDiffCls}">${_dpdFormatSignedPct(voteDiff)} puan</div>
              </div>
              <div>
                <div class="text-[9.5px] font-bold text-slate-500 uppercase">Milletvekili</div>
                <div class="text-lg font-black text-slate-900 tabular-nums leading-tight">${p.seats}<span class="text-[10.5px] font-semibold text-slate-400">/600</span></div>
                <div class="text-[10px] font-bold tabular-nums ${seatDiffCls}">${_dpdFormatSignedInt(seatDiff)} (baz ${p.baseSeats})</div>
              </div>
            </div>
            <div class="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600 font-semibold">
              <span>1. il: <strong class="text-slate-900">${p.wonProvs}</strong></span>
              <span>MV ili: <strong class="text-slate-900">${p.seatProvs}</strong></span>
              <span class="truncate">${p.bestProv ? `${escapeHtml(p.bestProv.name)} %${p.bestProv.vote.toFixed(1)}` : '—'}</span>
            </div>
            ${memberHtml}
          </div>
        `;
      })
      .join('');
  }

  const h2hEl = document.getElementById('pcHeadToHeadBox');
  if (h2hEl) {
    const isSolo = parties.length === 1;
    const sumVote = parties.reduce((acc, p) => acc + p.votePct, 0);
    const byVote = parties.slice().sort((a, b) => b.votePct - a.votePct);
    const voteGap = byVote.length >= 2 ? byVote[0].votePct - byVote[1].votePct : 0;

    if (isPres) {
      const sumProvs = parties.reduce((acc, p) => acc + p.wonProvs, 0);
      const byProvs = parties.slice().sort((a, b) => b.wonProvs - a.wonProvs);
      const provGap = byProvs.length >= 2 ? byProvs[0].wonProvs - byProvs[1].wonProvs : 0;
      const voteDenom = isSolo || mode === 'pres2' ? 100 : Math.max(1, sumVote);
      const provDenom = isSolo ? 81 : Math.max(1, sumProvs);
      const voteSegs = parties
        .map((p) => {
          const w = voteDenom > 0 ? Math.min(100, (p.votePct / voteDenom) * 100) : 0;
          return `<div class="pc-bar-fill h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden border-r border-white/30 last:border-r-0" style="width:${w.toFixed(2)}%;background:${p.color}" title="${escapeHtml(`${p.short}: %${p.votePct.toFixed(2)}`)}">${w >= 14 ? `${escapeHtml(p.short)} %${(isSolo || mode === 'pres2' ? p.votePct : w).toFixed(1)}` : ''}</div>`;
        })
        .join('');
      const provSegs = parties
        .map((p) => {
          const w = provDenom > 0 ? Math.min(100, (p.wonProvs / provDenom) * 100) : 0;
          return `<div class="pc-bar-fill h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden border-r border-white/30 last:border-r-0" style="width:${w.toFixed(2)}%;background:${p.color}" title="${escapeHtml(`${p.short}: ${p.wonProvs} il`)}">${w >= 14 ? `${escapeHtml(p.short)} ${p.wonProvs}` : ''}</div>`;
        })
        .join('');
      const scopeTxt = isSolo || mode === 'pres2' ? 'Türkiye Geneli Payı' : 'Seçili Adaylar Arasında';
      h2hEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h4 class="text-[11.5px] font-extrabold text-slate-800 uppercase tracking-wide">${isSolo ? 'Tekil Ulusal Pay Özeti' : mode === 'pres2' ? '2. Tur Başa Baş &amp; Fark Özeti' : 'Aday Pay &amp; Fark Özeti'}</h4>
          <div class="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
            <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200/80">${isSolo ? `${escapeHtml(parties[0].short)}: %${sumVote.toFixed(2)} · ${sumProvs} il` : `Toplam: %${sumVote.toFixed(2)} · ${sumProvs} il`}</span>
            ${!isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">Oy Farkı: ${escapeHtml(byVote[0]?.short || '')} +${voteGap.toFixed(2)}p</span>` : ''}
            ${!isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">İl Farkı: ${escapeHtml(byProvs[0]?.short || '')} +${provGap} il</span>` : ''}
            ${parties.length === 2 ? `<span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200/80">Doğrudan 1./2. oldukları: ${headToHeadCount} il</span>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
              <span>Oy Payı (${scopeTxt})</span>
              <span class="tabular-nums">%${sumVote.toFixed(1)}${isSolo || mode === 'pres2' ? ' / 100' : ''}</span>
            </div>
            <div class="relative h-6 rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200/90 shadow-inner">
              ${voteSegs}
              ${isSolo || mode === 'pres2' ? '<div class="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-slate-950/80 pointer-events-none" title="%50"></div>' : ''}
            </div>
          </div>
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
              <span>İl Birincilikleri (${isSolo ? '81 İl İçinde' : scopeTxt})</span>
              <span class="tabular-nums">${sumProvs} / 81 il</span>
            </div>
            <div class="h-6 rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200/90 shadow-inner">${provSegs}</div>
          </div>
        </div>
      `;
    } else {
      const sumSeats = parties.reduce((acc, p) => acc + p.seats, 0);
      const voteDenom = isSolo ? 100 : sumVote;
      const seatDenom = isSolo ? 600 : sumSeats;
      const voteSegs = parties
        .map((p) => {
          const w = voteDenom > 0 ? Math.min(100, (p.votePct / voteDenom) * 100) : 0;
          return `<div class="pc-bar-fill h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden border-r border-white/30 last:border-r-0" style="width:${w.toFixed(2)}%;background:${p.color}" title="${escapeHtml(`${p.short}: %${p.votePct.toFixed(2)}${isSolo ? ' (Türkiye geneli)' : ` (grup içi pay %${w.toFixed(1)})`}`)}">${w >= 14 ? `${escapeHtml(p.short)} %${(isSolo ? p.votePct : w).toFixed(0)}` : ''}</div>`;
        })
        .join('');
      const seatSegs = parties
        .map((p) => {
          const w = seatDenom > 0 ? Math.min(100, (p.seats / seatDenom) * 100) : 0;
          return `<div class="pc-bar-fill h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden border-r border-white/30 last:border-r-0" style="width:${w.toFixed(2)}%;background:${p.color}" title="${escapeHtml(`${p.short}: ${p.seats} MV${isSolo ? ` (%${w.toFixed(1)} Meclis payı)` : ` (grup içi pay %${w.toFixed(1)})`}`)}">${w >= 14 ? `${escapeHtml(p.short)} ${p.seats}` : ''}</div>`;
        })
        .join('');

      const bySeat = parties.slice().sort((a, b) => b.seats - a.seats);
      const seatGap = bySeat.length >= 2 ? bySeat[0].seats - bySeat[1].seats : 0;
      const scopeTxt = isSolo
        ? 'Türkiye Geneli Payı'
        : isAllianceMode
          ? 'Seçili İttifaklar Arasında'
          : 'Seçili Partiler Arasında';

      h2hEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h4 class="text-[11.5px] font-extrabold text-slate-800 uppercase tracking-wide">${isSolo ? 'Tekil Ulusal Pay Özeti' : 'Grup İçi Pay &amp; Fark Özeti'}</h4>
          <div class="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
            <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200/80">${isSolo ? `${escapeHtml(parties[0].short)}: %${sumVote.toFixed(2)} · ${sumSeats} MV` : `Toplam: %${sumVote.toFixed(2)} · ${sumSeats} MV`}</span>
            ${isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">Meclis Payı: %${((sumSeats / 600) * 100).toFixed(1)}</span>` : ''}
            ${isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">1. İl Sayısı: ${parties[0].wonProvs}</span>` : ''}
            ${!isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">Oy Farkı: ${escapeHtml(byVote[0]?.short || '')} +${voteGap.toFixed(2)}p</span>` : ''}
            ${!isSolo ? `<span class="px-2 py-0.5 rounded-md bg-white text-slate-800 border border-slate-200/90">Vekil Farkı: ${escapeHtml(bySeat[0]?.short || '')} +${seatGap} MV</span>` : ''}
            ${parties.length === 2 ? `<span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200/80">Doğrudan 1./2. oldukları: ${headToHeadCount} il</span>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
              <span>Oy Payı (${scopeTxt})</span>
              <span class="tabular-nums">%${sumVote.toFixed(1)}${isSolo ? ' / 100' : ''}</span>
            </div>
            <div class="h-6 rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200/90 shadow-inner">${voteSegs}</div>
          </div>
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
              <span>Milletvekili Payı (${scopeTxt})</span>
              <span class="tabular-nums">${sumSeats} / 600 MV</span>
            </div>
            <div class="h-6 rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200/90 shadow-inner">${seatSegs}</div>
          </div>
        </div>
      `;
    }
  }

  renderPartyCompareMap();
  renderPartyCompareRegionBars();
  renderPartyCompareProvTable();
}

function openPartyCompareModal(initialIds = null, entityMode = null) {
  const sim = state.sim;
  const modal = document.getElementById('partyCompareModal');
  if (!sim || !modal) return;
  ensurePartyCompareModalBound();

  if (entityMode === 'alliance' || entityMode === 'party' || entityMode === 'pres1' || entityMode === 'pres2') {
    _pcModalState.entityMode = entityMode;
  }
  if (_pcIsPresMode(_pcModalState.entityMode)) {
    _pcEnsurePresSimLoaded();
    if (_pcModalState.mapMode === 'seats') _pcModalState.mapMode = 'winner';
    _pcModalState.regionMetric = 'vote';
    if (_pcModalState.entityMode === 'pres1' && _pcModalState.filter === 'flipped') {
      _pcModalState.filter = 'all';
    }
  }

  const pool = _pcGetCandidateEntities(sim, _pcModalState.entityMode);
  if (Array.isArray(initialIds) && initialIds.length > 0) {
    const valid = new Set(pool.map((p) => p.id));
    const unique = [];
    initialIds.forEach((id) => {
      if (valid.has(id) && !unique.includes(id)) unique.push(id);
    });
    if (unique.length === 0 && pool.length > 0) unique.push(pool[0].id);
    _pcSetSelectedIds(unique.slice(0, 6));
  } else if (_pcGetSelectedIds().length < 1 && pool.length >= 1) {
    _pcSetSelectedIds(pool.slice(0, Math.min(2, pool.length)).map((p) => p.id));
  }

  _pcModalState.open = true;
  const searchEl = document.getElementById('pcProvSearch');
  if (searchEl) searchEl.value = _pcModalState.search || '';
  renderPartyCompareModal();

  if (_pcCloseTimer) {
    clearTimeout(_pcCloseTimer);
    _pcCloseTimer = null;
  }
  modal.classList.remove('hidden');
  if (typeof modal.getBoundingClientRect === 'function') modal.getBoundingClientRect();
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
  schedule(() => {
    if (_pcModalState.open) modal.classList.add('is-open');
  });
}

let _lastMapParliamentMode = null;

const _seatCountUpState = {
  lastToken: 0,
  hasBaseline: false,
  rafId: null,
  currentSeats: {},
  currentDiffs: {},
  currentPcts: {},
  currentHcSeats: {},
  currentProvWins: {},
  currentLeaderMv: 0,
  currentFlip: 0,
  currentRepPct: 0,
  currentCenterNums: [],
};

function _cancelSeatCountUp() {
  if (_seatCountUpState.rafId !== null) {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_seatCountUpState.rafId);
    }
    _seatCountUpState.rafId = null;
  }
}

function _prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function _parseCenterNumbers(txt) {
  const s = String(txt || '').trim();
  if (/^\d+$/.test(s)) return { mode: 'single', nums: [Number(s)] };
  const dual = s.match(/^(\d+)\s*—\s*(\d+)$/);
  if (dual) return { mode: 'dual', nums: [Number(dual[1]), Number(dual[2])] };
  return null;
}

function _triggerSeatCountUpToken() {
  const w = typeof window !== 'undefined' ? window : null;
  if (w) {
    w.__pendingSeatCountUp = (w.__pendingSeatCountUp || 0) + 1;
  }
}

function _syncOrAnimateTbmmSeatNumbers(targets) {
  const w = typeof window !== 'undefined' ? window : null;
  const pendingToken = w ? (w.__pendingSeatCountUp || 0) : 0;
  const shouldAnimate = pendingToken > _seatCountUpState.lastToken;

  _cancelSeatCountUp();

  const {
    seatItems,
    leaderMv,
    flipCount,
    representedPct,
    provWinItems,
    hcGroups,
    centerInfo,
  } = targets;

  const commitBaseline = () => {
    const nextSeats = {};
    const nextDiffs = {};
    const nextPcts = {};
    seatItems.forEach((it) => {
      nextSeats[it.id] = it.mv;
      nextDiffs[it.id] = it.diff;
      nextPcts[it.id] = it.pct;
    });
    const nextHc = {};
    hcGroups.forEach((g) => { nextHc[g.id] = g.seats; });
    const nextProv = {};
    provWinItems.forEach((it) => { nextProv[it.id] = it.count; });

    _seatCountUpState.currentSeats = nextSeats;
    _seatCountUpState.currentDiffs = nextDiffs;
    _seatCountUpState.currentPcts = nextPcts;
    _seatCountUpState.currentHcSeats = nextHc;
    _seatCountUpState.currentProvWins = nextProv;
    _seatCountUpState.currentLeaderMv = leaderMv;
    _seatCountUpState.currentFlip = flipCount;
    _seatCountUpState.currentRepPct = representedPct;
    _seatCountUpState.currentCenterNums = centerInfo ? centerInfo.nums.slice() : [];
    _seatCountUpState.hasBaseline = true;
    _seatCountUpState.lastToken = pendingToken;
  };

  if (!shouldAnimate || _prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    commitBaseline();
    return;
  }

  _seatCountUpState.lastToken = pendingToken;
  const useZeroStart = !_seatCountUpState.hasBaseline;

  const fromSeats = {};
  const fromDiffs = {};
  const fromPcts = {};
  seatItems.forEach((it) => {
    fromSeats[it.id] = useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentSeats[it.id]) ? _seatCountUpState.currentSeats[it.id] : 0);
    fromDiffs[it.id] = useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentDiffs[it.id]) ? _seatCountUpState.currentDiffs[it.id] : 0);
    fromPcts[it.id] = useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentPcts[it.id]) ? _seatCountUpState.currentPcts[it.id] : 0);
  });

  const fromHc = {};
  hcGroups.forEach((g) => {
    fromHc[g.id] = useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentHcSeats[g.id]) ? _seatCountUpState.currentHcSeats[g.id] : 0);
  });

  const fromProv = {};
  provWinItems.forEach((it) => {
    fromProv[it.id] = useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentProvWins[it.id]) ? _seatCountUpState.currentProvWins[it.id] : 0);
  });

  const fromLeaderMv = useZeroStart ? 0 : (_seatCountUpState.currentLeaderMv || 0);
  const fromFlip = useZeroStart ? 0 : (_seatCountUpState.currentFlip || 0);
  const fromRepPct = useZeroStart ? 0 : (_seatCountUpState.currentRepPct || 0);
  const fromCenterNums = centerInfo
    ? centerInfo.nums.map((n, i) => (useZeroStart ? 0 : (Number.isFinite(_seatCountUpState.currentCenterNums[i]) ? _seatCountUpState.currentCenterNums[i] : 0)))
    : [];

  // Değişen rozetlere hafif pop vurgusu uygula
  const parlLegEl = document.getElementById('parliamentLegend');
  const hcLegEl = document.getElementById('parliamentHcLegend');
  const parlBarEl = document.getElementById('parliamentBar');
  const leaderNumEl = document.querySelector('[data-cu-leader-mv]');
  const flipEl = document.getElementById('kpiFlippedValue');
  const repEl = document.getElementById('kpiRepresentedValue');
  const provWinEl = document.getElementById('kpiProvinceWinners');
  const hcSvg = document.getElementById('parliamentHemicycleSvg');
  const hcCenterEl = hcSvg ? hcSvg.querySelector('#parliamentHcCenterCount') : null;

  const seatNodes = seatItems.map((it) => ({
    ...it,
    seatEl: parlLegEl ? parlLegEl.querySelector(`[data-cu-seats="${it.id}"]`) : null,
    diffEl: parlLegEl ? parlLegEl.querySelector(`[data-cu-diff="${it.id}"]`) : null,
    pctEl: parlLegEl ? parlLegEl.querySelector(`[data-cu-pct="${it.id}"]`) : null,
    barEl: parlBarEl ? parlBarEl.querySelector(`[data-seg-id="${it.id}"]`) : null,
    fromMv: fromSeats[it.id],
    fromDiff: fromDiffs[it.id],
    fromPct: fromPcts[it.id],
  }));

  seatNodes.forEach((n) => {
    if (n.seatEl && n.fromMv !== n.mv && n.seatEl.parentElement && n.seatEl.parentElement.classList) {
      n.seatEl.parentElement.classList.remove('seat-count-pop');
      n.seatEl.parentElement.classList.add('seat-count-pop');
    }
  });

  const hcNodes = hcGroups.map((g) => ({
    ...g,
    el: hcLegEl ? hcLegEl.querySelector(`[data-cu-hc-group="${g.id}"]`) : null,
    fromSeats: fromHc[g.id],
  }));

  const provNodes = provWinItems.map((it) => ({
    ...it,
    el: provWinEl ? provWinEl.querySelector(`[data-cu-provwin="${it.id}"]`) : null,
    fromCount: fromProv[it.id],
  }));

  const DURATION_MS = 680;
  const nowFn = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const startTime = nowFn();

  const applyFrame = (tRaw) => {
    const t = Math.max(0, Math.min(1, tRaw));
    // Yumuşak çıkış eğrisi (easeOutCubic)
    const ease = 1 - Math.pow(1 - t, 3);
    const done = t >= 1;

    for (let i = 0; i < seatNodes.length; i++) {
      const n = seatNodes[i];
      const curMv = done ? n.mv : Math.round(n.fromMv + (n.mv - n.fromMv) * ease);
      const curDiff = done ? n.diff : Math.round(n.fromDiff + (n.diff - n.fromDiff) * ease);
      const curPct = done ? n.pct : (n.fromPct + (n.pct - n.fromPct) * ease);
      _seatCountUpState.currentSeats[n.id] = curMv;
      _seatCountUpState.currentDiffs[n.id] = curDiff;
      _seatCountUpState.currentPcts[n.id] = curPct;

      if (n.seatEl) n.seatEl.textContent = String(curMv);
      if (n.diffEl && n.diff !== 0) {
        n.diffEl.textContent = `(${curDiff > 0 ? '+' : ''}${curDiff})`;
      }
      if (n.pctEl) {
        n.pctEl.textContent = `· %${curPct.toFixed(1)}`;
      }
      if (n.barEl && n.showBarLabel) {
        n.barEl.textContent = `${n.short} ${curMv}`;
      }
    }

    for (let i = 0; i < hcNodes.length; i++) {
      const g = hcNodes[i];
      const cur = done ? g.seats : Math.round(g.fromSeats + (g.seats - g.fromSeats) * ease);
      _seatCountUpState.currentHcSeats[g.id] = cur;
      if (g.el) g.el.textContent = String(cur);
    }

    for (let i = 0; i < provNodes.length; i++) {
      const p = provNodes[i];
      const cur = done ? p.count : Math.round(p.fromCount + (p.count - p.fromCount) * ease);
      _seatCountUpState.currentProvWins[p.id] = cur;
      if (p.el) p.el.textContent = `${p.short}: ${cur}`;
    }

    const curLeader = done ? leaderMv : Math.round(fromLeaderMv + (leaderMv - fromLeaderMv) * ease);
    _seatCountUpState.currentLeaderMv = curLeader;
    if (leaderNumEl) leaderNumEl.textContent = String(curLeader);

    const curFlip = done ? flipCount : Math.round(fromFlip + (flipCount - fromFlip) * ease);
    _seatCountUpState.currentFlip = curFlip;
    if (flipEl) flipEl.textContent = `${curFlip} / 81`;

    const curRep = done ? representedPct : (fromRepPct + (representedPct - fromRepPct) * ease);
    _seatCountUpState.currentRepPct = curRep;
    if (repEl) repEl.textContent = `%${curRep.toFixed(1)}`;

    if (centerInfo && hcCenterEl && !(hcSvg && hcSvg.__hcActiveKey)) {
      const curNums = centerInfo.nums.map((target, idx) =>
        done ? target : Math.round(fromCenterNums[idx] + (target - fromCenterNums[idx]) * ease)
      );
      _seatCountUpState.currentCenterNums = curNums;
      hcCenterEl.textContent = centerInfo.mode === 'dual' ? `${curNums[0]} — ${curNums[1]}` : String(curNums[0]);
    }
  };

  _seatCountUpState.hasBaseline = true;
  // İlk kareyi hemen yaz ki yeni yüksek rakam tek kareliğine bile yanıp sönmesin
  applyFrame(0);

  const step = () => {
    const elapsed = nowFn() - startTime;
    const progress = elapsed / DURATION_MS;
    if (progress >= 1) {
      applyFrame(1);
      _seatCountUpState.rafId = null;
      return;
    }
    applyFrame(progress);
    _seatCountUpState.rafId = requestAnimationFrame(step);
  };

  _seatCountUpState.rafId = requestAnimationFrame(step);
}

if (typeof window !== 'undefined') {
  window.triggerSeatCountUp = _triggerSeatCountUpToken;
}

const _uiObjUidMap = typeof WeakMap === 'function' ? new WeakMap() : null;
let _uiObjUidSeq = 1;
function _uiObjUid(obj) {
  if (!obj || typeof obj !== 'object') return '0';
  if (!_uiObjUidMap) return String(_uiObjUidSeq++);
  let id = _uiObjUidMap.get(obj);
  if (!id) {
    id = String(_uiObjUidSeq++);
    _uiObjUidMap.set(obj, id);
  }
  return id;
}

let _lastPresCardsSig = null;

function renderSummaryCards() {
  const sim = state.sim;
  const baseSeats = state.baseSeats;
  const isPresView = state.electionView === 'presidential' && Boolean(state.presSim);

  // Birleşik görünüm: Milletvekili ve Cumhurbaşkanlığı özetleri aynı sekmede birlikte görünür.
  // Harita üst düğmeleri yalnızca harita & detay görünümünü (MV / CB 1. Tur / CB 2. Tur) seçer.
  const activeMapDataset = !isPresView ? 'parliament' : state.presRoundView === 2 ? 'pres2' : 'pres1';
  document.querySelectorAll('.map-dataset-btn').forEach((btn) => {
    const ds = btn.getAttribute('data-map-dataset');
    const active = ds === activeMapDataset;
    if (ds === 'parliament') {
      btn.className = active
        ? 'map-dataset-btn px-2.5 py-0.5 rounded-md font-extrabold bg-slate-900 text-white shadow-xs transition'
        : 'map-dataset-btn px-2.5 py-0.5 rounded-md font-bold text-slate-700 hover:bg-slate-200/70 transition';
    } else if (ds === 'pres1') {
      btn.className = active
        ? 'map-dataset-btn px-2.5 py-0.5 rounded-md font-extrabold bg-violet-700 text-white shadow-xs transition'
        : 'map-dataset-btn px-2.5 py-0.5 rounded-md font-bold text-violet-900 hover:bg-violet-100 transition';
    } else {
      btn.className = active
        ? 'map-dataset-btn px-2.5 py-0.5 rounded-md font-extrabold bg-indigo-600 text-white shadow-xs transition'
        : 'map-dataset-btn px-2.5 py-0.5 rounded-md font-bold text-indigo-900 hover:bg-indigo-100 transition';
    }
  });

  const parlMapCtrls = document.getElementById('parlMapModeControls');
  const presMapCtrls = document.getElementById('presMapModeControls');
  if (parlMapCtrls) parlMapCtrls.classList.toggle('hidden', isPresView);
  if (presMapCtrls) presMapCtrls.classList.toggle('hidden', !isPresView);

  // CB 1. Tur, CB 2. Tur ve CB Stüdyo başlık/özetlerini yalnızca ilgili state değiştiğinde yenile
  if (state.presSim) {
    const presSig = [
      _uiObjUid(state.presSim),
      state.presRoundView,
      state.presStudioOpen ? 1 : 0,
      state.presRunoffOpen ? 1 : 0,
      state.electionView || '',
      state.presMapMode || '',
      state.presMapCandId || '',
      state.simDirty ? 1 : 0,
      state.presSim.candidates?.length || 0,
    ].join('|');
    if (_lastPresCardsSig !== presSig) {
      _lastPresCardsSig = presSig;
      renderPresidentialTopCard();
      renderPresidentialRunoffPanel();
      renderPresidentialStudio();
    }
  }
  const isMilliBakiye = sim.seatSystem === 'milliBakiye';
  const hasAlliances = sim.allianceStats && sim.allianceStats.length > 0;
  const modeSuffix = hasAlliances
    ? sim.allianceMode === 'allianceSeats'
      ? ' · İttifak Bazlı'
      : ' · Baraj İttifakı'
    : '';

  const titleEl = document.getElementById('parliamentCardTitle');
  if (titleEl) {
    titleEl.textContent = isMilliBakiye
      ? `TBMM Tahmini (600 MV · Milli Bakiye${modeSuffix})`
      : `TBMM Tahmini (600 MV · D'Hondt${modeSuffix})`;
  }
  syncSeatSystemUI();

  document.querySelectorAll('.map-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-map-mode') === state.mapMode;
    btn.className = active
      ? 'map-mode-btn px-2 py-1 rounded-md font-bold bg-slate-900 text-white transition'
      : 'map-mode-btn px-2 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
  });

  document.querySelectorAll('.map-level-btn').forEach((btn) => {
    const active = btn.getAttribute('data-map-level') === state.mapLevel;
    btn.className = active
      ? 'map-level-btn px-2.5 py-0.5 rounded-md font-bold bg-slate-900 text-white shadow-xs transition'
      : 'map-level-btn px-2.5 py-0.5 rounded-md font-semibold text-indigo-900 hover:bg-indigo-100 transition';
  });

  const isDistLevel = state.mapLevel === 'district';
  const zoomedPid = !isDistLevel && state.zoomedProvinceId ? Number(state.zoomedProvinceId) : null;
  const zoomedProvObj = zoomedPid ? PROVINCE_MAP[zoomedPid] : null;
  const isActiveRegionMode = state.mapLevel === 'region';
  const focusedGeoReg = isActiveRegionMode && state.mapRegionFocus && state.mapRegionFocus !== 'all' ? state.mapRegionFocus : null;
  const levelLabel = isDistLevel ? '973 İlçe' : isActiveRegionMode ? '7 Bölge' : '81 İl';
  const levelUnitLoc = isDistLevel ? '973 ilçedeki' : isActiveRegionMode ? '7 bölgedeki' : '81 ildeki';
  const isMapParliamentMode = !isPresView && state.mapMode === 'parliament';
  const hcWrapEl = document.getElementById('parliamentHemicycleWrap');
  const mapSvgEl = document.getElementById('turkeyMapSvg');
  const mapZoomEl = document.getElementById('mapZoomControls');
  const mapCompareEl = document.getElementById('openPartyCompareMapBtn');
  const mapStatusEl = document.getElementById('mapStatusBadge');
  if (hcWrapEl) hcWrapEl.classList.toggle('hidden', !isMapParliamentMode);
  if (mapSvgEl) mapSvgEl.classList.toggle('hidden', isMapParliamentMode);
  if (mapZoomEl) mapZoomEl.classList.toggle('hidden', isMapParliamentMode);
  if (mapCompareEl) mapCompareEl.classList.toggle('hidden', isMapParliamentMode);
  if (mapStatusEl) mapStatusEl.classList.toggle('hidden', isMapParliamentMode);
  const hcCoalPanelEl = document.getElementById('parliamentHcCoalitionPanel');
  if (hcCoalPanelEl) {
    const showCoalPanel = isMapParliamentMode && Boolean(state.parliamentDiagramCoalitionMode);
    hcCoalPanelEl.classList.toggle('is-open', showCoalPanel);
    hcCoalPanelEl.setAttribute('aria-hidden', showCoalPanel ? 'false' : 'true');
  }
  if (_lastMapParliamentMode !== null && _lastMapParliamentMode !== isMapParliamentMode) {
    if (isMapParliamentMode) {
      if (hcWrapEl && typeof triggerMapFade === 'function') triggerMapFade(hcWrapEl, 'map-stage-enter');
    } else {
      if (mapSvgEl && typeof triggerMapFade === 'function') triggerMapFade(mapSvgEl, 'map-stage-enter');
      if (mapZoomEl && typeof triggerMapFade === 'function') triggerMapFade(mapZoomEl, 'map-layer-fade');
      if (mapCompareEl && typeof triggerMapFade === 'function') triggerMapFade(mapCompareEl, 'map-layer-fade');
      if (mapStatusEl && typeof triggerMapFade === 'function') triggerMapFade(mapStatusEl, 'map-layer-fade');
    }
  }
  _lastMapParliamentMode = isMapParliamentMode;

  const exitZoomBtn = document.getElementById('mapExitProvinceZoomBtn');
  if (exitZoomBtn) {
    const showExitBtn = !isMapParliamentMode && Boolean(zoomedProvObj || focusedGeoReg);
    exitZoomBtn.classList.toggle('hidden', !showExitBtn);
    if (zoomedProvObj) {
      exitZoomBtn.textContent = focusedGeoReg
        ? `← ${focusedGeoReg} Bölgesine Dön`
        : `← ${zoomedProvObj.name} İlçelerinden Çık`;
    } else if (focusedGeoReg) {
      exitZoomBtn.textContent = '← Tüm Bölgelere Dön';
    }
  }
  const isMapWinnerMode = state.mapMode === 'winner';
  const winnerStyle =
    state.mapWinnerStyle === 'solid' || state.mapWinnerStyle === 'intensity'
      ? state.mapWinnerStyle
      : 'default';
  const allianceStyle =
    state.mapAllianceStyle === 'solid' || state.mapAllianceStyle === 'intensity'
      ? state.mapAllianceStyle
      : 'default';
  const isMapPartyMode = state.mapMode === 'party';
  const isMapPartyDeltaMode = state.mapMode === 'partyDelta';
  const isMapAllianceMode = state.mapMode === 'alliance';
  const isMapTurnoutMode = state.mapMode === 'turnout';
  const isMapFlippedMode = state.mapMode === 'flipped';
  const winnerStyleTitleSuffix =
    isMapWinnerMode && winnerStyle === 'solid'
      ? ' · Klasik'
      : isMapWinnerMode && winnerStyle === 'intensity'
        ? ' · Yoğunluk'
        : '';
  const activeMapParty = PARTY_MAP[state.mapPartyId] || PARTIES[0];
  const focusedAllianceObj =
    isMapAllianceMode && state.mapAllianceFocusId && state.mapAllianceFocusId !== 'all'
      ? state.alliances.find((a) => a.id === state.mapAllianceFocusId && a.members.length > 0) || null
      : null;
  const allianceStyleTitleSuffix =
    isMapAllianceMode && !focusedAllianceObj
      ? allianceStyle === 'solid'
        ? ' · Klasik'
        : allianceStyle === 'intensity'
          ? ' · Yoğunluk'
          : ''
      : '';
  const mapTitleEl = document.getElementById('mapTitle');
  const mapSubEl = document.getElementById('mapSubtitle');
  if (isPresView) {
    const pSim = getActivePresData();
    const roundLbl = pSim.isRunoff ? '2. Tur' : '1. Tur';
    const isSinglePres = state.presMapMode === 'candidate';
    const isPresTurnout = state.presMapMode === 'turnout';
    const isPresWinner = state.presMapMode === 'winner';
    const presWinnerStyle =
      state.presMapWinnerStyle === 'solid' || state.presMapWinnerStyle === 'intensity'
        ? state.presMapWinnerStyle
        : 'default';
    const presWinnerStyleSfx =
      isPresWinner && presWinnerStyle === 'solid'
        ? ' · Klasik'
        : isPresWinner && presWinnerStyle === 'intensity'
          ? ' · Yoğunluk'
          : '';
    const actCand = pSim.candById[state.presMapCandId] || pSim.candidates[0];
    if (mapTitleEl) {
      if (zoomedProvObj) {
        const dCnt = pSim.districtDemos?.[zoomedPid]?.districts?.length || 0;
        mapTitleEl.textContent = isSinglePres && actCand
          ? `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · CB ${roundLbl} · ${actCand.name}`
          : isPresTurnout
            ? `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · CB ${roundLbl} · Katılım`
            : `${zoomedProvObj.plate} ${zoomedProvObj.name} İlçe Haritası (${dCnt} İlçe) · CB ${roundLbl}${presWinnerStyleSfx}`;
      } else if (focusedGeoReg) {
        const regCnt = PROVINCES.filter((p) => (p.region || 'Marmara') === focusedGeoReg).length;
        mapTitleEl.textContent = isSinglePres && actCand
          ? `${focusedGeoReg} Bölgesi (${regCnt} İl) · CB ${roundLbl} · ${actCand.name}`
          : isPresTurnout
            ? `${focusedGeoReg} Bölgesi (${regCnt} İl) · CB ${roundLbl} · Katılım`
            : `${focusedGeoReg} Bölgesi (${regCnt} İl) · CB ${roundLbl}${presWinnerStyleSfx}`;
      } else {
        mapTitleEl.textContent = isSinglePres && actCand
          ? `${levelLabel} · CB ${roundLbl} · ${actCand.name} Oy Dağılımı`
          : isPresTurnout
            ? `${levelLabel} · CB ${roundLbl} · Seçime Katılım`
            : `${levelLabel} · Cumhurbaşkanlığı ${roundLbl} Haritası${presWinnerStyleSfx}`;
      }
    }
    if (mapSubEl) {
      if (zoomedProvObj) {
        mapSubEl.textContent = isPresWinner && presWinnerStyle === 'solid'
          ? `${zoomedProvObj.name} ilçeleri oy oranından bağımsız olarak kazanan CB adayının düz rengiyle gösteriliyor.`
          : isPresWinner && presWinnerStyle === 'intensity'
            ? `${zoomedProvObj.name} ilçeleri en düşük ve en yüksek 1. CB adayı oy oranına göre renk yoğunluğuyla gösteriliyor.`
            : `Haritada yalnızca ${zoomedProvObj.name} ilçeleri gösteriliyor. İlçe üzerine gelerek oy oranlarını görün, başka bir ile tıklayarak o ile geçin.`;
      } else if (focusedGeoReg) {
        mapSubEl.textContent = `${focusedGeoReg} bölgesindeki iller aktif CB ${roundLbl} görünümüyle gösteriliyor; ilçeleri görmek için bir ile tıklayın.`;
      } else if (isPresTurnout) {
        mapSubEl.textContent = `Cumhurbaşkanlığı ${roundLbl} sonuçlarına göre ${levelUnitLoc} seçime katılım oranı (açıktan koyuya).`;
      } else if (isSinglePres && actCand) {
        mapSubEl.textContent = `${actCand.name} adayının ${levelUnitLoc} CB ${roundLbl} oy yoğunluğu (açıktan koyuya).`;
      } else if (isPresWinner && presWinnerStyle === 'solid') {
        mapSubEl.textContent = `Cumhurbaşkanlığı ${roundLbl} sonuçlarında ${levelUnitLoc} kazanan aday oy oranından bağımsız olarak düz renkle gösteriliyor.`;
      } else if (isPresWinner && presWinnerStyle === 'intensity') {
        mapSubEl.textContent = `Cumhurbaşkanlığı ${roundLbl} sonuçlarında ${levelUnitLoc} kazanan adayın rengi, görünen alandaki en düşük ve en yüksek 1. oy oranına göre ölçekleniyor.`;
      } else if (isActiveRegionMode) {
        mapSubEl.textContent = `7 coğrafi bölgedeki iller birleşik gösterilir; bir bölgeye tıklayarak illeri açın veya üstten başka harita modu seçin.`;
      } else {
        mapSubEl.textContent = `Cumhurbaşkanlığı ${roundLbl} sonuçlarına göre ${levelUnitLoc} 1. adaylar; tıklayarak o ile yakınlaşıp ilçelerini görün.`;
      }
    }
    const wLeg = document.getElementById('mapWinnerLegendBar');
    const pLeg = document.getElementById('mapPartyLegendBar');
    const aLeg = document.getElementById('mapAllianceLegendBar');
    if (wLeg) wLeg.classList.add('hidden');
    if (pLeg) pLeg.classList.add('hidden');
    if (aLeg) aLeg.classList.add('hidden');
    renderMainMapPresLegend();
    renderMainMapRegionLegend();
  } else if (isMapParliamentMode) {
    if (mapTitleEl) mapTitleEl.textContent = 'TBMM Parlamento Diyagramı (600 Sandalye)';
    if (mapSubEl) mapSubEl.textContent = 'Sandalyelerin veya rozetlerin üzerine gelerek dağılımı görün; tıklayarak ilgili parti veya ittifak haritasına geçin.';
    const wStyle = document.getElementById('mapWinnerStyleWrap');
    const pSel = document.getElementById('mapPartySelectWrap');
    const wLeg = document.getElementById('mapWinnerLegendBar');
    const pLeg = document.getElementById('mapPartyLegendBar');
    const aLeg = document.getElementById('mapAllianceLegendBar');
    const tLeg = document.getElementById('mapTurnoutLegendBar');
    const rLeg = document.getElementById('mapRegionLegendBar');
    const prLeg = document.getElementById('mapPresLegendBar');
    if (wStyle) wStyle.classList.add('hidden');
    if (pSel) pSel.classList.add('hidden');
    if (wLeg) wLeg.classList.add('hidden');
    if (pLeg) pLeg.classList.add('hidden');
    if (aLeg) aLeg.classList.add('hidden');
    if (tLeg) tLeg.classList.add('hidden');
    if (rLeg) rLeg.classList.add('hidden');
    if (prLeg) prLeg.classList.add('hidden');
    syncMainMapIntensityScaleUI(false, false, 0, 0);
  } else {
    if (mapTitleEl) {
      if (zoomedProvObj) {
        const dCnt = sim.districtDemos?.[zoomedPid]?.districts?.length || 0;
        if (isMapPartyDeltaMode) {
          mapTitleEl.textContent = `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · ${activeMapParty.short} Oy Değişimi`;
        } else if (isMapPartyMode) {
          mapTitleEl.textContent = `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · ${activeMapParty.short} Oy Dağılımı`;
        } else if (isMapAllianceMode) {
          mapTitleEl.textContent = focusedAllianceObj
            ? `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · ${focusedAllianceObj.name}`
            : `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · İttifak Görünümü${allianceStyleTitleSuffix}`;
        } else if (isMapTurnoutMode) {
          mapTitleEl.textContent = `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · Seçime Katılım`;
        } else if (isActiveRegionMode) {
          mapTitleEl.textContent = `${zoomedProvObj.plate} ${zoomedProvObj.name} (${dCnt} İlçe) · 7 Bölge (${zoomedProvObj.region || 'Marmara'})${winnerStyleTitleSuffix}`;
        } else {
          mapTitleEl.textContent = `${zoomedProvObj.plate} ${zoomedProvObj.name} İlçe Haritası (${dCnt} İlçe)${winnerStyleTitleSuffix}`;
        }
      } else if (focusedGeoReg) {
        const regCnt = PROVINCES.filter((p) => (p.region || 'Marmara') === focusedGeoReg).length;
        if (isMapPartyDeltaMode) {
          mapTitleEl.textContent = `${focusedGeoReg} (${regCnt} İl) · ${activeMapParty.short} Oy Değişimi`;
        } else if (isMapPartyMode) {
          mapTitleEl.textContent = `${focusedGeoReg} (${regCnt} İl) · ${activeMapParty.short} Oy Dağılımı`;
        } else if (isMapAllianceMode) {
          mapTitleEl.textContent = focusedAllianceObj
            ? `${focusedGeoReg} (${regCnt} İl) · ${focusedAllianceObj.name}`
            : `${focusedGeoReg} (${regCnt} İl) · İttifak Görünümü${allianceStyleTitleSuffix}`;
        } else if (isMapTurnoutMode) {
          mapTitleEl.textContent = `${focusedGeoReg} (${regCnt} İl) · Seçime Katılım`;
        } else if (isMapFlippedMode) {
          mapTitleEl.textContent = `${focusedGeoReg} (${regCnt} İl) · El Değiştirenler`;
        } else {
          mapTitleEl.textContent = `${focusedGeoReg} Bölgesi (${regCnt} İl) · 7 Bölge${winnerStyleTitleSuffix}`;
        }
      } else if (isMapPartyDeltaMode) {
        mapTitleEl.textContent = `${levelLabel} · ${activeMapParty.short} Oy Değişimi (2023 Bazına Göre)`;
      } else if (isMapPartyMode) {
        mapTitleEl.textContent = `${levelLabel} · ${activeMapParty.short} Oy Dağılımı`;
      } else if (isMapAllianceMode) {
        mapTitleEl.textContent = focusedAllianceObj
          ? `${levelLabel} · ${focusedAllianceObj.name} Oy Dağılımı`
          : `${levelLabel} · İttifak Bazlı Seçim Haritası${allianceStyleTitleSuffix}`;
      } else if (isMapTurnoutMode) {
        mapTitleEl.textContent = `${levelLabel} · Seçime Katılım`;
      } else if (isMapFlippedMode && isActiveRegionMode) {
        mapTitleEl.textContent = '7 Bölge · El Değiştiren Bölgeler';
      } else if (isActiveRegionMode) {
        mapTitleEl.textContent = `7 Bölge · Birleşik Bölgesel Bakış${winnerStyleTitleSuffix}`;
      } else {
        mapTitleEl.textContent = isDistLevel
          ? `Türkiye Geneli İlçe Seçim Haritası (973 İlçe)${winnerStyleTitleSuffix}`
          : `81 İl Seçim Haritası${winnerStyleTitleSuffix}`;
      }
    }
    if (mapSubEl) {
      if (zoomedProvObj) {
        mapSubEl.textContent = isMapWinnerMode && winnerStyle === 'solid'
          ? `${zoomedProvObj.name} ilçeleri oy oranından bağımsız olarak kazanan partinin tek rengiyle gösteriliyor.`
          : isMapWinnerMode && winnerStyle === 'intensity'
            ? `${zoomedProvObj.name} ilçeleri en düşük ve en yüksek 1. parti oy oranına göre renk yoğunluğuyla gösteriliyor.`
            : isMapAllianceMode && !focusedAllianceObj && allianceStyle === 'solid'
              ? `${zoomedProvObj.name} ilçeleri oy oranından bağımsız olarak kazanan ittifak/bloğun düz rengiyle gösteriliyor.`
              : isMapAllianceMode && !focusedAllianceObj && allianceStyle === 'intensity'
                ? `${zoomedProvObj.name} ilçeleri en düşük ve en yüksek 1. ittifak/blok oy oranına göre renk yoğunluğuyla gösteriliyor.`
                : `Haritada yalnızca ${zoomedProvObj.name} ilçeleri gösteriliyor. İlçeye tıklayarak detay tablosunda seçebilir, başka ile tıklayarak geçiş yapabilirsiniz.`;
      } else if (focusedGeoReg) {
        mapSubEl.textContent = `${focusedGeoReg} bölgesindeki iller aktif görünümle gösteriliyor; bir ilin ilçelerini görmek için o ile tıklayın.`;
      } else if (isMapPartyDeltaMode) {
        mapSubEl.textContent = `${activeMapParty.name} partisinin ${levelUnitLoc} oy değişimi (kırmızı: düşüş, yeşil: artış).`;
      } else if (isMapPartyMode) {
        mapSubEl.textContent = `${activeMapParty.name} partisinin ${levelUnitLoc} oy yoğunluğu (açıktan koyuya).`;
      } else if (isMapAllianceMode) {
        mapSubEl.textContent = focusedAllianceObj
          ? `${focusedAllianceObj.name} ittifakının ${levelUnitLoc} toplam oy yoğunluğu (açıktan koyuya).`
          : allianceStyle === 'solid'
            ? `${levelUnitLoc} kazanan ittifak/blok oy oranından bağımsız olarak düz renkle gösteriliyor.`
            : allianceStyle === 'intensity'
              ? `${levelUnitLoc} kazanan ittifak/bloğun rengi, görünen alandaki en düşük ve en yüksek 1. blok oy oranına göre ölçekleniyor.`
              : `İttifakların ve bağımsız partilerin ${levelUnitLoc} toplam oyuna göre 1. olan bloklar ve ittifak bazlı vekiller.`;
      } else if (isMapTurnoutMode) {
        mapSubEl.textContent = `${levelUnitLoc} seçime katılım oranı (oy kullanan / kayıtlı seçmen, açıktan koyuya).`;
      } else if (isMapWinnerMode && winnerStyle === 'solid') {
        mapSubEl.textContent = `${levelUnitLoc} kazanan parti oy oranından bağımsız olarak düz parti rengiyle gösteriliyor.`;
      } else if (isMapWinnerMode && winnerStyle === 'intensity') {
        mapSubEl.textContent = `${levelUnitLoc} kazanan partinin rengi, görünen alandaki en düşük ve en yüksek 1. parti oy oranına göre ölçekleniyor.`;
      } else if (isActiveRegionMode) {
        mapSubEl.textContent = `Aynı bölgedeki iller birleşik gösterilir; bir bölgeye tıklayarak illeri açın veya üstten başka harita modu seçin.`;
      } else {
        mapSubEl.textContent = isDistLevel
          ? '973 ilçenin tamamını ülke genelinde görün; fare tekerleğiyle yakınlaştırın, bir ilçeye tıklayarak o ile yakınlaşın.'
          : 'İllerin üzerine gelerek oy ve vekil dağılımını görün; tıklayarak o ile yakınlaşıp ilçelerini haritada inceleyin.';
      }
    }
    const mayHaveMvIntensityScale =
      (isMapWinnerMode && winnerStyle === 'intensity') ||
      isMapPartyMode ||
      (isMapAllianceMode && (Boolean(focusedAllianceObj) || allianceStyle === 'intensity'));
    if (!mayHaveMvIntensityScale) {
      syncMainMapIntensityScaleUI(false, false, 0, 0);
    }
    renderMainMapWinnerLegend();
    renderMainMapPartyLegend();
    renderMainMapAllianceLegend();
    renderMainMapRegionLegend();
    const prLeg = document.getElementById('mapPresLegendBar');
    if (prLeg) prLeg.classList.add('hidden');
  }

  const dotSel = document.getElementById('seatDotSizeSelect');
  if (dotSel) {
    const disableDots = isDistLevel || isActiveRegionMode || isPresView || Boolean(zoomedPid) || isMapParliamentMode;
    dotSel.disabled = disableDots;
    dotSel.classList.toggle('opacity-50', disableDots);
    dotSel.classList.toggle('cursor-not-allowed', disableDots);
  }

  const distPanelToggle = document.getElementById('showProvinceDistrictPanelToggle');
  if (distPanelToggle) distPanelToggle.checked = state.showProvinceDistrictPanel;
  const distLabelsToggle = document.getElementById('showDistrictLabelsToggle');
  if (distLabelsToggle) distLabelsToggle.checked = state.showDistrictLabels;

  const natDistBar = document.getElementById('nationalDistrictSummaryBar');
  if (natDistBar) {
    if (!isPresView && !isMapParliamentMode && isDistLevel && sim.districtSummary) {
      const ds = sim.districtSummary;
      const winHtml = getActiveParties().filter((p) => (ds.winnersCount[p.id] || 0) > 0)
        .sort((a, b) => ds.winnersCount[b.id] - ds.winnersCount[a.id])
        .map(
          (p) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200/90 font-bold text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
              <span>${p.short}: ${ds.winnersCount[p.id]}</span>
            </span>
          `
        )
        .join('');
      natDistBar.classList.remove('hidden');
      natDistBar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-extrabold text-indigo-950">973 İlçe Birincilikleri:</span>
          ${winHtml}
          <span class="text-indigo-300">|</span>
          <span>El Değiştiren: <strong>${ds.flippedDistrictsTotal} / ${ds.totalDistricts}</strong></span>
        </div>
        <span class="text-[10.5px] font-semibold text-indigo-900">
          Veri Kapsamı: <strong>${ds.realDataProvinces}</strong> il 2023 Gerçek · <strong>${ds.placeholderProvinces}</strong> il Yer Tutucu
        </span>
      `;
    } else {
      natDistBar.classList.add('hidden');
    }
  }

  // Milli Bakiye özet çubuğu
  const mbBarEl = document.getElementById('nationalRemainderSummaryBar');
  if (isMilliBakiye) {
    mbBarEl.classList.remove('hidden');
    const overhangTxt =
      sim.totalOverhang > 0
        ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">Korumalı Birincilik İstisnası: +${sim.totalOverhang}</span>`
        : '';
    mbBarEl.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span><strong>Direkt:</strong> ${sim.stage1TotalSeats} MV</span>
        <span>·</span>
        <span><strong>3. Aşama Eksiltme:</strong> ${sim.deductedTotalSeats} MV</span>
        <span>·</span>
        <span><strong>4. Aşama Milli Bakiye:</strong> ${sim.nationalRemainderPool} MV</span>
        ${overhangTxt}
      </div>
      <span class="font-bold text-indigo-800">${
        sim.hasMultiMemberAlliance
          ? `Ort. İttifak Kota Yakınlığı: %${sim.mbAvgProximityPct.toFixed(1)} · Parti Ort.: %${(sim.mbAvgPartyProximityPct ?? sim.mbAvgProximityPct).toFixed(1)}`
          : `Ort. Kota Yakınlığı: %${sim.mbAvgProximityPct.toFixed(1)}`
      }</span>
    `;
  } else {
    mbBarEl.classList.add('hidden');
  }

  // Ortak Liste Ayrı / Birleşik görünüm anahtarlarını senkronize et
  const effSeatsTotal = getEffectiveSeatsTotal(sim);
  const { stage1: effNatStage1, stage3: effNatStage3 } = getEffectiveNationalStageSeats(sim);
  const mergedJLView = isJointListMergedView(sim);
  const jlMainSet = mergedJLView ? getJointListMainPartySet(sim) : new Set();
  if (typeof syncJointListSeatViewUI === 'function') syncJointListSeatViewUI(sim);

  const tableSortBy = state.tableSortBy === 'vote' ? 'vote' : 'seats';

  // İttifak özet şeridi
  const allianceBarEl = document.getElementById('allianceSummaryBar');
  if (hasAlliances) {
    allianceBarEl.classList.remove('hidden');
    allianceBarEl.innerHTML = [
      `<span class="font-bold text-amber-900 mr-0.5">İttifaklar:</span>`,
      ...sim.allianceStats
        .map((a) => ({
          ...a,
          effTotalSeats: (a.members || []).reduce((acc, m) => acc + (effSeatsTotal[m] || 0), 0),
        }))
        .sort((a, b) =>
          tableSortBy === 'vote'
            ? (b.totalPct - a.totalPct) || (b.effTotalSeats - a.effTotalSeats)
            : (b.effTotalSeats - a.effTotalSeats) || (b.totalPct - a.totalPct)
        )
        .map((a) => {
          const isFocused = state.electionView === 'parliament' && state.mapMode === 'alliance' && state.mapAllianceFocusId === a.id;
          return `
          <button
            type="button"
            data-alliance-focus-chip="${escapeHtml(a.id)}"
            title="${escapeHtml(a.name)} oy dağılımını haritalarda görmek için tıklayın"
            class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold transition cursor-pointer ${
              isFocused
                ? 'bg-slate-900 text-white border border-slate-900 shadow-xs'
                : 'bg-white text-slate-800 border border-slate-200/90 hover:border-amber-400'
            }"
          >
            <span class="w-2 h-2 rounded-full" style="background:${a.color}"></span>
            <span>${escapeHtml(a.name)}: <strong class="${isFocused ? 'text-white' : 'text-slate-950'}">${a.effTotalSeats} MV</strong> (%${a.totalPct.toFixed(1)})</span>
          </button>`;
        }),
    ].join('');
  } else {
    allianceBarEl.classList.add('hidden');
  }

  // Ortak Liste Meclis Dağılım Şeridi
  const jlBarEl = document.getElementById('jointListSummaryBar');
  const jlSummaryList = sim.jointListElectedSummary ? Object.values(sim.jointListElectedSummary) : [];
  if (jlBarEl) {
    if (jlSummaryList.length > 0) {
      jlBarEl.classList.remove('hidden');
      const modePill = mergedJLView
        ? `<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-300">Birleşik (Ana partide)</span>`
        : `<span class="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-white text-slate-700 border border-slate-200">Ayrı (Üye partilerde)</span>`;
      jlBarEl.innerHTML = [
        `<span class="font-bold text-fuchsia-950 mr-0.5">Ortak Listeler:</span>`,
        modePill,
        ...jlSummaryList.map((jl) => {
          const mp = PARTY_MAP[jl.mainPartyId];
          const memTxt = (jl.members || [])
            .map((mid) => {
              const p = PARTY_MAP[mid];
              const cnt = jl.electedByParty[mid] || 0;
              return p ? `<span class="inline-flex items-center gap-0.5"><span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span><span>${escapeHtml(p.short)}:${cnt}</span></span>` : '';
            })
            .filter(Boolean)
            .join(' ');
          return `
            <span class="inline-flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded bg-white border border-slate-200/90 text-slate-800">
              <span class="font-extrabold text-fuchsia-950">${escapeHtml(jl.name)}</span>
              <span class="text-[9.5px] font-semibold px-1 rounded bg-fuchsia-50 text-fuchsia-900 border border-fuchsia-200">${jl.kind === 'national' ? 'Ulusal' : 'Bölgesel'}${mp ? ` · Ana: ${escapeHtml(mp.short)}` : ''}</span>
              <strong class="text-slate-950">${jl.totalWon} MV</strong>
              <span class="text-slate-400">·</span>
              <span class="inline-flex flex-wrap items-center gap-1.5">${memTxt}</span>
            </span>
          `;
        }),
      ].join('');
    } else {
      jlBarEl.classList.add('hidden');
    }
  }

  // 600 MV Yığılmış Çubuk & Rozetler (PARTIES üzerinden, böylece ortak liste üyesi pasif partiler de görünür)
  const seatPartiesUnsorted = PARTIES.filter((p) => (effSeatsTotal[p.id] || 0) > 0 || (baseSeats[p.id] || 0) > 0);
  const seatLeader = seatPartiesUnsorted
    .slice()
    .sort((a, b) => uiDigerLastCmpById(a.id, b.id) || (effSeatsTotal[b.id] || 0) - (effSeatsTotal[a.id] || 0) || (sim.weightedNational[b.id] || 0) - (sim.weightedNational[a.id] || 0))[0];
  const seatPartiesRaw = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(seatPartiesUnsorted, tableSortBy, {
        getId: (p) => p.id,
        getSeats: (p) => effSeatsTotal[p.id] || 0,
        getVal: (p) => sim.weightedNational[p.id] || 0,
        isDiger: (p) => uiIsDigerId(p.id),
      })
    : seatPartiesUnsorted.sort(
        (a, b) =>
          uiDigerLastCmpById(a.id, b.id) ||
          (tableSortBy === 'vote'
            ? (sim.weightedNational[b.id] || 0) - (sim.weightedNational[a.id] || 0) || (effSeatsTotal[b.id] || 0) - (effSeatsTotal[a.id] || 0)
            : (effSeatsTotal[b.id] || 0) - (effSeatsTotal[a.id] || 0) || (sim.weightedNational[b.id] || 0) - (sim.weightedNational[a.id] || 0))
      );
  const natJlP2M = typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
  const seatParties = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(seatPartiesRaw, natJlP2M, {
        getId: (p) => p.id,
        getSeats: (p) => effSeatsTotal[p.id] || 0,
        getVal: (p) => sim.weightedNational[p.id] || 0,
        isDiger: (p) => uiIsDigerId(p.id),
        sortBy: tableSortBy,
      })
    : seatPartiesRaw;

  const parlBarEl = document.getElementById('parliamentBar');
  syncStackedBarSegments(
    parlBarEl,
    seatParties
      .filter((p) => (effSeatsTotal[p.id] || 0) > 0)
      .map((p) => {
        const mv = effSeatsTotal[p.id];
        const wPct = (mv / 600) * 100;
        return {
          id: p.id,
          pct: wPct,
          color: p.color,
          title: `${p.name}: ${mv} MV (%${(sim.weightedNational[p.id] || 0).toFixed(2)}) — ülke geneli detayları görmek için tıklayın`,
          label: wPct >= 5.2 ? `${p.short} ${mv}` : '',
          className:
            'h-full flex items-center justify-center text-[10px] font-black text-white overflow-hidden vote-dist-segment border-r border-white/25 cursor-pointer hover:brightness-110 transition-all',
        };
      })
  );
  if (parlBarEl && !parlBarEl.__dpdBarBound) {
    parlBarEl.__dpdBarBound = true;
    parlBarEl.addEventListener('click', (e) => {
      const seg = e.target && e.target.closest ? e.target.closest('[data-seg-id]') : null;
      if (!seg) return;
      const pid = seg.getAttribute('data-seg-id');
      if (pid) openDiagramPartyDetailModal('party', pid);
    });
  }

  renderParliamentHemicycle(sim);
  if (typeof window.renderDiagramOrderSidebar === 'function') window.renderDiagramOrderSidebar(sim);
  else renderDiagramOrderSidebar(sim);

  const parlLegEl = document.getElementById('parliamentLegend');
  if (parlLegEl) {
    animateRankReorder(parlLegEl, 'parliamentLegend', () => {
      parlLegEl.innerHTML = seatParties
        .map((p) => {
          const mv = effSeatsTotal[p.id] || 0;
          const diff = mv - (baseSeats[p.id] || 0);
          const diffHtml =
            diff !== 0
              ? `<span data-cu-diff="${escapeHtml(p.id)}" class="text-[10.5px] font-bold tabular-nums ${diff > 0 ? 'text-emerald-600' : 'text-rose-600'}">(${diff > 0 ? '+' : ''}${diff})</span>`
              : '';
          const mbS = effNatStage3[p.id] || 0;
          const s1S = effNatStage1[p.id] ?? mv - mbS;
          const mbSub =
            isMilliBakiye && mbS > 0
              ? `<span class="text-[10px] text-indigo-700 font-semibold">[${s1S}+${mbS}MB]</span>`
              : '';
          const natPct = sim.weightedNational[p.id] || 0;
          const isPassivePartner = !isPartyActive(p.id) && mv > 0;
          const olTag = isPassivePartner
            ? `<span class="text-[9px] font-bold px-1 rounded bg-fuchsia-50 text-fuchsia-900 border border-fuchsia-200" title="Ortak liste kontenjanından seçilen vekil">OL</span>`
            : mergedJLView && jlMainSet.has(p.id) && mv > 0
              ? `<span class="text-[9px] font-bold px-1 rounded bg-fuchsia-100 text-fuchsia-950 border border-fuchsia-300" title="Ortak liste vekilleri bu partide birleştirilmiş gösteriliyor">OL+</span>`
              : '';
          return `
            <div data-rank-id="${escapeHtml(p.id)}" class="rank-flip-item inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50/80 border border-slate-200/90">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
              <span class="font-extrabold text-slate-900">${escapeHtml(p.short)}</span>
              <span data-cu-seats="${escapeHtml(p.id)}" class="font-black text-slate-950 tabular-nums">${mv}</span>
              ${diffHtml}
              ${olTag}
              <span data-cu-pct="${escapeHtml(p.id)}" class="text-[10.5px] font-semibold text-slate-500 tabular-nums">· %${natPct.toFixed(1)}</span>
              ${mbSub}
            </div>
          `;
        })
        .join('');
    });
  }

  // Sağ KPI Kartları (Birinci Parti her zaman en fazla vekil çıkaran partidir)
  const leader = seatLeader || seatParties[0];
  let leaderMvVal = 0;
  if (leader) {
    const lmv = effSeatsTotal[leader.id];
    leaderMvVal = lmv;
    const lpct = sim.weightedNational[leader.id] || 0;
    document.getElementById('kpiLeaderValue').innerHTML = `
      <span class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 rounded-full" style="background:${leader.color}"></span>
        <span>${leader.short} · <span data-cu-leader-mv="1" class="tabular-nums">${lmv}</span> MV</span>
      </span>
    `;
    document.getElementById('kpiLeaderSub').textContent = `Ulusal Oy: %${lpct.toFixed(2)} ${
      lmv >= 301 ? '· Tek Başına İktidar' : `· 301'e ${301 - lmv} eksik`
    }`;
  }

  const flipCount = sim.flippedProvinces.length;
  document.getElementById('kpiFlippedValue').textContent = `${flipCount} / 81`;
  document.getElementById('kpiFlippedSub').textContent =
    flipCount > 0
      ? sim.flippedProvinces
          .slice(0, 3)
          .map((id) => PROVINCE_MAP[id].name)
          .join(', ') + (flipCount > 3 ? ` +${flipCount - 3}` : '')
      : '2023 ile aynı harita';

  const repNatMap = sim.seatWeightedNational || sim.weightedNational;
  const representedPct = sim.eligibleParties.reduce((acc, pid) => acc + (repNatMap[pid] || 0), 0);
  const unrepresentedPct = Math.max(0, 100 - representedPct);
  document.getElementById('kpiRepresentedValue').textContent = `%${representedPct.toFixed(1)}`;
  document.getElementById('kpiRepresentedSub').textContent = `Baraj altı / Diğer: %${unrepresentedPct.toFixed(1)}`;

  const provWinList = getActiveParties().filter(
    (p) => !uiIsDigerId(p.id) && (sim.provinceWinnersCount[p.id] || 0) > 0
  ).sort((a, b) => sim.provinceWinnersCount[b.id] - sim.provinceWinnersCount[a.id]);

  const kpiProvWinEl = document.getElementById('kpiProvinceWinners');
  if (kpiProvWinEl) {
    animateRankReorder(kpiProvWinEl, 'kpiProvinceWinners', () => {
      kpiProvWinEl.innerHTML = provWinList
        .map(
          (p) => `
            <span data-rank-id="${escapeHtml(p.id)}" class="rank-flip-item inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
              <span data-cu-provwin="${escapeHtml(p.id)}" class="tabular-nums">${p.short}: ${sim.provinceWinnersCount[p.id]}</span>
            </span>
          `
        )
        .join('');
    });
  }

  // TBMM 600 MV sayıları ve parti sandalye rozetlerini simülasyon çalıştığında akıcı şekilde saydır
  const hcSvgEl = document.getElementById('parliamentHemicycleSvg');
  const hcGroupsMap = hcSvgEl && hcSvgEl.__hcGroups ? hcSvgEl.__hcGroups : {};
  const hcGroupsList = Object.keys(hcGroupsMap).map((k) => ({ id: k, seats: hcGroupsMap[k].seats || 0 }));
  const centerInfo = hcSvgEl && hcSvgEl.__hcDefaults ? _parseCenterNumbers(hcSvgEl.__hcDefaults.count) : null;
  _syncOrAnimateTbmmSeatNumbers({
    seatItems: seatParties.map((p) => {
      const mv = effSeatsTotal[p.id] || 0;
      const wPct = (mv / 600) * 100;
      return {
        id: p.id,
        short: p.short,
        mv,
        diff: mv - (baseSeats[p.id] || 0),
        pct: sim.weightedNational[p.id] || 0,
        showBarLabel: mv > 0 && wPct >= 5.2,
      };
    }),
    leaderMv: leaderMvVal,
    flipCount,
    representedPct,
    provWinItems: provWinList.map((p) => ({
      id: p.id,
      short: p.short,
      count: sim.provinceWinnersCount[p.id] || 0,
    })),
    hcGroups: hcGroupsList,
    centerInfo,
  });

  renderNationalVotesCard();
  renderMilliBakiyeInspector();
  if (typeof renderSimSwingStudioShell === 'function') renderSimSwingStudioShell();
  if (typeof renderSimSeatBattles === 'function') renderSimSeatBattles();
}

function syncJointListSeatViewUI(sim = state.sim) {
  const hasJL = hasJointListSeats(sim);
  const mode = hasJL && state.jointListSeatView === 'merged' ? 'merged' : 'separate';
  document.querySelectorAll('.jl-seat-view-wrap').forEach((wrap) => {
    wrap.classList.toggle('hidden', !hasJL);
  });
  document.querySelectorAll('.jl-seat-view-btn').forEach((btn) => {
    const active = btn.getAttribute('data-jl-seat-view') === mode;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.className = active
      ? 'jl-seat-view-btn px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white transition'
      : 'jl-seat-view-btn px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
  });
}

function renderNationalVotesCard() {
  const sim = state.sim;
  if (!sim) return;
  const barEl = document.getElementById('nationalVoteBar');
  const gridEl = document.getElementById('nationalVoteGrid');
  const totalBadgeEl = document.getElementById('nationalVoteTotalBadge');
  if (!barEl || !gridEl) return;

  const eligibleSet = new Set(sim.eligibleParties);
  const activeParties = getActiveParties();
  const activeIdSet = new Set(activeParties.map((p) => p.id));
  const mergedJLView = typeof isJointListMergedView === 'function' && isJointListMergedView(sim);
  const njlActiveMapAll = sim.njlActivePartnerMap || {};
  const effNatBase = sim.effectiveNationalBase || computeEffectiveNationalBase();
  const effNatSeats = getEffectiveSeatsTotal(sim);
  const voteCardParties = PARTIES.filter((p) => {
    if (activeIdSet.has(p.id)) {
      if (mergedJLView && njlActiveMapAll[p.id] && (effNatSeats[p.id] || 0) <= 0 && (sim.weightedNational[p.id] || 0) <= 1e-6) {
        return false;
      }
      return true;
    }
    return !mergedJLView && (effNatSeats[p.id] || 0) > 0;
  });
  const tableSortBy = state.tableSortBy === 'vote' ? 'vote' : 'seats';
  const sortedItems = voteCardParties.map((p) => {
    const pct = sim.weightedNational[p.id] || 0;
    const seatPct = sim.seatWeightedNational ? (sim.seatWeightedNational[p.id] || 0) : pct;
    const targetPct = sim.normTarget ? (sim.normTarget[p.id] || 0) : (state.targetVotes[p.id] || 0);
    const basePct = effNatBase[p.id] ?? p.base;
    const diffBase = pct - basePct;
    const diffTarget = pct - targetPct;
    const seats = effNatSeats[p.id] || 0;
    const isPassivePartner = !activeIdSet.has(p.id) && seats > 0;
    const belowThreshold = !isPassivePartner && state.thresholdEnabled && p.id !== 'diger' && !eligibleSet.has(p.id);
    return { p, pct, seatPct, targetPct, basePct, diffBase, diffTarget, seats, belowThreshold, isPassivePartner };
  });
  const sortedRaw = typeof sortElectionResultRows === 'function'
    ? sortElectionResultRows(sortedItems, tableSortBy, {
        getId: (x) => x.p.id,
        getSeats: (x) => x.seats,
        getVal: (x) => x.pct,
        isDiger: (x) => uiIsDigerId(x.p.id),
      })
    : sortedItems.sort((a, b) =>
        uiDigerLastCmpById(a.p.id, b.p.id) ||
        (tableSortBy === 'seats'
          ? b.seats - a.seats || b.pct - a.pct
          : b.pct - a.pct || b.seats - a.seats)
      );
  const natJlP2MVotes = typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
  const sorted = typeof orderItemsWithJointListPartners === 'function'
    ? orderItemsWithJointListPartners(sortedRaw, natJlP2MVotes, {
        getId: (x) => x.p.id,
        getSeats: (x) => x.seats,
        getVal: (x) => x.pct,
        isDiger: (x) => uiIsDigerId(x.p.id),
        sortBy: tableSortBy,
      })
    : sortedRaw;

  if (totalBadgeEl) {
    const validM = (sim.totalWeightedVotes || 0) / 1e6;
    const modeNote = sim.isStochastic
      ? (sim.ipfApplied ? 'Stokastik · IPF Açık' : 'Stokastik · IPF Kapalı')
      : (sim.ipfApplied ? 'Deterministik · IPF Açık' : 'Deterministik · IPF Kapalı');
    totalBadgeEl.textContent = `${modeNote} · ~${validM.toFixed(1)}M geçerli oy`;
  }

  syncStackedBarSegments(
    barEl,
    sorted
      .filter((item) => item.pct > 0.05)
      .map(({ p, pct }) => ({
        id: p.id,
        pct,
        color: p.color,
        title: `${p.name}: %${pct.toFixed(2)}`,
        label: pct >= 6.0 ? `${p.short} %${pct.toFixed(1)}` : '',
        className:
          'h-full flex items-center justify-center text-[9.5px] font-black text-white overflow-hidden vote-dist-segment border-r border-white/25',
      }))
  );

  const njlPartnerInfo =
    sim.njlActivePartnerInfo ||
    (typeof getNationalJointListActivePartnerInfo === 'function' ? getNationalJointListActivePartnerInfo() : {});
  animateRankReorder(gridEl, 'nationalVoteGrid', () => {
    gridEl.innerHTML = sorted
      .map(({ p, pct, seatPct, targetPct, basePct, diffBase, diffTarget, seats, belowThreshold }) => {
        const bSign = diffBase > 0.005 ? '+' : '';
        const bCls =
          diffBase > 0.005 ? 'text-emerald-600' : diffBase < -0.005 ? 'text-rose-600' : 'text-slate-400';

        const njlInfo = njlPartnerInfo[p.id];
        const njlMain = njlInfo ? njlInfo.mainPartyId : null;
        const showTargetDelta = Math.abs(diffTarget) >= 0.05;
        const showRegionalActual = !njlInfo && Math.abs(seatPct - pct) >= 0.01;
        const tSign = diffTarget > 0 ? '+' : '';
        const targetLine = njlInfo && PARTY_MAP[njlMain]
          ? `<div class="text-[9.5px] font-bold text-fuchsia-800 truncate" title="${escapeHtml(njlInfo.listName)} · Ana Parti: ${escapeHtml(PARTY_MAP[njlMain].name)}">→ ${escapeHtml(njlInfo.listName)} (${escapeHtml(PARTY_MAP[njlMain].short)})</div>`
          : showRegionalActual
            ? `<div class="text-[9.5px] font-bold text-teal-800 truncate" title="Bölgesel birleştirme sonrası fiili ülke oyu (baraj bu orana göre uygulanır)">Fiili: %${seatPct.toFixed(2)}</div>`
            : showTargetDelta
              ? `<div class="text-[9.5px] font-semibold text-indigo-700 truncate" title="Hedef: %${targetPct.toFixed(2)} (Fark: ${tSign}${diffTarget.toFixed(2)})">Hdf %${targetPct.toFixed(1)} (${tSign}${diffTarget.toFixed(1)})</div>`
              : `<div class="text-[9.5px] text-slate-400 truncate">Baz: %${basePct.toFixed(1)}</div>`;

        const statusPill = (njlMain || !isPartyActive(p.id)) && seats > 0
          ? `<span class="text-[9.5px] font-extrabold text-fuchsia-800">${seats} MV (OL)</span>`
          : belowThreshold
            ? `<span class="text-[9px] font-bold px-1 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200">Baraj Altı</span>`
            : seats > 0
              ? `<span class="text-[9.5px] font-bold text-slate-600">${seats} MV</span>`
              : `<span class="text-[9px] text-slate-400">0 MV</span>`;

        const isFocusedOnMap =
          state.electionView === 'parliament' &&
          (state.mapMode === 'party' || state.mapMode === 'partyDelta') &&
          state.mapPartyId === p.id;
        return `
          <div
            data-rank-id="${escapeHtml(p.id)}"
            data-national-party-card="${p.id}"
            title="${escapeHtml(p.name)} oy dağılımını haritada görmek için tıklayın"
            class="rank-flip-item p-2 rounded-[10px] border cursor-pointer transition hover:border-slate-400 hover:shadow-xs ${
              isFocusedOnMap
                ? 'ring-2 ring-slate-900 border-slate-900 bg-white'
                : belowThreshold
                  ? 'border-rose-200/90 bg-rose-50/25'
                  : 'border-slate-200/90 bg-slate-50/60 hover:bg-white'
            } flex flex-col justify-between gap-0.5">
            <div class="flex items-center justify-between gap-1">
              <span class="inline-flex items-center gap-1 min-w-0">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                <span class="text-[11px] font-extrabold text-slate-900 truncate">${p.short}</span>
              </span>
              ${statusPill}
            </div>
            <div class="flex items-baseline justify-between gap-1 mt-0.5">
              <span class="text-sm font-black text-slate-950">%${pct.toFixed(2)}</span>
              <span class="text-[10px] font-bold ${bCls}" title="2023'e göre fark">${bSign}${diffBase.toFixed(1)}</span>
            </div>
            ${targetLine}
          </div>
        `;
      })
      .join('');
  });
}

function renderMilliBakiyeInspector() {
  const card = document.getElementById('milliBakiyeInspectorCard');
  const sim = state.sim;
  if (sim.seatSystem !== 'milliBakiye') {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');

  document.getElementById('mbAssignedCountBadge').textContent = sim.mbAllAssignments.length;
  document.getElementById('mbDeductedCountBadge').textContent = sim.mbDeductions.length;

  document.querySelectorAll('.mb-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-mb-tab') === state.mbTab;
    btn.className = active
      ? 'mb-tab-btn px-2.5 py-1 rounded-lg font-bold bg-indigo-600 text-white transition'
      : 'mb-tab-btn px-2.5 py-1 rounded-lg font-semibold bg-indigo-50 text-indigo-900 hover:bg-indigo-100 transition';
  });

  // Parti filtre seçeneklerini koru/güncelle
  const sel = document.getElementById('mbPartyFilterSelect');
  const currentVal = state.mbPartyFilter;
  sel.innerHTML =
    '<option value="all">Tüm Partiler</option>' +
    sim.eligibleParties
      .map((pid) => `<option value="${pid}" ${pid === currentVal ? 'selected' : ''}>${escapeHtml(getPartyMeta(pid).short)}</option>`)
      .join('');

  const grid = document.getElementById('mbAssignmentsGrid');
  let itemsHtml = '';

  if (state.mbTab === 'assigned') {
    const filtered =
      state.mbPartyFilter === 'all'
        ? sim.mbAllAssignments
        : sim.mbAllAssignments.filter((a) => a.partyId === state.mbPartyFilter);

    if (filtered.length === 0) {
      itemsHtml = `<div class="text-xs text-slate-500 py-2">Bu filtrede Milli Bakiye ataması bulunmuyor.</div>`;
    } else {
      itemsHtml = filtered
        .map((a) => {
          const p = getPartyMeta(a.partyId);
          const isSelected = a.provId === state.selectedProvinceId;
          const allTag = a.allianceName
            ? `<span class="text-[9.5px] opacity-80">(${escapeHtml(a.allianceName)}${a.usedAllianceSlot ? ' ★' : ''})</span>`
            : '';
          const slotHint = a.allianceName
            ? a.usedAllianceSlot
              ? ' · Kendi İttifak Kontenjanı (Öncelikli)'
              : ' · Genel Boş Havuz'
            : '';
          const prioHint =
            a.provMv === 2
              ? ' · 1. Öncelik (2 MV Bölgesi)'
              : a.provMv === 3
                ? ' · 2. Öncelik (3 MV Bölgesi)'
                : '';
          const prioBadge =
            a.provMv === 2
              ? `<span class="text-[9px] font-extrabold px-1 rounded ${isSelected ? 'bg-emerald-500/30 text-emerald-200' : 'bg-emerald-100 text-emerald-800'}">2MV</span>`
              : a.provMv === 3
                ? `<span class="text-[9px] font-extrabold px-1 rounded ${isSelected ? 'bg-sky-500/30 text-sky-200' : 'bg-sky-100 text-sky-800'}">3MV</span>`
                : '';
          const hasAllProx = a.allianceProximity !== null && a.allianceProximity !== undefined;
          const allProxBadge = hasAllProx
            ? `<span class="font-mono font-bold text-[10px] px-1 rounded ${isSelected ? 'bg-amber-500/30 text-amber-200' : 'bg-amber-100 text-amber-900'}" title="${escapeHtml(a.allianceName)} Kota Yakınlığı (Öncelikli)">İtt %${(a.allianceProximity * 100).toFixed(1)}</span>`
            : '';
          const proxTitle = hasAllProx
            ? `İttifak Artık: ${Math.round(a.allianceRemVote || 0).toLocaleString('tr-TR')} (%${(a.allianceProximity * 100).toFixed(1)}) · Parti Artık: ${Math.round(a.remVote).toLocaleString('tr-TR')} (%${(a.proximity * 100).toFixed(1)}) / İl Kotası: ${Math.round(a.quota).toLocaleString('tr-TR')}`
            : `Artık Oy: ${Math.round(a.remVote).toLocaleString('tr-TR')} / İl Kotası: ${Math.round(a.quota).toLocaleString('tr-TR')} (%${(a.proximity * 100).toFixed(1)})`;
          return `
            <button
              type="button"
              data-mb-prov="${a.provId}" data-mb-region="${a.regionId || ''}"
              class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10.5px] border transition tabular-nums ${
                isSelected
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white hover:bg-indigo-50 text-slate-800 border-slate-200'
              }"
              title="${a.provName} (${a.provMv || ''} MV) · ${p.name}${a.allianceName ? ` (${a.allianceName})` : ''}${prioHint}${slotHint} · ${proxTitle}"
            >
              <span class="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-900" style="background:${p.color}"></span>
              <span class="font-bold">${a.provName}</span>
              ${prioBadge}
              <span class="${isSelected ? 'text-slate-300' : 'text-slate-500'}">${p.short} ${allTag}</span>
              ${allProxBadge}
              <span class="font-mono text-[10px] px-1 rounded ${isSelected ? 'bg-slate-800 text-indigo-300' : 'bg-indigo-50 text-indigo-800'}" title="Parti Kota Yakınlığı">${hasAllProx ? 'P ' : ''}%${(a.proximity * 100).toFixed(1)}</span>
            </button>
          `;
        })
        .join('');
    }
  } else {
    const filtered =
      state.mbPartyFilter === 'all'
        ? sim.mbDeductions
        : sim.mbDeductions.filter((d) => d.partyId === state.mbPartyFilter);

    if (filtered.length === 0) {
      itemsHtml = `<div class="text-xs text-slate-500 py-2">3. Aşama eksiltmesi oluşmadı.</div>`;
    } else {
      itemsHtml = filtered
        .map((d) => {
          const isSelected = d.provId === state.selectedProvinceId;
          const prioHint =
            d.provMv === 3
              ? ' · 1. Eksiltme Önceliği (3 MV Bölgesi)'
              : d.provMv === 2
                ? ' · 2. Eksiltme Önceliği (2 MV Bölgesi)'
                : '';
          const prioBadge =
            d.provMv === 3
              ? `<span class="text-[9px] font-extrabold px-1 rounded ${isSelected ? 'bg-amber-500/30 text-amber-200' : 'bg-amber-100 text-amber-900'}">3MV</span>`
              : d.provMv === 2
                ? `<span class="text-[9px] font-extrabold px-1 rounded ${isSelected ? 'bg-orange-500/30 text-orange-200' : 'bg-orange-100 text-orange-900'}">2MV</span>`
                : '';
          return `
            <button
              type="button"
              data-mb-prov="${d.provId}" data-mb-region="${d.regionId || ''}"
              class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10.5px] border transition tabular-nums ${
                isSelected
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-rose-50/50 hover:bg-rose-50 text-slate-800 border-rose-200'
              }"
              title="${d.provName} (${d.provMv || ''} MV) · ${d.displayName} (${d.prevDirect}→${d.newDirect})${prioHint} · Son Vekil Kota Marjı: ${d.lastSeatMargin.toFixed(3)}"
            >
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${d.displayColor}"></span>
              <span class="font-bold">${d.provName}</span>
              ${prioBadge}
              <span class="${isSelected ? 'text-slate-300' : 'text-slate-600'}">${escapeHtml(d.displayName)} (${d.prevDirect}→${d.newDirect})</span>
              <span class="font-mono text-[10px] px-1 rounded bg-rose-100 text-rose-800">+${d.lastSeatMargin.toFixed(2)}Q</span>
            </button>
          `;
        })
        .join('');
    }
  }

  grid.innerHTML = itemsHtml;
  if (grid.dataset.mbClickBound !== '1') {
    grid.dataset.mbClickBound = '1';
    grid.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-mb-prov]') : null;
      if (!btn) return;
      const pid = Number(btn.getAttribute('data-mb-prov'));
      const rid = btn.getAttribute('data-mb-region') || null;
      if (rid && typeof selectElectoralRegion === 'function') {
        selectElectoralRegion(rid);
      } else {
        selectProvince(pid, null, true);
      }
    });
  }
}

/*************************************************************************
 * 12. HARİTA YAN SONUÇ PANELİ (İL / SEÇİM BÖLGESİ / İLÇE) & ALT KANIT PANELİ
 *************************************************************************/
/** CB bölgesinin geçerli oy sayısı (Hiçbiri/katılmayanlar sonrası); yoksa verilen yedek değer. */
function presValidVotesText(turnout, fallback) {
  const v = turnout && Number.isFinite(Number(turnout.valid)) ? Number(turnout.valid) : Number(fallback) || 0;
  return Math.round(v).toLocaleString('tr-TR');
}

function mvTurnoutInfo(obj) {
  if (!obj || !(obj.electorate > 0) || !Number.isFinite(Number(obj.turnoutNew))) return null;
  return { electorate: obj.electorate, used: (obj.electorate * obj.turnoutNew) / 100, turnout: obj.turnoutNew };
}

function mvRegionTurnoutInfo(distSim, districtIds) {
  let E = 0;
  let U = 0;
  for (const did of districtIds || []) {
    const info = mvTurnoutInfo(distSim?.districtResults?.[did]);
    if (!info) continue;
    E += info.electorate;
    U += info.used;
  }
  return E > 0 ? { electorate: E, used: U, turnout: (U / E) * 100 } : null;
}

/** Yan panelde açık görünümün (Meclis / CB 1. tur / CB 2. tur) katılımını gösterir. */
function appendSidePanelTurnout(el, info, label) {
  if (!el || !info || info.turnout === null || info.turnout === undefined || !Number.isFinite(Number(info.turnout))) {
    if (el) el.classList.toggle('hidden', !el.innerHTML.trim());
    return;
  }
  el.insertAdjacentHTML(
    'beforeend',
    `<span class="px-2 py-0.5 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 font-bold tabular-nums" title="${escapeHtml(`${label} · Oy kullanan / seçmen (yurt içi): ${formatVotesMillions(info.used)} / ${formatVotesMillions(info.electorate)}`)}">
      Katılım: %${Number(info.turnout).toFixed(2)}
    </span>`
  );
  el.classList.remove('hidden');
}

function getSimTableAllianceBlocks(sim) {
  const ctx = typeof getActiveAllianceBlocks === 'function'
    ? getActiveAllianceBlocks()
    : { blocks: [], blockById: {}, hasActiveAlliances: false };
  const njlMap = sim?.njlActivePartnerMap || {};
  const blocks = (ctx.blocks || []).filter((b) => b.isAlliance || !njlMap[b.partyId]);
  return {
    blocks,
    blockById: Object.fromEntries(blocks.map((b) => [b.id, b])),
    hasActiveAlliances: Boolean(ctx.hasActiveAlliances),
  };
}

function syncSimTableEntitySwitchUi(isPres = false) {
  const mode = state.tableEntityMode === 'alliance' ? 'alliance' : 'party';
  ['sidePanelEntitySwitchWrap', 'distTableEntitySwitchWrap', 'provTableEntitySwitchWrap'].forEach((id) => {
    const wrap = document.getElementById(id);
    if (wrap) wrap.classList.toggle('hidden', Boolean(isPres));
  });
  document.querySelectorAll('.sim-table-entity-btn').forEach((btn) => {
    const active = btn.getAttribute('data-sim-table-entity') === mode;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-slate-900', active);
    btn.classList.toggle('shadow-xs', active);
    btn.classList.toggle('text-slate-600', !active);
  });
}

function syncSimTableSortSwitchUi(hide = false) {
  const sortBy = state.tableSortBy === 'vote' ? 'vote' : 'seats';
  const wrap = document.getElementById('sidePanelSortSwitchWrap');
  if (wrap) wrap.classList.toggle('hidden', Boolean(hide));
  document.querySelectorAll('.sim-table-sort-btn').forEach((btn) => {
    const active = btn.getAttribute('data-sim-table-sort') === sortBy;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-slate-900', active);
    btn.classList.toggle('shadow-xs', active);
    btn.classList.toggle('text-slate-600', !active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function renderMapSideResultsPanel() {
  const sim = state.sim;
  if (!sim) return;

  const badgeEl = document.getElementById('sidePanelBadge');
  const titleEl = document.getElementById('sidePanelTitle');
  const metaEl = document.getElementById('sidePanelMeta');
  const backBtn = document.getElementById('sidePanelBackToProvinceBtn');
  const regSelWrap = document.getElementById('sidePanelRegionSelector');
  const regBtnsEl = document.getElementById('sidePanelRegionButtons');
  const statusRowEl = document.getElementById('sidePanelStatusRow');
  const theadEl = document.getElementById('sidePanelTableHead');
  const tbodyEl = document.getElementById('sidePanelTableBody');
  const footerEl = document.getElementById('sidePanelFooter');
  if (!titleEl || !tbodyEl) return;

  if (theadEl && !theadEl.__simSortBound) {
    theadEl.__simSortBound = true;
    theadEl.addEventListener('click', (e) => {
      const th = e.target && e.target.closest ? e.target.closest('th[data-side-sort]') : null;
      if (!th) return;
      const nextSort = th.getAttribute('data-side-sort') === 'seats' ? 'seats' : 'vote';
      if (state.tableSortBy === nextSort) return;
      state.tableSortBy = nextSort;
      renderSummaryCards();
      renderMapSideResultsPanel();
    });
  }

  const rawProvId = state.selectedProvinceId !== null && state.selectedProvinceId !== undefined ? Number(state.selectedProvinceId) : null;
  const res = rawProvId && sim.provinceResults[rawProvId] ? sim.provinceResults[rawProvId] : null;
  const prov = res ? res.province : null;
  const distSim = prov ? (sim.districtDemos?.[prov.id] || null) : null;
  const activePres = state.electionView === 'presidential' ? getActivePresData() : null;
  const isPres = Boolean(activePres && (!prov || activePres.provinceResults?.[prov.id]));
  const presSim = isPres ? activePres : null;
  const isAllianceTbl = !isPres && state.tableEntityMode === 'alliance';
  const sideSortBy = state.tableSortBy === 'vote' ? 'vote' : 'seats';
  syncSimTableEntitySwitchUi(isPres);
  const simBlocks = isAllianceTbl ? getSimTableAllianceBlocks(sim).blocks : null;

  // Geçerli ilçe / bölge seçimlerini doğrula
  const selDistId = prov && state.selectedDistrictId && distSim?.districtResults?.[state.selectedDistrictId]
    ? state.selectedDistrictId
    : null;
  if (state.selectedDistrictId && !selDistId) state.selectedDistrictId = null;
  syncSimTableSortSwitchUi(isPres || Boolean(selDistId));

  const regionsList = res ? (res.regions || null) : null;
  const selRegId = prov && !selDistId && state.selectedRegionId && res?.regionById?.[state.selectedRegionId]
    ? state.selectedRegionId
    : null;
  if (state.selectedRegionId && !selRegId) {
    state.selectedRegionId = null;
  }

  // Bölgesel Bakış: Coğrafi bölge odaklı sonuç ve bölgedeki iller listesi
  const isGeoRegionMode = state.mapLevel === 'region';
  const focusGeoReg = isGeoRegionMode && state.mapRegionFocus && state.mapRegionFocus !== 'all'
    ? state.mapRegionFocus
    : null;
  if (
    focusGeoReg &&
    state.regionSideView &&
    !state.zoomedProvinceId &&
    !selDistId &&
    !selRegId &&
    typeof computeMainMapRegionStats === 'function'
  ) {
    const rStats = computeMainMapRegionStats(sim, presSim, isPres);
    const rSt = rStats?.byId?.[focusGeoReg];
    if (rSt) {
      if (regSelWrap) regSelWrap.classList.add('hidden');
      if (backBtn) {
        backBtn.classList.remove('hidden');
        backBtn.textContent = '← Tüm Bölgeler';
      }
      const shortMap = {
        Marmara: 'MA',
        Ege: 'EG',
        Akdeniz: 'AK',
        'İç Anadolu': 'İA',
        Karadeniz: 'KA',
        'Doğu Anadolu': 'DA',
        'Güneydoğu Anadolu': 'GA',
      };
      badgeEl.textContent = shortMap[focusGeoReg] || 'BG';
      titleEl.textContent = `${focusGeoReg} Bölgesi`;

      const regProvs = PROVINCES
        .filter((p) => (p.region || 'Marmara') === focusGeoReg)
        .slice()
        .sort((a, b) => (b.mv - a.mv) || (b.votes - a.votes));

      if (isPres && presSim) {
        const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
        const top1 = rSt.ranked?.[0];
        const top2 = rSt.ranked?.[1];
        metaEl.textContent = `${rSt.provCount} İl · ~${Math.round(rSt.validVotes || 0).toLocaleString('tr-TR')} geçerli oy · CB ${roundLbl}`;
        statusRowEl.innerHTML = '';
        statusRowEl.classList.add('hidden');
        theadEl.innerHTML = `
          <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
            <th class="py-1 pr-1.5">Aday</th>
            <th class="py-1 px-1 text-right">Ülke</th>
            <th class="py-1 px-1 text-right">Bölge</th>
            <th class="py-1 pl-1 text-right">Fark</th>
          </tr>
        `;
        animateRankReorder(tbodyEl, `side:geoReg:${focusGeoReg}:cb:${presSim.isRunoff ? '2' : '1'}`, () => {
          tbodyEl.innerHTML = (rSt.ranked || [])
            .map((item) => {
              const sign = item.diffNat > 0.005 ? '+' : '';
              const cls = item.diffNat > 0.005 ? 'text-emerald-600' : item.diffNat < -0.005 ? 'text-rose-600' : 'text-slate-400';
              return `
                <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item hover:bg-white/80">
                  <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.cand?.color || '#94a3b8'}"></span>
                    <span class="truncate max-w-[115px]">${escapeHtml(item.cand?.name || item.id)}</span>
                  </td>
                  <td class="py-1 px-1 text-right text-slate-500">%${(item.natVal || 0).toFixed(1)}</td>
                  <td class="py-1 px-1 text-right font-black text-slate-950">%${(item.val || 0).toFixed(2)}</td>
                  <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${(item.diffNat || 0).toFixed(1)}</td>
                </tr>
              `;
            })
            .join('');
        });

        const provBtns = regProvs
          .map((p) => {
            const pr = presSim.provinceResults?.[p.id];
            const wCand = pr?.winnerId ? presSim.candById?.[pr.winnerId] : null;
            const wCol = wCand?.color || '#94a3b8';
            const wVal = pr?.ranked?.[0]?.val;
            return `
              <button
                type="button"
                data-side-reg-prov="${p.id}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 font-bold text-slate-800 text-[10px] transition"
                title="${escapeHtml(p.name)} ilçelerini görmek için tıklayın"
              >
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${wCol}"></span>
                <span>${escapeHtml(p.name)}</span>
                ${wVal !== undefined ? `<span class="text-slate-400 font-semibold">%${wVal.toFixed(0)}</span>` : ''}
              </button>
            `;
          })
          .join('');
        footerEl.innerHTML = `
          <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Bölgedeki İller (${regProvs.length}) — İlçeler için tıklayın</div>
          <div class="flex flex-wrap gap-1">${provBtns}</div>
        `;
        return;
      }

      if (isAllianceTbl && simBlocks && typeof evaluateRegionAllianceBlocks === 'function') {
        const allEv = evaluateRegionAllianceBlocks(rSt.simVotes, rSt.baseVotes, rSt.seats, simBlocks);
        const top1 = uiPickNonDiger(allEv.ranked) || allEv.ranked[0];
        const top2 = allEv.ranked[1];
        const seatLeader = allEv.ranked.filter((x) => x.seats > 0 && !uiIsDigerId(x.id)).sort((a, b) => b.seats - a.seats || b.val - a.val)[0] || null;
        metaEl.textContent = `${rSt.provCount} İl · ${rSt.totalSeats} MV · ~${Math.round(rSt.validVotes || 0).toLocaleString('tr-TR')} geçerli oy`;
        statusRowEl.innerHTML = '';
        statusRowEl.classList.add('hidden');
        const geoAllSorted = typeof sortElectionResultRows === 'function'
          ? sortElectionResultRows(allEv.ranked, sideSortBy, {
              getId: (x) => x.id,
              getSeats: (x) => x.seats || 0,
              getVal: (x) => x.val || 0,
              isDiger: (x) => uiIsDigerId(x.id),
            })
          : allEv.ranked;
        theadEl.innerHTML = `
          <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
            <th class="py-1 pr-1.5">İttifak</th>
            <th class="py-1 px-1 text-right">2023</th>
            <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Bölge${sideSortBy === 'vote' ? ' ↓' : ''}</th>
            <th class="py-1 px-1 text-right">Fark</th>
            <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
          </tr>
        `;
        animateRankReorder(tbodyEl, `side:geoReg:${focusGeoReg}:mv:alliance`, () => {
          tbodyEl.innerHTML = geoAllSorted
            .map((item) => {
              const b = item.block;
              const sign = item.diff > 0.005 ? '+' : '';
              const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
              const memTitle = b.isAlliance ? b.members.map((m) => getPartyMeta(m).short).join(' + ') : '';
              return `
                <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item hover:bg-white/80" ${memTitle ? `title="${escapeHtml(memTitle)}"` : ''}>
                  <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></span>
                    <span class="truncate max-w-[115px]">${escapeHtml(b.short)}</span>
                  </td>
                  <td class="py-1 px-1 text-right text-slate-500">%${(item.base || 0).toFixed(1)}</td>
                  <td class="py-1 px-1 text-right font-bold text-slate-900">%${(item.val || 0).toFixed(2)}</td>
                  <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${(item.diff || 0).toFixed(1)}</td>
                  <td class="py-1 pl-1 text-right whitespace-nowrap">${item.seats > 0 ? `<span class="font-black text-slate-950">${item.seats}</span>` : '<span class="text-slate-300">0</span>'}</td>
                </tr>
              `;
            })
            .join('');
        });

        const provBtns = regProvs
          .map((p) => {
            const pr = sim.provinceResults?.[p.id];
            const pEv = pr ? evaluateRegionAllianceBlocks(pr.simVotes, pr.effBase, null, simBlocks) : null;
            const wCol = pEv?.winner?.block?.color || '#94a3b8';
            return `
              <button
                type="button"
                data-side-reg-prov="${p.id}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 font-bold text-slate-800 text-[10px] transition"
                title="${escapeHtml(p.name)} (${p.mv} MV) — İlçelerini görmek için tıklayın"
              >
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${wCol}"></span>
                <span>${escapeHtml(p.name)}</span>
                <span class="text-slate-400 font-semibold">${p.mv}</span>
              </button>
            `;
          })
          .join('');

        footerEl.innerHTML = `
          <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Bölgedeki İller (${regProvs.length}) — İlçeler için tıklayın</div>
          <div class="flex flex-wrap gap-1">${provBtns}</div>
        `;
        return;
      }

      const top1 = rSt.ranked?.[0];
      const top2 = rSt.ranked?.[1];
      const p1 = top1?.party || getPartyMeta(top1?.id);
      metaEl.textContent = `${rSt.provCount} İl · ${rSt.totalSeats} MV · ~${Math.round(rSt.validVotes || 0).toLocaleString('tr-TR')} geçerli oy`;
      statusRowEl.innerHTML = '';
      statusRowEl.classList.add('hidden');
      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Parti</th>
          <th class="py-1 px-1 text-right">2023</th>
          <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Bölge${sideSortBy === 'vote' ? ' ↓' : ''}</th>
          <th class="py-1 px-1 text-right">Fark</th>
          <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
        </tr>
      `;
      const geoJlP2M = typeof getGeoRegionJointListPartnerToMain === 'function'
        ? getGeoRegionJointListPartnerToMain(sim, regProvs, rSt)
        : {};
      const geoMergedJL = typeof isJointListMergedView === 'function' && isJointListMergedView(sim);
      const geoNjlMap = sim.njlActivePartnerMap || {};
      const geoRankedFiltered = (rSt.ranked || []).filter(
        (item) => !geoMergedJL || (isPartyActive(item.id) && !geoNjlMap[item.id]) || (item.seats || 0) > 0
      );
      const geoRankedSorted = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(geoRankedFiltered, sideSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
          })
        : geoRankedFiltered;
      const geoRankedOrdered = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(geoRankedSorted, geoJlP2M, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
            sortBy: sideSortBy,
          })
        : geoRankedSorted;
      animateRankReorder(tbodyEl, `side:geoReg:${focusGeoReg}:mv:party`, () => {
        tbodyEl.innerHTML = geoRankedOrdered
          .map((item) => {
            const p = item.party || getPartyMeta(item.id);
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item hover:bg-white/80">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span>${escapeHtml(p.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${(item.base || 0).toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-bold text-slate-900">%${(item.val || 0).toFixed(2)}</td>
                <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${(item.diff || 0).toFixed(1)}</td>
                <td class="py-1 pl-1 text-right whitespace-nowrap">${item.seats > 0 ? `<span class="font-black text-slate-950">${item.seats}</span>` : '<span class="text-slate-300">0</span>'}</td>
              </tr>
            `;
          })
          .join('');
      });

      const provBtns = regProvs
        .map((p) => {
          const pr = sim.provinceResults?.[p.id];
          const wp = pr?.winnerId ? getPartyMeta(pr.winnerId) : null;
          const wCol = wp?.color || '#94a3b8';
          return `
            <button
              type="button"
              data-side-reg-prov="${p.id}"
              class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 font-bold text-slate-800 text-[10px] transition"
              title="${escapeHtml(p.name)} (${p.mv} MV) — İlçelerini görmek için tıklayın"
            >
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${wCol}"></span>
              <span>${escapeHtml(p.name)}</span>
              <span class="text-slate-400 font-semibold">${p.mv}</span>
            </button>
          `;
        })
        .join('');

      footerEl.innerHTML = `
        <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Bölgedeki İller (${regProvs.length}) — İlçeler için tıklayın</div>
        <div class="flex flex-wrap gap-1">${provBtns}</div>
      `;
      return;
    }
  }

  // Hiçbir il seçili değilse: Türkiye Geneli sonuçlarını göster
  if (!res || !prov) {
    if (regSelWrap) {
      regSelWrap.classList.add('hidden');
      if (regBtnsEl) regBtnsEl.innerHTML = '';
    }
    if (backBtn) backBtn.classList.add('hidden');
    badgeEl.textContent = 'TR';

    if (isPres && presSim) {
      const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
      const ranked = presSim.nationalRanked || [];
      const top1 = ranked[0];
      const top2 = ranked[1];
      const c1 = top1?.cand || presSim.candById?.[top1?.id];
      titleEl.textContent = 'Türkiye Geneli';
      metaEl.textContent = `81 İl · ~${presValidVotesText(presSim.turnoutSummary, presSim.totalValidVotes)} geçerli oy · CB ${roundLbl}`;
      statusRowEl.innerHTML = '';
      appendSidePanelTurnout(statusRowEl, presSim.turnoutSummary, `CB ${roundLbl}`);

      if (presSim.isRunoff) {
        theadEl.innerHTML = `
          <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
            <th class="py-1 pr-1.5">Aday</th>
            <th class="py-1 px-1 text-right">1. Tur</th>
            <th class="py-1 px-1 text-right">2. Tur</th>
            <th class="py-1 px-1 text-right">Fark</th>
            <th class="py-1 pl-1 text-right">İl</th>
          </tr>
        `;
      } else {
        theadEl.innerHTML = `
          <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
            <th class="py-1 pr-1.5">Aday</th>
            <th class="py-1 px-1 text-right">Oy</th>
            <th class="py-1 px-1 text-right">Oran</th>
            <th class="py-1 pl-1 text-right">İl</th>
          </tr>
        `;
      }

      animateRankReorder(tbodyEl, `side:nat:cb:${presSim.isRunoff ? '2' : '1'}`, () => {
        tbodyEl.innerHTML = ranked
          .map((item) => {
            const c = item.cand || presSim.candById?.[item.id] || { name: item.id, color: '#94a3b8' };
            const isFoc = state.presMapMode === 'candidate' && state.presMapCandId === item.id;
            if (presSim.isRunoff) {
              const r1 = Number(item.r1Pct || 0);
              const gain = Number(item.gain !== undefined ? item.gain : (item.pct || 0) - r1);
              const sign = gain > 0.005 ? '+' : '';
              const cls = gain > 0.005 ? 'text-emerald-600' : gain < -0.005 ? 'text-rose-600' : 'text-slate-400';
              return `
                <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-violet-50' : 'hover:bg-white/80'}">
                  <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
                    <span class="truncate max-w-[115px]">${escapeHtml(c.name)}</span>
                  </td>
                  <td class="py-1 px-1 text-right text-slate-500">%${r1.toFixed(1)}</td>
                  <td class="py-1 px-1 text-right font-black text-slate-950">%${(item.pct || 0).toFixed(2)}</td>
                  <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${gain.toFixed(1)}</td>
                  <td class="py-1 pl-1 text-right font-bold text-slate-700">${item.provinceWins || 0}</td>
                </tr>
              `;
            }
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-violet-50' : 'hover:bg-white/80'}">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(c.name)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">${formatVotesMillions(item.votes || 0)}</td>
                <td class="py-1 px-1 text-right font-black text-slate-950">%${(item.pct || 0).toFixed(2)}</td>
                <td class="py-1 pl-1 text-right font-bold text-slate-700">${item.provinceWins || 0}</td>
              </tr>
            `;
          })
          .join('');
      });

      footerEl.innerHTML = `
        <div class="text-slate-500 leading-snug">
          ${
            presSim.firstRoundWinner
              ? `<strong>1. Turda Seçildi:</strong> ${escapeHtml(presSim.firstRoundWinner.cand.name)} (%${presSim.firstRoundWinner.pct.toFixed(2)}).`
              : presSim.isRunoff && presSim.winner
                ? `<strong>2. Tur Kazananı:</strong> ${escapeHtml(presSim.winner.cand.name)} (%${presSim.winner.pct.toFixed(2)}).`
                : '<strong>2. Tura Kalıyor:</strong> İlk turda hiçbir aday %50+1 oy oranına ulaşamadı.'
          } İl ve ilçe sonuçlarını görmek için haritadan bir ile tıklayın.
        </div>
      `;
      return;
    }

    const isMB = sim.seatSystem === 'milliBakiye';
    const effNatBase = sim.effectiveNationalBase || (typeof computeEffectiveNationalBase === 'function' ? computeEffectiveNationalBase() : {});
    titleEl.textContent = 'Türkiye Geneli';
    metaEl.textContent = `81 İl · 600 MV · ~${Math.round(sim.totalWeightedVotes || 0).toLocaleString('tr-TR')} geçerli oy`;
    let chips = '';

    const effNatSeats = getEffectiveSeatsTotal(sim);
    const { stage3: effNatS3 } = getEffectiveNationalStageSeats(sim);
    if (isAllianceTbl && simBlocks && typeof evaluateRegionAllianceBlocks === 'function') {
      const allEv = evaluateRegionAllianceBlocks(sim.weightedNational, effNatBase, effNatSeats, simBlocks);
      const top1 = uiPickNonDiger(allEv.ranked) || allEv.ranked[0];
      const top2 = allEv.ranked[1];
      const seatLeader = allEv.ranked.filter((x) => x.seats > 0 && !uiIsDigerId(x.id)).sort((a, b) => b.seats - a.seats || b.val - a.val)[0] || null;
      statusRowEl.innerHTML = '';
      const natAllSorted = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(allEv.ranked, sideSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
          })
        : allEv.ranked;
      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">İttifak</th>
          <th class="py-1 px-1 text-right">2023</th>
          <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Sim${sideSortBy === 'vote' ? ' ↓' : ''}</th>
          <th class="py-1 px-1 text-right">Fark</th>
          <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:nat:mv:alliance`, () => {
        tbodyEl.innerHTML = natAllSorted
          .map((item) => {
            const b = item.block;
            const mv = item.seats || 0;
            const s3 = effNatS3 ? b.members.reduce((acc, m) => acc + (effNatS3[m] || 0), 0) : 0;
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const mvHtml =
              mv > 0
                ? isMB && s3 > 0
                  ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${s3}</span>`
                  : `<span class="font-black text-slate-950">${mv}</span>`
                : '<span class="text-slate-300">0</span>';
            const isFoc = state.mapMode === 'alliance' && state.mapAllianceFocusId === item.id;
            const memTitle = b.isAlliance ? b.members.map((m) => getPartyMeta(m).short).join(' + ') : '';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}" ${memTitle ? `title="${escapeHtml(memTitle)}"` : ''}>
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(b.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${(item.base || 0).toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-bold text-slate-900">%${(item.val || 0).toFixed(2)}</td>
                <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${(item.diff || 0).toFixed(1)}</td>
                <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
              </tr>
            `;
          })
          .join('');
      });
      chips = allEv.ranked
        .filter((x) => x.seats > 0 && !uiIsDigerId(x.id))
        .sort((a, b) => b.seats - a.seats || b.val - a.val)
        .map(
          (x) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${x.block.color}"></span>
              ${escapeHtml(x.block.short)}: ${x.seats}
            </span>
          `
        )
        .join('');
    } else {
      const njlMap = sim.njlActivePartnerMap || {};
      const natMergedJL = typeof isJointListMergedView === 'function' && isJointListMergedView(sim);
      const natRankedRaw = PARTIES
        .filter((p) => (isPartyActive(p.id) && !njlMap[p.id]) || (!natMergedJL && (effNatSeats[p.id] || 0) > 0))
        .map((p) => {
          const val = sim.weightedNational[p.id] || 0;
          const base = effNatBase[p.id] || 0;
          return {
            id: p.id,
            party: p,
            val,
            base,
            diff: val - base,
            seats: effNatSeats[p.id] || 0,
          };
        })
        .sort((a, b) => uiDigerLastCmpById(a.id, b.id) || (sideSortBy === 'seats' ? (b.seats - a.seats || b.val - a.val) : (b.val - a.val || b.seats - a.seats)));
      const natSideP2M = typeof getNationalJointListPartnerToMain === 'function' ? getNationalJointListPartnerToMain(sim) : {};
      const natRanked = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(natRankedRaw, natSideP2M, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
            sortBy: sideSortBy,
          })
        : natRankedRaw;
      const top1 = uiPickNonDiger(natRanked) || natRanked[0];
      const top2 = natRanked[1];
      const seatLeader = natRanked.filter((x) => x.seats > 0 && !uiIsDigerId(x.id)).sort((a, b) => b.seats - a.seats || b.val - a.val)[0] || null;
      statusRowEl.innerHTML = '';
      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Parti</th>
          <th class="py-1 px-1 text-right">2023</th>
          <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Sim${sideSortBy === 'vote' ? ' ↓' : ''}</th>
          <th class="py-1 px-1 text-right">Fark</th>
          <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:nat:mv:party`, () => {
        tbodyEl.innerHTML = natRanked
          .map((item) => {
            const p = item.party;
            const mv = item.seats || 0;
            const mbS = effNatS3 ? (effNatS3[item.id] || 0) : 0;
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const mvHtml =
              mv > 0
                ? isMB && mbS > 0
                  ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${mbS}</span>`
                  : `<span class="font-black text-slate-950">${mv}</span>`
                : '<span class="text-slate-300">0</span>';
            const isFoc = (state.mapMode === 'party' || state.mapMode === 'partyDelta') && state.mapPartyId === item.id;
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span>${escapeHtml(p.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-bold text-slate-900">%${item.val.toFixed(2)}</td>
                <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
                <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
              </tr>
            `;
          })
          .join('');
      });
      const natChipsRaw = natRanked
        .filter((x) => x.seats > 0 && !uiIsDigerId(x.id))
        .sort((a, b) => b.seats - a.seats || b.val - a.val);
      const natChipsOrdered = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(natChipsRaw, natSideP2M, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
          })
        : natChipsRaw;
      chips = natChipsOrdered
        .map(
          (x) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${x.party.color}"></span>
              ${escapeHtml(x.party.short)}: ${x.seats}
            </span>
          `
        )
        .join('');
    }

    const natTurnoutInfo = sim.turnoutSummary && sim.turnoutSummary.electorate > 0
      ? {
          electorate: sim.turnoutSummary.electorate,
          used: (sim.turnoutSummary.electorate * sim.turnoutSummary.turnoutNew) / 100,
          turnout: sim.turnoutSummary.turnoutNew,
        }
      : null;
    appendSidePanelTurnout(statusRowEl, natTurnoutInfo, 'Meclis');
    footerEl.innerHTML = `
      <div class="flex flex-wrap gap-1">${chips}</div>
      <div class="text-[10px] text-slate-500 leading-snug">
        Bir ilin veya ilçenin sonuçlarını görmek için haritadan bir ile tıklayın.
      </div>
    `;
    return;
  }

  // Çoklu seçim bölgeli il (İstanbul, Ankara, İzmir, Bursa) için bölge butonlarını çiz
  if (regSelWrap && regBtnsEl) {
    if (regionsList && regionsList.length > 1) {
      regSelWrap.classList.remove('hidden');
      const allActive = !selRegId && !selDistId;
      const buttonsHtml = [
        `<button
          type="button"
          data-select-region=""
          class="px-2 py-1 rounded-lg text-[10.5px] font-bold border transition ${
            allActive
              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
              : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'
          }"
        >İl Geneli (${prov.mv})</button>`,
        ...regionsList.map((r) => {
          const active = selRegId === r.id;
          const distRegMatch = selDistId && DISTRICT_TO_ELECTORAL_REGION?.[selDistId]?.id === r.id;
          return `
            <button
              type="button"
              data-select-region="${escapeHtml(r.id)}"
              class="px-2 py-1 rounded-lg text-[10.5px] font-bold border transition ${
                active
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : distRegMatch
                    ? 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'
              }"
              title="${escapeHtml(r.name)} (${r.mv} MV · ${r.districtIds.length} İlçe) — Tıklayarak ilçelerini haritada vurgulayın"
            >${escapeHtml(r.shortName)} (${r.mv})</button>
          `;
        }),
      ].join('');
      regBtnsEl.innerHTML = buttonsHtml;
    } else {
      regSelWrap.classList.add('hidden');
      regBtnsEl.innerHTML = '';
    }
  }

  // Geri Dön düğmesi (ilçe, seçim bölgesi, coğrafi bölge veya Tüm Türkiye'ye dönüş)
  if (backBtn) {
    backBtn.classList.remove('hidden');
    if (selDistId || selRegId) {
      backBtn.textContent = `← ${prov.name} Geneli`;
    } else if (focusGeoReg) {
      backBtn.textContent = `← ${focusGeoReg}`;
    } else {
      backBtn.textContent = '← Tüm Türkiye';
    }
  }

  // =========================================================================
  // CUMHURBAŞKANLIĞI YAN PANELİ (İL / BÖLGE / İLÇE)
  // =========================================================================
  if (isPres && presSim) {
    const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
    const pProvRes = presSim.provinceResults[prov.id];

    if (selDistId && presSim.districtDemos?.[prov.id]?.districtResults?.[selDistId]) {
      // CB: İLÇE SONUÇLARI
      const dRes = presSim.districtDemos[prov.id].districtResults[selDistId];
      const dist = dRes.district;
      const top1 = dRes.ranked[0];
      const top2 = dRes.ranked[1];
      const c1 = presSim.candById[top1.id];
      const regTag = DISTRICT_TO_ELECTORAL_REGION?.[selDistId];

      badgeEl.textContent = prov.plate;
      titleEl.textContent = `${dist.name} İlçesi`;
      metaEl.textContent = `${prov.name}${regTag ? ` · ${regTag.shortName}` : ''} · ~${presValidVotesText(dRes.turnout, dist.votes)} geçerli oy · CB ${roundLbl}`;
      statusRowEl.innerHTML = '';

      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Aday</th>
          <th class="py-1 px-1 text-right">İl CB</th>
          <th class="py-1 px-1 text-right">İlçe</th>
          <th class="py-1 pl-1 text-right">Fark</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:dist:${selDistId}:cb:${presSim.isRunoff ? '2' : '1'}`, () => {
        tbodyEl.innerHTML = dRes.ranked
          .map((item) => {
            const c = presSim.candById[item.id];
            const sign = item.diffProv > 0.005 ? '+' : '';
            const cls = item.diffProv > 0.005 ? 'text-emerald-600' : item.diffProv < -0.005 ? 'text-rose-600' : 'text-slate-400';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item hover:bg-white/80">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(c.name)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.provVal.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-black text-slate-950">%${item.val.toFixed(2)}</td>
                <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${item.diffProv.toFixed(1)}</td>
              </tr>
            `;
          })
          .join('');
      });

      appendSidePanelTurnout(statusRowEl, dRes.turnout, `CB ${roundLbl}`);
      footerEl.innerHTML = `
        <div class="text-slate-500 leading-snug">
          <strong>İlçe Seçimi:</strong> Şu an yalnızca <strong>${escapeHtml(dist.name)}</strong> sonuçları gösteriliyor. İl geneline dönmek için yukarıdaki düğmeyi kullanın.
        </div>
      `;
      return;
    }

    if (selRegId && pProvRes.regionById?.[selRegId]) {
      // CB: SEÇİM BÖLGESİ SONUÇLARI
      const rRes = pProvRes.regionById[selRegId];
      const top1 = rRes.ranked[0];
      const top2 = rRes.ranked[1];
      const c1 = presSim.candById[top1.id];

      badgeEl.textContent = `${rRes.regionNo}.B`;
      titleEl.textContent = rRes.name;
      metaEl.textContent = `${rRes.districtIds.length} İlçe · ~${presValidVotesText(rRes.turnout, rRes.votes)} geçerli oy · CB ${roundLbl}`;
      statusRowEl.innerHTML = '';

      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Aday</th>
          <th class="py-1 px-1 text-right">İl CB</th>
          <th class="py-1 px-1 text-right">Bölge</th>
          <th class="py-1 pl-1 text-right">Fark</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:reg:${selRegId}:cb:${presSim.isRunoff ? '2' : '1'}`, () => {
        tbodyEl.innerHTML = rRes.ranked
          .map((item) => {
            const c = presSim.candById[item.id];
            const sign = item.diffProv > 0.005 ? '+' : '';
            const cls = item.diffProv > 0.005 ? 'text-emerald-600' : item.diffProv < -0.005 ? 'text-rose-600' : 'text-slate-400';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item hover:bg-white/80">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(c.name)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.provVal.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-black text-slate-950">%${item.val.toFixed(2)}</td>
                <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${item.diffProv.toFixed(1)}</td>
              </tr>
            `;
          })
          .join('');
      });

      appendSidePanelTurnout(statusRowEl, rRes.turnout, `CB ${roundLbl}`);
      footerEl.innerHTML = `
        <div class="text-indigo-900/90 leading-snug">
          Haritada <strong>${escapeHtml(rRes.name)}</strong> ilçeleri (${rRes.districtIds.length} ilçe) vurgulanıyor.
        </div>
      `;
      return;
    }

    // CB: İL GENELİ SONUÇLARI
    const top1 = pProvRes.ranked[0];
    const top2 = pProvRes.ranked[1];
    const c1 = presSim.candById[top1.id];

    badgeEl.textContent = prov.plate;
    titleEl.textContent = `${prov.name} (CB ${roundLbl})`;
    metaEl.textContent = `${prov.region} · ~${presValidVotesText(pProvRes.turnout, prov.votes)} geçerli oy`;
    statusRowEl.innerHTML = '';

    theadEl.innerHTML = `
      <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
        <th class="py-1 pr-1.5">Aday</th>
        <th class="py-1 px-1 text-right">Ülke</th>
        <th class="py-1 px-1 text-right">İl CB</th>
        <th class="py-1 pl-1 text-right">Fark</th>
      </tr>
    `;
    animateRankReorder(tbodyEl, `side:prov:${prov.id}:cb:${presSim.isRunoff ? '2' : '1'}`, () => {
      tbodyEl.innerHTML = pProvRes.ranked
        .map((item) => {
          const c = presSim.candById[item.id];
          const sign = item.diffNat > 0.005 ? '+' : '';
          const cls = item.diffNat > 0.005 ? 'text-emerald-600' : item.diffNat < -0.005 ? 'text-rose-600' : 'text-slate-400';
          const isFoc = state.presMapMode === 'candidate' && state.presMapCandId === item.id;
          return `
            <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-violet-50' : 'hover:bg-white/80'}">
              <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${c.color}"></span>
                <span class="truncate max-w-[115px]">${escapeHtml(c.name)}</span>
              </td>
              <td class="py-1 px-1 text-right text-slate-500">%${item.natVal.toFixed(1)}</td>
              <td class="py-1 px-1 text-right font-black text-slate-950">%${item.val.toFixed(2)}</td>
              <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${item.diffNat.toFixed(1)}</td>
            </tr>
          `;
        })
        .join('');
    });

    appendSidePanelTurnout(statusRowEl, pProvRes.turnout, `CB ${roundLbl}`);
    footerEl.innerHTML = `
      <div class="text-slate-500 leading-snug">
        Bir ilçenin sonucunu görmek için haritadan veya alttaki tablodan o ilçeye tıklayın.
      </div>
    `;
    return;
  }

  // =========================================================================
  // MİLLETVEKİLİ YAN PANELİ (İL / SEÇİM BÖLGESİ / İLÇE)
  // =========================================================================
  const isMB = sim.seatSystem === 'milliBakiye';

  if (selDistId && distSim?.districtResults?.[selDistId]) {
    // MV: İLÇE SONUÇLARI
    const dRes = distSim.districtResults[selDistId];
    const dist = dRes.district;
    const regTag = DISTRICT_TO_ELECTORAL_REGION?.[selDistId];

    badgeEl.textContent = prov.plate;
    titleEl.textContent = `${dist.name} İlçesi`;
    metaEl.textContent = `${prov.name}${regTag ? ` · ${regTag.shortName} (${regTag.mv} MV)` : ''} · ~${presValidVotesText(null, dRes.votes ?? dist.votes)} geçerli oy`;

    if (isAllianceTbl && simBlocks && typeof evaluateRegionAllianceBlocks === 'function') {
      const allEv = evaluateRegionAllianceBlocks(dRes.simVotes, dRes.effBase, null, simBlocks);
      const top1 = allEv.ranked[0];
      const top2 = allEv.ranked[1];
      const b1 = top1?.block;
      const bBase = allEv.baseWinner?.block;
      statusRowEl.innerHTML = allEv.flipped
        ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
             El Değiştirdi: ${escapeHtml(bBase?.short || '—')} → ${escapeHtml(b1?.short || '—')}
           </span>`
        : '';
      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">İttifak</th>
          <th class="py-1 px-1 text-right">Baz</th>
          <th class="py-1 px-1 text-right">Sim</th>
          <th class="py-1 pl-1 text-right">Fark</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:dist:${selDistId}:mv:alliance`, () => {
        tbodyEl.innerHTML = allEv.ranked
          .map((item) => {
            const b = item.block;
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const isFoc = state.mapMode === 'alliance' && state.mapAllianceFocusId === item.id;
            const memTitle = b.isAlliance ? b.members.map((m) => getPartyMeta(m).short).join(' + ') : '';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}" ${memTitle ? `title="${escapeHtml(memTitle)}"` : ''}>
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(b.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-black text-slate-950">%${item.val.toFixed(2)}</td>
                <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
              </tr>
            `;
          })
          .join('');
      });
    } else {
      const top1 = dRes.ranked[0];
      const top2 = dRes.ranked[1];
      const p1 = getPartyMeta(top1?.id);

      statusRowEl.innerHTML = dRes.flipped
        ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
             El Değiştirdi: ${escapeHtml(getPartyMeta(dRes.baseWinnerId).short)} → ${escapeHtml(p1.short)}
           </span>`
        : '';

      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Parti</th>
          <th class="py-1 px-1 text-right">Baz</th>
          <th class="py-1 px-1 text-right">Sim</th>
          <th class="py-1 pl-1 text-right">Fark</th>
        </tr>
      `;

      animateRankReorder(tbodyEl, `side:dist:${selDistId}:mv:party`, () => {
        tbodyEl.innerHTML = dRes.ranked
          .map((item) => {
            const p = getPartyMeta(item.id);
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const isFoc = (state.mapMode === 'party' || state.mapMode === 'partyDelta') && state.mapPartyId === item.id;
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span>${escapeHtml(p.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-black text-slate-950">%${item.val.toFixed(2)}</td>
                <td class="py-1 pl-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
              </tr>
            `;
          })
          .join('');
      });
    }

    appendSidePanelTurnout(statusRowEl, mvTurnoutInfo(dRes), 'Meclis');
    footerEl.innerHTML = `
      <div class="text-slate-500 leading-snug">
        ${
          regTag
            ? `<strong>${escapeHtml(dist.name)}</strong>, <strong>${escapeHtml(regTag.name)}</strong> (${regTag.mv} MV) seçim çevresi içinde yer alır.`
            : `<strong>${escapeHtml(dist.name)}</strong> ilçe sonuçları (il sonucuna IPF ile uyumlu).`
        }
      </div>
    `;
    return;
  }

  if (selRegId && res.regionById?.[selRegId]) {
    // MV: SEÇİM BÖLGESİ SONUÇLARI
    const rRes = res.regionById[selRegId];
    badgeEl.textContent = `${rRes.regionNo}.B`;
    titleEl.textContent = rRes.name;
    metaEl.textContent = `${rRes.mv} Milletvekili · ${rRes.districtIds.length} İlçe · ~${Math.round(rRes.votes).toLocaleString('tr-TR')} geçerli oy`;

    const effRSeats = getEffectiveUnitSeats(rRes);
    const { stage3Seats: effRS3 } = getEffectiveUnitStageSeats(rRes);
    let chips = '';
    if (isAllianceTbl && simBlocks && typeof evaluateRegionAllianceBlocks === 'function') {
      const allEv = evaluateRegionAllianceBlocks(rRes.simVotes, rRes.effBase, effRSeats, simBlocks);
      const top1 = allEv.ranked[0];
      const top2 = allEv.ranked[1];
      const b1 = top1?.block;
      const bBase = allEv.baseWinner?.block;
      statusRowEl.innerHTML = allEv.flipped
        ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
             El Değiştirdi: ${escapeHtml(bBase?.short || '—')} → ${escapeHtml(b1?.short || '—')}
           </span>`
        : '';
      const regAllSorted = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(allEv.ranked, sideSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => x.seats || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
          })
        : allEv.ranked;
      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">İttifak</th>
          <th class="py-1 px-1 text-right">Baz</th>
          <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Bölge${sideSortBy === 'vote' ? ' ↓' : ''}</th>
          <th class="py-1 px-1 text-right">Fark</th>
          <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
        </tr>
      `;
      animateRankReorder(tbodyEl, `side:reg:${selRegId}:mv:alliance`, () => {
        tbodyEl.innerHTML = regAllSorted
          .map((item) => {
            const b = item.block;
            const mv = item.seats || 0;
            const s3 = rRes.stage3Seats ? b.members.reduce((acc, m) => acc + (effRS3[m] || 0), 0) : 0;
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const mvHtml =
              mv > 0
                ? isMB && s3 > 0
                  ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${s3}</span>`
                  : `<span class="font-black text-slate-950">${mv}</span>`
                : '<span class="text-slate-300">0</span>';
            const isFoc = state.mapMode === 'alliance' && state.mapAllianceFocusId === item.id;
            const memTitle = b.isAlliance ? b.members.map((m) => getPartyMeta(m).short).join(' + ') : '';
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}" ${memTitle ? `title="${escapeHtml(memTitle)}"` : ''}>
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></span>
                  <span class="truncate max-w-[115px]">${escapeHtml(b.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-bold text-slate-900">%${item.val.toFixed(2)}</td>
                <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
                <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
              </tr>
            `;
          })
          .join('');
      });
      chips = allEv.ranked
        .filter((x) => x.seats > 0)
        .sort((a, b) => b.seats - a.seats || b.val - a.val)
        .map(
          (x) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${x.block.color}"></span>
              ${escapeHtml(x.block.short)}: ${x.seats}
            </span>
          `
        )
        .join('');
    } else {
      const top1 = rRes.ranked[0];
      const top2 = rRes.ranked[1];
      const p1 = getPartyMeta(top1?.id);

      statusRowEl.innerHTML = rRes.flipped
        ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
             El Değiştirdi: ${escapeHtml(getPartyMeta(rRes.baseWinnerId).short)} → ${escapeHtml(p1.short)}
           </span>`
        : '';

      theadEl.innerHTML = `
        <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
          <th class="py-1 pr-1.5">Parti</th>
          <th class="py-1 px-1 text-right">Baz</th>
          <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Bölge${sideSortBy === 'vote' ? ' ↓' : ''}</th>
          <th class="py-1 px-1 text-right">Fark</th>
          <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
        </tr>
      `;

      const regJlP2M = typeof getUnitJointListPartnerToMain === 'function' ? getUnitJointListPartnerToMain(rRes, sim) : {};
      const regMergedJL = typeof isJointListMergedView === 'function' && isJointListMergedView(sim);
      const regRankedFiltered = (rRes.ranked || []).filter(
        (item) => !regMergedJL || isPartyActive(item.id) || (effRSeats[item.id] || 0) > 0
      );
      const regRankedSorted = typeof sortElectionResultRows === 'function'
        ? sortElectionResultRows(regRankedFiltered, sideSortBy, {
            getId: (x) => x.id,
            getSeats: (x) => effRSeats[x.id] || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
          })
        : regRankedFiltered;
      const regRankedOrdered = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(regRankedSorted, regJlP2M, {
            getId: (x) => x.id,
            getSeats: (x) => effRSeats[x.id] || 0,
            getVal: (x) => x.val || 0,
            isDiger: (x) => uiIsDigerId(x.id),
            sortBy: sideSortBy,
          })
        : regRankedSorted;
      animateRankReorder(tbodyEl, `side:reg:${selRegId}:mv:party`, () => {
        tbodyEl.innerHTML = regRankedOrdered
          .map((item) => {
            const p = getPartyMeta(item.id);
            const mv = effRSeats[item.id] || 0;
            const s3 = rRes.stage3Seats ? (effRS3[item.id] || 0) : 0;
            const sign = item.diff > 0.005 ? '+' : '';
            const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
            const mvHtml =
              mv > 0
                ? isMB && s3 > 0
                  ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${s3}</span>`
                  : `<span class="font-black text-slate-950">${mv}</span>`
                : '<span class="text-slate-300">0</span>';
            const isFoc = (state.mapMode === 'party' || state.mapMode === 'partyDelta') && state.mapPartyId === item.id;
            return `
              <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}">
                <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                  <span>${escapeHtml(p.short)}</span>
                </td>
                <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
                <td class="py-1 px-1 text-right font-bold text-slate-900">%${item.val.toFixed(2)}</td>
                <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
                <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
              </tr>
            `;
          })
          .join('');
      });

      const regChipsRaw = PARTIES.filter((p) => !uiIsDigerId(p.id) && (effRSeats[p.id] || 0) > 0)
        .sort((a, b) => (effRSeats[b.id] || 0) - (effRSeats[a.id] || 0));
      const regChipsOrdered = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(regChipsRaw, regJlP2M, {
            getId: (p) => p.id,
            getSeats: (p) => effRSeats[p.id] || 0,
            getVal: (p) => rRes.simVotes?.[p.id] || 0,
            isDiger: (p) => uiIsDigerId(p.id),
          })
        : regChipsRaw;
      chips = regChipsOrdered
        .map(
          (p) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
              <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
              ${p.short}: ${effRSeats[p.id]}
            </span>
          `
        )
        .join('');
    }

    const jlFootNote = rRes.jointListDetails && rRes.jointListDetails.length > 0
      ? `<div class="text-[10px] font-semibold text-fuchsia-900 bg-fuchsia-50 border border-fuchsia-200 rounded px-2 py-1">
           Ortak Liste aktif: ${rRes.jointListDetails.map((d) => `${escapeHtml(d.listName)} (${d.wonTotal} MV)`).join(', ')}. Liste sırası için aşağıdaki kanıt kutusuna bakın.
         </div>`
      : '';
    const rbmFootNote = rRes.regionalBaseMergeDetails && rRes.regionalBaseMergeDetails.length > 0
      ? `<div class="text-[10px] font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded px-2 py-1">
           Bölgesel Taban Birleştirme: ${rRes.regionalBaseMergeDetails
             .map((d) => `${escapeHtml(d.listName)} → ${escapeHtml(getPartyMeta(d.mainPartyId).short)} (${d.wonTotal} MV)`)
             .join(', ')}.
         </div>`
      : '';

    appendSidePanelTurnout(statusRowEl, mvRegionTurnoutInfo(distSim, rRes.districtIds), 'Meclis');
    footerEl.innerHTML = `
      <div class="flex flex-wrap gap-1">${chips}</div>
      ${jlFootNote}
      ${rbmFootNote}
      <div class="text-[10px] text-indigo-900/80">
        Bölge oyları kapsadığı <strong>${rRes.districtIds.length} ilçenin</strong> sonuçlarından belirlendi ve haritada vurgulandı.
      </div>
    `;
    return;
  }

  // MV: İL GENELİ SONUÇLARI
  badgeEl.textContent = prov.plate;
  titleEl.textContent = prov.name;
  metaEl.textContent = `${prov.mv} MV${regionsList ? ` (${regionsList.length} Bölge)` : ''} · ${prov.region} · ~${presValidVotesText(null, res.votes ?? prov.votes)} geçerli oy`;

  const effProvSeats = getEffectiveUnitSeats(res);
  const { stage3Seats: effProvS3 } = getEffectiveUnitStageSeats(res);
  let chips = '';
  if (isAllianceTbl && simBlocks && typeof evaluateRegionAllianceBlocks === 'function') {
    const allEv = evaluateRegionAllianceBlocks(res.simVotes, res.effBase, effProvSeats, simBlocks);
    const top1 = allEv.ranked[0];
    const top2 = allEv.ranked[1];
    const b1 = top1?.block;
    const bBase = allEv.baseWinner?.block;
    statusRowEl.innerHTML = allEv.flipped
      ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
           El Değiştirdi: ${escapeHtml(bBase?.short || '—')} → ${escapeHtml(b1?.short || '—')}
         </span>`
      : '';
    const provAllSorted = typeof sortElectionResultRows === 'function'
      ? sortElectionResultRows(allEv.ranked, sideSortBy, {
          getId: (x) => x.id,
          getSeats: (x) => x.seats || 0,
          getVal: (x) => x.val || 0,
          isDiger: (x) => uiIsDigerId(x.id),
        })
      : allEv.ranked;
    theadEl.innerHTML = `
      <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
        <th class="py-1 pr-1.5">İttifak</th>
        <th class="py-1 px-1 text-right">2023</th>
        <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Sim${sideSortBy === 'vote' ? ' ↓' : ''}</th>
        <th class="py-1 px-1 text-right">Fark</th>
        <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
      </tr>
    `;
    animateRankReorder(tbodyEl, `side:prov:${prov.id}:mv:alliance`, () => {
      tbodyEl.innerHTML = provAllSorted
        .map((item) => {
          const b = item.block;
          const mv = item.seats || 0;
          const s3 = res.stage3Seats ? b.members.reduce((acc, m) => acc + (effProvS3[m] || 0), 0) : 0;
          const sign = item.diff > 0.005 ? '+' : '';
          const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
          const mvHtml =
            mv > 0
              ? isMB && s3 > 0
                ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${s3}</span>`
                : `<span class="font-black text-slate-950">${mv}</span>`
              : '<span class="text-slate-300">0</span>';
          const isFoc = state.mapMode === 'alliance' && state.mapAllianceFocusId === item.id;
          const memTitle = b.isAlliance ? b.members.map((m) => getPartyMeta(m).short).join(' + ') : '';
          return `
            <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}" ${memTitle ? `title="${escapeHtml(memTitle)}"` : ''}>
              <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></span>
                <span class="truncate max-w-[115px]">${escapeHtml(b.short)}</span>
              </td>
              <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
              <td class="py-1 px-1 text-right font-bold text-slate-900">%${item.val.toFixed(2)}</td>
              <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
              <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
            </tr>
          `;
        })
        .join('');
    });
    chips = allEv.ranked
      .filter((x) => x.seats > 0 && !uiIsDigerId(x.id))
      .sort((a, b) => b.seats - a.seats || b.val - a.val)
      .map(
        (x) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${x.block.color}"></span>
            ${escapeHtml(x.block.short)}: ${x.seats}
          </span>
        `
      )
      .join('');
  } else {
    const top1 = res.ranked[0];
    const top2 = res.ranked[1];
    const p1 = getPartyMeta(top1?.id);

    statusRowEl.innerHTML = res.flipped
      ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
           El Değiştirdi: ${escapeHtml(getPartyMeta(res.baseWinnerId).short)} → ${escapeHtml(p1.short)}
         </span>`
      : '';

    theadEl.innerHTML = `
      <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
        <th class="py-1 pr-1.5">Parti</th>
        <th class="py-1 px-1 text-right">2023</th>
        <th data-side-sort="vote" class="py-1 px-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'vote' ? 'text-slate-900' : ''}">Sim${sideSortBy === 'vote' ? ' ↓' : ''}</th>
        <th class="py-1 px-1 text-right">Fark</th>
        <th data-side-sort="seats" class="py-1 pl-1 text-right cursor-pointer select-none hover:text-slate-900 ${sideSortBy === 'seats' ? 'text-slate-900' : ''}">MV${sideSortBy === 'seats' ? ' ↓' : ''}</th>
      </tr>
    `;

    const provJlP2M = typeof getUnitJointListPartnerToMain === 'function' ? getUnitJointListPartnerToMain(res, sim) : {};
    const provMergedJL = typeof isJointListMergedView === 'function' && isJointListMergedView(sim);
    const provRankedFiltered = (res.ranked || []).filter(
      (item) => !provMergedJL || isPartyActive(item.id) || (effProvSeats[item.id] || 0) > 0
    );
    const provRankedSorted = typeof sortElectionResultRows === 'function'
      ? sortElectionResultRows(provRankedFiltered, sideSortBy, {
          getId: (x) => x.id,
          getSeats: (x) => effProvSeats[x.id] || 0,
          getVal: (x) => x.val || 0,
          isDiger: (x) => uiIsDigerId(x.id),
        })
      : provRankedFiltered;
    const provRankedOrdered = typeof orderItemsWithJointListPartners === 'function'
      ? orderItemsWithJointListPartners(provRankedSorted, provJlP2M, {
          getId: (x) => x.id,
          getSeats: (x) => effProvSeats[x.id] || 0,
          getVal: (x) => x.val || 0,
          isDiger: (x) => uiIsDigerId(x.id),
          sortBy: sideSortBy,
        })
      : provRankedSorted;
    animateRankReorder(tbodyEl, `side:prov:${prov.id}:mv:party`, () => {
      tbodyEl.innerHTML = provRankedOrdered
        .map((item) => {
          const p = getPartyMeta(item.id);
          const mv = effProvSeats[item.id] || 0;
          const s3 = res.stage3Seats ? (effProvS3[item.id] || 0) : 0;
          const sign = item.diff > 0.005 ? '+' : '';
          const cls = item.diff > 0.005 ? 'text-emerald-600' : item.diff < -0.005 ? 'text-rose-600' : 'text-slate-400';
          const mvHtml =
            mv > 0
              ? isMB && s3 > 0
                ? `<span class="font-black text-slate-950">${mv}</span><span class="text-[9px] text-indigo-700 font-bold ml-0.5">+${s3}</span>`
                : `<span class="font-black text-slate-950">${mv}</span>`
              : '<span class="text-slate-300">0</span>';
          const isFoc = (state.mapMode === 'party' || state.mapMode === 'partyDelta') && state.mapPartyId === item.id;
          return `
            <tr data-rank-id="${escapeHtml(item.id)}" class="rank-flip-item ${isFoc ? 'bg-indigo-50/80' : 'hover:bg-white/80'}">
              <td class="py-1 pr-1.5 font-bold text-slate-800 flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${p.color}"></span>
                <span>${escapeHtml(p.short)}</span>
              </td>
              <td class="py-1 px-1 text-right text-slate-500">%${item.base.toFixed(1)}</td>
              <td class="py-1 px-1 text-right font-bold text-slate-900">%${item.val.toFixed(2)}</td>
              <td class="py-1 px-1 text-right font-semibold ${cls}">${sign}${item.diff.toFixed(1)}</td>
              <td class="py-1 pl-1 text-right whitespace-nowrap">${mvHtml}</td>
            </tr>
          `;
        })
        .join('');
    });

    const provChipsRaw = PARTIES.filter((p) => !uiIsDigerId(p.id) && (effProvSeats[p.id] || 0) > 0)
      .sort((a, b) => (effProvSeats[b.id] || 0) - (effProvSeats[a.id] || 0));
    const provChipsOrdered = typeof orderItemsWithJointListPartners === 'function'
      ? orderItemsWithJointListPartners(provChipsRaw, provJlP2M, {
          getId: (p) => p.id,
          getSeats: (p) => effProvSeats[p.id] || 0,
          getVal: (p) => res.simVotes?.[p.id] || 0,
          isDiger: (p) => uiIsDigerId(p.id),
        })
      : provChipsRaw;
    chips = provChipsOrdered
      .map(
        (p) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
            ${p.short}: ${effProvSeats[p.id]}
          </span>
        `
      )
      .join('');
  }

  const jlProvNote = res.jointListDetails && res.jointListDetails.length > 0
    ? `<div class="text-[10px] font-semibold text-fuchsia-900 bg-fuchsia-50 border border-fuchsia-200 rounded px-2 py-1">
         Ortak Liste aktif: ${res.jointListDetails.map((d) => `${escapeHtml(d.listName)}${res.regions ? ` (${escapeHtml(d.unitName)})` : ''}: ${d.wonTotal} MV`).join(', ')}.
       </div>`
    : '';
  const rbmProvNote = res.regionalBaseMergeDetails && res.regionalBaseMergeDetails.length > 0
    ? `<div class="text-[10px] font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded px-2 py-1">
         Bölgesel Taban Birleştirme: ${res.regionalBaseMergeDetails
           .map((d) => `${escapeHtml(d.listName)}${res.regions ? ` (${escapeHtml(d.unitName)})` : ''} → ${escapeHtml(getPartyMeta(d.mainPartyId).short)}: ${d.wonTotal} MV`)
           .join(', ')}.
       </div>`
    : '';

  appendSidePanelTurnout(statusRowEl, mvTurnoutInfo(res), 'Meclis');
  footerEl.innerHTML = `
    <div class="flex flex-wrap gap-1">${chips}</div>
    ${jlProvNote}
    ${rbmProvNote}
    <div class="text-[10px] text-slate-500 leading-snug">
      ${
        regionsList
          ? `Vekiller <strong>${regionsList.length} gerçek seçim bölgesi</strong> üzerinden ayrı ayrı hesaplanıp toplandı. Detay için yukarıdan bölge veya haritadan ilçe seçin.`
          : 'İlçe sonuçlarını görmek için haritada bir ilçeye tıklayın.'
      }
    </div>
  `;
}

function renderProvinceDetail() {
  updateTurnoutUI();
  renderMapSideResultsPanel();

  const sim = state.sim;
  if (!sim) return;
  const rawProvId = state.selectedProvinceId !== null && state.selectedProvinceId !== undefined ? Number(state.selectedProvinceId) : null;
  const res = rawProvId && sim.provinceResults[rawProvId] ? sim.provinceResults[rawProvId] : null;
  const prov = res ? res.province : null;
  const selReg = res && state.selectedRegionId && res.regionById?.[state.selectedRegionId]
    ? res.regionById[state.selectedRegionId]
    : null;

  if (!res || !prov) {
    const plateEl = document.getElementById('detailPlateBadge');
    const titleEl = document.getElementById('detailProvinceTitle');
    const metaEl = document.getElementById('detailProvinceMeta');
    const badgeEl = document.getElementById('detailChangeBadge');
    const proofEl = document.getElementById('detailProofSteps');
    const isPresNat = state.electionView === 'presidential' && Boolean(getActivePresData());
    if (isPresNat) {
      const presSim = getActivePresData();
      const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
      const top1 = presSim.nationalRanked?.[0];
      const top2 = presSim.nationalRanked?.[1];
      const c1 = top1?.cand || presSim.candById?.[top1?.id];
      const gapTxt = top2 ? ` (+${((top1?.pct || 0) - (top2?.pct || 0)).toFixed(2)} puan)` : '';
      if (plateEl) plateEl.textContent = 'TR';
      if (titleEl) titleEl.textContent = `Türkiye Geneli · CB (${roundLbl}) Hesaplama Özeti`;
      if (metaEl) metaEl.textContent = `81 İl · ~${presValidVotesText(presSim.turnoutSummary, presSim.totalValidVotes)} geçerli oy · İl bazlı hesaplama kanıtı için haritadan bir ile tıklayın`;
      if (badgeEl) {
        badgeEl.innerHTML = `<span class="px-2.5 py-1 rounded-lg bg-violet-50 text-violet-900 border border-violet-200/90">1. Aday: ${escapeHtml(c1?.name || '—')}${gapTxt}</span>`;
      }
      if (proofEl) {
        proofEl.innerHTML = `
          <div class="md:col-span-2 p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 text-slate-600">
            <strong class="text-slate-900">Türkiye Geneli Görünümü:</strong> 81 ilin sandık ve katılım sonuçları ağırlıklı olarak birleştirildi. Bir ilin oy geçişini, aday destek dağılımını ve ilçe detaylarını görmek için haritadan veya alttaki 81 il tablosundan bir ile tıklayın.
          </div>
        `;
      }
    } else {
      const natKeys = Object.keys(sim.weightedNational || {});
      const nonDigerNatKeys = natKeys.filter((pid) => !uiIsDigerId(pid));
      const top1Id = (nonDigerNatKeys.length > 0 ? nonDigerNatKeys : natKeys)
        .sort((a, b) => (sim.weightedNational[b] || 0) - (sim.weightedNational[a] || 0))[0];
      const top1P = getPartyMeta(top1Id);
      if (plateEl) plateEl.textContent = 'TR';
      if (titleEl) titleEl.textContent = 'Türkiye Geneli · Oy Geçişi & Vekil Hesabı Özeti';
      if (metaEl) metaEl.textContent = `81 İl · 600 Milletvekili · ~${Math.round(sim.totalWeightedVotes || 0).toLocaleString('tr-TR')} geçerli oy · İl kanıtı için haritadan bir ile tıklayın`;
      if (badgeEl) {
        badgeEl.innerHTML = `<span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200/90">1. Parti: ${escapeHtml(top1P?.short || '—')} (%${(sim.weightedNational?.[top1Id] || 0).toFixed(2)})</span>`;
      }
      if (proofEl) {
        proofEl.innerHTML = `
          <div class="md:col-span-2 p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 text-slate-600">
            <strong class="text-slate-900">Türkiye Geneli Görünümü:</strong> 87 seçim çevresinin D'Hondt / Milli Bakiye hesapları ve 81 ilin oy geçişleri birleştirildi. İl bazlı adım adım oy geçişi ve vekil kanıtını incelemek için haritadan veya alttaki 81 il tablosundan bir ile tıklayın.
          </div>
        `;
      }
    }
    return;
  }

  if (state.electionView === 'presidential' && getActivePresData()?.provinceResults?.[prov.id]) {
    const presSim = getActivePresData();
    const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
    const pRes = presSim.provinceResults[prov.id];
    const top1 = pRes.ranked[0];
    const top2 = pRes.ranked[1];
    const c1 = presSim.candById[top1.id];
    const c2 = top2 ? presSim.candById[top2.id] : null;

    document.getElementById('detailPlateBadge').textContent = selReg ? `${selReg.regionNo}.B` : prov.plate;
    document.getElementById('detailProvinceTitle').textContent = `${selReg ? selReg.name : prov.name} · CB (${roundLbl}) Hesaplama Kanıtı`;
    document.getElementById('detailProvinceMeta').textContent =
      `${prov.region} · ~${presValidVotesText((selReg ? pRes.regionById?.[selReg.id] : pRes)?.turnout || pRes.turnout, prov.votes)} geçerli oy · 1. ${c1.name} (%${top1.val.toFixed(2)})`;

    const gapTxt = c2 ? ` (+${(top1.val - top2.val).toFixed(2)} puan)` : '';
    document.getElementById('detailChangeBadge').innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-violet-50 text-violet-900 border border-violet-200/90">
        1. Aday: ${escapeHtml(c1.name)}${gapTxt}
      </span>
    `;

    renderPresidentialProvinceProof(pRes, presSim);
    return;
  }

  const activeTarget = selReg || res;
  document.getElementById('detailPlateBadge').textContent = selReg ? `${selReg.regionNo}.B` : prov.plate;
  document.getElementById('detailProvinceTitle').textContent = `${selReg ? selReg.name : prov.name} · Oy Geçişi & Vekil Hesabı Kanıtı`;
  document.getElementById('detailProvinceMeta').textContent = selReg
    ? `${prov.name} · ${selReg.mv} Milletvekili · ${selReg.districtIds.length} İlçe · ~${Math.round(selReg.votes).toLocaleString('tr-TR')} geçerli oy`
    : `${prov.region} · ${prov.mv} Milletvekili${res.regions ? ` (${res.regions.length} Seçim Bölgesi)` : ''} · ~${presValidVotesText(null, res.votes ?? prov.votes)} geçerli oy`;

  const changeBadge = document.getElementById('detailChangeBadge');
  if (activeTarget.flipped) {
    changeBadge.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/90">
        El Değiştirdi: ${escapeHtml(getPartyMeta(activeTarget.baseWinnerId).short)} → ${escapeHtml(getPartyMeta(activeTarget.winnerId).short)}
      </span>
    `;
  } else {
    changeBadge.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200/90">
        1. Parti: ${escapeHtml(getPartyMeta(activeTarget.winnerId).short)}
      </span>
    `;
  }

  renderProvinceProof(res, selReg);
}

function renderPresidentialProvinceProof(pRes, presSim) {
  const proofEl = document.getElementById('detailProofSteps');
  if (!proofEl) return;
  const prov = pRes.province;
  const top1 = pRes.ranked[0];
  const top2 = pRes.ranked[1];
  const c1 = presSim.candById[top1.id];
  const c2 = top2 ? presSim.candById[top2.id] : null;

  if (presSim.isRunoff) {
    const fA = presSim.finalistA;
    const fB = presSim.finalistB;
    const trRows = (pRes.runoffTransfers || [])
      .map(
        (t) => `
          <li class="py-1.5 border-b border-slate-200/80 last:border-0 flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
            <span class="inline-flex items-center gap-1.5 font-bold text-slate-900 min-w-0">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${t.cand.color}"></span>
              <span class="truncate">${escapeHtml(t.cand.name)}</span>
              <span class="text-slate-400 font-semibold">(${t.isNonPart ? formatVotesMillions(t.r1Votes) : `%${(t.r1Val || 0).toFixed(1)}`})</span>
            </span>
            <span class="text-slate-600 shrink-0 font-mono text-[10px]" title="A / B / Hiçbiri yüzdeleri → finalistlere giden oy">
              ${t.shareA.toFixed(0)}/${t.shareB.toFixed(0)}/${t.shareNone.toFixed(0)}% → +${formatVotesMillions(t.ptsToA)} / +${formatVotesMillions(t.ptsToB)}
            </span>
          </li>
        `
      )
      .join('');

    proofEl.innerHTML = `
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-indigo-500"></span>2. Tur İl Hesabı (Oy Sayısı)</span>
          <span class="text-[10px] font-semibold bg-white px-1.5 py-0.5 rounded-md border border-slate-200/90 text-slate-700">Aday → Finalist</span>
        </div>
        <p class="text-[11px] text-slate-600 leading-snug tabular-nums">
          <strong>${prov.name}</strong> ilinde 2. turda <strong>${escapeHtml(c1.name)}</strong> (%${top1.val.toFixed(2)}), <strong>${escapeHtml(c2.name)}</strong> (%${top2.val.toFixed(2)}) önünde <strong>+${(top1.val - top2.val).toFixed(2)} puan</strong> farkla önde.
        </p>
      </div>
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 text-[11px] flex items-center justify-between">
          <span>Bu İldeki 1. Tur Oylarının Aktarımı</span>
          <span class="text-[9.5px] font-normal text-slate-500">${escapeHtml(fA.cand.name)} / ${escapeHtml(fB.cand.name)}</span>
        </div>
        <ul>${trRows}</ul>
      </div>
    `;
    return;
  }

  const partyRowsHtml = (pRes.partyProofs || [])
    .filter((pp) => pp.locVote > 0.05)
    .sort((a, b) => uiDigerLastCmpById(a.partyId, b.partyId) || b.locVote - a.locVote)
    .map((pp) => {
      const p = getPartyMeta(pp.partyId);
      const homeC = presSim.candById[pp.homeCandId];
      const sharesHtml = presSim.candidates
        .concat([PRES_NONE_PSEUDO])
        .filter((c) => (pp.finalShares[c.id] || 0) >= 0.05)
        .sort((a, b) => (pp.finalShares[b.id] || 0) - (pp.finalShares[a.id] || 0))
        .map(
          (c) => `
            <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border ${
              c.id === pp.homeCandId ? 'border-violet-300 font-bold text-violet-950' : 'border-slate-200 text-slate-700'
            } text-[10px]">
              <span class="w-1.5 h-1.5 rounded-full" style="background:${c.color}"></span>
              ${escapeHtml(c.name)}: <strong>%${(pp.finalShares[c.id] || 0).toFixed(1)}</strong>
            </span>
          `
        )
        .join('');

      const floorTag = pp.floorTriggered
        ? `<span class="px-1 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-bold" title="Kendi adayına kalan pay minimum %10 tabanının (%${pp.minHome.toFixed(1)}) altına düştüğü için sabitlendi">Taban %${pp.minHome.toFixed(1)}</span>`
        : '';
      const asnTag =
        pp.assignType === 'direct'
          ? `<span class="text-[9.5px] font-bold text-violet-800">Direkt</span>`
          : `<span class="text-[9.5px] font-semibold text-amber-800">Dolaylı${pp.viaAlliance ? ' (İttifak)' : ''}</span>`;

      return `
        <li class="py-1.5 border-b border-slate-200/80 last:border-0 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-1.5 text-[10.5px]">
            <span class="inline-flex items-center gap-1 font-bold text-slate-900">
              <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
              ${p.short} (%${pp.locVote.toFixed(1)})
              <span class="font-mono text-[9.5px] text-slate-500">k=${pp.ratio.toFixed(2)}</span>
            </span>
            <div class="flex items-center gap-1">
              ${floorTag}
              ${asnTag}
              <span class="text-[9.5px] text-slate-500">→ ${escapeHtml(homeC?.name || '')}</span>
            </div>
          </div>
          <div class="flex flex-wrap gap-1">${sharesHtml}</div>
        </li>
      `;
    })
    .join('');

  proofEl.innerHTML = `
    <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
      <div class="font-bold text-slate-900 flex items-center justify-between gap-1">
        <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-violet-500"></span>Cumhurbaşkanlığı İl Hesap Kanıtı</span>
        <span class="text-[10px] font-mono bg-white px-1.5 py-0.5 rounded-md border border-slate-200/90 text-slate-700">IPF: ${presSim.provIpfIterations} adım</span>
      </div>
      <p class="text-[11px] text-slate-600 leading-snug tabular-nums">
        <strong>${prov.name}</strong> ilinde <strong>${escapeHtml(c1.name)}</strong> (%${top1.val.toFixed(2)})${
          c2 ? `, <strong>${escapeHtml(c2.name)}</strong> (%${top2.val.toFixed(2)}) önünde <strong>+${(top1.val - top2.val).toFixed(2)} puan</strong> farkla 1. sırada.` : '.'
        }
        Ham katsayılı il dağılımı 81 il genelinde ulusal CB hedeflerine IPF ile dengelendi.
      </p>
    </div>

    <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
      <div class="font-bold text-slate-900 text-[11px] flex items-center justify-between">
        <span>Parti Tabanlarının Bu İldeki Dağılımı (Ham)</span>
        <span class="text-[9.5px] font-normal text-slate-500">k = İl / Ülke</span>
      </div>
      <ul class="max-h-56 overflow-y-auto custom-scroll pr-1">${partyRowsHtml}</ul>
    </div>
  `;
}

function renderProvinceProof(res, selReg = null) {
  const proofEl = document.getElementById('detailProofSteps');
  const sim = state.sim;
  const prov = res.province;
  const seatScope = selReg || res;
  let htmlParts = [];

  // Çoklu seçim bölgeli il ise bölge bazlı vekil özeti kutusu ekle
  if (res.regions && res.regions.length > 1) {
    const regRowsHtml = res.regions
      .map((r) => {
        const isSel = selReg && selReg.id === r.id;
        const effRegProofSeats = getEffectiveUnitSeats(r);
        const rProofJlP2M = typeof getUnitJointListPartnerToMain === 'function' ? getUnitJointListPartnerToMain(r, sim) : {};
        const rChipsRaw = PARTIES.filter((p) => !uiIsDigerId(p.id) && (effRegProofSeats[p.id] || 0) > 0)
          .sort((a, b) => (effRegProofSeats[b.id] || 0) - (effRegProofSeats[a.id] || 0));
        const rChipsOrdered = typeof orderItemsWithJointListPartners === 'function'
          ? orderItemsWithJointListPartners(rChipsRaw, rProofJlP2M, {
              getId: (p) => p.id,
              getSeats: (p) => effRegProofSeats[p.id] || 0,
              getVal: (p) => r.simVotes?.[p.id] || 0,
              isDiger: (p) => uiIsDigerId(p.id),
            })
          : rChipsRaw;
        const rChips = rChipsOrdered
          .map(
            (p) => `
              <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-800">
                <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
                ${p.short}:${effRegProofSeats[p.id]}
              </span>
            `
          )
          .join('');
        const rTop1 = uiPickNonDiger(r.ranked) || r.ranked?.[0];
        return `
          <li class="py-1.5 px-2.5 rounded-lg border transition cursor-pointer ${
            isSel ? 'bg-indigo-50/80 border-indigo-300' : 'bg-white border-slate-200/90 hover:border-indigo-300'
          } space-y-1 tabular-nums" data-proof-region-pick="${escapeHtml(r.id)}">
            <div class="flex items-center justify-between gap-2 font-bold text-slate-900 text-[11px]">
              <span>${escapeHtml(r.name)} (${r.mv} MV · ${r.districtIds.length} İlçe)</span>
              <span class="text-[10px] font-semibold text-slate-500">1. ${escapeHtml(getPartyMeta(r.winnerId).short)} (%${(rTop1?.val ?? 0).toFixed(1)})</span>
            </div>
            <div class="flex flex-wrap gap-1">${rChips}</div>
          </li>
        `;
      })
      .join('');

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-sky-500"></span>Seçim Bölgeleri Bazlı Vekil Hesabı (${res.regions.length} Bölge · ${prov.mv} MV)</span>
          <span class="text-[10px] font-semibold text-slate-500">İlçelerden Toplandı</span>
        </div>
        <ul class="space-y-1.5">${regRowsHtml}</ul>
      </div>
    `);
  }

  // Ortak Liste & Liste Sırası kanıt kutusu (Ulusal ve Bölgesel)
  if (seatScope.jointListDetails && seatScope.jointListDetails.length > 0) {
    const jlCardsHtml = seatScope.jointListDetails
      .map((det) => {
        const mp = PARTY_MAP[det.mainPartyId];
        const kindTag = det.kind === 'national' ? 'Ulusal Ortak Liste' : 'Bölgesel Ortak Liste';
        const electedChips = (det.members || [])
          .filter((mid) => (det.electedByParty?.[mid] || 0) > 0)
          .map((mid) => {
            const p = PARTY_MAP[mid];
            return p
              ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-950">
                   <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
                   ${escapeHtml(p.short)}: ${det.electedByParty[mid]} MV
                 </span>`
              : '';
          })
          .join('');

        const slotChips = (det.slots || [])
          .map((sl) => {
            const p = PARTY_MAP[sl.partyId];
            const typ = det.kind === 'national' ? (sl.isDirect ? 'D' : 'B') : '';
            return `
              <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold tabular-nums ${
                sl.elected
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-white/70 border-slate-200 text-slate-400'
              }" title="${sl.elected ? 'Meclise seçildi' : 'Liste sırası (yedek)'}">
                <span class="font-mono text-[9px] opacity-75">${sl.slotNo}.</span>
                <span class="w-1.5 h-1.5 rounded-full" style="background:${p?.color || '#64748b'}"></span>
                <span>${escapeHtml(p?.short || sl.partyId)}</span>
                ${typ ? `<span class="text-[8.5px] opacity-70">${typ}</span>` : ''}
                ${sl.elected ? '<span class="text-emerald-700 font-black">✓</span>' : ''}
              </span>
            `;
          })
          .join('');

        return `
          <li class="py-2 px-2.5 ui-inner-card space-y-1.5 tabular-nums">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <div class="font-extrabold text-slate-900 text-[11px] flex flex-wrap items-center gap-1.5">
                <span>${escapeHtml(det.listName)}</span>
                <span class="px-1.5 py-0.2 rounded bg-fuchsia-100 text-fuchsia-950 text-[9.5px] font-bold">${kindTag}</span>
                ${!selReg && res.regions ? `<span class="text-[10px] font-semibold text-slate-500">(${escapeHtml(det.unitName)})</span>` : ''}
              </div>
              <span class="px-1.5 py-0.5 rounded bg-fuchsia-700 text-white font-bold text-[10px]">Ana: ${escapeHtml(mp?.short || det.mainPartyId)} · ${det.wonTotal} MV</span>
            </div>
            ${
              det.kind === 'regional'
                ? `<div class="text-[10px] text-fuchsia-900">Bu bölgede oylar ana partide birleşik gösterilir: <strong>%${(det.mergedPct || 0).toFixed(2)}</strong> (Ülke geneli ve diğer bölgeler normal hesapta korunur)</div>`
                : ''
            }
            ${electedChips ? `<div class="flex flex-wrap gap-1">${electedChips}</div>` : '<div class="text-[10px] text-slate-500">Bu seçim çevresinde ortak liste milletvekili çıkaramadı.</div>'}
            <div class="flex flex-wrap gap-1">${slotChips}</div>
          </li>
        `;
      })
      .join('');

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-fuchsia-600"></span>Ortak Liste &amp; Liste Sırası</span>
          <span class="text-[10px] font-semibold text-slate-500">${selReg ? escapeHtml(selReg.shortName) : prov.name}</span>
        </div>
        <ul class="space-y-1.5">${jlCardsHtml}</ul>
      </div>
    `);
  }

  // Bölgesel Taban Birleştirme kanıt kutusu (kontenjansız)
  if (seatScope.regionalBaseMergeDetails && seatScope.regionalBaseMergeDetails.length > 0) {
    const rbmCardsHtml = seatScope.regionalBaseMergeDetails
      .map((det) => {
        const mp = PARTY_MAP[det.mainPartyId];
        const memChips = (det.members || [])
          .map((mid) => {
            const p = PARTY_MAP[mid];
            return p
              ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                   mid === det.mainPartyId
                     ? 'bg-teal-50 border-teal-300 text-teal-950'
                     : 'bg-white border-slate-200 text-slate-700'
                 }">
                   <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
                   <span>${escapeHtml(p.short)}</span>
                   ${mid === det.mainPartyId ? '<span class="text-[8.5px] font-extrabold text-teal-700">ANA</span>' : ''}
                 </span>`
              : '';
          })
          .join('');
        return `
          <li class="py-2 px-2.5 ui-inner-card space-y-1.5 tabular-nums">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <div class="font-extrabold text-slate-900 text-[11px] flex flex-wrap items-center gap-1.5">
                <span>${escapeHtml(det.listName)}</span>
                <span class="px-1.5 py-0.2 rounded bg-teal-100 text-teal-950 text-[9.5px] font-bold">Kontenjansız</span>
                ${!selReg && res.regions ? `<span class="text-[10px] font-semibold text-slate-500">(${escapeHtml(det.unitName)})</span>` : ''}
              </div>
              <span class="px-1.5 py-0.5 rounded bg-teal-700 text-white font-bold text-[10px]">Ana: ${escapeHtml(mp?.short || det.mainPartyId)} · ${det.wonTotal} MV</span>
            </div>
            <div class="text-[10px] text-teal-900">Partiler ayrı hesaplanıp bu bölgede ana partide birleştirildi: <strong>%${(det.mergedPct || 0).toFixed(2)}</strong> (Tüm MV'ler ana partiye yazılır)</div>
            <div class="flex flex-wrap gap-1">${memChips}</div>
          </li>
        `;
      })
      .join('');

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-teal-600"></span>Bölgesel Taban Birleştirme</span>
          <span class="text-[10px] font-semibold text-slate-500">${selReg ? escapeHtml(selReg.shortName) : prov.name}</span>
        </div>
        <ul class="space-y-1.5">${rbmCardsHtml}</ul>
      </div>
    `);
  }

  // İttifak bazlı vekil hesabı aktifse il/bölge ittifak içi D'Hondt dağılım kanıtı
  if (seatScope.allianceBreakdown && seatScope.allianceBreakdown.length > 0) {
    const isMB = sim.seatSystem === 'milliBakiye';
    const allRowsHtml = seatScope.allianceBreakdown
      .slice()
      .sort((a, b) => b.totalSeats - a.totalSeats || b.votePct - a.votePct)
      .map((ab) => {
        const innerChips = ab.members
          .map((m) => {
            const mp = getPartyMeta(m);
            const ms = ab.memberSeats[m] || 0;
            const md = ab.memberDirectSeats ? (ab.memberDirectSeats[m] || 0) : ms;
            const mmb = ab.memberMBSeats ? (ab.memberMBSeats[m] || 0) : 0;
            const mvPct = seatScope.simVotes[m] || 0;
            const seatDetail = isMB && mmb > 0 ? `${ms} MV (${md}D+${mmb}MB)` : `${ms} MV`;
            return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] font-semibold text-slate-700">
              <span class="w-1.5 h-1.5 rounded-full" style="background:${mp.color}"></span>
              ${escapeHtml(mp.short)}: <strong>${seatDetail}</strong> (%${mvPct.toFixed(1)})
            </span>`;
          })
          .join('');

        const slotBadge =
          isMB && ab.macroOpenSlots > 0
            ? `<span class="text-[10px] font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">Boş Kontenjan: ${ab.macroOpenSlots}</span>`
            : '';
        const allProxPill =
          isMB && ab.quotaProximity !== undefined && ab.quotaProximity !== null
            ? `<span class="text-[10px] font-mono font-semibold text-amber-900 bg-white border border-amber-200 px-1.5 py-0.5 rounded" title="İttifak Artık Oy: ${Math.round(ab.remVote || 0).toLocaleString('tr-TR')}">Kota %${(ab.quotaProximity * 100).toFixed(1)}</span>`
            : '';

        return `
          <li class="py-1.5 border-b border-slate-200/80 last:border-0 tabular-nums space-y-1">
            <div class="flex items-center justify-between gap-2 font-bold text-slate-900">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full" style="background:${ab.color}"></span>
                ${escapeHtml(ab.name)} (%${ab.votePct.toFixed(2)})
              </span>
              <div class="flex items-center gap-1 flex-wrap justify-end">
                ${allProxPill}
                ${slotBadge}
                <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 font-mono text-[10.5px]">${ab.totalSeats} MV</span>
              </div>
            </div>
            <div class="flex flex-wrap gap-1">${innerChips}</div>
          </li>
        `;
      })
      .join('');

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90">
        <div class="font-bold text-slate-900 mb-1.5 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-500"></span>${isMB ? 'İttifak Bazlı Milli Bakiye (İç Hesap)' : "İttifak Bazlı Vekil Hesabı (İç D'Hondt)"}</span>
          <span class="text-[10px] font-semibold text-slate-500">${selReg ? escapeHtml(selReg.shortName) : 'Ortak Havuz'}</span>
        </div>
        <ul class="space-y-0.5">${allRowsHtml}</ul>
      </div>
    `);
  }

  // Milli Bakiye aktifse il/bölge 1.-4. Aşama kanıt kutusu
  if (sim.seatSystem === 'milliBakiye') {
    const lockedP = seatScope.lockedPartyId ? getPartyMeta(seatScope.lockedPartyId) : null;
    const scopeMv = selReg ? selReg.mv : prov.mv;
    const mbListHtml =
      seatScope.mbAssignments && seatScope.mbAssignments.length > 0
        ? seatScope.mbAssignments
            .map((a) => {
              const p = getPartyMeta(a.partyId);
              const slotTag = a.usedAllianceSlot
                ? `<span class="px-1 py-0.2 rounded bg-amber-100 text-amber-900 text-[9.5px] font-bold">İttifak Kont.</span>`
                : '';
              const regPrefix = !selReg && a.regionId ? `<span class="text-[9.5px] text-slate-500">[${escapeHtml(a.provName.replace(prov.name + ' ', ''))}]</span> ` : '';
              const hasAllProx = a.allianceProximity !== null && a.allianceProximity !== undefined;
              const proxDetailHtml = hasAllProx
                ? `<span class="text-amber-800 font-bold">İtt: %${(a.allianceProximity * 100).toFixed(1)}</span> · Parti: ${Math.round(a.remVote).toLocaleString('tr-TR')} (%${(a.proximity * 100).toFixed(1)})`
                : `Artık: ${Math.round(a.remVote).toLocaleString('tr-TR')} (%${(a.proximity * 100).toFixed(1)} Kota)`;
              return `
                <li class="flex items-center justify-between gap-1 text-[11px] py-0.5 tabular-nums">
                  <span class="inline-flex items-center gap-1 font-bold text-indigo-950">
                    <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
                    ${regPrefix}${escapeHtml(p.short)}${a.allianceName ? ` (${escapeHtml(a.allianceName)})` : ''} ${slotTag}
                  </span>
                  <span class="font-mono text-[10px] text-indigo-800 text-right">
                    ${proxDetailHtml}
                  </span>
                </li>
              `;
            })
            .join('')
        : '<li class="text-[11px] text-slate-500">Bu seçim çevresinde 4. aşama bakiye ataması yok.</li>';

    const dedListHtml =
      seatScope.mbDeductionRecords && seatScope.mbDeductionRecords.length > 0
        ? `<div class="mt-1.5 pt-1.5 border-t border-slate-200/80 text-[11px] text-rose-800">
             <strong>3. Aşama Eksiltme:</strong>
             ${seatScope.mbDeductionRecords
               .map((d) => `${escapeHtml(d.displayName)} (${d.prevDirect}→${d.newDirect}, marj +${d.lastSeatMargin.toFixed(2)}Q)`)
               .join(', ')}
           </div>`
        : '';

    const quotaPill =
      seatScope.provQuota > 0
        ? `<span class="font-mono text-[10.5px] bg-white px-1.5 py-0.5 rounded-md border border-slate-200/90 text-slate-700">Q ≈ ${Math.round(seatScope.provQuota).toLocaleString('tr-TR')} oy</span>`
        : `<span class="font-mono text-[10.5px] bg-white px-1.5 py-0.5 rounded-md border border-slate-200/90 text-slate-700">Bölge Bazlı Kota</span>`;

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
        <div class="font-bold text-slate-900 flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-indigo-500"></span>Milli Bakiye ${selReg ? escapeHtml(selReg.shortName) : 'İl'} Kanıtı</span>
          ${quotaPill}
        </div>
        <div class="text-[11px] text-slate-600 tabular-nums space-y-0.5">
          <div>Direkt Dağıtılan: <strong>${seatScope.stage1SeatsCount}</strong> · Boş Bakiye Havuzu: <strong>${seatScope.openSeats}</strong></div>
          ${
            scopeMv === 2
              ? '<div class="text-[10.5px] font-semibold text-emerald-800">Bölge Önceliği: 2 MV (Bakiye Dağıtımında 1., Eksiltmede 2. öncelik)</div>'
              : scopeMv === 3
                ? '<div class="text-[10.5px] font-semibold text-sky-800">Bölge Önceliği: 3 MV (Eksiltmede 1., Bakiye Dağıtımında 2. öncelik)</div>'
                : ''
          }
          ${
            lockedP
              ? `<div>Korumalı Birinci: <strong>${lockedP.short}</strong> ${
                  seatScope.gotFirstPlaceGuarantee ? '(1. Parti Garantisi uygulandı)' : ''
                }</div>`
              : ''
          }
        </div>
        <div class="pt-1.5 border-t border-slate-200/80">
          <div class="text-[10.5px] font-bold text-slate-800 mb-0.5">${
            sim.hasMultiMemberAlliance
              ? '4. Aşama Bakiye Atamaları (İttifak Sıralı Yerel Seçim):'
              : '4. Aşama (SPFA) Atamaları:'
          }</div>
          <ul>${mbListHtml}</ul>
        </div>
        ${dedListHtml}
      </div>
    `);
  }

  // Oy Dağıtım Grupları aktifse 2 aşamalı grup paylaşım kanıtı
  if (res.voteGroupBreakdown && res.voteGroupBreakdown.length > 0) {
    const multiLayer = (sim.voteLayers || []).length > 1;
    const layerOrder = (sim.voteLayers || []).map((l) => l.id);
    const byLayer = new Map();
    for (const vg of res.voteGroupBreakdown) {
      const k = vg.layerId || '';
      if (!byLayer.has(k)) byLayer.set(k, []);
      byLayer.get(k).push(vg);
    }
    const layerKeys = [...byLayer.keys()].sort((a, b) => layerOrder.indexOf(a) - layerOrder.indexOf(b));
    const useCalc = voteGroupBaseViewPanel === 'calc';
    // Sıralama: küme, ardından bölmeleri; sonra gruplar
    const orderVgRows = (list) => {
      const bySim = (a, b) => b.simPct - a.simPct;
      const out = [];
      for (const c of list.filter((x) => x.isCluster).sort(bySim)) {
        out.push(c);
        out.push(...list.filter((x) => x.isSection && x.clusterId === c.id).sort(bySim));
      }
      out.push(...list.filter((x) => !x.isCluster && !x.isSection).sort(bySim));
      return out;
    };
    const vgRowsHtmlFor = (list) => orderVgRows(list)
      .map((vg0) => {
        // Seçilen baz görünümü: hesapta kullanılan baz ya da 2023
        const vg =
          useCalc && vg0.basePctCalc !== undefined
            ? { ...vg0, basePct: vg0.basePctCalc, diffPct: vg0.simPct - vg0.basePctCalc, memberBase: vg0.memberBaseCalc || vg0.memberBase }
            : vg0;
        const gSign = vg.diffPct > 0.005 ? '+' : '';
        const gDiffCls =
          vg.diffPct > 0.005 ? 'text-emerald-700' : vg.diffPct < -0.005 ? 'text-rose-700' : 'text-slate-500';
        const innerChips = vg.isCluster && (vg.sectionIds || []).length > 0
          ? vg.sectionIds
              .map(
                (sid, i) => `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-teal-300 text-[10px] font-semibold text-teal-900">
              ${escapeHtml(vg.sectionNames[i])}: <strong>%${(vg.sectionSim[sid] || 0).toFixed(1)}</strong>
            </span>`
              )
              .join('')
          : vg.isCluster || vg.isSection
          ? (vg.groupIds || [])
              .map(
                (gid, i) => `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-teal-200 text-[10px] font-semibold text-teal-900">
              ${escapeHtml(vg.groupNames[i])}: <strong>%${(vg.groupSim[gid] || 0).toFixed(1)}</strong>
            </span>`
              )
              .join('')
          : vg.members
          .map((m) => {
            const pid = (vg.memberParty && vg.memberParty[m]) || m;
            const mp = PARTY_MAP[pid];
            if (!mp) return '';
            const msh = vg.memberShare && vg.memberShare[m] !== undefined ? vg.memberShare[m] : 1;
            const mb = vg.memberBase[m] || 0;
            const ms = vg.memberSim[m] || 0;
            return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] font-semibold text-slate-700">
              <span class="w-1.5 h-1.5 rounded-full" style="background:${mp.color}"></span>
              ${mp.short}${msh < 0.9995 ? ` <span class="opacity-70">(%${fmtSharePct(msh * 100)})</span>` : ''}${isPartyActive(pid) ? '' : ' <span class="opacity-70">(pasif · Diğer)</span>'}: %${mb.toFixed(1)}→<strong>%${ms.toFixed(1)}</strong>
            </span>`;
          })
          .join('');

        return `
          <li class="py-1.5 border-b border-slate-200/80 last:border-0 tabular-nums space-y-1${vg.isSection ? ' pl-3 border-l-2' : ''}"${vg.isSection ? ` style="border-left-color:${vg.color}"` : ''}>
            <div class="flex items-center justify-between gap-2 font-bold text-slate-900">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 ${vg.isCluster || vg.isSection ? 'rounded-sm' : 'rounded-full'}" style="background:${vg.color}${vg.isSection ? ';opacity:.6' : ''}"></span>
                ${vg.isCluster ? '<span class="text-[9px] font-extrabold uppercase tracking-wide text-teal-700">Küme</span>' : ''}
                ${vg.isSection ? '<span class="text-[9px] font-extrabold uppercase tracking-wide text-teal-600">Bölme</span>' : ''}
                ${escapeHtml(vg.name)}
              </span>
              <span class="font-mono text-[10.5px]">
                %${vg.basePct.toFixed(1)} → <strong>%${vg.simPct.toFixed(1)}</strong>
                <span class="${gDiffCls}">(${gSign}${vg.diffPct.toFixed(1)})</span>
              </span>
            </div>
            <div class="flex flex-wrap gap-1">${innerChips}</div>
            ${
              vg.simple === false && vg.baseWeights && !vg.isCluster && !vg.isSection
                ? `<div class="text-[9.5px] text-slate-500 font-semibold">Baz üyeler: ${
                    Object.keys(vg.baseWeights)
                      .map((m) => `${escapeHtml(PARTY_MAP[m]?.short || m)}${vg.baseWeights[m] < 0.9995 ? ` (%${fmtSharePct(vg.baseWeights[m] * 100)})` : ''}`)
                      .join(', ') || '—'
                  }</div>`
                : ''
            }
          </li>
        `;
      })
      .join('');

    const vgSectionsHtml = layerKeys
      .map((k) => {
        const list = byLayer.get(k);
        const head = multiLayer
          ? `<div class="mt-1.5 first:mt-0 text-[10px] font-extrabold uppercase tracking-wide text-teal-800">${escapeHtml(list[0].layerName || 'Katman')} · sonuca etkisi %${((list[0].layerShare ?? 1) * 100).toFixed(1)}</div>`
          : '';
        const simL = (sim.voteLayers || []).find((l) => l.id === list[0].layerId);
        const chainLine =
          simL && simL.chainUnits && simL.chainUnits.length > 1
            ? `<div class="mb-1 text-[9.5px] text-slate-600 leading-snug"><span class="font-bold">Yönlü Yumuşak zincir:</span> ${simL.chainUnits
                .map((q) => `<span class="font-semibold">${escapeHtml(q.pos)}</span> (${escapeHtml(q.name)})`)
                .join(' — ')}${
                (simL.chainFlows || []).some((f) => f.pts > 0.005)
                  ? ` · Ülke geneli geçiş: ${(simL.chainFlows || [])
                      .filter((f) => f.pts > 0.005)
                      .map((f) => {
                        const a = simL.chainUnits.find((q) => q.id === f.from);
                        const b = simL.chainUnits.find((q) => q.id === f.to);
                        return `${escapeHtml(a ? a.pos : f.from)} → ${escapeHtml(b ? b.pos : f.to)} ${f.pts.toFixed(2)} puan`;
                      })
                      .join(', ')}`
                  : ''
              }</div>`
            : '';
        return `${head}${chainLine}<ul class="space-y-0.5">${vgRowsHtmlFor(list)}</ul>`;
      })
      .join('');

    htmlParts.push(`
      <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90">
        <div class="font-bold text-slate-900 mb-1 flex items-center justify-between gap-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-teal-600"></span>Oy Grupları · ${
            res.voteGroupBreakdown.some((x) => x.isSection)
              ? '4 Aşamalı (Küme → Bölme → Grup → Parti)'
              : res.voteGroupBreakdown.some((x) => x.isCluster)
                ? '3 Aşamalı (Küme → Grup → Parti)'
                : '2 Aşamalı'
          } İl Dağıtımı${multiLayer ? ' (katman sonuçları, belirsizlik öncesi)' : ''}</span>
          <span class="text-[10px] font-semibold text-slate-500 shrink-0">Grup → Parti</span>
        </div>
        <div class="mb-1.5">${renderVoteGroupBaseViewToggle('panel', voteGroupBaseViewPanel)}</div>
        ${vgSectionsHtml}
      </div>
    `);
  }

  // Yumuşak / Keskin Geçiş Karışımı & İl Yarış Özet Kanıtı
  const top1 = res.ranked[0];
  const top2 = res.ranked[1];
  const p1 = getPartyMeta(top1?.id);
  const p2 = getPartyMeta(top2?.id);
  const gap = top1.val - top2.val;
  const dropPool = res.provDropPool || 0;
  // Çok katmanlıda yumuşak geçiş payı: herhangi bir katmanda yumuşak geçiş varsa düşüş havuzu gösterilir
  const multiLayerSim = (sim.voteLayers || []).length > 1;
  const softPct = multiLayerSim
    ? Math.max(...sim.voteLayers.map((l) => Math.max(l.swingSoftPct, l.hasGroups ? l.swingSoftGroupPct : 0)))
    : sim.swingSoftPct ?? 50;
  const sharpPct = sim.swingSharpPct ?? 50;
  const blendText = (sharp) =>
    sharp === 0 ? '%100 Yumuşak' : sharp === 100 ? '%100 Keskin' : `%${100 - sharp} Yumuşak + %${sharp} Keskin`;
  const groupSharpPct = sim.swingSharpGroupPct ?? sharpPct;
  const simLayers = sim.voteLayers || [];
  const layerBlendText = (l) =>
    l.hasGroups
      ? `${l.hasClusters ? `Kümeler: ${blendText(l.swingSharpClusterPct)} · ` : ''}${l.hasSections ? `Bölmeler: ${blendText(l.swingSharpSectionPct)} · ` : ''}Gruplar: ${blendText(l.swingSharpGroupPct)} · Partiler: ${blendText(l.swingSharpPct)}`
      : blendText(l.swingSharpPct);
  const blendBadgeText = simLayers.length > 1
    ? `${simLayers.length} katman`
    : sim.hasMultiMemberVoteGroup
    ? simLayers.length === 1
      ? layerBlendText(simLayers[0])
      : `Gruplar: ${blendText(groupSharpPct)} · Partiler: ${blendText(sharpPct)}`
    : sharpPct === 0
      ? '%100 Yumuşak Geçiş'
      : sharpPct === 100
        ? '%100 Keskin Geçiş'
        : `%${softPct} Yumuşak + %${sharpPct} Keskin`;

  const gainChips = !sim.hasMultiMemberVoteGroup && !multiLayerSim && softPct > 0
    ? getActiveParties().filter((p) => !uiIsDigerId(p.id) && (sim.partyMeta[p.id]?.gainShare || 0) > 0.0005)
        .sort((a, b) => sim.partyMeta[b.id].gainShare - sim.partyMeta[a.id].gainShare)
        .slice(0, 4)
        .map((p) => `${p.short}: %${(sim.partyMeta[p.id].gainShare * 100).toFixed(1)}`)
        .join(' · ')
    : '';

  const topBlendCompareHtml =
    softPct > 0 && sharpPct > 0 && res.softVotes && res.sharpVotes
      ? (() => {
          const s1 = res.softVotes[top1.id] || 0;
          const h1 = res.sharpVotes[top1.id] || 0;
          const m1 = res.mashupVotes ? (res.mashupVotes[top1.id] || 0) : top1.val;
          return `<br /><strong>${p1.short}</strong> geçiş karşılaştırması: Yumuşak <strong>%${s1.toFixed(2)}</strong> · Keskin <strong>%${h1.toFixed(2)}</strong> → Karışım <strong>%${m1.toFixed(2)}</strong>${
            state.uncertaintyProvince > 0 ? ` (Belirsizlik sonrası: <strong>%${top1.val.toFixed(2)}</strong>)` : ''
          }.`;
        })()
      : '';

  htmlParts.push(`
    <div class="p-3.5 rounded-[10px] bg-slate-50/70 border border-slate-200/90 space-y-1.5">
      <div class="font-bold text-slate-900 flex items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-slate-700"></span>Oy Geçişi &amp; Hesap Yöntemi Özeti</span>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-50 text-sky-900 border border-sky-200/90">${blendBadgeText}</span>
      </div>
      <p class="text-[11px] text-slate-600 leading-relaxed tabular-nums">
        <strong>${prov.name}</strong> ilinde <strong>${p1.short}</strong> (%${top1.val.toFixed(2)}), en yakın rakibi
        <strong>${p2.short}</strong> (%${top2.val.toFixed(2)}) önünde <strong>+${gap.toFixed(2)} puan</strong> farkla 1. sırada.
        ${topBlendCompareHtml}
        ${
          softPct > 0 && dropPool > 0.005
            ? `<br />Yumuşak geçişte ${multiLayerSim ? 'katmanlarda düşen parti/grupların (ağırlıklı)' : sim.hasMultiMemberVoteGroup ? 'düşen grupların' : 'düşen partilerin'} bıraktığı oy havuzu: <strong>${dropPool.toFixed(2)} puan</strong>${
                gainChips ? ` (Artan payları: ${gainChips})` : ''
              }.`
            : ''
        }
        <br />${
          simLayers.length > 1
            ? `Katmanlar ağırlıklarıyla birleştirildi: ${simLayers
                .map((l) => `<strong>${escapeHtml(l.name)}</strong> %${(l.share * 100).toFixed(1)} (${layerBlendText(l)})`)
                .join(' · ')}.${state.uncertaintyProvince > 0 ? ` Birleşik sonuca il belirsizliği ittifaklar arası → ittifak içi uygulandı.` : ''}`
            : sim.hasMultiMemberVoteGroup
            ? `${simLayers.some((l) => l.hasSections) ? 4 : simLayers.some((l) => l.hasClusters) ? 3 : 2} aşamalı grup dağılımı (${blendBadgeText}) + IPF (${sim.ipfStage1Iterations}+${sim.ipfStage2Iterations} iterasyon) uygulandı.`
            : `İl dağılımı (${blendBadgeText}) + IPF (${sim.ipfIterations} iterasyon) uygulandı.`
        }
      </p>
    </div>
  `);

  proofEl.innerHTML = htmlParts.join('');

  proofEl.querySelectorAll('[data-proof-region-pick]').forEach((li) => {
    li.addEventListener('click', () => {
      const rid = li.getAttribute('data-proof-region-pick');
      if (rid && typeof selectElectoralRegion === 'function') {
        selectElectoralRegion(rid);
      }
    });
  });
}

/*************************************************************************
 * 13. 81 İL SONUÇ TABLOSU
 *************************************************************************/
function renderTableBody() {
  const tbody = document.getElementById('provincesTableBody');
  const thead = document.getElementById('provincesTableHead');
  const titleEl = document.getElementById('provincesTableTitle');
  const sim = state.sim;
  if (!tbody || !sim) return;

  if (tbody.dataset.provClickBound !== '1') {
    tbody.dataset.provClickBound = '1';
    tbody.addEventListener('click', (e) => {
      const tr = e.target && e.target.closest ? e.target.closest('[data-table-prov]') : null;
      if (!tr) return;
      const pid = Number(tr.getAttribute('data-table-prov'));
      if (!pid) return;
      selectProvince(pid, null, true);
      document.getElementById('mapContainer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  const q = normalizeTrName(state.tableSearch);
  const filter = state.tableFilter;
  const activePresForSig = state.electionView === 'presidential' ? getActivePresData() : null;
  const isPresTable = Boolean(activePresForSig);
  const contentSig = isPresTable
    ? `pres|${_uiObjUid(activePresForSig)}|${q}|${filter}`
    : `mv|${_uiObjUid(sim)}|${q}|${filter}|${state.tableEntityMode || ''}|${state.jointListSeatView || ''}`;

  if (tbody._lastContentSig === contentSig && tbody.children.length > 0) {
    const prevPid = tbody._lastSelectedPid;
    const nextPid = state.selectedProvinceId;
    if (prevPid !== nextPid) {
      if (prevPid !== null && prevPid !== undefined) {
        const prevTr = tbody.querySelector(`tr[data-table-prov="${prevPid}"]`);
        if (prevTr) prevTr.className = tbody._lastUnselCls || 'cursor-pointer transition hover:bg-slate-50';
      }
      if (nextPid !== null && nextPid !== undefined) {
        const nextTr = tbody.querySelector(`tr[data-table-prov="${nextPid}"]`);
        if (nextTr) nextTr.className = tbody._lastSelCls || 'cursor-pointer transition bg-slate-900/5 font-semibold';
      }
      tbody._lastSelectedPid = nextPid;
    }
    return;
  }

  if (isPresTable) {
    syncSimTableEntitySwitchUi(true);
    const presSim = activePresForSig;
    const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
    if (titleEl) titleEl.textContent = `81 İl Cumhurbaşkanlığı ${roundLbl} Sonuç Tablosu`;

    const candCols = presSim.candidates
      .map(
        (c) => `
          <th class="py-2 px-2 text-right whitespace-nowrap">
            <span class="inline-flex items-center gap-1">
              <span class="w-2 h-2 rounded-full" style="background:${c.color}"></span>
              <span>${escapeHtml(c.name)}</span>
            </span>
          </th>
        `
      )
      .join('');

    if (thead) {
      thead.innerHTML = `
        <tr>
          <th class="py-2 px-3">İl</th>
          <th class="py-2 px-2 text-right">Geçerli Oy</th>
          <th class="py-2 px-2">1. Aday</th>
          <th class="py-2 px-2 text-right">Fark</th>
          ${candCols}
        </tr>
      `;
    }

    const rows = PROVINCES.filter((prov) => {
      if (q && !normalizeTrName(prov.name).includes(q) && !prov.plate.includes(q)) return false;
      if (
        filter !== 'all' &&
        filter !== 'flipped' &&
        filter !== 'mb' &&
        prov.region !== filter
      ) {
        return false;
      }
      return true;
    });

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${4 + presSim.candidates.length}" class="py-6 text-center text-slate-400">Filtreye uygun il bulunamadı.</td></tr>`;
      tbody._lastContentSig = null;
      return;
    }

    tbody.innerHTML = rows
      .map((prov) => {
        const pRes = presSim.provinceResults[prov.id];
        const winC = presSim.candById[pRes.winnerId];
        const gap = pRes.ranked[1] ? pRes.ranked[0].val - pRes.ranked[1].val : pRes.ranked[0].val;
        const isSelected = prov.id === state.selectedProvinceId;
        const valsHtml = presSim.candidates
          .map((c) => `<td class="py-2 px-2 text-right ${c.id === pRes.winnerId ? 'font-extrabold text-slate-950' : ''}">%${(pRes.simVotes[c.id] || 0).toFixed(1)}</td>`)
          .join('');
        return `
          <tr
            data-table-prov="${prov.id}"
            class="cursor-pointer transition ${isSelected ? 'bg-violet-50 font-semibold' : 'hover:bg-slate-50'}"
          >
            <td class="py-2 px-3 whitespace-nowrap">
              <span class="font-mono text-[10.5px] text-slate-400 mr-1">${prov.plate}</span>
              <span class="font-bold text-slate-900">${prov.name}</span>
            </td>
            <td class="py-2 px-2 text-right text-slate-500">${presValidVotesText(pRes.turnout, prov.votes)}</td>
            <td class="py-2 px-2 whitespace-nowrap">
              <span class="inline-flex items-center gap-1 font-bold text-slate-900">
                <span class="w-2 h-2 rounded-full" style="background:${winC.color}"></span>
                ${escapeHtml(winC.name)}
              </span>
            </td>
            <td class="py-2 px-2 text-right font-semibold text-indigo-700">+${gap.toFixed(1)}</td>
            ${valsHtml}
          </tr>
        `;
      })
      .join('');

    tbody._lastContentSig = contentSig;
    tbody._lastSelectedPid = state.selectedProvinceId;
    tbody._lastSelCls = 'cursor-pointer transition bg-violet-50 font-semibold';
    tbody._lastUnselCls = 'cursor-pointer transition hover:bg-slate-50';
    return;
  }

  syncSimTableEntitySwitchUi(false);
  const isAllianceTbl = state.tableEntityMode === 'alliance' && typeof evaluateRegionAllianceBlocks === 'function';

  if (isAllianceTbl) {
    const simBlocks = getSimTableAllianceBlocks(sim).blocks;
    const top5BlockCols = evaluateRegionAllianceBlocks(sim.weightedNational, null, null, simBlocks)
      .ranked.filter((x) => x.id !== 'solo_diger')
      .slice(0, 5)
      .map((x) => x.block);

    if (titleEl) titleEl.textContent = '81 İl Karşılaştırmalı Sonuç Tablosu (İttifak)';
    if (thead) {
      thead.innerHTML = `
        <tr>
          <th class="py-2 px-3">İl</th>
          <th class="py-2 px-2 text-center">MV</th>
          <th class="py-2 px-2">1. İttifak</th>
          ${top5BlockCols.map((b) => `<th class="py-2 px-2 text-right" title="${escapeHtml(b.members.map((m) => getPartyMeta(m).short).join(' + '))}">${escapeHtml(b.short)}</th>`).join('')}
          <th class="py-2 px-3">Vekil Dağılımı</th>
        </tr>
      `;
    }

    const evByProvId = {};
    for (const prov of PROVINCES) {
      const res = sim.provinceResults[prov.id];
      evByProvId[prov.id] = evaluateRegionAllianceBlocks(res.simVotes, res.effBase, getEffectiveUnitSeats(res), simBlocks);
    }

    const rows = PROVINCES.filter((prov) => {
      const res = sim.provinceResults[prov.id];
      const ev = evByProvId[prov.id];
      if (q && !normalizeTrName(prov.name).includes(q) && !prov.plate.includes(q)) return false;
      if (filter === 'flipped' && !ev.flipped) return false;
      if (filter === 'mb' && (!res.mbAssignments || res.mbAssignments.length === 0)) return false;
      if (filter !== 'all' && filter !== 'flipped' && filter !== 'mb' && prov.region !== filter) return false;
      return true;
    });

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${4 + top5BlockCols.length}" class="py-6 text-center text-slate-400">Filtreye uygun il bulunamadı.</td></tr>`;
      tbody._lastContentSig = null;
      return;
    }

    tbody.innerHTML = rows
      .map((prov) => {
        const ev = evByProvId[prov.id];
        const winB = ev.winner?.block;
        const isSelected = prov.id === state.selectedProvinceId;
        const valById = Object.fromEntries(ev.ranked.map((x) => [x.id, x.val]));

        const seatsSummary = ev.ranked
          .filter((x) => x.seats > 0 && !uiIsDigerId(x.id))
          .sort((a, b) => b.seats - a.seats || b.val - a.val)
          .map(
            (x) => `
              <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
                <span class="w-1.5 h-1.5 rounded-full" style="background:${x.block.color}"></span>
                ${escapeHtml(x.block.short)}:${x.seats}
              </span>
            `
          )
          .join(' ');

        return `
          <tr
            data-table-prov="${prov.id}"
            class="cursor-pointer transition ${isSelected ? 'bg-slate-900/5 font-semibold' : 'hover:bg-slate-50'}"
          >
            <td class="py-2 px-3 whitespace-nowrap">
              <span class="font-mono text-[10.5px] text-slate-400 mr-1">${prov.plate}</span>
              <span class="font-bold text-slate-900">${prov.name}</span>
              ${ev.flipped ? '<span class="ml-1 text-[9.5px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Değişti</span>' : ''}
            </td>
            <td class="py-2 px-2 text-center font-bold text-slate-700">${prov.mv}</td>
            <td class="py-2 px-2 whitespace-nowrap">
              <span class="inline-flex items-center gap-1 font-bold text-slate-900">
                <span class="w-2 h-2 rounded-full" style="background:${winB?.color || '#94a3b8'}"></span>
                ${escapeHtml(winB?.short || '—')}
              </span>
            </td>
            ${top5BlockCols.map((b) => `<td class="py-2 px-2 text-right">${(valById[b.id] || 0).toFixed(1)}</td>`).join('')}
            <td class="py-2 px-3">
              <div class="flex flex-wrap gap-1">${seatsSummary}</div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody._lastContentSig = contentSig;
    tbody._lastSelectedPid = state.selectedProvinceId;
    tbody._lastSelCls = 'cursor-pointer transition bg-slate-900/5 font-semibold';
    tbody._lastUnselCls = 'cursor-pointer transition hover:bg-slate-50';
    return;
  }

  const top5Cols = getActiveParties()
    .filter((p) => p.id !== 'diger')
    .sort((a, b) => (sim.weightedNational[b.id] || 0) - (sim.weightedNational[a.id] || 0))
    .slice(0, 5);

  if (titleEl) titleEl.textContent = '81 İl Karşılaştırmalı Sonuç Tablosu';
  if (thead) {
    thead.innerHTML = `
      <tr>
        <th class="py-2 px-3">İl</th>
        <th class="py-2 px-2 text-center">MV</th>
        <th class="py-2 px-2">1. Parti</th>
        ${top5Cols.map((p) => `<th class="py-2 px-2 text-right">${escapeHtml(p.short)}</th>`).join('')}
        <th class="py-2 px-3">Vekil Dağılımı</th>
      </tr>
    `;
  }

  const rows = PROVINCES.filter((prov) => {
    const res = sim.provinceResults[prov.id];
    if (q && !normalizeTrName(prov.name).includes(q) && !prov.plate.includes(q)) return false;
    if (filter === 'flipped' && !res.flipped) return false;
    if (filter === 'mb' && (!res.mbAssignments || res.mbAssignments.length === 0)) return false;
    if (
      filter !== 'all' &&
      filter !== 'flipped' &&
      filter !== 'mb' &&
      prov.region !== filter
    ) {
      return false;
    }
    return true;
  });

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="py-6 text-center text-slate-400">Filtreye uygun il bulunamadı.</td></tr>`;
    tbody._lastContentSig = null;
    return;
  }

  tbody.innerHTML = rows
    .map((prov) => {
      const res = sim.provinceResults[prov.id];
      const winP = getPartyMeta(res.winnerId);
      const isSelected = prov.id === state.selectedProvinceId;

      const effRowSeats = getEffectiveUnitSeats(res);
      const rowJlP2M = typeof getUnitJointListPartnerToMain === 'function' ? getUnitJointListPartnerToMain(res, sim) : {};
      const rowSeatsRaw = PARTIES.filter((p) => (effRowSeats[p.id] || 0) > 0)
        .sort((a, b) => uiDigerLastCmpById(a.id, b.id) || (effRowSeats[b.id] || 0) - (effRowSeats[a.id] || 0));
      const rowSeatsOrdered = typeof orderItemsWithJointListPartners === 'function'
        ? orderItemsWithJointListPartners(rowSeatsRaw, rowJlP2M, {
            getId: (p) => p.id,
            getSeats: (p) => effRowSeats[p.id] || 0,
            getVal: (p) => res.simVotes?.[p.id] || 0,
            isDiger: (p) => uiIsDigerId(p.id),
          })
        : rowSeatsRaw;
      const seatsSummary = rowSeatsOrdered
        .map(
          (p) => `
            <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-200">
              <span class="w-1.5 h-1.5 rounded-full" style="background:${p.color}"></span>
              ${escapeHtml(p.short)}:${effRowSeats[p.id]}
            </span>
          `
        )
        .join(' ');

      return `
        <tr
          data-table-prov="${prov.id}"
          class="cursor-pointer transition ${isSelected ? 'bg-slate-900/5 font-semibold' : 'hover:bg-slate-50'}"
        >
          <td class="py-2 px-3 whitespace-nowrap">
            <span class="font-mono text-[10.5px] text-slate-400 mr-1">${prov.plate}</span>
            <span class="font-bold text-slate-900">${prov.name}</span>
            ${res.flipped ? '<span class="ml-1 text-[9.5px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Değişti</span>' : ''}
          </td>
          <td class="py-2 px-2 text-center font-bold text-slate-700">${prov.mv}</td>
          <td class="py-2 px-2 whitespace-nowrap">
            <span class="inline-flex items-center gap-1 font-bold text-slate-900">
              <span class="w-2 h-2 rounded-full" style="background:${winP.color}"></span>
              ${escapeHtml(winP.short)}
            </span>
          </td>
          ${top5Cols.map((p) => `<td class="py-2 px-2 text-right">${(res.simVotes[p.id] || 0).toFixed(1)}</td>`).join('')}
          <td class="py-2 px-3">
            <div class="flex flex-wrap gap-1">${seatsSummary}</div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody._lastContentSig = contentSig;
  tbody._lastSelectedPid = state.selectedProvinceId;
  tbody._lastSelCls = 'cursor-pointer transition bg-slate-900/5 font-semibold';
  tbody._lastUnselCls = 'cursor-pointer transition hover:bg-slate-50';
}


/*************************************************************************
 * 12B. SEÇİLİ İL · İLÇE SONUÇLARI KARŞILAŞTIRMA TABLOSU (ALT BÖLME)
 *************************************************************************/
function renderDistrictDemoPanel() {
  updateTurnoutUI();
  const card = document.getElementById('provinceDistrictCard');
  const detailToggleBtn = document.getElementById('toggleDistrictPanelFromDetailBtn');
  const topToggleChk = document.getElementById('showProvinceDistrictPanelToggle');
  const sim = state.sim;
  if (!card || !sim) return;

  if (topToggleChk) topToggleChk.checked = state.showProvinceDistrictPanel;
  const pid = state.selectedProvinceId !== null && state.selectedProvinceId !== undefined ? Number(state.selectedProvinceId) : null;
  const provObj = pid ? PROVINCE_MAP[pid] : null;
  if (detailToggleBtn) {
    detailToggleBtn.classList.toggle('hidden', !provObj);
    detailToggleBtn.textContent = state.showProvinceDistrictPanel
      ? '📊 İlçe Tablosunu Gizle'
      : '📊 İlçe Tablosunu Göster';
  }

  if (!state.showProvinceDistrictPanel || !provObj) {
    card.classList.add('hidden');
    card._lastContentSig = null;
    return;
  }

  const distSim = sim.districtDemos ? sim.districtDemos[pid] : null;
  if (!distSim) {
    card.classList.remove('hidden');
    card._lastContentSig = null;
    const statsEl = document.getElementById('districtDemoStatsBar');
    if (statsEl) {
      statsEl.innerHTML = `<span class="text-rose-700 font-bold">Uyarı: js/turkey-districts-data.js yüklenemedi. Sayfayı Ctrl+F5 ile yenileyin.</span>`;
    }
    return;
  }

  card.classList.remove('hidden');

  const regList = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(pid) : null;
  const hasRegions = Boolean(regList && regList.length > 1);
  const selRegObj =
    state.selectedRegionId && typeof ELECTORAL_REGION_BY_ID !== 'undefined' && ELECTORAL_REGION_BY_ID[state.selectedRegionId]?.provId === pid
      ? ELECTORAL_REGION_BY_ID[state.selectedRegionId]
      : null;
  const selRegDistSet = selRegObj ? new Set(selRegObj.districtIds) : null;

  // Başlık ve Veri Kaynağı Rozeti
  const titleEl = document.getElementById('provinceDistrictCardTitle');
  if (titleEl) {
    titleEl.textContent = `${provObj ? provObj.plate + ' ' : ''}${distSim.provName} İlçe Sonuçları Tablosu (${distSim.districts.length} İlçe${selRegObj ? ` · ${selRegObj.shortName} Vurgulu` : ''})`;
  }

  const sourceBadge = document.getElementById('provinceDistrictSourceBadge');
  const noticeBar = document.getElementById('districtDataNoticeBar');
  const noticeText = document.getElementById('districtDataNoticeText');
  if (distSim.isPlaceholder) {
    card.className = 'ui-card p-4 space-y-3';
    if (sourceBadge) {
      sourceBadge.textContent = 'YER TUTUCU · İL ORT.';
      sourceBadge.className =
        'text-[10px] font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/90';
    }
    if (noticeBar) {
      noticeBar.className =
        'px-3 py-2 ui-strip text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2';
    }
    if (noticeText) {
      noticeText.innerHTML = `<strong>Yer Tutucu Veri:</strong> ${escapeHtml(distSim.provName)} için 2023 ilçe sonuçları henüz yüklenmediğinden başlangıçta il ortalaması kullanılıyor. <strong>İlçe Belirsizliği (0–100)</strong> ile ilçe farklarını test edebilirsiniz.`;
    }
  } else {
    card.className = 'ui-card p-4 space-y-3';
    if (sourceBadge) {
      sourceBadge.textContent = '2023 GERÇEK VERİ';
      sourceBadge.className =
        'text-[10px] font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200/90';
    }
    if (noticeBar) {
      noticeBar.className =
        'px-3 py-2 rounded-[10px] bg-emerald-50/55 border border-emerald-200/90 text-[11px] text-emerald-950 flex flex-wrap items-center justify-between gap-2';
    }
    if (noticeText) {
      noticeText.innerHTML = `<strong>2023 Gerçek İlçe Verisi Aktif:</strong> ${escapeHtml(distSim.provName)} ilinin ${distSim.districts.length} ilçesi hesap bazlarıyla hesaplanıyor; karşılaştırmalar 14 Mayıs 2023 ilçe sonuçlarına göredir.`;
    }
  }

  const activePresData = state.electionView === 'presidential' ? getActivePresData() : null;
  const isPresDistView = Boolean(activePresData?.districtDemos?.[pid]);
  const distSwitchWrap = document.getElementById('distTableEntitySwitchWrap');
  if (distSwitchWrap) distSwitchWrap.classList.toggle('hidden', isPresDistView);

  const distTbody = document.getElementById('provinceDistrictsTableBody');
  if (distTbody && distTbody.dataset.distClickBound !== '1') {
    distTbody.dataset.distClickBound = '1';
    distTbody.addEventListener('click', (e) => {
      const tr = e.target && e.target.closest ? e.target.closest('[data-dist-row]') : null;
      if (!tr) return;
      selectDistrict(tr.getAttribute('data-dist-row'));
    });
  }
  const distContentSig = isPresDistView
    ? `pres|${_uiObjUid(activePresData)}|${pid}|${selRegObj?.id || ''}`
    : `mv|${_uiObjUid(sim)}|${pid}|${selRegObj?.id || ''}|${state.tableEntityMode || ''}`;
  if (card._lastContentSig === distContentSig && distTbody && distTbody.children.length > 0) {
    const prevDid = card._lastSelectedDid;
    const nextDid = state.selectedDistrictId;
    if (prevDid !== nextDid) {
      const unselFor = (did) => {
        const inReg = !selRegDistSet || selRegDistSet.has(did);
        return !inReg
          ? 'cursor-pointer transition opacity-45 hover:opacity-100 hover:bg-slate-50'
          : selRegDistSet
            ? 'cursor-pointer transition bg-indigo-50/35 hover:bg-indigo-50/70'
            : 'cursor-pointer transition hover:bg-slate-50';
      };
      if (prevDid) {
        const prevTr = distTbody.querySelector(`tr[data-dist-row="${CSS.escape(prevDid)}"]`);
        if (prevTr) prevTr.className = unselFor(prevDid);
      }
      if (nextDid) {
        const nextTr = distTbody.querySelector(`tr[data-dist-row="${CSS.escape(nextDid)}"]`);
        if (nextTr) nextTr.className = card._distSelCls || 'cursor-pointer transition bg-amber-100/90 font-semibold';
      }
      card._lastSelectedDid = nextDid;
    }
    return;
  }

  if (isPresDistView) {
    const presSim = activePresData;
    const roundLbl = presSim.isRunoff ? '2. Tur' : '1. Tur';
    const pDistSim = presSim.districtDemos[pid];

    if (titleEl) {
      titleEl.textContent = `${provObj ? provObj.plate + ' ' : ''}${distSim.provName} · Cumhurbaşkanlığı ${roundLbl} İlçe Tablosu (${distSim.districts.length} İlçe)`;
    }

    const ipfDesc = presSim.isRunoff
      ? '2. Tur Oy Sayısı Üzerinden Dağıtım (İlçe Toplamları İl Sonucuyla Uyumlu ✓)'
      : pDistSim.isPlaceholder && pDistSim.districtUncertainty === 0
        ? 'İl CB Sonucuna Birebir Eşit (İlçe Belirsizliği: 0)'
        : `İl CB Uyumlama (IPF): ${pDistSim.ipfIterations} adım (maks hata %${pDistSim.ipfMaxErrPct.toFixed(3)})`;

    const winHtml = presSim.candidates
      .filter((c) => (pDistSim.districtWinnersCount[c.id] || 0) > 0)
      .sort((a, b) => (pDistSim.districtWinnersCount[b.id] || 0) - (pDistSim.districtWinnersCount[a.id] || 0))
      .map(
        (c) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-violet-200 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${c.color}"></span>
            <span>${escapeHtml(c.name)}: ${pDistSim.districtWinnersCount[c.id]}</span>
          </span>
        `
      )
      .join('');

    document.getElementById('districtDemoStatsBar').innerHTML = `
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-bold text-violet-950">İlçe CB Birincilikleri:</span>
        ${winHtml}
      </div>
      <span class="font-semibold text-violet-900">${ipfDesc}</span>
    `;

    const dHead = document.getElementById('provinceDistrictsTableHead');
    if (dHead) {
      const cCols = presSim.candidates
        .map((c) => `<th class="py-1.5 px-2 text-right whitespace-nowrap">${escapeHtml(c.name)}</th>`)
        .join('');
      dHead.innerHTML = `
        <tr>
          <th class="py-1.5 px-2.5">İlçe</th>
          ${hasRegions ? '<th class="py-1.5 px-2">Bölge</th>' : ''}
          <th class="py-1.5 px-2 text-right">Geçerli Oy</th>
          <th class="py-1.5 px-2">1. Aday</th>
          ${cCols}
        </tr>
      `;
    }

    const tbody = document.getElementById('provinceDistrictsTableBody');
    const sortedDistricts = pDistSim.districts
      .slice()
      .sort((a, b) => {
        if (selRegDistSet) {
          const inA = selRegDistSet.has(a.id) ? 0 : 1;
          const inB = selRegDistSet.has(b.id) ? 0 : 1;
          if (inA !== inB) return inA - inB;
        }
        return (b.votes - a.votes) || a.name.localeCompare(b.name, 'tr-TR');
      });

    const rowsHtml = sortedDistricts
      .map((dist) => {
        const r = pDistSim.districtResults[dist.id];
        const winC = presSim.candById[r.winnerId];
        const isSelected = dist.id === state.selectedDistrictId;
        const inReg = !selRegDistSet || selRegDistSet.has(dist.id);
        const regInfo = hasRegions ? DISTRICT_TO_ELECTORAL_REGION?.[dist.id] : null;
        const vals = presSim.candidates
          .map((c) => `<td class="py-1.5 px-2 text-right ${c.id === r.winnerId ? 'font-bold text-slate-950' : ''}">${(r.simVotes[c.id] || 0).toFixed(1)}</td>`)
          .join('');
        return `
          <tr
            data-dist-row="${dist.id}"
            class="cursor-pointer transition ${
              isSelected
                ? 'bg-violet-100/90 font-semibold'
                : !inReg
                  ? 'opacity-45 hover:opacity-100 hover:bg-slate-50'
                  : selRegDistSet
                    ? 'bg-indigo-50/35 hover:bg-indigo-50/70'
                    : 'hover:bg-slate-50'
            }"
          >
            <td class="py-1.5 px-2.5 whitespace-nowrap font-bold text-slate-900">${escapeHtml(dist.name)}</td>
            ${hasRegions ? `<td class="py-1.5 px-2 whitespace-nowrap"><span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">${regInfo ? escapeHtml(regInfo.shortName) : '—'}</span></td>` : ''}
            <td class="py-1.5 px-2 text-right text-slate-500">${presValidVotesText(r.turnout, dist.votes)}</td>
            <td class="py-1.5 px-2 whitespace-nowrap">
              <span class="inline-flex items-center gap-1 font-bold text-slate-900">
                <span class="w-2 h-2 rounded-full" style="background:${winC.color}"></span>
                ${escapeHtml(winC.name)}
              </span>
            </td>
            ${vals}
          </tr>
        `;
      })
      .join('');

    const chk = pDistSim.weightedProvinceCheck;
    const pt = pDistSim.provTargetVotes;
    const chkCols = presSim.candidates
      .map((c) => `<td class="py-1.5 px-2 text-right">${(chk[c.id] || 0).toFixed(2)}</td>`)
      .join('');
    const ptCols = presSim.candidates
      .map((c) => `<td class="py-1 px-2 text-right">${(pt[c.id] || 0).toFixed(2)}</td>`)
      .join('');

    tbody.innerHTML =
      rowsHtml +
      `
      <tr class="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300">
        <td class="py-1.5 px-2.5" ${hasRegions ? 'colspan="2"' : ''}>${pDistSim.districts.length} İlçe CB Ort. (IPF)</td>
        <td class="py-1.5 px-2 text-right">${pDistSim.totalVotes.toLocaleString('tr-TR')}</td>
        <td class="py-1.5 px-2 text-[10px] text-emerald-700">İl CB Uyumlu ✓</td>
        ${chkCols}
      </tr>
      <tr class="bg-violet-50/50 text-[10.5px] font-semibold text-violet-950">
        <td class="py-1 px-2.5" colspan="${hasRegions ? 4 : 3}">${escapeHtml(pDistSim.provName)} İl CB Hedefi (Referans)</td>
        ${ptCols}
      </tr>
      `;

    card._lastContentSig = distContentSig;
    card._lastSelectedDid = state.selectedDistrictId;
    card._distSelCls = 'cursor-pointer transition bg-violet-100/90 font-semibold';
    return;
  }

  // Özet istatistik şeridi (IPF metni)
  const ipfDesc = distSim.isPlaceholder && distSim.districtUncertainty === 0
    ? 'İl Ortalamasına Birebir Eşit (İlçe Belirsizliği: 0)'
    : distSim.hasMultiMemberVoteGroup
      ? `2 Aşamalı IPF: ${distSim.ipfStage1Iterations}+${distSim.ipfStage2Iterations} adım (maks hata %${distSim.ipfMaxErrPct.toFixed(3)})`
      : `İl Uyumlama (IPF): ${distSim.ipfIterations} adım (maks hata %${distSim.ipfMaxErrPct.toFixed(3)})`;

  const isAllianceDistTbl = state.tableEntityMode === 'alliance' && typeof evaluateRegionAllianceBlocks === 'function';

  if (isAllianceDistTbl) {
    const simBlocks = getSimTableAllianceBlocks(sim).blocks;
    const top6BlockCols = evaluateRegionAllianceBlocks(distSim.provTargetVotes, null, null, simBlocks)
      .ranked.filter((x) => x.id !== 'solo_diger')
      .slice(0, 6)
      .map((x) => x.block);

    const distHeadRestore = document.getElementById('provinceDistrictsTableHead');
    if (distHeadRestore) {
      distHeadRestore.innerHTML = `
        <tr>
          <th class="py-1.5 px-2.5">İlçe</th>
          ${hasRegions ? '<th class="py-1.5 px-2">Bölge</th>' : ''}
          <th class="py-1.5 px-2 text-right">Geçerli Oy</th>
          <th class="py-1.5 px-2">1. İttifak</th>
          ${top6BlockCols.map((b) => `<th class="py-1.5 px-2 text-right" title="${escapeHtml(b.members.map((m) => getPartyMeta(m).short).join(' + '))}">${escapeHtml(b.short)}</th>`).join('')}
        </tr>
      `;
    }

    const evalByDistId = {};
    const blockWinCounts = {};
    let flippedCount = 0;
    for (const dist of distSim.districts) {
      const r = distSim.districtResults[dist.id];
      const ev = evaluateRegionAllianceBlocks(r.simVotes, r.effBase, null, simBlocks);
      evalByDistId[dist.id] = ev;
      if (ev.winner) blockWinCounts[ev.winner.id] = (blockWinCounts[ev.winner.id] || 0) + 1;
      if (ev.flipped) flippedCount++;
    }

    const winnersHtml = simBlocks
      .filter((b) => !uiIsDigerId(b.id) && (blockWinCounts[b.id] || 0) > 0)
      .sort((a, b) => (blockWinCounts[b.id] || 0) - (blockWinCounts[a.id] || 0))
      .map(
        (b) => `
          <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-amber-200 font-bold text-slate-800">
            <span class="w-2 h-2 rounded-full" style="background:${b.color}"></span>
            <span>${escapeHtml(b.short)}: ${blockWinCounts[b.id]}</span>
          </span>
        `
      )
      .join('');

    document.getElementById('districtDemoStatsBar').innerHTML = `
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-bold text-amber-950">İlçe İttifak Birincilikleri:</span>
        ${winnersHtml}
        <span class="text-amber-300">|</span>
        <span>El Değiştiren: <strong>${flippedCount} / ${distSim.districts.length}</strong></span>
      </div>
      <span class="font-semibold text-amber-900">${ipfDesc}</span>
    `;

    const tbody = document.getElementById('provinceDistrictsTableBody');
    const sortedDistricts = distSim.districts
      .slice()
      .sort((a, b) => {
        if (selRegDistSet) {
          const inA = selRegDistSet.has(a.id) ? 0 : 1;
          const inB = selRegDistSet.has(b.id) ? 0 : 1;
          if (inA !== inB) return inA - inB;
        }
        return (b.votes - a.votes) || a.name.localeCompare(b.name, 'tr-TR');
      });

    const rowsHtml = sortedDistricts
      .map((dist) => {
        const r = distSim.districtResults[dist.id];
        const ev = evalByDistId[dist.id];
        const winB = ev.winner?.block;
        const valById = Object.fromEntries(ev.ranked.map((x) => [x.id, x.val]));
        const isSelected = dist.id === state.selectedDistrictId;
        const inReg = !selRegDistSet || selRegDistSet.has(dist.id);
        const regInfo = hasRegions ? DISTRICT_TO_ELECTORAL_REGION?.[dist.id] : null;
        return `
          <tr
            data-dist-row="${dist.id}"
            class="cursor-pointer transition ${
              isSelected
                ? 'bg-amber-100/90 font-semibold'
                : !inReg
                  ? 'opacity-45 hover:opacity-100 hover:bg-slate-50'
                  : selRegDistSet
                    ? 'bg-indigo-50/35 hover:bg-indigo-50/70'
                    : 'hover:bg-slate-50'
            }"
          >
            <td class="py-1.5 px-2.5 whitespace-nowrap">
              <span class="font-bold text-slate-900">${escapeHtml(dist.name)}</span>
              ${ev.flipped ? '<span class="ml-1 text-[9px] px-1 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">Değişti</span>' : ''}
            </td>
            ${hasRegions ? `<td class="py-1.5 px-2 whitespace-nowrap"><span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">${regInfo ? escapeHtml(regInfo.shortName) : '—'}</span></td>` : ''}
            <td class="py-1.5 px-2 text-right text-slate-500">${presValidVotesText(null, r.votes ?? dist.votes)}</td>
            <td class="py-1.5 px-2 whitespace-nowrap">
              <span class="inline-flex items-center gap-1 font-bold text-slate-900">
                <span class="w-2 h-2 rounded-full" style="background:${winB?.color || '#94a3b8'}"></span>
                ${escapeHtml(winB?.short || '—')}
              </span>
            </td>
            ${top6BlockCols.map((b) => `<td class="py-1.5 px-2 text-right">${(valById[b.id] || 0).toFixed(1)}</td>`).join('')}
          </tr>
        `;
      })
      .join('');

    const chk = distSim.weightedProvinceCheck;
    const pt = distSim.provTargetVotes;
    const chkSum = (b) => b.members.reduce((acc, m) => acc + (chk[m] || 0), 0);
    const ptSum = (b) => b.members.reduce((acc, m) => acc + (pt[m] || 0), 0);
    const footerHtml = `
      <tr class="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300">
        <td class="py-1.5 px-2.5" ${hasRegions ? 'colspan="2"' : ''}>${distSim.districts.length} İlçe Ort. (IPF)</td>
        <td class="py-1.5 px-2 text-right">${distSim.totalVotes.toLocaleString('tr-TR')}</td>
        <td class="py-1.5 px-2 text-[10px] text-emerald-700">İl Uyumlu ✓</td>
        ${top6BlockCols.map((b) => `<td class="py-1.5 px-2 text-right">${chkSum(b).toFixed(2)}</td>`).join('')}
      </tr>
      <tr class="bg-amber-50/50 text-[10.5px] font-semibold text-amber-950">
        <td class="py-1 px-2.5" colspan="${hasRegions ? 4 : 3}">${escapeHtml(distSim.provName)} İl Hedefi (Referans)</td>
        ${top6BlockCols.map((b) => `<td class="py-1 px-2 text-right">${ptSum(b).toFixed(2)}</td>`).join('')}
      </tr>
    `;

    tbody.innerHTML = rowsHtml + footerHtml;

    card._lastContentSig = distContentSig;
    card._lastSelectedDid = state.selectedDistrictId;
    card._distSelCls = 'cursor-pointer transition bg-amber-100/90 font-semibold';
    return;
  }

  // Milletvekili görünümü ilçe tablosu başlıkları (en yüksek oy alan 6 aktif parti dinamik)
  const top6DistCols = getActiveParties()
    .filter((p) => p.id !== 'diger')
    .sort((a, b) => (distSim.provTargetVotes?.[b.id] || 0) - (distSim.provTargetVotes?.[a.id] || 0))
    .slice(0, 6);

  const distHeadRestore = document.getElementById('provinceDistrictsTableHead');
  if (distHeadRestore) {
    distHeadRestore.innerHTML = `
      <tr>
        <th class="py-1.5 px-2.5">İlçe</th>
        ${hasRegions ? '<th class="py-1.5 px-2">Bölge</th>' : ''}
        <th class="py-1.5 px-2 text-right">Geçerli Oy</th>
        <th class="py-1.5 px-2">1. Parti</th>
        ${top6DistCols.map((p) => `<th class="py-1.5 px-2 text-right">${escapeHtml(p.short)}</th>`).join('')}
      </tr>
    `;
  }

  const winnersHtml = getActiveParties().filter((p) => !uiIsDigerId(p.id) && (distSim.districtWinnersCount[p.id] || 0) > 0)
    .sort((a, b) => distSim.districtWinnersCount[b.id] - distSim.districtWinnersCount[a.id])
    .map(
      (p) => `
        <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-amber-200 font-bold text-slate-800">
          <span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>
          <span>${p.short}: ${distSim.districtWinnersCount[p.id]}</span>
        </span>
      `
    )
    .join('');

  document.getElementById('districtDemoStatsBar').innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-bold text-amber-950">İlçe Birincilikleri:</span>
      ${winnersHtml}
      <span class="text-amber-300">|</span>
      <span>El Değiştiren: <strong>${distSim.flippedDistricts.length} / ${distSim.districts.length}</strong></span>
    </div>
    <span class="font-semibold text-amber-900">${ipfDesc}</span>
  `;

  // İlçeler karşılaştırma tablosu + İl Uyumlama doğrulama satırı
  const tbody = document.getElementById('provinceDistrictsTableBody');
  const sortedDistricts = distSim.districts
    .slice()
    .sort((a, b) => {
      if (selRegDistSet) {
        const inA = selRegDistSet.has(a.id) ? 0 : 1;
        const inB = selRegDistSet.has(b.id) ? 0 : 1;
        if (inA !== inB) return inA - inB;
      }
      return (b.votes - a.votes) || a.name.localeCompare(b.name, 'tr-TR');
    });

  const rowsHtml = sortedDistricts
    .map((dist) => {
      const r = distSim.districtResults[dist.id];
      const winP = getPartyMeta(r.winnerId);
      const isSelected = dist.id === state.selectedDistrictId;
      const inReg = !selRegDistSet || selRegDistSet.has(dist.id);
      const regInfo = hasRegions ? DISTRICT_TO_ELECTORAL_REGION?.[dist.id] : null;
      return `
        <tr
          data-dist-row="${dist.id}"
          class="cursor-pointer transition ${
            isSelected
              ? 'bg-amber-100/90 font-semibold'
              : !inReg
                ? 'opacity-45 hover:opacity-100 hover:bg-slate-50'
                : selRegDistSet
                  ? 'bg-indigo-50/35 hover:bg-indigo-50/70'
                  : 'hover:bg-slate-50'
          }"
        >
          <td class="py-1.5 px-2.5 whitespace-nowrap">
            <span class="font-bold text-slate-900">${escapeHtml(dist.name)}</span>
            ${r.flipped ? '<span class="ml-1 text-[9px] px-1 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">Değişti</span>' : ''}
          </td>
          ${hasRegions ? `<td class="py-1.5 px-2 whitespace-nowrap"><span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">${regInfo ? escapeHtml(regInfo.shortName) : '—'}</span></td>` : ''}
          <td class="py-1.5 px-2 text-right text-slate-500">${presValidVotesText(null, r.votes ?? dist.votes)}</td>
          <td class="py-1.5 px-2 whitespace-nowrap">
            <span class="inline-flex items-center gap-1 font-bold text-slate-900">
              <span class="w-2 h-2 rounded-full" style="background:${winP.color}"></span>
              ${escapeHtml(winP.short)}
            </span>
          </td>
          ${top6DistCols.map((p) => `<td class="py-1.5 px-2 text-right">${(r.simVotes[p.id] || 0).toFixed(1)}</td>`).join('')}
        </tr>
      `;
    })
    .join('');

  const chk = distSim.weightedProvinceCheck;
  const pt = distSim.provTargetVotes;
  const footerHtml = `
    <tr class="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300">
      <td class="py-1.5 px-2.5" ${hasRegions ? 'colspan="2"' : ''}>${distSim.districts.length} İlçe Ort. (IPF)</td>
      <td class="py-1.5 px-2 text-right">${distSim.totalVotes.toLocaleString('tr-TR')}</td>
      <td class="py-1.5 px-2 text-[10px] text-emerald-700">İl Uyumlu ✓</td>
      ${top6DistCols.map((p) => `<td class="py-1.5 px-2 text-right">${(chk[p.id] || 0).toFixed(2)}</td>`).join('')}
    </tr>
    <tr class="bg-amber-50/50 text-[10.5px] font-semibold text-amber-950">
      <td class="py-1 px-2.5" colspan="${hasRegions ? 4 : 3}">${escapeHtml(distSim.provName)} İl Hedefi (Referans)</td>
      ${top6DistCols.map((p) => `<td class="py-1 px-2 text-right">${(pt[p.id] || 0).toFixed(2)}</td>`).join('')}
    </tr>
  `;

  tbody.innerHTML = rowsHtml + footerHtml;
  card._lastContentSig = distContentSig;
  card._lastSelectedDid = state.selectedDistrictId;
  card._distSelCls = 'cursor-pointer transition bg-amber-100/90 font-semibold';
}

/*************************************************************************
 * SİMÜLASYON İÇİ ETKİLEŞİMLİ KOALİSYON KURUCU (301 / 360 / 400)
 *************************************************************************/
function solveSimMinimalCoalitions(seatItems) {
  const active = (seatItems || [])
    .filter((it) => it.seats > 0 && it.id !== 'diger');
  const min301 = [];
  const min360 = [];
  if (active.length === 0) return { min301, min360 };

  // Aynı ittifaktaki partileri tek bölünmez blok olarak birleştir ki hazır öneriler ittifakı bölmesin
  const validById = Object.fromEntries(active.map((it) => [it.id, it]));
  const unitMap = getCoalitionAllianceUnitMap(validById);
  const seenUnit = new Set();
  const units = [];
  for (const it of active) {
    const aUnit = unitMap[it.id];
    if (aUnit) {
      if (seenUnit.has(aUnit.id)) continue;
      seenUnit.add(aUnit.id);
      const memItems = aUnit.members.map((id) => validById[id]).filter(Boolean);
      if (memItems.length === 0) continue;
      units.push({
        members: memItems,
        seats: memItems.reduce((s, m) => s + (m.seats || 0), 0),
        pct: memItems.reduce((s, m) => s + (m.pct || 0), 0),
      });
    } else {
      units.push({
        members: [it],
        seats: it.seats || 0,
        pct: it.pct || 0,
      });
    }
    if (units.length >= 16) break;
  }

  const N = units.length;
  if (N === 0) return { min301, min360 };

  const totalMasks = 1 << N;
  const hits301 = [];
  const hits360 = [];

  for (let mask = 1; mask < totalMasks; mask++) {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < N; i++) {
      if (mask & (1 << i)) {
        sum += units[i].seats;
        count++;
      }
    }
    if (sum >= 301) hits301.push({ mask, sum, count });
    if (sum >= 360) hits360.push({ mask, sum, count });
  }

  const extractMinimal = (hits, limit) => {
    hits.sort((a, b) => a.count - b.count || a.sum - b.sum);
    const minimal = [];
    for (const h of hits) {
      let hasSmallerSubset = false;
      for (const m of minimal) {
        if ((h.mask & m.mask) === m.mask) {
          hasSmallerSubset = true;
          break;
        }
      }
      if (!hasSmallerSubset) {
        const members = [];
        let pctSum = 0;
        for (let i = 0; i < N; i++) {
          if (h.mask & (1 << i)) {
            for (const m of units[i].members) {
              members.push(m);
            }
            pctSum += units[i].pct || 0;
          }
        }
        minimal.push({ mask: h.mask, sum: h.sum, pctSum, count: h.count, members });
        if (minimal.length >= limit * 4) break;
      }
    }
    minimal.sort((a, b) => a.count - b.count || a.sum - b.sum);
    return minimal.slice(0, limit);
  };

  return {
    min301: extractMinimal(hits301, 4),
    min360: extractMinimal(hits360, 3),
  };
}

function buildCoalitionMiniChartHtml(selected, sumSeats, sumPct, opts = null) {
  const mode = state.simCoalitionChartMode === 'radar' ? 'radar' : 'donut';
  const titleTxt = (opts && opts.title) || 'Seçili Blok Pay Dağılımı';
  const subTxt = (opts && opts.subtitle) || 'Partilerin koalisyon içi oy ve sandalye payları';
  const accentDot = opts && opts.accentColor
    ? `<span class="w-2 h-2 rounded-full shrink-0 inline-block mr-1" style="background:${opts.accentColor}"></span>`
    : '';
  const modeBtnCls = (active) =>
    active
      ? 'px-2 py-0.5 rounded-md font-bold bg-slate-900 text-white transition cursor-pointer'
      : 'px-2 py-0.5 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';

  const headerHtml = `
    <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
      <div class="min-w-0">
        <div class="text-xs font-extrabold text-slate-900 leading-tight inline-flex items-center">${accentDot}${escapeHtml(titleTxt)}</div>
        <div class="text-[10px] text-slate-500">${escapeHtml(subTxt)}</div>
      </div>
      <div class="inline-flex ui-segmented text-[10px] shrink-0" role="group" aria-label="Koalisyon grafik görünümü">
        <button type="button" data-sim-coal-chart-mode="donut" aria-pressed="${mode === 'donut' ? 'true' : 'false'}" class="${modeBtnCls(mode === 'donut')}">Pasta</button>
        <button type="button" data-sim-coal-chart-mode="radar" aria-pressed="${mode === 'radar' ? 'true' : 'false'}" class="${modeBtnCls(mode === 'radar')}">Radar</button>
      </div>
    </div>
  `;

  if (!Array.isArray(selected) || selected.length === 0) {
    return `
      ${headerHtml}
      <div class="flex items-center justify-center gap-3 py-5 text-slate-400">
        <svg viewBox="0 0 64 64" class="w-12 h-12 shrink-0" aria-hidden="true">
          <circle cx="32" cy="32" r="24" fill="none" stroke="#e2e8f0" stroke-width="8" />
          <circle cx="32" cy="32" r="24" fill="none" stroke="#cbd5e1" stroke-width="8" stroke-dasharray="18 14" stroke-linecap="round" />
        </svg>
        <div class="text-[11px] font-semibold">Grafiği görmek için en az bir parti seçin.</div>
      </div>
    `;
  }

  const enriched = selected.map((it) => {
    const seatShare = sumSeats > 0 ? (it.seats / sumSeats) * 100 : 0;
    const voteShare = sumPct > 0 ? (it.pct / sumPct) * 100 : 0;
    return {
      ...it,
      seatShare,
      voteShare,
      diffPt: seatShare - voteShare,
    };
  });

  const legendRowsHtml = enriched
    .map((it) => {
      const diffCls =
        it.diffPt > 0.25 ? 'text-emerald-700' : it.diffPt < -0.25 ? 'text-rose-700' : 'text-slate-400';
      const diffStr =
        Math.abs(it.diffPt) < 0.05
          ? '0,0'
          : `${it.diffPt > 0 ? '+' : '−'}${Math.abs(it.diffPt).toFixed(1).replace('.', ',')}`;
      return `
        <div class="flex items-center justify-between gap-2 text-[10.5px] py-0.5 tabular-nums">
          <span class="inline-flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${it.color}"></span>
            <span class="font-bold text-slate-800 truncate">${escapeHtml(it.name)}</span>
          </span>
          <span class="inline-flex items-center gap-2 shrink-0 text-[10px]">
            <span class="text-indigo-700 font-extrabold" title="${escapeHtml(`${it.name}: Blok içi sandalye payı %${it.seatShare.toFixed(1)} (${it.seats} MV)`)}">${it.seatShare.toFixed(1).replace('.', ',')}% MV</span>
            <span class="text-sky-700 font-bold" title="${escapeHtml(`${it.name}: Blok içi oy payı %${it.voteShare.toFixed(1)} (ulusal %${it.pct.toFixed(1)})`)}">${it.voteShare.toFixed(1).replace('.', ',')}% oy</span>
            <span class="font-bold ${diffCls} w-10 text-right" title="Sandalye payı − Oy payı farkı (temsil verimliliği)">${diffStr}</span>
          </span>
        </div>
      `;
    })
    .join('');

  if (mode === 'donut') {
    const r = 30;
    const circ = 2 * Math.PI * r;
    const buildRing = (items, valueKey, centerTop, centerSub, ariaLabel) => {
      let offset = 0;
      const total = items.reduce((acc, x) => acc + Math.max(0, x[valueKey] || 0), 0);
      const segs = items
        .filter((x) => (x[valueKey] || 0) > 0 && total > 0)
        .map((x) => {
          const frac = x[valueKey] / total;
          const len = Math.max(0, frac * circ);
          const dashOff = -offset;
          offset += len;
          const tip =
            valueKey === 'seats'
              ? `${x.name}: ${x.seats} MV (blok içi %${x.seatShare.toFixed(1)})`
              : `${x.name}: ulusal %${x.pct.toFixed(1)} (blok içi %${x.voteShare.toFixed(1)})`;
          return `<circle class="coal-donut-seg" cx="44" cy="44" r="${r}" fill="none" stroke="${x.color}" stroke-width="11" stroke-dasharray="${len.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${dashOff.toFixed(2)}"><title>${escapeHtml(tip)}</title></circle>`;
        })
        .join('');
      return `
        <div class="flex flex-col items-center gap-1">
          <svg viewBox="0 0 88 88" class="w-[88px] h-[88px] shrink-0" role="img" aria-label="${escapeHtml(ariaLabel)}">
            <circle cx="44" cy="44" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="11" />
            <g transform="rotate(-90 44 44)">${segs}</g>
            <text x="44" y="42" text-anchor="middle" font-size="12.5" font-weight="900" fill="#0f172a" style="font-variant-numeric:tabular-nums">${escapeHtml(centerTop)}</text>
            <text x="44" y="54" text-anchor="middle" font-size="7.5" font-weight="700" fill="#64748b">${escapeHtml(centerSub)}</text>
          </svg>
        </div>
      `;
    };

    const seatDonut = buildRing(
      enriched,
      'seats',
      `${((sumSeats / 600) * 100).toFixed(1).replace('.', ',')}%`,
      `${sumSeats} MV`,
      'Seçili koalisyon partilerinin sandalye payı pasta grafiği'
    );
    const voteDonut = buildRing(
      enriched,
      'pct',
      `%${sumPct.toFixed(1).replace('.', ',')}`,
      'Ulusal Oy',
      'Seçili koalisyon partilerinin oy payı pasta grafiği'
    );

    return `
      ${headerHtml}
      <div class="coal-chart-enter grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2">
        <div class="md:col-span-5 flex items-center justify-center gap-4">
          <div class="flex flex-col items-center">
            ${seatDonut}
            <span class="text-[10px] font-extrabold text-indigo-800 mt-0.5">Sandalye Payı</span>
          </div>
          <div class="flex flex-col items-center">
            ${voteDonut}
            <span class="text-[10px] font-extrabold text-sky-800 mt-0.5">Oy Payı</span>
          </div>
        </div>
        <div class="md:col-span-7 space-y-0.5 max-h-[120px] overflow-y-auto custom-scroll pr-1">
          <div class="flex items-center justify-between text-[9.5px] font-bold text-slate-400 uppercase tracking-wide pb-0.5 border-b border-slate-100">
            <span>Parti</span>
            <span class="inline-flex items-center gap-2">
              <span>Sandalye</span>
              <span>Oy</span>
              <span class="w-10 text-right">Fark</span>
            </span>
          </div>
          ${legendRowsHtml}
        </div>
      </div>
    `;
  }

  // Radar görünümü (3+ partide çokgen radar, 1–2 partide karşılaştırmalı yatay bar)
  const radarLegendHtml = `
    <div class="flex items-center gap-3 text-[10px] font-bold pb-1">
      <span class="inline-flex items-center gap-1 text-indigo-800">
        <span class="w-2.5 h-2 rounded-xs bg-indigo-500/80 border border-indigo-600 inline-block"></span>
        <span>Sandalye Payı %</span>
      </span>
      <span class="inline-flex items-center gap-1 text-sky-800">
        <span class="w-2.5 h-2 rounded-xs bg-sky-400/50 border border-dashed border-sky-600 inline-block"></span>
        <span>Oy Payı %</span>
      </span>
    </div>
  `;

  if (enriched.length < 3) {
    const barsHtml = enriched
      .map(
        (it) => `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10.5px] font-bold text-slate-800">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-2.5 h-2.5 rounded-full" style="background:${it.color}"></span>
                <span>${escapeHtml(it.name)}</span>
              </span>
              <span class="text-[10px] tabular-nums">
                <span class="text-indigo-700 font-extrabold">%${it.seatShare.toFixed(1).replace('.', ',')} MV</span>
                <span class="text-slate-300 mx-1">·</span>
                <span class="text-sky-700 font-bold">%${it.voteShare.toFixed(1).replace('.', ',')} oy</span>
              </span>
            </div>
            <div class="space-y-0.5">
              <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div class="h-full rounded-full bg-indigo-500 transition-all duration-300" style="width:${Math.min(100, it.seatShare).toFixed(1)}%"></div>
              </div>
              <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div class="h-full rounded-full bg-sky-400 transition-all duration-300" style="width:${Math.min(100, it.voteShare).toFixed(1)}%"></div>
              </div>
            </div>
          </div>
        `
      )
      .join('');
    return `
      ${headerHtml}
      <div class="coal-chart-enter grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2">
        <div class="md:col-span-6 space-y-2">
          ${radarLegendHtml}
          ${barsHtml}
          <div class="text-[9.5px] text-slate-400 font-semibold">Çokgen radar görünümü için en az 3 parti seçin.</div>
        </div>
        <div class="md:col-span-6 space-y-0.5">
          ${legendRowsHtml}
        </div>
      </div>
    `;
  }

  const n = enriched.length;
  const cx = 110;
  const cy = 92;
  const maxR = 58;
  const maxMetric = Math.max(
    10,
    ...enriched.map((x) => Math.max(x.seatShare, x.voteShare))
  );
  const scaleMax = Math.min(100, Math.ceil(maxMetric / 10) * 10);

  const ptAt = (idx, val) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    const r = (Math.max(0, Math.min(scaleMax, val)) / scaleMax) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const gridRings = [0.333, 0.666, 1]
    .map((f) => {
      const pts = enriched
        .map((_, i) => ptAt(i, scaleMax * f).map((v) => v.toFixed(1)).join(','))
        .join(' ');
      return `<polygon points="${pts}" fill="none" stroke="${f === 1 ? '#cbd5e1' : '#e2e8f0'}" stroke-width="0.9" />`;
    })
    .join('');

  const spokesAndLabels = enriched
    .map((it, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const [ox, oy] = ptAt(i, scaleMax);
      const lx = cx + (maxR + 17) * Math.cos(angle);
      const ly = cy + (maxR + 15) * Math.sin(angle);
      const anchor = Math.abs(Math.cos(angle)) < 0.25 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end';
      return `
        <line x1="${cx}" y1="${cy}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.9" />
        <text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}" font-size="8.6" font-weight="800" fill="${it.color}">${escapeHtml(it.name)}</text>
      `;
    })
    .join('');

  const votePts = enriched.map((it, i) => ptAt(i, it.voteShare).map((v) => v.toFixed(1)).join(',')).join(' ');
  const seatPts = enriched.map((it, i) => ptAt(i, it.seatShare).map((v) => v.toFixed(1)).join(',')).join(' ');

  const voteDots = enriched
    .map((it, i) => {
      const [x, y] = ptAt(i, it.voteShare);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#0284c7" stroke="#ffffff" stroke-width="0.9"><title>${escapeHtml(`${it.name} · Oy Payı: %${it.voteShare.toFixed(1)} (ulusal %${it.pct.toFixed(1)})`)}</title></circle>`;
    })
    .join('');
  const seatDots = enriched
    .map((it, i) => {
      const [x, y] = ptAt(i, it.seatShare);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="#4f46e5" stroke="#ffffff" stroke-width="1"><title>${escapeHtml(`${it.name} · Sandalye Payı: %${it.seatShare.toFixed(1)} (${it.seats} MV)`)}</title></circle>`;
    })
    .join('');

  return `
    ${headerHtml}
    <div class="coal-chart-enter grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2">
      <div class="md:col-span-5 flex flex-col items-center">
        <svg viewBox="0 0 220 184" class="w-full max-w-[210px] h-[165px]" role="img" aria-label="Seçili koalisyon partilerinin oy ve sandalye payı radar grafiği">
          ${gridRings}
          ${spokesAndLabels}
          <text x="${cx + 3}" y="${(cy - maxR + 8).toFixed(1)}" font-size="6.8" font-weight="700" fill="#94a3b8">%${scaleMax}</text>
          <polygon class="coal-radar-poly" points="${votePts}" fill="rgba(14,165,233,0.16)" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="3 2" />
          <polygon class="coal-radar-poly" points="${seatPts}" fill="rgba(79,70,229,0.20)" stroke="#4f46e5" stroke-width="1.8" />
          ${voteDots}
          ${seatDots}
        </svg>
        ${radarLegendHtml}
      </div>
      <div class="md:col-span-7 space-y-0.5 max-h-[140px] overflow-y-auto custom-scroll pr-1">
        <div class="flex items-center justify-between text-[9.5px] font-bold text-slate-400 uppercase tracking-wide pb-0.5 border-b border-slate-100">
          <span>Parti</span>
          <span class="inline-flex items-center gap-2">
            <span>Sandalye</span>
            <span>Oy</span>
            <span class="w-10 text-right">Fark</span>
          </span>
        </div>
        ${legendRowsHtml}
      </div>
    </div>
  `;
}

function formatSignedPctPt(v, decimals = 1) {
  const n = Number(v) || 0;
  if (Math.abs(n) < 1e-6) return `${(0).toFixed(decimals).replace('.', ',')} %p`;
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(decimals).replace('.', ',')} %p`;
}

function formatIntTr(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('tr-TR');
}

function getSwingStudioTierMeta(tierId) {
  if (tierId === 'metropol') return { label: 'Metropol', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
  if (tierId === 'sehir' || tierId === 'ortaSehir') return { label: 'Şehir', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
  if (tierId === 'kucukSehir') return { label: 'Küçük Şehir', cls: 'bg-teal-50 text-teal-800 border-teal-200' };
  if (tierId === 'karma') return { label: 'Karma', cls: 'bg-purple-50 text-purple-800 border-purple-200' };
  return { label: 'Kırsal', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
}

const SWING_REGION_SHORT_LABELS = {
  'Marmara': 'Marmara',
  'Ege': 'Ege',
  'Akdeniz': 'Akdeniz',
  'İç Anadolu': 'İç An.',
  'Karadeniz': 'Karad.',
  'Doğu Anadolu': 'Doğu',
  'Güneydoğu Anadolu': 'G.Doğu',
};

const SWING_TIER_SHORT_LABELS = {
  metropol: 'Metropol',
  sehir: 'Şehir',
  kucukSehir: 'K. Şehir',
  karma: 'Karma',
  kirsal: 'Kırsal',
};

function getSwingRuleList() {
  return Array.isArray(state.simSwingRules) ? state.simSwingRules : [];
}

function getSwingRuleKind(rule) {
  if (rule?.kind === 'turnout') return 'turnout';
  if (rule?.kind === 'cb') return 'cb';
  return 'party';
}

function getSwingRuleScopeMode(rule) {
  if (rule?.scope === 'province' || rule?.scope === 'district') return rule.scope;
  return 'regionDemo';
}

let _swingSortedProvsCache = null;
function getSortedProvincesForSwing() {
  if (_swingSortedProvsCache && _swingSortedProvsCache.length === (typeof PROVINCES !== 'undefined' ? PROVINCES.length : 0)) {
    return _swingSortedProvsCache;
  }
  const list = typeof PROVINCES !== 'undefined' ? PROVINCES.slice() : [];
  list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR'));
  _swingSortedProvsCache = list;
  return list;
}

function getSortedDistrictsForProvinceSwing(provId) {
  const pid = Number(provId);
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  const pDists = allDistData && allDistData[pid] && Array.isArray(allDistData[pid].districts)
    ? allDistData[pid].districts.slice()
    : [];
  pDists.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR'));
  return pDists;
}

const _swingRuleCustomOpen = Object.create(null);
const _swingRuleDistSearch = Object.create(null);
const _swingRuleExtraProv = Object.create(null);
const _swingRuleExtraDist = Object.create(null);

function findDistrictByIdForSwing(distId) {
  const did = typeof distId === 'string' ? distId.trim() : '';
  if (!did) return null;
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  if (!allDistData) return null;
  const guessedProv = Number(did.split('-')[0]);
  if (guessedProv && allDistData[guessedProv]?.districts) {
    const hit = allDistData[guessedProv].districts.find((d) => d.id === did);
    if (hit) return { dist: hit, provId: guessedProv };
  }
  for (const pKey of Object.keys(allDistData)) {
    const list = allDistData[pKey]?.districts;
    if (!Array.isArray(list)) continue;
    const hit = list.find((d) => d.id === did);
    if (hit) return { dist: hit, provId: Number(pKey) };
  }
  return null;
}

function isSwingRuleActive(rule, regions, tiers) {
  if (!rule || rule.enabled === false) return false;
  if (Math.abs(Number(rule.delta) || 0) <= 1e-6) return false;
  const scope = getSwingRuleScopeMode(rule);
  if (scope === 'province') {
    const pid = Number(rule.provinceId);
    const hasBaseProv = Number.isFinite(pid) && pid > 0 && (typeof PROVINCE_MAP === 'undefined' || Boolean(PROVINCE_MAP[pid]));
    const hasExtraDist = Array.isArray(rule.includedDistrictIds) && rule.includedDistrictIds.length > 0;
    return hasBaseProv || hasExtraDist;
  }
  if (scope === 'district') {
    return typeof rule.districtId === 'string' && rule.districtId.trim().length > 0;
  }
  const regOk = Array.isArray(rule.regions) && rule.regions.some((r) => regions.includes(r));
  const inProvOk = Array.isArray(rule.includedProvinceIds) && rule.includedProvinceIds.length > 0;
  const tierOk = Array.isArray(rule.tiers) && rule.tiers.some((t) => tiers.some((x) => x.id === t));
  return tierOk && (regOk || inProvOk);
}

function computeSwingRuleScopeCounts(rule) {
  const scope = getSwingRuleScopeMode(rule);
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;

  if (scope === 'province') {
    const pid = Number(rule?.provinceId);
    const exDistSet = new Set(Array.isArray(rule?.excludedDistrictIds) ? rule.excludedDistrictIds : []);
    const inDistSet = new Set(Array.isArray(rule?.includedDistrictIds) ? rule.includedDistrictIds : []);
    const matchedProvs = new Set();
    let dists = 0;
    if (Number.isFinite(pid) && pid > 0 && allDistData?.[pid]?.districts) {
      for (const d of allDistData[pid].districts) {
        if (exDistSet.has(d.id) && !inDistSet.has(d.id)) continue;
        matchedProvs.add(pid);
        dists += 1;
      }
    }
    for (const did of inDistSet) {
      const found = findDistrictByIdForSwing(did);
      if (!found) continue;
      if (found.provId === pid && !exDistSet.has(did)) continue;
      matchedProvs.add(found.provId);
      dists += 1;
    }
    return { provs: matchedProvs.size, dists };
  }

  if (scope === 'district') {
    const did = typeof rule?.districtId === 'string' ? rule.districtId.trim() : '';
    if (!did) return { provs: 0, dists: 0 };
    return findDistrictByIdForSwing(did) ? { provs: 1, dists: 1 } : { provs: 0, dists: 0 };
  }

  const regSet = new Set(Array.isArray(rule?.regions) ? rule.regions : []);
  const exProvSet = new Set(Array.isArray(rule?.excludedProvinceIds) ? rule.excludedProvinceIds.map(Number) : []);
  const inProvSet = new Set(Array.isArray(rule?.includedProvinceIds) ? rule.includedProvinceIds.map(Number) : []);
  const tierSet = new Set(Array.isArray(rule?.tiers) ? rule.tiers : []);
  if (tierSet.size === 0 || (regSet.size === 0 && inProvSet.size === 0)) return { provs: 0, dists: 0 };

  let provs = 0;
  let dists = 0;
  for (const prov of PROVINCES) {
    const pid = Number(prov.id);
    const inExtra = inProvSet.has(pid);
    const inBase = regSet.has(prov.region || 'Marmara') && !exProvSet.has(pid);
    if (!inExtra && !inBase) continue;
    const pData = allDistData && allDistData[pid];
    const pDists = pData && Array.isArray(pData.districts) ? pData.districts : null;
    if (!pDists) continue;
    let matchedInProv = 0;
    for (const dist of pDists) {
      const tid = typeof getDistrictDemographicTierId === 'function'
        ? getDistrictDemographicTierId(dist)
        : 'kirsal';
      if (tierSet.has(tid)) matchedInProv += 1;
    }
    if (matchedInProv > 0) {
      provs += 1;
      dists += matchedInProv;
    }
  }
  return { provs, dists };
}

function renderSimSwingStudioShell(opts = null) {
  const bodyEl = document.getElementById('simSwingStudioBody');
  const toggleBtn = document.getElementById('simSwingStudioToggleBtn');
  const pillEl = document.getElementById('simSwingStudioSummaryPill');
  if (!bodyEl || !toggleBtn) return;

  const isOpen = state.simSwingStudioOpen !== false;
  bodyEl.classList.toggle('is-open', isOpen);
  bodyEl.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
  toggleBtn.classList.toggle('is-open', isOpen);
  toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

  if (pillEl) {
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
    const rules = getSwingRuleList();
    const activeCount = rules.filter((r) => isSwingRuleActive(r, regions, tiers)).length;
    const simSummary = !state.simDirty && state.simHasRun && state.sim?.swingStudioSummary ? state.sim.swingStudioSummary : null;
    const presSummary = !state.simDirty && state.simHasRun && state.presSim?.swingStudioSummary ? state.presSim.swingStudioSummary : null;
    const totalAppliedRules = (simSummary?.active ? simSummary.ruleCount || 0 : 0) + (presSummary?.active ? presSummary.ruleCount || 0 : 0);
    if (totalAppliedRules > 0) {
      const affDist = Math.max(simSummary?.affectedDistricts || 0, presSummary?.affectedDistricts || 0);
      pillEl.textContent = `${totalAppliedRules} kural · ${affDist} ilçe`;
    } else if (activeCount > 0) {
      pillEl.textContent = `${activeCount} aktif`;
    } else {
      pillEl.textContent = `${rules.length} kural`;
    }
  }

  if (!opts || !opts.skipTierStrip) {
    renderDemoTierSummaryStrip();
  }
}

function getAllDistrictDemoRows() {
  const allDistData = typeof getProvinceDistrictsDataMap === 'function' ? getProvinceDistrictsDataMap() : null;
  if (!allDistData) return [];
  const rows = [];
  for (const prov of PROVINCES) {
    const pData = allDistData[prov.id];
    const pDists = pData && Array.isArray(pData.districts) ? pData.districts : [];
    const region = prov.region || 'Marmara';
    for (const dist of pDists) {
      const votes = Number(dist?.votesBase ?? dist?.votes) || 0;
      const defInfo = typeof getDefaultDistrictDemographicTierInfo === 'function'
        ? getDefaultDistrictDemographicTierInfo(dist)
        : { id: 'kirsal', reason: '', metrics: { density: 0 } };
      const defaultTierId = defInfo.id;
      const tierId = typeof getDistrictDemographicTierId === 'function'
        ? getDistrictDemographicTierId(dist)
        : defaultTierId;
      rows.push({
        id: dist.id,
        name: dist.name || dist.id,
        provId: prov.id,
        provName: prov.name || String(prov.id),
        region,
        votes,
        density: Number(defInfo.metrics?.density) || 0,
        defaultReason: defInfo.reason || '',
        defaultTierId,
        tierId,
        isOverridden: tierId !== defaultTierId,
      });
    }
  }
  return rows;
}

function getDemographicTierCounts(rowsInput = null) {
  const rows = rowsInput || getAllDistrictDemoRows();
  const counts = { total: rows.length, metropol: 0, sehir: 0, kucukSehir: 0, karma: 0, kirsal: 0, overridden: 0 };
  for (const r of rows) {
    if (r.tierId === 'metropol') counts.metropol += 1;
    else if (r.tierId === 'sehir') counts.sehir += 1;
    else if (r.tierId === 'kucukSehir') counts.kucukSehir += 1;
    else if (r.tierId === 'karma') counts.karma += 1;
    else counts.kirsal += 1;
    if (r.isOverridden) counts.overridden += 1;
  }
  return counts;
}

function renderDemoTierSummaryStrip() {
  const el = document.getElementById('simDemoTierSummaryStrip');
  if (!el) return;
  const counts = getDemographicTierCounts();
  const ovBadge = counts.overridden > 0
    ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[9px] font-extrabold tabular-nums">${counts.overridden} özel</span>`
    : '';
  el.innerHTML = `
    <div class="flex items-center justify-between gap-1.5">
      <span class="flex items-center gap-1.5 text-[10px] font-extrabold text-slate-700 min-w-0">
        <span class="truncate">İlçe Kademeleri</span>
        ${ovBadge}
      </span>
      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          data-open-demo-tier-modal="all"
          data-open-demo-tier-view="map"
          class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-900 hover:bg-slate-700 text-white transition shrink-0"
          title="İlçelerin kategorilerini açılan penceredeki harita üzerinde görüp tıklayarak değiştir"
        >
          Harita
        </button>
        <button
          type="button"
          data-open-demo-tier-modal="all"
          data-open-demo-tier-view="list"
          class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition shrink-0"
          title="Metropol, Şehir, Küçük Şehir, Karma ve Kırsal kategorilerindeki ilçeleri listede görüntüle ve değiştir"
        >
          Liste
        </button>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-1 text-[9.5px] tabular-nums">
      <button
        type="button"
        data-open-demo-tier-modal="metropol"
        class="px-2 py-1 rounded-md bg-white hover:bg-indigo-50 border border-indigo-200/80 text-indigo-900 font-bold transition flex items-center justify-between gap-1"
        title="Metropol ilçelerini gör ve düzenle"
      >
        <span class="leading-tight truncate">Metropol</span>
        <span class="text-[11px] font-black">${counts.metropol}</span>
      </button>
      <button
        type="button"
        data-open-demo-tier-modal="sehir"
        class="px-2 py-1 rounded-md bg-white hover:bg-sky-50 border border-sky-200/80 text-sky-900 font-bold transition flex items-center justify-between gap-1"
        title="Şehir ilçelerini gör ve düzenle"
      >
        <span class="leading-tight truncate">Şehir</span>
        <span class="text-[11px] font-black">${counts.sehir}</span>
      </button>
      <button
        type="button"
        data-open-demo-tier-modal="kucukSehir"
        class="px-2 py-1 rounded-md bg-white hover:bg-teal-50 border border-teal-200/80 text-teal-900 font-bold transition flex items-center justify-between gap-1"
        title="Küçük Şehir ilçelerini gör ve düzenle"
      >
        <span class="leading-tight truncate">Küçük Şehir</span>
        <span class="text-[11px] font-black">${counts.kucukSehir}</span>
      </button>
      <button
        type="button"
        data-open-demo-tier-modal="karma"
        class="px-2 py-1 rounded-md bg-white hover:bg-purple-50 border border-purple-200/80 text-purple-900 font-bold transition flex items-center justify-between gap-1"
        title="Karma (kent–kır geçiş) ilçelerini gör ve düzenle"
      >
        <span class="leading-tight truncate">Karma</span>
        <span class="text-[11px] font-black">${counts.karma}</span>
      </button>
      <button
        type="button"
        data-open-demo-tier-modal="kirsal"
        class="col-span-2 px-2 py-1 rounded-md bg-white hover:bg-amber-50 border border-amber-200/80 text-amber-900 font-bold transition flex items-center justify-between gap-1"
        title="Kırsal ilçelerini gör ve düzenle"
      >
        <span class="leading-tight truncate">Kırsal</span>
        <span class="text-[11px] font-black">${counts.kirsal}</span>
      </button>
    </div>
  `;
}

function getFilteredDistrictDemoRows(allRows) {
  const tierFilter = state.demoTierFilterTier || 'all';
  const regionFilter = state.demoTierFilterRegion || 'all';
  const provFilter = state.demoTierFilterProvince || 'all';
  const modOnly = Boolean(state.demoTierModifiedOnly);
  const q = String(state.demoTierSearch || '').trim().toLocaleLowerCase('tr-TR');

  const filtered = [];
  for (const r of allRows) {
    if (tierFilter !== 'all' && r.tierId !== tierFilter) continue;
    if (regionFilter !== 'all' && r.region !== regionFilter) continue;
    if (provFilter !== 'all' && String(r.provId) !== String(provFilter)) continue;
    if (modOnly && !r.isOverridden) continue;
    if (q) {
      const hay = `${r.name} ${r.provName} ${r.region} ${r.provId}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(q)) continue;
    }
    filtered.push(r);
  }
  filtered.sort((a, b) => {
    if (a.provId !== b.provId) return a.provId - b.provId;
    return b.votes - a.votes;
  });
  return filtered;
}

function renderDemoTierEditorModal(opts = null) {
  const modal = document.getElementById('demoTierEditorModal');
  const body = document.getElementById('demoTierModalBody');
  const footerStatus = document.getElementById('demoTierModalFooterStatus');
  if (!modal || !body) return;

  const isOpen = Boolean(state.demoTierModalOpen);
  modal.classList.toggle('hidden', !isOpen);
  if (!isOpen) return;

  const curView = state.demoTierModalView === 'map' ? 'map' : 'list';
  modal.querySelectorAll('[data-dt-modal-view]').forEach((btn) => {
    const active = btn.getAttribute('data-dt-modal-view') === curView;
    btn.className = active
      ? 'px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition'
      : 'px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const regions = typeof SIM_GEO_REGIONS !== 'undefined'
    ? SIM_GEO_REGIONS
    : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];

  if (body.getAttribute('data-demo-tier-built') !== '1') {
    const regionOpts = regions
      .map((reg) => `<option value="${escapeHtml(reg)}">${escapeHtml(reg)}</option>`)
      .join('');
    const provOpts = [...PROVINCES]
      .sort((a, b) => a.id - b.id)
      .map((p) => `<option value="${p.id}">${String(p.id).padStart(2, '0')} · ${escapeHtml(p.name)}</option>`)
      .join('');

    body.innerHTML = `
      <div id="demoTierModalTabs" class="flex flex-wrap items-center gap-1.5 shrink-0"></div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <input
          id="demoTierSearchInput"
          type="search"
          placeholder="İlçe veya il ara..."
          class="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11.5px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400"
        />
        <select id="demoTierRegionSelect" aria-label="Bölge filtresi" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800 max-w-full">
          <option value="all">Tüm Bölgeler</option>
          ${regionOpts}
        </select>
        <select id="demoTierProvinceSelect" aria-label="İl filtresi" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800 max-w-full sm:max-w-[165px]">
          <option value="all">Tüm İller (81)</option>
          ${provOpts}
        </select>
        <label class="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200/90 text-[11px] font-bold text-slate-700 cursor-pointer select-none">
          <input id="demoTierModifiedOnlyChk" type="checkbox" class="rounded border-slate-300 text-amber-600" />
          <span>Sadece değiştirilenler</span>
        </label>
        <button id="demoTierResetAllBtn" type="button" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200/90 transition">
          Varsayılana Sıfırla
        </button>
      </div>
      <div id="demoTierBulkStrip" class="hidden flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-indigo-50/70 border border-indigo-200/80 text-[11px] shrink-0"></div>
      <div id="demoTierListWrap" class="flex-1 min-h-0 overflow-x-auto overflow-y-auto custom-scroll border border-slate-200/90 rounded-[10px]">
        <table class="w-full text-left border-collapse text-[11px]">
          <thead class="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-b border-slate-200 text-[10px] font-extrabold text-slate-600 uppercase tracking-wide">
            <tr>
              <th class="px-3 py-2">İlçe</th>
              <th class="px-2.5 py-2">İl / Bölge</th>
              <th class="px-2.5 py-2 text-right">2023 Oy</th>
              <th class="px-2.5 py-2 text-center">Varsayılan</th>
              <th class="px-3 py-2 text-right">Kategori</th>
            </tr>
          </thead>
          <tbody id="demoTierTableBody" class="divide-y divide-slate-100 bg-white"></tbody>
        </table>
      </div>
      <div id="demoTierMapWrap" class="hidden flex-1 min-h-0 flex flex-col gap-2">
        <div id="demoTierModalBrushBar" class="ui-strip flex flex-wrap items-center gap-1.5 px-2.5 py-2 shrink-0 tabular-nums"></div>
        <div class="map-stage-light relative flex-1 min-h-[260px] w-full rounded-[10px] overflow-hidden border border-slate-200/90">
          <svg id="demoTierModalMapSvg" class="map-svg-elevated w-full h-full block"></svg>
          <div class="map-glass-control absolute top-2.5 right-2.5 flex items-center gap-1 p-1 rounded-[10px] text-[11px] font-bold">
            <button id="dtModalZoomInBtn" type="button" class="w-6 h-6 rounded-md hover:bg-white/70 text-slate-800 flex items-center justify-center transition" title="Yakınlaştır">+</button>
            <button id="dtModalZoomOutBtn" type="button" class="w-6 h-6 rounded-md hover:bg-white/70 text-slate-800 flex items-center justify-center transition" title="Uzaklaştır">−</button>
            <button id="dtModalZoomResetBtn" type="button" class="px-1.5 h-6 rounded-md hover:bg-white/70 text-slate-600 text-[10px] transition" title="Harita yakınlaştırmasını sıfırla">↺</button>
          </div>
          <div id="demoTierModalMapStatus" class="map-glass-control absolute bottom-2.5 left-2.5 text-[10px] font-semibold px-2 py-1 rounded-lg text-slate-700 tabular-nums">
            —
          </div>
        </div>
        <div class="text-[10px] text-slate-500 shrink-0">
          Fare tekerleğiyle yakınlaştırıp sürükleyerek gezinin; ilçeye tıklayarak seçili tıklama moduyla kategorisini değiştirin. Koyu kenarlı ilçeler elle değiştirilenleri gösterir.
        </div>
      </div>
    `;
    body.setAttribute('data-demo-tier-built', '1');
  }

  const listWrap = document.getElementById('demoTierListWrap');
  const mapWrap = document.getElementById('demoTierMapWrap');
  if (listWrap) listWrap.classList.toggle('hidden', curView === 'map');
  if (mapWrap) mapWrap.classList.toggle('hidden', curView !== 'map');

  // Filtre giriş değerlerini senkronla (odaktaki arama kutusunu bozmadan)
  const searchInp = document.getElementById('demoTierSearchInput');
  if (searchInp && document.activeElement !== searchInp) {
    searchInp.value = state.demoTierSearch || '';
  }
  const regSel = document.getElementById('demoTierRegionSelect');
  if (regSel) regSel.value = state.demoTierFilterRegion || 'all';
  const provSel = document.getElementById('demoTierProvinceSelect');
  if (provSel) provSel.value = state.demoTierFilterProvince || 'all';
  const modChk = document.getElementById('demoTierModifiedOnlyChk');
  if (modChk) modChk.checked = Boolean(state.demoTierModifiedOnly);

  const allRows = getAllDistrictDemoRows();
  const counts = getDemographicTierCounts(allRows);
  const filteredRows = getFilteredDistrictDemoRows(allRows);
  const curTier = state.demoTierFilterTier || 'all';

  const resetAllBtn = document.getElementById('demoTierResetAllBtn');
  if (resetAllBtn) {
    resetAllBtn.disabled = counts.overridden === 0;
    resetAllBtn.classList.toggle('opacity-50', counts.overridden === 0);
    resetAllBtn.classList.toggle('cursor-not-allowed', counts.overridden === 0);
  }

  const tabsEl = document.getElementById('demoTierModalTabs');
  if (tabsEl) {
    const tabDefs = [
      { id: 'all', label: 'Tümü', count: counts.total, desc: 'Tüm ilçeler', activeCls: 'bg-slate-900 text-white border-slate-900', idleCls: 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50' },
      { id: 'metropol', label: 'Metropol', count: counts.metropol, desc: 'Büyükşehir çekirdek & yoğun metropol ilçeleri', activeCls: 'bg-indigo-700 text-white border-indigo-700', idleCls: 'bg-indigo-50/70 text-indigo-900 border-indigo-200 hover:bg-indigo-100' },
      { id: 'sehir', label: 'Şehir', count: counts.sehir, desc: 'İl merkezleri, büyük sanayi/turizm ve yoğun kentsel ilçeler', activeCls: 'bg-sky-700 text-white border-sky-700', idleCls: 'bg-sky-50/70 text-sky-900 border-sky-200 hover:bg-sky-100' },
      { id: 'kucukSehir', label: 'Küçük Şehir', count: counts.kucukSehir, desc: 'Küçük il merkezleri, kompakt ilçe/kıyı/ada merkezleri', activeCls: 'bg-teal-600 text-white border-teal-600', idleCls: 'bg-teal-50/70 text-teal-900 border-teal-200 hover:bg-teal-100' },
      { id: 'karma', label: 'Karma', count: counts.karma, desc: 'Kent–kır geçiş, büyükşehir çeper ve geniş alanlı ilçeler', activeCls: 'bg-purple-600 text-white border-purple-600', idleCls: 'bg-purple-50/70 text-purple-900 border-purple-200 hover:bg-purple-100' },
      { id: 'kirsal', label: 'Kırsal', count: counts.kirsal, desc: 'Düşük yoğunluklu ve küçük seçmenli kırsal ilçeler', activeCls: 'bg-amber-600 text-white border-amber-600', idleCls: 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100' },
    ];
    tabsEl.innerHTML = tabDefs
      .map(
        (t) => `
          <button
            type="button"
            data-dt-filter-tier="${t.id}"
            title="${escapeHtml(t.desc)}"
            class="px-2.5 py-1 rounded-lg border text-[11px] font-extrabold tabular-nums transition inline-flex items-center gap-1.5 ${
              curTier === t.id ? t.activeCls : t.idleCls
            }"
          >
            <span>${escapeHtml(t.label)}</span>
            <span class="px-1.5 py-0.2 rounded bg-black/10 text-[10px]">${t.count}</span>
          </button>
        `
      )
      .join('') +
      (counts.overridden > 0
        ? `<span class="ml-auto px-2 py-1 rounded-lg bg-amber-100 text-amber-950 border border-amber-200 text-[10.5px] font-extrabold tabular-nums">${counts.overridden} ilçede özel kategori</span>`
        : `<span class="ml-auto text-[10.5px] text-slate-500 font-semibold">Çok kriterli varsayılan aktif</span>`);
  }

  const bulkEl = document.getElementById('demoTierBulkStrip');
  const hasNarrowFilter =
    (state.demoTierFilterRegion && state.demoTierFilterRegion !== 'all') ||
    (state.demoTierFilterProvince && state.demoTierFilterProvince !== 'all') ||
    String(state.demoTierSearch || '').trim().length > 0;
  if (bulkEl) {
    if (hasNarrowFilter && filteredRows.length > 0) {
      bulkEl.classList.remove('hidden');
      bulkEl.classList.add('flex');
      bulkEl.innerHTML = `
        <span class="font-bold text-indigo-950 tabular-nums">Filtrelenen <strong>${filteredRows.length}</strong> ilçeyi toplu taşı:</span>
        <div class="flex flex-wrap items-center gap-1">
          <button type="button" data-dt-bulk-tier="metropol" class="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-700 hover:text-white text-indigo-800 border border-indigo-200 text-[10.5px] font-extrabold transition">→ Metropol</button>
          <button type="button" data-dt-bulk-tier="sehir" class="px-2 py-0.5 rounded-md bg-white hover:bg-sky-700 hover:text-white text-sky-800 border border-sky-200 text-[10.5px] font-extrabold transition">→ Şehir</button>
          <button type="button" data-dt-bulk-tier="kucukSehir" class="px-2 py-0.5 rounded-md bg-white hover:bg-teal-600 hover:text-white text-teal-800 border border-teal-200 text-[10.5px] font-extrabold transition">→ Küçük Şehir</button>
          <button type="button" data-dt-bulk-tier="karma" class="px-2 py-0.5 rounded-md bg-white hover:bg-purple-600 hover:text-white text-purple-800 border border-purple-200 text-[10.5px] font-extrabold transition">→ Karma</button>
          <button type="button" data-dt-bulk-tier="kirsal" class="px-2 py-0.5 rounded-md bg-white hover:bg-amber-600 hover:text-white text-amber-800 border border-amber-200 text-[10.5px] font-extrabold transition">→ Kırsal</button>
        </div>
      `;
    } else {
      bulkEl.classList.add('hidden');
      bulkEl.classList.remove('flex');
      bulkEl.innerHTML = '';
    }
  }

  const tbody = document.getElementById('demoTierTableBody');
  if (tbody) {
    if (filteredRows.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" class="px-4 py-8 text-center text-slate-500 font-semibold">
            Filtreye uyan ilçe bulunamadı.
          </td>
        </tr>
      `;
    } else {
      const btnBase = 'px-1.5 py-0.5 text-[10px] font-extrabold transition border-r last:border-r-0 border-slate-200';
      tbody.innerHTML = filteredRows
        .map((r) => {
          const defMeta = getSwingStudioTierMeta(r.defaultTierId);
          const ovBadge = r.isOverridden
            ? `<span class="px-1 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[9px] font-extrabold">Özel</span>`
            : '';
          const resetBtn = r.isOverridden
            ? `<button type="button" data-dt-reset-row="${escapeHtml(r.id)}" class="px-1.5 py-0.5 rounded text-[10px] font-bold text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition" title="Varsayılan kategoriye döndür (${escapeHtml(defMeta.label)})">↺</button>`
            : '';
          const reasonTitle = r.defaultReason
            ? ` title="${escapeHtml(r.defaultReason)}${r.density > 0 ? ` · Yoğunluk: ${formatIntTr(r.density)}` : ''}"`
            : '';
          return `
            <tr class="${r.isOverridden ? 'bg-amber-50/35' : 'hover:bg-slate-50/80'}">
              <td class="px-3 py-1.5 font-extrabold text-slate-900 whitespace-nowrap">
                <span class="inline-flex items-center gap-1.5">${escapeHtml(r.name)} ${ovBadge} ${resetBtn}</span>
              </td>
              <td class="px-2.5 py-1.5 whitespace-nowrap">
                <span class="font-bold text-slate-700">${String(r.provId).padStart(2, '0')} ${escapeHtml(r.provName)}</span>
                <span class="text-[10px] text-slate-500 ml-1">${escapeHtml(SWING_REGION_SHORT_LABELS[r.region] || r.region)}</span>
              </td>
              <td class="px-2.5 py-1.5 text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap" title="Seçmen/alan yoğunluğu: ${formatIntTr(r.density)}">
                <div>${formatIntTr(r.votes)}</div>
                ${r.density > 0 ? `<div class="text-[9px] text-slate-400 font-medium">Yoğ. ${formatIntTr(r.density)}</div>` : ''}
              </td>
              <td class="px-2.5 py-1.5 text-center whitespace-nowrap">
                <span class="inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${defMeta.cls}"${reasonTitle}>${escapeHtml(defMeta.label)}</span>
                ${r.defaultReason ? `<div class="text-[8.5px] text-slate-400 truncate max-w-[130px] mx-auto mt-0.5">${escapeHtml(r.defaultReason)}</div>` : ''}
              </td>
              <td class="px-3 py-1.5 text-right whitespace-nowrap">
                <div class="inline-flex rounded-md border border-slate-200 overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    data-dt-set-row="${escapeHtml(r.id)}"
                    data-tier="metropol"
                    class="${btnBase} ${r.tierId === 'metropol' ? 'bg-indigo-700 text-white' : 'bg-white text-slate-600 hover:bg-indigo-50'}"
                  >Metropol</button>
                  <button
                    type="button"
                    data-dt-set-row="${escapeHtml(r.id)}"
                    data-tier="sehir"
                    class="${btnBase} ${r.tierId === 'sehir' ? 'bg-sky-700 text-white' : 'bg-white text-slate-600 hover:bg-sky-50'}"
                  >Şehir</button>
                  <button
                    type="button"
                    data-dt-set-row="${escapeHtml(r.id)}"
                    data-tier="kucukSehir"
                    class="${btnBase} ${r.tierId === 'kucukSehir' ? 'bg-teal-600 text-white' : 'bg-white text-slate-600 hover:bg-teal-50'}"
                  >K. Şehir</button>
                  <button
                    type="button"
                    data-dt-set-row="${escapeHtml(r.id)}"
                    data-tier="karma"
                    class="${btnBase} ${r.tierId === 'karma' ? 'bg-purple-600 text-white' : 'bg-white text-slate-600 hover:bg-purple-50'}"
                  >Karma</button>
                  <button
                    type="button"
                    data-dt-set-row="${escapeHtml(r.id)}"
                    data-tier="kirsal"
                    class="${btnBase} ${r.tierId === 'kirsal' ? 'bg-amber-600 text-white' : 'bg-white text-slate-600 hover:bg-amber-50'}"
                  >Kırsal</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }
  }

  if (curView === 'map') {
    if (typeof renderDemoTierModalMap === 'function') {
      renderDemoTierModalMap(allRows, filteredRows, counts);
    }
    if (opts && opts.fitMap && typeof zoomDemoTierModalMapToFilter === 'function') {
      zoomDemoTierModalMapToFilter(state.demoTierFilterProvince, state.demoTierFilterRegion);
    }
  }

  if (footerStatus) {
    footerStatus.textContent = curView === 'map'
      ? `Vurgulanan: ${filteredRows.length} / ${counts.total} ilçe · Özel değişiklik: ${counts.overridden} · Değişiklikler "Uygula & Simüle Et" ile hesaplanır.`
      : `Gösterilen: ${filteredRows.length} / ${counts.total} ilçe · Özel değişiklik: ${counts.overridden} · Değişiklikler "Uygula & Simüle Et" ile hesaplanır.`;
  }
}

function renderSimSeatBattlesShell() {
  const bodyEl = document.getElementById('simSeatBattlesBody');
  const toggleBtn = document.getElementById('simSeatBattlesToggleBtn');
  const pillEl = document.getElementById('simSeatBattlesSummaryPill');
  if (!bodyEl || !toggleBtn) return;

  const collapseEl = document.getElementById('simSeatBattlesCollapse');
  const isOpen = state.simSeatBattlesOpen !== false;
  if (collapseEl) {
    collapseEl.classList.toggle('is-open', isOpen);
    collapseEl.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
  } else {
    bodyEl.classList.toggle('hidden', !isOpen);
  }
  toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  const chevEl = toggleBtn.querySelector('[data-collapse-chevron="seatBattles"]');
  const lblEl = toggleBtn.querySelector('[data-collapse-label="seatBattles"]');
  if (chevEl) chevEl.classList.toggle('is-open', isOpen);
  if (lblEl) lblEl.textContent = isOpen ? 'Daralt' : 'Genişlet';
  else toggleBtn.textContent = isOpen ? '▲ Daralt' : '▼ Genişlet';

  if (pillEl) {
    const sb = state.simHasRun && state.sim?.seatBattles ? state.sim.seatBattles : null;
    if (sb && sb.closestUnit) {
      const cu = sb.closestUnit;
      pillEl.textContent = `En Yakın: ${cu.shortName} (${cu.swapPct.toFixed(2).replace('.', ',')} %p · ${formatIntTr(cu.swapVotes)} oy) · <1,5p: ${sb.battlegroundCount} çevre`;
    } else {
      pillEl.textContent = '87 Çevre · 81 İl · 973 İlçe';
    }
  }
}

function syncSimSwingControlsInPlace() {
  const container = document.getElementById('simSwingControlsContainer');
  if (!container) return false;
  if (container.getAttribute('data-swing-controls-built') !== '1') return false;

  const rules = getSwingRuleList();
  const ruleMap = Object.fromEntries(rules.map((r) => [r.id, r]));

  container.querySelectorAll('[data-sr-delta]').forEach((inp) => {
    const rid = inp.getAttribute('data-sr-delta');
    const rule = ruleMap[rid];
    const ruleKind = getSwingRuleKind(rule);
    const isTurnout = ruleKind === 'turnout';
    const isCb = ruleKind === 'cb';
    const val = Number(rule?.delta) || 0;
    if (document.activeElement !== inp) inp.value = String(val);
    const escId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(rid) : rid;
    const badge = container.querySelector(`[data-sr-delta-val="${escId}"]`);
    if (badge) {
      badge.textContent = formatSignedPctPt(val, 1);
      badge.className = `text-[10.5px] font-black tabular-nums shrink-0 w-[56px] min-w-[56px] text-right cursor-pointer select-none ${
        val > 0.05 ? (isTurnout ? 'text-sky-700' : isCb ? 'text-violet-700' : 'text-emerald-700') : val < -0.05 ? 'text-rose-700' : 'text-slate-500'
      }`;
    }
  });

  renderSimSwingStudioShell({ skipTierStrip: true });
  return true;
}

function renderSimSwingStudioControls() {
  if (!state.simSwingStudioOpen) {
    renderSimSwingStudioShell({ skipTierStrip: true });
    return;
  }
  renderSimSwingStudioShell();
  const container = document.getElementById('simSwingControlsContainer');
  if (!container) return;

  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const njlPartnerMap =
    typeof getNationalJointListActivePartnerMap === 'function' ? getNationalJointListActivePartnerMap() : {};
  const swingParties = activeParties.filter((p) => !njlPartnerMap[p.id]);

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

  const rules = getSwingRuleList();
  container.setAttribute('data-swing-controls-built', '1');

  if (rules.length === 0) {
    container.innerHTML = `
      <div class="p-2.5 rounded-[10px] bg-white/80 border border-dashed border-slate-300 text-[10.5px] text-slate-600 leading-snug">
        Henüz kural yok. <strong>+ Oy</strong>, <strong>+ CB</strong> veya <strong>+ Katılım</strong> ile bölge, kademe, il ya da ilçe bazlı ayar ekleyin.
      </div>
    `;
    return;
  }

  const presCands = Array.isArray(state.presCandidates) ? state.presCandidates : [];
  const presCandById = Object.fromEntries(presCands.map((c) => [c.id, c]));
  const simSummary = state.simHasRun && state.sim?.swingStudioSummary ? state.sim.swingStudioSummary : null;
  const presSummary = state.simHasRun && state.presSim?.swingStudioSummary ? state.presSim.swingStudioSummary : null;
  const simByRuleMap = Object.assign(
    {},
    simSummary && Array.isArray(simSummary.byRule) ? Object.fromEntries(simSummary.byRule.map((x) => [x.id, x])) : {},
    presSummary && Array.isArray(presSummary.byRule) ? Object.fromEntries(presSummary.byRule.map((x) => [x.id, x])) : {}
  );

  let summaryStripHtml = '';
  const hasPartySummary = Boolean(simSummary && simSummary.active && Array.isArray(simSummary.byParty) && simSummary.byParty.length > 0);
  const hasCbSummary = Boolean(presSummary && presSummary.active && Array.isArray(presSummary.byCand) && presSummary.byCand.length > 0);
  const turnoutInfo = simSummary && simSummary.turnoutInfo && simSummary.turnoutInfo.active ? simSummary.turnoutInfo : null;
  if (hasPartySummary || hasCbSummary || turnoutInfo) {
    const badges = hasPartySummary
      ? simSummary.byParty
          .map((bp) => {
            const pm = PARTY_MAP[bp.partyId];
            const cls = bp.deltaPct > 0.005 ? 'text-emerald-800 bg-emerald-50 border-emerald-200' : bp.deltaPct < -0.005 ? 'text-rose-800 bg-rose-50 border-rose-200' : 'text-slate-700 bg-white border-slate-200';
            const preBalTxt = Number.isFinite(bp.preBalanceDeltaPct)
              ? ` title="Dengeleme öncesi: ${formatSignedPctPt(bp.preBalanceDeltaPct, 2)} · Dengeleme sonrası: ${formatSignedPctPt(bp.deltaPct, 2)}"`
              : '';
            return `
              <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold tabular-nums ${cls}"${preBalTxt}>
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${pm?.color || '#64748b'}"></span>
                <span>${escapeHtml(pm?.short || bp.partyId)} ${formatSignedPctPt(bp.deltaPct, 2)}</span>
              </span>
            `;
          })
          .join('')
      : '';
    const cbBadges = hasCbSummary
      ? presSummary.byCand
          .map((bc) => {
            const cm = presCandById[bc.candId];
            const cls = 'text-violet-900 bg-violet-50 border-violet-200';
            const preBalTxt = Number.isFinite(bc.preBalanceDeltaPct)
              ? ` title="CB dengeleme öncesi: ${formatSignedPctPt(bc.preBalanceDeltaPct, 2)} · Dengeleme sonrası: ${formatSignedPctPt(bc.deltaPct, 2)}"`
              : '';
            return `
              <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold tabular-nums ${cls}"${preBalTxt}>
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${cm?.color || '#7c3aed'}"></span>
                <span>CB ${escapeHtml(cm?.name || bc.candId)} ${formatSignedPctPt(bc.deltaPct, 2)}</span>
              </span>
            `;
          })
          .join('')
      : '';
    const turnoutBadge = turnoutInfo
      ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold tabular-nums text-sky-900 bg-sky-50 border-sky-200" title="Ham ülke geneli katılım: %${Number(turnoutInfo.rawNatTurnout ?? turnoutInfo.finalNatTurnout ?? 0).toFixed(2)} · Ana hedefe dengelenmiş: %${Number(turnoutInfo.finalNatTurnout ?? 0).toFixed(2)} (${turnoutInfo.affectedProvinces} il · ${turnoutInfo.affectedDistricts} ilçe)">
          <span class="w-1.5 h-1.5 rounded-full shrink-0 bg-sky-600"></span>
          <span>Katılım %${Number(turnoutInfo.finalNatTurnout ?? 0).toFixed(2)} dengeli</span>
        </span>`
      : '';
    const sumProvs = Math.max(simSummary?.affectedProvinces || 0, presSummary?.affectedProvinces || 0);
    const sumDists = Math.max(simSummary?.affectedDistricts || 0, presSummary?.affectedDistricts || 0);
    summaryStripHtml = `
      <div class="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/80 space-y-1">
        <div class="text-[9.5px] font-extrabold text-emerald-950 flex items-center justify-between gap-1">
          <span>${simSummary?.balancedAfterRules || presSummary?.balancedAfterRules || turnoutInfo ? 'Dengeleme Sonrası Ulusal Etki' : 'Son Simülasyon Ulusal Etki'}</span>
          <span class="tabular-nums">${sumProvs} il · ${sumDists} ilçe</span>
        </div>
        <div class="flex flex-wrap gap-1">${turnoutBadge}${badges}${cbBadges}</div>
      </div>
    `;
  }

  const sortedProvs = getSortedProvincesForSwing();
  const tierLabelById = Object.fromEntries(tiers.map((t) => [t.id, SWING_TIER_SHORT_LABELS[t.id] || t.label]));

  const cardsHtml = rules
    .map((rule) => {
      const enabled = rule.enabled !== false;
      const ruleKind = getSwingRuleKind(rule);
      const isTurnoutRule = ruleKind === 'turnout';
      const isCbRule = ruleKind === 'cb';
      const scopeMode = getSwingRuleScopeMode(rule);
      const effPartyId = njlPartnerMap[rule.partyId] || rule.partyId;
      const party = PARTY_MAP[effPartyId] || PARTY_MAP[rule.partyId] || swingParties[0] || PARTIES[0];
      const candObj = presCandById[rule.candidateId] || presCands[0] || null;
      const delta = Number(rule.delta) || 0;
      const valCls = delta > 0.05 ? (isTurnoutRule ? 'text-sky-700' : isCbRule ? 'text-violet-700' : 'text-emerald-700') : delta < -0.05 ? 'text-rose-700' : 'text-slate-500';
      const kindBtnCls = (k) => ruleKind === k
        ? (k === 'turnout' ? 'bg-sky-600 text-white shadow-xs' : k === 'cb' ? 'bg-violet-600 text-white shadow-xs' : 'bg-rose-600 text-white shadow-xs')
        : 'text-slate-500 hover:text-slate-800';
      const selectedRegs = new Set(Array.isArray(rule.regions) ? rule.regions.filter((r) => regions.includes(r)) : []);
      const selectedTiers = new Set(Array.isArray(rule.tiers) ? rule.tiers.filter((t) => tiers.some((x) => x.id === t)) : []);
      const allRegsOn = selectedRegs.size === regions.length;
      const allTiersOn = selectedTiers.size === tiers.length;
      const scope = computeSwingRuleScopeCounts(rule);
      const simRule = simByRuleMap[rule.id];

      const resolvedProvId = Number(rule.provinceId) ||
        (typeof rule.districtId === 'string' && rule.districtId.includes('-') ? Number(rule.districtId.split('-')[0]) : 0) ||
        (PROVINCE_MAP[34] ? 34 : (sortedProvs[0]?.id || 1));
      const provDists = scopeMode === 'district' ? getSortedDistrictsForProvinceSwing(resolvedProvId) : [];
      const resolvedDistId = scopeMode === 'district'
        ? (provDists.some((d) => d.id === rule.districtId) ? rule.districtId : (provDists[0]?.id || ''))
        : '';

      const hasValidSelected = swingParties.some((p) => p.id === rule.partyId);
      const partyOptionsHtml = (hasValidSelected
        ? swingParties
        : [{ id: rule.partyId, short: party?.short || rule.partyId, name: party?.name || rule.partyId, missing: true }, ...swingParties]
      )
        .map((p) => {
          const suffix = p.missing ? ' (ortak/pasif)' : '';
          return `<option value="${escapeHtml(p.id)}" ${p.id === rule.partyId ? 'selected' : ''}>${escapeHtml(p.short)}${suffix}</option>`;
        })
        .join('');

      const scopeBtnCls = (mode) => scopeMode === mode
        ? 'bg-white text-slate-900 shadow-xs border border-slate-200/90'
        : 'text-slate-500 hover:text-slate-800 border border-transparent';

      const selectedExProvSet = new Set(Array.isArray(rule.excludedProvinceIds) ? rule.excludedProvinceIds.map(Number) : []);
      const selectedInProvSet = new Set(Array.isArray(rule.includedProvinceIds) ? rule.includedProvinceIds.map(Number) : []);
      const selectedExDistSet = new Set(Array.isArray(rule.excludedDistrictIds) ? rule.excludedDistrictIds : []);
      const selectedInDistSet = new Set(Array.isArray(rule.includedDistrictIds) ? rule.includedDistrictIds : []);
      const customOpen = Boolean(_swingRuleCustomOpen[rule.id]);

      let scopeBodyHtml = '';
      if (scopeMode === 'province') {
        const provOptionsHtml = sortedProvs
          .map((p) => `<option value="${p.id}" ${p.id === resolvedProvId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(SWING_REGION_SHORT_LABELS[p.region] || p.region || '')})</option>`)
          .join('');
        const baseProvDists = getSortedDistrictsForProvinceSwing(resolvedProvId);
        const includedCount = baseProvDists.filter((d) => !selectedExDistSet.has(d.id)).length;
        const excludedCount = baseProvDists.length - includedCount;
        const extraDistItems = [];
        for (const did of selectedInDistSet) {
          const found = findDistrictByIdForSwing(did);
          if (!found || found.provId === resolvedProvId) continue;
          extraDistItems.push({
            id: did,
            name: found.dist.name,
            provName: PROVINCE_MAP[found.provId]?.name || String(found.provId),
          });
        }
        const badgeBits = [`${includedCount}/${baseProvDists.length} ilçe`];
        if (extraDistItems.length > 0) badgeBits.push(`+${extraDistItems.length}`);
        const badgeTone = (excludedCount > 0 || extraDistItems.length > 0)
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-slate-50 text-slate-600 border-slate-200';

        let distDrawerHtml = '';
        if (customOpen) {
          const q = String(_swingRuleDistSearch[rule.id] || '').trim().toLocaleLowerCase('tr-TR');
          const shownDists = q
            ? baseProvDists.filter((d) => String(d.name || '').toLocaleLowerCase('tr-TR').includes(q))
            : baseProvDists;
          const distChipsHtml = shownDists
            .map((d) => {
              const ex = selectedExDistSet.has(d.id);
              return `
                <button
                  type="button"
                  data-sr-toggle-prov-dist="${escapeHtml(rule.id)}"
                  data-dist-id="${escapeHtml(d.id)}"
                  class="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border transition ${
                    ex
                      ? 'bg-rose-50 text-rose-700 border-rose-200 border-dashed line-through opacity-85 hover:bg-rose-100'
                      : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-700'
                  }"
                  title="${ex ? 'İle geri ekle' : 'İlden çıkar'}"
                >${escapeHtml(d.name)}</button>
              `;
            })
            .join('');

          const otherProvs = sortedProvs.filter((p) => p.id !== resolvedProvId);
          const extraProvId = Number(_swingRuleExtraProv[rule.id]) && Number(_swingRuleExtraProv[rule.id]) !== resolvedProvId
            ? Number(_swingRuleExtraProv[rule.id])
            : (otherProvs[0]?.id || 1);
          const extraProvDists = getSortedDistrictsForProvinceSwing(extraProvId).filter((d) => !selectedInDistSet.has(d.id));
          const extraDistSelId = extraProvDists.some((d) => d.id === _swingRuleExtraDist[rule.id])
            ? _swingRuleExtraDist[rule.id]
            : (extraProvDists[0]?.id || '');
          const extraChipsHtml = extraDistItems
            .map((item) => `
              <button
                type="button"
                data-sr-rm-extra-dist="${escapeHtml(rule.id)}"
                data-dist-id="${escapeHtml(item.id)}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition"
                title="Eklenen ilçeyi kaldır"
              >+ ${escapeHtml(item.name)} <span class="text-emerald-600 font-semibold">(${escapeHtml(item.provName)})</span> ✕</button>
            `)
            .join('');

          distDrawerHtml = `
            <div class="p-2 rounded-lg bg-slate-50/90 border border-slate-200/90 space-y-2">
              <div class="flex items-center justify-between gap-1 text-[9.5px] font-bold text-slate-600">
                <span>İlçeler (${includedCount}/${baseProvDists.length})</span>
                <div class="flex items-center gap-2">
                  <button type="button" data-sr-prov-dists-all="${escapeHtml(rule.id)}" class="text-emerald-700 hover:underline font-extrabold">Tümü</button>
                  <button type="button" data-sr-prov-dists-none="${escapeHtml(rule.id)}" class="text-rose-700 hover:underline font-extrabold">Hiç</button>
                </div>
              </div>
              <input
                type="text"
                data-sr-dist-search="${escapeHtml(rule.id)}"
                value="${escapeHtml(_swingRuleDistSearch[rule.id] || '')}"
                placeholder="İlçe ara..."
                class="w-full text-[10px] px-2 py-1 rounded-md border border-slate-300 bg-white text-slate-800 placeholder:text-slate-400"
              />
              <div class="flex flex-wrap gap-1 max-h-28 overflow-y-auto custom-scroll pr-0.5">
                ${distChipsHtml || '<span class="text-[9.5px] text-slate-400">Eşleşen ilçe yok</span>'}
              </div>
              <div class="pt-1.5 border-t border-slate-200/80 space-y-1">
                <span class="block text-[9.5px] font-bold text-slate-600">Başka ilden ilçe ekle</span>
                <div class="grid grid-cols-[1fr_1fr_auto] gap-1 items-center">
                  <select data-sr-extra-dist-prov="${escapeHtml(rule.id)}" class="min-w-0 text-[10px] font-bold bg-white border border-slate-300 rounded px-1 py-0.5 text-slate-800" aria-label="Eklenecek ilçe için il">
                    ${otherProvs.map((p) => `<option value="${p.id}" ${p.id === extraProvId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                  </select>
                  <select data-sr-extra-dist-sel="${escapeHtml(rule.id)}" class="min-w-0 text-[10px] font-bold bg-white border border-slate-300 rounded px-1 py-0.5 text-slate-800" aria-label="Eklenecek ilçe">
                    ${extraProvDists.map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === extraDistSelId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('') || '<option value="">—</option>'}
                  </select>
                  <button type="button" data-sr-add-extra-dist="${escapeHtml(rule.id)}" class="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold shrink-0" ${extraDistSelId ? '' : 'disabled'}>+</button>
                </div>
                ${extraChipsHtml ? `<div class="flex flex-wrap gap-1 pt-0.5">${extraChipsHtml}</div>` : ''}
              </div>
            </div>
          `;
        }

        scopeBodyHtml = `
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-1">
              <label class="text-[9.5px] font-bold text-slate-500">Hedef İl</label>
              <button
                type="button"
                data-sr-toggle-custom="${escapeHtml(rule.id)}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold tabular-nums transition ${badgeTone} hover:brightness-95"
                title="İlden ilçe çıkar veya başka ilden ilçe ekle"
              >İlçe Ekle/Çıkar · ${badgeBits.join(' ')} ${customOpen ? '▲' : '▼'}</button>
            </div>
            <select
              data-sr-province="${escapeHtml(rule.id)}"
              class="w-full text-[11px] font-bold bg-white border border-slate-300 rounded-md px-1.5 py-1 text-slate-900"
              aria-label="Hedef il"
            >
              ${provOptionsHtml}
            </select>
            ${distDrawerHtml}
          </div>
        `;
      } else if (scopeMode === 'district') {
        const provOptionsHtml = sortedProvs
          .map((p) => `<option value="${p.id}" ${p.id === resolvedProvId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
          .join('');
        const distOptionsHtml = provDists
          .map((d) => {
            const tid = typeof getDistrictDemographicTierId === 'function' ? getDistrictDemographicTierId(d) : 'kirsal';
            const tLbl = tierLabelById[tid] || tid;
            return `<option value="${escapeHtml(d.id)}" ${d.id === resolvedDistId ? 'selected' : ''}>${escapeHtml(d.name)} · ${escapeHtml(tLbl)}</option>`;
          })
          .join('');
        scopeBodyHtml = `
          <div class="grid grid-cols-2 gap-1.5">
            <div class="space-y-1 min-w-0">
              <label class="block text-[9.5px] font-bold text-slate-500">İl</label>
              <select
                data-sr-province="${escapeHtml(rule.id)}"
                class="w-full min-w-0 text-[10.5px] font-bold bg-white border border-slate-300 rounded-md px-1.5 py-1 text-slate-900"
                aria-label="İlçe için il seçimi"
              >
                ${provOptionsHtml}
              </select>
            </div>
            <div class="space-y-1 min-w-0">
              <label class="block text-[9.5px] font-bold text-slate-500">İlçe</label>
              <select
                data-sr-district="${escapeHtml(rule.id)}"
                class="w-full min-w-0 text-[10.5px] font-bold bg-white border border-slate-300 rounded-md px-1.5 py-1 text-slate-900"
                aria-label="Hedef ilçe"
              >
                ${distOptionsHtml}
              </select>
            </div>
          </div>
        `;
      } else {
        const regionPillsHtml = regions
          .map((reg) => {
            const on = selectedRegs.has(reg);
            const shortLbl = SWING_REGION_SHORT_LABELS[reg] || reg;
            return `
              <button
                type="button"
                data-sr-toggle-region="${escapeHtml(rule.id)}"
                data-region="${escapeHtml(reg)}"
                class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
                  on
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-rose-400'
                }"
                title="${escapeHtml(reg)}"
              >${escapeHtml(shortLbl)}</button>
            `;
          })
          .join('');

        const tierPillsHtml = tiers
          .map((t) => {
            const on = selectedTiers.has(t.id);
            const shortLbl = SWING_TIER_SHORT_LABELS[t.id] || t.label;
            return `
              <button
                type="button"
                data-sr-toggle-tier="${escapeHtml(rule.id)}"
                data-tier="${escapeHtml(t.id)}"
                class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition ${
                  on
                    ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-400'
                }"
                title="${escapeHtml(t.desc || t.label)}"
              >${escapeHtml(shortLbl)}</button>
            `;
          })
          .join('');

        const baseRegionProvs = sortedProvs.filter((p) => selectedRegs.has(p.region || 'Marmara'));
        const includedRegProvCount = baseRegionProvs.filter((p) => !selectedExProvSet.has(Number(p.id))).length;
        const excludedRegProvCount = baseRegionProvs.length - includedRegProvCount;
        const outsideProvs = sortedProvs.filter((p) => !selectedRegs.has(p.region || 'Marmara'));
        const extraProvItems = outsideProvs.filter((p) => selectedInProvSet.has(Number(p.id)));
        const provBadgeBits = [`${includedRegProvCount}/${baseRegionProvs.length} il`];
        if (extraProvItems.length > 0) provBadgeBits.push(`+${extraProvItems.length}`);
        const provBadgeTone = (excludedRegProvCount > 0 || extraProvItems.length > 0)
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-slate-50 text-slate-600 border-slate-200';

        let regProvDrawerHtml = '';
        if (customOpen) {
          const provChipsHtml = baseRegionProvs
            .map((p) => {
              const ex = selectedExProvSet.has(Number(p.id));
              return `
                <button
                  type="button"
                  data-sr-toggle-reg-prov="${escapeHtml(rule.id)}"
                  data-prov-id="${p.id}"
                  class="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border transition ${
                    ex
                      ? 'bg-rose-50 text-rose-700 border-rose-200 border-dashed line-through opacity-85 hover:bg-rose-100'
                      : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-700'
                  }"
                  title="${ex ? 'Bölgeye geri ekle' : 'Bölgeden çıkar'}"
                >${escapeHtml(p.name)}</button>
              `;
            })
            .join('');

          const addableOutside = outsideProvs.filter((p) => !selectedInProvSet.has(Number(p.id)));
          const extraProvSelId = addableOutside.some((p) => p.id === Number(_swingRuleExtraProv[rule.id]))
            ? Number(_swingRuleExtraProv[rule.id])
            : (addableOutside[0]?.id || 0);
          const extraProvChipsHtml = extraProvItems
            .map((p) => `
              <button
                type="button"
                data-sr-rm-extra-prov="${escapeHtml(rule.id)}"
                data-prov-id="${p.id}"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition"
                title="Eklenen ili kaldır"
              >+ ${escapeHtml(p.name)} <span class="text-emerald-600 font-semibold">(${escapeHtml(SWING_REGION_SHORT_LABELS[p.region] || p.region || '')})</span> ✕</button>
            `)
            .join('');

          regProvDrawerHtml = `
            <div class="p-2 rounded-lg bg-slate-50/90 border border-slate-200/90 space-y-2">
              <div class="flex items-center justify-between gap-1 text-[9.5px] font-bold text-slate-600">
                <span>Bölge İlleri (${includedRegProvCount}/${baseRegionProvs.length})</span>
                <div class="flex items-center gap-2">
                  <button type="button" data-sr-reg-provs-all="${escapeHtml(rule.id)}" class="text-emerald-700 hover:underline font-extrabold">Tümü</button>
                  <button type="button" data-sr-reg-provs-none="${escapeHtml(rule.id)}" class="text-rose-700 hover:underline font-extrabold">Hiç</button>
                </div>
              </div>
              <div class="flex flex-wrap gap-1 max-h-28 overflow-y-auto custom-scroll pr-0.5">
                ${provChipsHtml || '<span class="text-[9.5px] text-slate-400">Önce en az 1 bölge seçin</span>'}
              </div>
              <div class="pt-1.5 border-t border-slate-200/80 space-y-1">
                <span class="block text-[9.5px] font-bold text-slate-600">Başka bölgeden il ekle <span class="font-normal text-slate-400">(seçili kademeler uygulanır)</span></span>
                <div class="grid grid-cols-[1fr_auto] gap-1 items-center">
                  <select data-sr-extra-prov-sel="${escapeHtml(rule.id)}" class="min-w-0 text-[10px] font-bold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800" aria-label="Eklenecek il">
                    ${addableOutside.map((p) => `<option value="${p.id}" ${p.id === extraProvSelId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(SWING_REGION_SHORT_LABELS[p.region] || p.region || '')})</option>`).join('') || '<option value="">—</option>'}
                  </select>
                  <button type="button" data-sr-add-extra-prov="${escapeHtml(rule.id)}" class="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold shrink-0" ${extraProvSelId ? '' : 'disabled'}>+</button>
                </div>
                ${extraProvChipsHtml ? `<div class="flex flex-wrap gap-1 pt-0.5">${extraProvChipsHtml}</div>` : ''}
              </div>
            </div>
          `;
        }

        scopeBodyHtml = `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[9.5px] font-bold text-slate-500">
              <span>Bölgeler (${selectedRegs.size}/${regions.length})</span>
              <button type="button" data-sr-all-regions="${escapeHtml(rule.id)}" class="text-rose-700 hover:underline font-extrabold">${allRegsOn ? 'Hiç' : 'Tümü'}</button>
            </div>
            <div class="flex flex-wrap gap-1">
              ${regionPillsHtml}
            </div>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between text-[9.5px] font-bold text-slate-500">
              <span>Kademe (${selectedTiers.size}/${tiers.length})</span>
              <button type="button" data-sr-all-tiers="${escapeHtml(rule.id)}" class="text-indigo-700 hover:underline font-extrabold">${allTiersOn ? 'Hiç' : 'Tümü'}</button>
            </div>
            <div class="flex flex-wrap gap-1">
              ${tierPillsHtml}
            </div>
          </div>

          <div class="space-y-1.5">
            <button
              type="button"
              data-sr-toggle-custom="${escapeHtml(rule.id)}"
              class="w-full flex items-center justify-between px-2 py-1 rounded-md border text-[9.5px] font-extrabold tabular-nums transition ${provBadgeTone} hover:brightness-95"
              title="Bölgeden il çıkar veya başka bölgeden il ekle"
            >
              <span>İl Ekle / Çıkar</span>
              <span>${provBadgeBits.join(' ')} ${customOpen ? '▲' : '▼'}</span>
            </button>
            ${regProvDrawerHtml}
          </div>
        `;
      }

      let footerText = '';
      if (scopeMode === 'regionDemo' && (selectedTiers.size === 0 || (selectedRegs.size === 0 && selectedInProvSet.size === 0))) {
        footerText = '<span class="text-amber-700 font-bold">En az 1 bölge/il ve 1 kademe seçin</span>';
      } else if (scopeMode === 'regionDemo' && scope.dists === 0) {
        footerText = '<span class="text-amber-700 font-bold">Eşleşen il/ilçe yok</span>';
      } else if (scopeMode === 'province' && scope.dists === 0) {
        footerText = '<span class="text-amber-700 font-bold">En az 1 ilçe seçin</span>';
      } else if (scopeMode === 'district' && scope.dists === 0) {
        footerText = '<span class="text-amber-700 font-bold">Bir ilçe seçin</span>';
      } else if (!enabled) {
        footerText = `<span class="text-slate-400">Pasif · ${scope.provs} il · ${scope.dists} ilçe</span>`;
      } else if (simRule && !state.simDirty && Math.abs(delta) > 1e-6) {
        if (isTurnoutRule && Number.isFinite(simRule.netAvgDelta)) {
          footerText = `<span class="text-sky-700 font-bold" title="Ham ort: %${Number(simRule.avgRawPct || 0).toFixed(1)} · Dengelenmiş ort: %${Number(simRule.avgPostPct || 0).toFixed(1)}">Uygulandı: ${simRule.affectedProvinces} il · ${simRule.affectedDistricts} ilçe · net ${formatSignedPctPt(simRule.netAvgDelta, 1)}</span>`;
        } else {
          footerText = `<span class="text-emerald-700 font-bold">Uygulandı: ${simRule.affectedProvinces} il · ${simRule.affectedDistricts} ilçe</span>`;
        }
      } else {
        footerText = `<span class="text-slate-500">${scope.provs} il · ${scope.dists} ilçe etkilenir</span>`;
      }

      const hasValidCandSelected = presCands.some((c) => c.id === rule.candidateId);
      const candOptionsHtml = (hasValidCandSelected
        ? presCands
        : rule.candidateId
          ? [{ id: rule.candidateId, name: `${rule.candidateId} (pasif)`, missing: true }, ...presCands]
          : presCands
      )
        .map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === (candObj?.id || rule.candidateId) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
        .join('');

      const headerTargetHtml = isTurnoutRule
        ? `<div class="flex-1 min-w-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200/90 text-[10.5px] font-extrabold text-sky-900 truncate">
            <span class="w-2 h-2 rounded-full bg-sky-600 shrink-0"></span>
            <span class="truncate">Katılım Oranı (%p)</span>
          </div>`
        : isCbRule
          ? `<span class="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10" style="background:${candObj?.color || '#7c3aed'}"></span>
             <select
               data-sr-cand="${escapeHtml(rule.id)}"
               class="flex-1 min-w-0 text-[11px] font-bold bg-white border border-violet-300 rounded-md px-1.5 py-0.5 text-slate-900"
               aria-label="Hedef CB adayı"
             >
               ${candOptionsHtml || '<option value="">Aday yok</option>'}
             </select>`
          : `<span class="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10" style="background:${party?.color || '#64748b'}"></span>
             <select
               data-sr-party="${escapeHtml(rule.id)}"
               class="flex-1 min-w-0 text-[11px] font-bold bg-white border border-slate-300 rounded-md px-1.5 py-0.5 text-slate-900"
               aria-label="Hedef parti"
             >
               ${partyOptionsHtml}
             </select>`;

      return `
        <div class="ui-inner-card p-2.5 space-y-2 ${enabled ? '' : 'opacity-65'} ${isTurnoutRule ? 'border-sky-200/80' : isCbRule ? 'border-violet-200/80' : ''}">
          <div class="flex items-center gap-1.5">
            <input
              type="checkbox"
              data-sr-enabled="${escapeHtml(rule.id)}"
              ${enabled ? 'checked' : ''}
              class="rounded border-slate-300 ${isTurnoutRule ? 'text-sky-600 focus:ring-sky-500' : isCbRule ? 'text-violet-600 focus:ring-violet-500' : 'text-rose-600 focus:ring-rose-500'} cursor-pointer shrink-0"
              title="Kuralı etkinleştir / devre dışı bırak"
              aria-label="Kural aktif"
            />
            <div class="inline-flex shrink-0 p-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[9.5px] font-extrabold" role="group" aria-label="Kural tipi">
              <button type="button" data-sr-kind="${escapeHtml(rule.id)}" data-kind-mode="party" class="px-1.5 py-0.5 rounded transition ${kindBtnCls('party')}">Oy</button>
              <button type="button" data-sr-kind="${escapeHtml(rule.id)}" data-kind-mode="cb" class="px-1.5 py-0.5 rounded transition ${kindBtnCls('cb')}">CB</button>
              <button type="button" data-sr-kind="${escapeHtml(rule.id)}" data-kind-mode="turnout" class="px-1.5 py-0.5 rounded transition ${kindBtnCls('turnout')}">Katılım</button>
            </div>
            ${headerTargetHtml}
            <button
              type="button"
              data-sr-remove="${escapeHtml(rule.id)}"
              class="w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 shrink-0 text-[11px]"
              title="Kuralı sil"
              aria-label="Kuralı sil"
            >✕</button>
          </div>

          <div class="flex items-center gap-2">
            <input
              type="range"
              min="${isTurnoutRule ? -25 : -15}"
              max="${isTurnoutRule ? 25 : 15}"
              step="0.5"
              value="${delta}"
              data-sr-delta="${escapeHtml(rule.id)}"
              class="flex-1 min-w-0 h-1.5 bg-slate-200 rounded-lg ${isTurnoutRule ? 'accent-sky-600' : isCbRule ? 'accent-violet-600' : 'accent-rose-600'} cursor-pointer"
              aria-label="${isTurnoutRule ? 'Katılım kayması (%p)' : isCbRule ? 'CB aday kayması (%p)' : 'Oy kayması (%p)'}"
            />
            <span data-sr-delta-val="${escapeHtml(rule.id)}" title="0 %p değerine sıfırlamak için çift tıklayın" class="text-[10.5px] font-black tabular-nums shrink-0 w-[56px] min-w-[56px] text-right cursor-pointer select-none ${valCls}">${formatSignedPctPt(delta, 1)}</span>
          </div>

          <div class="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-slate-100 border border-slate-200/80 text-[9.5px] font-extrabold">
            <button type="button" data-sr-scope="${escapeHtml(rule.id)}" data-scope-mode="regionDemo" class="px-1.5 py-1 rounded-md transition ${scopeBtnCls('regionDemo')}">Bölge</button>
            <button type="button" data-sr-scope="${escapeHtml(rule.id)}" data-scope-mode="province" class="px-1.5 py-1 rounded-md transition ${scopeBtnCls('province')}">Tekil İl</button>
            <button type="button" data-sr-scope="${escapeHtml(rule.id)}" data-scope-mode="district" class="px-1.5 py-1 rounded-md transition ${scopeBtnCls('district')}">Tekil İlçe</button>
          </div>

          ${scopeBodyHtml}

          <div class="pt-1 border-t border-slate-100 text-[9.5px] tabular-nums flex items-center justify-between gap-1">
            ${footerText}
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `${summaryStripHtml}${cardsHtml}`;
}

function renderSimSeatBattles() {
  if (state.simSeatBattlesOpen === false) {
    renderSimSeatBattlesShell();
    return;
  }
  renderSimSeatBattlesShell();
  const container = document.getElementById('simSeatBattlesContainer');
  if (!container) return;

  if (!state.simHasRun || !state.sim || !state.sim.seatBattles) {
    container.innerHTML = `
      <div class="ui-subcard p-5 text-center space-y-2">
        <div class="text-xs font-extrabold text-slate-800">En Yakın D'Hondt Vekil Yarışları &amp; Çevirme Marjları</div>
        <p class="text-[11px] text-slate-500 max-w-md mx-auto">
          87 seçim çevresi, 81 il ve 973 ilçedeki son milletvekilini çevirmek için gereken oy ve yüzdelik marjları görmek üzere <strong>▶ Simüle Et</strong> veya <strong>▶ Uygula &amp; Simüle Et</strong> düğmesine bas.
        </p>
      </div>
    `;
    return;
  }

  const sb = state.sim.seatBattles;
  const activeParties = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
  const eligibleIds = new Set(state.sim.eligibleParties || []);
  const effBattleSeats = getEffectiveSeatsTotal(state.sim);
  const filterParties = activeParties.filter((p) => p.id !== 'diger' && (eligibleIds.has(p.id) || (effBattleSeats[p.id] || 0) > 0));
  const regions = typeof SIM_GEO_REGIONS !== 'undefined'
    ? SIM_GEO_REGIONS
    : ['Marmara', 'Ege', 'Akdeniz', 'İç Anadolu', 'Karadeniz', 'Doğu Anadolu', 'Güneydoğu Anadolu'];

  const partyFilter = state.simBattlePartyFilter || 'all';
  const regionFilter = state.simBattleRegionFilter || 'all';
  const closeOnly = Boolean(state.simBattleCloseOnly);
  const searchRaw = (state.simBattleSearch || '').trim();
  const searchLower = searchRaw.toLocaleLowerCase('tr-TR');
  const sortBy = state.simBattleSortBy || 'swapPct';

  const matchesParty = (b) => {
    if (partyFilter === 'all') return true;
    const isDefender =
      b.lastPartyId === partyFilter ||
      b.lastActualMpPartyId === partyFilter;
    const isAnyChallenger = (b.allChallengers || []).some(
      (c) => c.partyId === partyFilter || c.actualMpPartyId === partyFilter
    );
    return isDefender || isAnyChallenger;
  };

  let filtered = (sb.battles || []).filter((b) => {
    if (regionFilter !== 'all' && b.region !== regionFilter) return false;
    if (!matchesParty(b)) return false;
    if (closeOnly && !(b.swapPct < 1.5)) return false;
    if (searchLower) {
      const unitMatch =
        b.unitName.toLocaleLowerCase('tr-TR').includes(searchLower) ||
        b.provName.toLocaleLowerCase('tr-TR').includes(searchLower) ||
        String(b.plate).includes(searchLower);
      const distMatch = (b.districtImpacts || []).some((d) =>
        d.name.toLocaleLowerCase('tr-TR').includes(searchLower)
      );
      if (!unitMatch && !distMatch) return false;
    }
    return true;
  });

  // Parti filtresi aktifse, o partinin kendi bakış açısından marjı hesapla (defans veya en iyi atak)
  const getPerspectiveBattle = (b) => {
    if (partyFilter === 'all') {
      return {
        role: 'general',
        swapPct: b.swapPct,
        swapVotes: b.swapVotes,
        gainPct: b.gainPct,
        gainVotes: b.gainVotes,
        challenger: b.closest,
      };
    }
    const isDef = b.lastPartyId === partyFilter || b.lastActualMpPartyId === partyFilter;
    if (isDef) {
      return {
        role: 'defend',
        swapPct: b.swapPct,
        swapVotes: b.swapVotes,
        gainPct: b.gainPct,
        gainVotes: b.gainVotes,
        challenger: b.closest,
      };
    }
    const ch = (b.allChallengers || []).find(
      (c) => c.partyId === partyFilter || c.actualMpPartyId === partyFilter
    );
    return {
      role: 'attack',
      swapPct: ch ? ch.swapPct : b.swapPct,
      swapVotes: ch ? ch.swapVotes : b.swapVotes,
      gainPct: ch ? ch.gainPct : b.gainPct,
      gainVotes: ch ? ch.gainVotes : b.gainVotes,
      challenger: ch || b.closest,
    };
  };

  filtered = filtered.map((b) => ({ b, pView: getPerspectiveBattle(b) }));

  filtered.sort((x, y) => {
    if (sortBy === 'swapVotes') return (x.pView.swapVotes - y.pView.swapVotes) || (x.pView.swapPct - y.pView.swapPct);
    if (sortBy === 'mv') return (y.b.mv - x.b.mv) || (x.pView.swapPct - y.pView.swapPct);
    return (x.pView.swapPct - y.pView.swapPct) || (x.pView.swapVotes - y.pView.swapVotes);
  });

  // 81 il özet sayısı (filtrede kaç ilde kritik koltuk var)
  const battlegroundProvincesCount = new Set(
    (sb.battles || []).filter((b) => b.swapPct < 1.5).map((b) => b.provId)
  ).size;

  // Parti filtresi varsa risk & fırsat özetini çıkar
  let kpi3Title = 'Seçim Sistemi & Kapsam';
  let kpi3Val = sb.isStage1Note ? 'Milli Bakiye (1. Aşama)' : "D'Hondt · 87 Çevre";
  let kpi3Sub = `${sb.totalProvinces} İl · ${sb.totalDistrictsCovered} İlçe`;
  if (partyFilter !== 'all') {
    const fp = PARTY_MAP[partyFilter];
    const atRisk = filtered.filter((x) => x.pView.role === 'defend' && x.pView.swapPct < 1.5).length;
    const nearWin = filtered.filter((x) => x.pView.role === 'attack' && x.pView.swapPct < 1.5).length;
    kpi3Title = `${fp ? fp.short : partyFilter} Kritik Koltuk (<1,5p)`;
    kpi3Val = `${nearWin} Fırsat · ${atRisk} Risk`;
    kpi3Sub = `Toplam ${effBattleSeats[partyFilter] || 0} MV (%${(state.sim.weightedNational[partyFilter] || 0).toFixed(1).replace('.', ',')})`;
  }

  const cu = sb.closestUnit;
  const flippedDistTot = state.sim.districtSummary?.flippedDistrictsTotal || 0;
  const showLimit = state.simBattleShowAll ? filtered.length : 18;
  const visibleRows = filtered.slice(0, showLimit);

  const partyOptionsHtml = [
    `<option value="all" ${partyFilter === 'all' ? 'selected' : ''}>Tüm Partiler (Genel Sıralama)</option>`,
    ...filterParties.map(
      (p) => `<option value="${escapeHtml(p.id)}" ${p.id === partyFilter ? 'selected' : ''}>${escapeHtml(p.short)} (${effBattleSeats[p.id] || 0} MV)</option>`
    ),
  ].join('');

  const regionOptionsHtml = [
    `<option value="all" ${regionFilter === 'all' ? 'selected' : ''}>Tüm Bölgeler (7)</option>`,
    ...regions.map(
      (r) => `<option value="${escapeHtml(r)}" ${r === regionFilter ? 'selected' : ''}>${escapeHtml(r)}</option>`
    ),
  ].join('');

  const rowsHtml = visibleRows.length === 0
    ? `<div class="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200/80">Filtreye uyan seçim çevresi bulunamadı.</div>`
    : visibleRows
        .map(({ b, pView }) => {
          const ch = pView.challenger;
          const isExpanded = state.simBattleExpandedUnitId === b.unitId;
          const lastDispParty = PARTY_MAP[b.lastActualMpPartyId || b.lastPartyId];
          const chDispParty = ch ? PARTY_MAP[ch.actualMpPartyId || ch.partyId] : null;
          const lastColor = lastDispParty ? lastDispParty.color : b.lastEntColor;
          const chColor = chDispParty ? chDispParty.color : (ch ? ch.entColor : '#94A3B8');

          const marginSeverity =
            pView.swapPct < 0.5
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : pView.swapPct < 1.5
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-slate-100 text-slate-800 border-slate-200';

          const roleBadge = pView.role === 'defend'
            ? `<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9.5px] font-extrabold">Koruma Riski</span>`
            : pView.role === 'attack'
              ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-extrabold">Kazanma Fırsatı</span>`
              : '';

          const lastJlNote = b.lastJointListName && b.lastActualMpPartyId !== b.lastPartyId
            ? ` <span class="text-[9.5px] text-indigo-700 font-bold">(${escapeHtml(PARTY_MAP[b.lastPartyId]?.short || '')} list.)</span>`
            : '';
          const chJlNote = ch && ch.jointListName && ch.actualMpPartyId !== ch.partyId
            ? ` <span class="text-[9.5px] text-indigo-700 font-bold">(${escapeHtml(PARTY_MAP[ch.partyId]?.short || '')} list.)</span>`
            : '';

          let expandedHtml = '';
          if (isExpanded) {
            const topChHtml = (b.challengers || [])
              .map((c, idx) => {
                const cp = PARTY_MAP[c.actualMpPartyId || c.partyId];
                return `
                  <tr class="border-t border-slate-100 text-[11px] tabular-nums">
                    <td class="py-1 pr-2 font-bold text-slate-700">${idx + 1}. ${escapeHtml(cp ? cp.short : c.entShort)}${c.entType === 'alliance' ? ` <span class="text-[9.5px] text-slate-400">(${escapeHtml(c.entName)})</span>` : ''}</td>
                    <td class="py-1 px-2 text-slate-600">${c.currentEntSeats} MV · %${c.votePct.toFixed(1).replace('.', ',')}</td>
                    <td class="py-1 px-2 font-extrabold text-slate-900">${c.swapPct.toFixed(2).replace('.', ',')} %p (~${formatIntTr(c.swapVotes)} oy)</td>
                    <td class="py-1 pl-2 text-right text-slate-600">+${c.gainPct.toFixed(2).replace('.', ',')} %p (+${formatIntTr(c.gainVotes)} oy)</td>
                  </tr>
                `;
              })
              .join('');

            const distList = searchLower
              ? b.districtImpacts.filter((d) => d.name.toLocaleLowerCase('tr-TR').includes(searchLower) || b.unitName.toLocaleLowerCase('tr-TR').includes(searchLower) || b.provName.toLocaleLowerCase('tr-TR').includes(searchLower))
              : b.districtImpacts;

            const distRowsHtml = distList
              .map((d) => {
                const tm = getSwingStudioTierMeta(d.tierId);
                const wParty = PARTY_MAP[d.winnerId];
                const gapSign = d.localGapPct > 0 ? '+' : '−';
                const gapCls = d.localGapPct > 0 ? 'text-emerald-700' : 'text-slate-600';
                return `
                  <tr class="border-t border-slate-100 text-[11px] tabular-nums hover:bg-slate-50/90">
                    <td class="py-1.5 pr-2">
                      <div class="flex items-center gap-1.5">
                        <span class="font-bold text-slate-900">${escapeHtml(d.name)}</span>
                        <span class="px-1 py-0.5 rounded border text-[9px] font-bold ${tm.cls}">${tm.label}</span>
                        ${d.flipped ? '<span class="px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">El Değiştirdi</span>' : ''}
                      </div>
                    </td>
                    <td class="py-1.5 px-2 text-slate-600">${formatIntTr(d.votes)} <span class="text-[9.5px] text-slate-400">(%${d.weightPct.toFixed(1).replace('.', ',')})</span></td>
                    <td class="py-1.5 px-2">
                      <span class="inline-flex items-center gap-1 font-bold text-slate-800">
                        <span class="w-1.5 h-1.5 rounded-full" style="background:${wParty ? wParty.color : '#64748B'}"></span>
                        ${escapeHtml(wParty ? wParty.short : d.winnerId)}
                      </span>
                    </td>
                    <td class="py-1.5 px-2 text-slate-700">%${d.lastDistPct.toFixed(1).replace('.', ',')} vs %${d.challDistPct.toFixed(1).replace('.', ',')} <span class="${gapCls} text-[10px]">(${gapSign}${Math.abs(d.localGapPct).toFixed(1).replace('.', ',')})</span></td>
                    <td class="py-1.5 px-2 font-bold text-slate-900">~${formatIntTr(d.proportionalSwapVotes)} oy</td>
                    <td class="py-1.5 pl-2 text-right">
                      <button type="button" data-sim-battle-focus-dist="${b.provId}|${escapeHtml(d.id)}" class="px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold transition">Odakla</button>
                    </td>
                  </tr>
                `;
              })
              .join('');

            expandedHtml = `
              <div class="mt-2.5 pt-2.5 border-t border-slate-200/80 space-y-3">
                <div>
                  <div class="text-[10.5px] font-extrabold text-slate-700 mb-1">En Yakın Rakipler &amp; D'Hondt Çevirme Seçenekleri</div>
                  <div class="overflow-x-auto">
                    <table class="w-full text-left border-collapse">
                      <thead>
                        <tr class="text-[10px] text-slate-400 font-bold uppercase">
                          <th class="py-1 pr-2">Takipçi</th>
                          <th class="py-1 px-2">Mevcut</th>
                          <th class="py-1 px-2">1'e 1 Geçiş</th>
                          <th class="py-1 pl-2 text-right">Tek Taraflı Ek Oy</th>
                        </tr>
                      </thead>
                      <tbody>${topChHtml}</tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <span class="text-[10.5px] font-extrabold text-slate-700">973 İlçe Kırılımı · ${escapeHtml(b.shortName)} (${distList.length} İlçe)</span>
                    <span class="text-[10px] text-slate-500">Orantılı pay: çevre genelindeki geçiş oyunun ilçe seçmen ağırlığına düşen kısmı</span>
                  </div>
                  <div class="max-h-60 overflow-y-auto overflow-x-auto rounded-lg border border-slate-200/80 bg-white px-2">
                    <table class="w-full text-left border-collapse">
                      <thead class="sticky top-0 bg-white border-b border-slate-200">
                        <tr class="text-[10px] text-slate-500 font-bold">
                          <th class="py-1.5 pr-2">İlçe &amp; Kademe</th>
                          <th class="py-1.5 px-2">Oy (Çevre Payı)</th>
                          <th class="py-1.5 px-2">1. Parti</th>
                          <th class="py-1.5 px-2">Son Vekil / Rakip</th>
                          <th class="py-1.5 px-2">Orantılı Pay</th>
                          <th class="py-1.5 pl-2 text-right">Harita</th>
                        </tr>
                      </thead>
                      <tbody>${distRowsHtml}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            `;
          }

          return `
            <div data-rank-id="${escapeHtml(b.unitId)}" class="rank-flip-item ui-inner-card p-3 transition ${isExpanded ? 'ring-1 ring-indigo-300 bg-indigo-50/15' : ''}">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-black tabular-nums">${String(b.plate).padStart(2, '0')}</span>
                  <span class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">${escapeHtml(b.shortName)}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600">${escapeHtml(b.region)}</span>
                  <span class="text-[11px] font-bold text-slate-700 tabular-nums">${b.mv} MV · ${b.districtCount} ilçe</span>
                  ${roleBadge}
                </div>
                <div class="flex items-center gap-1.5 shrink-0 text-[10.5px]">
                  <button type="button" data-sim-battle-open-map="${b.provId}|${b.isMultiRegionUnit ? escapeHtml(b.unitId) : ''}" class="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 font-bold text-slate-700 transition">Haritada Aç</button>
                  <button type="button" data-sim-battle-expand="${escapeHtml(b.unitId)}" class="px-2 py-1 rounded-md ${isExpanded ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200'} border font-bold transition">
                    ${isExpanded ? '▲ İlçeleri Gizle' : `▼ ${b.districtCount} İlçe Etkisi`}
                  </button>
                </div>
              </div>

              <div class="mt-2 grid grid-cols-1 md:grid-cols-12 gap-2 items-center tabular-nums">
                <div class="md:col-span-4 p-2 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="text-[9.5px] font-bold text-slate-400 uppercase">Son Koltuk (#${b.mv})</div>
                    <div class="flex items-center gap-1.5 mt-0.5">
                      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${lastColor}"></span>
                      <span class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(lastDispParty ? lastDispParty.short : b.lastEntShort)}${lastJlNote}</span>
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="text-xs font-black text-slate-800">${b.lastEntSeats} MV</div>
                    <div class="text-[10px] text-slate-500">Bölüm: ${b.lastQuotient.toFixed(2).replace('.', ',')}</div>
                  </div>
                </div>

                <div class="md:col-span-4 p-2 rounded-lg border text-center ${marginSeverity}">
                  ${ch ? `
                    <div class="text-[9.5px] font-bold uppercase opacity-80">1'e 1 Geçiş Marjı</div>
                    <div class="text-sm font-black leading-tight mt-0.5">${pView.swapPct.toFixed(2).replace('.', ',')} %p · ~${formatIntTr(pView.swapVotes)} oy</div>
                    <div class="text-[10px] opacity-85 mt-0.5">Ek oy: +${formatIntTr(pView.gainVotes)} (+${pView.gainPct.toFixed(2).replace('.', ',')} %p)</div>
                  ` : `<div class="text-[11px] font-bold py-1">Rakip birim yok</div>`}
                </div>

                <div class="md:col-span-4 p-2 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  ${ch ? `
                    <div class="min-w-0">
                      <div class="text-[9.5px] font-bold text-slate-400 uppercase">Takipçi</div>
                      <div class="flex items-center gap-1.5 mt-0.5">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${chColor}"></span>
                        <span class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(chDispParty ? chDispParty.short : ch.entShort)}${chJlNote}</span>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="text-xs font-black text-slate-800">${ch.currentEntSeats} MV</div>
                      <div class="text-[10px] text-slate-500">Bölüm: ${ch.nextQuotient.toFixed(2).replace('.', ',')}</div>
                    </div>
                  ` : `<div class="text-[11px] text-slate-400">—</div>`}
                </div>
              </div>

              ${expandedHtml}
            </div>
          `;
        })
        .join('');

  const showMoreBtnHtml = filtered.length > 18
    ? `
      <div class="text-center pt-1">
        <button type="button" id="simBattleShowAllBtn" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[11px] font-extrabold transition">
          ${state.simBattleShowAll ? 'İlk 18 Çevreyi Göster' : `Tüm Eşleşen ${filtered.length} Çevreyi Göster`}
        </button>
      </div>
    `
    : '';

  const battleScopeKey = `seatBattles:${partyFilter}:${regionFilter}:${closeOnly ? '1' : '0'}:${sortBy}:${state.simBattleShowAll ? 'all' : '18'}:${searchLower}`;
  const battleSnap = captureRankSnapshot(container, 'seatBattles', battleScopeKey, '#simSeatBattlesList');

  container.innerHTML = `
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-2 tabular-nums">
      <div class="ui-subcard p-2.5">
        <div class="text-[10px] font-bold text-slate-500">En Yakın Koltuk (87 Çevre)</div>
        <div class="text-sm font-black text-rose-700 mt-0.5 truncate">${cu ? escapeHtml(cu.shortName) : '—'}</div>
        <div class="text-[10.5px] text-slate-600 font-semibold mt-0.5">${cu && cu.closest ? `${cu.swapPct.toFixed(2).replace('.', ',')} %p · ~${formatIntTr(cu.swapVotes)} oy` : '—'}</div>
      </div>

      <div class="ui-subcard p-2.5">
        <div class="text-[10px] font-bold text-slate-500">Kritik Seçim Çevreleri</div>
        <div class="text-sm font-black text-slate-900 mt-0.5">${sb.razorThinCount} &lt;0,5p · ${sb.battlegroundCount} &lt;1,5p</div>
        <div class="text-[10.5px] text-slate-600 font-semibold mt-0.5">${battlegroundProvincesCount} / 81 ilde yakın yarış</div>
      </div>

      <div class="ui-subcard p-2.5">
        <div class="text-[10px] font-bold text-slate-500 truncate">${escapeHtml(kpi3Title)}</div>
        <div class="text-sm font-black text-indigo-800 mt-0.5 truncate">${escapeHtml(kpi3Val)}</div>
        <div class="text-[10.5px] text-slate-600 font-semibold mt-0.5 truncate">${escapeHtml(kpi3Sub)}</div>
      </div>

      <div class="ui-subcard p-2.5">
        <div class="text-[10px] font-bold text-slate-500">973 İlçe Etkisi</div>
        <div class="text-sm font-black text-slate-900 mt-0.5">${flippedDistTot} El Değiştiren</div>
        <div class="text-[10.5px] text-slate-600 font-semibold mt-0.5">${sb.totalDistrictsCovered} ilçede tam kırılım</div>
      </div>
    </div>

    <div class="ui-subcard p-2.5 flex flex-wrap items-center gap-2">
      <select id="simBattlePartyFilterSel" class="text-xs font-bold bg-white border border-slate-300 rounded-lg px-2 py-1 text-slate-800" aria-label="Partiye göre filtrele">
        ${partyOptionsHtml}
      </select>
      <select id="simBattleRegionFilterSel" class="text-xs font-bold bg-white border border-slate-300 rounded-lg px-2 py-1 text-slate-800" aria-label="Bölgeye göre filtrele">
        ${regionOptionsHtml}
      </select>
      <select id="simBattleSortSel" class="text-xs font-bold bg-white border border-slate-300 rounded-lg px-2 py-1 text-slate-800" aria-label="Sıralama ölçütü">
        <option value="swapPct" ${sortBy === 'swapPct' ? 'selected' : ''}>Sıra: En Yakın %p Marjı</option>
        <option value="swapVotes" ${sortBy === 'swapVotes' ? 'selected' : ''}>Sıra: En Az Oy Farkı</option>
        <option value="mv" ${sortBy === 'mv' ? 'selected' : ''}>Sıra: Vekil Sayısı (MV)</option>
      </select>
      <label class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 px-2 py-1 rounded-lg bg-white border border-slate-200 cursor-pointer select-none">
        <input id="simBattleCloseOnlyChk" type="checkbox" ${closeOnly ? 'checked' : ''} class="accent-rose-600" />
        <span>&lt;1,5 %p</span>
      </label>
      <input id="simBattleSearchInput" type="search" value="${escapeHtml(searchRaw)}" placeholder="İl, çevre veya ilçe ara..." class="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[150px] text-xs font-semibold bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-900 placeholder:text-slate-400" />
    </div>

    ${sb.isStage1Note ? `<div class="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[10.5px] font-semibold text-amber-900">Not: Milli Bakiye seçili olduğu için bu tablo 1. Aşama D'Hondt çevre marjlarını gösterir; kesin koltuklar ulusal bakiye ile tamamlanır.</div>` : ''}

    <div class="space-y-2">
      <div id="simSeatBattlesList" class="space-y-2">
        ${rowsHtml}
      </div>
      ${showMoreBtnHtml}
    </div>
  `;
  playRankSnapshot(battleSnap);
}

