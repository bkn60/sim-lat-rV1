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
const EN_BASE_PARTIES_FALLBACK = typeof PARTIES !== 'undefined' ? PARTIES : [];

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
  mapLevel: 'province', // 'province' | 'district'
  zoomedProvinceId: null,
  selectedProvinceId: 34,
  selectedRegionId: null,
  selectedDistrictId: null,
  mvMapMode: 'winner', // 'winner' | 'flipped' | 'party' | 'alliance' | 'ballot'
  mvMapPartyId: 'akp',
  mvMapAllianceFocusId: 'all',
  cbMapMode: 'winner', // 'winner' | 'candidate' | 'ballot'
  cbMapCandId: null,
  showLabels: false,
  showDistrictLabels: true,
  showSeatDots: true,
  tableSearch: '',
  tableFilter: 'all',
  tsScope: 'national', // 'national' | 'province' | 'district'
  tsRace: 'mv', // 'mv' | 'cb'
  tsMetric: 'pct', // 'pct' | 'seats'
  tsShowBallot: true,
  tsSelectedIdsByMode: { mv_party: null, mv_alliance: null, cb: null },
  mvBiasById: {}, // Meclis parti başlangıç oyu katsayıları (-100 .. +100)
  sourceSignature: null,
  dismissedChangeSig: null,
  broadcast: null,
  timerId: null,
  shellBuilt: false,
};

let enTsReactRoot = null;
let enTsLastHostEl = null;
let enTsLastRenderMs = 0;

const enMapRuntimes = {
  mv: { svgId: 'enMvMapSvg', zoomBehavior: null, rootG: null, provincesG: null, focusedDistrictsG: null, focusedDistrictLabelsG: null, nationalDistrictsG: null, nationalBordersG: null, dotsG: null, labelsG: null, centroids: {}, focusedProvId: null, nationalBuilt: false, initialized: false },
  cb: { svgId: 'enCbMapSvg', zoomBehavior: null, rootG: null, provincesG: null, focusedDistrictsG: null, focusedDistrictLabelsG: null, nationalDistrictsG: null, nationalBordersG: null, dotsG: null, labelsG: null, centroids: {}, focusedProvId: null, nationalBuilt: false, initialized: false },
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
function buildDistrictBatchCumSums(distId, targetObj, keys, seed, distVotes, regionalTiltByKey) {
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

  const rng = enPrng((seed ^ enHashStr(distId)) >>> 0);
  // Küçük ilçelerde başlangıç değişkenliği biraz daha belirgin, büyük ilçelerde daha dengeli
  const sizeFactor = Math.max(0.55, Math.min(1.25, 1.15 - Math.log10(Math.max(1000, distVotes)) * 0.1));

  // İlk dilimlerde tekil yönelim: hem ortak erken-sandık eğilimi hem ilçe içi rastgele sapma
  const skew = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    if (target[k] <= 1e-9) continue;
    const regTilt = regionalTiltByKey ? regionalTiltByKey[k] || 0 : 0;
    const localJitter = (rng() - 0.5) * 0.55;
    skew[k] = Math.max(-0.55, Math.min(0.65, (regTilt + localJitter) * sizeFactor));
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
      } else {
        const mult = Math.max(0.18, 1 + skew[k] * wb);
        mat[b * K + k] = target[k] * mult;
      }
    }
  }

  // 6 turlu RAS dengelemesi: her dilim satırı = 100, her parti sütunu ortalaması = target[k]
  for (let iter = 0; iter < 6; iter++) {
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

  // 2. Tur yayını her zaman yalnızca Cumhurbaşkanlığı içindir (TBMM eşzamanlı gösterilmez)
  if (activeRound === 2 && presSim && presSim.runoff) {
    effectiveMode = 'presidential';
  }

  const hasMv = effectiveMode === 'parliament' || effectiveMode === 'both';
  const hasCb = effectiveMode === 'presidential' || effectiveMode === 'both';

  // Parti, ittifak, ortak liste ve aday anlık görüntüsünü yayın içine dondur
  const parties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).map((p) => ({ ...p }));
  const partyById = Object.fromEntries(parties.map((p) => [p.id, p]));
  const activePartyIds = parties.map((p) => p.id);
  const njlPartnerMap = { ...(sim.njlActivePartnerMap || {}) };
  const simParties = parties.filter((p) => !njlPartnerMap[p.id]);
  const simPartyIds = simParties.map((p) => p.id);

  const alliances = JSON.parse(JSON.stringify(state.alliances || []));
  const allianceMode = state.allianceMode || 'allianceSeats';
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
        votes,
        mvEffBase: { ...effBase },
        mvBaseWinnerId: dr?.baseWinnerId || pRes?.baseWinnerId || activePartyIds[0],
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

  // Meclis başlangıç oyu avantaj/dezavantaj katsayılarını önceden çöz (CB-only modda da kullanılır)
  const rawMvBias = options.mvBiasById || enState.mvBiasById || {};
  const effMvBias = {};
  for (const pid of activePartyIds) {
    const val = Number(rawMvBias[pid]);
    if (!Number.isFinite(val) || Math.abs(val) < 1e-6) continue;
    const clamped = Math.max(-100, Math.min(100, Math.round(val)));
    if (clamped === 0) continue;
    const targetPid = njlPartnerMap[pid] || pid;
    if (simPartyIds.includes(targetPid)) {
      effMvBias[targetPid] = Math.max(-100, Math.min(100, (effMvBias[targetPid] || 0) + clamped));
    }
  }
  const activeMvBiasIds = Object.keys(effMvBias).filter((k) => Math.abs(effMvBias[k]) >= 1e-6);

  if (hasMv || activeMvBiasIds.length > 0) {
    reconcileDistrictTargetsToUnits(districts, mvTargetsByDist, units, mvUnitTargets, simPartyIds);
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

  if (hasCb && presSim) {
    const r2 = activeRound === 2 && presSim.runoff ? presSim.runoff : null;
    cbIsRunoff = Boolean(r2);
    const activePresObj = r2 || presSim;
    cbCandidates = (activePresObj.candidates || []).map((c) => ({ ...c }));
    cbCandIds = cbCandidates.map((c) => c.id);
    cbCandById = Object.fromEntries(cbCandidates.map((c) => [c.id, c]));
    cbActive = cbCandIds.length > 0;

    if (cbActive) {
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
      }
      // CB ilçe hedeflerini il hedefine (ve geçerli CB oyu ağırlığına) uydur
      const cbWeightedDists = districts.map((d) => ({ ...d, votes: cbVotesByDist[d.id] || d.votes }));
      reconcileDistrictTargetsToUnits(cbWeightedDists, cbTargetsByDist, provUnitsForCb, cbProvTargets, cbCandIds);
    }
  }

  // Her ilçe için sandık açılma penceresi [startP, endP] ve deterministik dilimler
  const broadcastSeed = ((state.simSeed >>> 0) ^ 0x9e3779b9) >>> 0;
  const schedRng = enPrng(broadcastSeed);

  // Parti / aday başına ülke geneli hafif erken-sandık eğilimi (gerçek seçim gecelerindeki kırsal-kent sırası gibi)
  const mvEarlyTilt = new Float64Array(simPartyIds.length);
  for (let k = 0; k < simPartyIds.length; k++) {
    mvEarlyTilt[k] = (schedRng() - 0.5) * 0.22;
  }
  const cbEarlyTilt = new Float64Array(cbCandIds.length);
  for (let k = 0; k < cbCandIds.length; k++) {
    cbEarlyTilt[k] = (schedRng() - 0.5) * 0.18;
  }

  // Meclis ayarları bazlı ilçe önceliklendirme algoritması (hem TBMM hem CB için geçerlidir)
  const totalMvVotesAll = districts.reduce((a, d) => a + d.votes, 0);
  const totalCbVotesAll = cbActive ? districts.reduce((a, d) => a + (cbVotesByDist[d.id] || d.votes), 0) : totalMvVotesAll;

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
    const sStd = Math.sqrt(sVar / D + 1e-9);

    const rankedIndices = new Array(D);
    const blendedScore = new Float64Array(D);
    for (let i = 0; i < D; i++) {
      const zS = (rawScore[i] - sMean) / sStd;
      blendedScore[i] = biasLambda * zS + (1 - biasLambda) * jitterArr[i] + 0.05 * jitterArr[i];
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

    schedule[i] = { startP, endP, ratePow };

    if (hasMv) {
      mvCumByIdx[i] = buildDistrictBatchCumSums(d.id, mvTargetsByDist[d.id], simPartyIds, broadcastSeed, d.votes, mvEarlyTilt);
    }
    if (cbActive) {
      cbCumByIdx[i] = buildDistrictBatchCumSums(`cb_${activeRound}_${d.id}`, cbTargetsByDist[d.id], cbCandIds, broadcastSeed ^ 0x51f2, cbVotesByDist[d.id] || d.votes, cbEarlyTilt);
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
    alliances,
    allianceMode,
    thresholdEnabled,
    thresholdPct,
    nationalJointPlans,
    regionalJointMap,
    regionalBaseMergeMap,
    cbCandidates,
    cbCandIds,
    cbCandById,
    districts,
    distById,
    distIndexById,
    units,
    unitById,
    provMetaById,
    totalMvVotesAll,
    totalCbVotesAll,
    cbVotesByDist,
    schedule,
    biasMeta: {
      activeCount: activeMvBiasIds.length,
      biasLambda,
      effMvBias,
    },
    mvCumByIdx,
    cbCumByIdx,
    sim,
    presSim,
    presCanRunoff: Boolean(presSim && !presSim.firstRoundWinner && presSim.runoff),
    frameCache: new Array(totalFrames + 1),
    milestones: [],
  };

  // Başlangıç ve kaba dönüm noktalarını tara (canlı akış haber bandı için gerçek olaylar)
  broadcast.milestones = computeBroadcastMilestones(broadcast);
  return broadcast;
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

  const scratchMv = {};
  const scratchCb = {};

  for (let i = 0; i < D; i++) {
    let o = 0;
    if (isAtEnd) {
      o = 1;
    } else if (isAfterStart) {
      o = enComputeDistrictOpenFrac(schedule[i], pGlobal);
    }
    distOpenFrac[i] = o;

    if (hasMv) {
      evalDistrictShareFromCum(mvCumByIdx[i], simPartyIds, o, scratchMv);
      const simVotes = {};
      for (const pid of activePartyIds) simVotes[pid] = njlPartnerMap[pid] ? 0 : (scratchMv[pid] || 0);
      const ranked = parties
        .map((p) => ({
          id: p.id,
          val: simVotes[p.id] || 0,
          base: districts[i].mvEffBase[p.id] || 0,
          diff: (simVotes[p.id] || 0) - (districts[i].mvEffBase[p.id] || 0),
        }))
        .sort((a, b) => b.val - a.val);
      const winnerId = o > 1e-9 ? (ranked[0]?.id || activePartyIds[0]) : null;
      distMvResults[i] = {
        openFrac: o,
        openedVotes: districts[i].votes * o,
        simVotes,
        effBase: districts[i].mvEffBase,
        ranked,
        winnerId,
        baseWinnerId: districts[i].mvBaseWinnerId,
        flipped: Boolean(winnerId && winnerId !== districts[i].mvBaseWinnerId),
      };
    }

    if (hasCb) {
      evalDistrictShareFromCum(cbCumByIdx[i], cbCandIds, o, scratchCb);
      const simVotes = {};
      for (const cid of cbCandIds) simVotes[cid] = scratchCb[cid] || 0;
      const ranked = cbCandIds
        .map((cid) => ({ id: cid, cand: cbCandById[cid], val: simVotes[cid] || 0 }))
        .sort((a, b) => b.val - a.val);
      distCbResults[i] = {
        openFrac: o,
        openedVotes: (cbVotesByDist[districts[i].id] || districts[i].votes) * o,
        simVotes,
        ranked,
        winnerId: o > 1e-9 ? (ranked[0]?.id || cbCandIds[0]) : null,
      };
    }
  }

  // ---- MECLİS (TBMM): 87 Seçim Çevresi -> 81 İl -> Türkiye Geneli + Canlı Vekiller ----
  let mvFrame = null;
  if (hasMv) {
    const unitResults = {};
    const openUnits = [];
    const natVoteSums = Object.fromEntries(activePartyIds.map((pid) => [pid, 0]));
    let natOpenedVotes = 0;

    for (const u of units) {
      let uOpenV = 0;
      const pSums = Object.fromEntries(simPartyIds.map((pid) => [pid, 0]));
      for (const dIdx of u.distIndices) {
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const ov = districts[dIdx].votes * o;
        uOpenV += ov;
        const sv = distMvResults[dIdx].simVotes;
        for (const pid of simPartyIds) {
          pSums[pid] += ((sv[pid] || 0) / 100) * ov;
        }
      }
      const uSimVotes = {};
      for (const pid of activePartyIds) {
        uSimVotes[pid] = !njlPartnerMap[pid] && uOpenV > 1e-9 ? (pSums[pid] / uOpenV) * 100 : 0;
        natVoteSums[pid] += pSums[pid] || 0;
      }
      natOpenedVotes += uOpenV;
      const openPct = u.totalVotes > 0 ? (uOpenV / u.totalVotes) * 100 : 0;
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
        seats: Object.fromEntries(activePartyIds.map((pid) => [pid, 0])),
      };
      unitResults[u.id] = uObj;
      if (uOpenV > 1e-6) openUnits.push(uObj);
    }

    const natVotes = {};
    for (const pid of activePartyIds) {
      natVotes[pid] = natOpenedVotes > 1e-9 ? (natVoteSums[pid] / natOpenedVotes) * 100 : 0;
    }
    const nationalOpenPct = totalMvVotesAll > 0 ? (natOpenedVotes / totalMvVotesAll) * 100 : 0;

    // Canlı vekil hesabı (yalnızca sandığı açılmaya başlamış seçim çevreleri üzerinde)
    const entityCtx = typeof buildElectionEntities === 'function'
      ? buildElectionEntities(natVotes, thresholdEnabled, alliances, allianceMode, thresholdPct, parties)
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

    const seatsTotal = Object.fromEntries(activePartyIds.map((pid) => [pid, 0]));
    let countedMvTotal = 0;

    if (openUnits.length > 0 && activePool.length > 0) {
      if (seatSystem === 'milliBakiye' && typeof computeMilliBakiye === 'function') {
        const mb = computeMilliBakiye(openUnits, (u) => u.simVotes, activePool, entities);
        for (const u of openUnits) {
          const out = mb.byProvince[u.id];
          if (out && out.seats) {
            for (const pid of activePartyIds) u.seats[pid] = out.seats[pid] || 0;
          }
        }
      } else if (typeof computeDHondtWithAlliances === 'function') {
        for (const u of openUnits) {
          const dh = computeDHondtWithAlliances(u.simVotes, u.mv, activePool, entities);
          if (dh && dh.seats) {
            for (const pid of activePartyIds) u.seats[pid] = dh.seats[pid] || 0;
          }
        }
      }

      // Ortak liste koltuk paylaştırması (Bölgesel + Ulusal)
      for (const u of openUnits) {
        const activeLists = [];
        const rj = broadcast.regionalJointMap?.[u.id];
        if (rj) activeLists.push(rj);
        for (const plan of Object.values(nationalJointPlans)) {
          if (rj && rj.mainPartyId === plan.mainPartyId) continue;
          const up = plan.byUnit?.[u.id];
          if (up) activeLists.push({ mainPartyId: plan.mainPartyId, slots: up.slots });
        }
        for (const jl of activeLists) {
          const mainPid = jl.mainPartyId;
          const won = u.seats[mainPid] || 0;
          if (won > 0 && Array.isArray(jl.slots)) {
            u.seats[mainPid] = 0;
            for (let s = 0; s < won && s < jl.slots.length; s++) {
              const spid = jl.slots[s].partyId;
              u.seats[spid] = (u.seats[spid] || 0) + 1;
            }
          }
        }
        for (const pid of activePartyIds) seatsTotal[pid] += u.seats[pid] || 0;
        countedMvTotal += u.mv;
      }
    }

    // 81 İl özeti (ilçelerden toplanmış oylar + seçim çevrelerinden toplanmış vekiller)
    const provinceResults = {};
    const provinceWinnersCount = Object.fromEntries(activePartyIds.map((pid) => [pid, 0]));
    let openProvincesCount = 0;
    let flippedProvincesCount = 0;

    for (const prov of PROVINCES) {
      const meta = provMetaById[prov.id];
      let pOpenV = 0;
      const pSums = Object.fromEntries(simPartyIds.map((pid) => [pid, 0]));
      for (const dIdx of meta.dIndices) {
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const ov = districts[dIdx].votes * o;
        pOpenV += ov;
        const sv = distMvResults[dIdx].simVotes;
        for (const pid of simPartyIds) pSums[pid] += ((sv[pid] || 0) / 100) * ov;
      }
      const pSimVotes = {};
      for (const pid of activePartyIds) {
        pSimVotes[pid] = !njlPartnerMap[pid] && pOpenV > 1e-9 ? (pSums[pid] / pOpenV) * 100 : 0;
      }
      const pSeats = Object.fromEntries(activePartyIds.map((pid) => [pid, 0]));
      for (const u of meta.units) {
        const ur = unitResults[u.id];
        if (!ur) continue;
        for (const pid of activePartyIds) pSeats[pid] += ur.seats[pid] || 0;
      }
      const effBase = broadcast.sim.provinceResults?.[prov.id]?.effBase || {};
      const baseWinnerId = broadcast.sim.provinceResults?.[prov.id]?.baseWinnerId || activePartyIds[0];
      const ranked = parties
        .map((p) => ({
          id: p.id,
          val: pSimVotes[p.id] || 0,
          base: effBase[p.id] || 0,
          diff: (pSimVotes[p.id] || 0) - (effBase[p.id] || 0),
          seats: pSeats[p.id] || 0,
        }))
        .sort((a, b) => b.val - a.val);
      const openPct = meta.totalMvVotes > 0 ? (pOpenV / meta.totalMvVotes) * 100 : 0;
      const winnerId = pOpenV > 1e-9 ? (ranked[0]?.id || activePartyIds[0]) : null;
      const flipped = Boolean(winnerId && winnerId !== baseWinnerId);
      if (pOpenV > 1e-9) {
        openProvincesCount += 1;
        provinceWinnersCount[winnerId] = (provinceWinnersCount[winnerId] || 0) + 1;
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
        ranked,
        winnerId,
        baseWinnerId,
        flipped,
      };
    }

    // İttifak özetleri (Seçim yayını Parti <-> İttifak geçişi için)
    const allianceBoard = [];
    const coveredForAll = new Set();
    for (const all of alliances) {
      const mems = (all.members || []).filter((pid) => pid !== 'diger' && broadcast.partyById[pid] && !coveredForAll.has(pid));
      if (mems.length === 0) continue;
      mems.forEach((pid) => coveredForAll.add(pid));
      allianceBoard.push({
        id: all.id,
        name: all.name,
        color: all.color,
        isAlliance: true,
        members: mems,
        pct: mems.reduce((a, pid) => a + (natVotes[pid] || 0), 0),
        seats: mems.reduce((a, pid) => a + (seatsTotal[pid] || 0), 0),
        passed: !thresholdEnabled || Boolean(entityCtx.allianceById?.[all.id]?.passedThreshold),
      });
    }
    for (const p of parties) {
      if (coveredForAll.has(p.id)) continue;
      const pct = natVotes[p.id] || 0;
      allianceBoard.push({
        id: `solo_${p.id}`,
        partyId: p.id,
        name: p.name,
        short: p.short,
        color: p.color,
        isAlliance: false,
        members: [p.id],
        pct,
        seats: seatsTotal[p.id] || 0,
        passed: p.id !== 'diger' && (!thresholdEnabled || pct >= thresholdPct || Boolean(entityCtx.thresholdIgnored)),
      });
    }
    allianceBoard.sort((a, b) => b.seats - a.seats || b.pct - a.pct);

    const partyBoard = parties
      .map((p) => {
        const pct = natVotes[p.id] || 0;
        const seats = seatsTotal[p.id] || 0;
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
      .filter((x) => !x.isNjlPartner)
      .sort((a, b) => b.seats - a.seats || b.pct - a.pct);

    const openDistrictsCount = distOpenFrac.reduce((a, o) => a + (o > 1e-9 ? 1 : 0), 0);

    mvFrame = {
      nationalOpenPct,
      natOpenedVotes,
      natVotes,
      seatsTotal,
      countedMvTotal,
      openProvincesCount,
      openDistrictsCount,
      flippedProvincesCount,
      provinceWinnersCount,
      provinceResults,
      unitResults,
      distResults: distMvResults,
      partyBoard,
      allianceBoard,
      entityCtx,
      thresholdIgnored: Boolean(entityCtx.thresholdIgnored),
    };
  }

  // ---- CUMHURBAŞKANLIĞI: 81 İl -> Türkiye Geneli ----
  let cbFrame = null;
  if (hasCb) {
    const natSums = Object.fromEntries(cbCandIds.map((cid) => [cid, 0]));
    let natOpenedVotes = 0;
    const provinceResults = {};
    const provinceWinnersCount = Object.fromEntries(cbCandIds.map((cid) => [cid, 0]));
    let openProvincesCount = 0;
    let openDistrictsCount = 0;

    for (let i = 0; i < D; i++) {
      if (distOpenFrac[i] > 1e-9) openDistrictsCount += 1;
    }

    for (const prov of PROVINCES) {
      const meta = provMetaById[prov.id];
      let pOpenV = 0;
      const pSums = Object.fromEntries(cbCandIds.map((cid) => [cid, 0]));
      for (const dIdx of meta.dIndices) {
        const o = distOpenFrac[dIdx];
        if (o <= 1e-9) continue;
        const ov = (cbVotesByDist[districts[dIdx].id] || districts[dIdx].votes) * o;
        pOpenV += ov;
        const sv = distCbResults[dIdx].simVotes;
        for (const cid of cbCandIds) pSums[cid] += ((sv[cid] || 0) / 100) * ov;
      }
      const pSimVotes = {};
      for (const cid of cbCandIds) {
        pSimVotes[cid] = pOpenV > 1e-9 ? (pSums[cid] / pOpenV) * 100 : 0;
        natSums[cid] += pSums[cid] || 0;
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
    for (const cid of cbCandIds) {
      natVotes[cid] = natOpenedVotes > 1e-9 ? (natSums[cid] / natOpenedVotes) * 100 : 0;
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
  const keyProvIds = [34, 6, 35, 16, 7, 1, 42, 27, 21, 61];

  for (let f = sampleStep; f <= T; f += sampleStep) {
    const fr = evaluateBroadcastFrame(broadcast, f);
    if (!fr) continue;
    const bucket = Math.floor(fr.overallOpenPct / 25) * 25;
    if (bucket >= 25 && !seenOpenBucket.has(bucket) && bucket < 100) {
      seenOpenBucket.add(bucket);
      milestones.push({ frameIdx: f, clock: fr.clock, provId: null, text: `Türkiye genelinde açılan sandık %${bucket}'i geçti` });
    }
    if (fr.mv) {
      const top = fr.mv.partyBoard[0];
      if (top && prevLeaderMv && top.id !== prevLeaderMv) {
        milestones.push({ frameIdx: f, clock: fr.clock, provId: null, text: `TBMM yarışında ${top.party.short} öne geçti (%${enFmtPct(top.pct, 1)})` });
      }
      if (top) prevLeaderMv = top.id;

      for (const pid of keyProvIds) {
        const pr = fr.mv.provinceResults[pid];
        if (pr && pr.openPct >= 50 && !seenProvFinish.has(`50_${pid}`)) {
          seenProvFinish.add(`50_${pid}`);
          const w = pr.winnerId ? broadcast.partyById[pr.winnerId] : null;
          milestones.push({
            frameIdx: f,
            clock: fr.clock,
            provId: pid,
            text: `${pr.province.name}'da sandıkların %50'si açıldı · Önde: ${w ? w.short : '—'} (%${enFmtPct(pr.ranked[0]?.val || 0, 1)})`,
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
}

function playElectionNight() {
  if (!enState.broadcast) return;
  const bc = enState.broadcast;
  stopElectionNightTimer();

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
    renderElectionNightClockAndTimeline(enState.broadcast);
    const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
    const frame = evaluateBroadcastFrame(enState.broadcast, enState.frameIdx, dataU);
    if (frame) {
      renderEnHighlights(enState.broadcast, frame);
      renderEnTimeSeriesChart(enState.broadcast, frame, true);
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
  enState.selectedDistrictId = null;
  enState.selectedRegionId = null;
  enState.mvMapPartyId = bc.simPartyIds[0] || 'akp';
  enState.mvMapAllianceFocusId = 'all';
  enState.cbMapCandId = bc.cbCandIds[0] || null;
  enState.tsSelectedIdsByMode = { mv_party: null, mv_alliance: null, cb: null };
  enState.sourceSignature = enGetSourceSignature();
  enState.dismissedChangeSig = null;

  // Harita SVG kapsayıcılarını sıfırla (mod değiştiyse yeniden bağlanabilsin)
  enMapRuntimes.mv.initialized = false;
  enMapRuntimes.mv.nationalBuilt = false;
  enMapRuntimes.mv.focusedProvId = null;
  enMapRuntimes.cb.initialized = false;
  enMapRuntimes.cb.nationalBuilt = false;
  enMapRuntimes.cb.focusedProvId = null;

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

function onLeaveElectionNightView() {
  if (enState.isPlaying) {
    pauseElectionNight();
  }
}

/* ---------- Harita Motoru (Meclis & CB için Bağımsız Etkileşimli SVG) ---------- */

function enGetChoroplethScale(hexColor, minVal, maxVal) {
  if (typeof buildPartyColorScale === 'function') {
    return buildPartyColorScale(hexColor, minVal, maxVal);
  }
  return { colorFor: () => hexColor || '#64748b', gradientCss: hexColor || '#64748b' };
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
  rt.provincesG = rootG.append('g').attr('class', 'en-provinces-layer');
  rt.focusedDistrictsG = rootG.append('g').attr('class', 'en-focused-districts-layer').style('display', 'none');
  rt.focusedDistrictLabelsG = rootG.append('g').attr('class', 'en-focused-dist-labels-layer pointer-events-none').style('display', 'none');
  rt.nationalDistrictsG = rootG.append('g').attr('class', 'en-national-districts-layer').style('display', 'none');
  rt.nationalBordersG = rootG.append('g').attr('class', 'en-national-borders-layer pointer-events-none').style('display', 'none');
  rt.dotsG = rootG.append('g').attr('class', 'en-dots-layer pointer-events-none');
  rt.labelsG = rootG.append('g').attr('class', 'en-labels-layer pointer-events-none');

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([[-60, -60], [1500, 700]])
    .on('zoom', (event) => {
      rt.rootG.attr('transform', event.transform);
    });
  svg.call(zoomBehavior).on('dblclick.zoom', null);
  rt.svg = svg;
  rt.zoomBehavior = zoomBehavior;
  rt.viewBox = vb;
  rt.centroids = {};
  rt.focusedProvId = null;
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
    .on('click', (_, d) => enSelectProvince(d.id, true));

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
    .on('click', (_, d) => enSelectDistrict(d.provId, d.id));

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

function enResetMapZoom(clearFocus = true) {
  if (clearFocus) {
    enState.zoomedProvinceId = null;
    enState.selectedRegionId = null;
    enState.selectedDistrictId = null;
  }
  for (const kind of ['mv', 'cb']) {
    const rt = enMapRuntimes[kind];
    if (!rt.initialized || !rt.svg || !rt.zoomBehavior) continue;
    if (clearFocus) rt.focusedProvId = null;
    rt.svg.transition().duration(260).call(rt.zoomBehavior.transform, d3.zoomIdentity);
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
  const zoomedPid = !isDistrictLevel && enState.zoomedProvinceId ? Number(enState.zoomedProvinceId) : null;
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
    if (mvMode === 'party') {
      const pid = bc.partyById[enState.mvMapPartyId] ? enState.mvMapPartyId : bc.simPartyIds[0];
      enState.mvMapPartyId = pid;
      let mn = Infinity, mx = -Infinity;
      if (isDistrictLevel) {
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
      scale = enGetChoroplethScale(bc.partyById[pid]?.color || '#38bdf8', mn, mx);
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
      mvFocusAllBlock = mvAllianceCtx.blockById[enState.mvMapAllianceFocusId] || null;
      if (mvFocusAllBlock) {
        let mn = Infinity, mx = -Infinity;
        for (const p of PROVINCES) {
          const r = data.provinceResults[p.id];
          if (!r || r.openedVotes <= 1e-9) continue;
          const v = mvFocusAllBlock.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        scale = enGetChoroplethScale(mvFocusAllBlock.color, Number.isFinite(mn) ? mn : 0, Number.isFinite(mx) ? mx : 50);
      }
    }
  } else {
    if (cbMode === 'candidate') {
      const cid = bc.cbCandById[enState.cbMapCandId] ? enState.cbMapCandId : bc.cbCandIds[0];
      enState.cbMapCandId = cid;
      let mn = Infinity, mx = -Infinity;
      for (const p of PROVINCES) {
        const r = data.provinceResults[p.id];
        if (!r || r.openedVotes <= 1e-9) continue;
        const v = r.simVotes[cid] || 0;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      scale = enGetChoroplethScale(bc.cbCandById[cid]?.color || '#38bdf8', Number.isFinite(mn) ? mn : 0, Number.isFinite(mx) ? mx : 60);
    }
  }

  const colorMvRegion = (r, isOpened) => {
    if (!isOpened) return '#1e293b';
    if (mvMode === 'ballot') return enGetBallotColor(r.openPct !== undefined ? r.openPct : r.openFrac * 100);
    if (mvMode === 'party') return scale.colorFor(r.simVotes[enState.mvMapPartyId] || 0);
    if (mvMode === 'alliance' && mvAllianceCtx) {
      if (mvFocusAllBlock) {
        const v = mvFocusAllBlock.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
        return scale.colorFor(v);
      }
      let best = null, bestV = -1;
      for (const b of mvAllianceCtx.blocks) {
        const v = b.members.reduce((a, m) => a + (r.simVotes[m] || 0), 0);
        if (v > bestV) { bestV = v; best = b; }
      }
      return best ? best.color : '#64748b';
    }
    if (mvMode === 'flipped' && !r.flipped) return '#334155';
    return bc.partyById[r.winnerId]?.color || '#64748b';
  };

  const colorCbRegion = (r, isOpened) => {
    if (!isOpened) return '#1e293b';
    if (cbMode === 'ballot') return enGetBallotColor(r.openPct !== undefined ? r.openPct : r.openFrac * 100);
    if (cbMode === 'candidate') return scale.colorFor(r.simVotes[enState.cbMapCandId] || 0);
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

    rt.focusedDistrictsG.style('display', null);
    rt.focusedDistrictsG
      .selectAll('path.en-foc-dist-path')
      .attr('fill', function () {
        const did = this.getAttribute('data-dist-id');
        const idx = bc.distIndexById[did];
        if (idx === undefined) return '#1e293b';
        const r = data.distResults[idx];
        return isMv ? colorMvRegion(r, r.openFrac > 1e-9) : colorCbRegion(r, r.openFrac > 1e-9);
      })
      .attr('fill-opacity', function () {
        const did = this.getAttribute('data-dist-id');
        if (activeRegionDistSet) return activeRegionDistSet.has(did) ? 0.96 : 0.22;
        return 0.92;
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
      return;
    }
    rt.focusedDistrictLabelsG.style('display', null);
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
  };

  if (isDistrictLevel) {
    enBuildNationalDistricts(kind);
    rt.provincesG.style('display', 'none');
    rt.focusedDistrictsG.style('display', 'none');
    rt.focusedDistrictLabelsG.style('display', 'none');
    rt.dotsG.style('display', 'none');
    rt.nationalDistrictsG.style('display', null);
    rt.nationalBordersG.style('display', null);

    rt.nationalDistrictsG
      .selectAll('path.en-nat-dist-path')
      .attr('fill', function () {
        const did = this.getAttribute('data-dist-id');
        const idx = bc.distIndexById[did];
        if (idx === undefined) return '#1e293b';
        const r = data.distResults[idx];
        return isMv ? colorMvRegion(r, r.openFrac > 1e-9) : colorCbRegion(r, r.openFrac > 1e-9);
      })
      .attr('stroke', function () {
        const did = this.getAttribute('data-dist-id');
        return did === enState.selectedDistrictId ? '#facc15' : 'rgba(15,23,42,0.5)';
      })
      .attr('stroke-width', function () {
        return this.getAttribute('data-dist-id') === enState.selectedDistrictId ? 1.8 : 0.45;
      });

    rt.nationalBordersG
      .selectAll('path.en-nat-border')
      .attr('stroke', function () {
        return Number(this.getAttribute('data-border-prov-id')) === enState.selectedProvinceId ? '#facc15' : 'rgba(255,255,255,0.6)';
      })
      .attr('stroke-width', function () {
        return Number(this.getAttribute('data-border-prov-id')) === enState.selectedProvinceId ? 2.2 : 1.1;
      });
  } else {
    rt.nationalDistrictsG.style('display', 'none');
    rt.nationalBordersG.style('display', 'none');
    rt.provincesG.style('display', null);

    rt.provincesG
      .selectAll('path.en-prov-path')
      .attr('fill', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        const r = data.provinceResults[pid];
        if (!r) return '#1e293b';
        return isMv ? colorMvRegion(r, r.openedVotes > 1e-9) : colorCbRegion(r, r.openedVotes > 1e-9);
      })
      .attr('fill-opacity', function () {
        const pid = Number(this.getAttribute('data-prov-id'));
        if (zoomedPid && pid === zoomedPid) return 0.14;
        if (zoomedPid && pid !== zoomedPid) return 0.28;
        const r = data.provinceResults[pid];
        if (!r || r.openedVotes <= 1e-9) return 0.85;
        return 0.94;
      })
      .attr('stroke', function () {
        return Number(this.getAttribute('data-prov-id')) === enState.selectedProvinceId ? '#facc15' : '#0f172a';
      })
      .attr('stroke-width', function () {
        return Number(this.getAttribute('data-prov-id')) === enState.selectedProvinceId ? 2.8 : 1.2;
      });

    rt.provincesG
      .selectAll('path.en-prov-path')
      .filter(function () { return Number(this.getAttribute('data-prov-id')) === enState.selectedProvinceId; })
      .raise();

    if (zoomedPid) {
      const cfg = enEnsureFocusedDistricts(kind, zoomedPid);
      renderFocused(cfg);
    } else {
      rt.focusedDistrictsG.style('display', 'none');
      rt.focusedDistrictLabelsG.style('display', 'none');
    }

    // Vekil noktaları (sadece MV haritası + il düzeyi + yakınlaşmasızken)
    if (isMv && enState.showSeatDots && !zoomedPid && mvMode !== 'ballot') {
      rt.dotsG.style('display', null);
      const dotItems = [];
      for (const prov of PROVINCES) {
        const r = data.provinceResults[prov.id];
        const center = rt.centroids[prov.id];
        if (!r || !center || r.openedVotes <= 1e-9) continue;
        const seatArr = [];
        const sortedPids = Object.keys(r.seats).filter((k) => r.seats[k] > 0).sort((a, b) => r.seats[b] - r.seats[a]);
        for (const pid of sortedPids) {
          for (let s = 0; s < r.seats[pid]; s++) seatArr.push(bc.partyById[pid]?.color || '#94a3b8');
        }
        const n = seatArr.length;
        if (n === 0) continue;
        const cols = Math.min(8, Math.ceil(Math.sqrt(n * 1.4)));
        const step = n > 24 ? 5.2 : 6.4;
        const radius = n > 24 ? 1.9 : 2.3;
        const rows = Math.ceil(n / cols);
        for (let idx = 0; idx < n; idx++) {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          dotItems.push({
            key: `${prov.id}_${idx}`,
            x: center[0] + (col - (cols - 1) / 2) * step,
            y: center[1] + (row - (rows - 1) / 2) * step,
            r: radius,
            color: seatArr[idx],
          });
        }
      }
      rt.dotsG
        .selectAll('circle')
        .data(dotItems, (d) => d.key)
        .join('circle')
        .attr('cx', (d) => d.x)
        .attr('cy', (d) => d.y)
        .attr('r', (d) => d.r)
        .attr('fill', (d) => d.color)
        .attr('stroke', '#020617')
        .attr('stroke-width', 0.7);
    } else {
      rt.dotsG.style('display', 'none');
    }
  }

  rt.labelsG.selectAll('*').remove();
  if (enState.showLabels && !isDistrictLevel && !zoomedPid) {
    const lbls = PROVINCES.filter((p) => rt.centroids[p.id]).map((p) => ({
      text: `${p.plate}`,
      x: rt.centroids[p.id][0],
      y: rt.centroids[p.id][1] + 4,
    }));
    rt.labelsG
      .selectAll('text')
      .data(lbls)
      .join('text')
      .attr('x', (d) => d.x)
      .attr('y', (d) => d.y)
      .attr('text-anchor', 'middle')
      .attr('font-size', '10px')
      .attr('font-weight', '800')
      .attr('fill', '#f8fafc')
      .attr('stroke', '#020617')
      .attr('stroke-width', 2.8)
      .attr('paint-order', 'stroke')
      .text((d) => d.text);
  }

  // Harita altı renk skalası / açılan sandık göstergesi
  const legEl = document.getElementById(isMv ? 'enMvMapLegend' : 'enCbMapLegend');
  if (legEl) {
    const activeMode = isMv ? mvMode : cbMode;
    if (activeMode === 'ballot') {
      legEl.classList.remove('hidden');
      legEl.innerHTML = `
        <span class="font-bold text-emerald-300 shrink-0">Açılan Sandık</span>
        <span class="text-slate-400 shrink-0">%0</span>
        <div class="flex-1 h-2 rounded-full border border-slate-700" style="background:linear-gradient(90deg,#1e293b 0%,#334155 20%,#0284c7 55%,#10b981 80%,#22c55e 100%)"></div>
        <span class="text-slate-200 font-bold shrink-0">%100</span>
      `;
    } else if ((isMv && (mvMode === 'party' || (mvMode === 'alliance' && mvFocusAllBlock))) || (!isMv && cbMode === 'candidate')) {
      const label = isMv
        ? (mvMode === 'party' ? bc.partyById[enState.mvMapPartyId]?.short : mvFocusAllBlock?.name)
        : bc.cbCandById[enState.cbMapCandId]?.name;
      const mnVal = Number.isFinite(scale?.minVal) ? scale.minVal : 0;
      const mxVal = Number.isFinite(scale?.maxVal) ? scale.maxVal : 50;
      legEl.classList.remove('hidden');
      legEl.innerHTML = `
        <span class="font-bold text-white shrink-0">${enEscapeHtml(label || '')}</span>
        <span class="text-slate-400 shrink-0">%${enFmtPct(mnVal, 1)}</span>
        <div class="flex-1 h-2 rounded-full border border-slate-700" style="background:${scale?.gradientCss || '#38bdf8'}"></div>
        <span class="text-slate-200 font-bold shrink-0">%${enFmtPct(mxVal, 1)}</span>
      `;
    } else {
      legEl.classList.add('hidden');
      legEl.innerHTML = '';
    }
  }
}

/* ---------- Harita Hover Tooltip (Açılan Sandık Verisi Dahil) ---------- */

function enShowTooltip(event, kind, level, provId, distId) {
  const tip = document.getElementById('mapTooltip');
  const bc = enState.broadcast;
  if (!tip || !bc) return;
  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;
  const isMv = kind === 'mv';
  const data = isMv ? frame.mv : frame.cb;
  if (!data) return;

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
    sub = `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${enFmtInt(openVotes)} oy`;
    if (openPct > 0.001 && r?.ranked) {
      rowsHtml = r.ranked.slice(0, 4).map((it) => {
        const name = isMv ? (bc.partyById[it.id]?.short || it.id) : (it.cand?.name || it.id);
        const col = isMv ? (bc.partyById[it.id]?.color || '#94a3b8') : (it.cand?.color || '#94a3b8');
        return `<div class="flex items-center justify-between gap-3 text-[11px] tabular-nums">
          <span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:${col}"></span><span class="truncate">${enEscapeHtml(name)}</span></span>
          <span class="font-bold">%${enFmtPct(it.val, 2)}</span>
        </div>`;
      }).join('');
    }
  } else {
    const r = data.provinceResults[Number(provId)];
    if (!r) return;
    title = `${r.province.plate} ${r.province.name}`;
    openPct = r.openPct || 0;
    openVotes = r.openedVotes || 0;
    sub = isMv
      ? `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${r.province.mv} MV`
      : `Açılan Sandık: %${enFmtPct(openPct, 1)} · ${enFmtInt(openVotes)} oy`;
    if (openPct > 0.001 && r.ranked) {
      rowsHtml = r.ranked.slice(0, 4).map((it) => {
        const name = isMv ? (bc.partyById[it.id]?.short || it.id) : (it.cand?.name || it.id);
        const col = isMv ? (bc.partyById[it.id]?.color || '#94a3b8') : (it.cand?.color || '#94a3b8');
        const mvTag = isMv && it.seats > 0 ? ` <span class="text-amber-300">(${it.seats} MV)</span>` : '';
        return `<div class="flex items-center justify-between gap-3 text-[11px] tabular-nums">
          <span class="flex items-center gap-1.5 min-w-0"><span class="w-2 h-2 rounded-full shrink-0" style="background:${col}"></span><span class="truncate">${enEscapeHtml(name)}${mvTag}</span></span>
          <span class="font-bold">%${enFmtPct(it.val, 2)}</span>
        </div>`;
      }).join('');
    }
  }

  tip.innerHTML = `
    <div class="font-extrabold text-white text-xs">${enEscapeHtml(title)}</div>
    <div class="text-[10.5px] text-sky-300 font-semibold mt-0.5 tabular-nums">${enEscapeHtml(sub)}</div>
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
      <div id="enChangePrompt" class="hidden en-card p-4 border-amber-500/50 bg-amber-950/35 flex flex-wrap items-center justify-between gap-3">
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

              <div id="enSetupSummary" class="text-[11px] text-slate-300 leading-relaxed pt-1 border-t border-slate-800/80 tabular-nums"></div>
            </div>
          </div>
        </div>

        <!-- 4. Başlangıç Oyu Avantajı / Dezavantajı (Çok Partili İlçe Önceliklendirme) -->
        <div id="enSetupBiasPanel" class="en-subcard p-4 space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div class="space-y-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-extrabold text-white">4. Başlangıç Oyu Avantajı / Dezavantajı (İlçe Önceliklendirme)</span>
                <span id="enSetupBiasBadge" class="text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">Nötr (Dengeli Akış)</span>
              </div>
              <p class="text-[11px] text-slate-400">Meclis partileri üzerinden pozitif (+) katsayı verilen partinin güçlü olduğu ilçeler erken ve hızlı, negatif (−) verilenler geç ve yavaş açılır; CB yayınlarında da bu ilçe önceliği uygulanır ve %100'de gerçek sonuca yakınsar.</p>
            </div>
            <button id="enSetupBiasResetBtn" type="button" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">
              ↺ Tümünü Sıfırla
            </button>
          </div>
          <div id="enSetupBiasContent" class="space-y-3"></div>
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
              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]" title="Veri Güncelleme Modu">
                <button type="button" data-en-upd="stepped" class="en-live-upd-btn px-2 py-1 rounded-md font-bold transition">Parçalı</button>
                <button type="button" data-en-upd="continuous" class="en-live-upd-btn px-2 py-1 rounded-md font-bold transition">Sürekli</button>
              </div>
              <div id="enLiveStepCtrl" class="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 px-1.5 py-0.5 text-[11px]" title="Parçalı güncelleme aralığı">
                <button type="button" data-en-live-step-unit="time" class="en-live-step-unit-btn px-1.5 py-0.5 rounded font-bold transition">sn</button>
                <button type="button" data-en-live-step-unit="percent" class="en-live-step-unit-btn px-1.5 py-0.5 rounded font-bold transition">%</button>
                <input id="enLiveStepValInput" type="number" min="0.5" max="600" step="0.5" value="1" class="w-12 bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-right text-white font-bold tabular-nums focus:outline-none text-[11px]" aria-label="Parçalı güncelleme aralığı" />
                <span id="enLiveStepUnitSuffix" class="text-[10px] text-slate-400 pr-0.5">sn</span>
              </div>
              <button id="enOpenSetupBtn" type="button" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition whitespace-nowrap shrink-0">
                ⚙ Kurulum
              </button>
            </div>
          </div>

          <!-- Zaman Çizelgesi & İleri/Geri Sarma Çubuğu -->
          <div class="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/80 text-xs tabular-nums">
            <button id="enRewindStartBtn" type="button" title="Başa Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏮</button>
            <button id="enStepBackBtn" type="button" title="Geri Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏪</button>
            <div id="enTimelineScrubWrap" tabindex="0" role="slider" aria-label="Yayın zaman çizelgesi" aria-valuemin="0" aria-valuemax="160" aria-valuenow="0" class="relative flex-1 min-w-[200px] h-7 flex items-center select-none touch-none cursor-pointer group focus:outline-none">
              <div id="enTimelineHoverTip" class="hidden pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-950/95 border border-slate-700 text-[10.5px] font-mono text-white whitespace-nowrap shadow-md z-20"></div>
              <div class="relative w-full h-2.5 rounded-full bg-slate-800 border border-slate-700/80 overflow-visible">
                <div id="enTimelineHoverFill" class="hidden pointer-events-none absolute inset-y-0 left-0 rounded-full bg-slate-400/25"></div>
                <div id="enTimelineProgressFill" class="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-rose-600 to-rose-400 pointer-events-none" style="width:0%"></div>
                <div id="enTimelineThumb" class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-rose-500 shadow transition-transform group-hover:scale-125 pointer-events-none" style="left:0%"></div>
              </div>
              <input id="enTimelineSlider" type="range" min="0" max="160" value="0" step="1" class="sr-only" aria-hidden="true" tabindex="-1" />
            </div>
            <button id="enStepFwdBtn" type="button" title="İleri Sar" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏩</button>
            <button id="enSeekEndBtn" type="button" title="Sona Git (%100)" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold">⏭</button>
            <span id="enTimelineTimeText" class="text-[11px] font-mono text-slate-300 whitespace-nowrap">00:00 / 02:00</span>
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

        <!-- Alt Bant Skor Tabloları (TBMM ve/veya CB) -->
        <div id="enScoreboardRow" class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <!-- TBMM Skor Kartı -->
          <div id="enMvScoreCard" class="xl:col-span-12 en-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-extrabold text-white">TBMM Ülke Geneli Canlı Sonuçlar</h3>
                <span id="enMvThresholdNote" class="text-[11px] text-slate-400 tabular-nums">—</span>
              </div>
              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]">
                <button type="button" data-en-board-tab="party" class="en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition">Partiler</button>
                <button type="button" data-en-board-tab="alliance" class="en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition">İttifaklar</button>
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

        <!-- Canlı Recharts Zaman Serisi Grafiği (İlçe / İl / Ülke Geneli Oy Akışı) -->
        <div id="enTimeSeriesCard" class="en-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="text-sm font-extrabold text-white">📈 Zamana Bağlı Oy Değişimi (Canlı Zaman Serisi)</h3>
                <span id="enTsSubLabel" class="text-[11px] font-semibold text-sky-300 tabular-nums">—</span>
              </div>
              <p class="text-[11px] text-slate-400">İlçe ve illerden gelen sandık verilerinin yayın saati boyunca değişimini takip edin.</p>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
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

              <label class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer select-none text-slate-200">
                <input id="enTsShowBallotToggle" type="checkbox" checked class="rounded border-slate-600 text-emerald-500" />
                <span>Sandık %</span>
              </label>
            </div>
          </div>

          <div id="enTsSeriesChipsWrap" class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Grafik parti ve aday çizgisi filtreleri"></div>

          <div id="enRechartsHost" class="w-full h-[280px] min-h-[280px]"></div>
        </div>

        <!-- Harita Kontrolleri + Harita Sahnesi (Tek veya Çift Eşzamanlı) + Canlı İnceleme Paneli -->
        <div class="en-card p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 text-[11px]">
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
              <label id="enShowDotsWrap" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer">
                <input id="enShowDotsToggle" type="checkbox" checked class="rounded border-slate-600" />
                <span>Vekil Noktaları</span>
              </label>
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
                      <button type="button" data-en-mv-mode="alliance" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">İttifak</button>
                      <button type="button" data-en-mv-mode="ballot" class="en-mv-mode-btn px-2 py-0.5 rounded font-bold transition">Açılan Sandık</button>
                    </div>
                    <select id="enMvPartySelect" class="hidden px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-bold"></select>
                    <select id="enMvAllianceSelect" class="hidden px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-bold"></select>
                  </div>
                </div>
                <div class="relative w-full aspect-[19/10] min-h-[240px] bg-slate-950 rounded-xl overflow-hidden border border-slate-800">
                  <svg id="enMvMapSvg" class="w-full h-full block"></svg>
                  <div class="absolute top-2 right-2 flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-700 text-xs font-bold">
                    <button type="button" id="enMvZoomInBtn" class="w-6 h-6 rounded hover:bg-slate-800 text-white">+</button>
                    <button type="button" id="enMvZoomOutBtn" class="w-6 h-6 rounded hover:bg-slate-800 text-white">−</button>
                    <button type="button" id="enMvZoomResetBtn" class="px-1.5 h-6 rounded hover:bg-slate-800 text-slate-300 text-[10px]">↺</button>
                  </div>
                </div>
                <div id="enMvMapLegend" class="hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5"></div>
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
                  </div>
                </div>
                <div class="relative w-full aspect-[19/10] min-h-[240px] bg-slate-950 rounded-xl overflow-hidden border border-slate-800">
                  <svg id="enCbMapSvg" class="w-full h-full block"></svg>
                  <div class="absolute top-2 right-2 flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-700 text-xs font-bold">
                    <button type="button" id="enCbZoomInBtn" class="w-6 h-6 rounded hover:bg-slate-800 text-white">+</button>
                    <button type="button" id="enCbZoomOutBtn" class="w-6 h-6 rounded hover:bg-slate-800 text-white">−</button>
                    <button type="button" id="enCbZoomResetBtn" class="px-1.5 h-6 rounded hover:bg-slate-800 text-slate-300 text-[10px]">↺</button>
                  </div>
                </div>
                <div id="enCbMapLegend" class="hidden flex items-center gap-2 text-[10.5px] tabular-nums pt-0.5"></div>
              </div>
            </div>

            <!-- Sağ İnceleme Paneli (Seçili İl / Bölge / İlçe Canlı Sonucu) -->
            <div id="enInspectorPanel" class="xl:col-span-4 en-subcard p-3.5 space-y-3 max-h-[680px] overflow-y-auto custom-scroll">
              <!-- JS ile doldurulur -->
            </div>
          </div>
        </div>

        <!-- Öne Çıkan Gelişmeler (Ticker) + 81 İl Canlı Tablo -->
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div class="xl:col-span-4 en-card p-4 space-y-2.5">
            <div class="text-xs font-extrabold text-white border-b border-slate-800 pb-2">Öne Çıkan Gelişmeler</div>
            <div id="enHighlightsList" class="space-y-1.5 max-h-[320px] overflow-y-auto custom-scroll text-xs"></div>
          </div>
          <div class="xl:col-span-8 en-card p-4 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div class="text-xs font-extrabold text-white">81 İl Canlı Yayın Tablosu</div>
              <div class="flex items-center gap-2 text-xs">
                <input id="enTableSearchInput" type="text" placeholder="İl veya plaka ara..." class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs placeholder:text-slate-500 w-44" />
                <select id="enTableFilterSelect" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs">
                  <option value="all">Tüm İller (81)</option>
                  <option value="open">Sandık Açılanlar</option>
                  <option value="done">%100 Açılanlar</option>
                  <option id="enTableFilterFlippedOpt" value="flipped">El Değiştirenler</option>
                </select>
              </div>
            </div>
            <div class="overflow-x-auto max-h-[320px] overflow-y-auto custom-scroll">
              <table class="w-full text-[11.5px] text-left border-collapse tabular-nums">
                <thead id="enTableHead" class="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-[#111827]"></thead>
                <tbody id="enTableBody" class="divide-y divide-slate-800/70"></tbody>
              </table>
            </div>
          </div>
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
      if (enState.mode !== 'presidential') enState.setupCbRound = 1;
      renderElectionNightView();
    });
  });

  document.querySelectorAll('.en-setup-round-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = Number(btn.getAttribute('data-en-setup-round')) === 2 ? 2 : 1;
      enState.setupCbRound = r;
      if (r === 2) enState.mode = 'presidential';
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

  document.getElementById('enSetupBiasResetBtn')?.addEventListener('click', () => {
    enState.mvBiasById = {};
    renderSetupSectionOnly();
  });

  const biasContentEl = document.getElementById('enSetupBiasContent');
  biasContentEl?.addEventListener('click', (e) => {
    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-en-bias-id]') : null;
    if (!btn) return;
    const id = btn.getAttribute('data-en-bias-id');
    const action = btn.getAttribute('data-en-bias-action');
    if (!id) return;
    const cur = Number(enState.mvBiasById[id]) || 0;
    let next = cur;
    if (action === 'reset') next = 0;
    else if (action === 'dec') next = Math.max(-100, Math.round(cur - 5));
    else if (action === 'inc') next = Math.min(100, Math.round(cur + 5));
    if (next === 0) delete enState.mvBiasById[id];
    else enState.mvBiasById[id] = next;
    renderSetupSectionOnly();
  });
  biasContentEl?.addEventListener('input', (e) => {
    const target = e.target;
    if (!target || !target.matches) return;
    if (target.matches('input[data-en-bias-range]')) {
      const id = target.getAttribute('data-en-bias-id');
      if (!id) return;
      const val = Math.max(-100, Math.min(100, Math.round(Number(target.value) || 0)));
      if (val === 0) delete enState.mvBiasById[id];
      else enState.mvBiasById[id] = val;
      renderSetupSectionOnly();
    } else if (target.matches('input[data-en-bias-num]')) {
      const id = target.getAttribute('data-en-bias-id');
      if (!id) return;
      const raw = String(target.value || '').trim();
      if (raw === '' || raw === '-' || raw === '+') return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const val = Math.max(-100, Math.min(100, Math.round(parsed)));
      if (val === 0) delete enState.mvBiasById[id];
      else enState.mvBiasById[id] = val;
      renderSetupSectionOnly();
    }
  });
  biasContentEl?.addEventListener('blur', (e) => {
    const target = e.target;
    if (!target || !target.matches || !target.matches('input[data-en-bias-num]')) return;
    const id = target.getAttribute('data-en-bias-id');
    if (!id) return;
    const val = Math.max(-100, Math.min(100, Math.round(Number(target.value) || 0)));
    if (val === 0) delete enState.mvBiasById[id];
    else enState.mvBiasById[id] = val;
    target.value = String(enState.mvBiasById[id] || 0);
    renderSetupSectionOnly();
  }, true);

  document.getElementById('enStartBroadcastBtn')?.addEventListener('click', () => {
    const startRound = enState.mode === 'presidential' && enState.setupCbRound === 2 ? 2 : 1;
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
    seekElectionNightFrame(Number(e.target.value));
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
        tipEl.textContent = `${clk} · %${enFmtPct(openP, 1)} Sandık · ${durTxt}`;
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
      enState.mapLevel = btn.getAttribute('data-en-map-level');
      if (enState.mapLevel === 'district') {
        enState.zoomedProvinceId = null;
        for (const kind of ['mv', 'cb']) {
          const rt = enMapRuntimes[kind];
          if (rt.initialized && rt.svg && rt.zoomBehavior) rt.svg.call(rt.zoomBehavior.transform, d3.zoomIdentity);
        }
      }
      renderElectionNightFrame();
    });
  });

  document.getElementById('enExitZoomBtn')?.addEventListener('click', () => enResetMapZoom(true));
  document.getElementById('enShowLabelsToggle')?.addEventListener('change', (e) => { enState.showLabels = e.target.checked; renderElectionNightFrame(); });
  document.getElementById('enShowDistLabelsToggle')?.addEventListener('change', (e) => { enState.showDistrictLabels = e.target.checked; renderElectionNightFrame(); });
  document.getElementById('enShowDotsToggle')?.addEventListener('change', (e) => { enState.showSeatDots = e.target.checked; renderElectionNightFrame(); });

  document.querySelectorAll('.en-mv-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.mvMapMode = btn.getAttribute('data-en-mv-mode');
      if (enState.mvMapMode === 'alliance') enState.boardTab = 'alliance';
      else if (enState.mvMapMode === 'winner' || enState.mvMapMode === 'party') enState.boardTab = 'party';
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

  document.querySelectorAll('.en-cb-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      enState.cbMapMode = btn.getAttribute('data-en-cb-mode');
      renderElectionNightFrame();
    });
  });
  document.getElementById('enCbCandSelect')?.addEventListener('change', (e) => {
    enState.cbMapCandId = e.target.value;
    renderElectionNightFrame();
  });

  document.getElementById('enMvZoomInBtn')?.addEventListener('click', () => enZoomMapBy('mv', 1.4));
  document.getElementById('enMvZoomOutBtn')?.addEventListener('click', () => enZoomMapBy('mv', 1 / 1.4));
  document.getElementById('enMvZoomResetBtn')?.addEventListener('click', () => enResetMapZoom(true));
  document.getElementById('enCbZoomInBtn')?.addEventListener('click', () => enZoomMapBy('cb', 1.4));
  document.getElementById('enCbZoomOutBtn')?.addEventListener('click', () => enZoomMapBy('cb', 1 / 1.4));
  document.getElementById('enCbZoomResetBtn')?.addEventListener('click', () => enResetMapZoom(true));

  document.getElementById('enTableSearchInput')?.addEventListener('input', (e) => {
    enState.tableSearch = e.target.value || '';
    renderElectionNightTableOnly();
  });
  document.getElementById('enTableFilterSelect')?.addEventListener('change', (e) => {
    enState.tableFilter = e.target.value || 'all';
    renderElectionNightTableOnly();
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
      prebuiltSource: { sim: bc.sim, presSim: bc.presSim },
    });
  });

  // Durdurulmuş yayında simülasyon değişikliği kararı
  document.getElementById('enRestartWithNewBtn')?.addEventListener('click', () => {
    const useSeatSys = state.seatSystem || enState.seatSystem || 'dhondt';
    const restartRound = enState.mode === 'presidential' && enState.setupCbRound === 2 ? 2 : 1;
    startNewElectionNightBroadcast({
      mode: enState.mode,
      seatSystem: useSeatSys,
      durationSec: enState.durationSec,
      activeRound: restartRound,
    });
  });
  document.getElementById('enKeepExistingBtn')?.addEventListener('click', () => {
    enState.dismissedChangeSig = enGetSourceSignature();
    document.getElementById('enChangePrompt')?.classList.add('hidden');
  });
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
  if (enState.mode !== 'presidential' || candCount < 2) {
    enState.setupCbRound = 1;
  }
  document.querySelectorAll('.en-setup-round-btn').forEach((btn) => {
    const r = Number(btn.getAttribute('data-en-setup-round')) === 2 ? 2 : 1;
    const disabled = r === 2 && candCount < 2;
    btn.disabled = disabled;
    const active = (enState.mode === 'presidential' ? enState.setupCbRound : 1) === r;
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

  renderSetupBiasPanel();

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
      const roundLbl = enState.mode === 'presidential' && enState.setupCbRound === 2 ? '2. Tur (İlk 2 Aday)' : '1. Tur';
      lines.push(`<div>• CB Adayı: <strong class="text-white">${cbCount}</strong> · Tur: <strong class="text-white">${roundLbl}</strong></div>`);
    }
    const modeDetail = enState.updateMode === 'continuous'
      ? 'Sürekli'
      : `Parçalı (${isStepPct ? `Her %${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)}` : `Her ${enFmtPct(activeStepVal, activeStepVal % 1 ? 1 : 0)} sn`})`;
    lines.push(`<div>• Yayın Saati: <strong class="text-white">${startStr} → ${endStr}</strong> (${clockSpanLbl})</div>`);
    lines.push(`<div>• Süre: <strong class="text-white">${enFormatDuration(enState.durationSec)}</strong> · Mod: <strong class="text-white">${modeDetail}</strong></div>`);

    const biasTags = [];
    const activePartiesList = typeof getActiveParties === 'function' ? getActiveParties() : PARTIES;
    for (const p of activePartiesList) {
      const v = Math.round(Number(enState.mvBiasById[p.id]) || 0);
      if (v !== 0) biasTags.push(`${p.short} (${v > 0 ? '+' : ''}${v})`);
    }
    if (biasTags.length > 0) {
      lines.push(`<div>• Başlangıç Önceliği (Meclis Bazlı): <strong class="text-sky-300">${enEscapeHtml(biasTags.join(', '))}</strong></div>`);
    }
    summaryEl.innerHTML = lines.join('');
  }
}

function enApplyBiasCardVisual(cardEl, val) {
  if (!cardEl) return;
  const n = Math.max(-100, Math.min(100, Math.round(Number(val) || 0)));
  const isAdv = n > 0;
  const isDis = n < 0;
  cardEl.className = `rounded-xl p-2.5 border transition space-y-2 ${
    isAdv
      ? 'bg-emerald-950/30 border-emerald-500/50'
      : isDis
        ? 'bg-rose-950/30 border-rose-500/50'
        : 'bg-slate-900/75 border-slate-800'
  }`;
  const badgeBtn = cardEl.querySelector('[data-en-bias-badge]');
  if (badgeBtn) {
    badgeBtn.textContent = isAdv ? 'Avantajlı' : isDis ? 'Dezavantajlı' : 'Nötr';
    badgeBtn.className = `px-1.5 py-0.5 rounded text-[10px] font-extrabold border transition ${
      isAdv
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30 cursor-pointer'
        : isDis
          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30 cursor-pointer'
          : 'bg-slate-800 text-slate-400 border-slate-700 cursor-default'
    }`;
  }
  const numEl = cardEl.querySelector('input[data-en-bias-num]');
  if (numEl) {
    if (typeof document === 'undefined' || document.activeElement !== numEl) {
      numEl.value = String(n);
    }
    numEl.className = `w-12 px-1 py-0.5 rounded text-[11px] font-extrabold text-center tabular-nums bg-slate-950 border focus:outline-none ${
      isAdv
        ? 'border-emerald-500/50 text-emerald-300'
        : isDis
          ? 'border-rose-500/50 text-rose-300'
          : 'border-slate-700 text-slate-300'
    }`;
  }
  const rangeEl = cardEl.querySelector('input[data-en-bias-range]');
  if (rangeEl) {
    if (typeof document === 'undefined' || document.activeElement !== rangeEl) {
      rangeEl.value = String(n);
    }
    rangeEl.style.accentColor = isAdv ? '#10b981' : isDis ? '#f43f5e' : '#64748b';
  }
}

function renderSetupBiasPanel() {
  const contentEl = document.getElementById('enSetupBiasContent');
  const badgeEl = document.getElementById('enSetupBiasBadge');
  const resetBtn = document.getElementById('enSetupBiasResetBtn');
  if (!contentEl) return;

  const parties = (typeof getActiveParties === 'function' ? getActiveParties() : PARTIES).filter((p) => p.id !== 'diger');
  const nextSig = `mv:${parties.map((p) => p.id).join(',')}`;

  if (contentEl.getAttribute('data-bias-sig') !== nextSig) {
    contentEl.setAttribute('data-bias-sig', nextSig);
    const buildCard = (item) => {
      const color = item.color || '#94a3b8';
      return `
        <div data-en-bias-card="${enEscapeHtml(item.id)}" class="rounded-xl p-2.5 border bg-slate-900/75 border-slate-800 transition space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <span class="flex items-center gap-1.5 min-w-0 text-xs font-extrabold text-white">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${color}"></span>
              <span class="truncate">${enEscapeHtml(item.short)}</span>
            </span>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" data-en-bias-badge="1" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="reset" title="Sıfırlamak için tıklayın" class="px-1.5 py-0.5 rounded text-[10px] font-extrabold border bg-slate-800 text-slate-400 border-slate-700">
                Nötr
              </button>
              <input type="number" data-en-bias-num="1" data-en-bias-id="${enEscapeHtml(item.id)}" min="-100" max="100" step="1" value="0" class="w-12 px-1 py-0.5 rounded text-[11px] font-extrabold text-center tabular-nums bg-slate-950 border border-slate-700 text-slate-300 focus:outline-none" aria-label="${enEscapeHtml(item.short)} katsayı değeri" />
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="dec" title="-5 azalt" class="w-6 h-6 rounded-md bg-slate-800 hover:bg-rose-600/30 border border-slate-700 hover:border-rose-500/60 text-xs font-extrabold text-slate-200 transition shrink-0" aria-label="Katsayı 5 azalt">−</button>
            <input type="range" data-en-bias-range="1" data-en-bias-id="${enEscapeHtml(item.id)}" min="-100" max="100" step="1" value="0" class="w-full h-1.5 cursor-pointer bg-slate-800 rounded-lg" aria-label="${enEscapeHtml(item.short)} başlangıç katsayısı" />
            <button type="button" data-en-bias-id="${enEscapeHtml(item.id)}" data-en-bias-action="inc" title="+5 artır" class="w-6 h-6 rounded-md bg-slate-800 hover:bg-emerald-600/30 border border-slate-700 hover:border-emerald-500/60 text-xs font-extrabold text-slate-200 transition shrink-0" aria-label="Katsayı 5 artır">+</button>
          </div>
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

  let advCount = 0;
  let disCount = 0;
  for (const p of parties) {
    const v = Math.max(-100, Math.min(100, Math.round(Number(enState.mvBiasById[p.id]) || 0)));
    if (v > 0) advCount++;
    else if (v < 0) disCount++;
    enApplyBiasCardVisual(cardByKey.get(p.id), v);
  }

  const totalActive = advCount + disCount;
  if (resetBtn) resetBtn.disabled = totalActive === 0;
  if (badgeEl) {
    if (totalActive === 0) {
      badgeEl.textContent = 'Nötr (Dengeli Akış)';
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700';
    } else {
      const parts = [];
      if (advCount > 0) parts.push(`${advCount} Avantajlı`);
      if (disCount > 0) parts.push(`${disCount} Dezavantajlı`);
      badgeEl.textContent = parts.join(' · ');
      badgeEl.className = 'text-[10.5px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40';
    }
  }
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

function renderElectionNightClockAndTimeline(bc) {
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
}

function renderElectionNightFrame() {
  const bc = enState.broadcast;
  if (!bc) return;
  const isCont = enState.updateMode === 'continuous';
  const dataU = isCont ? enState.continuousPos : enState.dataPos;
  const frame = evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;

  // Üst başlık & durum etiketi
  const finished = enState.continuousPos >= 1 - 1e-6;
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
  const biasSuffix = bc.biasMeta && bc.biasMeta.activeCount > 0
    ? ` · İlçe Önceliği Aktif (${bc.biasMeta.activeCount})`
    : '';
  document.getElementById('enBroadcastTitle').textContent = modeLabel;
  document.getElementById('enBroadcastSub').textContent = `${bc.hasMv ? `${sysLabel} · ` : ''}${frame.openDistrictsCount}/973 İlçe · ${frame.openProvincesCount}/81 İl Veri Girişi${biasSuffix}`;

  document.getElementById('enNationalOpenPct').textContent = `%${enFmtPct(frame.overallOpenPct, 1)}`;
  const mvWrap = document.getElementById('enCountedMvWrap');
  if (mvWrap) mvWrap.classList.toggle('hidden', !bc.hasMv);
  if (bc.hasMv && frame.mv) {
    document.getElementById('enCountedMvText').textContent = `${frame.mv.countedMvTotal} / 600`;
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

  renderElectionNightClockAndTimeline(bc);

  // CB 2. Tur geçiş bandı
  const runoffBanner = document.getElementById('enRunoffActionBanner');
  if (runoffBanner) {
    const showRunoffPrompt = bc.hasCb && finished && (bc.cbIsRunoff || bc.presCanRunoff);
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
    renderEnMvScoreboard(bc, frame.mv);
  } else {
    const pb = document.getElementById('enMvParliamentBar');
    const sg = document.getElementById('enMvScoreGrid');
    if (pb) pb.innerHTML = '';
    if (sg) sg.innerHTML = '';
  }

  if (bc.hasCb && frame.cb) {
    renderEnCbScoreboard(bc, frame.cb);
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
  document.getElementById('enExitZoomBtn')?.classList.toggle('hidden', !enState.zoomedProvinceId || enState.mapLevel === 'district');
  document.getElementById('enShowDotsWrap')?.classList.toggle('hidden', !bc.hasMv || enState.mapLevel === 'district');

  if (bc.hasMv) {
    document.querySelectorAll('.en-mv-mode-btn').forEach((btn) => {
      const active = btn.getAttribute('data-en-mv-mode') === enState.mvMapMode;
      btn.className = `en-mv-mode-btn px-2 py-0.5 rounded font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
    });
    const pSel = document.getElementById('enMvPartySelect');
    if (pSel) {
      pSel.classList.toggle('hidden', enState.mvMapMode !== 'party');
      if (enState.mvMapMode === 'party') {
        pSel.innerHTML = bc.simParties.map((p) => `<option value="${p.id}" ${p.id === enState.mvMapPartyId ? 'selected' : ''}>${enEscapeHtml(p.short)}</option>`).join('');
      }
    }
    const aSel = document.getElementById('enMvAllianceSelect');
    if (aSel) {
      aSel.classList.toggle('hidden', enState.mvMapMode !== 'alliance');
      if (enState.mvMapMode === 'alliance' && frame.mv) {
        const opts = [`<option value="all" ${enState.mvMapAllianceFocusId === 'all' ? 'selected' : ''}>Kazanan İttifak / Blok</option>`]
          .concat(frame.mv.allianceBoard.map((b) => `<option value="${b.id}" ${b.id === enState.mvMapAllianceFocusId ? 'selected' : ''}>${enEscapeHtml(b.name)}</option>`));
        aSel.innerHTML = opts.join('');
      }
    }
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
        cSel.innerHTML = bc.cbCandidates.map((c) => `<option value="${c.id}" ${c.id === enState.cbMapCandId ? 'selected' : ''}>${enEscapeHtml(c.name)}</option>`).join('');
      }
    }
    enPaintMap('cb', frame);
  }

  const flippedOpt = document.getElementById('enTableFilterFlippedOpt');
  if (flippedOpt) flippedOpt.classList.toggle('hidden', !bc.hasMv);
  if (!bc.hasMv && enState.tableFilter === 'flipped') {
    enState.tableFilter = 'all';
    const sel = document.getElementById('enTableFilterSelect');
    if (sel) sel.value = 'all';
  }

  renderEnTimeSeriesChart(bc, frame);
  renderEnInspectorPanel(bc, frame);
  renderEnHighlights(bc, frame);
  renderElectionNightTableOnly(frame);
}

function renderEnMvScoreboard(bc, mv) {
  document.querySelectorAll('.en-board-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-en-board-tab') === enState.boardTab;
    btn.className = `en-board-tab-btn px-2.5 py-1 rounded-md font-bold transition ${active ? 'bg-rose-600 text-white' : 'text-slate-300 hover:text-white'}`;
  });
  const thrText = bc.thresholdEnabled
    ? (mv.thresholdIgnored ? 'Baraj geçersiz (tüm partiler açık)' : `Baraj: %${enFmtPct(bc.thresholdPct, 1)}`)
    : 'Barajsız';
  document.getElementById('enMvThresholdNote').textContent = `${thrText} · %${enFmtPct(mv.nationalOpenPct, 1)} sandık`;

  const items = enState.boardTab === 'alliance'
    ? mv.allianceBoard.map((b) => ({ id: b.id, name: b.short || b.name, color: b.color, pct: b.pct, seats: b.seats, passed: b.passed }))
    : mv.partyBoard.map((x) => ({ id: x.id, name: x.party.short, color: x.party.color, pct: x.pct, seats: x.seats, passed: x.eligible }));

  const barEl = document.getElementById('enMvParliamentBar');
  if (barEl) {
    barEl.innerHTML = items.filter((it) => it.seats > 0).map((it) => {
      const w = (it.seats / 600) * 100;
      return `<div style="width:${w.toFixed(2)}%;background:${it.color}" title="${enEscapeHtml(it.name)}: ${it.seats} MV" class="h-full transition-all duration-200"></div>`;
    }).join('') || '<div class="w-full h-full flex items-center justify-center text-[10px] text-slate-400">İlk sandıkların açılması bekleniyor...</div>';
  }

  const gridEl = document.getElementById('enMvScoreGrid');
  if (gridEl) {
    gridEl.innerHTML = items.slice(0, 12).map((it) => `
      <div class="rounded-lg bg-slate-900/90 border border-slate-800 p-2 flex flex-col justify-between gap-1">
        <div class="flex items-center justify-between gap-1">
          <span class="flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${it.color}"></span>
            <span class="text-xs font-extrabold text-white truncate">${enEscapeHtml(it.name)}</span>
          </span>
          <span class="text-xs font-black text-amber-300">${it.seats} MV</span>
        </div>
        <div class="flex items-baseline justify-between">
          <span class="text-sm font-black text-white">%${enFmtPct(it.pct, 2)}</span>
          <span class="text-[9.5px] ${it.passed ? 'text-emerald-400' : 'text-slate-500'}">${it.id === 'diger' ? 'Havuz' : it.passed ? 'Baraj Üstü' : 'Baraj Altı'}</span>
        </div>
        <div class="w-full h-1 rounded bg-slate-800 overflow-hidden">
          <div style="width:${Math.min(100, it.pct).toFixed(1)}%;background:${it.color}" class="h-full"></div>
        </div>
      </div>
    `).join('');
  }
}

function renderEnCbScoreboard(bc, cb) {
  document.getElementById('enCbScoreTitle').textContent = bc.cbIsRunoff ? 'Cumhurbaşkanlığı 2. Tur Canlı Sonuçlar' : 'Cumhurbaşkanlığı 1. Tur Canlı Sonuçlar';
  const top = cb.leader;
  const statusEl = document.getElementById('enCbScoreStatus');
  if (statusEl) {
    if (!top || cb.nationalOpenPct <= 1e-6) statusEl.textContent = 'Sandık bekleniyor';
    else if (top.val > 50) statusEl.textContent = `${top.cand.name} %50+1 üstünde (%${enFmtPct(top.val, 2)})`;
    else statusEl.textContent = `2. Tur sınırında · %${enFmtPct(cb.nationalOpenPct, 1)} sandık`;
  }

  const barEl = document.getElementById('enCbVoteBar');
  if (barEl) {
    barEl.innerHTML = cb.nationalRanked.map((it) =>
      `<div style="width:${Math.max(0, it.val).toFixed(2)}%;background:${it.cand.color}" title="${enEscapeHtml(it.cand.name)}: %${enFmtPct(it.val, 2)}" class="h-full"></div>`
    ).join('');
  }

  const gridEl = document.getElementById('enCbScoreGrid');
  if (gridEl) {
    gridEl.innerHTML = cb.nationalRanked.map((it, idx) => `
      <div class="rounded-lg bg-slate-900/90 border border-slate-800 p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-1.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${it.cand.color}"></span>
            <span class="text-xs font-extrabold text-white truncate">${idx + 1}. ${enEscapeHtml(it.cand.name)}</span>
          </span>
          <span class="text-base font-black text-white">%${enFmtPct(it.val, 2)}</span>
        </div>
        <div class="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
          <div style="width:${Math.min(100, it.val).toFixed(1)}%;background:${it.cand.color}" class="h-full"></div>
        </div>
      </div>
    `).join('');
  }
}

function renderEnInspectorPanel(bc, frame) {
  const panel = document.getElementById('enInspectorPanel');
  if (!panel) return;
  const pid = Number(enState.selectedProvinceId) || 34;
  const prov = PROVINCE_MAP[pid] || PROVINCES[0];
  const regs = typeof getProvinceElectoralRegions === 'function' ? getProvinceElectoralRegions(pid) : null;
  const regObj = bc.hasMv && enState.selectedRegionId && regs ? regs.find((r) => r.id === enState.selectedRegionId) : null;
  const dIdx = enState.selectedDistrictId ? bc.distIndexById[enState.selectedDistrictId] : undefined;
  const distMeta = dIdx !== undefined && bc.districts[dIdx].provId === pid ? bc.districts[dIdx] : null;

  let scopeTitle = `${prov.plate} ${prov.name}`;
  let scopeSub = bc.hasMv ? `${prov.mv} MV` : 'Cumhurbaşkanlığı';
  let openPct = 0;
  let openVotes = 0;

  let mvRows = [];
  let cbRows = [];

  if (distMeta) {
    scopeTitle = `${distMeta.name} (${prov.name})`;
    if (bc.hasMv && frame.mv) {
      const r = frame.mv.distResults[dIdx];
      openPct = (r?.openFrac || 0) * 100;
      openVotes = r?.openedVotes || 0;
      mvRows = (r?.ranked || []).filter((x) => !bc.njlPartnerMap[x.id]).map((x) => ({
        name: bc.partyById[x.id]?.short || x.id,
        color: bc.partyById[x.id]?.color || '#94a3b8',
        base: x.base,
        val: x.val,
        seats: null,
      }));
    }
    if (bc.hasCb && frame.cb) {
      const r = frame.cb.distResults[dIdx];
      if (!bc.hasMv) { openPct = (r?.openFrac || 0) * 100; openVotes = r?.openedVotes || 0; }
      cbRows = (r?.ranked || []).map((x) => ({
        name: x.cand?.name || x.id,
        color: x.cand?.color || '#94a3b8',
        val: x.val,
      }));
    }
    scopeSub = `İlçe · ${enFmtInt(openVotes)} açılan oy`;
  } else if (regObj && bc.hasMv && frame.mv?.unitResults[regObj.id]) {
    const ur = frame.mv.unitResults[regObj.id];
    scopeTitle = `${prov.name} · ${regObj.regionNo}. Seçim Bölgesi`;
    openPct = ur.openPct || 0;
    openVotes = ur.votes || 0;
    scopeSub = `${ur.mv} MV · ${enFmtInt(openVotes)} açılan oy`;
    mvRows = bc.parties
      .filter((p) => !bc.njlPartnerMap[p.id])
      .map((p) => ({
        name: p.short,
        color: p.color,
        base: null,
        val: ur.simVotes[p.id] || 0,
        seats: ur.seats[p.id] || 0,
      }))
      .sort((a, b) => b.val - a.val);
  } else {
    if (bc.hasMv && frame.mv) {
      const pr = frame.mv.provinceResults[pid];
      openPct = pr?.openPct || 0;
      openVotes = pr?.openedVotes || 0;
      mvRows = (pr?.ranked || []).filter((x) => !bc.njlPartnerMap[x.id]).map((x) => ({
        name: bc.partyById[x.id]?.short || x.id,
        color: bc.partyById[x.id]?.color || '#94a3b8',
        base: x.base,
        val: x.val,
        seats: x.seats,
      }));
    }
    if (bc.hasCb && frame.cb) {
      const pr = frame.cb.provinceResults[pid];
      if (!bc.hasMv) { openPct = pr?.openPct || 0; openVotes = pr?.openedVotes || 0; }
      cbRows = (pr?.ranked || []).map((x) => ({
        name: x.cand?.name || x.id,
        color: x.cand?.color || '#94a3b8',
        val: x.val,
      }));
    }
    scopeSub = `${bc.hasMv ? `${prov.mv} MV · ` : ''}${enFmtInt(openVotes)} açılan oy`;
  }

  const regBtnsHtml = bc.hasMv && regs && regs.length > 1
    ? `<div class="flex flex-wrap gap-1 pt-1">
        <button type="button" data-en-reg="" class="en-reg-btn px-2 py-0.5 rounded text-[10.5px] font-bold border ${!regObj ? 'bg-rose-600 border-rose-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'}">İl Geneli</button>
        ${regs.map((rg) => `<button type="button" data-en-reg="${rg.id}" class="en-reg-btn px-2 py-0.5 rounded text-[10.5px] font-bold border ${enState.selectedRegionId === rg.id ? 'bg-rose-600 border-rose-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'}">${rg.regionNo}. Bölge (${rg.mv} MV)</button>`).join('')}
      </div>`
    : '';

  const mvTableHtml = mvRows.length > 0 ? `
    <div class="space-y-1">
      <div class="text-[10.5px] font-extrabold text-slate-300 uppercase tracking-wide">🏛️ TBMM Dağılımı</div>
      <table class="w-full text-[11px] tabular-nums border-collapse">
        <thead>
          <tr class="text-[9.5px] text-slate-400 border-b border-slate-800 uppercase">
            <th class="py-1 text-left">Parti</th>
            ${mvRows[0].base !== null ? '<th class="py-1 text-right">2023</th>' : ''}
            <th class="py-1 text-right">Oy</th>
            ${mvRows[0].seats !== null ? '<th class="py-1 text-right">MV</th>' : ''}
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800/70">
          ${mvRows.slice(0, 10).map((r) => `
            <tr>
              <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
              ${r.base !== null ? `<td class="py-1 text-right text-slate-400">%${enFmtPct(r.base, 1)}</td>` : ''}
              <td class="py-1 text-right font-extrabold text-white">%${enFmtPct(r.val, 2)}</td>
              ${r.seats !== null ? `<td class="py-1 text-right font-black text-amber-300">${r.seats > 0 ? r.seats : '—'}</td>` : ''}
            </tr>
          `).join('')}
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
        <tbody class="divide-y divide-slate-800/70">
          ${cbRows.map((r) => `
            <tr>
              <td class="py-1 pr-2 font-bold text-white flex items-center gap-1.5"><span class="w-2 h-2 rounded-full shrink-0" style="background:${r.color}"></span><span>${enEscapeHtml(r.name)}</span></td>
              <td class="py-1 text-right font-extrabold text-white">%${enFmtPct(r.val, 2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  panel.innerHTML = `
    <div class="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
      <div class="min-w-0">
        <div class="text-sm font-extrabold text-white truncate">${enEscapeHtml(scopeTitle)}</div>
        <div class="text-[11px] text-slate-400 tabular-nums">${enEscapeHtml(scopeSub)}</div>
      </div>
      ${distMeta ? '<button type="button" id="enInspectorBackProvBtn" class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10.5px] font-bold text-slate-200 border border-slate-700 shrink-0">← İl Geneli</button>' : ''}
    </div>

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
    ${openPct <= 1e-5
      ? '<div class="text-xs text-slate-400 py-4 text-center">Bu bölgede henüz açılan sandık yok.</div>'
      : `<div class="grid grid-cols-1 ${bc.hasMv && bc.hasCb ? 'md:grid-cols-2' : ''} gap-3">${mvTableHtml}${cbTableHtml}</div>`
    }
  `;

  panel.querySelector('#enInspectorBackProvBtn')?.addEventListener('click', () => {
    enState.selectedDistrictId = null;
    renderElectionNightFrame();
  });
  panel.querySelectorAll('.en-reg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rid = btn.getAttribute('data-en-reg');
      enState.selectedDistrictId = null;
      enState.selectedRegionId = rid || null;
      renderElectionNightFrame();
    });
  });
}

function renderEnHighlights(bc, frame) {
  const listEl = document.getElementById('enHighlightsList');
  if (!listEl) return;
  const visible = (bc.milestones || []).filter((m) => m.frameIdx <= frame.frameIdx).reverse();
  if (visible.length === 0) {
    listEl.innerHTML = '<div class="text-slate-400 py-3">İlk sandıkların açılması bekleniyor...</div>';
    return;
  }
  listEl.innerHTML = visible.map((m) => {
    const mClock = bc.totalFrames > 0 ? enFormatClock(m.frameIdx / bc.totalFrames) : m.clock;
    return `
      <div data-en-mprov="${m.provId || ''}" class="p-2 rounded-lg bg-slate-900/90 border border-slate-800 ${m.provId ? 'cursor-pointer hover:border-slate-600' : ''} flex items-start gap-2">
        <span class="font-mono text-[10.5px] font-bold text-rose-400 shrink-0">${enEscapeHtml(mClock)}</span>
        <span class="text-slate-200 leading-snug">${enEscapeHtml(m.text)}</span>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-en-mprov]').forEach((el) => {
    const pid = Number(el.getAttribute('data-en-mprov'));
    if (!pid) return;
    el.addEventListener('click', () => enSelectProvince(pid, true));
  });
}

function renderElectionNightTableOnly(frameInput = null) {
  const bc = enState.broadcast;
  if (!bc) return;
  const dataU = enState.updateMode === 'continuous' ? enState.continuousPos : enState.dataPos;
  const frame = frameInput || evaluateBroadcastFrame(bc, enState.frameIdx, dataU);
  if (!frame) return;
  const headEl = document.getElementById('enTableHead');
  const bodyEl = document.getElementById('enTableBody');
  if (!headEl || !bodyEl) return;

  const isMv = bc.hasMv && frame.mv;
  const data = isMv ? frame.mv : frame.cb;
  if (!data) return;

  headEl.innerHTML = `
    <tr>
      <th class="py-1.5 px-2">İl</th>
      <th class="py-1.5 px-2 text-right">Sandık</th>
      <th class="py-1.5 px-2">1. ${isMv ? 'Parti' : 'Aday'}</th>
      <th class="py-1.5 px-2 text-right">1. Oy</th>
      <th class="py-1.5 px-2">2. ${isMv ? 'Parti' : 'Aday'}</th>
      <th class="py-1.5 px-2 text-right">2. Oy</th>
      ${isMv ? '<th class="py-1.5 px-2 text-right">MV</th>' : ''}
    </tr>
  `;

  const q = typeof normalizeTrName === 'function' ? normalizeTrName(enState.tableSearch) : enState.tableSearch.toLowerCase();
  const rows = [];
  for (const prov of PROVINCES) {
    const r = data.provinceResults[prov.id];
    if (!r) continue;
    if (enState.tableFilter === 'open' && r.openedVotes <= 1e-9) continue;
    if (enState.tableFilter === 'done' && r.openPct < 99.9) continue;
    if (enState.tableFilter === 'flipped' && (!isMv || !r.flipped)) continue;
    if (q) {
      const hay = typeof normalizeTrName === 'function' ? normalizeTrName(`${prov.plate} ${prov.name}`) : `${prov.plate} ${prov.name}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const r0 = r.ranked?.[0];
    const r1 = r.ranked?.[1];
    const isOpened = r.openedVotes > 1e-9;
    const w0Name = !isOpened ? '—' : isMv ? (bc.partyById[r0?.id]?.short || '—') : (r0?.cand?.name || '—');
    const w0Col = !isOpened ? '#475569' : isMv ? (bc.partyById[r0?.id]?.color || '#94a3b8') : (r0?.cand?.color || '#94a3b8');
    const w1Name = !isOpened ? '—' : isMv ? (bc.partyById[r1?.id]?.short || '—') : (r1?.cand?.name || '—');
    const seatSummary = isMv && isOpened
      ? Object.entries(r.seats).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([pid, v]) => `${bc.partyById[pid]?.short || pid}:${v}`).join(' ')
      : '—';

    rows.push(`
      <tr data-en-tprov="${prov.id}" class="cursor-pointer hover:bg-slate-800/60 ${prov.id === enState.selectedProvinceId ? 'bg-slate-800/80' : ''}">
        <td class="py-1.5 px-2 font-bold text-white whitespace-nowrap">${prov.plate} ${enEscapeHtml(prov.name)}</td>
        <td class="py-1.5 px-2 text-right font-semibold ${r.openPct >= 99.9 ? 'text-emerald-400' : r.openPct > 0 ? 'text-sky-300' : 'text-slate-500'}">%${enFmtPct(r.openPct, 1)}</td>
        <td class="py-1.5 px-2 font-bold text-white"><span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full" style="background:${w0Col}"></span>${enEscapeHtml(w0Name)}</span></td>
        <td class="py-1.5 px-2 text-right font-extrabold text-white">${isOpened ? `%${enFmtPct(r0?.val || 0, 2)}` : '—'}</td>
        <td class="py-1.5 px-2 text-slate-300">${enEscapeHtml(w1Name)}</td>
        <td class="py-1.5 px-2 text-right text-slate-300">${isOpened ? `%${enFmtPct(r1?.val || 0, 2)}` : '—'}</td>
        ${isMv ? `<td class="py-1.5 px-2 text-right text-[10.5px] text-amber-300 font-bold">${enEscapeHtml(seatSummary)}</td>` : ''}
      </tr>
    `);
  }

  bodyEl.innerHTML = rows.join('') || '<tr><td colspan="7" class="py-4 text-center text-slate-400">Eşleşen il bulunamadı.</td></tr>';
  bodyEl.querySelectorAll('[data-en-tprov]').forEach((tr) => {
    tr.addEventListener('click', () => enSelectProvince(Number(tr.getAttribute('data-en-tprov')), true));
  });
}

/* ---------- Canlı Recharts Zaman Serisi Grafiği ---------- */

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
  const useAlliance = race === 'mv' && scope === 'national' && enState.boardTab === 'alliance';
  const seriesModeKey = race === 'cb' ? 'cb' : (useAlliance ? 'mv_alliance' : 'mv_party');
  return { race, scope, metric, useAlliance, seriesModeKey, pid: resolvedPid, provMeta, dIdx: resolvedDistIdx, distId: resolvedDistId };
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
    const board = currentFrame?.mv?.allianceBoard || [];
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
    rankedIds = currentFrame?.mv?.provinceResults?.[pid]?.ranked?.map((x) => x.id);
  } else {
    rankedIds = currentFrame?.mv?.partyBoard?.map((x) => x.id);
  }
  const orderedParties = [];
  const seen = new Set();
  for (const id of (rankedIds || [])) {
    if (bc.njlPartnerMap[id] || seen.has(id)) continue;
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
  const { race, scope, metric, useAlliance, seriesModeKey, pid, provMeta, dIdx } = ctx;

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

  const T = Math.max(1, bc.totalFrames);
  const sampleStep = Math.max(2, Math.floor(T / 36));
  const curU = Math.max(0, Math.min(1, Number(currentFrame.uTime) || 0));
  const maxSampleF = Math.min(T, Math.floor(curU * T + 1e-6));

  const sampleFrames = [];
  const f0 = evaluateBroadcastFrame(bc, 0);
  if (f0) sampleFrames.push(f0);
  for (let f = sampleStep; f <= maxSampleF; f += sampleStep) {
    const fr = evaluateBroadcastFrame(bc, f);
    if (fr) sampleFrames.push(fr);
  }
  const lastFr = sampleFrames[sampleFrames.length - 1];
  if (!lastFr || Math.abs((lastFr.uTime || 0) - curU) > 1e-4) {
    sampleFrames.push(currentFrame);
  }

  const readPointValues = (fr) => {
    let openPct = 0;
    let openedVotes = 0;
    const vals = {};
    if (race === 'cb' && fr.cb) {
      if (scope === 'district' && dIdx !== null) {
        const dr = fr.cb.distResults[dIdx];
        openPct = (dr?.openFrac || 0) * 100;
        openedVotes = dr?.openedVotes || 0;
        for (const s of series) vals[s.key] = dr?.simVotes?.[s.id] ?? 0;
      } else if (scope === 'province') {
        const pr = fr.cb.provinceResults[pid];
        openPct = pr?.openPct || 0;
        openedVotes = pr?.openedVotes || 0;
        for (const s of series) vals[s.key] = pr?.simVotes?.[s.id] ?? 0;
      } else {
        openPct = fr.cb.nationalOpenPct || 0;
        openedVotes = fr.cb.natOpenedVotes || 0;
        for (const s of series) vals[s.key] = fr.cb.natVotes?.[s.id] ?? 0;
      }
    } else if (fr.mv) {
      if (scope === 'district' && dIdx !== null) {
        const dr = fr.mv.distResults[dIdx];
        openPct = (dr?.openFrac || 0) * 100;
        openedVotes = dr?.openedVotes || 0;
        for (const s of series) vals[s.key] = dr?.simVotes?.[s.id] ?? 0;
      } else if (scope === 'province') {
        const pr = fr.mv.provinceResults[pid];
        openPct = pr?.openPct || 0;
        openedVotes = pr?.openedVotes || 0;
        for (const s of series) {
          vals[s.key] = metric === 'seats' ? (pr?.seats?.[s.id] ?? 0) : (pr?.simVotes?.[s.id] ?? 0);
        }
      } else if (useAlliance) {
        openPct = fr.mv.nationalOpenPct || 0;
        openedVotes = fr.mv.natOpenedVotes || 0;
        const byId = Object.fromEntries((fr.mv.allianceBoard || []).map((b) => [b.id, b]));
        for (const s of series) {
          const item = byId[s.id];
          vals[s.key] = metric === 'seats' ? (item?.seats ?? 0) : (item?.pct ?? 0);
        }
      } else {
        openPct = fr.mv.nationalOpenPct || 0;
        openedVotes = fr.mv.natOpenedVotes || 0;
        for (const s of series) {
          vals[s.key] = metric === 'seats' ? (fr.mv.seatsTotal?.[s.id] ?? 0) : (fr.mv.natVotes?.[s.id] ?? 0);
        }
      }
    }
    return { openPct, openedVotes, vals };
  };

  const points = sampleFrames.map((fr) => {
    const { openPct, vals } = readPointValues(fr);
    const hasVotes = openPct > 1e-5;
    const pt = {
      u: Number((fr.uTime || 0).toFixed(4)),
      clock: enFormatClock(fr.uTime || 0),
      openPct: Number(openPct.toFixed(1)),
    };
    for (const s of series) {
      if (!hasVotes) {
        pt[s.key] = null;
      } else {
        const raw = Number(vals[s.key]) || 0;
        pt[s.key] = metric === 'seats' ? Math.round(raw) : Number(raw.toFixed(2));
      }
    }
    return pt;
  });

  const nowInfo = readPointValues(currentFrame);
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
    openPctNow: nowInfo.openPct,
    openVotesNow: nowInfo.openedVotes,
  };
}

function renderEnTimeSeriesControls(bc, tsData) {
  const { ctx, scopeLabel, openPctNow, openVotesNow } = tsData;
  if (!ctx) return;

  const subEl = document.getElementById('enTsSubLabel');
  if (subEl) {
    subEl.textContent = `${scopeLabel} · %${enFmtPct(openPctNow, 1)} Sandık · ${enFmtInt(openVotesNow)} oy`;
  }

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

  const ballotToggle = document.getElementById('enTsShowBallotToggle');
  if (ballotToggle) {
    ballotToggle.checked = Boolean(enState.tsShowBallot);
  }

  const chipsWrap = document.getElementById('enTsSeriesChipsWrap');
  if (chipsWrap) {
    const allSeries = tsData.allSeries || [];
    const activeIdSet = tsData.activeIdSet || new Set();
    const hasCustomFilter = Boolean(tsData.hasCustomFilter);
    if (allSeries.length === 0) {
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
  const tsData = buildEnTimeSeriesData(bc, frame);
  renderEnTimeSeriesControls(bc, tsData);

  const host = document.getElementById('enRechartsHost');
  if (!host) return;

  const ReactObj = typeof window !== 'undefined' ? window.React : null;
  const ReactDOMObj = typeof window !== 'undefined' ? window.ReactDOM : null;
  const RechartsObj = typeof window !== 'undefined' ? window.Recharts : null;

  if (!ReactObj || !ReactDOMObj || !RechartsObj) {
    host.innerHTML = '<div class="w-full h-full flex items-center justify-center text-xs text-slate-400">Recharts grafik kütüphanesi yüklenemedi.</div>';
    return;
  }

  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!forceRender && enState.isPlaying && enState.updateMode === 'continuous' && (nowMs - enTsLastRenderMs < 110) && (frame.uTime || 0) < 1 - 1e-6) {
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

  const { points, series, ctx } = tsData;
  const metric = ctx.metric;
  const showBallot = Boolean(enState.tsShowBallot);
  const currentU = Number((frame.uTime || 0).toFixed(4));
  const h = ReactObj.createElement;

  const EnTsTooltip = (tp) => {
    if (!tp || !tp.active || !tp.payload || tp.payload.length === 0) return null;
    const row = tp.payload[0]?.payload;
    if (!row) return null;
    const voteItems = tp.payload
      .filter((p) => p.dataKey !== 'openPct' && p.value !== null && p.value !== undefined)
      .slice()
      .sort((a, b) => Number(b.value) - Number(a.value));
    return h(
      'div',
      {
        className: 'rounded-xl bg-slate-950/95 border border-slate-700 px-3 py-2 text-[11px] text-slate-100 shadow-xl tabular-nums min-w-[175px]',
      },
      h(
        'div',
        { className: 'flex items-center justify-between gap-3 pb-1.5 mb-1.5 border-b border-slate-800 font-mono' },
        h('span', { className: 'font-extrabold text-sky-300' }, row.clock || enFormatClock(row.u || 0)),
        h('span', { className: 'text-emerald-400 font-bold' }, `Sandık %${enFmtPct(row.openPct || 0, 1)}`),
      ),
      voteItems.length === 0
        ? h('div', { className: 'text-slate-400 text-[10.5px]' }, 'Bu anda henüz oy girişi yok.')
        : h(
            'div',
            { className: 'space-y-1' },
            voteItems.map((it) =>
              h(
                'div',
                { key: it.dataKey, className: 'flex items-center justify-between gap-3' },
                h(
                  'span',
                  { className: 'flex items-center gap-1.5 min-w-0' },
                  h('span', { className: 'w-2 h-2 rounded-full shrink-0', style: { backgroundColor: it.color } }),
                  h('span', { className: 'font-bold text-slate-200 truncate' }, it.name),
                ),
                h(
                  'span',
                  { className: 'font-extrabold text-white' },
                  metric === 'seats' ? `${Math.round(it.value)} MV` : `%${enFmtPct(it.value, 2)}`,
                ),
              ),
            ),
          ),
    );
  };

  const chartEl = h(
    ResponsiveContainer,
    { width: '100%', height: 280 },
    h(
      LineChart,
      { data: points, margin: { top: 8, right: showBallot ? 10 : 14, left: 0, bottom: 2 } },
      h(CartesianGrid, { stroke: '#1e293b', strokeDasharray: '3 3' }),
      h(XAxis, {
        dataKey: 'u',
        type: 'number',
        domain: [0, 1],
        ticks: [0, 0.25, 0.5, 0.75, 1],
        tickFormatter: (u) => enFormatClock(u),
        stroke: '#475569',
        tick: { fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' },
      }),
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
      h(Tooltip, { content: EnTsTooltip }),
      h(Legend, { wrapperStyle: { fontSize: '11px', paddingTop: '4px' } }),
      h(ReferenceLine, {
        x: currentU,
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
          activeDot: { r: 4, strokeWidth: 1.5 },
          connectNulls: false,
          isAnimationActive: false,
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
            activeDot: { r: 3 },
            isAnimationActive: false,
          })
        : null,
    ),
  );

  enTsReactRoot.render(chartEl);
}
