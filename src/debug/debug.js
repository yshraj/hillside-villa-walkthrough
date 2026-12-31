// Debug overlay, enabled with ?debug=1. Shows the state the tests and the mission's
// checks rely on: viewpoint, floor level, pose and render counters.
import { initPerfOverlay } from './perf-overlay.js';

export function initDebug(app) {
  const params = new URLSearchParams(window.location.search);
  const enabled = params.has('debug');
  const perfOverlay = initPerfOverlay(); // handles ?debug=perf internally
  const el = document.getElementById('debug');
  if (!enabled && !perfOverlay) return { enabled: false, update() {} };
  if (enabled && el) el.hidden = false;
  let frames = 0;
  let acc = 0;
  let fps = 0;
  // Track hero tree count - resolves when trees finish loading
  let heroTreeCount = null;
  app.heroTrees?.then((result) => {
    if (result) heroTreeCount = result.count + result.near;
  });
  return {
    enabled: enabled || Boolean(perfOverlay),
    update(dt) {
      // Update perf overlay if active
      if (perfOverlay) {
        perfOverlay.update(dt, app.renderer, app.camera, app.qualityManager, { heroTreeCount });
      }
      // Update standard debug overlay if ?debug=1 (not ?debug=perf)
      if (!enabled || !el) return;
      frames++;
      acc += dt;
      if (acc >= 0.5) {
        fps = frames / acc;
        frames = 0;
        acc = 0;
      }
      const p = app.rig.pose;
      const info = app.renderer.info.render;
      el.textContent = [
        `view   ${app.rig.currentId ?? '-'}${app.rig.tweening ? ' (moving)' : ''}`,
        `level  ${app.walker.level}  elev ${app.walker.elev.toFixed(2)} m`,
        `pos    x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  eye ${p.eyeZ.toFixed(2)}`,
        `look   yaw ${(p.yaw * 180 / Math.PI).toFixed(1)}  pitch ${(p.pitch * 180 / Math.PI).toFixed(1)}  fov ${p.fov.toFixed(1)}`,
        `light  ${app.lighting.mode}   finish ${app.state.finish}`,
        `library ${app.state.library}`,
        `draw   ${info.calls} calls  ${info.triangles} tris  fps ${fps.toFixed(0)}`,
      ].join('\n');
    },
  };
}
