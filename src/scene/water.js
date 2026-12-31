// Pool water: animated ripple normals, Fresnel opacity, projected caustics on the basin, and (high tier only) a planar
// reflection.
//
//   Surface   the supplied 'Water_Water_0' mesh keeps its geometry. Its MeshPhysicalMaterial is patched so the normal
//             is perturbed by two slowly scrolling wave layers in world space and the opacity follows a Fresnel term
//             (clear looking down into the pool, mirror-like at grazing angles). Sky reflections come from the PMREM
//             environment as before.
//   Caustics  materials of meshes under the water level inside the pool footprint get a world-space caustic pattern added
//             as emission. The pattern is gated to the footprint and to below the water level, so shared materials are not
//             affected elsewhere, and scaled by the sun's current intensity (full by day, gone at dusk and night).
//   Reflect   a three Reflector plane just above the surface, drawn only on the 'high' tier. It renders the scene a second
//             time at reduced resolution, and only while the pool is on screen (three skips an off-screen mesh), the camera is
//             within REFLECT_RANGE m of it, and the pool is not seen from straight above. A low-opacity, Fresnel-weighted
//             overlay: the surface material keeps doing the rest.
// Reduced motion freezes the ripples and the caustics at a fixed phase.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const REFLECT_RANGE = 45;

const RIPPLE_GLSL = /* glsl */ `
vec2 villaRipple(vec2 p, float t) {
  float a = sin(p.x * 1.9 + t * 0.9) + sin(p.y * 2.3 - t * 0.7) + sin((p.x + p.y) * 3.1 + t * 1.3) * 0.5;
  float b = cos(p.x * 2.7 - t * 0.8) + cos(p.y * 1.7 + t * 1.1) + cos((p.x - p.y) * 3.7 - t * 0.6) * 0.5;
  return vec2(a, b);
}`;

// Dave Hoskins' tileable water caustic, folded to a gentle 0..1 pattern.
const CAUSTIC_GLSL = /* glsl */ `
float villaCaustic(vec2 uv, float t) {
  const float TAU = 6.28318530718;
  vec2 p = mod(uv * TAU, TAU) - 250.0;
  vec2 i = p;
  float c = 1.0;
  float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return clamp(pow(abs(c), 6.0), 0.0, 1.0);
}`;

// Skips the reflection while none of the pool surface reaches the screen (behind walls). The surface's own draw is
// wrapped in an occlusion query; the answer arrives a frame or so later. Anything doubtful renders the reflection: no
// answer yet, an old answer (the pool was out of view), or a camera that has since jumped. onReveal fires when the pool
// comes back into sight so the caller can redraw at once.
export function occlusionGate(onReveal, now = () => performance.now()) {
  let gl = null, pending = null, active = false, seen = true, at = -Infinity;
  const from = new THREE.Vector3();
  const poll = () => {
    if (!pending || !gl.getQueryParameter(pending.q, gl.QUERY_RESULT_AVAILABLE)) return;
    const result = Boolean(gl.getQueryParameter(pending.q, gl.QUERY_RESULT));
    if (result && !seen) onReveal();
    seen = result; at = pending.at; from.copy(pending.from);
    gl.deleteQuery(pending.q);
    pending = null;
  };
  let issue = false;
  return {
    // call before drawing the surface: true if the reflection is worth rendering this frame
    begin(context, camera) {
      gl = context;
      poll();
      const fresh = now() - at < 400 && camera.position.distanceToSquared(from) < 0.25;
      issue = !pending;
      if (!(seen || !fresh)) { this.query(context, camera); return false; }
      return true;
    },
    // call once the reflection is done, right before the surface draws
    query(context, camera) {
      if (!issue || !camera.userData.gateReflection) return;
      issue = false;
      pending = { q: context.createQuery(), at: now(), from: camera.position.clone() };
      context.beginQuery(context.ANY_SAMPLES_PASSED, pending.q);
      active = true;
    },
    end() { if (active) { gl.endQuery(gl.ANY_SAMPLES_PASSED); active = false; } },
    dispose() { this.end(); if (pending) gl.deleteQuery(pending.q); pending = null; },
  };
}

export function createWater(scene, lighting, { tier = 'low', reduced = false } = {}) {
  const water = scene.getObjectByName('Water_Water_0');
  if (!water) return null;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(water);
  const level = box.max.y;
  const uniforms = {
    uTime: { value: 0 },
    uCaustic: { value: 0 },
    uPool: { value: new THREE.Vector4(box.min.x, box.min.z, box.max.x, box.max.z) },
    uLevel: { value: level },
  };
  const state = { tier, patchedMaterials: 0, reflector: null, time: 0 };

  // --- surface -----------------------------------------------------------------------------------------------------
  const mat = water.material;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVillaW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVillaW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vVillaW;\nuniform float uTime;\n${RIPPLE_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 r = villaRipple(vVillaW.xz, uTime) * 0.045 + villaRipple(vVillaW.xz * 2.7 + 11.0, uTime * 1.4) * 0.02;
          vec3 nw = normalize(vec3(-r.x, 1.0, -r.y));
          vec3 nv = normalize(mat3(viewMatrix) * nw);
          normal = normalize(mix(normal, nv, 0.85));
          float fr = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
          diffuseColor.a = clamp(mix(0.58, 0.97, fr), 0.0, 1.0);
        }`);
  };
  mat.customProgramCacheKey = () => 'villa-water-v1';
  mat.needsUpdate = true;

  // --- caustics on the basin ---------------------------------------------------------------------------------------
  const targets = new Set();
  const m4 = new THREE.Box3();
  scene.traverse((o) => {
    if (!o.isMesh || o === water || o.material?.transparent) return;
    m4.setFromObject(o);
    const overlaps = m4.max.x > box.min.x - 0.3 && m4.min.x < box.max.x + 0.3 && m4.max.z > box.min.z - 0.3 && m4.min.z < box.max.z + 0.3;
    if (overlaps && m4.min.y < level - 0.2) targets.add(o.material);
  });
  for (const m of targets) {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, { uTime: uniforms.uTime, uCaustic: uniforms.uCaustic, uPool: uniforms.uPool, uLevel: uniforms.uLevel });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vVillaCW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVillaCW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vVillaCW;\nuniform float uTime;\nuniform float uCaustic;\nuniform vec4 uPool;\nuniform float uLevel;\n${CAUSTIC_GLSL}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (uCaustic > 0.001 && vVillaCW.y < uLevel - 0.02 && vVillaCW.x > uPool.x && vVillaCW.x < uPool.z && vVillaCW.z > uPool.y && vVillaCW.z < uPool.w) {
            float depthFade = clamp(1.0 - (uLevel - vVillaCW.y) / 2.6, 0.15, 1.0);
            float cs = villaCaustic(vVillaCW.xz * 0.32, uTime * 0.55) * 0.75 + villaCaustic(vVillaCW.xz * 0.21 + 3.7, uTime * 0.4 + 5.0) * 0.45;
            totalEmissiveRadiance += vec3(1.0, 0.97, 0.88) * cs * uCaustic * depthFade * 0.55;
          }`);
    };
    m.customProgramCacheKey = () => 'villa-caustic-v1';
    m.needsUpdate = true;
    state.patchedMaterials++;
  }

  // --- planar reflection -------------------------------------------------------------------------------------------
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const REFLECT_SHADER = {
    name: 'VillaPoolReflector',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: uniforms.uTime, uStrength: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main() { vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime; uniform float uStrength; varying vec4 vUv; varying vec3 vW;
      ${RIPPLE_GLSL}
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        float fr = 0.02 + 0.98 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
        vec4 uv = vUv; uv.xy += villaRipple(vW.xz, uTime) * 0.004 * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        gl_FragColor = vec4(refl, clamp(fr * uStrength * 1.2 + 0.05, 0.0, 0.8));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  function buildReflector() {
    const geo = new THREE.PlaneGeometry(box.max.x - box.min.x - 0.4, box.max.z - box.min.z - 0.4);
    const r = new Reflector(geo, { textureWidth: 512, textureHeight: 512, clipBias: 0.003, shader: REFLECT_SHADER });
    // The ambient-occlusion pass draws the scene again with an override material for normals; that pass must not render
    // the reflection a second time (the whole scene, for a picture nobody sees).
    const reflect = r.onBeforeRender;
    const shows = occlusionGate(() => api.onReveal?.());
    r.onBeforeRender = function (renderer, sc, cam, ...rest) {
      if (sc.overrideMaterial) return;
      // only the walk camera is gated: a capture or the 360 view draws once, so it cannot wait for last frame's answer
      if (cam.userData.gateReflection && !shows.begin(renderer.getContext(), cam)) return;
      reflect.call(this, renderer, sc, cam, ...rest);
      shows.query(renderer.getContext(), cam);
    };
    r.onAfterRender = () => shows.end();
    r.userData.gate = shows;
    r.rotation.x = -Math.PI / 2;
    r.position.set(cx, level + 0.004, cz);
    r.material.transparent = true;
    r.material.depthWrite = false;
    r.name = 'PoolReflection';
    r.renderOrder = 2;
    scene.add(r);
    return r;
  }
  function disposeReflector() {
    const r = state.reflector;
    if (!r) return;
    scene.remove(r);
    r.geometry.dispose();
    r.material.dispose();
    r.getRenderTarget().dispose();
    r.userData.gate.dispose();
    state.reflector = null;
  }
  function setTier(t) {
    state.tier = t;
    if (t === 'high' && !state.reflector) state.reflector = buildReflector();
    if (t !== 'high') disposeReflector();
  }
  const eye = new THREE.Vector3();
  const api = {
    setTier,
    get info() { return { tier: state.tier, reflector: Boolean(state.reflector), causticMaterials: state.patchedMaterials, level, caustic: uniforms.uCaustic.value, time: uniforms.uTime.value }; },
    get reflector() { return state.reflector; },
    update(dt, camera) {
      if (!reduced) state.time += dt;
      uniforms.uTime.value = reduced ? 3.0 : state.time;
      uniforms.uCaustic.value = THREE.MathUtils.clamp(lighting.sun.intensity / 3.4, 0, 1) * (lighting.sun.visible === false ? 0 : 1);
      if (state.reflector) {
        camera.getWorldPosition(eye);
        const near = Math.hypot(eye.x - cx, eye.z - cz) < REFLECT_RANGE;
        // seen from almost straight above, the reflection would only show the camera's own sky: skip it
        state.reflector.visible = near && eye.y - level < Math.hypot(eye.x - cx, eye.z - cz) * 4;
      }
    },
    dispose() {
      disposeReflector();
      for (const m of targets) { m.onBeforeCompile = () => {}; m.needsUpdate = true; }
    },
  };
  setTier(tier);
  return api;
}
