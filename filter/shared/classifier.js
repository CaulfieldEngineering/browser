// The classifier behind the Instagram filter (classifier.html). One model, loaded once; images in as data: URLs,
// scores out as {Drawing, Hentai, Neutral, Porn, Sexy}. Runs on the device only.
(function () {
  'use strict';
  let model = null, loading = null;
  const load = () => loading || (loading = Promise.all([nsfwjs.load('MobileNetV2'), window.IGClip.load()]).then(([m]) => {
    model = m;
    info.loadMs = Math.round(performance.now() - t0);
    try { info.backend = (window._tfengine && window._tfengine.backendName) || ''; } catch {}
    return m;
  }).catch((e) => { loading = null; throw e; })); // a failed load is tried again on the next picture

  function image(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('bad image'));
      img.src = dataUrl;
    });
  }

  // As many pictures at a time as the revealing-clothing judge has lanes (clip.js: two workers, or one in the page),
  // the rest waiting in order. Each answer's time is its own work, so a busy feed does not make the native side give
  // up on pictures still waiting. (Earlier, strictly one at a time.)
  // The colour check's bounds (above): only a picture both other judges call clean is looked at again.
  const GRAY = { from: 0.2, sexy: 0.1, hentai: 0.1, revealing: 0.15, scene: 0.9, sceneKeeps: 0.15, flat: 0.9, flatScene: 0.7, flatDrawing: 0.05, grey: 0.9 };
  // Whether the explicit class alone flags a picture the other judges call clean (the colour check below), and whether
  // it is then a flat graphic. Pure, so the tests can run it on numbers (filter/test/flat-graphics.test.mjs).
  //   m: flatness(img), the judged middle square's share in its 8 commonest colours (flat), in its 4 (flat4), and the
  //   share of it that is grey (grey). A mostly grey picture must be made of 4 tones or fewer: a black-and-white
  //   photograph spreads over the 16 greys, so its 8 commonest can still cover 90% of it.
  const onlyExplicit = (s) => (s.Porn || 0) >= GRAY.from && (s.Sexy || 0) < GRAY.sexy && (s.Hentai || 0) < GRAY.hentai && (s.Revealing || 0) < GRAY.revealing;
  const flatGraphic = (s, scene, m) => onlyExplicit(s) && scene >= GRAY.flatScene && (s.Drawing || 0) < GRAY.flatDrawing && !!m &&
    (m.grey >= GRAY.grey ? m.flat4 >= GRAY.flat : m.flat >= GRAY.flat);
  // How flat the judged middle square of a picture is (each channel cut to 16 levels). A photograph has hundreds of
  // colours spread out; a logo, an icon, lettering, a solid block or a banner of a few inks is near 1. Never used alone
  // (flatGraphic). The picture is the one the device sent (a JPEG, 448 at most), so it has no see-through parts.
  function flatness(img) {
    try {
      const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h), out = Math.min(side, 224);
      const c = document.createElement('canvas'); c.width = c.height = out;
      const x = c.getContext('2d'); x.imageSmoothingEnabled = out < side; // a small one at its own size, never blurred up
      x.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
      const p = x.getImageData(0, 0, out, out).data, hist = new Map(), n = out * out;
      if (n < 64) return null; // too little to tell
      let grey = 0;
      for (let i = 0; i < p.length; i += 4) {
        const q = ((p[i] >> 4) << 8) | ((p[i + 1] >> 4) << 4) | (p[i + 2] >> 4); hist.set(q, (hist.get(q) || 0) + 1);
        if (Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]) <= 24) grey++;
      }
      const top = [...hist.values()].sort((a, b) => b - a), sum = (k) => top.slice(0, k).reduce((a, b) => a + b, 0) / n;
      const r = (v) => Math.round(v * 1000) / 1000;
      return { flat: r(sum(8)), flat4: r(sum(4)), grey: r(grey / n) };
    } catch { return null; }
  }
  // flatness, also kept with the scores as numbers (Flat, Flat4, Grey) for the logs and the tests
  const flatMeasured = (scores, img) => { const m = flatness(img); if (m) { scores.Flat = m.flat; scores.Flat4 = m.flat4; scores.Grey = m.grey; } return m; };
  const waiting = [];
  let running = 0;
  const info = { backend: '', loadMs: 0, n: 0, totalMs: 0, waitMs: 0 };
  const t0 = performance.now();
  function classify(dataUrl) {
    return new Promise((resolve, reject) => { waiting.push({ dataUrl, resolve, reject, at: performance.now() }); pump(); });
  }
  function pump() {
    const width = model ? window.IGClip.width() : 1; // one until the models are in
    while (running < width && waiting.length) {
      const job = waiting.shift();
      running++;
      info.waitMs += performance.now() - job.at;
      classifyNow(job.dataUrl).then(job.resolve, job.reject).finally(() => { running--; pump(); });
    }
  }
  async function classifyNow(dataUrl) {
    const started = performance.now();
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) throw new Error('not an image');
    await load();
    const img = await image(dataUrl);
    // The two judges at once (for speed): nsfwjs runs on the GPU (WebGL) while the revealing-clothing judge
    // runs on the CPU (wasm). Both must answer, as before; if the second cannot run, the picture is not judged.
    const revealing = window.IGClip.revealing(img);
    revealing.catch(() => {}); // awaited below; this only keeps an early failure from being reported as unhandled
    const c = document.createElement('canvas');
    c.width = 224; c.height = 224;
    // Centre-crop to a square, as the model was trained.
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 224, 224);
    let out = await model.classify(c, 5);
    // A tall picture (most posts and Reels) is also judged on its top and bottom halves, so a crop does not hide it.
    if (img.naturalHeight > img.naturalWidth * 1.3) {
      for (const top of [0, img.naturalHeight - side]) {
        c.getContext('2d').drawImage(img, 0, top, side, side, 0, 0, 224, 224);
        const more = await model.classify(c, 5);
        out = out.map((o) => ({ className: o.className, probability: Math.max(o.probability, (more.find((m) => m.className === o.className) || {}).probability || 0) }));
      }
    }
    const scores = {};
    for (const o of out) scores[o.className] = Math.round(o.probability * 10000) / 10000;
    // The revealing-clothing judge (clip.js) on the same picture, started above. If it cannot run, the picture is not
    // judged (the page then holds it as "still checking"): the category never quietly switches off.
    scores.Revealing = await revealing;
    // YouTube's thumbnail question (clip.js attireOf), where the prompts carry it; the other sites do not read it.
    const attire = window.IGClip.attireOf ? window.IGClip.attireOf(img) : null;
    if (attire !== null) scores.Attire = attire;
    // A picture the explicit class alone flags, with neither other judge seeing anything (not suggestive, not
    // revealing, not drawn), is checked twice more (the fine posts were pink and magenta ones scored explicit by their
    // colour, clouds and stage lights, and pictures with no person in them, a guitar, a plate of food, the night sky):
    // once without its colour, and by what the second judge says it is a picture of. Its explicit score is then the
    // lower of the two readings without colour, or nothing where the second judge is sure there is no person in it.
    // Measured on filter/test/fixtures/pictures: every known-bad picture is still flagged (each one), and a bad picture
    // is never in this branch unless both other judges call it clean.
    if (onlyExplicit(scores)) {
      const scene = window.IGClip.sceneOf ? window.IGClip.sceneOf(img) : 0;
      // (the second judge sees the middle of a picture: only where the first judge saw no more than that, so never a tall
      // picture, whose top and bottom were judged too)
      const tall = img.naturalHeight > img.naturalWidth * 1.3;
      if (scene >= GRAY.scene && !tall) scores.Porn = Math.min(scores.Porn, GRAY.sceneKeeps);
      // A flat graphic (a logo, an icon, lettering, a block of colour; 2026-12-15, the false-positive check: logos were
      // most of the fine pictures hidden on ordinary pages) that the second judge also leans to calling no person and
      // that nsfwjs does not see as a drawing: the explicit class is not reading a photograph. Only here, where both
      // other judges already call it clean, and like the line above never for a tall picture (the second judge and
      // the flatness see only the middle square).
      else if (!tall && scene >= GRAY.flatScene && flatGraphic(scores, scene, flatMeasured(scores, img))) scores.Porn = Math.min(scores.Porn, GRAY.sceneKeeps);
      else {
        let gray = 0;
        const tops = img.naturalHeight > img.naturalWidth * 1.3 ? [(img.naturalHeight - side) / 2, 0, img.naturalHeight - side] : [(img.naturalHeight - side) / 2];
        for (const top of tops) {
          const x = c.getContext('2d');
          x.drawImage(img, (img.naturalWidth - side) / 2, top, side, side, 0, 0, 224, 224);
          const d = x.getImageData(0, 0, 224, 224), p = d.data;
          for (let i = 0; i < p.length; i += 4) { const y = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = y; }
          x.putImageData(d, 0, 0);
          const g2 = await model.classify(c, 5);
          gray = Math.max(gray, (g2.find((m) => m.className === 'Porn') || {}).probability || 0);
        }
        scores.Porn = Math.min(scores.Porn, Math.round(gray * 10000) / 10000);
      }
    }
    info.n++; info.totalMs += performance.now() - started;
    return scores;
  }

  window.IGClassifier = { classify, load, flatGraphic, onlyExplicit, flatness, GRAY, info: () => ({ ...info, avgMs: info.n ? Math.round(info.totalMs / info.n) : 0, avgWaitMs: info.n ? Math.round(info.waitMs / info.n) : 0, clip: window.IGClip.info() }) };

  // The iPhone app: native calls igcClassify(id, dataUrl) and hears back on the "igc" message handler.
  window.igcClassify = (id, dataUrl) => {
    classify(dataUrl)
      .then((scores) => window.webkit.messageHandlers.igc.postMessage({ id, scores, info: window.IGClassifier.info() }))
      .catch((e) => window.webkit.messageHandlers.igc.postMessage({ id, error: String(e && e.message || e) }));
    return true;
  };
  if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.igc) {
    load().then(() => window.webkit.messageHandlers.igc.postMessage({ ready: true, info: window.IGClassifier.info() }))
      .catch((e) => window.webkit.messageHandlers.igc.postMessage({ ready: false, error: String(e) }));
  }

  // The laptop extension: its offscreen document answers {igc: 'classify', data} from the service worker.
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
      if (msg && msg.igc === 'ping') { reply({ ready: true }); return false; }
      if (!msg || msg.igc !== 'classify') return false;
      classify(msg.data).then((scores) => reply({ scores })).catch((e) => reply({ error: String(e && e.message || e) }));
      return true;
    });
    load();
  }
})();
