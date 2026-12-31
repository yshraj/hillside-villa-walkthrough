// Runtime draw-call reduction for the static model.
//
// The exported model has ~1040 meshes sharing ~130 materials, so a frame costs ~2000 draw calls (the model is drawn for
// the camera and its shadow map is only re-rendered when the lighting changes). Everything in it is static, and the walker
// collides against baked data (src/data/stage-d-walk.js), not against these meshes, so meshes that share a material and a
// 12 m cell of space can be merged into one. Cells keep frustum culling useful; the merge key includes the shadow flags and
// the attribute layout so nothing changes visually.
//
// Left unmerged on purpose: transparent materials (they are depth sorted per mesh), the pool water (named, and the pool
// light is placed from it) and anything with an array material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CELL = 12;
const KEEP_NAMES = new Set(['Water_Water_0']);
// Interactive nodes (doors, handles, shutters, sliders, gates) are animated at runtime, so they are never merged.
const INTERACTIVE = /^(DOOR|HANDLE|GARAGE|SLIDER|GATE)_/;

// Makes a geometry ready to take a world transform and be merged. Positions are quantised integers in the GLB and would
// overflow, so they become floats. Normals are transformed as floats and stored again as 16-bit (8 bytes with padding, not
// 12: attribute strides must be multiples of 4). Texture coordinates are not transformed and keep their quantised values.
// Returns a new geometry.
function prepare(source, matrix) {
  const geo = new THREE.BufferGeometry();
  if (source.index) geo.setIndex(source.index.clone());
  for (const [name, a] of Object.entries(source.attributes)) {
    const n = a.count, s = a.itemSize;
    if (name === 'position' || name === 'normal' || name === 'tangent') {
      const out = new Float32Array(n * s);
      const get = ['getX', 'getY', 'getZ', 'getW'];
      for (let i = 0; i < n; i++) for (let k = 0; k < s; k++) out[i * s + k] = a[get[k]](i);
      geo.setAttribute(name, new THREE.BufferAttribute(out, s));
      continue;
    }
    // copy the stored values (de-interleaved), padded to a 4-byte stride
    const src = a.isInterleavedBufferAttribute ? a.data.array : a.array;
    const stride = a.isInterleavedBufferAttribute ? a.data.stride : s;
    const offset = a.isInterleavedBufferAttribute ? a.offset : 0;
    const out = new src.constructor(n * s);
    for (let i = 0; i < n; i++) for (let k = 0; k < s; k++) out[i * s + k] = src[i * stride + offset + k];
    const attr = new THREE.BufferAttribute(out, s, a.normalized);
    if (out instanceof Float32Array) attr.gpuType = THREE.FloatType;
    geo.setAttribute(name, attr);
  }
  geo.applyMatrix4(matrix);
  const normal = geo.attributes.normal;
  if (normal) {
    const out = new Int16Array(normal.count * 4);
    for (let i = 0; i < normal.count; i++) {
      out[i * 4] = Math.round(THREE.MathUtils.clamp(normal.getX(i), -1, 1) * 32767);
      out[i * 4 + 1] = Math.round(THREE.MathUtils.clamp(normal.getY(i), -1, 1) * 32767);
      out[i * 4 + 2] = Math.round(THREE.MathUtils.clamp(normal.getZ(i), -1, 1) * 32767);
    }
    const data = new THREE.InterleavedBuffer(out, 4);
    geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 0, true));
  }
  return geo;
}

// Attributes can only be concatenated when their storage matches.
const layout = (g) => Object.keys(g.attributes).sort().map((k) => {
  const a = g.attributes[k];
  if (k === 'position' || k === 'normal' || k === 'tangent') return k;
  return `${k}:${(a.isInterleavedBufferAttribute ? a.data.array : a.array).constructor.name}:${a.itemSize}:${a.normalized}`;
}).join(',');

// mergeGeometries does not take interleaved attributes: the padded normals are joined here.
function merge(geos) {
  const normals = geos.map((g) => g.attributes.normal);
  if (normals[0]) for (const g of geos) g.deleteAttribute('normal');
  const merged = mergeGeometries(geos, false);
  if (!merged || !normals[0]) return merged;
  const out = new Int16Array(normals.reduce((n, a) => n + a.data.array.length, 0));
  let at = 0;
  for (const a of normals) { out.set(a.data.array, at); at += a.data.array.length; }
  merged.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(out, 4), 3, 0, true));
  return merged;
}

export function mergeStatic(scene) {
  scene.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const groups = new Map();
  let before = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    before++;
    if (o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || KEEP_NAMES.has(o.name) || INTERACTIVE.test(o.name)) return;
    const m = o.material;
    if (m.transparent) return;
    const g = o.geometry;
    if (!g.attributes.position || g.morphAttributes?.position) return;
    g.computeBoundingBox();
    const c = g.boundingBox.clone().applyMatrix4(o.matrixWorld).getCenter(new THREE.Vector3());
    const key = [
      m.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, g.index ? 'i' : 'n', layout(g),
      Math.floor(c.x / CELL), Math.floor(c.y / CELL), Math.floor(c.z / CELL),
    ].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  let merged = 0, removed = 0;
  const m4 = new THREE.Matrix4();
  for (const [, list] of groups) {
    if (list.length < 2) continue;
    const geos = list.map((o) => prepare(o.geometry, m4.multiplyMatrices(inv, o.matrixWorld)));
    const mg = merge(geos);
    for (const g of geos) g.dispose();
    if (!mg) continue;
    mg.computeBoundingBox();
    mg.computeBoundingSphere();
    const mesh = new THREE.Mesh(mg, list[0].material);
    mesh.name = `merged:${list[0].material.name}:${merged}`;
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = list[0].receiveShadow;
    mesh.renderOrder = list[0].renderOrder;
    scene.add(mesh);
    for (const o of list) {
      o.parent.remove(o);
      o.geometry.dispose();
    }
    merged++;
    removed += list.length;
  }
  return { meshesBefore: before, groupsMerged: merged, meshesRemoved: removed };
}
