// Full-screen loader with a real 0-100 counter (Phase 7).
//
// The number is a weighted sum of measured stages, never a timer:
//   download 72%  bytes received of the bytes expected (the GLB sizes stamped in the collision data)
//   parse    12%  one share per model file decoded (meshes, KTX2 textures)
//   materials 4%  lightmaps applied and static meshes merged
//   shaders  10%  renderer.compileAsync over the loaded scene (the first frame would otherwise stall on compiles)
//   ready     2%  the scene is in place and the first walk frame is drawn
// Inside a stage that reports no finer progress (a large file decoding) the shown number creeps toward the stage's end but
// never reaches it, so it cannot sit at 99 pretending; 100 is shown only when the scene is ready. The display eases toward
// the measured value and never moves backward. A stalled download says so, with the megabytes received; a failure says what
// failed and offers a retry.
const W = { download: 0.72, parse: 0.12, materials: 0.04, shaders: 0.10, ready: 0.02 };
// Stage labels describe what the app is doing in visitor-friendly terms
const LABEL = {
  download: 'Loading the villa',
  parse: 'Building rooms and textures',
  materials: 'Applying lighting and materials',
  shaders: 'Preparing surfaces for rendering',
  ready: 'Ready to explore',
};
// Partition names for download progress - shown as "Loading X" during download
const PARTITION_LABEL = {
  site: 'Loading exterior and site',
  ground: 'Loading ground floor',
  upper: 'Loading upper floors',
};
const SLOW_S = 8;           // s without new bytes before the slow-connection line appears

export function createLoader(el, { reducedMotion = false } = {}) {
  const num = el.querySelector('[data-loader-num]');
  const stageEl = el.querySelector('[data-loader-stage]');
  const noteEl = el.querySelector('[data-loader-note]');
  const line = el.querySelector('[data-loader-line]');
  const retry = el.querySelector('[data-loader-retry]');
  retry?.addEventListener('click', () => location.reload());

  const s = { stage: 'download', bytes: 0, total: 0, parsed: 0, files: 1, compiled: 0, measured: 0, shown: 0, lastBytesAt: performance.now(), done: false, failed: false, stageStart: performance.now() };
  let raf = 0, last = performance.now(), resolveDone;
  const finished = new Promise((r) => { resolveDone = r; });

  const base = (stage) => { let b = 0; for (const k of Object.keys(W)) { if (k === stage) break; b += W[k]; } return b; };
  function measured() {
    switch (s.stage) {
      case 'download': return s.total ? W.download * Math.min(1, s.bytes / s.total) : 0;
      case 'parse': return base('parse') + W.parse * (s.parsed / s.files);
      case 'materials': return base('materials');
      case 'shaders': return base('shaders') + W.shaders * s.compiled;
      case 'ready': return s.done ? 1 : base('ready');
      default: return 0;
    }
  }
  function setStage(stage) {
    if (s.stage === stage) return;
    s.stage = stage;
    s.stageStart = performance.now();
    if (stageEl) stageEl.textContent = LABEL[stage];
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    let target = measured();
    // creep inside a stage that has no finer measure, up to 85% of the way to its end (never to the end itself)
    const end = base(s.stage) + W[s.stage];
    const sinceStage = (now - s.stageStart) / 1000;
    if (!s.done && !s.failed && s.stage !== 'download') target = Math.max(target, base(s.stage) + (end - base(s.stage)) * 0.85 * (1 - Math.exp(-sinceStage / 3)));
    s.measured = Math.max(s.measured, target);
    const k = s.done ? 1 - Math.exp(-dt * 9) : 1 - Math.exp(-dt * 4);
    s.shown = Math.min(s.measured, s.shown + Math.max(0.0005, (s.measured - s.shown) * k));
    if (s.done && s.measured - s.shown < 0.004) s.shown = 1;
    const pct = Math.round(s.shown * 100);
    if (num && num.textContent !== String(pct)) num.textContent = String(pct);
    el.setAttribute('aria-valuenow', String(pct));
    if (line) line.style.transform = `scaleX(${s.shown})`;
    // slow connection: say so, with real numbers
    if (s.stage === 'download' && !s.failed && noteEl) {
      const idle = (now - s.lastBytesAt) / 1000;
      noteEl.hidden = idle < SLOW_S;
      if (!noteEl.hidden) noteEl.textContent = `Slow connection: ${(s.bytes / 1048576).toFixed(1)} of ${(s.total / 1048576).toFixed(0)} MB received, still downloading`;
    } else if (noteEl && !s.failed) noteEl.hidden = true;
    if (s.done && s.shown >= 1) { reveal(); return; }
    raf = requestAnimationFrame(frame);
  }

  function reveal() {
    el.dataset.state = 'leaving';
    const ms = reducedMotion ? 200 : 900;
    setTimeout(() => { el.hidden = true; el.dataset.state = 'gone'; resolveDone(); }, ms);
  }

  if (stageEl) stageEl.textContent = LABEL.download;
  el.hidden = false;
  raf = requestAnimationFrame(frame);

  return {
    finished,
    // events from stageD.js (download bytes, per-file parse, materials)
    progress(ev) {
      if (ev.stage === 'download') {
        if (ev.loaded > s.bytes) s.lastBytesAt = performance.now();
        s.bytes = ev.loaded; s.total = Math.max(s.total, ev.total || 0);
        // Show which partition is currently loading (site, ground, upper)
        if (stageEl && ev.partition && PARTITION_LABEL[ev.partition]) {
          stageEl.textContent = PARTITION_LABEL[ev.partition];
        }
        if (s.total && s.bytes >= s.total) setStage('parse');
      } else if (ev.stage === 'parsed') {
        s.files = ev.of; s.parsed = Math.max(s.parsed, 0) + 1;
        if (s.stage === 'download') setStage('parse');
        if (s.parsed >= s.files) setStage('materials');
      } else if (ev.stage === 'materials') setStage('materials');
    },
    shaders(fraction) { setStage('shaders'); s.compiled = Math.max(s.compiled, Math.min(1, fraction)); },
    ready() { setStage('ready'); s.done = true; s.measured = 1; },
    // also used after the loader has left (a graphics context lost for the second time)
    fail(message, title = 'The house did not load') {
      s.failed = true;
      cancelAnimationFrame(raf);
      el.hidden = false;
      el.dataset.state = 'failed';
      if (stageEl) stageEl.textContent = title;
      if (noteEl) { noteEl.hidden = false; noteEl.textContent = message; }
      if (retry) retry.hidden = false;
    },
    get value() { return s.shown; },
    get stage() { return s.stage; },
  };
}
