/* ==========================================================================
   Ekran Görüntüsü & Rapor Dışa Aktarma Modülü (PNG / PDF)
   Mevcut TBMM parlamento dağılımı ve Türkiye harita görünümünü yüksek
   çözünürlüklü Canvas üzerinde birleştirerek PNG veya PDF 1.4 olarak indirir.
   Harici kütüphane gerektirmez; Türkçe karakterleri piksel netliğinde çizer.
   ========================================================================== */

(function () {
  const FONT_STACK = "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  const DIMENSION_PRESETS = {
    auto: {
      id: 'auto',
      label: 'Otomatik',
      hint: 'İçeriğe göre uyarlanır',
      slug: '',
      w: null,
      h: null,
      defaultLayout: null,
    },
    square: {
      id: 'square',
      label: 'Kare 1:1',
      hint: 'Instagram Gönderi · 1080×1080',
      slug: 'kare-1x1',
      w: 1080,
      h: 1080,
      defaultLayout: 'stack',
    },
    story: {
      id: 'story',
      label: 'Hikaye 9:16',
      hint: 'Instagram / Hikaye · 1080×1920',
      slug: 'hikaye-9x16',
      w: 1080,
      h: 1920,
      defaultLayout: 'stack',
    },
    wide: {
      id: 'wide',
      label: 'Sunum 16:9',
      hint: 'Sunum / Ekran · 1280×720',
      slug: 'sunum-16x9',
      w: 1280,
      h: 720,
      defaultLayout: 'side',
    },
    a4_landscape: {
      id: 'a4_landscape',
      label: 'A4 Yatay',
      hint: 'A4 Yatay Belge · 297×210 mm',
      slug: 'a4-yatay',
      w: 1404,
      h: 993,
      defaultLayout: 'side',
    },
    a4_portrait: {
      id: 'a4_portrait',
      label: 'A4 Dikey',
      hint: 'A4 Dikey Rapor · 210×297 mm',
      slug: 'a4-dikey',
      w: 993,
      h: 1404,
      defaultLayout: 'stack',
    },
  };

  const STYLE_TEMPLATES = {
    classic: {
      id: 'classic',
      label: 'Standart Rapor',
      hint: 'Seçili içerik ve boyut düzeni',
      slug: '',
      defaultPreset: null,
      forceTheme: null,
      defaultSize: null,
    },
    headline: {
      id: 'headline',
      label: 'Haber Manşet',
      hint: 'Lider KPI manşet kartı + ilk 6 sıra (16:9)',
      slug: 'haber-manset',
      defaultPreset: 'wide',
      forceTheme: null,
      defaultSize: { w: 1280, h: 720 },
    },
    tvStudio: {
      id: 'tvStudio',
      label: 'TV Stüdyo',
      hint: 'Koyu yayın stüdyosu + alt haber kuşağı',
      slug: 'tv-studyo',
      defaultPreset: 'auto',
      forceTheme: 'dark',
      defaultSize: { w: 1440, h: 820 },
    },
    socialSquare: {
      id: 'socialSquare',
      label: 'Sosyal Kare 1:1',
      hint: 'Kare sosyal medya posteri · 1080×1080',
      slug: 'sosyal-kare-1x1',
      defaultPreset: 'square',
      forceTheme: null,
      defaultSize: { w: 1080, h: 1080 },
    },
    story: {
      id: 'story',
      label: 'Hikaye 9:16',
      hint: 'Dikey hikaye özet posteri · 1080×1920',
      slug: 'hikaye-9x16',
      defaultPreset: 'story',
      forceTheme: null,
      defaultSize: { w: 1080, h: 1920 },
    },
  };

  const exportState = {
    initialized: false,
    isOpen: false,
    isRendering: false,
    renderSeq: 0,
    template: 'classic', // 'classic' | 'headline' | 'tvStudio' | 'socialSquare' | 'story'
    scope: 'both', // 'both' | 'parliament' | 'map'
    layout: 'side', // 'side' | 'stack' (yalnızca 'both' modunda)
    preset: 'auto', // 'auto' | 'square' | 'story' | 'wide' | 'a4_landscape' | 'a4_portrait'
    theme: 'light', // 'light' | 'dark'
    customThemeDirty: false,
    scale: 2, // 1 | 2
    showSummary: true,
    showFooter: true,
    title: '',
    customTitleDirty: false,
    lastCanvas: null,
    lastMeta: { w: 0, h: 0, landscape: true },
  };

  function safeHex(hex, fallback = '#64748b') {
    const s = String(hex || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    }
    return fallback;
  }

  function hexToRgba(hex, alpha = 1) {
    const h = safeHex(hex, '#64748b');
    const r = parseInt(h.slice(1, 3), 16);
    const g = parseInt(h.slice(3, 5), 16);
    const b = parseInt(h.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function formatTrPct(val, digits = 1) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0,0';
    return n.toFixed(digits).replace('.', ',');
  }

  function formatTrDate(date = new Date()) {
    try {
      return new Intl.DateTimeFormat('tr-TR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function buildSlugFilename(ext, opts = {}) {
    const rawTitle = (exportState.title || 'turkiye-secim-simulasyonu')
      .toLowerCase()
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 52);
    const scope = opts.scope || exportState.scope;
    const tplId = opts.template || exportState.template || 'classic';
    const presetId = opts.preset || exportState.preset || 'auto';
    const scopeTag = scope === 'both' ? 'parlamento-harita' : scope === 'parliament' ? 'parlamento' : 'harita';
    const tplCfg = STYLE_TEMPLATES[tplId] || STYLE_TEMPLATES.classic;
    const tplTag = tplCfg.slug ? `-${tplCfg.slug}` : '';
    const presetCfg = DIMENSION_PRESETS[presetId] || DIMENSION_PRESETS.auto;
    const presetTag = (!tplTag && presetCfg.slug) ? `-${presetCfg.slug}` : '';
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    return `${rawTitle || 'secim-simulasyonu'}${tplTag}-${scopeTag}${presetTag}-${stamp}.${ext}`;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function fillRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
    roundRectPath(ctx, x, y, w, h, r);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function truncateText(ctx, text, maxWidth) {
    const str = String(text || '');
    if (!maxWidth || ctx.measureText(str).width <= maxWidth) return str;
    let out = str;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out}…`;
  }

  function getActiveSystemLabel() {
    if (typeof state === 'undefined') return "D'Hondt";
    const sys = state.seatSystem === 'milliBakiye' ? 'Milli Bakiye' : "D'Hondt";
    const thrOn = state.thresholdEnabled !== false;
    const thrPct = Number.isFinite(Number(state.thresholdPct)) ? Number(state.thresholdPct) : 7;
    const thrLabel = thrOn ? `%${formatTrPct(thrPct, thrPct % 1 === 0 ? 0 : 1)} Baraj` : 'Barajsız';
    return `${sys} · ${thrLabel}`;
  }

  function getMapModeLabel() {
    if (typeof state === 'undefined') return '81 İl · Kazanan';
    if (state.electionView === 'presidential') {
      const pres = typeof getActivePresData === 'function' ? getActivePresData() : null;
      const roundStr = pres?.isRunoff ? 'CB 2. Tur' : 'CB 1. Tur';
      const pModeMap = {
        winner: 'Kazanan Aday',
        candidate: 'Tek Aday',
        turnout: 'Katılım',
      };
      const extra =
        state.presMapMode === 'candidate' && pres?.candById?.[state.presMapCandId]
          ? `: ${pres.candById[state.presMapCandId].name}`
          : '';
      return `${roundStr} · ${pModeMap[state.presMapMode] || 'Kazanan Aday'}${extra}`;
    }

    const levelStr = state.mapLevel === 'district'
      ? '973 İlçe'
      : state.mapLevel === 'region'
        ? '7 Bölge'
        : state.zoomedProvinceId && typeof PROVINCE_BY_ID !== 'undefined' && PROVINCE_BY_ID[state.zoomedProvinceId]
          ? `${PROVINCE_BY_ID[state.zoomedProvinceId].name} İlçeleri`
          : '81 İl';

    const effectiveMode = state.mapMode === 'parliament'
      ? (state.lastExportMapMode || 'winner')
      : state.mapMode;

    const modeLabels = {
      winner: 'Kazanan Parti',
      flipped: 'Değişen İller',
      party: 'Tek Parti',
      partyDelta: 'Oy Değişimi',
      alliance: 'İttifak',
      turnout: 'Katılım Oranı',
      region: 'Bölgesel Bakış',
    };

    let detail = modeLabels[effectiveMode] || 'Kazanan Parti';
    if ((effectiveMode === 'party' || effectiveMode === 'partyDelta') && typeof PARTY_BY_ID !== 'undefined' && PARTY_BY_ID[state.mapPartyId]) {
      detail += `: ${PARTY_BY_ID[state.mapPartyId].short || PARTY_BY_ID[state.mapPartyId].name}`;
    }
    return `${levelStr} · ${detail}`;
  }

  function getCoalitionSnapshot(sim) {
    if (!sim || typeof getSimCoalitionGroupsData !== 'function') return null;
    const hasStored =
      (Array.isArray(state.simCoalitionGroups) && state.simCoalitionGroups.some((g) => Array.isArray(g.partyIds) && g.partyIds.length > 0)) ||
      (Array.isArray(state.simCoalitionPartyIds) && state.simCoalitionPartyIds.length > 0);
    if (!hasStored) return null;
    try {
      const data = getSimCoalitionGroupsData(sim, false);
      if (!data || !data.hasAnySelection) return null;
      return data;
    } catch {
      return null;
    }
  }

  function getParliamentEntities(sim) {
    if (!sim || typeof PARTIES === 'undefined') return [];
    const effSeats = typeof getEffectiveSeatsTotal === 'function' ? getEffectiveSeatsTotal(sim) : (sim.seatsTotal || {});
    const isAllianceMode = state.parliamentDiagramMode === 'alliance' && Array.isArray(sim.allianceStats) && sim.allianceStats.length > 0;
    const orderedIds = typeof getResolvedDiagramPartyOrder === 'function'
      ? getResolvedDiagramPartyOrder(sim)
      : PARTIES.map((p) => p.id);
    const orderIdx = {};
    orderedIds.forEach((pid, i) => { orderIdx[pid] = i; });

    const out = [];
    if (isAllianceMode) {
      const covered = new Set();
      for (const a of sim.allianceStats) {
        const mems = (a.members || []).filter(Boolean);
        mems.forEach((m) => covered.add(m));
        const seats = mems.reduce((acc, m) => acc + (effSeats[m] || 0), 0);
        if (seats > 0) {
          const minOrder = mems.reduce((best, m) => Math.min(best, orderIdx[m] ?? 999), 999);
          out.push({
            id: `a:${a.id}`,
            name: a.name,
            short: a.name,
            color: safeHex(a.color, '#64748b'),
            seats,
            pct: Number(a.totalPct || 0),
            orderKey: minOrder,
          });
        }
      }
      for (const p of PARTIES) {
        if (covered.has(p.id)) continue;
        const seats = effSeats[p.id] || 0;
        if (seats > 0) {
          out.push({
            id: p.id,
            name: p.name,
            short: p.short || p.name,
            color: safeHex(p.color, '#64748b'),
            seats,
            pct: Number(sim.weightedNational?.[p.id] || 0),
            orderKey: orderIdx[p.id] ?? 999,
          });
        }
      }
    } else {
      for (const p of PARTIES) {
        const seats = effSeats[p.id] || 0;
        if (seats > 0) {
          out.push({
            id: p.id,
            name: p.name,
            short: p.short || p.name,
            color: safeHex(p.color, '#64748b'),
            seats,
            pct: Number(sim.weightedNational?.[p.id] || 0),
            orderKey: orderIdx[p.id] ?? 999,
          });
        }
      }
    }
    out.sort((a, b) => (a.orderKey - b.orderKey) || (b.seats - a.seats));
    return out;
  }

  function getDefaultTitle() {
    if (exportState.scope === 'parliament') return 'TBMM Parlamento Sandalye Dağılımı';
    if (exportState.scope === 'map') {
      return state.electionView === 'presidential'
        ? 'Cumhurbaşkanlığı Seçim Haritası'
        : 'Türkiye Seçim Simülasyonu Haritası';
    }
    return 'Türkiye Seçim Simülasyonu — Parlamento & Harita';
  }

  function getSvgViewBox(svgEl, fallback = '0 0 600 320') {
    const raw = (svgEl?.getAttribute('viewBox') || fallback).trim().split(/[\s,]+/).map(Number);
    if (raw.length === 4 && raw.every((n) => Number.isFinite(n)) && raw[2] > 0 && raw[3] > 0) {
      return { x: raw[0], y: raw[1], w: raw[2], h: raw[3] };
    }
    return { x: 0, y: 0, w: 600, h: 320 };
  }

  function serializeSvgWithStyles(svgEl, opts = {}) {
    const { isDark = false, isHemicycle = false } = opts;
    const vb = getSvgViewBox(svgEl, isHemicycle ? '0 0 600 320' : '-15 -15 1470 660');
    const clone = svgEl.cloneNode(true);

    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    clone.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    clone.setAttribute('width', String(Math.round(vb.w)));
    clone.setAttribute('height', String(Math.round(vb.h)));
    clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    clone.removeAttribute('class');
    clone.style.fontFamily = FONT_STACK;
    clone.style.overflow = 'visible';

    // Animasyon sınıflarını temizle ve opaklıkları doğrudan attribute olarak yaz
    if (isHemicycle) {
      const liveCircles = svgEl.querySelectorAll('circle.hc-seat');
      const cloneCircles = clone.querySelectorAll('circle.hc-seat');
      const dimNonCoal = svgEl.getAttribute('data-hc-coal-dim') === '1';
      cloneCircles.forEach((c, idx) => {
        const live = liveCircles[idx];
        c.removeAttribute('class');
        const inlineOp = live?.style?.opacity;
        const coalAttr = c.getAttribute('data-hc-coal');
        if (inlineOp !== undefined && inlineOp !== '') {
          c.setAttribute('opacity', inlineOp);
        } else if (coalAttr === '0' && dimNonCoal) {
          c.setAttribute('opacity', isDark ? '0.2' : '0.17');
        } else {
          c.setAttribute('opacity', '1');
        }
        c.removeAttribute('style');
        if (isDark && c.getAttribute('stroke') === 'rgba(15,23,42,0.16)') {
          c.setAttribute('stroke', 'rgba(255,255,255,0.14)');
        }
      });

      if (isDark) {
        clone.querySelectorAll('#parliamentHcGroupArcsG path.hc-coal-arc-casing').forEach((p) => {
          p.setAttribute('stroke', 'rgba(15,23,42,0.94)');
        });
        clone.querySelectorAll('#parliamentHcGroupArcsG line.hc-coal-arc-tick-casing').forEach((l) => {
          l.setAttribute('stroke', 'rgba(15,23,42,0.92)');
        });
        clone.querySelectorAll('#parliamentHcGroupArcsG path.hc-coal-arc-glow').forEach((p) => {
          p.setAttribute('opacity', '0.28');
        });
        clone.querySelectorAll('#parliamentHcGroupArcsG path.hc-coal-arc-sheen').forEach((p) => {
          p.setAttribute('stroke', 'rgba(255,255,255,0.34)');
        });
        clone.querySelectorAll('#hcCoalArcShadow feDropShadow').forEach((fe) => {
          fe.setAttribute('flood-color', '#020617');
          fe.setAttribute('flood-opacity', '0.48');
        });
      }

      const centerG = clone.querySelector('#parliamentHcCenterG');
      if (centerG) centerG.removeAttribute('class');

      // Koyu tema için diyagram içindeki koyu nötr metin ve podyum renklerini uyarla
      if (isDark) {
        const podiumGrad = clone.querySelector('#hcPodiumGrad');
        if (podiumGrad) {
          const stops = podiumGrad.querySelectorAll('stop');
          if (stops[0]) { stops[0].setAttribute('stop-color', '#1e293b'); stops[0].setAttribute('stop-opacity', '0.96'); }
          if (stops[1]) { stops[1].setAttribute('stop-color', '#0f172a'); stops[1].setAttribute('stop-opacity', '0.92'); }
          if (stops[2]) { stops[2].setAttribute('stop-color', '#020617'); stops[2].setAttribute('stop-opacity', '0.88'); }
        }
        const archGrad = clone.querySelector('#hcArchBandGrad');
        if (archGrad) {
          const stops = archGrad.querySelectorAll('stop');
          if (stops[0]) { stops[0].setAttribute('stop-color', '#334155'); stops[0].setAttribute('stop-opacity', '0.32'); }
          if (stops[1]) { stops[1].setAttribute('stop-color', '#1e293b'); stops[1].setAttribute('stop-opacity', '0.45'); }
          if (stops[2]) { stops[2].setAttribute('stop-color', '#475569'); stops[2].setAttribute('stop-opacity', '0.28'); }
        }
        clone.querySelectorAll('#parliamentHcThresholdsG line, #parliamentHcThresholdsG path').forEach((el) => {
          if (el.getAttribute('stroke') === '#000000') {
            el.setAttribute('stroke', '#e2e8f0');
          }
        });
        clone.querySelectorAll('#parliamentHcThresholdsG text').forEach((el) => {
          const f = (el.getAttribute('fill') || '').toLowerCase();
          if (f === '#000000' || f === '#0f172a' || f === '#1e293b' || f === '#334155') {
            el.setAttribute('fill', '#e2e8f0');
          }
          if (el.getAttribute('stroke') === '#ffffff' || el.getAttribute('stroke') === '#f8fafc') {
            el.setAttribute('stroke', '#0f172a');
          }
        });
        clone.querySelectorAll('text').forEach((t) => {
          const f = (t.getAttribute('fill') || '').toLowerCase();
          if (f === '#0f172a') t.setAttribute('fill', '#f8fafc');
          else if (f === '#334155') t.setAttribute('fill', '#cbd5e1');
          else if (f === '#64748b') t.setAttribute('fill', '#94a3b8');
          t.style.fontFamily = FONT_STACK;
        });
      } else {
        clone.querySelectorAll('text').forEach((t) => {
          t.style.fontFamily = FONT_STACK;
        });
      }
    } else {
      // Harita SVG'si: görünmeyen katmanları temizle, fontları normalize et
      clone.querySelectorAll('g').forEach((g) => {
        if (g.style && g.style.display === 'none') {
          g.remove();
        }
      });
      clone.querySelectorAll('text').forEach((t) => {
        t.style.fontFamily = FONT_STACK;
        const fill = (t.getAttribute('fill') || '').toLowerCase();
        if (isDark && (fill === '#0f172a' || fill === '#1e293b' || fill === '#334155')) {
          t.setAttribute('fill', '#f8fafc');
          if (!t.getAttribute('stroke')) {
            t.setAttribute('stroke', '#0f172a');
            t.setAttribute('stroke-width', '2.5');
            t.setAttribute('paint-order', 'stroke');
          }
        }
      });
      // Seçili gölge filtresi ID çakışmasını önlemek için benzersiz tut
      const selGlow = clone.querySelector('#selectedGlow');
      if (selGlow) selGlow.setAttribute('id', 'exportSelectedGlow');
      clone.querySelectorAll('[filter="url(#selectedGlow)"]').forEach((el) => {
        el.setAttribute('filter', 'url(#exportSelectedGlow)');
      });
    }

    const serializer = new XMLSerializer();
    let markup = serializer.serializeToString(clone);
    if (!markup.startsWith('<?xml')) {
      markup = `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`;
    }
    return { markup, vb };
  }

  function svgToImage(markup) {
    return new Promise((resolve, reject) => {
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err || new Error('SVG görsele dönüştürülemedi.'));
      };
      img.src = url;
    });
  }

  const _snapCache = {
    hcPrepared: false,
    mapPrepared: false,
    rasterByTheme: {
      light: { hc: null, map: null },
      dark: { hc: null, map: null },
    },
  };

  function resetExportSnapCache() {
    _snapCache.hcPrepared = false;
    _snapCache.mapPrepared = false;
    _snapCache.rasterByTheme.light.hc = null;
    _snapCache.rasterByTheme.light.map = null;
    _snapCache.rasterByTheme.dark.hc = null;
    _snapCache.rasterByTheme.dark.map = null;
  }

  function prepareFreshSnapshots(sim, opts = {}) {
    // 1. Diyagram SVG'sini her açılışta bir kez güncel tut
    const hcSvg = document.getElementById('parliamentHemicycleSvg');
    const needHc = opts.needHc !== undefined ? Boolean(opts.needHc) : exportState.scope !== 'map';
    if (hcSvg && sim && typeof renderParliamentHemicycle === 'function') {
      if (!hcSvg.querySelector('circle.hc-seat') || (needHc && !_snapCache.hcPrepared)) {
        try {
          renderParliamentHemicycle(sim, { force: true });
          _snapCache.hcPrepared = true;
        } catch {
          // canlı DOM çizimi hata verirse mevcut SVG'yi kullan
        }
      }
    }

    // 2. Harita SVG'si Diyagram modundayken güncellenmez; modal başına bir kez son harita modunu çizip geri al
    const mapSvg = document.getElementById('turkeyMapSvg');
    const needMap = opts.needMap !== undefined ? Boolean(opts.needMap) : exportState.scope !== 'parliament';
    if (
      mapSvg &&
      sim &&
      typeof updateMapVisuals === 'function' &&
      state.electionView !== 'presidential' &&
      state.mapMode === 'parliament' &&
      needMap &&
      !_snapCache.mapPrepared
    ) {
      const savedMode = state.mapMode;
      const savedBadgeText = document.getElementById('mapStatusBadge')?.textContent;
      try {
        state.mapMode = state.lastExportMapMode || 'winner';
        updateMapVisuals();
        _snapCache.mapPrepared = true;
      } finally {
        state.mapMode = savedMode;
        const badgeEl = document.getElementById('mapStatusBadge');
        if (badgeEl && typeof savedBadgeText === 'string') {
          badgeEl.textContent = savedBadgeText;
        }
      }
    }

    return { hcSvg, mapSvg };
  }

  async function getSingleAssetRaster(kind, isDark, sim) {
    const isHc = kind === 'parliament';
    const { hcSvg, mapSvg } = prepareFreshSnapshots(sim, {
      needHc: isHc,
      needMap: !isHc,
    });
    const svgEl = isHc ? hcSvg : mapSvg;
    if (!svgEl) {
      throw new Error(isHc ? 'Parlamento diyagramı bulunamadı.' : 'Harita görseli bulunamadı.');
    }
    const themeKey = isDark ? 'dark' : 'light';
    const cacheKey = isHc ? 'hc' : 'map';
    const rBucket = _snapCache.rasterByTheme[themeKey];
    if (rBucket[cacheKey]) {
      return { ...rBucket[cacheKey], svgEl };
    }
    const serialized = serializeSvgWithStyles(svgEl, { isDark, isHemicycle: isHc });
    const img = await svgToImage(serialized.markup);
    const res = { img, vb: serialized.vb };
    rBucket[cacheKey] = res;
    return { ...res, svgEl };
  }

  function getPalette(isDark) {
    if (isDark) {
      return {
        bgTop: '#0b1222',
        bgBottom: '#060b16',
        cardBg: 'rgba(15, 23, 42, 0.90)',
        cardBorder: 'rgba(148, 163, 184, 0.20)',
        subBg: 'rgba(30, 41, 59, 0.55)',
        subBorder: 'rgba(148, 163, 184, 0.16)',
        textPrimary: '#f8fafc',
        textSecondary: '#cbd5e1',
        textMuted: '#94a3b8',
        divider: 'rgba(148, 163, 184, 0.16)',
        gridDot: 'rgba(148, 163, 184, 0.08)',
        accent: '#818cf8',
        badgeBg: 'rgba(30, 41, 59, 0.92)',
        badgeBorder: 'rgba(148, 163, 184, 0.28)',
        pdfBgRgb: [6, 11, 22],
      };
    }
    return {
      bgTop: '#f8fafc',
      bgBottom: '#e8eef6',
      cardBg: 'rgba(255, 255, 255, 0.96)',
      cardBorder: 'rgba(203, 213, 225, 0.90)',
      subBg: 'rgba(241, 245, 249, 0.92)',
      subBorder: 'rgba(203, 213, 225, 0.80)',
      textPrimary: '#0f172a',
      textSecondary: '#334155',
      textMuted: '#64748b',
      divider: 'rgba(203, 213, 225, 0.72)',
      gridDot: 'rgba(100, 116, 139, 0.08)',
      accent: '#4f46e5',
      badgeBg: '#f1f5f9',
      badgeBorder: 'rgba(203, 213, 225, 0.90)',
      pdfBgRgb: [238, 242, 247],
    };
  }

  const _gridPatternCache = Object.create(null);

  function getGridDotPattern(ctx, dotColor) {
    let tile = _gridPatternCache[dotColor];
    if (!tile) {
      tile = document.createElement('canvas');
      tile.width = 28;
      tile.height = 28;
      const tCtx = tile.getContext('2d');
      if (tCtx) {
        tCtx.fillStyle = dotColor;
        tCtx.fillRect(14, 14, 1.5, 1.5);
      }
      _gridPatternCache[dotColor] = tile;
    }
    return ctx.createPattern(tile, 'repeat');
  }

  function drawBackground(ctx, w, h, pal, isDark) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle radial highlights matching app aesthetic
    const aura1 = ctx.createRadialGradient(w * 0.12, h * 0.04, 10, w * 0.12, h * 0.04, w * 0.45);
    aura1.addColorStop(0, isDark ? 'rgba(99, 102, 241, 0.18)' : 'rgba(99, 102, 241, 0.09)');
    aura1.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = aura1;
    ctx.fillRect(0, 0, w, h);

    const aura2 = ctx.createRadialGradient(w * 0.88, h * 0.08, 10, w * 0.88, h * 0.08, w * 0.42);
    aura2.addColorStop(0, isDark ? 'rgba(14, 165, 233, 0.14)' : 'rgba(14, 165, 233, 0.07)');
    aura2.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = aura2;
    ctx.fillRect(0, 0, w, h);

    // Fine architectural grid dots (cached pattern)
    const pat = getGridDotPattern(ctx, pal.gridDot);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, w, h);
    } else {
      const step = 28;
      ctx.fillStyle = pal.gridDot;
      for (let x = step / 2; x < w; x += step) {
        for (let y = step / 2; y < h; y += step) {
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }
    }
  }

  function drawStackedBar(ctx, x, y, w, h, entities, totalVal, pal, showMidLine = false, midLabel = '301') {
    const r = Math.min(8, h / 2);
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();

    ctx.fillStyle = pal.subBg;
    ctx.fillRect(x, y, w, h);

    let cx = x;
    const denom = Math.max(1, totalVal);
    entities.forEach((ent) => {
      const segW = (ent.seats / denom) * w;
      if (segW <= 0) return;
      ctx.fillStyle = ent.color;
      ctx.fillRect(cx, y, Math.ceil(segW + 0.5), h);
      // İnce ayraç çizgisi
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(cx + segW - 1, y, 1, h);
      cx += segW;
    });
    ctx.restore();

    roundRectPath(ctx, x, y, w, h, r);
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (showMidLine) {
      const mx = x + w / 2;
      ctx.strokeStyle = pal.textPrimary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx, y - 3);
      ctx.lineTo(mx, y + h + 3);
      ctx.stroke();

      ctx.font = `800 10px ${FONT_STACK}`;
      ctx.fillStyle = pal.textSecondary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(midLabel, mx, y - 5);
    }
  }

  function drawSummaryStrip(ctx, x, y, w, h, sim, entities, coalSnap, pal, isDark) {
    fillRoundRect(ctx, x, y, w, h, 12, pal.cardBg, pal.cardBorder, 1);

    const padX = 18;
    const innerW = w - padX * 2;
    const totalSeats = entities.reduce((acc, e) => acc + e.seats, 0) || 600;
    const isPres = state.electionView === 'presidential' && exportState.scope === 'map';

    if (isPres && typeof getActivePresData === 'function' && getActivePresData()) {
      const pres = getActivePresData();
      const candList = (pres.rankedNational || []).filter((c) => c.val > 0.05).slice(0, 6);
      const barY = y + 32;
      drawStackedBar(
        ctx,
        x + padX,
        barY,
        innerW,
        16,
        candList.map((c) => ({ seats: c.val, color: safeHex(c.color, '#64748b') })),
        Math.max(100, candList.reduce((a, b) => a + b.val, 0)),
        pal,
        true,
        '%50'
      );

      ctx.font = `800 12px ${FONT_STACK}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pres.isRunoff ? 'Cumhurbaşkanlığı 2. Tur Sonuçları' : 'Cumhurbaşkanlığı 1. Tur Sonuçları', x + padX, y + 16);

      // Aday rozetleri
      let lx = x + padX;
      const ly = y + 68;
      candList.forEach((c) => {
        const text = `${c.name}  %${formatTrPct(c.val, 2)}`;
        ctx.font = `700 11.5px ${FONT_STACK}`;
        const tw = ctx.measureText(text).width + 26;
        if (lx + tw > x + w - padX) return;
        fillRoundRect(ctx, lx, ly - 11, tw, 22, 6, pal.subBg, pal.subBorder, 1);
        ctx.fillStyle = safeHex(c.color, '#64748b');
        ctx.beginPath();
        ctx.arc(lx + 11, ly, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, lx + 20, ly + 0.5);
        lx += tw + 8;
      });
      return;
    }

    // Üst satır: Başlık + aktif koalisyon özeti
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`TBMM ${totalSeats} Milletvekili · Ulusal Dağılım`, x + padX, y + 17);

    if (coalSnap && Array.isArray(coalSnap.groups) && coalSnap.groups.some((g) => g.selected?.length > 0)) {
      let rx = x + w - padX;
      const activeGrps = coalSnap.groups.filter((g) => g.selected?.length > 0);
      for (let i = activeGrps.length - 1; i >= 0; i--) {
        const g = activeGrps[i];
        const txt = `${g.name}: ${g.sumSeats} MV (%${formatTrPct(g.sumPct, 1)})`;
        ctx.font = `700 11px ${FONT_STACK}`;
        const bw = ctx.measureText(txt).width + 24;
        fillRoundRect(
          ctx,
          rx - bw,
          y + 7,
          bw,
          20,
          6,
          hexToRgba(g.accent || '#4f46e5', isDark ? 0.24 : 0.12),
          hexToRgba(g.accent || '#4f46e5', isDark ? 0.58 : 0.42),
          1
        );
        ctx.fillStyle = safeHex(g.accent, '#4f46e5');
        ctx.beginPath();
        ctx.arc(rx - bw + 10, y + 17, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, rx - bw + 18, y + 17.5);
        rx -= bw + 8;
      }
    } else {
      ctx.font = `600 11px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Salt Çoğunluk: ${Math.floor(totalSeats / 2) + 1} · Referandum: ${Math.round(totalSeats * 0.6)} · Anayasa: ${Math.ceil((totalSeats * 2) / 3)}`, x + w - padX, y + 17);
    }

    // Yığılmış 600 MV çubuğu
    const barY = y + 36;
    drawStackedBar(ctx, x + padX, barY, innerW, 18, entities, totalSeats, pal, true, String(Math.floor(totalSeats / 2) + 1));

    // Parti sandalye & oy rozetleri
    const chipsY = y + 73;
    let cx = x + padX;
    let row = 0;
    const maxRows = h >= 115 ? 2 : 1;
    const rowStep = 26;

    entities.forEach((ent) => {
      const pctText = `%${formatTrPct(ent.pct, 1)}`;
      const label = `${ent.short}`;
      const seatsStr = `${ent.seats} MV`;
      ctx.font = `800 11px ${FONT_STACK}`;
      const wLabel = ctx.measureText(label).width;
      ctx.font = `700 11px ${FONT_STACK}`;
      const wSeats = ctx.measureText(seatsStr).width;
      ctx.font = `600 10.5px ${FONT_STACK}`;
      const wPct = ctx.measureText(pctText).width;
      const chipW = 20 + wLabel + 7 + wSeats + 6 + wPct + 10;

      if (cx + chipW > x + w - padX) {
        row += 1;
        cx = x + padX;
        if (row >= maxRows) return;
      }

      const ry = chipsY + row * rowStep;
      fillRoundRect(ctx, cx, ry - 11, chipW, 22, 6, pal.subBg, pal.subBorder, 1);
      ctx.fillStyle = ent.color;
      ctx.beginPath();
      ctx.arc(cx + 10, ry, 4.5, 0, Math.PI * 2);
      ctx.fill();

      let tx = cx + 19;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `800 11px ${FONT_STACK}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.fillText(label, tx, ry + 0.5);
      tx += wLabel + 7;

      ctx.font = `700 11px ${FONT_STACK}`;
      ctx.fillStyle = pal.textSecondary;
      ctx.fillText(seatsStr, tx, ry + 0.5);
      tx += wSeats + 6;

      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(pctText, tx, ry + 0.5);

      cx += chipW + 7;
    });
  }

  function drawPanelCard(ctx, x, y, w, h, title, subtitle, img, vb, pal, isDark) {
    fillRoundRect(ctx, x, y, w, h, 14, pal.cardBg, pal.cardBorder, 1);

    // Panel içi başlık bandı
    const headH = 44;
    ctx.fillStyle = pal.textPrimary;
    ctx.font = `800 13.5px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateText(ctx, title, w * 0.58), x + 18, y + headH / 2);

    if (subtitle) {
      ctx.font = `600 11px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      const badgeText = truncateText(ctx, subtitle, w * 0.42);
      const bw = ctx.measureText(badgeText).width + 16;
      fillRoundRect(ctx, x + w - 18 - bw, y + headH / 2 - 11, bw, 22, 6, pal.badgeBg, pal.badgeBorder, 1);
      ctx.fillStyle = pal.textSecondary;
      ctx.textAlign = 'right';
      ctx.fillText(badgeText, x + w - 26, y + headH / 2 + 0.5);
    }

    // Ayraç
    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + headH);
    ctx.lineTo(x + w - 14, y + headH);
    ctx.stroke();

    // SVG görsel sahne alanı
    const stagePad = 14;
    const sx = x + stagePad;
    const sy = y + headH + 10;
    const sw = w - stagePad * 2;
    const sh = h - headH - 22;

    fillRoundRect(
      ctx,
      sx,
      sy,
      sw,
      sh,
      10,
      isDark ? 'rgba(2, 6, 23, 0.42)' : 'rgba(241, 245, 249, 0.65)',
      pal.subBorder,
      1
    );

    if (img && vb && vb.w > 0 && vb.h > 0) {
      const innerPad = 12;
      const availW = Math.max(10, sw - innerPad * 2);
      const availH = Math.max(10, sh - innerPad * 2);
      const scale = Math.min(availW / vb.w, availH / vb.h);
      const dw = vb.w * scale;
      const dh = vb.h * scale;
      const dx = sx + (sw - dw) / 2;
      const dy = sy + (sh - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }
  }

  function getRankedDisplayEntities(sim, scope) {
    const isPresView = typeof state !== 'undefined' && state.electionView === 'presidential' && scope !== 'parliament';
    const presData = isPresView && typeof getActivePresData === 'function' ? getActivePresData() : null;
    if (isPresView && presData && Array.isArray(presData.rankedNational) && presData.rankedNational.length > 0) {
      return {
        isPres: true,
        presData,
        items: presData.rankedNational
          .filter((c) => Number(c.val) > 0.05)
          .map((c) => ({
            id: c.cand?.id || c.name,
            name: c.cand?.name || c.name || 'Aday',
            short: c.cand?.name || c.name || 'Aday',
            color: safeHex(c.cand?.color || c.color, '#64748b'),
            pct: Number(c.val || 0),
            seats: 0,
            isPres: true,
          })),
      };
    }

    let items = getParliamentEntities(sim);
    if (!items.length && sim?.weightedNational && typeof PARTIES !== 'undefined') {
      items = PARTIES
        .map((p) => ({
          id: p.id,
          name: p.name,
          short: p.short || p.name,
          color: safeHex(p.color, '#64748b'),
          seats: 0,
          pct: Number(sim.weightedNational[p.id] || 0),
        }))
        .filter((e) => e.pct > 0.1)
        .sort((a, b) => b.pct - a.pct);
    } else {
      items = items.slice().sort((a, b) => (b.seats - a.seats) || (b.pct - a.pct));
    }
    return { isPres: false, presData: null, items };
  }

  function drawScopePanels(ctx, x, y, w, h, scope, layout, isTallRatio, hcResult, mapResult, coalSnap, hcSubtitle, mapText, pal, isDark) {
    if (scope === 'both') {
      const gap = isTallRatio ? 18 : 16;
      if (layout === 'stack' || isTallRatio) {
        const stackAvail = Math.max(180, h - gap);
        const hcH = Math.round(stackAvail * 0.47);
        const mapH = stackAvail - hcH;
        drawPanelCard(
          ctx, x, y, w, hcH,
          'TBMM Parlamento Diyagramı',
          coalSnap && coalSnap.groups?.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon Aktif` : hcSubtitle,
          hcResult?.img, hcResult?.vb, pal, isDark
        );
        drawPanelCard(
          ctx, x, y + hcH + gap, w, mapH,
          state.electionView === 'presidential' ? 'Cumhurbaşkanlığı Seçim Haritası' : 'Türkiye Seçim Haritası',
          mapText,
          mapResult?.img, mapResult?.vb, pal, isDark
        );
      } else {
        const leftW = Math.round((w - gap) * 0.44);
        const rightW = w - gap - leftW;
        drawPanelCard(
          ctx, x, y, leftW, h,
          'TBMM Parlamento Diyagramı',
          coalSnap && coalSnap.groups?.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon` : hcSubtitle,
          hcResult?.img, hcResult?.vb, pal, isDark
        );
        drawPanelCard(
          ctx, x + leftW + gap, y, rightW, h,
          state.electionView === 'presidential' ? 'Cumhurbaşkanlığı Seçim Haritası' : 'Türkiye Seçim Haritası',
          mapText,
          mapResult?.img, mapResult?.vb, pal, isDark
        );
      }
    } else if (scope === 'parliament') {
      drawPanelCard(
        ctx, x, y, w, h,
        'TBMM Parlamento Diyagramı',
        coalSnap && coalSnap.groups?.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon Aktif` : hcSubtitle,
        hcResult?.img, hcResult?.vb, pal, isDark
      );
    } else {
      drawPanelCard(
        ctx, x, y, w, h,
        state.electionView === 'presidential' ? 'Cumhurbaşkanlığı Seçim Haritası' : 'Türkiye Seçim Haritası',
        mapText,
        mapResult?.img, mapResult?.vb, pal, isDark
      );
    }
  }

  function drawHeadlineTemplateCanvas(ctx, logicalW, logicalH, stateSnap) {
    const {
      pal, isDark, scope, layout, titleText, systemText, mapText, dateStr,
      sim, entities, coalSnap, hcSubtitle, hcResult, mapResult, hasSummary, hasFooter, scale,
    } = stateSnap;
    const rankedInfo = getRankedDisplayEntities(sim, scope);
    const items = rankedInfo.items;
    const leader = items[0] || null;
    const runner = items[1] || null;
    const isPres = rankedInfo.isPres;

    drawBackground(ctx, logicalW, logicalH, pal, isDark);

    // Üst manşet aksan şeridi
    const leadGrad = ctx.createLinearGradient(0, 0, logicalW, 0);
    leadGrad.addColorStop(0, leader ? leader.color : '#4f46e5');
    leadGrad.addColorStop(0.55, '#4f46e5');
    leadGrad.addColorStop(1, runner ? runner.color : '#0ea5e9');
    ctx.fillStyle = leadGrad;
    ctx.fillRect(0, 0, logicalW, 6);

    const pad = logicalW >= 1200 ? 26 : 22;
    const gap = 14;
    const contentW = logicalW - pad * 2;
    const headerH = 56;
    const topY = pad + 2;

    // Sol manşet etiketi + Başlık
    const badgeW = 108;
    fillRoundRect(ctx, pad, topY + 4, badgeW, 24, 6, leader ? leader.color : '#4f46e5', null);
    ctx.font = `900 10.5px ${FONT_STACK}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SEÇİM MANŞETİ', pad + badgeW / 2, topY + 16.5);

    ctx.font = `900 22px ${FONT_STACK}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateText(ctx, titleText, contentW - badgeW - 220), pad + badgeW + 12, topY + 16.5);

    ctx.font = `600 11px ${FONT_STACK}`;
    ctx.fillStyle = pal.textMuted;
    const subParts = ['Türkiye Seçim Simülasyonu', systemText];
    if (scope !== 'parliament') subParts.push(mapText);
    ctx.fillText(truncateText(ctx, subParts.join('  ·  '), contentW - 210), pad, topY + 42);

    ctx.font = `700 11px ${FONT_STACK}`;
    const pillW = Math.max(140, ctx.measureText(dateStr).width + 22);
    fillRoundRect(ctx, logicalW - pad - pillW, topY + 6, pillW, 26, 7, pal.cardBg, pal.cardBorder, 1);
    ctx.fillStyle = pal.textSecondary;
    ctx.textAlign = 'center';
    ctx.fillText(dateStr, logicalW - pad - pillW / 2, topY + 19.5);

    let curY = topY + headerH + 6;
    const heroH = hasSummary ? 116 : 0;
    const footerH = hasFooter ? 24 : 0;
    const footerGap = hasFooter ? 10 : 0;

    if (hasSummary) {
      const leftCardW = Math.round(contentW * 0.37);
      const rightCardW = contentW - leftCardW - gap;

      // Sol Lider Manşet Kartı
      fillRoundRect(ctx, pad, curY, leftCardW, heroH, 13, pal.cardBg, pal.cardBorder, 1);
      if (leader) {
        fillRoundRect(ctx, pad, curY, 7, heroH, 4, leader.color, null);
        ctx.font = `800 10.5px ${FONT_STACK}`;
        ctx.fillStyle = leader.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(isPres ? '1. SIRA ADAY' : '1. PARTİ · TBMM LİDERİ', pad + 18, curY + 20);

        ctx.font = `900 22px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.fillText(truncateText(ctx, leader.name, leftCardW - 150), pad + 18, curY + 48);

        ctx.font = `900 28px ${FONT_STACK}`;
        ctx.fillStyle = leader.color;
        ctx.textAlign = 'right';
        const leadStat = isPres ? `%${formatTrPct(leader.pct, 2)}` : `${leader.seats} MV`;
        ctx.fillText(leadStat, pad + leftCardW - 16, curY + 46);

        ctx.font = `700 12px ${FONT_STACK}`;
        ctx.fillStyle = pal.textSecondary;
        ctx.textAlign = 'left';
        const subMetric = isPres
          ? (rankedInfo.presData?.isRunoff ? '2. Tur Kesinleşme Tahmini' : (leader.pct >= 50.01 ? '1. Turda %50+1 Aşıldı' : '2. Tur Eşiği: %50+1'))
          : `Ulusal Oy: %${formatTrPct(leader.pct, 2)}  ·  ${leader.seats >= 301 ? '301 Salt Çoğunluk Sağlandı' : `301'e ${301 - leader.seats} MV`}`;
        ctx.fillText(truncateText(ctx, subMetric, leftCardW - 34), pad + 18, curY + 76);

        if (runner) {
          const diffStr = isPres
            ? `2. ${runner.short}: %${formatTrPct(runner.pct, 2)} (Fark +${formatTrPct(leader.pct - runner.pct, 2)} puan)`
            : `2. ${runner.short}: ${runner.seats} MV · %${formatTrPct(runner.pct, 1)} (Fark +${leader.seats - runner.seats} MV)`;
          ctx.font = `600 10.5px ${FONT_STACK}`;
          ctx.fillStyle = pal.textMuted;
          ctx.fillText(truncateText(ctx, diffStr, leftCardW - 34), pad + 18, curY + 98);
        }
      }

      // Sağ İlk 6 Sıra & Çoğunluk Çubuğu Kartı
      const rx = pad + leftCardW + gap;
      fillRoundRect(ctx, rx, curY, rightCardW, heroH, 13, pal.cardBg, pal.cardBorder, 1);

      const topList = items.slice(0, 6);
      const cols = 3;
      const cellGap = 8;
      const cellW = Math.floor((rightCardW - 28 - cellGap * (cols - 1)) / cols);
      const cellH = 32;

      topList.forEach((ent, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = rx + 14 + col * (cellW + cellGap);
        const cy = curY + 12 + row * (cellH + 6);
        fillRoundRect(ctx, cx, cy, cellW, cellH, 7, pal.subBg, pal.subBorder, 1);
        ctx.fillStyle = ent.color;
        ctx.fillRect(cx + 6, cy + 7, 4, cellH - 14);

        ctx.font = `800 11px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateText(ctx, `${i + 1}. ${ent.short}`, cellW - 76), cx + 15, cy + 16);

        ctx.font = `800 11px ${FONT_STACK}`;
        ctx.fillStyle = pal.textSecondary;
        ctx.textAlign = 'right';
        const valStr = isPres ? `%${formatTrPct(ent.pct, 1)}` : `${ent.seats} MV`;
        ctx.fillText(valStr, cx + cellW - 8, cy + 16);
      });

      const totalSeats = entities.reduce((acc, e) => acc + e.seats, 0) || 600;
      const barEntities = isPres
        ? items.slice(0, 6).map((c) => ({ seats: c.pct, color: c.color }))
        : entities;
      const barDenom = isPres ? Math.max(100, barEntities.reduce((a, b) => a + b.seats, 0)) : totalSeats;
      drawStackedBar(
        ctx,
        rx + 14,
        curY + heroH - 22,
        rightCardW - 28,
        11,
        barEntities,
        barDenom,
        pal,
        true,
        isPres ? '%50' : '301'
      );

      curY += heroH + gap;
    }

    const bodyH = Math.max(220, logicalH - curY - footerGap - footerH - pad);
    drawScopePanels(
      ctx, pad, curY, contentW, bodyH,
      scope, layout, logicalW < logicalH,
      hcResult, mapResult, coalSnap, hcSubtitle, mapText, pal, isDark
    );

    if (hasFooter) {
      const fy = logicalH - pad - footerH / 2;
      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Haber Manşet Özeti · ${systemText} · ${logicalW * scale}×${logicalH * scale} px`, pad, fy);
      ctx.textAlign = 'right';
      ctx.fillText(dateStr, logicalW - pad, fy);
    }
  }

  function drawTvStudioTemplateCanvas(ctx, logicalW, logicalH, stateSnap) {
    const {
      scope, layout, titleText, systemText, mapText, dateStr,
      sim, entities, coalSnap, hcSubtitle, hcResult, mapResult, hasSummary, hasFooter, scale,
    } = stateSnap;
    const isDark = true;
    const studioPal = {
      ...getPalette(true),
      bgTop: '#040814',
      bgBottom: '#0a1224',
      cardBg: 'rgba(13, 21, 38, 0.94)',
      cardBorder: 'rgba(56, 189, 248, 0.28)',
      subBg: 'rgba(23, 35, 58, 0.78)',
      subBorder: 'rgba(148, 163, 184, 0.22)',
      divider: 'rgba(56, 189, 248, 0.18)',
      badgeBg: 'rgba(15, 23, 42, 0.96)',
      badgeBorder: 'rgba(56, 189, 248, 0.34)',
      pdfBgRgb: [4, 8, 20],
    };
    const rankedInfo = getRankedDisplayEntities(sim, scope);
    const items = rankedInfo.items;
    const isPres = rankedInfo.isPres;

    drawBackground(ctx, logicalW, logicalH, studioPal, true);

    // 3 renkli yayın stüdyosu üst şeridi
    const thirdW = Math.ceil(logicalW / 3);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(0, 0, thirdW, 5);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(thirdW, 0, thirdW, 5);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(thirdW * 2, 0, logicalW - thirdW * 2, 5);

    const pad = 26;
    const gap = 14;
    const contentW = logicalW - pad * 2;
    const headerH = 66;
    const topY = 20;

    // Stüdyo rozeti
    fillRoundRect(ctx, pad, topY + 6, 128, 30, 7, '#e11d48', null);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pad + 16, topY + 21, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `900 11px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SEÇİM STÜDYOSU', pad + 26, topY + 21.5);

    ctx.font = `900 23px ${FONT_STACK}`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(truncateText(ctx, titleText, contentW - 360), pad + 142, topY + 21);

    ctx.font = `600 11.5px ${FONT_STACK}`;
    ctx.fillStyle = '#94a3b8';
    const metaSub = `${systemText}${scope !== 'parliament' ? `  ·  ${mapText}` : ''}`;
    ctx.fillText(truncateText(ctx, metaSub, contentW - 260), pad, topY + 52);

    // Sağ üst tarih & çözünürlük kutusu
    ctx.font = `700 11px ${FONT_STACK}`;
    const dW = Math.max(152, ctx.measureText(dateStr).width + 24);
    fillRoundRect(ctx, logicalW - pad - dW, topY + 8, dW, 28, 7, studioPal.cardBg, studioPal.cardBorder, 1);
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(dateStr, logicalW - pad - dW / 2, topY + 22.5);

    ctx.strokeStyle = studioPal.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, topY + headerH);
    ctx.lineTo(logicalW - pad, topY + headerH);
    ctx.stroke();

    let curY = topY + headerH + 12;
    const stripH = hasSummary ? 78 : 0;
    const chyronH = hasFooter ? 46 : 0;
    const chyronGap = hasFooter ? 12 : 0;

    if (hasSummary) {
      const topCards = items.slice(0, 5);
      const nCards = Math.max(1, topCards.length);
      const cW = Math.floor((contentW - gap * (nCards - 1)) / nCards);
      topCards.forEach((ent, idx) => {
        const cx = pad + idx * (cW + gap);
        fillRoundRect(ctx, cx, curY, cW, stripH, 11, studioPal.cardBg, hexToRgba(ent.color, 0.5), 1.2);
        fillRoundRect(ctx, cx, curY, cW, 4, 2, ent.color, null);

        ctx.font = `800 12px ${FONT_STACK}`;
        ctx.fillStyle = '#cbd5e1';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateText(ctx, `${idx + 1}. ${ent.short}`, cW - 24), cx + 12, curY + 24);

        ctx.font = `900 22px ${FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        const mainVal = isPres ? `%${formatTrPct(ent.pct, 2)}` : `${ent.seats} MV`;
        ctx.fillText(mainVal, cx + 12, curY + 54);

        if (!isPres) {
          ctx.font = `700 13px ${FONT_STACK}`;
          ctx.fillStyle = ent.color;
          ctx.textAlign = 'right';
          ctx.fillText(`%${formatTrPct(ent.pct, 1)}`, cx + cW - 12, curY + 55);
        }
      });
      curY += stripH + gap;
    }

    const bodyH = Math.max(240, logicalH - curY - chyronGap - chyronH - 18);
    drawScopePanels(
      ctx, pad, curY, contentW, bodyH,
      scope, layout, logicalW < logicalH,
      hcResult, mapResult, coalSnap, hcSubtitle, mapText, studioPal, isDark
    );

    if (hasFooter) {
      const cy = logicalH - 18 - chyronH;
      fillRoundRect(ctx, pad, cy, contentW, chyronH, 10, '#0f172a', 'rgba(56, 189, 248, 0.36)', 1.2);
      fillRoundRect(ctx, pad, cy, 118, chyronH, 10, '#e11d48', null);
      ctx.font = `900 12px ${FONT_STACK}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SONUÇ ÖZETİ', pad + 59, cy + chyronH / 2 + 0.5);

      const tickerParts = items.slice(0, 5).map((e) =>
        isPres ? `${e.short} %${formatTrPct(e.pct, 2)}` : `${e.short}: ${e.seats} MV (%${formatTrPct(e.pct, 1)})`
      );
      if (coalSnap && coalSnap.groups?.some((g) => g.selected?.length > 0)) {
        const gTxt = coalSnap.groups.filter((g) => g.selected?.length > 0).map((g) => `${g.name} ${g.sumSeats} MV`).join(' · ');
        if (gTxt) tickerParts.push(`Koalisyon: ${gTxt}`);
      }
      ctx.font = `700 12.5px ${FONT_STACK}`;
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'left';
      ctx.fillText(truncateText(ctx, tickerParts.join('   •   '), contentW - 260), pad + 134, cy + chyronH / 2 + 0.5);

      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(`${logicalW * scale}×${logicalH * scale} px`, pad + contentW - 14, cy + chyronH / 2 + 0.5);
    }
  }

  function drawSocialSquareTemplateCanvas(ctx, logicalW, logicalH, stateSnap) {
    const {
      pal, isDark, scope, titleText, systemText, mapText, dateStr,
      sim, entities, coalSnap, hcSubtitle, hcResult, mapResult, hasSummary, hasFooter, scale,
    } = stateSnap;
    const rankedInfo = getRankedDisplayEntities(sim, scope);
    const items = rankedInfo.items;
    const isPres = rankedInfo.isPres;

    drawBackground(ctx, logicalW, logicalH, pal, isDark);

    const pad = 26;
    const gap = 14;
    const contentW = logicalW - pad * 2;
    const headerH = 66;

    fillRoundRect(ctx, pad, pad + 6, 42, 42, 10, isDark ? '#f8fafc' : '#0f172a', null);
    ctx.font = `900 15px ${FONT_STACK}`;
    ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TR', pad + 21, pad + 27);

    ctx.font = `900 20px ${FONT_STACK}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    ctx.fillText(truncateText(ctx, titleText, contentW - 190), pad + 54, pad + 19);

    ctx.font = `600 11px ${FONT_STACK}`;
    ctx.fillStyle = pal.textMuted;
    ctx.fillText(truncateText(ctx, `${systemText}  ·  ${mapText}`, contentW - 190), pad + 54, pad + 40);

    ctx.font = `700 10.5px ${FONT_STACK}`;
    const pillW = Math.max(122, ctx.measureText(dateStr).width + 18);
    fillRoundRect(ctx, logicalW - pad - pillW, pad + 12, pillW, 24, 6, pal.cardBg, pal.cardBorder, 1);
    ctx.fillStyle = pal.textSecondary;
    ctx.textAlign = 'center';
    ctx.fillText(dateStr, logicalW - pad - pillW / 2, pad + 24.5);

    let curY = pad + headerH;

    // İlk 3 lider özet kartları
    if (hasSummary && items.length > 0) {
      const top3 = items.slice(0, 3);
      const cardW = Math.floor((contentW - gap * (top3.length - 1)) / top3.length);
      const cardH = 66;
      top3.forEach((ent, idx) => {
        const cx = pad + idx * (cardW + gap);
        fillRoundRect(ctx, cx, curY, cardW, cardH, 11, pal.cardBg, pal.cardBorder, 1);
        fillRoundRect(ctx, cx, curY, 6, cardH, 4, ent.color, null);

        ctx.font = `800 11.5px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(truncateText(ctx, `${idx + 1}. ${ent.short}`, cardW - 24), cx + 14, curY + 21);

        ctx.font = `900 19px ${FONT_STACK}`;
        ctx.fillStyle = ent.color;
        ctx.fillText(isPres ? `%${formatTrPct(ent.pct, 2)}` : `${ent.seats} MV`, cx + 14, curY + 46);

        if (!isPres) {
          ctx.font = `700 11.5px ${FONT_STACK}`;
          ctx.fillStyle = pal.textMuted;
          ctx.textAlign = 'right';
          ctx.fillText(`%${formatTrPct(ent.pct, 1)}`, cx + cardW - 12, curY + 46);
        }
      });
      curY += cardH + gap;
    }

    const summaryStripH = hasSummary ? 106 : 0;
    const summaryStripGap = hasSummary ? gap : 0;
    const footerH = hasFooter ? 24 : 0;
    const footerGap = hasFooter ? 8 : 0;

    const bodyH = Math.max(260, logicalH - curY - summaryStripGap - summaryStripH - footerGap - footerH - pad);
    drawScopePanels(
      ctx, pad, curY, contentW, bodyH,
      scope, 'stack', true,
      hcResult, mapResult, coalSnap, hcSubtitle, mapText, pal, isDark
    );
    curY += bodyH + summaryStripGap;

    if (hasSummary) {
      drawSummaryStrip(ctx, pad, curY, contentW, summaryStripH, sim, entities, coalSnap, pal, isDark);
      curY += summaryStripH + footerGap;
    }

    if (hasFooter) {
      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Türkiye Seçim Simülasyonu · Kare 1:1 (${logicalW * scale}×${logicalH * scale} px)`, pad, logicalH - pad - footerH / 2);
      ctx.textAlign = 'right';
      ctx.fillText(dateStr, logicalW - pad, logicalH - pad - footerH / 2);
    }
  }

  function drawStoryTemplateCanvas(ctx, logicalW, logicalH, stateSnap) {
    const {
      pal, isDark, scope, titleText, systemText, mapText, dateStr,
      sim, coalSnap, hcSubtitle, hcResult, mapResult, hasSummary, hasFooter, scale,
    } = stateSnap;
    const rankedInfo = getRankedDisplayEntities(sim, scope);
    const items = rankedInfo.items;
    const leader = items[0] || null;
    const runner = items[1] || null;
    const isPres = rankedInfo.isPres;

    drawBackground(ctx, logicalW, logicalH, pal, isDark);

    // Üst hikaye vurgu barı
    const topGrad = ctx.createLinearGradient(0, 0, logicalW, 0);
    topGrad.addColorStop(0, leader ? leader.color : '#4f46e5');
    topGrad.addColorStop(1, runner ? runner.color : '#0ea5e9');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, logicalW, 8);

    const pad = 34;
    const gap = 18;
    const contentW = logicalW - pad * 2;
    let curY = 34;

    // Üst hikaye başlığı
    fillRoundRect(ctx, pad, curY, 48, 48, 12, isDark ? '#f8fafc' : '#0f172a', null);
    ctx.font = `900 18px ${FONT_STACK}`;
    ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TR', pad + 24, curY + 24);

    ctx.font = `900 25px ${FONT_STACK}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'left';
    ctx.fillText(truncateText(ctx, titleText, contentW - 66), pad + 62, curY + 16);

    ctx.font = `600 12.5px ${FONT_STACK}`;
    ctx.fillStyle = pal.textMuted;
    ctx.fillText(truncateText(ctx, `${systemText}  ·  ${mapText}`, contentW - 66), pad + 62, curY + 41);

    curY += 66;

    // 2×2 Özet KPI Kartları
    if (hasSummary && items.length > 0) {
      const gridW = Math.floor((contentW - gap) / 2);
      const tileH = 92;
      const kpiCards = [
        leader ? {
          kicker: isPres ? '1. SIRA ADAY' : 'TBMM LİDERİ',
          title: leader.name,
          value: isPres ? `%${formatTrPct(leader.pct, 2)}` : `${leader.seats} MV`,
          sub: isPres ? 'Ulusal Oy Oranı' : `%${formatTrPct(leader.pct, 2)} Ulusal Oy`,
          color: leader.color,
        } : null,
        runner ? {
          kicker: isPres ? '2. SIRA ADAY' : '2. PARTİ',
          title: runner.name,
          value: isPres ? `%${formatTrPct(runner.pct, 2)}` : `${runner.seats} MV`,
          sub: isPres
            ? `Fark: -${formatTrPct(Math.max(0, (leader?.pct || 0) - runner.pct), 2)} puan`
            : `%${formatTrPct(runner.pct, 2)} · Fark: -${Math.max(0, (leader?.seats || 0) - runner.seats)} MV`,
          color: runner.color,
        } : null,
      ].filter(Boolean);

      kpiCards.forEach((kc, idx) => {
        const kx = pad + idx * (gridW + gap);
        fillRoundRect(ctx, kx, curY, gridW, tileH, 13, pal.cardBg, pal.cardBorder, 1);
        fillRoundRect(ctx, kx, curY, 6, tileH, 4, kc.color, null);

        ctx.font = `800 10.5px ${FONT_STACK}`;
        ctx.fillStyle = kc.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(kc.kicker, kx + 16, curY + 18);

        ctx.font = `800 17px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.fillText(truncateText(ctx, kc.title, gridW - 135), kx + 16, curY + 46);

        ctx.font = `900 22px ${FONT_STACK}`;
        ctx.fillStyle = kc.color;
        ctx.textAlign = 'right';
        ctx.fillText(kc.value, kx + gridW - 14, curY + 46);

        ctx.font = `600 11px ${FONT_STACK}`;
        ctx.fillStyle = pal.textMuted;
        ctx.textAlign = 'left';
        ctx.fillText(truncateText(ctx, kc.sub, gridW - 28), kx + 16, curY + 72);
      });
      curY += tileH + gap;
    }

    const listCardH = hasSummary ? 268 : 0;
    const listGap = hasSummary ? gap : 0;
    const footerH = hasFooter ? 28 : 0;
    const footerGap = hasFooter ? 12 : 0;

    const bodyH = Math.max(420, logicalH - curY - listGap - listCardH - footerGap - footerH - pad);
    drawScopePanels(
      ctx, pad, curY, contentW, bodyH,
      scope, 'stack', true,
      hcResult, mapResult, coalSnap, hcSubtitle, mapText, pal, isDark
    );
    curY += bodyH + listGap;

    // Sıralı Parti / Aday Kartı
    if (hasSummary) {
      fillRoundRect(ctx, pad, curY, contentW, listCardH, 14, pal.cardBg, pal.cardBorder, 1);
      ctx.font = `800 13px ${FONT_STACK}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(isPres ? 'Aday Sıralaması & Oy Oranları' : 'TBMM Sandalye & Oy Sıralaması (İlk 8)', pad + 18, curY + 22);

      const shown = items.slice(0, 8);
      const colW = Math.floor((contentW - 36 - 14) / 2);
      const rowH = 44;
      shown.forEach((ent, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const rx = pad + 18 + col * (colW + 14);
        const ry = curY + 42 + row * (rowH + 8);
        fillRoundRect(ctx, rx, ry, colW, rowH, 9, pal.subBg, pal.subBorder, 1);

        ctx.fillStyle = ent.color;
        ctx.beginPath();
        ctx.arc(rx + 14, ry + rowH / 2, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = `800 12.5px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'left';
        ctx.fillText(truncateText(ctx, `${idx + 1}. ${ent.short}`, colW - 135), rx + 26, ry + rowH / 2);

        ctx.font = `900 13px ${FONT_STACK}`;
        ctx.fillStyle = pal.textPrimary;
        ctx.textAlign = 'right';
        const valStr = isPres ? `%${formatTrPct(ent.pct, 2)}` : `${ent.seats} MV · %${formatTrPct(ent.pct, 1)}`;
        ctx.fillText(valStr, rx + colW - 12, ry + rowH / 2);
      });
      curY += listCardH + footerGap;
    }

    if (hasFooter) {
      ctx.font = `600 11px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Türkiye Seçim Simülasyonu · Hikaye 9:16 (${logicalW * scale}×${logicalH * scale} px)`, pad, logicalH - pad - footerH / 2);
      ctx.textAlign = 'right';
      ctx.fillText(dateStr, logicalW - pad, logicalH - pad - footerH / 2);
    }
  }

  async function renderExportCanvas(opts = {}) {
    const seq = opts.skipPreviewUpdate ? exportState.renderSeq : ++exportState.renderSeq;
    const sim = typeof state !== 'undefined' ? state.sim : null;
    if (!sim) {
      throw new Error('Önce simülasyonu çalıştırın.');
    }

    const templateId = opts.templateOverride || exportState.template || 'classic';
    const tplCfg = STYLE_TEMPLATES[templateId] || STYLE_TEMPLATES.classic;
    const scope = opts.scopeOverride || exportState.scope;
    const layout = opts.layoutOverride || exportState.layout;
    const presetId = opts.presetOverride || exportState.preset;
    const scale = opts.scaleOverride !== undefined ? (opts.scaleOverride === 1 ? 1 : 2) : (exportState.scale === 1 ? 1 : 2);
    const themeVal = opts.themeOverride || tplCfg.forceTheme || exportState.theme;
    const isDark = themeVal === 'dark';
    const pal = getPalette(isDark);

    if (!opts.skipPreviewUpdate) {
      exportState.isRendering = true;
      const statusEl = document.getElementById('exportPreviewStatus');
      if (statusEl) statusEl.textContent = 'Önizleme hazırlanıyor...';
      const metaPngEl = document.getElementById('exportMetaPngSize');
      const metaPdfEl = document.getElementById('exportMetaPdfSize');
      if (metaPngEl) metaPngEl.textContent = '...';
      if (metaPdfEl) metaPdfEl.textContent = '...';
    }

    const { hcSvg, mapSvg } = prepareFreshSnapshots(sim, {
      needHc: scope !== 'map',
      needMap: scope !== 'parliament',
    });

    const presetCfg = DIMENSION_PRESETS[presetId] || DIMENSION_PRESETS.auto;
    const isFixedPreset = Number.isFinite(presetCfg.w) && Number.isFinite(presetCfg.h);

    let logicalW = 1440;
    let logicalH = 820;
    let bodyH = 480;

    const hasSummary = opts.showSummaryOverride !== undefined ? Boolean(opts.showSummaryOverride) : exportState.showSummary;
    const hasFooter = opts.showFooterOverride !== undefined ? Boolean(opts.showFooterOverride) : exportState.showFooter;
    const isPresMapOnly = scope === 'map' && state.electionView === 'presidential';
    const isCompactH = isFixedPreset && presetCfg.h <= 760;
    const isTall = isFixedPreset && presetCfg.h >= 1600;

    const pad = isTall ? 36 : isCompactH ? 22 : 28;
    const gap = isTall ? 22 : isCompactH ? 14 : 18;
    const headerH = isTall ? 84 : isCompactH ? 62 : 72;
    const footerH = hasFooter ? (isTall ? 34 : isCompactH ? 24 : 30) : 0;
    const footerGap = hasFooter ? Math.round(gap * 0.7) : 0;
    const summaryH = hasSummary
      ? (isPresMapOnly ? (isCompactH ? 84 : 92) : (isTall ? 136 : isCompactH ? 102 : 118))
      : 0;
    const summaryGap = hasSummary ? gap : 0;

    if (templateId !== 'classic') {
      if (isFixedPreset) {
        logicalW = presetCfg.w;
        logicalH = presetCfg.h;
      } else if (tplCfg.defaultSize) {
        logicalW = tplCfg.defaultSize.w;
        logicalH = tplCfg.defaultSize.h;
      }
    } else if (isFixedPreset) {
      logicalW = presetCfg.w;
      logicalH = presetCfg.h;
      bodyH = Math.max(
        260,
        logicalH - pad - headerH - gap - summaryGap - summaryH - footerGap - footerH - pad
      );
    } else if (scope === 'both') {
      if (layout === 'stack') {
        logicalW = 1040;
        bodyH = 390 + gap + 480;
        logicalH = pad + headerH + gap + bodyH + summaryGap + summaryH + footerGap + footerH + pad;
      } else {
        logicalW = 1440;
        bodyH = 480;
        logicalH = pad + headerH + gap + bodyH + summaryGap + summaryH + footerGap + footerH + pad;
      }
    } else if (scope === 'parliament') {
      logicalW = 1120;
      bodyH = 500;
      logicalH = pad + headerH + gap + bodyH + summaryGap + summaryH + footerGap + footerH + pad;
    } else {
      logicalW = 1260;
      bodyH = 560;
      logicalH = pad + headerH + gap + bodyH + summaryGap + summaryH + footerGap + footerH + pad;
    }

    // SVG'leri paralel rasterize et (açık oturum boyunca önbellekli)
    const themeKey = isDark ? 'dark' : 'light';
    const rBucket = _snapCache.rasterByTheme[themeKey];
    let hcResult = null;
    let mapResult = null;
    const tasks = [];

    if ((scope === 'both' || scope === 'parliament') && hcSvg) {
      if (rBucket.hc) {
        hcResult = rBucket.hc;
      } else {
        const s = serializeSvgWithStyles(hcSvg, { isDark, isHemicycle: true });
        tasks.push(
          svgToImage(s.markup).then((img) => {
            hcResult = { img, vb: s.vb };
            rBucket.hc = hcResult;
          })
        );
      }
    }
    if ((scope === 'both' || scope === 'map') && mapSvg) {
      if (rBucket.map) {
        mapResult = rBucket.map;
      } else {
        const s = serializeSvgWithStyles(mapSvg, { isDark, isHemicycle: false });
        tasks.push(
          svgToImage(s.markup).then((img) => {
            mapResult = { img, vb: s.vb };
            rBucket.map = mapResult;
          })
        );
      }
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
      if (!opts.skipPreviewUpdate && seq !== exportState.renderSeq) return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalW * scale);
    canvas.height = Math.round(logicalH * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const titleText = (exportState.title || getDefaultTitle()).trim() || getDefaultTitle();
    const systemText = getActiveSystemLabel();
    const mapText = getMapModeLabel();
    const dateStr = formatTrDate(new Date());
    const coalSnap = getCoalitionSnapshot(sim);
    const entities = getParliamentEntities(sim);
    const hcSubtitle = state.parliamentDiagramMode === 'alliance' && sim.allianceStats?.length
      ? 'İttifak Bazlı · 600 MV'
      : 'Parti Bazlı · 600 MV';

    const stateSnap = {
      pal, isDark, scope, layout, titleText, systemText, mapText, dateStr,
      sim, entities, coalSnap, hcSubtitle, hcResult, mapResult, hasSummary, hasFooter, scale,
    };

    if (templateId === 'headline') {
      drawHeadlineTemplateCanvas(ctx, logicalW, logicalH, stateSnap);
    } else if (templateId === 'tvStudio') {
      drawTvStudioTemplateCanvas(ctx, logicalW, logicalH, stateSnap);
    } else if (templateId === 'socialSquare') {
      drawSocialSquareTemplateCanvas(ctx, logicalW, logicalH, stateSnap);
    } else if (templateId === 'story') {
      drawStoryTemplateCanvas(ctx, logicalW, logicalH, stateSnap);
    } else {
      drawBackground(ctx, logicalW, logicalH, pal, isDark);

      const contentW = logicalW - pad * 2;
      ctx.font = `700 ${isCompactH ? 10.5 : 11.5}px ${FONT_STACK}`;
      const pillW = Math.max(142, ctx.measureText(dateStr).width + 24);
      const badgeSize = isCompactH ? 38 : isTall ? 48 : 44;
      const badgeY = pad + Math.round((headerH - 8 - badgeSize) / 2);
      const titleX = pad + badgeSize + 14;
      const maxTitleW = Math.max(160, contentW - badgeSize - 14 - pillW - 18);

      // Sol üst TR rozeti
      fillRoundRect(ctx, pad, badgeY, badgeSize, badgeSize, 11, isDark ? '#f8fafc' : '#0f172a', null);
      ctx.font = `900 ${isCompactH ? 14 : isTall ? 18 : 16}px ${FONT_STACK}`;
      ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TR', pad + badgeSize / 2, badgeY + badgeSize / 2 + 1);

      const titleSize = isCompactH ? 20 : isTall ? 26 : logicalW < 1040 ? 21 : 24;
      ctx.font = `900 ${titleSize}px ${FONT_STACK}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(truncateText(ctx, titleText, maxTitleW), titleX, badgeY + Math.round(badgeSize * 0.52));

      ctx.font = `600 ${isCompactH ? 11.5 : 12.5}px ${FONT_STACK}`;
      ctx.fillStyle = pal.textMuted;
      const subParts = ['Türkiye Seçim Simülasyonu', systemText];
      if (scope !== 'parliament') subParts.push(mapText);
      ctx.fillText(truncateText(ctx, subParts.join('  ·  '), maxTitleW), titleX, badgeY + badgeSize - 3);

      // Sağ üst tarih rozeti
      const pillH = isCompactH ? 26 : 30;
      const pillY = pad + Math.round((headerH - 8 - pillH) / 2);
      fillRoundRect(ctx, logicalW - pad - pillW, pillY, pillW, pillH, 8, pal.cardBg, pal.cardBorder, 1);
      ctx.font = `700 ${isCompactH ? 10.5 : 11.5}px ${FONT_STACK}`;
      ctx.fillStyle = pal.textSecondary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dateStr, logicalW - pad - pillW / 2, pillY + pillH / 2 + 0.5);

      // Başlık altı ince çizgi
      const headerBottom = pad + headerH - 8;
      ctx.strokeStyle = pal.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, headerBottom);
      ctx.lineTo(logicalW - pad, headerBottom);
      ctx.stroke();

      // Ana görsel paneller
      let curY = pad + headerH + gap;
      if (scope === 'both') {
        if (layout === 'stack') {
          const stackAvail = Math.max(200, bodyH - gap);
          const hcRatio = isFixedPreset ? 0.48 : (390 / 870);
          const hcH = Math.round(stackAvail * hcRatio);
          const mapH = stackAvail - hcH;
          drawPanelCard(
            ctx, pad, curY, contentW, hcH,
            'TBMM Parlamento Diyagramı',
            coalSnap && coalSnap.groups.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon Aktif` : hcSubtitle,
            hcResult?.img, hcResult?.vb, pal, isDark
          );
          curY += hcH + gap;
          drawPanelCard(
            ctx, pad, curY, contentW, mapH,
            'Türkiye Seçim Haritası',
            mapText,
            mapResult?.img, mapResult?.vb, pal, isDark
          );
          curY += mapH + gap;
        } else {
          const leftW = Math.round((contentW - gap) * 0.44);
          const rightW = contentW - gap - leftW;
          drawPanelCard(
            ctx, pad, curY, leftW, bodyH,
            'TBMM Parlamento Diyagramı',
            coalSnap && coalSnap.groups.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon` : hcSubtitle,
            hcResult?.img, hcResult?.vb, pal, isDark
          );
          drawPanelCard(
            ctx, pad + leftW + gap, curY, rightW, bodyH,
            'Türkiye Seçim Haritası',
            mapText,
            mapResult?.img, mapResult?.vb, pal, isDark
          );
          curY += bodyH + gap;
        }
      } else if (scope === 'parliament') {
        drawPanelCard(
          ctx, pad, curY, contentW, bodyH,
          'TBMM Parlamento Diyagramı',
          coalSnap && coalSnap.groups.some((g) => g.selected?.length > 0) ? `${hcSubtitle} · Koalisyon Aktif` : hcSubtitle,
          hcResult?.img, hcResult?.vb, pal, isDark
        );
        curY += bodyH + gap;
      } else {
        drawPanelCard(
          ctx, pad, curY, contentW, bodyH,
          state.electionView === 'presidential' ? 'Cumhurbaşkanlığı Seçim Haritası' : 'Türkiye Seçim Haritası',
          mapText,
          mapResult?.img, mapResult?.vb, pal, isDark
        );
        curY += bodyH + gap;
      }

      // Özet şeridi
      if (hasSummary) {
        drawSummaryStrip(ctx, pad, curY, contentW, summaryH, sim, entities, coalSnap, pal, isDark);
        curY += summaryH + footerGap;
      }

      // Alt bilgi
      if (hasFooter) {
        ctx.font = `600 10.5px ${FONT_STACK}`;
        ctx.fillStyle = pal.textMuted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Kaynak: Türkiye Seçim Simülasyonu · ${systemText} · ${canvas.width}×${canvas.height} px`, pad, curY + footerH / 2);
        ctx.textAlign = 'right';
        ctx.fillText(presetCfg.id !== 'auto' ? `${presetCfg.label} · ${dateStr}` : dateStr, logicalW - pad, curY + footerH / 2);
      }
    }

    if (opts.skipPreviewUpdate) {
      return canvas;
    }

    exportState.lastCanvas = canvas;
    exportState.lastMeta = {
      w: canvas.width,
      h: canvas.height,
      logicalW,
      logicalH,
      landscape: logicalW >= logicalH,
      preset: presetCfg.id,
      template: tplCfg.id,
      pdfBgRgb: pal.pdfBgRgb,
    };

    // Önizleme canvas'ına aktar
    const previewCanvas = document.getElementById('exportPreviewCanvas');
    if (previewCanvas) {
      previewCanvas.width = canvas.width;
      previewCanvas.height = canvas.height;
      const pCtx = previewCanvas.getContext('2d');
      pCtx.clearRect(0, 0, canvas.width, canvas.height);
      pCtx.drawImage(canvas, 0, 0);
    }

    const metaDimsEl = document.getElementById('exportMetaDims');
    const statusEl = document.getElementById('exportPreviewStatus');
    if (metaDimsEl) {
      const orientLbl = exportState.lastMeta.landscape ? 'Yatay' : 'Dikey';
      metaDimsEl.textContent = `${canvas.width} × ${canvas.height} px (${scale}x · ${orientLbl})`;
    }
    if (statusEl) {
      const ratioLabel = exportState.lastMeta.preset === 'auto'
        ? (exportState.lastMeta.landscape ? 'Yatay' : 'Dikey')
        : presetCfg.label;
      const tplLabel = tplCfg.id !== 'classic' ? `${tplCfg.label} · ` : '';
      statusEl.textContent = `Hazır · ${tplLabel}${ratioLabel} · ${canvas.width}×${canvas.height} px`;
    }
    scheduleExportSizeEstimate(canvas, exportState.lastMeta, seq);
    exportState.isRendering = false;
    return canvas;
  }

  function formatExportFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) {
      const kb = n / 1024;
      return `${(kb >= 100 ? Math.round(kb) : kb.toFixed(1).replace('.', ','))} KB`;
    }
    return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  }

  function scheduleExportSizeEstimate(canvas, meta, seq) {
    if (!canvas || typeof canvas.toBlob !== 'function') return;
    const metaPngEl = document.getElementById('exportMetaPngSize');
    const metaPdfEl = document.getElementById('exportMetaPdfSize');
    if (!metaPngEl && !metaPdfEl) return;

    const pdfPageLabel = meta && meta.landscape ? 'A4 Yatay' : 'A4 Dikey';
    // İlk boyamanın bloklanmaması için bir sonraki karede asenkron hesapla
    setTimeout(() => {
      if (seq !== exportState.renderSeq) return;

      canvas.toBlob((pngBlob) => {
        if (seq !== exportState.renderSeq) return;
        const el = document.getElementById('exportMetaPngSize');
        if (el) el.textContent = pngBlob ? formatExportFileSize(pngBlob.size) : '—';
      }, 'image/png');

      canvas.toBlob((jpgBlob) => {
        if (seq !== exportState.renderSeq) return;
        const el = document.getElementById('exportMetaPdfSize');
        // PDF 1.4 sarmalayıcı başlık/xref/content stream yaklaşık 620 bayt ekler
        if (el) {
          el.textContent = jpgBlob
            ? `~${formatExportFileSize(jpgBlob.size + 620)} (${pdfPageLabel})`
            : '—';
        }
      }, 'image/jpeg', 0.94);
    }, 0);
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function base64ToUint8Array(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  /**
   * Harici kütüphane olmadan standartlara uygun PDF 1.4 belgesi üretir.
   * Yüksek çözünürlüklü JPEG akışını A4 Yatay veya A4 Dikey sayfaya sığdırır.
   */
  function buildPdfFromCanvas(canvas, meta) {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const b64 = dataUrl.split(',')[1];
    const jpegBytes = base64ToUint8Array(b64);

    const imgW = canvas.width;
    const imgH = canvas.height;
    const isLandscape = meta.landscape !== undefined ? meta.landscape : imgW >= imgH;

    // A4 boyutları (PDF point cinsinden: 1pt = 1/72 inç)
    const pageW = isLandscape ? 841.89 : 595.28;
    const pageH = isLandscape ? 595.28 : 841.89;
    const margin = 16;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const ratio = Math.min(availW / imgW, availH / imgH);
    const drawW = imgW * ratio;
    const drawH = imgH * ratio;
    const drawX = (pageW - drawW) / 2;
    const drawY = (pageH - drawH) / 2;

    const rgb = meta.pdfBgRgb || [255, 255, 255];
    const r = (rgb[0] / 255).toFixed(3);
    const g = (rgb[1] / 255).toFixed(3);
    const b = (rgb[2] / 255).toFixed(3);

    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0]; // object 0 unused
    let totalLen = 0;

    const pushBytes = (arr) => {
      parts.push(arr);
      totalLen += arr.length;
    };
    const pushStr = (s) => pushBytes(encoder.encode(s));

    pushStr('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    // Obj 1: Catalog
    offsets.push(totalLen);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // Obj 2: Pages
    offsets.push(totalLen);
    pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

    // Obj 3: Page
    offsets.push(totalLen);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    );

    // Obj 4: JPEG Image XObject
    offsets.push(totalLen);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Obj 5: Content Stream
    const contentStream =
      `q\n${r} ${g} ${b} rg\n0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)} re f\nQ\n` +
      `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets.push(totalLen);
    pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    // Cross-reference table
    const xrefOffset = totalLen;
    pushStr(`xref\n0 ${offsets.length}\n`);
    pushStr('0000000000 65535 f \n');
    for (let i = 1; i < offsets.length; i++) {
      pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }

    pushStr(
      `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return new Blob([out], { type: 'application/pdf' });
  }

  function syncModalButtonsUI() {
    document.querySelectorAll('[data-export-template]').forEach((btn) => {
      const active = btn.getAttribute('data-export-template') === exportState.template;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-template-btn px-2.5 py-1 rounded-md font-bold bg-indigo-600 text-white shadow-xs transition cursor-pointer'
        : 'export-template-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    const tplHintEl = document.getElementById('exportTemplateHint');
    if (tplHintEl) {
      const tplCfg = STYLE_TEMPLATES[exportState.template] || STYLE_TEMPLATES.classic;
      tplHintEl.textContent = tplCfg.hint || '';
    }

    document.querySelectorAll('[data-export-scope]').forEach((btn) => {
      const active = btn.getAttribute('data-export-scope') === exportState.scope;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-scope-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'export-scope-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    const layoutWrap = document.getElementById('exportLayoutWrap');
    if (layoutWrap) {
      layoutWrap.classList.toggle('hidden', exportState.scope !== 'both');
    }
    document.querySelectorAll('[data-export-layout]').forEach((btn) => {
      const active = btn.getAttribute('data-export-layout') === exportState.layout;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-layout-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'export-layout-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    document.querySelectorAll('[data-export-theme]').forEach((btn) => {
      const active = btn.getAttribute('data-export-theme') === exportState.theme;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-theme-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'export-theme-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    document.querySelectorAll('[data-export-scale]').forEach((btn) => {
      const active = Number(btn.getAttribute('data-export-scale')) === exportState.scale;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-scale-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'export-scale-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    document.querySelectorAll('[data-export-preset]').forEach((btn) => {
      const active = btn.getAttribute('data-export-preset') === exportState.preset;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'export-preset-btn px-2.5 py-1 rounded-md font-bold bg-slate-900 text-white shadow-xs transition cursor-pointer'
        : 'export-preset-btn px-2.5 py-1 rounded-md font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer';
    });

    const presetHintEl = document.getElementById('exportPresetHint');
    if (presetHintEl) {
      const cfg = DIMENSION_PRESETS[exportState.preset] || DIMENSION_PRESETS.auto;
      presetHintEl.textContent = cfg.hint || '';
    }
  }

  async function refreshPreviewSafe() {
    try {
      await renderExportCanvas();
    } catch (err) {
      console.error('Dışa aktarma önizleme hatası:', err);
      const statusEl = document.getElementById('exportPreviewStatus');
      if (statusEl) statusEl.textContent = `Önizleme hatası: ${err?.message || err}`;
    }
  }

  async function downloadPng() {
    try {
      const canvas = await renderExportCanvas();
      if (!canvas) return;
      canvas.toBlob((blob) => {
        if (!blob) {
          if (typeof showToast === 'function') showToast('PNG dosyası oluşturulamadı.');
          return;
        }
        const fn = buildSlugFilename('png');
        triggerDownloadBlob(blob, fn);
        if (typeof showToast === 'function') showToast(`PNG indirildi: ${fn}`);
      }, 'image/png');
    } catch (err) {
      if (typeof showToast === 'function') showToast(`PNG dışa aktarma hatası: ${err?.message || err}`);
    }
  }

  async function downloadPdf() {
    try {
      const canvas = await renderExportCanvas();
      if (!canvas) return;
      const pdfBlob = buildPdfFromCanvas(canvas, exportState.lastMeta);
      const fn = buildSlugFilename('pdf');
      triggerDownloadBlob(pdfBlob, fn);
      if (typeof showToast === 'function') showToast(`PDF indirildi: ${fn}`);
    } catch (err) {
      if (typeof showToast === 'function') showToast(`PDF dışa aktarma hatası: ${err?.message || err}`);
    }
  }

  async function writePngCanvasToClipboard(canvasPromise) {
    if (typeof window !== 'undefined' && typeof window.focus === 'function') {
      try { window.focus(); } catch {}
    }
    const canClipboard = typeof navigator !== 'undefined'
      && navigator.clipboard
      && typeof navigator.clipboard.write === 'function'
      && typeof ClipboardItem !== 'undefined';
    if (!canClipboard) return { copied: false, canvas: await canvasPromise };

    let resolvedCanvas = null;
    const getCanvas = async () => {
      if (!resolvedCanvas) resolvedCanvas = await canvasPromise;
      return resolvedCanvas;
    };

    try {
      const lazyItem = new ClipboardItem({
        'image/png': getCanvas().then((c) => new Promise((resolve, reject) => {
          if (!c) {
            reject(new Error('Görsel oluşturulamadı.'));
            return;
          }
          c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Görsel verisi oluşturulamadı.'))), 'image/png');
        })),
      });
      await navigator.clipboard.write([lazyItem]);
      return { copied: true, canvas: await getCanvas() };
    } catch (firstErr) {
      if (firstErr?.name !== 'NotAllowedError') {
        try {
          const canvas = await getCanvas();
          if (canvas) {
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (blob) {
              if (typeof window.focus === 'function') {
                try { window.focus(); } catch {}
              }
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
              return { copied: true, canvas };
            }
          }
        } catch {
          // pano fallback'e düş
        }
      }
      return { copied: false, canvas: await getCanvas() };
    }
  }

  async function copyPngToClipboard() {
    try {
      const { copied, canvas } = await writePngCanvasToClipboard(renderExportCanvas());
      if (!canvas) return;
      if (copied) {
        if (typeof showToast === 'function') showToast('Görsel panoya kopyalandı.');
        return;
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Görsel verisi oluşturulamadı.');
      const fn = buildSlugFilename('png');
      triggerDownloadBlob(blob, fn);
      if (typeof showToast === 'function') showToast('Pano izni veya odak bulunamadığı için PNG indirildi.');
    } catch (err) {
      if (typeof showToast === 'function') showToast('Görsel kopyalanamadı; PNG İndir seçeneğini kullanabilirsiniz.');
    }
  }

  function buildQuickSlugFilename(kind, ext) {
    const rawTitle = (exportState.title || 'turkiye-secim-simulasyonu')
      .toLowerCase()
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 52);
    const kindTag = kind === 'parliament' ? 'parlamento' : 'harita';
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    return `${rawTitle || 'secim-simulasyonu'}-${kindTag}-${stamp}.${ext}`;
  }

  const _quickBtnTimers = new WeakMap();
  function flashQuickExportButton(btnEl, tempText) {
    if (!btnEl) return;
    const lbl = btnEl.querySelector('.export-quick-label') || btnEl;
    if (!btnEl.dataset.origQuickLabel) {
      btnEl.dataset.origQuickLabel = lbl.textContent || '';
    }
    const prevTimer = _quickBtnTimers.get(btnEl);
    if (prevTimer) clearTimeout(prevTimer);
    lbl.textContent = tempText;
    const t = setTimeout(() => {
      lbl.textContent = btnEl.dataset.origQuickLabel || '';
      _quickBtnTimers.delete(btnEl);
    }, 1600);
    _quickBtnTimers.set(btnEl, t);
  }

  function setExportStatusNote(text) {
    const statusEl = document.getElementById('exportPreviewStatus');
    if (statusEl) statusEl.textContent = text;
  }

  async function renderQuickSingleCanvas(kind) {
    const sim = typeof state !== 'undefined' ? state.sim : null;
    if (!sim) throw new Error('Önce simülasyonu çalıştırın.');
    const isDark = exportState.theme === 'dark';
    const scale = exportState.scale === 1 ? 1 : 2;
    const isHc = kind === 'parliament';
    const { img, vb } = await getSingleAssetRaster(kind, isDark, sim);
    if (!img || !vb || vb.w <= 0 || vb.h <= 0) {
      throw new Error(isHc ? 'Parlamento diyagramı çizilemedi.' : 'Harita görseli çizilemedi.');
    }

    const pad = isHc ? 34 : 26;
    const targetLogicalW = isHc ? 1200 : 1440;
    const innerW = targetLogicalW - pad * 2;
    const innerH = Math.max(120, Math.round(innerW * (vb.h / vb.w)));
    const logicalH = innerH + pad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(targetLogicalW * scale);
    canvas.height = Math.round(logicalH * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    ctx.fillStyle = isDark ? '#0b1222' : '#ffffff';
    ctx.fillRect(0, 0, targetLogicalW, logicalH);
    ctx.drawImage(img, pad, pad, innerW, innerH);
    return canvas;
  }

  async function quickCopySingle(kind, btnEl) {
    const label = kind === 'parliament' ? 'Parlamento diyagramı' : 'Harita';
    if (btnEl?.dataset?.exportCopying === '1') return;
    if (btnEl) {
      btnEl.dataset.exportCopying = '1';
      btnEl.setAttribute('aria-busy', 'true');
    }
    try {
      const { copied, canvas } = await writePngCanvasToClipboard(renderQuickSingleCanvas(kind));
      if (!canvas) throw new Error('Görsel oluşturulamadı.');
      if (copied) {
        const msg = `${label} panoya kopyalandı (${canvas.width}×${canvas.height} px).`;
        setExportStatusNote(msg);
        flashQuickExportButton(btnEl, 'Kopyalandı ✓');
        if (typeof showToast === 'function') showToast(msg);
      } else {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('PNG dosyası oluşturulamadı.');
        const fn = buildQuickSlugFilename(kind, 'png');
        triggerDownloadBlob(blob, fn);
        const msg = `Pano odak/izni olmadığından ${label} PNG indirildi (${canvas.width}×${canvas.height} px).`;
        setExportStatusNote(msg);
        flashQuickExportButton(btnEl, 'İndirildi ✓');
        if (typeof showToast === 'function') showToast(msg);
      }
    } catch (err) {
      const msg = 'Panoya kopyalama izin vermedi; PNG İndir seçeneğini kullanabilirsiniz.';
      setExportStatusNote(msg);
      if (typeof showToast === 'function') showToast(msg);
    } finally {
      if (btnEl) {
        delete btnEl.dataset.exportCopying;
        btnEl.removeAttribute('aria-busy');
      }
    }
  }

  async function quickDownloadSinglePng(kind, btnEl) {
    const label = kind === 'parliament' ? 'Parlamento diyagramı' : 'Harita';
    try {
      if (btnEl) btnEl.disabled = true;
      const canvas = await renderQuickSingleCanvas(kind);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG dosyası oluşturulamadı.');
      const fn = buildQuickSlugFilename(kind, 'png');
      triggerDownloadBlob(blob, fn);
      const msg = `${label} PNG indirildi (${canvas.width}×${canvas.height} px).`;
      setExportStatusNote(msg);
      flashQuickExportButton(btnEl, 'İndirildi ✓');
      if (typeof showToast === 'function') showToast(`${label} PNG indirildi: ${fn}`);
    } catch (err) {
      const msg = `PNG dışa aktarma hatası: ${err?.message || err}`;
      setExportStatusNote(msg);
      if (typeof showToast === 'function') showToast(msg);
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function quickDownloadSingleSvg(kind, btnEl) {
    const label = kind === 'parliament' ? 'Parlamento diyagramı' : 'Harita';
    try {
      const sim = typeof state !== 'undefined' ? state.sim : null;
      if (!sim) throw new Error('Önce simülasyonu çalıştırın.');
      const isHc = kind === 'parliament';
      const isDark = exportState.theme === 'dark';
      const { hcSvg, mapSvg } = prepareFreshSnapshots(sim, {
        needHc: isHc,
        needMap: !isHc,
      });
      const svgEl = isHc ? hcSvg : mapSvg;
      if (!svgEl) {
        throw new Error(isHc ? 'Parlamento diyagramı bulunamadı.' : 'Harita görseli bulunamadı.');
      }
      const { markup } = serializeSvgWithStyles(svgEl, { isDark, isHemicycle: isHc });
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const fn = buildQuickSlugFilename(kind, 'svg');
      triggerDownloadBlob(blob, fn);
      setExportStatusNote(`${label} SVG indirildi.`);
      flashQuickExportButton(btnEl, 'İndirildi ✓');
      if (typeof showToast === 'function') showToast(`${label} SVG indirildi: ${fn}`);
    } catch (err) {
      const msg = `SVG dışa aktarma hatası: ${err?.message || err}`;
      setExportStatusNote(msg);
      if (typeof showToast === 'function') showToast(msg);
    }
  }

  async function quickDownloadTemplatePng(tplId, btnEl) {
    const tplCfg = STYLE_TEMPLATES[tplId];
    if (!tplCfg) return;
    try {
      if (btnEl) btnEl.disabled = true;
      const canvas = await renderExportCanvas({
        templateOverride: tplId,
        presetOverride: tplCfg.defaultPreset || 'auto',
        themeOverride: tplCfg.forceTheme || exportState.theme,
        scaleOverride: 2,
        showSummaryOverride: true,
        showFooterOverride: true,
        skipPreviewUpdate: true,
      });
      if (!canvas) throw new Error('Şablon görseli oluşturulamadı.');
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG dosyası oluşturulamadı.');
      const fn = buildSlugFilename('png', {
        template: tplId,
        preset: tplCfg.defaultPreset || 'auto',
      });
      triggerDownloadBlob(blob, fn);
      const msg = `${tplCfg.label} (2× HD · ${canvas.width}×${canvas.height} px) indirildi.`;
      setExportStatusNote(msg);
      flashQuickExportButton(btnEl, 'İndirildi ✓');
      if (typeof showToast === 'function') showToast(`${tplCfg.label} PNG indirildi: ${fn}`);
    } catch (err) {
      const msg = `Şablon dışa aktarma hatası: ${err?.message || err}`;
      setExportStatusNote(msg);
      if (typeof showToast === 'function') showToast(msg);
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  let exportCloseTimer = null;
  let exportOpenRaf = null;

  function openExportModal(defaultScope = null) {
    if (typeof state === 'undefined' || !state.sim || !state.simHasRun) {
      if (typeof showToast === 'function') {
        showToast("Dışa aktarmak için önce 'Simüle Et' butonuna basarak sonuçları hesaplayın.");
      }
      return;
    }

    const modal = document.getElementById('exportSnapshotModal');
    if (!modal) return;
    resetExportSnapCache();

    if (exportCloseTimer) {
      clearTimeout(exportCloseTimer);
      exportCloseTimer = null;
    }
    if (exportOpenRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(exportOpenRaf);
      exportOpenRaf = null;
    }

    if (defaultScope && ['both', 'parliament', 'map'].includes(defaultScope)) {
      exportState.scope = defaultScope;
    }
    if (!exportState.customTitleDirty) {
      exportState.title = getDefaultTitle();
    }
    if (!exportState.customThemeDirty) {
      exportState.theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    }

    const titleInput = document.getElementById('exportTitleInput');
    if (titleInput) titleInput.value = exportState.title;

    const sumChk = document.getElementById('exportIncludeSummaryToggle');
    if (sumChk) sumChk.checked = exportState.showSummary;

    const footChk = document.getElementById('exportIncludeFooterToggle');
    if (footChk) footChk.checked = exportState.showFooter;

    syncModalButtonsUI();
    exportState.isOpen = true;
    document.body.style.overflow = 'hidden';

    const wasHidden = modal.classList.contains('hidden');
    modal.classList.remove('hidden');
    if (wasHidden && typeof requestAnimationFrame === 'function') {
      exportOpenRaf = requestAnimationFrame(() => {
        exportOpenRaf = requestAnimationFrame(() => {
          exportOpenRaf = null;
          if (exportState.isOpen) modal.classList.add('is-open');
        });
      });
    } else {
      modal.classList.add('is-open');
    }

    refreshPreviewSafe();
  }

  function closeExportModal() {
    const modal = document.getElementById('exportSnapshotModal');
    exportState.isOpen = false;
    resetExportSnapCache();
    if (exportOpenRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(exportOpenRaf);
      exportOpenRaf = null;
    }
    if (exportCloseTimer) {
      clearTimeout(exportCloseTimer);
      exportCloseTimer = null;
    }
    if (!modal) {
      document.body.style.overflow = '';
      return;
    }
    modal.classList.remove('is-open');
    exportCloseTimer = setTimeout(() => {
      exportCloseTimer = null;
      if (!exportState.isOpen) {
        modal.classList.add('hidden');
        document.body.style.overflow = '';
      }
    }, 240);
  }

  function initExportModal() {
    if (exportState.initialized) return;
    exportState.initialized = true;

    const modal = document.getElementById('exportSnapshotModal');
    if (!modal) return;

    document.getElementById('closeExportModalBtn')?.addEventListener('click', closeExportModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeExportModal();
    });

    document.querySelectorAll('[data-export-template]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-export-template');
        if (!next || !STYLE_TEMPLATES[next]) return;
        exportState.template = next;
        const tplCfg = STYLE_TEMPLATES[next];
        if (tplCfg.defaultPreset) {
          exportState.preset = tplCfg.defaultPreset;
          const pCfg = DIMENSION_PRESETS[tplCfg.defaultPreset];
          if (exportState.scope === 'both' && pCfg?.defaultLayout) {
            exportState.layout = pCfg.defaultLayout;
          }
        }
        if (tplCfg.forceTheme) {
          exportState.theme = tplCfg.forceTheme;
        }
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    document.querySelectorAll('[data-export-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-export-scope');
        if (!['both', 'parliament', 'map'].includes(next)) return;
        exportState.scope = next;
        if (!exportState.customTitleDirty) {
          exportState.title = getDefaultTitle();
          const titleInput = document.getElementById('exportTitleInput');
          if (titleInput) titleInput.value = exportState.title;
        }
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    document.querySelectorAll('[data-export-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-export-layout');
        if (next !== 'side' && next !== 'stack') return;
        exportState.layout = next;
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    document.querySelectorAll('[data-export-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-export-theme');
        if (next !== 'light' && next !== 'dark') return;
        exportState.theme = next;
        exportState.customThemeDirty = true;
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    document.querySelectorAll('[data-export-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = Number(btn.getAttribute('data-export-scale'));
        exportState.scale = next === 1 ? 1 : 2;
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    document.querySelectorAll('[data-export-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-export-preset');
        if (!next || !DIMENSION_PRESETS[next]) return;
        exportState.preset = next;
        const cfg = DIMENSION_PRESETS[next];
        if (exportState.scope === 'both' && cfg.defaultLayout) {
          exportState.layout = cfg.defaultLayout;
        }
        syncModalButtonsUI();
        refreshPreviewSafe();
      });
    });

    let titleTimer = null;
    document.getElementById('exportTitleInput')?.addEventListener('input', (e) => {
      exportState.title = e.target.value;
      exportState.customTitleDirty = true;
      clearTimeout(titleTimer);
      titleTimer = setTimeout(refreshPreviewSafe, 180);
    });

    document.getElementById('exportIncludeSummaryToggle')?.addEventListener('change', (e) => {
      exportState.showSummary = Boolean(e.target.checked);
      refreshPreviewSafe();
    });

    document.getElementById('exportIncludeFooterToggle')?.addEventListener('change', (e) => {
      exportState.showFooter = Boolean(e.target.checked);
      refreshPreviewSafe();
    });

    document.getElementById('exportDownloadPngBtn')?.addEventListener('click', downloadPng);
    document.getElementById('exportDownloadPdfBtn')?.addEventListener('click', downloadPdf);
    document.getElementById('exportCopyBtn')?.addEventListener('click', copyPngToClipboard);

    modal.querySelectorAll('[data-quick-kind][data-quick-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.getAttribute('data-quick-kind');
        const action = btn.getAttribute('data-quick-action');
        if (kind !== 'map' && kind !== 'parliament') return;
        if (action === 'copy') quickCopySingle(kind, btn);
        else if (action === 'png') quickDownloadSinglePng(kind, btn);
        else if (action === 'svg') quickDownloadSingleSvg(kind, btn);
      });
    });

    modal.querySelectorAll('[data-quick-template]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tplId = btn.getAttribute('data-quick-template');
        if (tplId && STYLE_TEMPLATES[tplId]) {
          quickDownloadTemplatePng(tplId, btn);
        }
      });
    });
  }

  window.openExportModal = openExportModal;
  window.closeExportModal = closeExportModal;
  window.initExportModal = initExportModal;
  window.renderExportCanvas = renderExportCanvas;
})();
