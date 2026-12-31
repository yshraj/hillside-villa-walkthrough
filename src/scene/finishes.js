// Four material finishes (the names follow the Styles panel of the reference: Atelier, Honey oak, Mineral, Sienna).
// The supplied model carries no finish tags, so surfaces are assigned a role by material name below. A finish is applied
// as a tint relative to the first finish (Atelier = the model as exported), so textured materials keep their texture and
// only shift in hue and value. Colours are original choices.
export const FINISHES = [
  { id: 'atelier', label: 'Atelier', wall: '#efe9df', timber: '#b98a5e', floor: '#d8d2c7', accent: '#8a9a86' },
  { id: 'honey-oak', label: 'Honey oak', wall: '#f1e4cc', timber: '#d29a52', floor: '#cdb999', accent: '#b27a3c' },
  { id: 'mineral', label: 'Mineral', wall: '#dfe3e0', timber: '#7b7f78', floor: '#b3b8b4', accent: '#5d7a80' },
  { id: 'sienna', label: 'Sienna', wall: '#efd3c0', timber: '#8a5233', floor: '#c9ad98', accent: '#c05a3a' },
];

// material name -> role. Interior surfaces only: the exterior render, the stone and the glass are not restyled.
export const ROLE_BY_MATERIAL = {
  D_tex_limewash: 'wall', D_paint_trim: 'wall', O_paint_satin_white: 'wall',
  D_tex_walnut: 'timber', Wood049: 'timber', synthetic_wood: 'timber', O_timber_slat: 'timber',
  D_tex_terrazzo_warm: 'floor', D_tex_terrazzo_grey: 'floor', D_inlay_floor: 'floor', TilesTravertine: 'floor',
  D_sage: 'accent', D_olive: 'accent', D_ochre: 'accent', D_indigo: 'accent', D_terracotta: 'accent',
};

let roles = null;
function collect(scene) {
  const out = [];
  const seen = new Set();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || seen.has(m) || !m.color) continue;
      seen.add(m);
      const role = ROLE_BY_MATERIAL[m.name];
      if (role) out.push({ m, role, base: m.color.clone() });
    }
  });
  return out;
}

export function applyFinish(scene, finish) {
  roles = roles || collect(scene);
  const ref = FINISHES[0];
  const c = new (roles[0]?.base.constructor || Object)();
  for (const { m, role, base } of roles) {
    c.set(finish[role]);
    const r0 = new base.constructor(ref[role]);
    // tint = finish / atelier per channel (clamped), applied to the material's original colour
    m.color.setRGB(Math.min(1.6, base.r * (c.r / Math.max(r0.r, 1e-3))), Math.min(1.6, base.g * (c.g / Math.max(r0.g, 1e-3))), Math.min(1.6, base.b * (c.b / Math.max(r0.b, 1e-3))));
  }
}
export const finishRoleCount = () => (roles ? roles.length : 0);
