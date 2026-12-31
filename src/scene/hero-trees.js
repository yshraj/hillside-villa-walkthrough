// Phase 5 R5: scanned coastal trees (Poly Haven island_tree_01/02/03, CC0) around the plot, replacing the near blob crowns.
// Each tree is a THREE.LOD: LOD0 (~170-300k triangles) inside HERO_NEAR metres, LOD1 (~32-58k) out to HERO_CULL, then nothing
// (the old instanced blob trees remain beyond ~120 m, where they sit in the distance haze). Files are sidecar GLBs
// (public/assets/trees/, KTX2 textures, meshopt) built by research/implementation/tools/build_trees_phase5.sh.
// These are olive-LIKE coastal trees (twisted trunk, small leaves); they are NOT olive trees.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acquireKTX2, releaseKTX2 } from './ktx2.js';
import { acquireMeshopt, releaseMeshopt } from './meshopt.js';
import { patchLeafMaterial } from './foliage.js';

export const HERO_URLS = ['assets/trees/island_tree_01.glb', 'assets/trees/island_tree_02.glb', 'assets/trees/island_tree_03.glb'];
const HERO_NEAR = 38, SHADOW_R = 62;
// Low tier gets 8 trees (vs 22 for high) saving ~15MB of geometry and textures.
// Low tier also uses a reduced cull distance (80m vs 140m) so distant trees disappear sooner.
const COUNT = { low: 8, medium: 16, high: 22 };
const HERO_CULL_BY_TIER = { low: 80, medium: 140, high: 140 };
// Shade trees inside the plot, inside the sun shadow box (+-34 m around CENTER), so canopies cast real shadow on the house
// and deck. Spots are on planting ground the walker cannot stand on (tools/phase5/plot_spots.mjs: raycast from above, not
// walkable, >8 m clear overhead); y is the model's own ground there (Ground003), not the far terrain function.
const NEAR = [
  { x: 3.0, z: -17.0, y: -1.75, kind: 0, s: 1.35, yaw: 0.6 },    // west bank top, beside the rear deck (sunward: its shadow falls on the deck)
  { x: 27.0, z: -18.5, y: -0.97, kind: 2, s: 1.7, yaw: 2.1 },  // east garden, rear
  { x: 30.0, z: 11.5, y: -0.88, kind: 1, s: 1.35, yaw: 4.0 },   // street corner, front
  { x: 12.0, z: -30.8, y: -1.25, kind: 0, s: 1.45, yaw: 5.2 },   // rear boundary
];

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export async function loadHeroTrees({ scene, renderer, surroundings, foliageLight, tier = 'high', frame, compile }) {
  const { height, onIsland } = surroundings;
  const { ISL, CENTER, ROAD, SEA_Y } = frame;
  const HERO_CULL = HERO_CULL_BY_TIER[tier] ?? HERO_CULL_BY_TIER.high;
  const ktx2 = acquireKTX2(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(acquireMeshopt());
  const kinds = await Promise.all(HERO_URLS.map((u) => loader.loadAsync(u))).finally(() => { releaseKTX2(); releaseMeshopt(); });
  const group = new THREE.Group(); group.name = 'hero-trees';
  const patched = new Set();
  const protos = kinds.map((g) => {
    const lod0 = g.scene.getObjectByName('LOD0'), lod1 = g.scene.getObjectByName('LOD1');
    g.scene.traverse((o) => { if (o.isMesh) { for (const m of [].concat(o.material)) { if (/leaves/.test(m.name) && !patched.has(m)) { patchLeafMaterial(m, foliageLight); patched.add(m); } m.envMapIntensity = 1; } } });
    const box = new THREE.Box3().setFromObject(lod1); // the trunk base sits at the lowest point
    return { lod0, lod1, base: box.min.y, cx: (box.min.x + box.max.x) / 2, cz: (box.min.z + box.max.z) / 2 };
  });
  const R = rng(5150229);
  const want = COUNT[tier] ?? COUNT.high; const placed = [];
  let tries = 0;
  while (placed.length < want && tries++ < 4000) {
    const r = 26 + Math.pow(R(), 0.8) * 92, a = R() * Math.PI * 2;
    const x = CENTER.x + Math.cos(a) * r, z = CENTER.z + Math.sin(a) * r;
    const dxI = Math.max(ISL.x0 - x, 0, x - ISL.x1), dzI = Math.max(ISL.z0 - z, 0, z - ISL.z1);
    if (Math.hypot(dxI, dzI) < 7) continue;
    if (z > ISL.z1 && z < ROAD.z1 + 4.5) continue;               // street frontage
    if (onIsland(x, z)) continue;
    const y = height(x, z); if (y < SEA_Y + 3) continue;
    const e = 3, sl = Math.hypot(height(x + e, z) - y, height(x, z + e) - y) / e; if (sl > 0.5) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 11)) continue;
    placed.push({ x, z, y, r, kind: Math.floor(R() * 3), s: 1.25 + R() * 0.8, yaw: R() * Math.PI * 2, sq: 0.92 + R() * 0.2 });
  }
  const near = tier === 'low' ? NEAR.slice(0, 2) : NEAR;
  const all = placed.concat(near.map((n) => ({ ...n, r: Math.hypot(n.x - CENTER.x, n.z - CENTER.z), sq: 1, ground: n.y, shade: true })));
  for (const p of all) {
    const k = protos[p.kind];
    const lod = new THREE.LOD(); lod.name = `hero-tree-${p.kind + 1}`;
    const casts = p.r < SHADOW_R;
    const levels = tier === 'low' ? [[k.lod1.clone(), 0]] : [[k.lod0.clone(), 0], [k.lod1.clone(), HERO_NEAR]];
    for (const [o, d] of levels) { o.position.x -= k.cx; o.position.y -= k.base; o.position.z -= k.cz; /* nodes carry a quantisation translation: offset it, never replace it */ o.traverse((m) => { if (m.isMesh) { m.castShadow = casts; m.receiveShadow = true; } }); const w = new THREE.Group(); w.add(o); lod.addLevel(w, d); }
    lod.addLevel(new THREE.Object3D(), HERO_CULL);
    if (p.shade) lod.userData.groundY = p.ground;
    lod.position.set(p.x, p.y - 0.05, p.z); lod.rotation.y = p.yaw; lod.scale.set(p.s, p.s * p.sq, p.s);
    group.add(lod);
  }
  await compile?.(group);       // shaders first, so the trees do not stall the frame they appear in
  scene.add(group);
  renderer.shadowMap.needsUpdate = true;
  return { group, count: placed.length, near: near.length, kinds: kinds.length, tier };
}
