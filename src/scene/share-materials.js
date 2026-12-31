// Phase 6: the ground and upper GLBs each carry their own copy of a material both parts use (the bedroom pendants, bulbs,
// blankets and books span both floors). The copies are identical Blender materials, so one instance is kept and the other
// is disposed: fewer shader programs, uniforms and texture uploads. Limited to the Phase 6 and ABO furniture materials,
// which carry no lightmap; Blender's ".002" duplicate suffix is ignored.
const SHAREABLE = /^(P6_|book_|"?B0[0-9A-Z]{8}_|"[A-Z]{36}")/;
export function shareMaterials(root) {
  const keep = new Map();
  let shared = 0;
  const drop = new Set();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const m = o.material;
    if (!SHAREABLE.test(m.name || '') || m.userData?.lightmap) return;
    const key = m.name.replace(/\.\d{3}$/, '');
    const k = keep.get(key);
    if (!k) { keep.set(key, m); return; }
    if (k === m) return;
    o.material = k;
    if (!drop.has(m)) { drop.add(m); shared++; }
  });
  // dispose a dropped copy's textures unless a kept material still uses the same texture object
  const used = new Set();
  for (const m of keep.values()) for (const v of Object.values(m)) if (v?.isTexture) used.add(v);
  for (const m of drop) { for (const v of Object.values(m)) if (v?.isTexture && !used.has(v)) v.dispose(); m.dispose(); }
  return shared;
}
