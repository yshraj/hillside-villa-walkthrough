// Runtime material corrections for the Stage D model.
//
// Why this exists. The exported GLB leaves metallicFactor unset on many materials. glTF defines the default as 1.0, so
// a material with no metallic-roughness texture renders as polished metal and mirrors the sky. That is what made the roof
// slab (material "Plaster"), the terrace concrete and the water blow out white, and the window glass read as grey
// chrome. The fix is applied here, by material name, so it does not depend on re-exporting the 44 MB of partitions.
// The same corrections should be made in the Blender source (tools/blender/materials_realism.py does this for the
// materials it owns).
import * as THREE from 'three';

// Materials that really are metal in the source (kept metallic, but with a sensible roughness).
const METALS = {
  Chrome: { roughness: 0.18, metalness: 1 },
  D_brass: { roughness: 0.32, metalness: 1 },
  Gold: { roughness: 0.3, metalness: 1 },
  BlackMettal: { roughness: 0.35, metalness: 0.9 },
  D_mirror: { roughness: 0.03, metalness: 1 },
  Sink3Metal: { roughness: 0.3, metalness: 1 },
};

// Non-metals that the export left at metalness 1 (or left glossy).
const MATTE = {
  Plaster: { roughness: 0.92, metalness: 0, color: 0xe9e4da },
  Concrete048: { roughness: 0.88, metalness: 0, color: 0xcfcbc3 },
  TilesTravertine: { roughness: 0.6, metalness: 0 },
  stone_pathway_02: { roughness: 0.88, metalness: 0 },
  // R6: the rubble stone was mapped at 3.24 m per texture repeat (texel_probe.mjs), so stones read 0.4-0.6 m across, about
  // twice real random-rubble size (0.15-0.35 m). Two repeats per UV unit restore the physical feature size.
  // Timber, retuned toward the reference's measured finishes (Nature Villa 13 model.js, linear albedo and roughness):
  // smoked teak 0.071 / walnut fluting 0.032 / natural oak 0.30, all at roughness 0.44 with a strong veneer grain. Ours
  // measured walnut 0.097 (#6f513d, desaturated) and Wood049 0.14 (#7c644e, grey-brown) at roughness 0.5-0.6
  // (tools/phase5/material_audit.mjs, rough_probe.mjs). The tint multiplies the albedo map (linear); the roughness factor
  // multiplies the roughness map. Results: walnut ~0.06 (#6b3f24-ish), Wood049 ~0.07 teak-brown; both ~0.45 rough.
  // uvRotate: the authored D_ joinery UVs run the grain across the panel; veneer on doors and tall units runs vertically
  D_tex_walnut: { roughness: 0.75, metalness: 0, tint: [0.8, 0.62, 0.45], uvRotate: Math.PI / 2 },
  Wood049: { roughness: 0.88, metalness: 0, tint: [0.85, 0.55, 0.35] },
  // The island side / shelf veneer was mapped at 56 m per texture repeat (one stretched streak of colour); 36 repeats put
  // the grain at ~1.5 m per repeat, a real veneer sheet.
  // The graphite bed (ABO B07LC84ZYV) is a solid-wood bed whose atlas is a glossy orange veneer (albedo 0.41, #c7a39c):
  // the one cheap-looking surface left in that room. Tinted to the reference's smoked teak (~0.07); the map's grain stays.
  '"B07LC84ZYV_TRB_MDL_MR"': { roughness: 1, metalness: 0, tint: [0.2, 0.17, 0.15] },
  synthetic_wood: { roughness: 0.52, metalness: 0, uvRepeat: 36 },
  rock_wall_11_disp_2k: { roughness: 1, metalness: 0, normalScale: 0.3, uvRepeat: 2 },
  Ground003: { roughness: 1, metalness: 0 },
  D_tex_limewash: { roughness: 0.95, metalness: 0 },
  D_paint_trim: { roughness: 0.55, metalness: 0 },
  D_linen: { roughness: 0.96, metalness: 0 },
  D_stone: { roughness: 0.78, metalness: 0 },
  D_sanitary: { roughness: 0.22, metalness: 0 },
  D_terracotta: { roughness: 0.82, metalness: 0 },
  // R7: frames are powder-coated aluminium, i.e. a paint film: dielectric. Mid metalness (0.65/0.75 before) is unphysical
  // and turned the frames into grey mirrors of the sky.
  // R6/R8: anthracite powder coat (sRGB #2b2926, albedo ~0.025). The export had pure white (albedo 1.0, brighter than any
  // real paint) which washed the facade out; dark frames give the glazing the definition of a contemporary coastal villa.
  // The kitchen joinery (Cube027) shares this material in the source and keeps a white lacquer (see JOINERY below).
  WindowFrame: { roughness: 0.42, metalness: 0, flat: 0x2b2926 },
  Material: { roughness: 0.45, metalness: 0 },
  D_black: { roughness: 0.5, metalness: 0 },
};

// Objects that use the frame material in the source but are not frames: kitchen island and wall units (one mesh, Cube027).
// They get a white lacquer (albedo ~0.75, not the export's 1.0).
const JOINERY = /^Cube027(_|$)/;
let joineryMat = null;
function joinery(src) {
  if (!joineryMat) { joineryMat = src.clone(); joineryMat.name = 'WindowFrame_joinery'; joineryMat.color.setHex(0xe2ded6); joineryMat.roughness = 0.35; joineryMat.metalness = 0; }
  return joineryMat;
}

// The kitchen's tall fridge/oven column was given the bathroom-ceramic white (D_sanitary). Its carcass and integrated
// fridge door become walnut veneer panels (the reference kitchen: "Walnut | fluting" and smoked-teak joinery), sharing
// the corrected D_tex_walnut material. The oven glass, bar, pull and plinth stay black.
const WALNUT_PANELS = /^kitchen_tall_fridge_and_oven_unit_(carcass|fridge_leaf\d*)$/;

const GLASS = new Set(['Glass', 'Glassend', 'D_glass_clear', '911Glass']);
const cache = new Map();

function glass(src, tint, opacity) {
  const key = `glass:${src.name}`;
  if (cache.has(key)) return cache.get(key);
  // No transmission pass: a transmissive material makes three render the whole opaque scene a second time.
  // R7: real glazing has no diffuse film. Before, a light-cyan colour at 20 % opacity was lit by the sun and the sky and
  // laid a milky veil over everything behind a pane. Now the pane is (almost) black diffuse, and the blend is
  //   out = reflection + background x (1 - opacity)
  // (custom blending, ONE / ONE_MINUS_SRC_ALPHA), so the Fresnel reflection is not scaled down by the opacity and the
  // background only loses what the glass really absorbs. The tint is a faint diffuse term in the glass colour.
  const m = new THREE.MeshPhysicalMaterial({
    name: `${src.name}_glass`,
    color: tint,
    metalness: 0,
    roughness: 0.03,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 1.0,
    specularIntensity: 1,
    ior: 1.5,
    clearcoat: 0.0,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  m.userData.glassR7 = true;
  cache.set(key, m);
  return m;
}

function water(src) {
  const key = 'water';
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshPhysicalMaterial({
    name: 'Water_runtime',
    color: 0x6cc4cf,
    map: src.map || null,
    metalness: 0,
    roughness: 0.06,
    transparent: true,
    opacity: 0.82,
    envMapIntensity: 1.4,
    depthWrite: false,
  });
  cache.set(key, m);
  return m;
}

export function correctMaterial(src) {
  const name = src.name;
  if (name === 'Glass' || name === 'D_glass_clear') return glass(src, new THREE.Color(0x020403), 0.13);
  if (name === '911Glass') return glass(src, new THREE.Color(0x010101), 0.45);
  if (name === 'Glassend') return glass(src, new THREE.Color(0x0b1f15), 0.55); // the green edge of thick glass
  if (name === 'D_frosted_film') {
    src.transmission = 0;
    src.transparent = true;
    src.opacity = 0.72;
    src.metalness = 0;
    src.roughness = 0.55;
    src.depthWrite = false;
    return src;
  }
  if (name === 'Water') return water(src);
  if (METALS[name]) {
    Object.assign(src, METALS[name]);
    return src;
  }
  const mat = MATTE[name];
  if (mat) {
    src.roughness = mat.roughness;
    src.metalness = mat.metalness;
    if (mat.normalScale != null && src.normalScale) src.normalScale.setScalar(mat.normalScale);
    if (mat.color != null && src.map) src.color.setHex(mat.color); // gentle tint; the albedo map stays
    if (mat.flat != null && !src.map) src.color.setHex(mat.flat);   // untextured: the colour is the albedo
    if (mat.tint && !src.userData.villaTint) { src.color.multiply(new THREE.Color(...mat.tint)); src.userData.villaTint = true; }
    if (mat.uvRotate) for (const k of ['map', 'normalMap', 'roughnessMap']) {
      const t = src[k]; if (!t || t.userData.villaRotate) continue;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.center.set(0.5, 0.5); t.rotation = mat.uvRotate; t.userData.villaRotate = true; t.needsUpdate = true;
    }
    if (mat.uvRepeat) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
      const t = src[k]; if (!t || t.userData.villaRepeat) continue;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.multiplyScalar(mat.uvRepeat); t.userData.villaRepeat = true; t.needsUpdate = true;
    }
    return src;
  }
  // Anything else that the export left at full metal with no metal texture is a defect, not a design choice.
  if (src.metalness === 1 && !src.metalnessMap) src.metalness = 0;
  return src;
}

export function correctMaterials(root, renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const stats = { corrected: 0, meshes: 0 };
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    stats.meshes++;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const out = list.map((m) => {
      const fixed = m.name === 'WindowFrame' && JOINERY.test(o.name) ? joinery(m) : correctMaterial(m);
      if (fixed !== m) stats.corrected++;
      if (!seen.has(fixed)) {
        seen.add(fixed);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
          if (fixed[k]) fixed[k].anisotropy = aniso;
        }
        fixed.needsUpdate = true;
      }
      return fixed;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
    if (out[0].transparent && out[0].depthWrite === false) o.renderOrder = 2;
  });
  // second pass: object-level material swaps that need another corrected material
  let walnut = null;
  root.traverse((o) => { if (!walnut && o.isMesh && !Array.isArray(o.material) && o.material.name === 'D_tex_walnut') walnut = o.material; });
  if (walnut) root.traverse((o) => { if (o.isMesh && WALNUT_PANELS.test(o.name) && o.material.name === 'D_sanitary') { o.material = walnut; stats.walnutPanels = (stats.walnutPanels || 0) + 1; } });
  // the living rug shares D_linen with the books: give it its own material before mergeStatic so the fabric layer
  // (fabric-detail.js, rule D_linen_rug) can treat it as a knotted pile without texturing the books
  let rug = null;
  root.traverse((o) => { if (o.isMesh && /^living_rug/.test(o.name) && !Array.isArray(o.material) && o.material.name === 'D_linen') { rug ||= Object.assign(o.material.clone(), { name: 'D_linen_rug' }); o.material = rug; } });
  // Appliances: the oven bar and fridge pull share D_black (L 0.012, r 0.5, the same as the shelf books). The reference's
  // appliance hardware is satin nickel, so they become brushed metal. Obsidian lacquer (r 0.14) on the oven glass was tried and
  // rejected: indoors the environment reflection is too weak to show the gloss, so it only read darker
  // (renders/phase5/r6_appliance_board.jpg). The plinth stays matte black.
  const nickel = new THREE.MeshStandardMaterial({ name: 'D_satin_nickel', color: 0xbdb9b2, roughness: 0.35, metalness: 1 });
  root.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && o.material.name === 'D_black' && /^kitchen_tall_fridge_and_oven_unit_(oven_bar|fridge_pull)/.test(o.name)) { o.material = nickel; stats.appliance = (stats.appliance || 0) + 1; } });
  return stats;
}
