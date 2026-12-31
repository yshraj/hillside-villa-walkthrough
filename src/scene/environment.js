// Lighting for the four modes (Daylight, Golden hour, Dusk, Night).
//
// Each mode has its own Poly Haven CC0 sky (public/assets/env, see docs/glb-villa/ASSET_ATTRIBUTIONS.md). The sky is the
// background and, through PMREM, the image-based light. The directional light (sun or moon) is aimed along the brightest
// point of the sky so the shadows agree with the visible sun. Fog is coloured from the sky at the horizon so the terrain
// and the far hills dissolve into it.
//
// Interiors: an environment map has no occlusion, so a room would be lit like the open air. The environment and the
// hemisphere light are therefore scaled down by an "indoor" factor (eased in and out as the viewer crosses a doorway),
// and the rooms are lit by what really lights a room: window area lights (daylight) and practical lamps (dusk, night).
// The practical lamps are a fixed pool of point lights that follow the viewer to the nearest rooms. Their intensity is
// changed, never their visibility, because changing the number of lights recompiles every shader.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { WINDOWS } from '../data/window-openings.js';
import { STAGE_D } from '../data/stage-d-data.js';
import { setLightmapFrame } from './lightmaps.js';

// sunHdr: direction of the brightest point in the HDRI (equirect, three convention), measured offline.
// az: the compass azimuth (atan2(z, x) in world space) the light should come from; the sky is rotated to match.
const MODES = {
  day: {
    sky: 'qwantani_noon_puresky', sunHdr: [0.521, 0.764, 0.381], az: Math.atan2(5, -18),
    skyIntensity: 1.5, env: 1.1, indoorEnv: 0.3, exposure: 0.95,
    hemi: [0xe3ebf5, 0xa8977a, 0.5], indoorHemi: 1.05, indoorTint: [0xfff7ee, 0xe2d6c0],
    sun: [0xfff3e2, 3.4], windowLight: [0xfff1e0, 3.2],
    lamps: 0, accent: 0, fogDensity: 1.0, fogFallback: 0xaec4d6,
  },
  golden: {
    sky: 'qwantani_late_afternoon_puresky', sunHdr: [0.763, 0.327, 0.557], az: Math.atan2(-8, -34),
    skyIntensity: 0.85, env: 0.5, indoorEnv: 0.25, exposure: 0.88,
    hemi: [0xffb487, 0x6b4a33, 0.45], indoorHemi: 0.95, indoorTint: [0xffd2a0, 0xb98a5e],
    sun: [0xff8438, 5.2], windowLight: [0xffc080, 2.6],
    lamps: 0.15, accent: 0.1, fogDensity: 1.0, fogFallback: 0xd7bfa8,
  },
  dusk: {
    sky: 'qwantani_dusk_2_puresky', sunHdr: [0.792, 0.197, 0.578], az: Math.atan2(18, -30),
    skyIntensity: 0.5, env: 0.3, indoorEnv: 0.08, exposure: 0.9,
    hemi: [0x7f93c0, 0x2c2a33, 0.12], indoorHemi: 0.2, indoorTint: [0xffc890, 0x8a6a4a],
    sun: [0xff8f5c, 0.45], windowLight: [0xffc890, 0.0],
    lamps: 1.0, accent: 0.75, fogDensity: 1.0, fogFallback: 0x7c86a6,
  },
  night: {
    sky: 'qwantani_night_puresky', sunHdr: [0.706, 0.154, 0.691], az: Math.atan2(-10, 20),
    skyIntensity: 0.1, env: 0.1, indoorEnv: 0.05, exposure: 0.95,
    hemi: [0x34456b, 0x0c0f16, 0.1], indoorHemi: 0.16, indoorTint: [0xffc890, 0x6a5038],
    sun: [0x8fa8e0, 0.28], windowLight: [0xffc98a, 0.0],
    lamps: 1.35, accent: 1.2, fogDensity: 1.2, fogFallback: 0x0a0e18,
  },
};

const LAMP_POOL = 4;
const WINDOW_SLOTS = 3;         // area lights for window light: two glazing runs at most in one room (one elsewhere), and a fade between rooms
const LIGHT_FADE_S = 0.5;       // s, a window light or a practical lamp fading in or out as the viewer changes room
const LAMP_COLOR = 0xffc88a;
const lmHemiSky = new THREE.Color(), lmHemiGround = new THREE.Color(), lmSun = new THREE.Color(), lmLamp = new THREE.Color(), lmTint = new THREE.Color();
const ACCENT_SPOTS = [
  // [x, y(three), z(three), colour, base intensity, distance]; the pool light is placed at runtime
  { id: 'porch', pos: [12.6, 2.9, 3.4], color: 0xffc27a, I: 16, d: 10 },
  { id: 'forecourt', pos: [8.5, 2.4, 10.5], color: 0xffd09a, I: 12, d: 11 },
  { id: 'garden', pos: [19.5, 1.6, 12.0], color: 0xffcf99, I: 10, d: 9 },
  { id: 'terrace', pos: [16.0, 1.8, -13.0], color: 0xffd9a8, I: 12, d: 11 },
];

const lerp = (a, b, t) => a + (b - a) * t;
const cTint0 = new THREE.Color();
const cTint1 = new THREE.Color();

// Shadow memory per tier:
//   High (4096x4096): ~67 MB RGBA8 depth or ~17 MB with RedFormat colour optimization
//   Medium (2048x2048): ~17 MB RGBA8 or ~4 MB with RedFormat optimization
//   Low (disabled): 0 MB - relies on baked lightmaps from R3 for ambient occlusion
const SHADOW_TIERS = {
  low: { enabled: false, mapSize: 0, frustum: 0 },
  medium: { enabled: true, mapSize: 2048, frustum: 28 },
  high: { enabled: true, mapSize: 4096, frustum: 34 },
};

export function createLighting(renderer, scene, qualityManager = null) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);

  // Store original shadow settings for runtime tier changes
  const originalShadow = {
    mapSize: 4096,
    frustum: 34,
    bias: -0.0003,
    normalBias: 0.03,
  };

  // Determine initial shadow tier from qualityManager or default to high
  const initialTier = qualityManager?.tier || 'high';
  const shadowConfig = SHADOW_TIERS[initialTier] || SHADOW_TIERS.high;

  sun.castShadow = shadowConfig.enabled;

  // Setup shadow map only if enabled
  if (shadowConfig.enabled) {
    const mapSize = shadowConfig.mapSize;
    const frustum = shadowConfig.frustum;
    sun.shadow.mapSize.set(mapSize, mapSize);
    Object.assign(sun.shadow.camera, { left: -frustum, right: frustum, top: frustum, bottom: -frustum, near: 1, far: 160 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = originalShadow.bias;
    sun.shadow.normalBias = originalShadow.normalBias;
    // PCF samples only the depth texture, but three allocates an RGBA8 colour attachment beside it (67 MB at 4096). Build the
    // target it would build (WebGLShadowMap, PCFShadowMap) with a one-channel colour attachment instead (17 MB at 4096, ~4 MB at 2048).
    const map = new THREE.WebGLRenderTarget(mapSize, mapSize, { format: THREE.RedFormat });
    map.depthTexture = new THREE.DepthTexture(mapSize, mapSize, THREE.UnsignedIntType);
    map.depthTexture.compareFunction = THREE.LessEqualCompare;
    map.depthTexture.minFilter = map.depthTexture.magFilter = THREE.LinearFilter;
    sun.shadow.map = map;
  }

  const target = new THREE.Object3D();
  target.position.set(13, 0, -6);
  scene.add(target);
  sun.target = target;
  scene.add(hemi, sun);

  // R8: aerial perspective starts inside the plot (the original's haze starts at 24 m); the far end is unchanged, so the
  // horizon and the hills keep their look. Interiors stay clear (rooms are under 28 m deep).
  const FOG_NEAR = 28, FOG_FAR = 520;
  scene.fog = new THREE.Fog(0xaec4d6, FOG_NEAR, FOG_FAR);

  // Window area lights: the runs of exterior glazing of the viewer's room are lit. Phase 7: a fixed set of WINDOW_SLOTS
  // area lights, always in the scene (a changing light count recompiles every lit material: a hitch at each doorway), each
  // carrying one glazing run and a level that fades. Entering a room fades its windows in on free slots while the last
  // room's fade out on theirs.
  RectAreaLightUniformsLib.init();
  const windowLights = Array.from({ length: WINDOW_SLOTS }, () => {
    const light = new THREE.RectAreaLight(0xffffff, 0, 1, 1);
    light.userData.win = -1;
    light.userData.level = 0;
    scene.add(light);
    return light;
  });
  function assignWindow(light, i) {
    const w = WINDOWS[i];
    const zMid = (w.z0 + w.z1) / 2;
    light.width = w.width;
    light.height = w.z1 - w.z0;
    light.position.set(w.x + w.inward[0] * 0.12, zMid, -(w.y + w.inward[1] * 0.12));
    light.lookAt(w.x + w.inward[0], zMid, -(w.y + w.inward[1]));
    light.userData.win = i;
  }
  function fadeWindows(dt, immediate) {
    const want = WINDOWS.map((w, i) => (w.room.join(',') === windowRoom ? i : -1)).filter((i) => i >= 0);
    for (const i of want) {
      if (windowLights.some((l) => l.userData.win === i)) continue;
      // a free slot, else the dimmest one that is not wanted
      const free = windowLights.filter((l) => !want.includes(l.userData.win)).sort((a, b) => a.userData.level - b.userData.level)[0];
      if (!free) break;
      assignWindow(free, i);
      free.userData.level = 0;
    }
    const k = immediate ? 1 : Math.min(1, dt / LIGHT_FADE_S);
    for (const l of windowLights) {
      const on = l.userData.win >= 0 && want.includes(l.userData.win);
      l.userData.level = on ? Math.min(1, l.userData.level + k) : Math.max(0, l.userData.level - k);
      if (!on && l.userData.level === 0) l.userData.win = -1;
      l.intensity = l.userData.level * m.windowLight[1];
    }
  }
  let windowRoom = null;
  function setWindowRoom(roomKey) {
    windowRoom = roomKey;
  }

  // Practical lamps and exterior accents (fixed counts; intensity is what changes).
  const lamps = [];
  for (let i = 0; i < LAMP_POOL; i++) {
    const l = new THREE.PointLight(LAMP_COLOR, 0, 9, 2);
    scene.add(l);
    lamps.push(l);
  }
  const accents = ACCENT_SPOTS.map((a) => {
    const l = new THREE.PointLight(a.color, 0, a.d, 2);
    l.position.set(...a.pos);
    l.userData = a;
    scene.add(l);
    return l;
  });
  // Pool glow, positioned once the model is loaded (see placePoolLight).
  const poolGlow = new THREE.PointLight(0x4fd2e0, 0, 10, 2);
  poolGlow.position.set(14, -0.2, -13);
  scene.add(poolGlow);

  // Rooms as light anchors: centre of each room rectangle at lamp height.
  const ANCHORS = [];
  for (const lvl of Object.keys(STAGE_D.rooms)) {
    const elev = STAGE_D.levels[lvl].elevation;
    for (const r of STAGE_D.rooms[lvl]) {
      const [x0, y0, x1, y1] = r.rect;
      ANCHORS.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: elev + 2.35, w: x1 - x0, h: y1 - y0, key: r.rect.join(',') });
    }
  }

  let mode = 'day';
  let m = MODES[mode];
  const view = { x: 0, y: 0, z: 0, indoor: false };
  let indoor = 0; // eased 0 (open air) .. 1 (inside)
  // Sky memory (Phase 8). One sky on the GPU is a 1024 px half-float cube (50 MB) plus its PMREM (17 MB); keeping all four,
  // their equirect sources and the cube maps' unused depth buffers cost about 450 MB. So only the sky on screen is built (two
  // for the moment a transition swaps them), and the other files are held as their downloaded bytes, decoded on demand.
  const skyFiles = {};      // sky name -> Promise<ArrayBuffer | null> (compressed .hdr bytes, ~4 MB each)
  const skyBytes = new Set();
  const skies = new Map();  // sky name -> { cube, pmrem } (GPU resources)
  const fogs = {};          // sky name -> horizon colour (kept after the sky is released)
  const skyStats = { built: 0, released: 0 };
  const pmrem = new THREE.PMREMGenerator(renderer);
  const loader = new HDRLoader();
  const skyUrl = (sky) => `assets/env/${sky}.hdr`;

  const applyRotation = (rot) => {
    scene.backgroundRotation.set(0, rot, 0);
    scene.environmentRotation.set(0, rot, 0);
  };
  const horizonFog = (tex) => {
    // Average colour of the sky a few degrees above the horizon (the fog and the far terrain fade into it).
    const { data, width, height } = tex.image;
    const rows = [Math.floor(height * 0.47), Math.floor(height * 0.48), Math.floor(height * 0.49)];
    const c = [0, 0, 0];
    let n = 0;
    for (const y of rows) {
      for (let x = 0; x < width; x += 8) {
        const i = (y * width + x) * 4;
        for (let k = 0; k < 3; k++) c[k] += THREE.DataUtils.fromHalfFloat(data[i + k]);
        n++;
      }
    }
    return new THREE.Color(c[0] / n, c[1] / n, c[2] / n);
  };

  function sunDirectionFor(p) {
    const d = new THREE.Vector3(...p.sunHdr).normalize();
    // Rotate about Y so the HDR sun azimuth (atan2(z, x)) lands on the mode azimuth.
    const lon = Math.atan2(d.z, d.x);
    const rot = lon - p.az;
    const c = Math.cos(rot), s = Math.sin(rot);
    return { rot, dir: new THREE.Vector3(d.x * c + d.z * s, d.y, -d.x * s + d.z * c) };
  }

  // ---- Mode change = a short blend, not a cut. -------------------------------------------------------------------
  // The numbers (sun, hemisphere, exposure, lamps, window light, fog) blend over TRANSITION_S. The sky picture cannot be
  // blended, so it is swapped at the midpoint while the sky and its reflections dip to 40 %: the eye reads one smooth
  // change of light. Skies are preloaded after the model has loaded, so the swap normally has its texture ready; if it is
  // not there yet the dip holds until it arrives (or gives up after SKY_WAIT_S and keeps the plain fallback colour).
  const TRANSITION_S = 1.4;
  const SKY_WAIT_S = 8;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const smooth = (t) => t * t * (3 - 2 * t);
  const col = (h) => new THREE.Color(h);
  const NUM = ['skyIntensity', 'env', 'indoorEnv', 'exposure', 'indoorHemi', 'lamps', 'accent', 'fogDensity'];
  function blend(a, b, k) {
    const o = { ...b };
    for (const n of NUM) o[n] = lerp(a[n], b[n], k);
    o.hemi = [col(a.hemi[0]).lerp(col(b.hemi[0]), k), col(a.hemi[1]).lerp(col(b.hemi[1]), k), lerp(a.hemi[2], b.hemi[2], k)];
    o.indoorTint = [col(a.indoorTint[0]).lerp(col(b.indoorTint[0]), k), col(a.indoorTint[1]).lerp(col(b.indoorTint[1]), k)];
    o.sun = [col(a.sun[0]).lerp(col(b.sun[0]), k), lerp(a.sun[1], b.sun[1], k)];
    o.windowLight = [col(a.windowLight[0]).lerp(col(b.windowLight[0]), k), lerp(a.windowLight[1], b.windowLight[1], k)];
    return o;
  }
  let tr = null;        // { t, from, to, swapped, waited, dirFrom, dirTo, fogFrom, fogTo }
  let dip = 1;
  const fogNow = new THREE.Color();

  function applyParams(p, dirVec) {
    sun.position.copy(target.position).addScaledVector(dirVec, 80);
    sun.color.set(p.sun[0]);
    sun.intensity = p.sun[1];
    scene.backgroundIntensity = p.skyIntensity * dip;
    renderer.toneMappingExposure = p.exposure;
    scene.fog.far = FOG_FAR / p.fogDensity;
    for (const l of windowLights) l.color.set(p.windowLight[0]);   // intensity follows the slot's fade level (fadeWindows)
    renderer.shadowMap.needsUpdate = true;
  }

  function targetFog(name) {
    const c = fogs[MODES[name].sky];
    return c ? c.clone().multiplyScalar(MODES[name].skyIntensity) : col(MODES[name].fogFallback);
  }

  function swapSky(name) {
    const p = MODES[name];
    const c = skies.get(p.sky);
    scene.background = c ? c.cube.texture : col(p.fogFallback);
    if (c) {
      scene.environment = c.pmrem.texture;
      releaseSkies(p.sky);
    }
    applyRotation(sunDirectionFor(p).rot);
  }

  // Frees every built sky but `keep` (the one now on screen).
  function releaseSkies(keep) {
    for (const [sky, c] of skies) {
      if (sky === keep) continue;
      c.cube.dispose();
      c.pmrem.dispose();
      skies.delete(sky);
      skyStats.released++;
    }
  }

  function fetchSky(sky) {
    skyFiles[sky] ||= fetch(skyUrl(sky))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${sky}: ${r.status}`))))
      .then((buf) => { skyBytes.add(sky); return buf; })
      .catch((e) => { console.warn('sky failed to load', e); delete skyFiles[sky]; return null; });   // a later change retries
    return skyFiles[sky];
  }

  function buildSky(sky, buf) {
    const tex = loader.createDataTexture(buf);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    fogs[sky] = horizonFog(tex);
    // The same cube the renderer would make from the equirect for the background, without its 25 MB of depth buffers.
    const cube = new THREE.WebGLCubeRenderTarget(tex.image.height, { depthBuffer: false });
    cube.fromEquirectangularTexture(renderer, tex);
    const env = pmrem.fromEquirectangular(tex);
    tex.dispose();                     // the decoded equirect (16 MB on each side) is not needed again
    // the generator's scratch cube (17 MB) is rebuilt on the next sky; its shaders are kept
    pmrem._sourceTarget?.dispose();
    pmrem._sourceTarget = null;
    skies.set(sky, { cube, pmrem: env });
    skyStats.built++;
  }

  const skyLoading = {};
  // Makes the sky of mode `name` ready to show, if that mode is still the wanted one when its bytes arrive.
  function loadSky(name, cb) {
    const { sky } = MODES[name];
    if (skies.has(sky)) return undefined;
    skyLoading[sky] ||= fetchSky(sky)
      .then((buf) => { if (buf && MODES[mode].sky === sky && !skies.has(sky)) buildSky(sky, buf); })
      .catch((e) => console.warn('sky failed to build', e))
      .finally(() => { delete skyLoading[sky]; });
    return skyLoading[sky].then(() => { api.onSky?.(name); cb?.(); });
  }

  function setMode(name, immediate = false) {
    const next = MODES[name];
    if (!next) throw new Error(`unknown lighting mode ${name}`);
    const from = tr ? blend(m, m, 0) : m;      // what is on screen right now (m is the blended state mid-transition)
    const dirFrom = tr ? tr.dirNow.clone() : sunDirectionFor(m).dir;
    const first = !scene.background;
    mode = name;
    if (immediate || first || reduced?.matches) {
      // No blend: take the new look at once; the sky picture follows when its file has arrived.
      tr = null;
      dip = 1;
      m = next;
      swapSky(name);
      scene.fog.color.copy(targetFog(name));
      applyParams(m, sunDirectionFor(next).dir);
      loadSky(name, () => {
        if (mode !== name || tr) return;
        swapSky(name);
        scene.fog.color.copy(targetFog(name));
        renderer.shadowMap.needsUpdate = true;
      });
      api.onMode?.(mode);
      tick(0, true);
      return;
    }
    loadSky(name);
    tr = {
      t: 0, from, to: next, swapped: false, waited: 0, dirFrom, dirTo: sunDirectionFor(next).dir,
      fogFrom: fogNow.copy(scene.fog.color).clone(), dirNow: dirFrom.clone(),
    };
    api.onMode?.(mode);
    tick(0, true);
  }

  function stepTransition(dt) {
    if (!tr) return;
    tr.t += dt;
    const k = smooth(Math.min(1, tr.t / TRANSITION_S));
    const to = MODES[mode];
    const haveSky = skies.has(to.sky);
    if (!haveSky && !tr.swapped) loadSky(mode);   // a rapid change back and forth can drop a build; ask again
    if (!tr.swapped && tr.t >= TRANSITION_S * 0.5) {
      if (haveSky || tr.waited >= SKY_WAIT_S || tr.t >= TRANSITION_S * 0.5 && reduced?.matches) {
        swapSky(mode);
        tr.swapped = true;
      } else {
        tr.waited += dt;
        tr.t = TRANSITION_S * 0.5;            // hold the dip until the sky arrives
      }
    }
    // the sky dips to 40 % around the swap
    const x = Math.min(1, tr.t / TRANSITION_S);
    dip = tr.swapped || x > 0.5 ? 0.4 + 0.6 * Math.min(1, (x - 0.5) * 2) : 1 - 0.6 * Math.min(1, x * 2);
    if (x >= 1 && tr.swapped) dip = 1;
    m = blend(tr.from, to, k);
    tr.dirNow.copy(tr.dirFrom).lerp(tr.dirTo, k).normalize();
    // sky-coloured fog follows the target sky colour once it exists
    tr.fogTo = targetFog(mode);
    scene.fog.color.copy(tr.fogFrom).lerp(tr.fogTo, k);
    applyParams(m, tr.dirNow);
    if (x >= 1 && tr.swapped) {
      m = to;
      scene.fog.color.copy(tr.fogTo);
      applyParams(m, tr.dirTo);
      tr = null;
    }
  }

  // After the model has loaded: fetch the other skies one at a time so a later mode switch has its sky ready.
  function preloadSkies() {
    const names = Object.keys(MODES).filter((n) => n !== mode);
    names.reduce((chain, n) => chain.then(() => new Promise((res) => setTimeout(res, 600))).then(() => fetchSky(MODES[n].sky)), Promise.resolve());
  }

  function setViewer(x, y, z, isIndoor) {
    view.x = x; view.y = y; view.z = z; view.indoor = isIndoor;
  }

  // Pooled practical lamps follow the viewer from room to room; a lamp that has to move fades out, moves, and fades back
  // in (never a light jumping across the house).
  const placed = new Array(LAMP_POOL).fill(null);
  const lampLevel = new Array(LAMP_POOL).fill(0);
  function placeLamps(dt, immediate) {
    // Nearest rooms (by plan distance on the viewer's floor first, then by height) get the lamps.
    const scored = ANCHORS.map((a) => {
      const dz = Math.abs(a.z - 2.35 - Math.round((view.z) / 3.3) * 3.3) > 1.8 ? 9 : 0;
      return { a, s: Math.hypot(a.x - view.x, a.y - view.y) + Math.abs(a.z - (view.z + 2.35)) * 2 + dz };
    }).sort((p, q) => p.s - q.s);
    const k = immediate ? 1 : Math.min(1, dt / LIGHT_FADE_S);
    const wanted = new Set(scored.slice(0, LAMP_POOL).map((p) => p.a.key));
    // a lamp already over a wanted room keeps it; the others take the wanted rooms nobody covers
    const free = scored.slice(0, LAMP_POOL).map((p) => p.a).filter((a) => !placed.includes(a.key));
    for (let i = 0; i < LAMP_POOL; i++) {
      if (placed[i] !== null && wanted.has(placed[i])) { lampLevel[i] = Math.min(1, lampLevel[i] + k); continue; }
      if (lampLevel[i] > 0 && !immediate) { lampLevel[i] = Math.max(0, lampLevel[i] - k); continue; }   // fade out first
      const a = free.shift();
      if (!a) continue;
      lamps[i].position.set(a.x, a.z, -a.y);
      lamps[i].distance = Math.max(5.5, Math.hypot(a.w, a.h) * 1.1);
      placed[i] = a.key;
      lampLevel[i] = immediate ? 1 : 0;
    }
  }

  function tick(dt, immediate = false) {
    stepTransition(dt);
    const target = view.indoor ? 1 : 0;
    indoor = immediate ? target : indoor + (target - indoor) * Math.min(1, dt * 4.5);
    scene.environmentIntensity = lerp(m.env, m.indoorEnv, indoor) * dip;
    // With lightmaps (R3) the rooms' architecture carries its own baked light; the flat indoor fill that still lights the
    // furniture is lowered to sit with it, and exposure opens up indoors the way an interior photograph is exposed.
    const lmA = api.lightmapActive && api.lightmapOn ? 1 : 0;
    const g = api.lightmapGain;
    const indoorHemi = m.indoorHemi * lerp(1, g.indoorHemiScale, lmA);
    hemi.intensity = lerp(m.hemi[2], indoorHemi, indoor);
    renderer.toneMappingExposure = m.exposure * api.exposureScale * lerp(1, g.indoorExposure, indoor * lmA);
    hemi.color.set(m.hemi[0]).lerp(cTint0.set(m.indoorTint[0]), indoor);
    hemi.groundColor.set(m.hemi[1]).lerp(cTint1.set(m.indoorTint[1]), indoor);
    fadeWindows(dt, immediate);
    placeLamps(dt, immediate);
    for (let i = 0; i < LAMP_POOL; i++) lamps[i].intensity = m.lamps * 11 * lampLevel[i];
    // Phase 6 bedside pendant bulbs (P6_bulb_warm): lit with the practical lamps, dark by day.
    for (const b of api.bulbs) b.emissiveIntensity = m.lamps * 2.4;
    // Lightmapped surfaces (R3): outdoor hemisphere + environment scaled by the baked sky channel, sun bounce, room lamps.
    // Baked values are E/pi (Cycles lighting pass); three's irradiance is E, hence the PI on the absolute channels.
    lmHemiSky.set(m.hemi[0]).multiplyScalar(m.hemi[2]);
    lmHemiGround.set(m.hemi[1]).multiplyScalar(m.hemi[2]);
    lmSun.copy(sun.color).multiplyScalar(sun.intensity * Math.PI * api.lightmapGain.sun);
    lmLamp.set(LAMP_COLOR).multiplyScalar(m.lamps * Math.PI * api.lightmapGain.lamp);
    setLightmapFrame({ hemiSky: lmHemiSky, hemiGround: lmHemiGround, envFix: (m.env * dip) / Math.max(scene.environmentIntensity, 1e-4),
      sun: lmSun, lamp: lmLamp, on: api.lightmapOn, skyGain: g.sky, skyPow: g.skyPow, bounceTint: lmTint.set(m.indoorTint[0]) });
    for (const a of accents) a.intensity = m.accent * a.userData.I;
    poolGlow.intensity = m.accent * 14;
  }

  // Resolves when the current mode's sky is built (shaders compiled before it arrives would be built again with it).
  const skyReady = () => loadSky(mode) ?? Promise.resolve();

  // Track current shadow tier for runtime changes
  let currentShadowTier = initialTier;

  /**
   * Reconfigure shadows for a new quality tier at runtime without recreating the whole lighting setup.
   * Memory savings documented in SHADOW_TIERS comment:
   *   - 4096 RGBA8 depth ~67MB, with RedFormat optimization ~17MB
   *   - 2048 RGBA8 depth ~17MB, with RedFormat optimization ~4MB
   *   - disabled ~0MB (relies on baked lightmaps from R3 for ambient occlusion)
   * @param {string} tier - 'low', 'medium', or 'high'
   */
  function setShadowTier(tier) {
    const config = SHADOW_TIERS[tier];
    if (!config) throw new Error(`unknown shadow tier ${tier}`);
    if (tier === currentShadowTier) return;

    const prevEnabled = sun.castShadow;
    currentShadowTier = tier;

    if (!config.enabled) {
      // Low tier: disable shadows entirely, rely on baked lightmaps
      sun.castShadow = false;
      // Dispose existing shadow map to free GPU memory
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    } else {
      // Medium/high tier: enable shadows with appropriate resolution
      sun.castShadow = true;
      const mapSize = config.mapSize;
      const frustum = config.frustum;

      // Update shadow camera frustum
      Object.assign(sun.shadow.camera, { left: -frustum, right: frustum, top: frustum, bottom: -frustum });
      sun.shadow.camera.updateProjectionMatrix();

      // Recreate shadow map if size changed or was disabled
      const needsNewMap = !sun.shadow.map ||
        sun.shadow.mapSize.x !== mapSize ||
        sun.shadow.mapSize.y !== mapSize;

      if (needsNewMap) {
        // Dispose old map if exists
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
        }
        // Create new shadow map with appropriate size
        sun.shadow.mapSize.set(mapSize, mapSize);
        const map = new THREE.WebGLRenderTarget(mapSize, mapSize, { format: THREE.RedFormat });
        map.depthTexture = new THREE.DepthTexture(mapSize, mapSize, THREE.UnsignedIntType);
        map.depthTexture.compareFunction = THREE.LessEqualCompare;
        map.depthTexture.minFilter = map.depthTexture.magFilter = THREE.LinearFilter;
        sun.shadow.map = map;
      }
    }
  }

  const api = {
    skyReady,
    setMode,
    preloadSkies,
    setShadowTier,
    // skies whose file has arrived (ready to show without the network), and what is built on the GPU right now
    get skiesLoaded() {
      return skyBytes.size;
    },
    get skyStats() {
      return { ...skyStats, live: [...skies.keys()] };
    },
    get transitioning() {
      return tr !== null;
    },
    get shadowTier() {
      return currentShadowTier;
    },
    setWindowRoom,
    setViewer,
    tick,
    placePoolLight(x, y, z) {
      poolGlow.position.set(x, y + 0.15, z);
    },
    get mode() {
      return mode;
    },
    get modes() {
      return Object.keys(MODES);
    },
    sun,
    hemi,
    bulbs: [],                                       // emissive pendant bulb materials, filled by main.js after load
    lightmapOn: 1,                                   // 0 = pre-R3 look on lightmapped surfaces (A/B)
    lightmapActive: false,                           // set by main.js once lightmapped materials exist
    // Calibration (PHASE_5_IMPLEMENTATION_LOG.md, R3). skyPow < 1 compresses the physical 5-10 % daylight factor of the
    // rooms (an interior photographer's exposure and fill do the same); indoorExposure lifts exposure inside.
    // R8: -0.5 EV over the authored mode table. Measured: the day captures sat +0.5 EV above the reference set (median of
    // 12 matched views); 0.71 brings the median to -0.07 EV and widens the exterior value range (renders/phase5/r8_board.jpg).
    exposureScale: 0.71,
    lightmapGain: { sky: 1, sun: 1, lamp: 1, skyPow: 0.65, indoorExposure: 1.45, indoorHemiScale: 0.55 },
    onMode: null,
    onSky: null,
  };
  setMode('day', true);
  return api;
}
