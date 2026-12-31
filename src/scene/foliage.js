// Leaf shading for the instanced tree crowns: a thin-surface translucency term and world-space colour variation.
//
// Translucency (the "subsurface scattering" technique, leaves only): light that reaches the back of a leaf is scattered
// through it, so crowns lit from behind glow warm green instead of going dark. Approximation used here: for a fragment whose
// view ray points toward the sun (looking into the light), add leafColour * sunColour * sunIntensity * k * pow(dot(V, -L), p),
// faded where the surface itself faces the sun (already directly lit). One dot product and one pow per fragment; no extra
// textures, no extra passes, no light loop. Not applied to stone, plaster, timber or anything else.
//
// Variation: a low-frequency value noise of the world position nudges brightness and hue per crown region, so a hillside of
// trees is not one flat green. It uses world position, not UVs, so instances do not repeat a pattern.
import * as THREE from 'three';

export function createFoliageLight() {
  return {
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) }, // world space, direction TOWARD the sun
    uSunCol: { value: new THREE.Color(1, 1, 1) },          // colour * intensity
    uTrans: { value: 0.22 },
  };
}

const NOISE = /* glsl */ `
float villaHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float villaVnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(villaHash(i), villaHash(i + vec2(1, 0)), f.x), mix(villaHash(i + vec2(0, 1)), villaHash(i + vec2(1, 1)), f.x), f.y);
}`;

export function patchLeafMaterial(mat, light) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, light);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 leafWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          leafWorld = instanceMatrix * leafWorld;
        #endif
        vLeafW = (modelMatrix * leafWorld).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLeafW;\nuniform vec3 uSunDir;\nuniform vec3 uSunCol;\nuniform float uTrans;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float n = villaVnoise(vLeafW.xz * 0.045) * 0.6 + villaVnoise(vLeafW.xz * 0.19) * 0.4;
          diffuseColor.rgb *= mix(0.86, 1.1, n);
          diffuseColor.rg *= mix(vec2(1.04, 0.98), vec2(0.97, 1.02), n);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 Vw = inverseTransformDirection(normalize(-vViewPosition), viewMatrix);
          vec3 Nw = inverseTransformDirection(normal, viewMatrix);
          float against = pow(clamp(dot(Vw, -uSunDir), 0.0, 1.0), 3.0);
          float lit = clamp(dot(Nw, uSunDir), 0.0, 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * uSunCol * uTrans * against * (1.0 - lit * 0.6);
        }`);
  };
  mat.customProgramCacheKey = () => 'villa-leaf-v1';
  mat.needsUpdate = true;
}

const tmp = new THREE.Vector3();
export function updateFoliageLight(light, sun) {
  tmp.copy(sun.position).sub(sun.target.position).normalize();
  light.uSunDir.value.copy(tmp);
  light.uSunCol.value.copy(sun.color).multiplyScalar(Math.min(sun.intensity, 6) / 3.4);
}
