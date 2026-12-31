// Phase 5 R3: baked indirect light in separable channels (UV1 lightmaps), recoloured per lighting mode at runtime.
//
// The bake (research/implementation/tools/blender/bake_lightmaps.py, encode_lightmaps.py) stores per atlas:
//   <atlas>.png       R = ambient occlusion, G = sky visibility incl. bounce (white world), B = day-sun bounce (indirect only)
//   <atlas>_lamp.png  room-lamp irradiance (one lamp per room anchor, the anchors the runtime lamp pool uses)
// each as (v / scale)^(1/2.2) in 8 bits; manifest.json holds the scales and the object -> atlas assignment.
//
// On a lightmapped surface the shader replaces the flat indirect light (hemisphere + environment, dimmed indoors by one
// scalar per room) with:  outdoor hemisphere and environment irradiance x sky  +  sun colour x sun bounce  +  lamp colour x
// lamp. It is one bake and four colour sets: the mode values come from environment.js every frame. The real-time sun and
// its shadow map stay as they are. The window area lights and the room lamp pool, which stand in for exactly what the bake
// now carries, are scaled out on these surfaces only, so nothing is counted twice. AO dims the environment reflections.
//
// Each atlas gets its own material clone before mergeStatic (merging groups by material), and only meshes whose geometry
// carries uv1 (glTF TEXCOORD_1) are touched. Moving parts (doors, handles) and glass are never in the manifest.
import * as THREE from 'three';
import { acquireKTX2, releaseKTX2 } from './ktx2.js';

const DEFAULT_BASE = 'assets/lightmaps/';
const LAMP_POOL = 4; // environment.js adds its four room lamps first, so they are point lights 0..3

// Shared uniforms (one object, referenced by every lightmapped material).
export const LM_UNIFORMS = {
  uLmOn: { value: 1 },
  uLmHemiSky: { value: new THREE.Color() },
  uLmHemiGround: { value: new THREE.Color() },
  uLmEnvFix: { value: 1 },
  uLmSun: { value: new THREE.Color() },
  uLmLamp: { value: new THREE.Color() },
  uLmSkyGain: { value: 1 },
  uLmSkyPow: { value: 1 },
  uLmBounceTint: { value: new THREE.Color(1, 1, 1) },
  uLmDebug: { value: 0 },   // 1 sky, 2 ao, 3 sun bounce, 4 lamp (encoded values, for QA)
};

const sanitize = (n) => THREE.PropertyBinding.sanitizeNodeName(n);

export async function loadLightmaps(renderer, base = DEFAULT_BASE) {
  const res = await fetch(base + 'manifest.json');
  if (!res.ok) throw new Error(`lightmap manifest ${res.status}`);
  const mf = await res.json();
  const loader = new THREE.TextureLoader();
  const ktx2 = acquireKTX2(renderer);
  const tex = async (url, format = THREE.RGBAFormat) => {
    // Phase 8: the atlases are KTX2 (UASTC with their own mipmaps) and stay compressed on the GPU; the lamp atlases are PNG.
    const compressed = url.endsWith('.ktx2');
    const t = await (compressed ? ktx2 : loader).loadAsync(base + url);
    if (compressed) {
      // the transcoded pixels are freed once uploaded (a lost context reloads the page, main.js)
      t.onUpdate = () => { for (const mip of t.mipmaps) mip.data = null; t.onUpdate = null; };
    } else {
      t.format = format;
      t.generateMipmaps = true; t.flipY = false;
    }
    t.channel = 1; t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const atlases = {};
  await Promise.all(Object.entries(mf.atlases).map(async ([k, a]) => {
    // the shader reads only the red channel of the lamp atlas: upload it as one channel (a quarter of the memory)
    const [map, lamp] = await Promise.all([tex(a.map), tex(a.lamp, THREE.RedFormat)]);
    atlases[k] = { map, lamp, scale: new THREE.Vector4(a.scale.ao, a.scale.sky, a.scale.sun, a.scale.lamp) };
  })).finally(releaseKTX2);
  const objects = new Map(Object.entries(mf.objects).map(([n, a]) => [sanitize(n), a]));
  return { atlases, objects, manifest: mf };
}

function patch(m, atlas) {
  m.lightMap = atlas.map;          // gives the uv1 plumbing (vLightMapUv); the lights_fragment_maps chunk is replaced below
  m.lightMapIntensity = 1;
  m.userData.lightmap = true;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, LM_UNIFORMS, { lmLampMap: { value: atlas.lamp }, lmScale: { value: atlas.scale } });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D lmLampMap; uniform vec4 lmScale; uniform float uLmOn, uLmEnvFix, uLmSkyGain, uLmSkyPow, uLmDebug;
uniform vec3 uLmHemiSky, uLmHemiGround, uLmSun, uLmLamp, uLmBounceTint;`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
        .replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
          `getPointLightInfo( pointLight, geometryPosition, directLight );
		directLight.color *= ( UNROLLED_LOOP_INDEX < ${LAMP_POOL} ) ? 1.0 - uLmOn : 1.0;`)
        .replace('RE_Direct_RectArea( rectAreaLight,', 'rectAreaLight.color *= 1.0 - uLmOn;\n\t\tRE_Direct_RectArea( rectAreaLight,'))
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
	if ( uLmDebug > 0.5 ) { vec4 lmE = texture2D( lightMap, vLightMapUv ); float lmD = uLmDebug < 1.5 ? lmE.g : uLmDebug < 2.5 ? lmE.r : uLmDebug < 3.5 ? lmE.b : texture2D( lmLampMap, vLightMapUv ).r; gl_FragColor = vec4( vec3( lmD ), 1.0 ); }`)
      .replace('#include <lights_fragment_maps>', `
#if defined( RE_IndirectDiffuse )
	vec3 lmT = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * lmScale.xyz;
	float lmL = pow( texture2D( lmLampMap, vLightMapUv ).r, 2.2 ) * lmScale.w;
	// The white-world bake already encodes which way a surface faces (a ceiling only receives bounce), so the runtime sky
	// colour is taken mostly along world-up, with a little of the surface direction kept for exterior modelling.
	// Open surfaces (exteriors, sky > ~0.5) keep the full surface direction and the physical value, as before R3.
	float lmExt = smoothstep( 0.12, 0.5, lmT.y );
	vec3 lmUpV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
	vec3 lmDirV = normalize( mix( lmUpV, geometryNormal, mix( 0.3, 1.0, lmExt ) ) );
	vec3 lmDirW = inverseTransformDirection( lmDirV, viewMatrix );
	vec3 lmHemi = mix( uLmHemiGround, uLmHemiSky, 0.5 * lmDirW.y + 0.5 );
	vec3 lmIbl = vec3( 0.0 );
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( STANDARD )
		lmIbl = getIBLIrradiance( lmDirV ) * uLmEnvFix;
	#endif
	float lmSky = mix( pow( max( lmT.y, 0.0 ), uLmSkyPow ) * uLmSkyGain, lmT.y, lmExt );
	// Deep in a room the light has bounced off warm floors and walls: shift toward the mode's indoor bounce tint there.
	float lmOpen = clamp( lmT.y * 4.0, 0.0, 1.0 );
	vec3 lmSkyCol = lmHemi + lmIbl;
	lmSkyCol = mix( uLmBounceTint * dot( lmSkyCol, vec3( 0.2126, 0.7152, 0.0722 ) ), lmSkyCol, lmOpen );
	vec3 lmIrr = lmSkyCol * lmSky + uLmSun * lmT.z + uLmLamp * lmL;
	irradiance = mix( irradiance, lmIrr, uLmOn );
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( STANDARD )
		iblIrradiance += getIBLIrradiance( geometryNormal ) * ( 1.0 - uLmOn );   // pre-R3 path when switched off
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	float lmSpec = mix( 1.0, uLmEnvFix * clamp( lmT.y * 2.5, 0.0, 1.0 ) * lmT.x, uLmOn );
	radiance += iblRadiance * lmSpec;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * lmSpec;
	#endif
#endif
`);
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|villa-lightmap-v1`;
  m.needsUpdate = true;
}

// Assign atlas materials under a loaded glTF scene. Call before mergeStatic. Returns counts for the report.
export function applyLightmaps(root, lm) {
  const clones = new Map(); // `${material.uuid}|${atlas}` -> clone
  let meshes = 0, skipped = 0;
  root.traverse((o) => {
    const atlasName = lm.objects.get(o.name);
    if (!atlasName) return;
    const atlas = lm.atlases[atlasName];
    if (!atlas) return;
    o.traverse((c) => {
      if (!c.isMesh || Array.isArray(c.material)) return;
      if (!c.geometry.attributes.uv1 || c.material.transparent || !c.material.isMeshStandardMaterial) { skipped++; return; }
      const key = `${c.material.uuid}|${atlasName}`;
      if (!clones.has(key)) { const cm = c.material.clone(); cm.name = `${c.material.name}@lm:${atlasName}`; patch(cm, atlas); clones.set(key, cm); }
      c.material = clones.get(key);
      meshes++;
    });
  });
  return { meshes, materials: clones.size, skipped };
}

// Per frame, from environment.js: outdoor hemisphere colours (intensity applied), the factor that undoes the indoor
// environment dimming, sun and lamp colours. on = 0 restores the old look (A/B and ?lightmaps=0).
export function setLightmapFrame({ hemiSky, hemiGround, envFix, sun, lamp, on = 1, skyGain = 1, skyPow = 1, bounceTint = null }) {
  const u = LM_UNIFORMS;
  u.uLmHemiSky.value.copy(hemiSky); u.uLmHemiGround.value.copy(hemiGround);
  u.uLmEnvFix.value = envFix; u.uLmSun.value.copy(sun); u.uLmLamp.value.copy(lamp);
  u.uLmOn.value = on; u.uLmSkyGain.value = skyGain; u.uLmSkyPow.value = skyPow;
  if (bounceTint) u.uLmBounceTint.value.copy(bounceTint);
}
