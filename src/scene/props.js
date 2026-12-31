// Phase 5 R4: restrained table and bedside dressing with scanned Poly Haven CC0 props (the same library the reference
// project dresses with: tea_set_01, ceramic_vase_02/03, potted_plant_04, wooden_bowl_01). Sidecar GLBs in
// public/assets/props/ (meshopt + WebP, built from the Poly Haven 1k glTFs; see docs/glb-villa/ASSET_ATTRIBUTIONS.md).
//
// Each prop stands on a surface found by research/implementation/tools/phase5/surface_probe.mjs (named furniture,
// unmerged scene). At load the height is re-measured by a ray straight down onto the house model, so the prop sits on
// the real top even if a table moves in a later build; a prop whose ray finds no surface near the expected height is
// skipped rather than left floating. Props cast and receive shadows; they are not lightmap receivers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acquireMeshopt, releaseMeshopt } from './meshopt.js';
import SHRUBS from '../data/shrubs-p7.json' with { type: 'json' };

// Three.js world coordinates (x, z), expected surface height y, yaw (radians), uniform scale.
export const PROPS = [
  { id: 'tea_set_01', x: 8.185, z: -8.85, y: 0.70, yaw: Math.PI / 2, on: 'dining table' },
  { id: 'ceramic_vase_03', x: 8.22, z: -9.62, y: 0.70, yaw: 0.4, on: 'dining table, far end' },
  { id: 'ceramic_vase_02', x: 13.25, z: -8.5, y: 0.142, yaw: 1.1, on: 'living coffee table' },
  { id: 'wooden_bowl_01', x: 12.1, z: -10.15, y: 3.69, yaw: 0.3, on: 'family coffee table' },
  { id: 'potted_plant_04', x: 21.475, z: -4.225, y: 0.53, yaw: 2.0, on: 'olive suite bedside' },
  { id: 'ceramic_vase_03', x: 7.075, z: -8.725, y: 3.84, yaw: 5.0, on: 'graphite bedside' },

  // Phase 7: dining table dressing: a wooden bowl at the near end.
  { id: 'wooden_bowl_02', x: 8.185, z: -8.1, y: 0.70, yaw: 0.9, on: 'dining table, near end' },

  // Phase 7: potted plants where the hand-made pots with floating 80-triangle foliage blobs stood (removed in Blender).
  { id: 'potted_plant_01', x: 14.645, z: -10.754, y: 0.0, yaw: 0.6, s: 0.85, on: 'living planter' },
  { id: 'potted_plant_02', x: 18.795, z: -1.704, y: 3.313, yaw: 2.4, s: 0.9, on: 'verandah planter' },
  { id: 'potted_plant_01', x: 18.995, z: -12.154, y: 7.28, yaw: 3.9, s: 0.9, on: 'roof planter north' },
  { id: 'potted_plant_02', x: 18.995, z: -6.054, y: 7.28, yaw: 1.2, s: 1.0, on: 'roof planter south' },

  // Phase 7: the supplied model's speckled dark shrubs, blue-textured ferns and white-edged bushes were removed in Blender;
  // Poly Haven ferns and Mediterranean shrubs stand in their places (`ground`: the terrain height is measured, not given).
  { id: 'othonna_cerarioides', x: 22.63, z: -1.65, y: -0.26, yaw: 0.3, s: 0.6, ground: true, on: 'drive-side shrub (was dark ball 1)' },
  { id: 'othonna_cerarioides', x: 18.4, z: 3.01, y: -2.86, yaw: 2.1, s: 0.6, ground: true, on: 'by the entrance steps (was dark ball 2)' },
  { id: 'othonna_cerarioides', x: 23.96, z: -5.79, y: -0.38, yaw: 4.0, s: 0.62, ground: true, on: 'east side (was dark ball 3)' },
  { id: 'othonna_cerarioides', x: 24.12, z: -11.88, y: -0.5, yaw: 5.2, s: 0.58, ground: true, on: 'north east (was dark ball 4)' },
  { id: 'othonna_cerarioides', x: 17.73, z: -2.5, y: -0.07, yaw: 1.4, s: 0.55, ground: true, on: 'garden bed (was variegated bush)' },
  { id: 'othonna_cerarioides', x: 13.97, z: 2.23, y: -2.44, yaw: 3.3, s: 0.55, ground: true, on: 'drive bank west' },
  { id: 'fern_02', x: 22.62, z: 8.36, y: -3.36, yaw: 0.9, s: 0.7, ground: true, on: 'drive bank east (was variegated bush)' },
  { id: 'fern_02', x: 23.69, z: -1.27, y: -0.19, yaw: 2.7, s: 0.7, ground: true, on: 'east bed (was variegated bush)' },
  { id: 'fern_02', x: 25.05, z: -10.6, y: -0.33, yaw: 4.4, s: 0.7, ground: true, on: 'north east bed (was variegated bush)' },
  { id: 'fern_02', x: 17.18, z: -1.41, y: -0.46, yaw: 0.2, s: 0.5, ground: true, on: 'fern (was blue fern 1)' },
  { id: 'fern_02', x: 18.75, z: 3.8, y: -4.28, yaw: 1.9, s: 0.8, ground: true, on: 'fern by the steps (was blue fern 2)' },
  { id: 'fern_02', x: 24.47, z: 11.04, y: -4.21, yaw: 3.6, s: 0.8, ground: true, on: 'fern (was blue fern 3)' },
  { id: 'fern_02', x: 4.08, z: -2.95, y: -1.58, yaw: 5.0, s: 0.8, ground: true, on: 'fern west (was blue fern 4)' },
  { id: 'fern_02', x: 15.25, z: 10.92, y: -4.54, yaw: 0.7, s: 0.8, ground: true, on: 'fern (was blue fern 5)' },
  { id: 'fern_02', x: 24.33, z: -4.35, y: -1.1, yaw: 2.2, s: 0.8, ground: true, on: 'fern east (was blue fern 6)' },
  { id: 'fern_02', x: 9.06, z: -20.72, y: -1.2, yaw: 4.1, s: 0.6, ground: true, on: 'fern rear (was blue fern 7)' },
];

// The 15 identical dark dogwood balls of the supplied model, replaced one for one (positions measured in Blender and written by
// phase7_additions.py): mostly Mediterranean shrub clusters, with a fern clump in every fourth place, at varied scale and turn.
SHRUBS.shrubs.forEach((s, i) => {
  const fern = i % 4 === 3;
  PROPS.push({ id: fern ? 'fern_02' : 'othonna_cerarioides', x: s.x, z: -s.y, y: s.z, yaw: (i * 2.399) % (2 * Math.PI), s: fern ? 1.0 : 0.55 + (i % 3) * 0.08, ground: true, on: `shrub ${i} (was a dogwood ball)` });
});

export async function loadProps({ scene, root, compile }) {
  const loader = new GLTFLoader().setMeshoptDecoder(acquireMeshopt());
  const ids = [...new Set(PROPS.map((p) => p.id))];
  const protos = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await loader.loadAsync(`assets/props/${id}.glb`)).scene])).finally(releaseMeshopt));
  const group = new THREE.Group(); group.name = 'props';
  const rc = new THREE.Raycaster(), up = new THREE.Vector3(), placed = [], skipped = [];
  for (const p of PROPS) {
    // each drop is tens of milliseconds of raycasting against the house: let frames and input through between them
    await new Promise((r) => setTimeout(r));
    rc.set(new THREE.Vector3(p.x, p.y + (p.ground ? 2.5 : 0.6), p.z), new THREE.Vector3(0, -1, 0));
    // Upward-facing hit nearest the expected height (pendant shades above a table also face up). Outdoor plants
    // (`ground`) take the highest surface below a start 2.5 m over the expected height: the terrain is not a flat modelled slab.
    const hit = rc.intersectObject(root, true).filter((h) => h.object.isMesh && h.face && up.copy(h.face.normal).transformDirection(h.object.matrixWorld).y > 0.5)
      .sort((a, b) => (p.ground ? b.point.y - a.point.y : Math.abs(a.point.y - p.y) - Math.abs(b.point.y - p.y)))[0];
    if (!hit || (!p.ground && Math.abs(hit.point.y - p.y) > 0.12)) { skipped.push(p.id + '@' + p.on); continue; }
    const o = protos[p.id].clone(true);
    const box = new THREE.Box3().setFromObject(o);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    o.position.set(-cx, -box.min.y, -cz);                                  // base centre at the origin
    const w = new THREE.Group(); w.add(o); w.rotation.y = p.yaw; if (p.s) w.scale.setScalar(p.s); w.position.set(p.x, hit.point.y + 0.001, p.z); w.name = `prop-${p.id}`;
    w.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    group.add(w); placed.push(p.id + '@' + p.on);
  }
  await compile?.(group);       // shaders first, so the props do not stall the frame they appear in
  scene.add(group);
  return { group, placed, skipped };
}
