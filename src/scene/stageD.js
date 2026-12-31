// Loads the Stage D model (design frame, exported from Blender in three floor partitions: site, ground,
// upper) and places it with the root translation from stage-d-data.js: three = (gx - X0, gy - Z, gz + Y0).
// Textures are KTX2 (Basis ETC1S, transcoded at load; transcoder in public/basis/). Each partition file
// is under the 25 MiB per-file limit. The files are read-only input; nothing is written to them.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acquireKTX2, releaseKTX2 } from './ktx2.js';
import { acquireMeshopt, releaseMeshopt } from './meshopt.js';
import { correctMaterials } from './materials.js';
import { mergeStatic } from './optimize.js';
import { applyLightmaps } from './lightmaps.js';
import { armRelease } from './release.js';

export async function loadStageD(scene, renderer, urls, translation, onProgress, opts = {}) {
  const ktx2 = acquireKTX2(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(acquireMeshopt());
  const root = new THREE.Group();
  root.name = 'stageD';
  root.position.set(translation[0], translation[1], translation[2]);
  let meshes = 0;
  const done = {};
  // Partition names for user-facing loader feedback (site, ground, upper extracted from filename)
  const partitionName = (url) => {
    if (url.includes('site')) return 'site';
    if (url.includes('ground')) return 'ground';
    if (url.includes('upper')) return 'upper';
    return null;
  };
  // Progress (Phase 7 loader): bytes received per file while downloading (opts.bytes: the expected size of each file, from
  // the collision data's stamp, so the total is known before any response arrives), then one 'parsed' event per file as
  // its meshes and KTX2 textures are decoded, then 'materials' once lightmaps and merging are done.
  const parts = await Promise.all(
    urls.map((url, i) =>
      loader.loadAsync(url, (ev) => {
        if (!onProgress) return;
        done[url] = ev.loaded;
        const want = urls.map((u, k) => opts.bytes?.[k] || (u === url ? ev.total : 0) || 0);
        // Include partition name so the loader can show which floor is loading
        onProgress({ stage: 'download', loaded: urls.reduce((s, u) => s + (done[u] ?? 0), 0), total: want.reduce((s, b) => s + b, 0), partition: partitionName(url) });
      }).then((g) => { onProgress?.({ stage: 'parsed', file: i, of: urls.length }); return g; }),
    ),
  ).finally(() => { releaseKTX2(); releaseMeshopt(); });
  const report = { corrected: 0 };
  const lm = opts.lightmaps ? await opts.lightmaps : null; // R3: atlas material clones must exist before mergeStatic
  if (lm) report.lightmaps = { meshes: 0, materials: 0, skipped: 0 };
  for (const gltf of parts) {
    report.corrected += correctMaterials(gltf.scene, renderer).corrected;
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        // Glass must not cast shadows: it would black out every interior the sun shines into.
        const mat = Array.isArray(o.material) ? o.material[0] : o.material;
        o.castShadow = !(mat && mat.transparent);
        o.receiveShadow = true;
      }
    });
    if (lm) { const r = applyLightmaps(gltf.scene, lm); for (const k of Object.keys(r)) report.lightmaps[k] += r[k]; }
    if (opts.merge !== false) {
      const r = mergeStatic(gltf.scene);
      report.merge = [...(report.merge || []), r];
    }
    root.add(gltf.scene);
  }
  root.updateMatrixWorld(true);
  // the upload callbacks must be set before the frame loop first draws the model
  const releaseGeometry = opts.release === false ? null : armRelease(root);
  scene.add(root);
  onProgress?.({ stage: 'materials' });
  return { meshes, ...report, root, releaseGeometry };
}
