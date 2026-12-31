// App entry. Builds the scene, runs the frame loop, and exposes one API (window.villa)
// for the UI, the debug overlay and the end-to-end tests.
import { shareMaterials } from './scene/share-materials.js';
import * as THREE from 'three';
import { VIEWPOINTS, VIEWPOINT_BY_ID } from './data/viewpoints.js';
import { MOVE } from './data/constants.js';
import { createLighting } from './scene/environment.js';
import { applyFinish, FINISHES } from './scene/finishes.js';
import { CameraRig, transitionSeconds, applyPose } from './camera/rig.js';
import { Walker } from './movement/walker.js';
import { levelOfZ, rampAt } from './movement/walker.js';
import { WALK } from './data/stage-d-walk.js';
import { forwardPlan, rightPlan, DEG, threeRotationY } from './camera/angles.js';
import { Input } from './input/input.js';
import { Panorama } from './camera/panorama.js';
import { initUI } from './ui/ui.js';
import { currentMode, PERMITS } from './core/modes.js';
import { AudioManager } from './audio/audio.js';
import { openingPose } from './camera/opening.js';
import { Interactions } from './interact/interactions.js';
import { createLoader } from './ui/loader.js';
import { initDebug } from './debug/debug.js';
import { STAGE_D } from './data/stage-d-data.js';
import { installStageD } from './data/stage-d-install.js';
import { loadStageD } from './scene/stageD.js';
import { loadLightmaps, LM_UNIFORMS } from './scene/lightmaps.js';
import { buildSurroundings, ISL, CENTER, ROAD, SEA_Y } from './scene/surroundings.js';
import { loadHeroTrees } from './scene/hero-trees.js';
import { RenderPipeline, detectTier } from './render/pipeline.js';
import { getQualityManager } from './render/quality-manager.js';
import { createRenderGate } from './render/idle.js';
import './render/light-skip.js';
import { createWater } from './scene/water.js';
import { applySurfaceDetail } from './scene/surface-detail.js';
import { applyFabricDetail, FAB_GAIN } from './scene/fabric-detail.js';
import { loadProps } from './scene/props.js';
import { planRoute, buildWalk } from './movement/route.js';
import { createFrameClock } from './movement/clock.js';

// Floor height under each viewpoint, measured from the Blender scene (tools/walk).
const floorOf = (vp) => WALK.viewFloor[vp.id] ?? 0;
// The app shows the Stage D model (the supplied GLB, rebuilt in the design frame). Default since 2026-12-20.
// Three floor partitions, each KTX2 and under the 25 MiB per-file limit (see tools/blender/export_partition.py).
const STAGE_D_URLS = ['assets/stageD/stageD-site.ktx2.glb', 'assets/stageD/stageD-ground.ktx2.glb', 'assets/stageD/stageD-upper.ktx2.glb'];
installStageD(STAGE_D);

const canvas = document.getElementById('view');
// The tier is chosen before the context is created: medium and high draw the scene into their own targets and smooth edges
// there, so multisampling the canvas as well would only cost memory. The low tier draws straight to the canvas and needs it.
const probe = document.createElement('canvas').getContext('webgl2');
const tierChoice = probe ? detectTier({ getContext: () => probe }) : { tier: 'low', why: 'no WebGL2 probe' };
probe?.getExtension('WEBGL_lose_context')?.loseContext();
// No preserveDrawingBuffer: captures read the canvas in the same task as the render.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: tierChoice.tier === 'low' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
// ACES. AgX was tested (2026-12-20): it reads flatter and greyer in the living room at the current exposures.
// ?tonemap=agx|neutral switches the operator for comparisons only (docs/glb-villa/RENDERING_TECHNIQUES_12.md); ACES is the shipped default.
const TONEMAPS = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, none: THREE.NoToneMapping }; // none: linear output, for the Blender calibration (R0b)
renderer.toneMapping = TONEMAPS[new URLSearchParams(location.search).get('tonemap')] ?? THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// Everything that casts a shadow is static, so the shadow map is rendered once per lighting change instead of every frame.
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 2500);
const captureCamera = new THREE.PerspectiveCamera(60, 1, 0.05, 2500);

// Initialize QualityManager with the detected tier
const qualityManager = getQualityManager(tierChoice.tier);
qualityManager._detectionReason = tierChoice.why;
qualityManager._autoDetected = tierChoice.why !== 'url';
// Check ?adaptive=0 to disable adaptive resolution scaling
if (new URLSearchParams(location.search).get('adaptive') === '0') {
  qualityManager.setAdaptiveEnabled(false);
}

// URL param ?quality= takes precedence, then localStorage, then auto-detection
// URL detection is handled in detectTier() so we only need to check localStorage here
const urlQuality = new URLSearchParams(location.search).get('quality');
if (!urlQuality) {
  const savedQuality = localStorage.getItem('villa-quality');
  if (savedQuality && ['low', 'medium', 'high'].includes(savedQuality)) {
    qualityManager.setTier(savedQuality, true); // mark as manual override
    qualityManager._detectionReason = 'localStorage';
  }
}

const pipeline = new RenderPipeline(renderer, scene, camera, qualityManager.tier);
pipeline.reason = qualityManager._detectionReason;
const lighting = createLighting(renderer, scene, qualityManager);
const surroundings = buildSurroundings(scene, renderer);
// Scanned trees (about 23 MB of GLB) load after the loader has left the screen, so the villa itself gets the whole connection
// first (Phase 7 perf: a slow link otherwise shares its bandwidth with trees nobody can see yet). A failure leaves the blob trees
// in place and is reported, not thrown (state.heroTrees). api.heroTrees is a promise from the start; it settles when they load.
let startHeroTrees = () => {};
const heroTrees = new URLSearchParams(location.search).get('trees') === '0' ? Promise.resolve(null)
  : new Promise((resolve) => {
    let started = false;
    startHeroTrees = () => {
      if (started) return; started = true;
      loadHeroTrees({ scene, renderer, surroundings, foliageLight: surroundings.foliageLight, tier: pipeline.tier, frame: { ISL, CENTER, ROAD, SEA_Y }, compile: (o) => pipeline.compile(o) })
        .catch((e) => { console.warn('hero trees failed to load', e); return null; }).then(resolve);
    };
  });

const rig = new CameraRig(camera);
const walker = new Walker();
const panorama = new Panorama(renderer, scene);
const audio = new AudioManager();
let poolWater = null;
const state = { finish: 0, library: 'loading', libraryReport: [] };

// Start on the street view: the approach viewpoint stands under the oak canopy (design position, see doc 28).
const start = VIEWPOINT_BY_ID.street;
rig.setFromViewpoint(start);
walker.teleport(start.x, start.y, floorOf(start));
applyPose(camera, rig.pose);

// A raised establishing shot (eye well above standing height) is held until the visitor first moves or looks, then the
// eye eases down to walking height.
const RAISED = 1.8;
// Only the street view is a raised establishing shot; the other views start at standing eye height.
const isEstablishing = (vp) => vp.id === 'street' && vp.eyeZ - floorOf(vp) > RAISED;
let hold = isEstablishing(start);
if (hold) walker.eye = start.eyeZ;
// Phase 7 opening: the camera shows the whole villa and car from a pulled-back pose (camera/opening.js) while the walker stands
// at the street start; the first move dollies the view in to the walker's own eye. ?opening=0 starts at the walker as before.
let overview = new URLSearchParams(location.search).get('opening') !== '0';
let dolly = 1;                                   // 0..1 progress of the dolly-in; 1 = finished
const ovCam = new THREE.PerspectiveCamera();
const smoothstep = (t) => t * t * (3 - 2 * t);
if (overview) hold = true;

let ui = null;
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const mode = () => currentMode({ gallery: Boolean(ui?.galleryOpen), panorama: panorama.active, flight: rig.tweening, intro: hold });
// Escape recovers from any interruptible mode: closes panels, the gallery and the 360 view, and ends a flight at its destination.
const input = new Input(canvas, () => {
  ui?.closeAll();
  closePanorama();
  ui?.setPanoramaLabel(false);
  rig.finishTween();
});
input.blocked = () => Boolean(ui?.covered);
// Phase 6: a guided walk runs on its own for up to half a minute. A tap or click on the view ends it at its destination,
// as the walking keys and Escape do, so a phone without a keyboard can always stop it (WCAG 2.2.2).
canvas.addEventListener('pointerdown', () => { if (mode() === 'flight') rig.finishTween(); });
const interactions = new Interactions({ scene, camera, canvas, walker, audio, reducedMotion });
interactions.canInteract = () => ['walk', 'intro'].includes(mode());
// ?fps=max uses every tick of a fast screen (for comparisons and tools)
const clock = createFrameClock(MOVE.maxDt, new URLSearchParams(location.search).get('fps') !== 'max');
document.addEventListener('visibilitychange', () => clock.reset());

// The first-impression card: says where the entrance is and how to move, until the visitor first moves or chooses a place.
const introEl = document.getElementById('intro-hint');
const touchFirst = window.matchMedia?.('(pointer: coarse)').matches;
function showIntro() {
  if (!introEl || introDone) return;
  document.getElementById('intro-text').textContent = touchFirst
    ? 'The entrance is up the steps ahead. Drag on the left of the screen to walk and on the right to look around, or tap Walk inside.'
    : 'The entrance is up the steps ahead. Press W to walk and drag to look around, or choose Walk inside. Press ? for all controls.';
  introEl.hidden = false;
  introEl.classList.remove('gone');
  setTimeout(hideIntro, 16000);
}
let introDone = false;
function hideIntro() {
  if (!introEl || introDone) return;
  introDone = true;
  introEl.classList.add('gone');
  setTimeout(() => { introEl.hidden = true; }, 600);
}

function goTo(id, opts = {}) {
  hideIntro();
  const vp = VIEWPOINT_BY_ID[id];
  if (!vp) throw new Error(`unknown viewpoint ${id}`);
  // Any new destination replaces what is on screen: the gallery and the 360 view close, a running flight is retargeted.
  ui?.closeGallery();
  if (panorama.active) {
    closePanorama();
    ui?.setPanoramaLabel(false);
  }
  // Already standing at this viewpoint (not just "last sent here"): nothing to do.
  if (rig.currentId === id && !rig.tweening && Math.hypot(walker.x - vp.x, walker.y - vp.y) < 0.3) {
    opts.onDone?.();
    return;
  }
  // Phase 6: a guided walk along the walk graph (route.js) instead of a straight flight through walls, slabs and furniture.
  // Reduced motion, or a destination with no walkable route, is a short fade cut: the camera never flies through geometry.
  const arrive = () => {
    walker.teleport(vp.x, vp.y, floorOf(vp));
    walker.eye = vp.eyeZ; // the walker's eye filter eases from the viewpoint's eye height to walking height (no snap)
    hold = isEstablishing(vp);
    overview = false; dolly = 1;
    if (hold) walker.eye = vp.eyeZ;
    ui?.onView(vp);
    opts.onDone?.();
  };
  const instant = reducedMotion?.matches || (opts.seconds !== undefined && opts.seconds < 0.5);
  const tw = rig.tween;
  const fromFoot = tw?.track ? (rig.upcoming(0.05)[0]?.footZ ?? walker.z) : walker.z;
  const route = instant ? null : planRoute({ x: rig.pose.x, y: rig.pose.y, z: fromFoot }, { x: vp.x, y: vp.y, z: floorOf(vp) });
  state.lastRoute = route ? { length: +route.length.toFixed(2), from: rig.currentId, to: id } : { length: null, from: rig.currentId, to: id, cut: true };
  if (!route) {
    rig.cancelTween();
    fadeCut(instant && (reducedMotion?.matches || opts.seconds < 0.1) ? 0 : 0.22, () => { rig.setFromViewpoint(vp); arrive(); });
    return;
  }
  const walk = buildWalk(route, rig.pose, vp);
  if (opts.seconds !== undefined) { const k = opts.seconds / Math.max(0.01, walk.seconds); for (const f of walk.track) f.t *= k; }
  state.lastRoute.seconds = +(walk.track[walk.track.length - 1].t).toFixed(2);
  ui?.onWalk?.(vp);
  rig.followTrack(walk.track, vp, arrive);
}

// A short fade to black and back around an instant move (seconds 0: a plain cut, used for reduced motion and tests).
const fadeEl = document.getElementById('fade');
let fadeTimer = 0;
function fadeCut(seconds, move) {
  clearTimeout(fadeTimer);
  if (!fadeEl || seconds <= 0) { move(); return; }
  fadeEl.style.transitionDuration = `${seconds}s`;
  fadeEl.classList.add('on');
  fadeTimer = setTimeout(() => { move(); fadeEl.classList.remove('on'); }, seconds * 1000);
}

// Walk inside: the reference's route from the street to the living room is the entrance court.
function walkInside() {
  goTo('entry', { onDone: () => goTo('living') });
}

// 360-degree look-around from the walker's eye position. Not available during a viewpoint transition.
function openPanorama() {
  if (rig.tweening) return false;
  panorama.open({ x: walker.x, y: walker.y, eyeZ: walker.eyeZ, yaw: rig.pose.yaw });
  return true;
}

function closePanorama() {
  if (panorama.active) panorama.close();
}

function setFinish(i) {
  state.finish = i;
  applyFinish(scene, FINISHES[i]);
}

function setQuality(t) {
  pipeline.setTier(t);
  qualityManager.setTier(t, true); // mark as manual override
  lighting.setShadowTier(t);
  renderer.shadowMap.needsUpdate = true;
  poolWater?.setTier(t);
}

function setLighting(name) {
  lighting.setMode(name);
  ui?.setLightingLabel(name);
}

// Renders one viewpoint from this model into a data URL, at the current canvas size.
function capture(id) {
  const vp = VIEWPOINT_BY_ID[id];
  captureCamera.aspect = canvas.width / canvas.height;
  captureCamera.updateProjectionMatrix();
  applyPose(captureCamera, {
    x: vp.x, y: vp.y, eyeZ: vp.eyeZ, yaw: vp.yaw * DEG, pitch: vp.pitch * DEG, fov: vp.fov,
  });
  poolWater?.update(0, captureCamera);
  surroundings.updateLight(lighting.sun);
  pipeline.render(captureCamera);
  const url = canvas.toDataURL('image/jpeg', 0.9);
  pipeline.render(camera);
  return url;
}


// Render on demand (render/idle.js): which ticks need a new picture.
const gate = createRenderGate();
let warm = false; // false while the loader is up and the shaders are still compiling: nothing is worth drawing yet
const invalidate = () => gate.invalidate(performance.now());
const drawn = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 0, lighting: '' };
const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4();
let waterBox = null;
// Adaptive resolution frame time tracking
let lastFrameStart = 0;
function cameraMoved() {
  if (drawn.p.distanceToSquared(camera.position) < 1e-10 && 1 - Math.abs(drawn.q.dot(camera.quaternion)) < 1e-10 && drawn.fov === camera.fov) return false;
  drawn.p.copy(camera.position); drawn.q.copy(camera.quaternion); drawn.fov = camera.fov;
  return true;
}
function waterInView() {
  if (!waterBox || reducedMotion?.matches) return false;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return frustum.intersectsBox(waterBox);
}

// Key of the room rectangle under the walker (walker level indexes STAGE_D.rooms), for the window lights.
function roomKeyAt(level, x, y) {
  const rooms = STAGE_D.rooms[String(level)] || [];
  const hit = rooms.find(({ rect }) => x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]);
  return hit ? hit.rect.join(',') : null;
}

// Renders an arbitrary pose (degrees for yaw, pitch and fov) into a PNG data URL; used by the 24-view audit.
function capturePose(p) {
  captureCamera.aspect = canvas.width / canvas.height;
  captureCamera.updateProjectionMatrix();
  applyPose(captureCamera, { x: p.x, y: p.y, eyeZ: p.eyeZ, yaw: p.yaw * DEG, pitch: p.pitch * DEG, fov: p.fov });
  const fz = p.floorZ ?? WALK.viewFloor[p.id] ?? 0;
  const rk = roomKeyAt(levelOfZ(fz), p.x, p.y);
  lighting.setWindowRoom(rk);
  lighting.setViewer(p.x, p.y, fz, rk !== null);
  lighting.tick(0, true);
  poolWater?.update(0, captureCamera);
  surroundings.updateLight(lighting.sun);
  pipeline.render(captureCamera);
  const url = canvas.toDataURL('image/png');
  pipeline.render(camera);
  return url;
}

// Footstep surface class under (x, y) at foot height z: the floor layer nearest z, from the Blender material (g s t w).
function surfaceAt(x, y, z) {
  const key = `${Math.floor(x / WALK.cell)},${Math.floor(y / WALK.cell)}`;
  const layers = WALK.cells[key];
  const codes = WALK.surf?.[key];
  if (!layers || !codes) return 's';
  let best = 0;
  for (let i = 1; i < layers.length; i++) if (Math.abs(layers[i] - z) < Math.abs(layers[best] - z)) best = i;
  return codes[best] || 's';
}

function frame(now) {
  // Record frame start for adaptive resolution timing
  const frameStart = performance.now();
  
  let active = false, animating = false;
  const dt = clock.tick(now);
  if (dt === null) return;   // input keeps accumulating for the next one
  const io = input.consume();
  const it = input.intent();
  // During a guided walk the camera, not the parked walker, is where the visitor is: lighting, audio and the UI follow it.
  const tfv = rig.tweening && rig.tween?.track ? rig.upcoming(0)[0] : null;
  const vx = tfv ? tfv.x : walker.x, vy = tfv ? tfv.y : walker.y;
  const roomKey = roomKeyAt(tfv ? levelOfZ(tfv.footZ) : walker.level, vx, vy);
  if (roomKey !== state.roomKey) { state.roomKey = roomKey; document.body.classList.toggle('inside', roomKey !== null); }
  lighting.setWindowRoom(roomKey);
  lighting.setViewer(vx, vy, tfv ? tfv.footZ : walker.eyeZ - 1.5, roomKey !== null);
  lighting.tick(dt);
  poolWater?.update(dt, camera);
  surroundings.updateLight(lighting.sun);
  if (audio.enabled) {
    const fw = forwardPlan(rig.pose.yaw);
    audio.setListener(vx, vy, tfv ? tfv.eyeZ : walker.eyeZ, fw.x, fw.y);
    audio.setBed(roomKey !== null ? 'interior' : 'exterior');
  }

  if (panorama.active) {
    invalidate();   // the view behind is stale when it closes
    // Look-around: drag and wheel rotate and zoom the skybox; walking keys are ignored while it is open.
    const k = (panorama.fov * DEG) / Math.max(1, canvas.clientHeight);
    if (io.dx || io.dy) panorama.look(io.dx * k, -io.dy * k);
    if (io.wheel) panorama.zoom(Math.exp(io.wheel * MOVE.wheelZoomK));
    panorama.render(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    debug.update(dt);
    return;
  }

  const m = mode();
  const permit = PERMITS[m];
  if (!permit.walk && !(m === 'flight')) { it.fwd = 0; it.strafe = 0; it.turn = 0; it.pitch = 0; }
  if (permit.skipsFlight && (it.fwd || it.strafe || it.turn || it.pitch)) {
    // Walking keys during a flight end it at the destination; the visitor then walks from there.
    rig.finishTween();
  }
  active = Boolean(it.fwd || it.strafe || it.turn || it.pitch || io.dx || io.dy || io.wheel);
  if (hold && active) {
    hideIntro();
    hold = false;
    walker.eye = rig.pose.eyeZ;
    if (overview) { overview = false; dolly = reducedMotion?.matches ? 1 : 0; }
  }
  if (!rig.tweening && !hold) {
    const fovRad = rig.pose.fov * DEG;
    if (io.dx || io.dy) {
      const k = fovRad / Math.max(1, canvas.clientHeight);
      rig.addLook(io.dx * k, -io.dy * k);
    }
    if (it.turn || it.pitch) {
      rig.addLook(it.turn * MOVE.turnRate * dt, it.pitch * MOVE.pitchRate * dt);
    }
    // Wanted velocity (analog) in the plan frame; the walker eases toward it and handles collision and floors.
    const speed = it.run ? MOVE.runSpeed : MOVE.walkSpeed;
    const f = forwardPlan(rig.pose.yaw);
    const r = rightPlan(rig.pose.yaw);
    const px = walker.x;
    const py = walker.y;
    walker.update(dt, (f.x * it.fwd + r.x * it.strafe) * speed, (f.y * it.fwd + r.y * it.strafe) * speed);
    audio.footsteps(Math.hypot(walker.x - px, walker.y - py), it.run, surfaceAt(walker.x, walker.y, walker.z), dt, rampAt(walker.x, walker.y, walker.z, 0.3) !== null);
    if (io.wheel) rig.zoom(Math.exp(io.wheel * MOVE.wheelZoomK));
    rig.pose.x = walker.x;
    rig.pose.y = walker.y;
    rig.pose.eyeZ = walker.eyeZ;
  } else if (io.wheel && !hold) {
    rig.zoom(Math.exp(io.wheel * MOVE.wheelZoomK));
  }

  if (rig.tween?.track) {
    interactions.openAhead(rig.upcoming(1.4));
    const tf = rig.upcoming(0.05)[0];
    if (tf && audio.enabled && state.walkPrev) audio.footsteps(Math.hypot(tf.x - state.walkPrev.x, tf.y - state.walkPrev.y), false, surfaceAt(tf.x, tf.y, tf.footZ), dt, rampAt(tf.x, tf.y, tf.footZ, 0.3) !== null);
    state.walkPrev = tf;
  } else state.walkPrev = null;
  {
    const fw = forwardPlan(rig.pose.yaw);
    // a swinging door changes what the sun lights, so the (otherwise static) shadow map is redrawn while one moves
    animating = interactions.update(dt, { x: walker.x, y: walker.y, z: walker.z, fx: fw.x, fy: fw.y });
    if (animating) renderer.shadowMap.needsUpdate = true;
  }
  rig.update(dt);
  rig.apply();
  if (overview && rig.currentId !== start.id) { overview = false; dolly = 1; }   // placed somewhere else (a test, a jump): no overview
  if (overview || dolly < 1) {
    const o = openingPose(camera.aspect);
    ovCam.position.set(o.x, o.eyeZ, -o.y);
    ovCam.rotation.order = 'YXZ';
    ovCam.rotation.set(o.pitch, threeRotationY(o.yaw), 0);
    if (!overview) dolly = Math.min(1, dolly + dt / 1.8);
    const k = overview ? 0 : smoothstep(dolly);
    camera.position.lerpVectors(ovCam.position, camera.position, k);
    camera.quaternion.slerpQuaternions(ovCam.quaternion, camera.quaternion, k);
    const fov = o.fov + (camera.fov - o.fov) * k;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
  const lightState = `${lighting.mode}|${state.roomKey}|${state.finish}|${pipeline.tier}|${Boolean(pipeline.composer)}`;
  const moved = cameraMoved();
  const moving = moved || active || animating || rig.tweening || (!overview && dolly < 1) || lighting.transitioning || lightState !== drawn.lighting;
  drawn.lighting = lightState;
  if (warm && gate.due(performance.now(), { moving, water: waterInView(), hidden: ui?.covered })) pipeline.render(camera);
  
  // Adaptive resolution: record frame time and adjust pixel ratio if needed
  if (warm && lastFrameStart > 0) {
    const frameTime = frameStart - lastFrameStart;
    const { shouldDowngrade, shouldUpgrade } = qualityManager.recordFrameTime(frameTime);
    
    if (shouldDowngrade) {
      const prevRatio = qualityManager.currentPixelRatio;
      if (qualityManager.adjustPixelRatio(-1)) {
        const newRatio = qualityManager.getEffectivePixelRatio();
        renderer.setPixelRatio(newRatio);
        pipeline.setSize(window.innerWidth, window.innerHeight);
        if (typeof console !== 'undefined' && import.meta.env?.DEV) {
          console.log(`[Adaptive] Pixel ratio downgraded: ${prevRatio.toFixed(2)} → ${newRatio.toFixed(2)}`);
        }
      }
    } else if (shouldUpgrade) {
      const prevRatio = qualityManager.currentPixelRatio;
      if (qualityManager.adjustPixelRatio(1)) {
        const newRatio = qualityManager.getEffectivePixelRatio();
        renderer.setPixelRatio(newRatio);
        pipeline.setSize(window.innerWidth, window.innerHeight);
        if (typeof console !== 'undefined' && import.meta.env?.DEV) {
          console.log(`[Adaptive] Pixel ratio upgraded: ${prevRatio.toFixed(2)} → ${newRatio.toFixed(2)}`);
        }
      }
    }
  }
  lastFrameStart = frameStart;
  
  debug.update(dt);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  pipeline.setSize(window.innerWidth, window.innerHeight);
  invalidate();   // resizing clears the canvas
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const api = {
  THREE,
  renderer,
  pipeline,
  qualityManager,
  get water() { return poolWater; },
  heroTrees,
  lmUniforms: LM_UNIFORMS,
  fabricGain: FAB_GAIN,
  captureCamera, // the pose camera capturePose() renders with (tools raycast from it)
  scene,
  camera,
  rig,
  walker,
  lighting,
  audio,
  interactions,
  surroundings,
  state,
  viewpoints: VIEWPOINTS,
  goTo,
  walkInside,
  invalidate, // tools that change the scene directly call this to redraw at once
  setFinish,
  setLighting,
  setQuality,
  openPanorama,
  closePanorama,
  panorama,
  capture,
  capturePose,
  // ready: the model has loaded (or failed) and the loader has left the screen
  get ready() {
    return state.library !== 'loading' && state.loaderGone === true;
  },
};
window.villa = api;

ui = initUI(api);
const debug = initDebug(api);
ui.onView(start);
lighting.onSky = invalidate;
// A lost context cannot be refilled from released data: load the page again (three.js alone would restore a blank house).
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
// One automatic reload per tab: a device that keeps losing the context must not loop. After that, say so and offer a retry.
canvas.addEventListener('webglcontextrestored', () => {
  let reloaded = true; // no storage: do not risk a loop
  try { reloaded = Boolean(sessionStorage.getItem('villa-context-reload')); sessionStorage.setItem('villa-context-reload', '1'); } catch { /* storage blocked */ }
  if (!reloaded) location.reload();
  else loader.fail('The graphics device was reset again. Close other tabs or apps, then try again.', 'The view stopped');
});
renderer.setAnimationLoop(frame);

// The model loads after the first frame, under the full-screen loader (src/ui/loader.js), which counts measured stages.
const loader = createLoader(document.getElementById('loading'), { reducedMotion: Boolean(reducedMotion?.matches) });
state.loaderGone = false;
loader.finished.then(() => { state.loaderGone = true; });
const onLoadProgress = (ev) => loader.progress(ev);
const STAGE_D_BYTES = ['site', 'ground', 'upper'].map((k) => WALK.meta?.glbs?.[k]?.bytes || 0);
// Sync check: the collision data records the byte size of each GLB it was generated against. A mismatch means the model was
// re-exported without regenerating src/data/stage-d-walk.js, so the visitor could walk through walls or be blocked by air.
state.walkSync = 'unchecked';
// (a host that compresses .glb on the wire reports the compressed length: that cannot be compared, so it is not)
Promise.all(STAGE_D_URLS.map((u) => fetch(u, { method: 'HEAD' }).then((r) => (r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length'))))))
  .then((sizes) => {
    const want = Object.values(WALK.meta?.glbs ?? {}).map((g) => g.bytes);
    const known = sizes.every((n) => n > 0);
    state.walkSync = !WALK.meta ? 'no-stamp' : !known ? 'unchecked' : sizes.every((n, i) => n === want[i]) ? 'ok' : 'MISMATCH';
    if (state.walkSync === 'MISMATCH') console.warn('Collision data is out of date for the served GLBs (regenerate with tools/walk/run.sh)', sizes, want);
  })
  .catch(() => { state.walkSync = 'unchecked'; });
// R3 baked indirect light (sidecar PNG atlases). ?lightmaps=0 skips them; a failure falls back to the pre-R3 lighting.
const lightmaps = new URLSearchParams(location.search).get('lightmaps') === '0' ? null
  : loadLightmaps(renderer).catch((e) => { console.warn('lightmaps failed to load', e); return null; });
// ?retain=1 keeps the CPU copies of the geometry and textures, for tools that raycast or read the whole model.
let releaseGeometry = null;
const loaded = loadStageD(scene, renderer, STAGE_D_URLS, STAGE_D.frame.root_translation, onLoadProgress, { merge: new URLSearchParams(location.search).get('merge') !== '0', lightmaps, bytes: STAGE_D_BYTES, release: new URLSearchParams(location.search).get('retain') !== '1' }).then((r) => {
  releaseGeometry = r.releaseGeometry;
  state.libraryReport = [{ id: 'stageD', ok: true, meshes: r.meshes, corrected: r.corrected, merge: r.merge }];
  state.lightmaps = r.lightmaps || null;
  lighting.lightmapActive = Boolean(r.lightmaps && r.lightmaps.meshes > 0);
  state.sharedMaterials = shareMaterials(r.root);
  r.root.traverse((o) => { const m = o.isMesh && !Array.isArray(o.material) ? o.material : null; if (m && /^P6_bulb/.test(m.name) && !lighting.bulbs.includes(m)) lighting.bulbs.push(m); });
  const water = r.root.getObjectByName('Water_Water_0');
  if (water) {
    poolWater = createWater(scene, lighting, { tier: pipeline.tier, reduced: Boolean(reducedMotion?.matches) });
    camera.userData.gateReflection = true;
    if (poolWater) poolWater.onReveal = () => invalidate();
    const b = new THREE.Box3().setFromObject(water);
    lighting.placePoolLight((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
    waterBox = b;
  }
  return `stage D model, ${r.meshes} meshes`;
});
loaded
  .then(async (label) => {
    state.interactives = interactions.attach();
    state.library = label;
    if (new URLSearchParams(location.search).get('detail') !== '0') state.surfaceDetail = applySurfaceDetail(scene);
    if (new URLSearchParams(location.search).get('fabric') !== '0') state.fabricDetail = applyFabricDetail(scene, renderer);
    // Shader warm-up: compile what the first frames need under the loader instead of stalling the first walk frames
    // (KHR_parallel_shader_compile where the browser has it). It runs after the material patches above and against the
    // tier's render target with the sky in place, or every program would be built a second time. Nothing is drawn behind
    // the loader meanwhile (a first draw compiles everything at once, on the main thread). Bounded: a slow or software GPU
    // must not hold the visitor at the loader; what has not compiled by then compiles on first use.
    loader.shaders(0);
    const t0 = performance.now();
    const WARM_LIMIT_MS = 12000;
    let timer;
    const limit = new Promise((res) => { timer = setTimeout(() => { state.shaderWarm = 'timeout'; res(); }, WARM_LIMIT_MS); });
    try {
      await Promise.race([Promise.all([pipeline.ready(), lighting.skyReady()]).then(() => pipeline.compile(scene)), limit]);
    } catch (e) { console.warn('shader warm-up skipped', e); state.shaderWarm = 'error'; }
    clearTimeout(timer);
    state.shaderWarm ||= 'done';
    state.shaderWarmMs = Math.round(performance.now() - t0);
    loader.shaders(1);
    warm = true;
    invalidate();
    api.props = new URLSearchParams(location.search).get('props') === '0' ? Promise.resolve(null)
      : loadProps({ scene, root: scene.getObjectByName('stageD'), compile: (o) => pipeline.compile(o) }).then((r) => { renderer.shadowMap.needsUpdate = true; return r; }).catch((e) => { console.warn('props failed to load', e); return null; });
    // the props were the last thing to raycast the house: its vertex data now lives on the GPU only
    api.props.then(() => { state.released = releaseGeometry?.() ?? null; invalidate(); });
    renderer.shadowMap.needsUpdate = true;
    lighting.preloadSkies();
  })
  .then(() => {
    // one walk frame drawn behind the loader before it leaves
    requestAnimationFrame(() => requestAnimationFrame(() => loader.ready()));
    return loader.finished;
  })
  .then(() => { startHeroTrees(); showIntro(); })
  .catch((err) => {
    startHeroTrees();
    warm = true;
    state.library = `failed: ${err.message}`;
    console.error(err);
    loader.fail(`${err.message}. Check the connection and try again.`);
    state.loaderGone = true;
  });
