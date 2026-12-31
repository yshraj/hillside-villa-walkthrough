// Procedural surface detail for the big untextured matte materials (painted walls, plaster, linen, terracotta, satin paint).
//
// The supplied model gives most walls a flat colour, which reads as CG at close range. This adds, in world space (so it
// never repeats with a UV tile and needs no texture): a faint albedo mottling, a spatial roughness variation, and a fine
// derivative-based bump (a trowelled-plaster relief). All three are driven by two octaves of value noise in metres:
//   fine   ~6 cm cells, ~2 mm relief   (trowel marks)
//   broad  ~35 cm cells, ~1.5 mm relief (panel-to-panel unevenness), plus the albedo and roughness variation
// It applies only to materials that have no albedo, normal or roughness map, are dielectric and matte, and are opaque, so photographic textures,
// metals, glass, water and foliage are left alone. It is a bump (screen-space derivative of a height), not a tangent-space
// normal map: it needs no UVs and cannot flip with the UV orientation.
import * as THREE from 'three';

const NOISE = /* glsl */ `
float sdHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sdNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sdHash(i), sdHash(i + vec3(1,0,0)), f.x), mix(sdHash(i + vec3(0,1,0)), sdHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sdHash(i + vec3(0,0,1)), sdHash(i + vec3(1,0,1)), f.x), mix(sdHash(i + vec3(0,1,1)), sdHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float sdHeight(vec3 w) { return sdNoise(w * 16.0) * 0.002 + sdNoise(w * 2.8) * 0.0015; }`;

export function eligible(m) {
  if (!m || !m.isMeshStandardMaterial) return false;
  if (m.map || m.normalMap || m.roughnessMap || m.transparent || m.transmission > 0 || m.isMeshPhysicalMaterial && m.transmission > 0) return false;
  if (m.metalness > 0.2 || m.roughness < 0.35) return false;
  if (m.emissiveIntensity > 0 && m.emissive && m.emissive.getHex() !== 0) return false;
  if (m.vertexColors) return false; // trees and other tinted instances have their own shading
  return true;
}

export function applySurfaceDetail(scene) {
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    const m = o.material;
    if (done.has(m) || !eligible(m)) return;
    done.add(m);
    m.userData.surfaceDetail = true;
    const prev = m.onBeforeCompile; // chain: lightmapped clones (lightmaps.js) are patched first
    const prevKey = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSdW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSdW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vSdW;\n${NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float sdBroad = sdNoise(vSdW * 2.8);
          diffuseColor.rgb *= 0.965 + 0.07 * sdBroad;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + (sdBroad - 0.5) * 0.12, 0.05, 1.0);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            float sdH = sdHeight(vSdW);
            vec3 sdDx = dFdx(-vViewPosition), sdDy = dFdy(-vViewPosition);
            vec3 sdR1 = cross(sdDy, normal), sdR2 = cross(normal, sdDx);
            float sdDet = dot(sdDx, sdR1);
            vec3 sdG = sign(sdDet) * (dFdx(sdH) * sdR1 + dFdy(sdH) * sdR2);
            normal = normalize(abs(sdDet) * normal - sdG);
          }`);
    };
    m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|villa-surface-detail-v1`;
    m.needsUpdate = true;
  });
  return done.size;
}
