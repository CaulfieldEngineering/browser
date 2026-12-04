// The revealing-clothing judge (Joe, 2026-11-05: "Can we try upping the filtering on instagram? Like, shorter tank-tops,
// bikinis, gymwear etc."). A small zero-shot image model, TinyCLIP-ViT-40M-32 (Microsoft, MIT; vendor/), run on the
// device with onnxruntime-web (MIT): the picture's embedding against prompts embedded once, offline
// (vendor/clip-prompts.json): bikinis and swimwear, lingerie, crop and short tank tops, sports bras, tight gymwear and
// leggings, body-focused fitness posing, against everyday pictures (people in everyday clothes, landscapes, empty
// beaches, gym equipment, people working out in loose clothes, music gear, products, food, text). Gender-neutral by
// design (no gender model; Joe agreed to skip it for now). The answer is the share of the revealing prompts, 0 to 1,
// as scores.Revealing; rules.js decides the line. Runs in the classifier page beside nsfwjs, which is unchanged.
//
// Lanes (2026-11-12, for speed; Joe: "I spend most of my time looking at empty grey boxes"): this judge is most of the
// time a picture takes, and it ran one picture at a time on the page's own thread. Now the model runs in workers
// (clip-worker.js; two, or as many as the app asks for), so two or three pictures are judged at once and the other
// judge is not held up. The same model, the same numbers. If no worker is in after 6 s (a slow start, or none can
// start), the model is also loaded in the page as before and whichever is ready first judges; a worker that comes in
// later takes over. If they all end, the page's copy judges. A picture is never judged without the model.
(function () {
  'use strict';
  const MEAN = [0.48145466, 0.4578275, 0.40821073], STD = [0.26862954, 0.26130258, 0.27577711];
  const CFG = (typeof IGFilterConfig !== 'undefined' && IGFilterConfig) || {};
  // How many lanes: the app says (classifier.html?lanes=3 on a phone with the cores and memory for it, 1 after the
  // judge's process ended twice), else the settings, else two.
  const asked = /[?&]lanes=(\d)/.exec(location.search);
  const WANT = Math.max(0, Math.min(4, asked ? +asked[1] : Number.isFinite(CFG.judgeLanes) ? CFG.judgeLanes : 2));
  const WORKER_WAIT = 180000, RUN_WAIT = 30000, PAGE_AFTER = window.__igClipPageAfter || 6000;
  let session = null, prompts = null, loading = null;
  const lanes = []; // workers that are ready: { worker, busy, jobs: Map }
  const info = { loadMs: 0, n: 0, totalMs: 0, ready: false, error: '', mode: '', lanes: 0 };

  const loadPrompts = () => fetch('vendor/clip-prompts.json').then((r) => r.json()).then((p) => {
    prompts = { scale: p.logitScale, nrev: p.rev.length, embeds: p.embeds.map((e) => Float32Array.from(e)),
      // YouTube's own picture question (2026-12-04), a softmax of its own so the Revealing share above is unchanged.
      attire: p.attire && p.attire.probe ? { sets: p.attire.sets.map((x) => ({ n: x.pos.length, embeds: x.embeds.map((e) => Float32Array.from(e)) })),
        w: Float32Array.from(p.attire.probe.w), wz: p.attire.probe.wz, zScale: p.attire.probe.zScale, b: p.attire.probe.b } : null };
  });

  // The model in the page itself: the way it ran before the lanes, and what is left if no worker can start.
  let pageLoading = null;
  function loadInPage() {
    return pageLoading || (pageLoading = (async () => {
      ort.env.wasm.wasmPaths = new URL('vendor/ort/', location.href).href;
      ort.env.wasm.numThreads = 1; // no SharedArrayBuffer in these pages; one thread
      ort.env.wasm.proxy = false;
      const r = await fetch('vendor/tinyclip-vision-int8.onnx');
      if (!r.ok) throw new Error('model ' + r.status);
      session = await ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return session;
    })().catch((e) => { pageLoading = null; throw e; }));
  }

  function startLane() {
    return new Promise((resolve) => {
      let worker, settled = false;
      const lane = { worker: null, jobs: new Map(), dead: false };
      const fail = (why) => {
        lane.dead = true;
        const i = lanes.indexOf(lane); if (i >= 0) lanes.splice(i, 1);
        info.lanes = lanes.length;
        for (const [, job] of lane.jobs) job.reject(new Error('lane ' + why));
        lane.jobs.clear();
        try { worker && worker.terminate(); } catch {}
        if (!settled) { settled = true; resolve(null); }
      };
      try { worker = new Worker('clip-worker.js'); } catch (e) { info.error = 'worker: ' + String(e && e.message || e); return resolve(null); }
      lane.worker = worker;
      const timer = setTimeout(() => { if (!settled) { info.error = 'worker: slow to start'; fail('slow'); } }, WORKER_WAIT);
      worker.onerror = (e) => { info.error = 'worker: ' + String((e && e.message) || 'error'); clearTimeout(timer); fail('error'); };
      worker.onmessage = (ev) => {
        const d = ev.data || {};
        if ('ready' in d) {
          clearTimeout(timer);
          if (!d.ready) { info.error = 'worker: ' + d.error; return fail('load'); }
          if (lane.dead) return;
          lanes.push(lane); info.lanes = lanes.length;
          settled = true; resolve(lane);
          return;
        }
        const job = lane.jobs.get(d.id);
        if (!job) return;
        lane.jobs.delete(d.id);
        clearTimeout(job.timer);
        if (d.error) job.reject(new Error(d.error)); else job.resolve(d.embeds);
      };
      lane.fail = fail;
    });
  }

  function load() {
    if (loading) return loading;
    const t0 = performance.now();
    loading = (async () => {
      const promptsReady = loadPrompts();
      if (WANT > 0 && typeof Worker === 'function') {
        // Ready with the first lane. The others start once it is in (starting them together made every one of them,
        // and the other judge, slower to load) and join as they load. No lane after a few seconds, or none at all:
        // the model is loaded in the page too, and the first of the two to be ready judges.
        const first = startLane().then((lane) => { if (lane) for (let i = 1; i < WANT; i++) startLane(); return lane; });
        const inPage = new Promise((done) => {
          const t = setTimeout(done, PAGE_AFTER);
          first.then((lane) => { if (!lane) { clearTimeout(t); done(); } });
        }).then(() => (lanes.length ? null : loadInPage()));
        const lane = await Promise.race([first.then((l) => l || inPage), inPage]);
        if (!lane && !session) await inPage;
      } else await loadInPage();
      await promptsReady;
      info.loadMs = Math.round(performance.now() - t0);
      info.ready = true;
      return true;
    })().catch((e) => { info.error = String(e && e.message || e); loading = null; throw e; });
    return loading;
  }

  /** The picture as the model wants it: shortest side 224, centre 224 x 224, CLIP's normalisation, CHW. */
  function pixels(img) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const k = 224 / Math.min(w, h);
    const c = document.createElement('canvas'); c.width = 224; c.height = 224;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(img, (224 - w * k) / 2, (224 - h * k) / 2, w * k, h * k);
    const d = g.getImageData(0, 0, 224, 224).data, out = new Float32Array(3 * 224 * 224);
    for (let i = 0, n = 224 * 224; i < n; i++) for (let ch = 0; ch < 3; ch++) out[ch * n + i] = (d[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
    return out;
  }

  let nextId = 1;
  function inLane(px) {
    // The lane with the least waiting.
    let lane = lanes[0];
    for (const l of lanes) if (l.jobs.size < lane.jobs.size) lane = l;
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => { if (lane.jobs.has(id)) { info.error = 'worker: no answer'; lane.fail('stuck'); } }, RUN_WAIT);
      lane.jobs.set(id, { resolve, reject, timer });
      lane.worker.postMessage({ id, pixels: px }, [px.buffer]);
    });
  }
  async function embed(img) {
    if (lanes.length) {
      try { return await inLane(pixels(img)); }
      catch (e) { if (lanes.length) return inLane(pixels(img)); } // that lane ended: once more in another, else in the page
    }
    await loadInPage();
    const res = await session.run({ pixel_values: new ort.Tensor('float32', pixels(img), [1, 3, 224, 224]) });
    return res.embeds.data;
  }

  /** The share of the revealing prompts for a loaded image (0 to 1). */
  async function revealing(img) {
    await load();
    const started = performance.now();
    const e = await embed(img);
    const logits = prompts.embeds.map((t) => { let s = 0; for (let i = 0; i < t.length; i++) s += t[i] * e[i]; return s * prompts.scale; });
    const m = Math.max(...logits), ex = logits.map((l) => Math.exp(l - m)), sum = ex.reduce((a, b) => a + b, 0);
    let rev = 0; for (let i = 0; i < prompts.nrev; i++) rev += ex[i] / sum;
    // How surely the picture is of no person at all (a landscape, gear, a product, food, text, a building, an animal,
    // a drawing): the share of those prompts. Kept beside the picture for the classifier's colour check (classifier.js).
    let scene = 0; for (const i of NO_PERSON) if (prompts.nrev + i < ex.length) scene += ex[prompts.nrev + i] / sum;
    scenes.set(img, Math.round(scene * 10000) / 10000);
    // A woman in a corset, bustier, sheer or lace top, lingerie, a bikini or latex (the "attire" prompts) against women
    // and men in everyday clothes, DJs, bands, crowds, gear and tutorials (its "attireNeg" prompts): YouTube's thumbnail
    // question (Joe, 2026-12-04, of a techno DJ mix whose thumbnail shows a woman in a sheer lace corset top: "Not the DJ
    // element, but just its a little promiscuous, so I want the filter to catch it."). Same picture, no second run.
    if (prompts.attire) {
      // Each prompt set's share (as in revealing above, a softmax of its own), then a linear judge over the picture's
      // embedding and those shares, fitted on public YouTube thumbnails labelled by hand (2026-12-04; only the numbers
      // are kept): 0 to 1, the line is the config's youtube.thumbnails.attire.
      const A = prompts.attire, dot = (t) => { let s = 0; for (let i = 0; i < t.length; i++) s += t[i] * e[i]; return s; };
      let z = A.b;
      for (let i = 0; i < A.w.length; i++) z += A.w[i] * e[i];
      A.sets.forEach((set, k) => {
        const l = set.embeds.map((t) => dot(t) * prompts.scale), m2 = Math.max(...l), x = l.map((v) => Math.exp(v - m2)), sx = x.reduce((a, b) => a + b, 0);
        let p = 0; for (let i = 0; i < set.n; i++) p += x[i] / sx;
        p = Math.min(1 - 1e-4, Math.max(1e-4, p));
        z += A.wz[k] * A.zScale * Math.log(p / (1 - p));
      });
      attires.set(img, Math.round(10000 / (1 + Math.exp(-z))) / 10000);
    }
    info.n++; info.totalMs += performance.now() - started;
    return Math.round(rev * 10000) / 10000;
  }
  // The "neg" prompts of vendor/clip-prompts.json that have no person in them, by their place in that list.
  const NO_PERSON = [9, 10, 11, 12, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31];
  const scenes = new WeakMap(), attires = new WeakMap();
  /** The attire share of an image revealing() has judged (0 to 1), or null where the prompts have none. */
  const attireOf = (img) => (attires.has(img) ? attires.get(img) : null);
  /** The no-person share of an image revealing() has judged (0 to 1), or 0 if it has not. */
  const sceneOf = (img) => scenes.get(img) || 0;

  /** How many pictures can be judged at once (the lanes ready now; one in the page). */
  const width = () => Math.max(1, lanes.length);
  window.IGClip = { load, revealing, sceneOf, attireOf, width, info: () => ({ ...info, mode: lanes.length ? 'workers' : session ? 'page' : '', lanes: lanes.length, avgMs: info.n ? Math.round(info.totalMs / info.n) : 0 }) };
})();
