'use strict';

/*************************************************************************
 * MONTE CARLO YÖNETİCİ, WORKER HAVUZU & ANALİTİK SONUÇ ÜRETİCİSİ (montecarlo.js)
 *************************************************************************/

const MC_GLOBAL_RUN_STATE = {
  running: false,
  controller: null,
  lastResults: null,
  runHistory: [],
  nextRunId: 1,
};

function generateMcSeeds(baseSeed, numRuns) {
  const s0 = (Number(baseSeed) || 20230514) >>> 0;
  const seeds = new Uint32Array(numRuns);
  for (let i = 0; i < numRuns; i++) {
    seeds[i] = (s0 + Math.imul(i, 2654435761)) >>> 0;
  }
  return seeds;
}

function getMcBaseUrl() {
  try {
    return new URL('./', window.location.href).href;
  } catch (_e) {
    return '';
  }
}

function createMcWorkerBlobUrl(mode, baseUrl) {
  let code = '';
  if (mode === 'fast') {
    code = `
      'use strict';
      importScripts(${JSON.stringify(baseUrl + 'js/mc-kernel.js')}, ${JSON.stringify(baseUrl + 'js/mc-acc.js')});
      self.onmessage = function(e) {
        try {
          const { workerId, setup, seeds } = e.data;
          const kernel = createMcFastKernel(setup);
          const acc = createMcAccumulator(setup, seeds.length);
          const step = Math.max(10, Math.min(100, Math.floor(seeds.length / 15)));
          let reported = 0;
          for (let i = 0; i < seeds.length; i++) {
            recordMcDraw(acc, setup, kernel.runDraw(seeds[i]));
            if (i + 1 - reported >= step) {
              self.postMessage({ type: 'progress', workerId, delta: i + 1 - reported });
              reported = i + 1;
            }
          }
          if (seeds.length > reported) {
            self.postMessage({ type: 'progress', workerId, delta: seeds.length - reported });
          }
          const buffers = collectMcTransferables(acc);
          self.postMessage({ type: 'done', workerId, acc }, buffers);
        } catch (err) {
          self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
        }
      };
      function collectMcTransferables(obj, out = [], seen = new Set()) {
        if (!obj || typeof obj !== 'object') return out;
        if (ArrayBuffer.isView(obj) && obj.buffer && !seen.has(obj.buffer)) {
          seen.add(obj.buffer);
          out.push(obj.buffer);
          return out;
        }
        for (const k of Object.keys(obj)) {
          const v = obj[k];
          if (v && typeof v === 'object') collectMcTransferables(v, out, seen);
        }
        return out;
      }
    `;
  } else {
    code = `
      'use strict';
      self.window = self;
      importScripts(
        ${JSON.stringify(baseUrl + 'js/data.js')},
        ${JSON.stringify(baseUrl + 'js/presidential.js')},
        ${JSON.stringify(baseUrl + 'js/turkey-districts-data.js')},
        ${JSON.stringify(baseUrl + 'js/calc-bases-data.js')},
        ${JSON.stringify(baseUrl + 'js/state.js')},
        ${JSON.stringify(baseUrl + 'js/math.js')},
        ${JSON.stringify(baseUrl + 'js/engine.js')},
        ${JSON.stringify(baseUrl + 'js/mc-acc.js')}
      );
      self.onmessage = function(e) {
        try {
          const { workerId, setup, seeds } = e.data;
          Object.assign(state, setup.stateSnapshot);
          if (typeof syncCustomPartyRegistry === 'function') syncCustomPartyRegistry();
          const settings = getTurnoutSettings();
          const adj = computeTurnoutAdjustedData(settings);
          const allDistData = getProvinceDistrictsDataMap();
          for (const pr of PROVINCES) {
            const a = adj.prov[pr.id];
            if (a) { pr.base = a.base; pr.votes = a.votes; pr.basePre = a.basePre; }
            const cfg = allDistData ? allDistData[pr.id] : null;
            for (const d of (cfg && cfg.districts) || []) {
              const ad = adj.dist[d.id];
              if (ad) { d.base = ad.base; d.votes = ad.votes; d.basePre = ad.basePre; }
            }
          }
          const njlPlans = computeNationalJointListPlans(adj);
          if (!setup.includeDistricts && allDistData) {
            const multiIds = new Set([6, 16, 34, 35]);
            for (const k of Object.keys(allDistData)) {
              if (!multiIds.has(Number(k))) delete allDistData[k];
            }
          }
          const acc = createMcAccumulator(setup, seeds.length);
          const step = Math.max(4, Math.min(25, Math.floor(seeds.length / 10)));
          let reported = 0;
          for (let i = 0; i < seeds.length; i++) {
            state.simSeed = seeds[i];
            const sim = runSimulationCore(njlPlans);
            const pres = setup.includePresidential ? runPresidentialSimulation(sim) : null;
            recordMcDraw(acc, setup, extractMcExactDraw(setup, sim, pres));
            if (i + 1 - reported >= step) {
              self.postMessage({ type: 'progress', workerId, delta: i + 1 - reported });
              reported = i + 1;
            }
          }
          if (seeds.length > reported) {
            self.postMessage({ type: 'progress', workerId, delta: seeds.length - reported });
          }
          const buffers = [];
          const seen = new Set();
          (function collect(o) {
            if (!o || typeof o !== 'object') return;
            if (ArrayBuffer.isView(o) && o.buffer && !seen.has(o.buffer)) {
              seen.add(o.buffer);
              buffers.push(o.buffer);
              return;
            }
            for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') collect(o[k]);
          })(acc);
          self.postMessage({ type: 'done', workerId, acc }, buffers);
        } catch (err) {
          self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
        }
      };
    `;
  }
  const blob = new Blob([code], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
}

async function runMcMainThreadFallback(setup, seeds, onProgress, signal) {
  const numRuns = seeds.length;
  const master = createMcAccumulator(setup, numRuns);
  if (setup.canUseFastKernel && typeof createMcFastKernel === 'function') {
    const kernel = createMcFastKernel(setup);
    const chunk = 50;
    for (let i = 0; i < numRuns; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      recordMcDraw(master, setup, kernel.runDraw(seeds[i]));
      if ((i + 1) % chunk === 0 || i + 1 === numRuns) {
        if (onProgress) onProgress(i + 1, numRuns);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return master;
  }

  // Tam motor ana iş parçacığı yedeği
  const savedSeed = state.simSeed;
  const settings = getTurnoutSettings();
  const adj = computeTurnoutAdjustedData(settings);
  const allDistData = getProvinceDistrictsDataMap();
  const saved = [];
  const savedDistEntries = {};
  for (const pr of PROVINCES) {
    const a = adj.prov[pr.id];
    if (a) {
      saved.push([pr, pr.base, pr.votes, pr.basePre]);
      pr.base = a.base;
      pr.votes = a.votes;
      pr.basePre = a.basePre;
    }
    const cfg = allDistData ? allDistData[pr.id] : null;
    for (const d of (cfg && cfg.districts) || []) {
      const ad = adj.dist[d.id];
      if (ad) {
        saved.push([d, d.base, d.votes, d.basePre]);
        d.base = ad.base;
        d.votes = ad.votes;
        d.basePre = ad.basePre;
      }
    }
  }
  try {
    const njlPlans = computeNationalJointListPlans(adj);
    if (!setup.includeDistricts && allDistData) {
      const multiIds = new Set([6, 16, 34, 35]);
      for (const k of Object.keys(allDistData)) {
        if (!multiIds.has(Number(k))) {
          savedDistEntries[k] = allDistData[k];
          delete allDistData[k];
        }
      }
    }
    for (let i = 0; i < numRuns; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      state.simSeed = seeds[i];
      const sim = runSimulationCore(njlPlans);
      const pres = setup.includePresidential ? runPresidentialSimulation(sim) : null;
      recordMcDraw(master, setup, extractMcExactDraw(setup, sim, pres));
      if ((i + 1) % 5 === 0 || i + 1 === numRuns) {
        if (onProgress) onProgress(i + 1, numRuns);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    state.simSeed = savedSeed;
    for (const [k, v] of Object.entries(savedDistEntries)) allDistData[k] = v;
    for (const [obj, base, votes, basePre] of saved) {
      obj.base = base;
      obj.votes = votes;
      if (basePre === undefined) delete obj.basePre;
      else obj.basePre = basePre;
    }
  }
  return master;
}

async function runMonteCarloSimulation(options = {}) {
  const numRuns = Math.max(100, Math.min(50000, Math.round(Number(options.numRuns) || 5000)));
  const baseSeed = (Number(options.baseSeed) || state.simSeed || 20230514) >>> 0;
  const includeDistricts = options.includeDistricts !== false;
  const includePresidential = options.includePresidential !== false;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const signal = options.signal || null;

  const t0 = performance.now();
  const setup = buildMcSetup({ includeDistricts, includePresidential });
  const seeds = generateMcSeeds(baseSeed, numRuns);

  let masterAcc = null;
  const canWorker = typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && /^https?:/i.test(window.location.href);

  if (canWorker) {
    const mode = setup.canUseFastKernel ? 'fast' : 'exact';
    const baseUrl = getMcBaseUrl();
    const blobUrl = createMcWorkerBlobUrl(mode, baseUrl);
    const hw = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const workerCount = Math.min(Math.max(1, Math.min(hw, 8)), Math.max(1, Math.floor(numRuns / 25)));

    try {
      masterAcc = await new Promise((resolve, reject) => {
        const master = createMcAccumulator(setup, numRuns);
        const workers = [];
        let completedDraws = 0;
        let finishedWorkers = 0;
        let settled = false;

        const cleanup = () => {
          for (const w of workers) {
            try { w.terminate(); } catch (_e) {}
          }
          URL.revokeObjectURL(blobUrl);
        };

        if (signal) {
          if (signal.aborted) {
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          signal.addEventListener('abort', () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new DOMException('Aborted', 'AbortError'));
          }, { once: true });
        }

        const baseChunk = Math.floor(numRuns / workerCount);
        let offset = 0;
        for (let wIdx = 0; wIdx < workerCount; wIdx++) {
          const count = wIdx === workerCount - 1 ? numRuns - offset : baseChunk;
          const workerSeeds = seeds.slice(offset, offset + count);
          offset += count;

          const worker = new Worker(blobUrl);
          workers.push(worker);
          worker.onmessage = (ev) => {
            if (settled) return;
            const msg = ev.data;
            if (msg.type === 'progress') {
              completedDraws += msg.delta;
              if (onProgress) onProgress(Math.min(numRuns, completedDraws), numRuns);
            } else if (msg.type === 'done') {
              mergeMcAccumulators(master, msg.acc);
              finishedWorkers++;
              if (finishedWorkers === workerCount) {
                settled = true;
                cleanup();
                resolve(master);
              }
            } else if (msg.type === 'error') {
              settled = true;
              cleanup();
              reject(new Error(msg.message || 'Worker hatası'));
            }
          };
          worker.onerror = (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error(err?.message || 'Worker yükleme hatası'));
          };
          worker.postMessage({ workerId: wIdx, setup, seeds: workerSeeds }, [workerSeeds.buffer]);
        }
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      // Blob worker başarısız olursa ana iş parçacığına düş
      masterAcc = await runMcMainThreadFallback(setup, seeds, onProgress, signal);
    }
  } else {
    masterAcc = await runMcMainThreadFallback(setup, seeds, onProgress, signal);
  }

  const elapsedMs = performance.now() - t0;
  const results = finalizeMcResults(masterAcc, setup, elapsedMs, baseSeed);
  const runId = MC_GLOBAL_RUN_STATE.nextRunId++;
  const completedAt = Date.now();
  results.meta.runId = runId;
  results.meta.completedAt = completedAt;
  const archived = { ...results, _acc: undefined };
  if (!Array.isArray(MC_GLOBAL_RUN_STATE.runHistory)) {
    MC_GLOBAL_RUN_STATE.runHistory = [];
  }
  MC_GLOBAL_RUN_STATE.runHistory.push(archived);
  if (MC_GLOBAL_RUN_STATE.runHistory.length > 8) {
    MC_GLOBAL_RUN_STATE.runHistory = MC_GLOBAL_RUN_STATE.runHistory.slice(-8);
  }
  MC_GLOBAL_RUN_STATE.lastResults = results;
  return results;
}

function mcExactStatsFromStrided(arr, N, stride, offset) {
  const vals = new Float64Array(N);
  let sum = 0;
  let sumSq = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < N; i++) {
    const v = arr[i * stride + offset];
    vals[i] = v;
    sum += v;
    sumSq += v * v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  vals.sort();
  const mean = sum / N;
  const variance = Math.max(0, sumSq / N - mean * mean);
  const qAt = (p) => vals[Math.min(N - 1, Math.max(0, Math.floor(p * (N - 1))))];
  return {
    mean,
    sd: Math.sqrt(variance),
    min,
    max,
    p5: qAt(0.05),
    p10: qAt(0.1),
    p25: qAt(0.25),
    p50: qAt(0.5),
    p75: qAt(0.75),
    p90: qAt(0.9),
    p95: qAt(0.95),
  };
}

function mcBinnedStats(bins, binOffset, numBins, N, sum, sumSq, minVal, maxVal) {
  if (!N || N <= 0) return null;
  const mean = sum / N;
  const variance = Math.max(0, sumSq / N - mean * mean);
  const binW = 100 / numBins;
  const targets = [0.05, 0.25, 0.5, 0.75, 0.95];
  const outQ = new Float64Array(5);
  let tIdx = 0;
  let cum = 0;
  for (let b = 0; b < numBins && tIdx < 5; b++) {
    const c = bins[binOffset + b];
    if (c === 0) continue;
    const prevCum = cum;
    cum += c;
    while (tIdx < 5 && cum >= targets[tIdx] * N) {
      const rank = targets[tIdx] * N;
      const frac = (rank - prevCum) / c;
      outQ[tIdx] = (b + Math.max(0, Math.min(1, frac))) * binW;
      tIdx++;
    }
  }
  while (tIdx < 5) outQ[tIdx++] = maxVal;
  return {
    mean,
    sd: Math.sqrt(variance),
    min: minVal > 100 ? 0 : minVal,
    max: maxVal < 0 ? 0 : maxVal,
    p5: Math.max(minVal > 100 ? 0 : minVal, outQ[0]),
    p25: outQ[1],
    p50: outQ[2],
    p75: outQ[3],
    p95: Math.min(maxVal < 0 ? 0 : maxVal, outQ[4]),
  };
}

function finalizeMcResults(acc, setup, elapsedMs, baseSeed) {
  const N = acc.count;
  const P = acc.P;
  const A = acc.A;
  const pct = (c) => (N > 0 ? (c / N) * 100 : 0);
  const digerIdx = setup.digerIdx !== undefined ? setup.digerIdx : (setup.allPartyIds ? setup.allPartyIds.indexOf('diger') : -1);
  const fallbackP = digerIdx === 0 && P > 1 ? 1 : 0;

  const parties = setup.parties.map((meta, p) => {
    const voteStats = mcExactStatsFromStrided(acc.natVoteArr, N, P, p);
    const seatStats = mcExactStatsFromStrided(acc.natSeatArr, N, P, p);
    return {
      idx: p,
      id: meta.id,
      name: meta.name,
      short: meta.short,
      color: meta.color,
      isPassiveJlOnly: Boolean(meta.isPassiveJlOnly),
      targetPct: setup.allPartyIds[p] === 'diger'
        ? (setup.stateSnapshot.targetVotes.diger || 0)
        : (setup.stateSnapshot.targetVotes[meta.id] || 0),
      voteStats,
      seatStats,
      firstVoteProb: pct(acc.natVoteFirstCounts[p]),
      firstSeatProb: pct(acc.natSeatFirstCounts[p]),
      soloFirstSeatProb: pct(acc.natSeatSoloFirstCounts[p]),
      passThresholdProb: pct(acc.passCounts[p]),
      maj301Prob: pct(acc.maj301Counts[p]),
      maj360Prob: pct(acc.maj360Counts[p]),
      maj400Prob: pct(acc.maj400Counts[p]),
    };
  });

  const alliances = setup.alliances.map((all, a) => ({
    idx: a,
    id: all.id,
    name: all.name,
    color: all.color,
    memberIds: all.memberIndices.map((m) => setup.allPartyIds[m]),
    voteStats: mcExactStatsFromStrided(acc.allVoteArr, N, A, a),
    seatStats: mcExactStatsFromStrided(acc.allSeatArr, N, A, a),
    passThresholdProb: pct(acc.allPassCounts[a]),
    firstSeatProb: pct(acc.allFirstSeatCounts[a]),
    maj301Prob: pct(acc.allMaj301Counts[a]),
    maj360Prob: pct(acc.allMaj360Counts[a]),
  }));

  const blocks = (setup.blocks || []).map((b) => ({
    idx: b.idx,
    id: b.id,
    name: b.name,
    short: b.short || b.name,
    color: b.color,
    isAlliance: Boolean(b.isAlliance),
    partyIdx: b.partyIdx,
    memberIndices: Array.isArray(b.memberIndices) ? b.memberIndices.slice() : [],
    memberIds: (b.memberIndices || []).map((m) => setup.allPartyIds[m]),
  }));
  const bAcc = acc.blocks;
  const B = bAcc ? bAcc.B : blocks.length;
  const soloDigerBIdx = setup.soloDigerBlockIdx !== undefined
    ? setup.soloDigerBlockIdx
    : blocks.findIndex((b) => b.id === 'solo_diger' || (digerIdx >= 0 && b.partyIdx === digerIdx));
  const fallbackB = soloDigerBIdx === 0 && B > 1 ? 1 : 0;

  const qFromSorted = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
  const statsFromFloatArr = (arr) => {
    const m = arr.length;
    if (m === 0) return { mean: 0, sd: 0, min: 0, max: 0, p5: 0, p10: 0, p25: 0, p50: 0, p75: 0, p90: 0, p95: 0 };
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < m; i++) {
      const v = arr[i];
      sum += v;
      sumSq += v * v;
    }
    const mean = sum / m;
    const sd = Math.sqrt(Math.max(0, sumSq / m - mean * mean));
    const sorted = Float64Array.from(arr).sort((a, b) => a - b);
    return {
      mean,
      sd,
      min: sorted[0],
      max: sorted[m - 1],
      p5: qFromSorted(sorted, 0.05),
      p10: qFromSorted(sorted, 0.1),
      p25: qFromSorted(sorted, 0.25),
      p50: qFromSorted(sorted, 0.5),
      p75: qFromSorted(sorted, 0.75),
      p90: qFromSorted(sorted, 0.9),
      p95: qFromSorted(sorted, 0.95),
    };
  };

  let nationalBlockStats = null;
  if (B > 0 && N > 0) {
    const allianceById = Object.fromEntries(alliances.map((a) => [a.id, a]));
    const firstVoteCounts = new Uint32Array(B);
    const firstSeatCounts = new Uint32Array(B);
    const bVotesPerDraw = Array.from({ length: B }, () => new Float64Array(N));
    const bSeatsPerDraw = Array.from({ length: B }, () => new Float64Array(N));
    const bMaj301Counts = new Uint32Array(B);
    const bMaj360Counts = new Uint32Array(B);

    for (let i = 0; i < N; i++) {
      const baseOff = i * P;
      let bestV = -1;
      let bestVIdx = fallbackB;
      let bestS = -1;
      let bestSIdx = fallbackB;
      for (let b = 0; b < B; b++) {
        const mems = blocks[b].memberIndices || [];
        let vs = 0;
        let ss = 0;
        for (let k = 0; k < mems.length; k++) {
          const m = mems[k];
          vs += acc.natVoteArr[baseOff + m];
          ss += acc.natSeatArr[baseOff + m];
        }
        bVotesPerDraw[b][i] = vs;
        bSeatsPerDraw[b][i] = ss;
        if (b !== soloDigerBIdx || B === 1) {
          if (vs > bestV) { bestV = vs; bestVIdx = b; }
          if (ss > bestS) { bestS = ss; bestSIdx = b; }
        }
        if (ss >= 301) bMaj301Counts[b]++;
        if (ss >= 360) bMaj360Counts[b]++;
      }
      firstVoteCounts[bestVIdx]++;
      firstSeatCounts[bestSIdx]++;
    }

    nationalBlockStats = blocks.map((b, bIdx) => {
      const matchedAll = b.isAlliance ? allianceById[b.id] : null;
      const matchedParty = !b.isAlliance && b.partyIdx >= 0 ? parties[b.partyIdx] : null;
      return {
        idx: bIdx,
        id: b.id,
        voteStats: matchedAll ? matchedAll.voteStats : matchedParty ? matchedParty.voteStats : statsFromFloatArr(bVotesPerDraw[bIdx]),
        seatStats: matchedAll ? matchedAll.seatStats : matchedParty ? matchedParty.seatStats : statsFromFloatArr(bSeatsPerDraw[bIdx]),
        firstVoteProb: pct(firstVoteCounts[bIdx]),
        firstSeatProb: pct(firstSeatCounts[bIdx]),
        passThresholdProb: matchedAll ? matchedAll.passThresholdProb : matchedParty ? matchedParty.passThresholdProb : 100,
        maj301Prob: pct(bMaj301Counts[bIdx]),
        maj360Prob: pct(bMaj360Counts[bIdx]),
      };
    });
  }

  const repMean = acc.repVoteSum / N;
  const repSd = Math.sqrt(Math.max(0, acc.repVoteSumSq / N - repMean * repMean));

  // İller (81)
  const provinces = setup.provinces.map((pr, i) => {
    const pOff = i * P;
    const mv = pr.mv;
    const pmfBase = acc.provPmfOffsets[i] * P;
    const partyStats = [];
    let bestWinP = fallbackP;
    let bestWinC = -1;
    const firstVoteProb = new Array(P);
    const firstSeatProb = new Array(P);
    for (let p = 0; p < P; p++) {
      const fv = pct(acc.provFirstVoteCounts[pOff + p]);
      firstVoteProb[p] = fv;
      firstSeatProb[p] = pct(acc.provFirstSeatCounts[pOff + p]);
      if ((p !== digerIdx || P === 1) && acc.provFirstVoteCounts[pOff + p] > bestWinC) {
        bestWinC = acc.provFirstVoteCounts[pOff + p];
        bestWinP = p;
      }
      const voteStats = mcBinnedStats(
        acc.provVoteBins,
        (pOff + p) * MC_PROV_BINS,
        MC_PROV_BINS,
        N,
        acc.provVoteSum[pOff + p],
        acc.provVoteSumSq[pOff + p],
        acc.provVoteMin[pOff + p],
        acc.provVoteMax[pOff + p]
      );
      const sMean = acc.provSeatSum[pOff + p] / N;
      const sSd = Math.sqrt(Math.max(0, acc.provSeatSumSq[pOff + p] / N - sMean * sMean));
      const seatPmf = new Array(mv + 1);
      for (let k = 0; k <= mv; k++) seatPmf[k] = pct(acc.provSeatPmf[pmfBase + p * (mv + 1) + k]);
      const p0 = seatPmf[0] || 0;
      const p1 = seatPmf[1] || 0;
      const p2 = seatPmf[2] || 0;
      partyStats.push({
        voteStats,
        seatMean: sMean,
        seatSd: sSd,
        seatMax: acc.provSeatMax[pOff + p],
        probAtLeast1: Math.max(0, 100 - p0),
        probAtLeast2: Math.max(0, 100 - p0 - p1),
        probAtLeast3: Math.max(0, 100 - p0 - p1 - p2),
        seatPmf,
      });
    }

    let allianceBlockStats = null;
    let allianceFirstVoteProb = null;
    let allianceFirstSeatProb = null;
    let allianceTopWinnerIdx = null;
    let allianceFlipProb = null;
    let allianceExpectedMargin = null;
    if (bAcc && B > 0) {
      const bOff = i * B;
      const bPmfBase = acc.provPmfOffsets[i] * B;
      allianceBlockStats = [];
      allianceFirstVoteProb = new Array(B);
      allianceFirstSeatProb = new Array(B);
      let bestWinB = fallbackB;
      let bestWinBC = -1;
      for (let b = 0; b < B; b++) {
        allianceFirstVoteProb[b] = pct(bAcc.provFirstVoteCounts[bOff + b]);
        allianceFirstSeatProb[b] = pct(bAcc.provFirstSeatCounts[bOff + b]);
        if ((b !== soloDigerBIdx || B === 1) && bAcc.provFirstVoteCounts[bOff + b] > bestWinBC) {
          bestWinBC = bAcc.provFirstVoteCounts[bOff + b];
          bestWinB = b;
        }
        const voteStats = mcBinnedStats(
          bAcc.provVoteBins,
          (bOff + b) * MC_PROV_BINS,
          MC_PROV_BINS,
          N,
          bAcc.provVoteSum[bOff + b],
          bAcc.provVoteSumSq[bOff + b],
          bAcc.provVoteMin[bOff + b],
          bAcc.provVoteMax[bOff + b]
        );
        const sMean = bAcc.provSeatSum[bOff + b] / N;
        const sSd = Math.sqrt(Math.max(0, bAcc.provSeatSumSq[bOff + b] / N - sMean * sMean));
        const seatPmf = new Array(mv + 1);
        for (let k = 0; k <= mv; k++) seatPmf[k] = pct(bAcc.provSeatPmf[bPmfBase + b * (mv + 1) + k]);
        const p0 = seatPmf[0] || 0;
        const p1 = seatPmf[1] || 0;
        const p2 = seatPmf[2] || 0;
        allianceBlockStats.push({
          voteStats,
          seatMean: sMean,
          seatSd: sSd,
          seatMax: bAcc.provSeatMax[bOff + b],
          probAtLeast1: Math.max(0, 100 - p0),
          probAtLeast2: Math.max(0, 100 - p0 - p1),
          probAtLeast3: Math.max(0, 100 - p0 - p1 - p2),
          seatPmf,
        });
      }
      allianceTopWinnerIdx = bestWinB;
      allianceFlipProb = pct(bAcc.provFlipCounts[i]);
      allianceExpectedMargin = bAcc.provMarginSum[i] / N;
    }

    return {
      idx: i,
      id: pr.id,
      plate: pr.plate,
      name: pr.name,
      region: pr.region,
      mv,
      win2023Idx: pr.win2023,
      allianceWin2023Idx: pr.blockWin2023,
      topWinnerIdx: bestWinP,
      flipProb: pct(acc.provFlipCounts[i]),
      expectedMargin: acc.provMarginSum[i] / N,
      firstVoteProb,
      firstSeatProb,
      partyStats,
      allianceBlockStats,
      allianceFirstVoteProb,
      allianceFirstSeatProb,
      allianceTopWinnerIdx,
      allianceFlipProb,
      allianceExpectedMargin,
      jlMainByParty: pr.jlMainByParty || {},
    };
  });

  // Seçim Çevreleri (87)
  const constituencies = setup.constituencies.map((cu, u) => {
    const uOff = u * P;
    const mv = cu.mv;
    const pmfBase = acc.constPmfOffsets[u] * P;
    const partyStats = [];
    let bestWinP = fallbackP;
    let bestWinC = -1;
    const firstVoteProb = new Array(P);
    for (let p = 0; p < P; p++) {
      firstVoteProb[p] = pct(acc.constFirstVoteCounts[uOff + p]);
      if ((p !== digerIdx || P === 1) && acc.constFirstVoteCounts[uOff + p] > bestWinC) {
        bestWinC = acc.constFirstVoteCounts[uOff + p];
        bestWinP = p;
      }
      const voteStats = mcBinnedStats(
        acc.constVoteBins,
        (uOff + p) * MC_PROV_BINS,
        MC_PROV_BINS,
        N,
        acc.constVoteSum[uOff + p],
        acc.constVoteSumSq[uOff + p],
        acc.constVoteMin[uOff + p],
        acc.constVoteMax[uOff + p]
      );
      const sMean = acc.constSeatSum[uOff + p] / N;
      const sSd = Math.sqrt(Math.max(0, acc.constSeatSumSq[uOff + p] / N - sMean * sMean));
      const seatPmf = new Array(mv + 1);
      for (let k = 0; k <= mv; k++) seatPmf[k] = pct(acc.constSeatPmf[pmfBase + p * (mv + 1) + k]);
      const p0 = seatPmf[0] || 0;
      const p1 = seatPmf[1] || 0;
      const p2 = seatPmf[2] || 0;
      partyStats.push({
        voteStats,
        seatMean: sMean,
        seatSd: sSd,
        seatMax: acc.constSeatMax[uOff + p],
        probAtLeast1: Math.max(0, 100 - p0),
        probAtLeast2: Math.max(0, 100 - p0 - p1),
        probAtLeast3: Math.max(0, 100 - p0 - p1 - p2),
        seatPmf,
      });
    }

    let allianceBlockStats = null;
    let allianceFirstVoteProb = null;
    let allianceTopWinnerIdx = null;
    let allianceExpectedMargin = null;
    if (bAcc && B > 0) {
      const bOff = u * B;
      const bPmfBase = acc.constPmfOffsets[u] * B;
      allianceBlockStats = [];
      allianceFirstVoteProb = new Array(B);
      let bestWinB = fallbackB;
      let bestWinBC = -1;
      for (let b = 0; b < B; b++) {
        allianceFirstVoteProb[b] = pct(bAcc.constFirstVoteCounts[bOff + b]);
        if ((b !== soloDigerBIdx || B === 1) && bAcc.constFirstVoteCounts[bOff + b] > bestWinBC) {
          bestWinBC = bAcc.constFirstVoteCounts[bOff + b];
          bestWinB = b;
        }
        const voteStats = mcBinnedStats(
          bAcc.constVoteBins,
          (bOff + b) * MC_PROV_BINS,
          MC_PROV_BINS,
          N,
          bAcc.constVoteSum[bOff + b],
          bAcc.constVoteSumSq[bOff + b],
          bAcc.constVoteMin[bOff + b],
          bAcc.constVoteMax[bOff + b]
        );
        const sMean = bAcc.constSeatSum[bOff + b] / N;
        const sSd = Math.sqrt(Math.max(0, bAcc.constSeatSumSq[bOff + b] / N - sMean * sMean));
        const seatPmf = new Array(mv + 1);
        for (let k = 0; k <= mv; k++) seatPmf[k] = pct(bAcc.constSeatPmf[bPmfBase + b * (mv + 1) + k]);
        const p0 = seatPmf[0] || 0;
        const p1 = seatPmf[1] || 0;
        const p2 = seatPmf[2] || 0;
        allianceBlockStats.push({
          voteStats,
          seatMean: sMean,
          seatSd: sSd,
          seatMax: bAcc.constSeatMax[bOff + b],
          probAtLeast1: Math.max(0, 100 - p0),
          probAtLeast2: Math.max(0, 100 - p0 - p1),
          probAtLeast3: Math.max(0, 100 - p0 - p1 - p2),
          seatPmf,
        });
      }
      allianceTopWinnerIdx = bestWinB;
      allianceExpectedMargin = bAcc.constMarginSum[u] / N;
    }

    return {
      idx: u,
      id: cu.id,
      provId: cu.provId,
      regionId: cu.regionId || null,
      plate: cu.plate,
      name: cu.name,
      shortName: cu.shortName,
      mv,
      isMultiRegionUnit: cu.isMultiRegionUnit,
      districtGlobalIndices: cu.districtGlobalIndices ? cu.districtGlobalIndices.slice() : [],
      jlMainByParty: cu.jlMainByParty || {},
      topWinnerIdx: bestWinP,
      expectedMargin: acc.constMarginSum[u] / N,
      firstVoteProb,
      partyStats,
      allianceBlockStats,
      allianceFirstVoteProb,
      allianceTopWinnerIdx,
      allianceExpectedMargin,
    };
  });

  // En çekişmeli 25 il
  const competitiveProvinces = provinces
    .slice()
    .sort((a, b) => a.expectedMargin - b.expectedMargin || (b.flipProb - a.flipProb))
    .slice(0, 25)
    .map((p) => p.idx);
  const competitiveProvincesAlliance = bAcc
    ? provinces
        .slice()
        .sort((a, b) => (a.allianceExpectedMargin ?? a.expectedMargin) - (b.allianceExpectedMargin ?? b.expectedMargin) || ((b.allianceFlipProb ?? b.flipProb) - (a.allianceFlipProb ?? a.flipProb)))
        .slice(0, 25)
        .map((p) => p.idx)
    : competitiveProvinces.slice();

  // İlçeler (973 - açıksa)
  let districts = null;
  let competitiveDistricts = [];
  let competitiveDistrictsAlliance = [];
  if (acc.dist) {
    const dAcc = acc.dist;
    const bdAcc = bAcc?.dist || null;
    districts = [];
    for (let i = 0; i < setup.provinces.length; i++) {
      const pMeta = setup.provinces[i];
      const pdd = setup.provDistrictData[i];
      for (const dm of pdd.districts) {
        const gIdx = dm.globalIdx;
        const dOff = gIdx * P;
        const firstVoteProb = new Array(P);
        const partyStats = new Array(P);
        let bestWinP = fallbackP;
        let bestWinC = -1;
        for (let p = 0; p < P; p++) {
          firstVoteProb[p] = pct(dAcc.distFirstVoteCounts[dOff + p]);
          if ((p !== digerIdx || P === 1) && dAcc.distFirstVoteCounts[dOff + p] > bestWinC) {
            bestWinC = dAcc.distFirstVoteCounts[dOff + p];
            bestWinP = p;
          }
          partyStats[p] = mcBinnedStats(
            dAcc.distVoteBins,
            (dOff + p) * MC_DIST_BINS,
            MC_DIST_BINS,
            N,
            dAcc.distVoteSum[dOff + p],
            dAcc.distVoteSumSq[dOff + p],
            dAcc.distVoteMin[dOff + p],
            dAcc.distVoteMax[dOff + p]
          );
        }

        let allianceBlockStats = null;
        let allianceFirstVoteProb = null;
        let allianceTopWinnerIdx = null;
        let allianceFlipProb = null;
        let allianceExpectedMargin = null;
        if (bdAcc && B > 0) {
          const bOff = gIdx * B;
          allianceFirstVoteProb = new Array(B);
          allianceBlockStats = new Array(B);
          let bestWinB = fallbackB;
          let bestWinBC = -1;
          for (let b = 0; b < B; b++) {
            allianceFirstVoteProb[b] = pct(bdAcc.distFirstVoteCounts[bOff + b]);
            if ((b !== soloDigerBIdx || B === 1) && bdAcc.distFirstVoteCounts[bOff + b] > bestWinBC) {
              bestWinBC = bdAcc.distFirstVoteCounts[bOff + b];
              bestWinB = b;
            }
            allianceBlockStats[b] = mcBinnedStats(
              bdAcc.distVoteBins,
              (bOff + b) * MC_DIST_BINS,
              MC_DIST_BINS,
              N,
              bdAcc.distVoteSum[bOff + b],
              bdAcc.distVoteSumSq[bOff + b],
              bdAcc.distVoteMin[bOff + b],
              bdAcc.distVoteMax[bOff + b]
            );
          }
          allianceTopWinnerIdx = bestWinB;
          allianceFlipProb = pct(bdAcc.distFlipCounts[gIdx]);
          allianceExpectedMargin = bdAcc.distMarginSum[gIdx] / N;
        }

        let presR1FirstProb = null;
        let presR2FirstProb = null;
        let presR1VoteStats = null;
        let presR2VoteStats = null;
        let presR2AppearProb = null;
        let presR1TopWinnerIdx = 0;
        let presR2TopWinnerIdx = 0;
        let presR1ExpectedMargin = null;
        let presR2ExpectedMargin = null;
        if (acc.pres?.distR1WinCounts) {
          const pAcc = acc.pres;
          const C = pAcc.C;
          const dCOff = gIdx * C;
          presR1FirstProb = new Array(C);
          presR2FirstProb = new Array(C);
          presR1VoteStats = pAcc.distR1VoteSum ? new Array(C) : null;
          presR2VoteStats = pAcc.distR2VoteSum ? new Array(C) : null;
          presR2AppearProb = pAcc.distR2AppearCounts ? new Array(C) : null;
          let b1 = -1;
          let b2 = -1;
          for (let c = 0; c < C; c++) {
            const c1 = pAcc.distR1WinCounts[dCOff + c];
            const c2 = pAcc.distR2WinCounts[dCOff + c];
            presR1FirstProb[c] = pct(c1);
            presR2FirstProb[c] = pct(c2);
            if (c1 > b1) { b1 = c1; presR1TopWinnerIdx = c; }
            if (c2 > b2) { b2 = c2; presR2TopWinnerIdx = c; }
            if (presR1VoteStats) {
              presR1VoteStats[c] = mcBinnedStats(
                pAcc.distR1VoteBins,
                (dCOff + c) * MC_DIST_BINS,
                MC_DIST_BINS,
                N,
                pAcc.distR1VoteSum[dCOff + c],
                pAcc.distR1VoteSumSq[dCOff + c],
                pAcc.distR1VoteMin[dCOff + c],
                pAcc.distR1VoteMax[dCOff + c]
              );
            }
            if (presR2VoteStats && pAcc.distR2AppearCounts) {
              const app = pAcc.distR2AppearCounts[dCOff + c];
              presR2AppearProb[c] = pct(app);
              presR2VoteStats[c] = app > 0
                ? mcBinnedStats(
                    pAcc.distR2VoteBins,
                    (dCOff + c) * MC_DIST_BINS,
                    MC_DIST_BINS,
                    app,
                    pAcc.distR2VoteSum[dCOff + c],
                    pAcc.distR2VoteSumSq[dCOff + c],
                    pAcc.distR2VoteMin[dCOff + c],
                    pAcc.distR2VoteMax[dCOff + c]
                  )
                : null;
            }
          }
          if (pAcc.distR1MarginSum) presR1ExpectedMargin = pAcc.distR1MarginSum[gIdx] / N;
          if (pAcc.distR2MarginSum) presR2ExpectedMargin = pAcc.distR2MarginSum[gIdx] / N;
        }
        districts.push({
          globalIdx: gIdx,
          id: dm.id,
          name: dm.name,
          provId: pMeta.id,
          provIdx: i,
          provName: pMeta.name,
          plate: pMeta.plate,
          votes: dm.votes,
          win2023Idx: dm.win2023,
          allianceWin2023Idx: dm.blockWin2023,
          topWinnerIdx: bestWinP,
          flipProb: pct(dAcc.distFlipCounts[gIdx]),
          expectedMargin: dAcc.distMarginSum[gIdx] / N,
          firstVoteProb,
          partyStats,
          allianceBlockStats,
          allianceFirstVoteProb,
          allianceTopWinnerIdx,
          allianceFlipProb,
          allianceExpectedMargin,
          presR1FirstProb,
          presR2FirstProb,
          presR1TopWinnerIdx,
          presR2TopWinnerIdx,
          presR1ExpectedMargin,
          presR2ExpectedMargin,
          presR1VoteStats,
          presR2VoteStats,
          presR2AppearProb,
        });
      }
    }
    competitiveDistricts = districts
      .slice()
      .sort((a, b) => a.expectedMargin - b.expectedMargin || (b.flipProb - a.flipProb))
      .slice(0, 25)
      .map((d) => d.globalIdx);
    competitiveDistrictsAlliance = bdAcc
      ? districts
          .slice()
          .sort((a, b) => (a.allianceExpectedMargin ?? a.expectedMargin) - (b.allianceExpectedMargin ?? b.expectedMargin) || ((b.allianceFlipProb ?? b.flipProb) - (a.allianceFlipProb ?? a.flipProb)))
          .slice(0, 25)
          .map((d) => d.globalIdx)
      : competitiveDistricts.slice();
  }

  // Cumhurbaşkanlığı özeti
  let presidential = null;
  if (acc.pres && setup.pres) {
    const pAcc = acc.pres;
    const C = pAcc.C;
    const decidedInR1Count = pAcc.r1WinnerArr.reduce((a, v) => a + (v >= 0 ? 1 : 0), 0);
    const overallWinCounts = new Uint32Array(C);
    const r1Over50Counts = new Uint32Array(C);
    const top1R1Counts = new Uint32Array(C);
    const advanceR2Counts = new Uint32Array(C);
    const r2WinCounts = new Uint32Array(C);

    const pairMap = new Map();
    for (let i = 0; i < N; i++) {
      const ov = pAcc.overallWinnerArr[i];
      if (ov >= 0) overallWinCounts[ov]++;
      const r1w = pAcc.r1WinnerArr[i];
      if (r1w >= 0) r1Over50Counts[r1w]++;
      const t1 = pAcc.top1Arr[i];
      const t2 = pAcc.top2Arr[i];
      top1R1Counts[t1]++;
      advanceR2Counts[t1]++;
      if (t2 !== t1) advanceR2Counts[t2]++;
      const r2w = pAcc.r2WinnerArr[i];
      if (r2w >= 0) r2WinCounts[r2w]++;

      if (t1 !== t2) {
        const low = t1 < t2 ? t1 : t2;
        const high = t1 < t2 ? t2 : t1;
        const key = `${low}_${high}`;
        let pm = pairMap.get(key);
        if (!pm) {
          pm = {
            low,
            high,
            count: 0,
            neededR2Count: 0,
            lowWinCount: 0,
            lowNeededWinCount: 0,
            lowPctSum: 0,
            lowPctVals: [],
          };
          pairMap.set(key, pm);
        }
        const pctLow = t1 === low ? pAcc.r2PctAArr[i] : 100 - pAcc.r2PctAArr[i];
        pm.count++;
        pm.lowPctSum += pctLow;
        pm.lowPctVals.push(pctLow);
        if (r2w === low) pm.lowWinCount++;
        if (r1w < 0) {
          pm.neededR2Count++;
          if (r2w === low) pm.lowNeededWinCount++;
        }
      }
    }

    const r2CandVals = Array.from({ length: C }, () => []);
    for (let i = 0; i < N; i++) {
      const t1 = pAcc.top1Arr[i];
      const t2 = pAcc.top2Arr[i];
      const pctA = pAcc.r2PctAArr[i];
      if (t1 >= 0 && t1 < C) r2CandVals[t1].push(pctA);
      if (t2 >= 0 && t2 < C && t2 !== t1) r2CandVals[t2].push(100 - pctA);
    }

    const statsFromArr = (arr) => {
      if (!arr || arr.length === 0) return null;
      const m = arr.length;
      const sorted = arr.slice().sort((a, b) => a - b);
      let sum = 0;
      let sumSq = 0;
      for (let i = 0; i < m; i++) {
        sum += sorted[i];
        sumSq += sorted[i] * sorted[i];
      }
      const mean = sum / m;
      const variance = Math.max(0, sumSq / m - mean * mean);
      const qAt = (p) => sorted[Math.min(m - 1, Math.max(0, Math.floor(p * (m - 1))))];
      return {
        mean,
        sd: Math.sqrt(variance),
        min: sorted[0],
        max: sorted[m - 1],
        p5: qAt(0.05),
        p10: qAt(0.1),
        p25: qAt(0.25),
        p50: qAt(0.5),
        p75: qAt(0.75),
        p90: qAt(0.9),
        p95: qAt(0.95),
      };
    };

    const candidates = setup.pres.candidates.map((cand, c) => {
      const r1Stats = mcExactStatsFromStrided(pAcc.r1NatVoteArr, N, C, c);
      const r2Stats = statsFromArr(r2CandVals[c]);
      let r1ProvWinSum = 0;
      let r2ProvWinSum = 0;
      for (let i = 0; i < acc.N_PROV; i++) {
        r1ProvWinSum += pAcc.provR1WinCounts[i * C + c];
        r2ProvWinSum += pAcc.provR2WinCounts[i * C + c];
      }
      return {
        idx: c,
        id: cand.id,
        name: cand.name,
        color: cand.color,
        directPartyId: cand.directPartyId,
        r1VoteStats: r1Stats,
        r2VoteStats: r2Stats,
        overallWinProb: pct(overallWinCounts[c]),
        r1WinOver50Prob: pct(r1Over50Counts[c]),
        top1R1Prob: pct(top1R1Counts[c]),
        advanceR2Prob: pct(advanceR2Counts[c]),
        r2WinOverallProb: pct(r2WinCounts[c]),
        r2WinGivenAdvanceProb: advanceR2Counts[c] > 0 ? (r2WinCounts[c] / advanceR2Counts[c]) * 100 : 0,
        r1ProvWinMean: r1ProvWinSum / N,
        r2ProvWinMean: r2ProvWinSum / N,
      };
    });

    const matchups = [...pairMap.values()]
      .sort((a, b) => b.count - a.count)
      .map((pm) => {
        const vals = pm.lowPctVals.slice().sort((a, b) => a - b);
        const qAt = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))] ?? 50;
        const lowMean = pm.lowPctSum / pm.count;
        return {
          candAIdx: pm.low,
          candBIdx: pm.high,
          occurrenceCount: pm.count,
          occurrenceProb: pct(pm.count),
          neededR2Count: pm.neededR2Count,
          neededR2Prob: pct(pm.neededR2Count),
          aWinProb: (pm.lowWinCount / pm.count) * 100,
          bWinProb: ((pm.count - pm.lowWinCount) / pm.count) * 100,
          aWinWhenR2NeededProb: pm.neededR2Count > 0 ? (pm.lowNeededWinCount / pm.neededR2Count) * 100 : 0,
          aMeanVote: lowMean,
          bMeanVote: 100 - lowMean,
          aP5: qAt(0.05),
          aP50: qAt(0.5),
          aP95: qAt(0.95),
        };
      });

    const provPres = setup.provinces.map((pr, i) => {
      const pCOff = i * C;
      const r1FirstProb = new Array(C);
      const r2FirstProb = new Array(C);
      const r1Mean = new Array(C);
      const r1VoteStats = new Array(C);
      const r2VoteStats = new Array(C);
      const r2AppearProb = new Array(C);
      let r1TopWinnerIdx = 0;
      let r2TopWinnerIdx = 0;
      let b1 = -1;
      let b2 = -1;
      for (let c = 0; c < C; c++) {
        const c1 = pAcc.provR1WinCounts[pCOff + c];
        const c2 = pAcc.provR2WinCounts[pCOff + c];
        r1FirstProb[c] = pct(c1);
        r2FirstProb[c] = pct(c2);
        if (c1 > b1) { b1 = c1; r1TopWinnerIdx = c; }
        if (c2 > b2) { b2 = c2; r2TopWinnerIdx = c; }
        r1Mean[c] = pAcc.provR1VoteSum[pCOff + c] / N;
        r1VoteStats[c] = mcBinnedStats(
          pAcc.provR1VoteBins,
          (pCOff + c) * MC_PRES_PROV_BINS,
          MC_PRES_PROV_BINS,
          N,
          pAcc.provR1VoteSum[pCOff + c],
          pAcc.provR1VoteSumSq[pCOff + c],
          pAcc.provR1VoteMin[pCOff + c],
          pAcc.provR1VoteMax[pCOff + c]
        );
        const app = pAcc.provR2AppearCounts ? pAcc.provR2AppearCounts[pCOff + c] : 0;
        r2AppearProb[c] = pct(app);
        r2VoteStats[c] = app > 0
          ? mcBinnedStats(
              pAcc.provR2VoteBins,
              (pCOff + c) * MC_PRES_PROV_BINS,
              MC_PRES_PROV_BINS,
              app,
              pAcc.provR2VoteSum[pCOff + c],
              pAcc.provR2VoteSumSq[pCOff + c],
              pAcc.provR2VoteMin[pCOff + c],
              pAcc.provR2VoteMax[pCOff + c]
            )
          : null;
      }
      return {
        provIdx: i,
        r1FirstProb,
        r2FirstProb,
        r1TopWinnerIdx,
        r2TopWinnerIdx,
        r1ExpectedMargin: pAcc.provR1MarginSum ? pAcc.provR1MarginSum[i] / N : 0,
        r2ExpectedMargin: pAcc.provR2MarginSum ? pAcc.provR2MarginSum[i] / N : 0,
        r1Mean,
        r1VoteStats,
        r2VoteStats,
        r2AppearProb,
      };
    });

    const competitiveProvincesR1 = provPres
      .slice()
      .sort((a, b) => a.r1ExpectedMargin - b.r1ExpectedMargin)
      .slice(0, 25)
      .map((x) => x.provIdx);
    const competitiveProvincesR2 = provPres
      .slice()
      .sort((a, b) => a.r2ExpectedMargin - b.r2ExpectedMargin)
      .slice(0, 25)
      .map((x) => x.provIdx);

    const competitiveDistrictsR1 = districts
      ? districts
          .slice()
          .sort((a, b) => (a.presR1ExpectedMargin ?? 999) - (b.presR1ExpectedMargin ?? 999))
          .slice(0, 25)
          .map((d) => d.globalIdx)
      : [];
    const competitiveDistrictsR2 = districts
      ? districts
          .slice()
          .sort((a, b) => (a.presR2ExpectedMargin ?? 999) - (b.presR2ExpectedMargin ?? 999))
          .slice(0, 25)
          .map((d) => d.globalIdx)
      : [];

    let r1TSum = 0;
    let r1TCnt = 0;
    let r2TSum = 0;
    let r2TCnt = 0;
    for (let i = 0; i < N; i++) {
      if (pAcc.r1TurnoutArr[i] >= 0) { r1TSum += pAcc.r1TurnoutArr[i]; r1TCnt++; }
      if (pAcc.r2TurnoutArr[i] >= 0) { r2TSum += pAcc.r2TurnoutArr[i]; r2TCnt++; }
    }

    presidential = {
      candidates,
      decidedInR1Prob: pct(decidedInR1Count),
      wentToR2Prob: 100 - pct(decidedInR1Count),
      matchups,
      provPres,
      competitiveProvincesR1,
      competitiveProvincesR2,
      competitiveDistrictsR1,
      competitiveDistrictsR2,
      r1TurnoutMean: r1TCnt > 0 ? r1TSum / r1TCnt : null,
      r2TurnoutMean: r2TCnt > 0 ? r2TSum / r2TCnt : null,
    };
  }

  return {
    meta: {
      numRuns: N,
      baseSeed,
      elapsedMs,
      throughputPerSec: elapsedMs > 0 ? (N / (elapsedMs / 1000)) : N,
      includeDistricts: Boolean(acc.dist),
      includePresidential: Boolean(presidential),
      modeUsed: setup.canUseFastKernel ? 'fast' : 'exact',
      seatSystem: setup.seatSystem,
      thresholdEnabled: setup.thresholdEnabled,
      thresholdPct: setup.thresholdPct,
      allianceMode: setup.allianceMode,
      uncertaintyNational: setup.uncertaintyNational,
      uncertaintyProvince: setup.uncertaintyProvince,
      uncertaintyDistrict: setup.uncertaintyDistrict,
      ipfEnabled: setup.ipfEnabled,
      setupSignature: setup.setupSignature || '',
    },
    parliament: {
      hungParliamentProb: pct(acc.hungCount),
      thresholdIgnoredProb: pct(acc.thresholdIgnoredCount),
      representedVoteMean: repMean,
      representedVoteSd: repSd,
    },
    parties,
    jlMainByParty: setup.jlMainByParty || {},
    alliances,
    blocks,
    nationalBlockStats,
    presidential,
    provinces,
    constituencies,
    competitiveProvinces,
    competitiveProvincesAlliance,
    districts,
    competitiveDistricts,
    competitiveDistrictsAlliance,
    _acc: acc,
    _setup: setup,
  };
}

function buildMcValuesHistogram(values, targetBins = 24, integerMode = false) {
  const N = values.length;
  if (N === 0) return { bins: [], min: 0, max: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < N; i++) {
    if (values[i] < min) min = values[i];
    if (values[i] > max) max = values[i];
  }
  if (integerMode) {
    min = Math.floor(min);
    max = Math.ceil(max);
    const span = max - min + 1;
    if (span <= targetBins) {
      const counts = new Int32Array(span);
      for (let i = 0; i < N; i++) counts[Math.round(values[i]) - min]++;
      const bins = [];
      for (let k = 0; k < span; k++) {
        bins.push({ label: `${min + k}`, from: min + k, to: min + k, pct: (counts[k] / N) * 100, count: counts[k] });
      }
      return { bins, min, max };
    }
  }
  const safeSpan = Math.max(integerMode ? 1 : 0.5, max - min);
  const step = integerMode ? Math.ceil(safeSpan / targetBins) : safeSpan / targetBins;
  const binCount = integerMode ? Math.ceil((max - min + 1) / step) : targetBins;
  const counts = new Int32Array(binCount);
  for (let i = 0; i < N; i++) {
    let b = Math.floor((values[i] - min) / step);
    if (b < 0) b = 0;
    if (b >= binCount) b = binCount - 1;
    counts[b]++;
  }
  const bins = [];
  for (let b = 0; b < binCount; b++) {
    const f = min + b * step;
    const t = integerMode ? f + step - 1 : f + step;
    bins.push({
      label: integerMode ? (f === t ? `${f}` : `${f}-${t}`) : `%${f.toFixed(1)}`,
      from: f,
      to: t,
      pct: (counts[b] / N) * 100,
      count: counts[b],
    });
  }
  return { bins, min, max };
}

function buildMcNationalHistogram(results, kind, idx, metric) {
  const acc = results?._acc;
  if (!acc) return { bins: [], min: 0, max: 0 };
  const N = acc.count;
  if (kind === 'presR2' && acc.pres) {
    const arr = [];
    for (let i = 0; i < N; i++) {
      if (acc.pres.top1Arr[i] === idx) arr.push(acc.pres.r2PctAArr[i]);
      else if (acc.pres.top2Arr[i] === idx) arr.push(100 - acc.pres.r2PctAArr[i]);
    }
    if (arr.length === 0) return { bins: [], min: 0, max: 0 };
    return buildMcValuesHistogram(Float64Array.from(arr), 24, false);
  }
  const vals = new Float64Array(N);
  let integerMode = false;
  if (kind === 'party') {
    const src = metric === 'seats' ? acc.natSeatArr : acc.natVoteArr;
    integerMode = metric === 'seats';
    for (let i = 0; i < N; i++) vals[i] = src[i * acc.P + idx];
  } else if (kind === 'alliance') {
    const src = metric === 'seats' ? acc.allSeatArr : acc.allVoteArr;
    integerMode = metric === 'seats';
    for (let i = 0; i < N; i++) vals[i] = src[i * acc.A + idx];
  } else if (kind === 'block' && Array.isArray(results.blocks)) {
    const src = metric === 'seats' ? acc.natSeatArr : acc.natVoteArr;
    const mems = results.blocks[idx]?.memberIndices || [];
    integerMode = metric === 'seats';
    for (let i = 0; i < N; i++) {
      let s = 0;
      const off = i * acc.P;
      for (let k = 0; k < mems.length; k++) s += src[off + mems[k]];
      vals[i] = s;
    }
  } else if (kind === 'pres' && acc.pres) {
    for (let i = 0; i < N; i++) vals[i] = acc.pres.r1NatVoteArr[i * acc.pres.C + idx];
  }
  return buildMcValuesHistogram(vals, 24, integerMode);
}

function buildMcBinnedHistogramFromArr(binsArr, offset, numBins, totalCount, minV, maxV, targetBins = 20) {
  if (!binsArr || !totalCount || totalCount <= 0 || minV > 100 || maxV < 0) {
    return { bins: [], min: 0, max: 0 };
  }
  const binW = 100 / numBins;
  const bStart = Math.max(0, Math.floor(minV / binW));
  const bEnd = Math.min(numBins - 1, Math.floor(maxV / binW));
  const span = Math.max(1, bEnd - bStart + 1);
  const group = Math.max(1, Math.ceil(span / targetBins));
  const out = [];
  for (let b = bStart; b <= bEnd; b += group) {
    let cnt = 0;
    const endB = Math.min(bEnd, b + group - 1);
    for (let k = b; k <= endB; k++) cnt += binsArr[offset + k];
    const from = b * binW;
    const to = (endB + 1) * binW;
    out.push({ label: `%${from.toFixed(1)}`, from, to, pct: (cnt / totalCount) * 100, count: cnt });
  }
  return { bins: out, min: minV, max: maxV };
}

function buildMcRegionVoteHistogram(results, scope, regionIdx, partyIdx, targetBins = 20) {
  const acc = results?._acc;
  if (!acc) return { bins: [], min: 0, max: 0 };
  const N = acc.count;
  const P = acc.P;
  if (scope === 'province') {
    return buildMcBinnedHistogramFromArr(
      acc.provVoteBins,
      (regionIdx * P + partyIdx) * MC_PROV_BINS,
      MC_PROV_BINS,
      N,
      acc.provVoteMin[regionIdx * P + partyIdx],
      acc.provVoteMax[regionIdx * P + partyIdx],
      targetBins
    );
  }
  if (scope === 'constituency') {
    return buildMcBinnedHistogramFromArr(
      acc.constVoteBins,
      (regionIdx * P + partyIdx) * MC_PROV_BINS,
      MC_PROV_BINS,
      N,
      acc.constVoteMin[regionIdx * P + partyIdx],
      acc.constVoteMax[regionIdx * P + partyIdx],
      targetBins
    );
  }
  if (scope === 'district' && acc.dist) {
    return buildMcBinnedHistogramFromArr(
      acc.dist.distVoteBins,
      (regionIdx * P + partyIdx) * MC_DIST_BINS,
      MC_DIST_BINS,
      N,
      acc.dist.distVoteMin[regionIdx * P + partyIdx],
      acc.dist.distVoteMax[regionIdx * P + partyIdx],
      targetBins
    );
  }
  return { bins: [], min: 0, max: 0 };
}

function buildMcBlockVoteHistogram(results, scope, regionIdx, blockIdx, targetBins = 20) {
  const acc = results?._acc;
  if (!acc) return { bins: [], min: 0, max: 0 };
  const bAcc = acc.blocks;
  if (!bAcc) {
    const blk = results.blocks?.[blockIdx];
    if (blk && blk.partyIdx >= 0) {
      return buildMcRegionVoteHistogram(results, scope, regionIdx, blk.partyIdx, targetBins);
    }
    return { bins: [], min: 0, max: 0 };
  }
  const N = acc.count;
  const B = bAcc.B;
  if (scope === 'province') {
    return buildMcBinnedHistogramFromArr(
      bAcc.provVoteBins,
      (regionIdx * B + blockIdx) * MC_PROV_BINS,
      MC_PROV_BINS,
      N,
      bAcc.provVoteMin[regionIdx * B + blockIdx],
      bAcc.provVoteMax[regionIdx * B + blockIdx],
      targetBins
    );
  }
  if (scope === 'constituency') {
    return buildMcBinnedHistogramFromArr(
      bAcc.constVoteBins,
      (regionIdx * B + blockIdx) * MC_PROV_BINS,
      MC_PROV_BINS,
      N,
      bAcc.constVoteMin[regionIdx * B + blockIdx],
      bAcc.constVoteMax[regionIdx * B + blockIdx],
      targetBins
    );
  }
  if (scope === 'district' && bAcc.dist) {
    return buildMcBinnedHistogramFromArr(
      bAcc.dist.distVoteBins,
      (regionIdx * B + blockIdx) * MC_DIST_BINS,
      MC_DIST_BINS,
      N,
      bAcc.dist.distVoteMin[regionIdx * B + blockIdx],
      bAcc.dist.distVoteMax[regionIdx * B + blockIdx],
      targetBins
    );
  }
  return { bins: [], min: 0, max: 0 };
}

function buildMcRegionPresVoteHistogram(results, scope, regionIdx, candIdx, round = 1, targetBins = 20) {
  const acc = results?._acc;
  const pAcc = acc?.pres;
  if (!pAcc) return { bins: [], min: 0, max: 0 };
  const N = acc.count;
  const C = pAcc.C;
  const slot = regionIdx * C + candIdx;
  if (scope === 'province') {
    if (round === 2) {
      const app = pAcc.provR2AppearCounts ? pAcc.provR2AppearCounts[slot] : 0;
      return buildMcBinnedHistogramFromArr(
        pAcc.provR2VoteBins,
        slot * MC_PRES_PROV_BINS,
        MC_PRES_PROV_BINS,
        app,
        pAcc.provR2VoteMin[slot],
        pAcc.provR2VoteMax[slot],
        targetBins
      );
    }
    return buildMcBinnedHistogramFromArr(
      pAcc.provR1VoteBins,
      slot * MC_PRES_PROV_BINS,
      MC_PRES_PROV_BINS,
      N,
      pAcc.provR1VoteMin[slot],
      pAcc.provR1VoteMax[slot],
      targetBins
    );
  }
  if (scope === 'district' && pAcc.distR1VoteBins) {
    if (round === 2) {
      const app = pAcc.distR2AppearCounts ? pAcc.distR2AppearCounts[slot] : 0;
      return buildMcBinnedHistogramFromArr(
        pAcc.distR2VoteBins,
        slot * MC_DIST_BINS,
        MC_DIST_BINS,
        app,
        pAcc.distR2VoteMin[slot],
        pAcc.distR2VoteMax[slot],
        targetBins
      );
    }
    return buildMcBinnedHistogramFromArr(
      pAcc.distR1VoteBins,
      slot * MC_DIST_BINS,
      MC_DIST_BINS,
      N,
      pAcc.distR1VoteMin[slot],
      pAcc.distR1VoteMax[slot],
      targetBins
    );
  }
  return { bins: [], min: 0, max: 0 };
}

function computeMcCoalitionStats(results, partyIndices) {
  const acc = results?._acc;
  if (!acc || !Array.isArray(partyIndices) || partyIndices.length === 0) return null;
  const N = acc.count;
  const P = acc.P;
  const seats = new Float64Array(N);
  const votes = new Float64Array(N);
  let c301 = 0;
  let c360 = 0;
  let c400 = 0;
  let sSum = 0;
  let vSum = 0;
  for (let i = 0; i < N; i++) {
    let ss = 0;
    let vv = 0;
    const off = i * P;
    for (let k = 0; k < partyIndices.length; k++) {
      const p = partyIndices[k];
      ss += acc.natSeatArr[off + p];
      vv += acc.natVoteArr[off + p];
    }
    seats[i] = ss;
    votes[i] = vv;
    sSum += ss;
    vSum += vv;
    if (ss >= 301) c301++;
    if (ss >= 360) c360++;
    if (ss >= 400) c400++;
  }
  const sSorted = seats.slice().sort();
  const vSorted = votes.slice().sort();
  const q = (arr, p) => arr[Math.min(N - 1, Math.max(0, Math.floor(p * (N - 1))))];
  return {
    partyIndices,
    prob301: (c301 / N) * 100,
    prob360: (c360 / N) * 100,
    prob400: (c400 / N) * 100,
    seatMean: sSum / N,
    seatP5: q(sSorted, 0.05),
    seatP25: q(sSorted, 0.25),
    seatP50: q(sSorted, 0.5),
    seatP75: q(sSorted, 0.75),
    seatP95: q(sSorted, 0.95),
    seatMin: sSorted[0],
    seatMax: sSorted[N - 1],
    voteMean: vSum / N,
    voteP5: q(vSorted, 0.05),
    voteP50: q(vSorted, 0.5),
    voteP95: q(vSorted, 0.95),
    histogram: buildMcValuesHistogram(seats, 24, true),
  };
}

function exportMcSummaryJson(results) {
  if (!results) return '';
  const clean = {
    meta: results.meta,
    parliament: results.parliament,
    parties: results.parties,
    alliances: results.alliances,
    presidential: results.presidential,
    competitiveProvinces: results.competitiveProvinces.map((idx) => results.provinces[idx]?.name),
    provinces: results.provinces,
    constituencies: results.constituencies,
    competitiveDistricts: results.competitiveDistricts.map((idx) => {
      const d = results.districts?.[idx];
      return d ? `${d.provName} - ${d.name}` : null;
    }),
    districts: results.districts,
  };
  return JSON.stringify(clean, null, 2);
}
