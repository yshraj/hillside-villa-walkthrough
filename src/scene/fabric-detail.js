// Phase 5 R6: fabric weave relief at physical scale.
//
// Why. The upholstered furniture comes with baked atlas textures (the ABO beds, the sofas, the dining chairs), whose
// weave is stretched over the whole object: the living sofa's texture spans 6.8 m per repeat and the beds 5-9 m
// (tools/phase5/material_audit.mjs), so at walking distance they read as flat painted plastic. The reference project
// (Nature Villa 13) solves the same problem with a separate fabric "detail" height map projected in world space
// (box / triplanar mapping) at 0.24-0.47 m per repeat, independent of the UVs, on every textile (model.js "bump" + "box").
//
// What. A tileable height texture (public/assets/fabric/fabric_detail.png, Poly Haven CC0: R wool_boucle, G
// poly_wool_herringbone, B knitted_fleece, each at its real size from the Poly Haven asset info) is sampled triplanar in
// world space and used as
//   - a derivative bump (screen-space gradient of the height; needs no tangents and cannot flip with UV orientation),
//   - a faint albedo modulation (the shadowed valleys of the weave), and
//   - a small roughness modulation (raised fibres slightly rougher).
// Metal parts of a mixed atlas (chair legs) are masked out by the material's own metalness.
import * as THREE from 'three';

// name test -> channel (0 boucle, 1 herringbone, 2 knitted fleece), relief height in metres, albedo depth, scale multiplier
export const FABRIC_RULES = [
  { test: /^Couch$/, ch: 0, h: 0.0016, alb: 0.22, s: 1 },                        // living sofa: boucle
  { test: /^DiningChair$/, ch: 0, h: 0.0012, alb: 0.18, s: 1 },                  // boucle dining chairs (metal legs masked)
  { test: /^B07M6PKCQR_TRB_MDL_MR$/, ch: 0, h: 0.0012, alb: 0.16, s: 1 },        // ochre bench
  { test: /^D_source_material_01$/, ch: 1, h: 0.0012, alb: 0.18, s: 1 },         // family sofa: woven herringbone
  { test: /^DRESS_duvet_/, ch: 1, h: 0.0007, alb: 0.12, s: 1 },                  // duvets (reference: herringbone duvet)
  { test: /^DRESS_(sheet|pillow)_/, ch: 1, h: 0.0003, alb: 0.06, s: 0.6 },       // percale: finer, flatter
  { test: /^DRESS_(throw|accent)_/, ch: 2, h: 0.0014, alb: 0.22, s: 1 },         // knitted throws and cushions
  { test: /Rug|Carpet|^D_linen_rug$/, ch: 2, h: 0.0016, alb: 0.24, s: 1.3 },                   // rugs: coarse knotted pile
];
const REPEAT = [new THREE.Vector2(0.3148, 0.3901), new THREE.Vector2(0.2701, 0.2757), new THREE.Vector2(0.2664, 0.2704)];

// Global relief gain (1 = the physical heights above); exposed for A/B as villa.fabricGain.
export const FAB_GAIN = { value: 1 };
let tex = null;
function texture(renderer) {
  if (tex) return tex;
  tex = new THREE.TextureLoader().load('assets/fabric/fabric_detail.png');
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

const GLSL = /* glsl */ `
uniform sampler2D uFabTex; uniform float uFabCh; uniform vec2 uFabRep; uniform float uFabH; uniform float uFabAlb; uniform float uFabGain;
varying vec3 vFabW; varying vec3 vFabN;
float fabSample(vec2 p) { vec3 t = texture2D(uFabTex, p).rgb; return uFabCh < 0.5 ? t.r : (uFabCh < 1.5 ? t.g : t.b); }
float fabHeight() {
  vec3 w = pow(abs(normalize(vFabN)), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-5);
  return fabSample(vFabW.zy / uFabRep) * w.x + fabSample(vFabW.xz / uFabRep) * w.y + fabSample(vFabW.xy / uFabRep) * w.z;
}
vec3 fabBump(vec3 p, vec3 n, float h) {
  vec3 sx = dFdx(p), sy = dFdy(p), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1); vec2 dh = vec2(dFdx(h), dFdy(h));
  return normalize(abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2));
}`;

function patch(m, rule, t) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.userData.fabricDetail = rule.test.source;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, { uFabTex: { value: t }, uFabCh: { value: rule.ch }, uFabRep: { value: REPEAT[rule.ch].clone().multiplyScalar(rule.s) }, uFabH: { value: rule.h }, uFabAlb: { value: rule.alb }, uFabGain: FAB_GAIN });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFabW; varying vec3 vFabN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vFabW = (modelMatrix * vec4(transformed, 1.0)).xyz; vFabN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <map_fragment>', '#include <map_fragment>\n  float fabH = fabHeight();\n  diffuseColor.rgb *= 1.0 - uFabAlb * (1.0 - fabH);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor + (fabH - 0.5) * 0.12, 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = fabBump(-vViewPosition, normal, fabH * uFabH * uFabGain * (1.0 - metalnessFactor)); // height in metres, view space in metres');
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|villa-fabric-v1-${rule.ch}`;
  m.needsUpdate = true;
}

export function applyFabricDetail(scene, renderer) {
  const t = texture(renderer), done = new Set(), stats = { materials: 0, names: [] };
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || done.has(m) || !m.isMeshStandardMaterial || m.transparent) continue;
      const rule = FABRIC_RULES.find((r) => r.test.test(m.name.split('@')[0]));
      if (!rule) continue;
      done.add(m); patch(m, rule, t); stats.materials++; stats.names.push(m.name);
    }
  });
  return stats;
}
