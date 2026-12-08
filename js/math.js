'use strict';

/*************************************************************************
 * 4. MATEMATİKSEL ARAÇLAR: TOHUMLU PRNG, GAMMA, DİRİCHLET VE IPF (RAS)
 *************************************************************************/
function createMulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleStandardNormal(rng) {
  let u1 = rng();
  let u2 = rng();
  while (u1 <= 1e-12) u1 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

// Marsaglia & Tsang Gamma(shape, 1) örneklemesi
function sampleGamma(shape, rng) {
  if (shape <= 0) return 0;
  if (shape < 1) {
    const u = Math.max(1e-12, rng());
    return sampleGamma(shape + 1, rng) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let iter = 0; iter < 50; iter++) {
    let x, v;
    do {
      x = sampleStandardNormal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(Math.max(1e-12, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

/**
 * Genelleştirilmiş 0–100 Belirsizlik Dirichlet Örneklemesi:
 * - level = 0   -> Hiçbir değişim yok (deterministik, girdi aynen döner)
 * - 0 < level < 100 -> Önsel dağılım (pctObj) ile tekdüze simpleks arasında pürüzsüz geçiş:
 *     u = level / 100, lam = u^3, alpha0 = K + 25 * ((1 - u) / u)^2
 *     alpha_k = alpha0 * ((1 - lam) * p_k + lam * (1 / K))
 * - level = 100 -> Mutlak rastgelelik: Dir(1, 1, ..., 1) (simpleks üzerinde tam tekdüze dağılım)
 */
function sampleDirichletFromKeys(pctObj, keys, uncertaintyLevel, rng, includeZeroAtMax = false) {
  const level = Math.max(0, Math.min(100, Number(uncertaintyLevel) || 0));
  if (level <= 0) {
    const copy = {};
    for (const k of keys) copy[k] = pctObj[k] || 0;
    return copy;
  }

  const u = level / 100;
  const isAbsoluteRandom = u >= 0.999999;

  const activeKeys =
    isAbsoluteRandom && includeZeroAtMax
      ? keys.slice()
      : keys.filter((k) => (pctObj[k] || 0) > 1e-7);

  if (activeKeys.length <= 1) {
    const copy = {};
    for (const k of keys) copy[k] = pctObj[k] || 0;
    return copy;
  }

  const K = activeKeys.length;
  const rawTotalIn = activeKeys.reduce((acc, k) => acc + Math.max(0, pctObj[k] || 0), 0);
  const totalIn =
    rawTotalIn > 1e-9
      ? rawTotalIn
      : isAbsoluteRandom && includeZeroAtMax
        ? 100
        : 0;

  if (totalIn <= 1e-9) {
    const copy = {};
    for (const k of keys) copy[k] = 0;
    return copy;
  }

  const draws = {};
  let sum = 0;

  if (isAbsoluteRandom) {
    // Mutlak rastgelelik: Dir(1, 1, ..., 1) — Gamma(1, 1) = Exp(1) = -ln(U)
    for (const k of activeKeys) {
      const g = -Math.log(Math.max(1e-12, rng()));
      draws[k] = g;
      sum += g;
    }
  } else {
    const lam = u * u * u;
    const ratio = (1 - u) / u;
    const alpha0 = K + 25 * ratio * ratio;
    const invK = 1 / K;

    for (const k of activeKeys) {
      const prob = Math.max(1e-6, (pctObj[k] || 0) / totalIn);
      const pEff = (1 - lam) * prob + lam * invK;
      const alpha = Math.max(0.05, alpha0 * pEff);
      const g = sampleGamma(alpha, rng);
      draws[k] = g;
      sum += g;
    }
  }

  const out = {};
  for (const k of keys) {
    if (draws[k] === undefined) {
      out[k] = 0;
    } else {
      out[k] = sum > 0 ? (draws[k] / sum) * totalIn : (pctObj[k] || 0);
    }
  }
  return out;
}

// Dirichlet dağılımı (PARTIES için 0–100 belirsizlik kısayolu)
function sampleDirichletFromPct(pctObj, uncertaintyLevel, rng, includeZeroAtMax = false) {
  const keys = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  return sampleDirichletFromKeys(pctObj, keys, uncertaintyLevel, rng, includeZeroAtMax);
}

/**
 * Genelleştirilmiş IPF (Iterative Proportional Fitting / RAS):
 * - rowTotalsByProv === null ise: 81 il × keys matrisinde her ilin toplamını %100'de tutar,
 *   seçmen ağırlıklı ulusal ortalamayı `targetNationalPct` hedefine yakınsatır (1. Aşama / Gruplar Arası).
 * - rowTotalsByProv verildiyse: 81 il × keys matrisinde her ildeki toplamı o ilin sabit grup
 *   oranında (`rowTotalsByProv[prov.id]`) tutar, seçmen ağırlıklı ulusal toplamları ise grup içi
 *   parti hedeflerine yakınsatır (2. Aşama / Grup İçi).
 */
function applyIPFMatrixForRegions(regionMatrix, regionsList, keys, targetPct, rowTotalsByRegion = null, maxIter = 45, tol = 1e-3) {
  const totalVoters = regionsList.reduce((acc, rg) => acc + rg.votes, 0);

  // Satır hedefleri (mutlak seçmen oyu)
  const rowTargetAbs = regionsList.map((rg) => {
    const rowPct = rowTotalsByRegion ? Math.max(0, Number(rowTotalsByRegion[rg.id]) || 0) : 100;
    return (rowPct / 100) * rg.votes;
  });
  const totalRowAbs = rowTargetAbs.reduce((acc, v) => acc + v, 0);

  // Sütun hedefleri (mutlak seçmen oyu — satır toplamıyla tam uyumlu ölçeklenir)
  const rawTargetPctSum = keys.reduce((acc, k) => acc + Math.max(0, Number(targetPct[k]) || 0), 0);
  if (totalRowAbs <= 1e-9 || rawTargetPctSum <= 1e-9) {
    const empty = {};
    for (const rg of regionsList) {
      empty[rg.id] = {};
      for (const k of keys) empty[rg.id][k] = 0;
    }
    return { result: empty, iterations: 0, maxErrPct: 0 };
  }

  const targetAbs = {};
  for (const k of keys) {
    const share = Math.max(0, Number(targetPct[k]) || 0) / rawTargetPctSum;
    targetAbs[k] = totalRowAbs * share;
  }

  // Mutlak oy matrisi (bölge × anahtar)
  const mat = regionsList.map((rg, i) => {
    const row = {};
    const pcts = regionMatrix[rg.id] || {};
    const rowGoal = rowTargetAbs[i];
    for (const k of keys) {
      if (targetAbs[k] <= 1e-9 || rowGoal <= 1e-9) {
        row[k] = 0;
      } else {
        row[k] = Math.max(1e-7, ((pcts[k] || 0) / 100) * rg.votes);
      }
    }
    return row;
  });

  let iterations = 0;
  let maxErrPct = 0;

  for (let it = 1; it <= maxIter; it++) {
    iterations = it;

    // 1) Sütun (Üst Birim Toplamı: Ulusal veya İl) Ölçekleme
    const colSums = Object.fromEntries(keys.map((k) => [k, 0]));
    for (let i = 0; i < regionsList.length; i++) {
      for (const k of keys) colSums[k] += mat[i][k];
    }
    for (const k of keys) {
      if (targetAbs[k] <= 1e-9) {
        for (let i = 0; i < regionsList.length; i++) mat[i][k] = 0;
      } else {
        const factor = colSums[k] > 1e-9 ? targetAbs[k] / colSums[k] : 0;
        for (let i = 0; i < regionsList.length; i++) mat[i][k] *= factor;
      }
    }

    // 2) Satır (Bölge veya Bölge-Grup Toplamı) Ölçekleme
    for (let i = 0; i < regionsList.length; i++) {
      const goal = rowTargetAbs[i];
      if (goal <= 1e-9) {
        for (const k of keys) mat[i][k] = 0;
        continue;
      }
      let rowSum = 0;
      for (const k of keys) rowSum += mat[i][k];
      const factor = rowSum > 1e-9 ? goal / rowSum : 0;
      for (const k of keys) mat[i][k] *= factor;
    }

    // Yakınsama hatasını ölç (yüzde puan)
    maxErrPct = 0;
    for (const k of keys) {
      let cSum = 0;
      for (let i = 0; i < regionsList.length; i++) cSum += mat[i][k];
      const err = Math.abs(((cSum - targetAbs[k]) / totalVoters) * 100);
      if (err > maxErrPct) maxErrPct = err;
    }
    if (maxErrPct <= tol) break;
  }

  // Yüzdeye geri dönüştür
  const result = {};
  for (let i = 0; i < regionsList.length; i++) {
    const rg = regionsList[i];
    result[rg.id] = {};
    for (const k of keys) {
      result[rg.id][k] = (mat[i][k] / rg.votes) * 100;
    }
  }
  return { result, iterations, maxErrPct };
}

function applyIPFMatrix(provinceMatrix, keys, targetNationalPct, rowTotalsByProv = null, maxIter = 45, tol = 1e-3) {
  return applyIPFMatrixForRegions(provinceMatrix, PROVINCES, keys, targetNationalPct, rowTotalsByProv, maxIter, tol);
}

/**
 * Standart IPF (PARTIES için geriye dönük uyumlu kısayol)
 */
function applyIPF(provinceMatrix, targetNationalPct, maxIter = 45, tol = 1e-3) {
  const keys = typeof getActivePartyIds === 'function' ? getActivePartyIds() : PARTIES.map((p) => p.id);
  return applyIPFMatrix(provinceMatrix, keys, targetNationalPct, null, maxIter, tol);
}
