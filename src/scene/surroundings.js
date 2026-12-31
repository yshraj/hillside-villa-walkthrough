// Everything around the supplied model: terrain, road, sea and trees, so that no view ever shows where the model's own
// ground ends.
//
// The model is a ragged island of ground (about 36 x 45 m) with nothing beyond it. Its ground height is sampled in
// src/data/terrain-grid.js. This module builds one polar-grid terrain mesh (fine near the island, coarser with distance
// out to 2.5 km) whose height
//   - under the island is the island surface minus 0.35 m (so the island's own ground shows, and the two cannot z-fight),
//   - next to the island continues the island's edge height (nearest-edge fill, then smoothed), and
//   - further out becomes the setting of a coastal hillside: the land rises behind the house, rises gently at the sides
//     and falls away in front of the street towards a sea.
// Trees are instanced (two detail levels by distance) and tinted per instance. Distant hills and the sea are fogged
// into the sky colour by the scene fog (set per lighting mode in environment.js).
import * as THREE from 'three';
import { createFoliageLight, patchLeafMaterial, updateFoliageLight } from './foliage.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TERRAIN_GRID as G } from '../data/terrain-grid.js';

// The island's rectangle in three coordinates (from the height grid): x -4..32, z -30..15.
export const ISL = { x0: -4, x1: 32, z0: -30, z1: 15 };
export const CENTER = { x: 14, z: -8 };
export const SEA_Y = -33;
export const ROAD = { z0: 17.6, z1: 24.4, y: -3.3 };

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (ix, iz) => {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += (vnoise(x * f, z * f) - 0.5) * 2 * a;
    a *= 0.5;
    f *= 2.03;
  }
  return s;
}

// ---- ground height -------------------------------------------------------------------------------------------------
// Fill grid: the island's height grid, extended MARGIN metres on every side with nearest-edge values, then smoothed.
const MARGIN = 70;
function buildFill() {
  const nx = G.nx + 2 * MARGIN, nz = G.nz + 2 * MARGIN;
  const h = new Float32Array(nx * nz).fill(NaN);
  const isl = new Uint8Array(nx * nz);
  for (let j = 0; j < G.nz; j++) {
    for (let i = 0; i < G.nx; i++) {
      const v = G.h[j * G.nx + i];
      if (v > -900) {
        const k = (j + MARGIN) * nx + (i + MARGIN);
        h[k] = v;
        isl[k] = 1;
      }
    }
  }
  // Close one-cell holes inside the island (ray misses between meshes).
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 1; j < nz - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        if (isl[k]) continue;
        const n = [k - 1, k + 1, k - nx, k + nx].filter((q) => isl[q]);
        if (n.length >= 3) {
          h[k] = n.reduce((s, q) => s + h[q], 0) / n.length;
          isl[k] = 2;
        }
      }
    }
  }
  // Holes under the building (no ground ray hit, but ground on all four sides within 32 m): hide the terrain deep below,
  // otherwise the nearest-edge fill would raise it into the garage and the house.
  const hole = [];
  for (let j = 1; j < nz - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (isl[k]) continue;
      let all = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let t = 1; t <= 32; t++) {
          const a = i + di * t, b = j + dj * t;
          if (a < 0 || b < 0 || a >= nx || b >= nz) break;
          if (isl[b * nx + a]) { all++; break; }
        }
      }
      if (all === 4) hole.push(k);
    }
  }
  for (const k of hole) { isl[k] = 4; h[k] = -7; }
  const covered = isl.slice();
  // Nearest-edge fill by repeated 4-neighbour dilation (cheap at this size), with distance bookkeeping.
  const dist = new Float32Array(nx * nz).fill(0);
  let frontier = [];
  for (let k = 0; k < nx * nz; k++) if (covered[k]) frontier.push(k);
  let d = 0;
  while (frontier.length) {
    d++;
    const next = [];
    for (const k of frontier) {
      const i = k % nx, j = (k / nx) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const q = b * nx + a;
        if (!covered[q]) {
          covered[q] = 3;
          h[q] = h[k];
          dist[q] = d;
          next.push(q);
        }
      }
    }
    frontier = next;
  }
  // Smooth the outside (not the island) so the nearest-edge steps become a gentle surface.
  for (let pass = 0; pass < 14; pass++) {
    const src = h.slice();
    for (let j = 1; j < nz - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        if (isl[k]) continue;
        h[k] = (src[k] * 4 + src[k - 1] + src[k + 1] + src[k - nx] + src[k + nx]) / 8;
      }
    }
  }
  return { nx, nz, h, isl };
}

function makeHeight() {
  const F = buildFill();
  const sampleF = (x, z) => {
    const fx = Math.min(F.nx - 1.001, Math.max(0, (x - G.x0) / G.step + MARGIN));
    const fz = Math.min(F.nz - 1.001, Math.max(0, (z - G.z0) / G.step + MARGIN));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = j * F.nx + i;
    const a = F.h[k], b = F.h[k + 1], c = F.h[k + F.nx], d = F.h[k + F.nx + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const onIsland = (x, z) => {
    const i = Math.round((x - G.x0) / G.step) + MARGIN, j = Math.round((z - G.z0) / G.step) + MARGIN;
    if (i < 0 || j < 0 || i >= F.nx || j >= F.nz) return false;
    return F.isl[j * F.nx + i] !== 0;
  };
  function ramp(x, z) {
    const dL = Math.max(0, ISL.x0 - x), dR = Math.max(0, x - ISL.x1);
    const dB = Math.max(0, ISL.z0 - z), dF = Math.max(0, z - ISL.z1);
    const dSide = Math.max(dL, dR);
    const back = 24 * (1 - Math.exp(-dB / 55)) + 0.05 * dB;
    const side = 7 * (1 - Math.exp(-dSide / 45)) + 0.022 * dSide;
    const front = -smooth(28, 70, dF) * Math.min(dF - 28, 160) * 0.2 - Math.max(0, dF - 188) * 0.04;
    return Math.max(back, side) + front;
  }
  function height(x, z) {
    const base = onIsland(x, z) ? sampleF(x, z) - 0.38 : sampleF(x, z);
    const dx = Math.max(ISL.x0 - x, 0, x - ISL.x1), dz = Math.max(ISL.z0 - z, 0, z - ISL.z1);
    const d = Math.hypot(dx, dz);
    const rolling = fbm(x * 0.011 + 9.1, z * 0.011 - 3.7) * 7 * smooth(18, 90, d) + fbm(x * 0.045, z * 0.045) * 1.1 * smooth(8, 45, d);
    // The street band is flat; hills behind and either side get a bold far silhouette.
    const far = smooth(250, 1100, d) * (Math.max(0, fbm(x * 0.0035 + 4, z * 0.0035 + 8, 5)) * 190 + (z < ISL.z0 ? 40 : 10));
    let y = base + (d === 0 ? 0 : ramp(x, z) + rolling + far);
    return Math.max(y, SEA_Y - 14);
  }
  return { height, onIsland };
}

// ---- trees ---------------------------------------------------------------------------------------------------------
function blob(radius, detail, jitter, seed, color, y, sx = 1, sy = 1, sz = 1, ox = 0, oz = 0) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4); // shared vertices -> smooth normals, so the crown reads as foliage, not as facets
  const r = rng(seed);
  const ph = [r() * 9, r() * 9, r() * 9];
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
    // two octaves of 3D-ish noise on the radius: a lumpy crown
    const n = Math.sin(x * 2.1 + ph[0]) * Math.sin(yy * 2.3 + ph[1]) * Math.sin(z * 2.2 + ph[2]) * 0.6 + Math.sin(x * 5.3 + yy * 4.1 + ph[1]) * Math.sin(z * 5.7 + ph[0]) * 0.4;
    const s = 1 + n * jitter * 0.55;
    p.setXYZ(i, x * s * sx + ox, yy * s * sy + y, z * s * sz + oz);
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    // Darker underneath, lighter on top: a cheap stand-in for light attenuation inside a crown.
    const t = THREE.MathUtils.clamp((p.getY(i) - y) / (radius * sy * 1.2) * 0.5 + 0.5, 0, 1);
    const k = 0.7 + 0.5 * t;
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.toNonIndexed();
}
function trunk(h, r, color) {
  const g = new THREE.CylinderGeometry(r * 0.6, r, h, 6, 1, true);
  g.translate(0, h / 2, 0);
  const col = new Float32Array(g.attributes.position.count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < g.attributes.position.count; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.toNonIndexed();
}
const strip = (g) => { g.deleteAttribute('uv'); return g; };
function broadleaf(high) {
  const d = high ? 2 : 1;
  const parts = [
    trunk(2.6, 0.22, 0x4a3b2c),
    blob(2.3, d, 0.5, 1, 0x4f6a3a, 4.2, 1.1, 0.85, 1.1),
    blob(1.7, d, 0.5, 2, 0x5b7843, 5.4, 1, 0.9, 1, 1.0, 0.5),
    blob(1.6, d, 0.5, 3, 0x48613a, 5.0, 1, 0.9, 1, -1.1, -0.6),
  ].map((g) => strip(g.index ? g.toNonIndexed() : g));
  return mergeGeometries(parts);
}
// Italian cypress: a columnar crown widest about a quarter of the way up, tapering to a pointed tip, with tufted flame-like
// lobes (azimuthal and vertical noise on the radius) so the silhouette is ragged rather than a smooth egg (R5 feedback).
function cypressCrown(high, seed) {
  const radial = high ? 16 : 9, rows = high ? 30 : 14, H = 7.2, R = 1.05, y0 = 0.7;
  const g = new THREE.CylinderGeometry(1, 1, 1, radial, rows, false);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4);
  const r = rng(seed), ph = [r() * 9, r() * 9, r() * 9, r() * 9];
  const p = m.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), t = p.getY(i) + 0.5;           // t: 0 at the base, 1 at the tip
    const a = Math.atan2(z, x), cap = Math.hypot(x, z) < 0.5;           // cap vertices collapse to the axis
    const prof = Math.pow(Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.82)), 0.75) * (1 - 0.35 * t) * (t < 0.08 ? 0.55 + t * 5.6 : 1);
    const tuft = 1 + 0.22 * Math.sin(a * 5 + t * 9 + ph[0]) * Math.sin(t * 23 + a * 2 + ph[1]) + 0.12 * Math.sin(a * 11 + t * 31 + ph[2]) + 0.07 * Math.sin(t * 57 + a * 7 + ph[3]);
    const rr = cap ? 0 : R * prof * tuft;
    p.setXYZ(i, Math.cos(a) * rr, y0 + t * H + (t > 0.97 ? 0.25 : 0), Math.sin(a) * rr);
  }
  m.computeVertexNormals();
  const col = new Float32Array(p.count * 3), c = new THREE.Color(0x33503a);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - y0) / H, rad = Math.hypot(p.getX(i), p.getZ(i));
    const k = (0.62 + 0.45 * t) * (0.8 + 0.35 * THREE.MathUtils.clamp(rad / R, 0, 1));   // darker low and in the folds
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return m.toNonIndexed();
}
function cypress(high) {
  const parts = [trunk(1.2, 0.18, 0x4a3b2c), cypressCrown(high, 9)].map((g) => strip(g.index ? g.toNonIndexed() : g));
  return mergeGeometries(parts);
}

// ---- build ---------------------------------------------------------------------------------------------------------
export function buildSurroundings(scene, renderer) {
  const group = new THREE.Group();
  group.name = 'surroundings';
  const { height, onIsland } = makeHeight();
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (name, srgb, rep) => {
    const t = loader.load(`assets/textures/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    if (rep) t.repeat.set(rep, rep);
    return t;
  };

  // Terrain: polar grid. Rings every 1.4 m to r = 90, then growing 5.5 % a ring out to 2.6 km.
  const radii = [];
  for (let r = 0; r <= 90; r += 1.4) radii.push(r);
  for (let r = radii[radii.length - 1]; r < 2600; ) { r *= 1.055; radii.push(r); }
  const SEG = 288;
  const nv = radii.length * SEG;
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const grass = new THREE.Color(0xc9c070), dry = new THREE.Color(0xe0cf92), rock = new THREE.Color(0xb7ad9c), haze = new THREE.Color(0xa7b59f);
  const tmp = new THREE.Color();
  const hAt = (x, z) => height(x, z);
  for (let ri = 0; ri < radii.length; ri++) {
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      const r = radii[ri];
      const x = CENTER.x + Math.cos(a) * r, z = CENTER.z + Math.sin(a) * r;
      const y = hAt(x, z);
      const k = ri * SEG + s;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
      // slope from a small finite difference -> rock on steep ground; dry on high ground; greener low and far
      const e = Math.max(1.2, r * 0.01);
      const sl = Math.hypot(hAt(x + e, z) - y, hAt(x, z + e) - y) / e;
      tmp.copy(grass).lerp(dry, THREE.MathUtils.clamp(0.55 + fbm(x * 0.03, z * 0.03) * 0.9 + (y > 6 ? 0.2 : 0), 0, 1));
      tmp.lerp(rock, THREE.MathUtils.clamp((sl - 0.55) * 2.0, 0, 0.85));
      tmp.lerp(haze, smooth(300, 1600, r) * 0.45);
      const v = 0.86 + fbm(x * 0.09, z * 0.09, 2) * 0.28;
      col[k * 3] = tmp.r * v; col[k * 3 + 1] = tmp.g * v; col[k * 3 + 2] = tmp.b * v;
    }
  }
  const idx = new Uint32Array((radii.length - 1) * SEG * 6);
  let q = 0;
  for (let ri = 0; ri < radii.length - 1; ri++) {
    for (let s = 0; s < SEG; s++) {
      const a = ri * SEG + s, b = ri * SEG + ((s + 1) % SEG), c = (ri + 1) * SEG + s, d = (ri + 1) * SEG + ((s + 1) % SEG);
      idx[q++] = a; idx[q++] = b; idx[q++] = c;
      idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tg.setIndex(new THREE.BufferAttribute(idx, 1));
  tg.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    name: 'terrain', vertexColors: true, map: tex('grass004_col', true), normalMap: tex('grass004_nrm', false),
    roughnessMap: tex('grass004_rgh', false), roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8),
  });
  const terrain = new THREE.Mesh(tg, terrainMat);
  terrain.name = 'terrain';
  terrain.receiveShadow = true;
  terrain.frustumCulled = false;
  group.add(terrain);

  // Sea: one large plane; it is only seen where the land falls away in front of the street.
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(3200, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ name: 'sea', color: 0x2f7f98, roughness: 0.16, metalness: 0, envMapIntensity: 1.2 }),
  );
  sea.position.set(CENTER.x, SEA_Y, CENTER.z);
  sea.name = 'sea';
  sea.frustumCulled = false;
  group.add(sea);

  // Road and pavement along the street frontage, conforming to the terrain.
  const roadMat = new THREE.MeshStandardMaterial({
    name: 'asphalt', map: tex('asphalt031_col', true), normalMap: tex('asphalt031_nrm', false),
    roughnessMap: tex('asphalt031_rgh', false), color: 0xb8b8b8, roughness: 1, metalness: 0,
  });
  const pavMat = new THREE.MeshStandardMaterial({
    name: 'pavement', map: tex('concrete034_col', true), normalMap: tex('concrete034_nrm', false),
    roughnessMap: tex('concrete034_rgh', false), color: 0xd7d2c8, roughness: 1, metalness: 0,
  });
  function stripMesh(z0, z1, x0, x1, lift, mat, uvScale) {
    const nx = Math.ceil((x1 - x0) / 3), nzs = 2;
    const p = [], u = [], ix = [];
    for (let j = 0; j <= nzs; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nzs;
        p.push(x, hAt(x, z) + lift, z);
        u.push(x / uvScale, z / uvScale);
      }
    }
    for (let j = 0; j < nzs; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        ix.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  }
  const roadX0 = -420, roadX1 = 460;
  const road = stripMesh(ROAD.z0, ROAD.z1, roadX0, roadX1, 0.035, roadMat, 4);
  road.name = 'road';
  group.add(road);
  const pave = stripMesh(15.6, ROAD.z0 - 0.0, roadX0, roadX1, 0.07, pavMat, 2.5);
  pave.name = 'pavement';
  group.add(pave);
  const pave2 = stripMesh(ROAD.z1, ROAD.z1 + 2.2, roadX0, roadX1, 0.07, pavMat, 2.5);
  pave2.name = 'pavement-far';
  group.add(pave2);

  // Trees: seeded, instanced, two detail levels. Not on the island, not on the street band, not near the sea.
  const treeMat = new THREE.MeshStandardMaterial({ name: 'tree', vertexColors: true, roughness: 0.92, metalness: 0, flatShading: false });
  const foliageLight = createFoliageLight();
  patchLeafMaterial(treeMat, foliageLight);
  const farMat = treeMat.clone();
  patchLeafMaterial(farMat, foliageLight);
  const gens = [
    { geo: broadleaf(true), n: 0, max: 150 }, { geo: cypress(true), n: 0, max: 70 },
    { geo: broadleaf(false), n: 0, max: 520 }, { geo: cypress(false), n: 0, max: 260 },
  ];
  const meshes = gens.map((g, i) => {
    const m = new THREE.InstancedMesh(g.geo, i < 2 ? treeMat : farMat, g.max);
    m.castShadow = i < 2;
    m.count = 0;
    m.frustumCulled = false;
    m.name = `trees-${i}`;
    group.add(m);
    return m;
  });
  const R = rng(20261223);
  const mtx = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), ee = new THREE.Euler();
  const tint = new THREE.Color();
  let tries = 0;
  while (tries++ < 9000 && gens.some((g, i) => meshes[i].count < g.max)) {
    const near = R() < 0.4;
    const r = near ? 26 + R() * 130 : 120 + Math.pow(R(), 0.65) * 1100;
    const a = R() * Math.PI * 2;
    const x = CENTER.x + Math.cos(a) * r, z = CENTER.z + Math.sin(a) * r;
    const dxI = Math.max(ISL.x0 - x, 0, x - ISL.x1), dzI = Math.max(ISL.z0 - z, 0, z - ISL.z1);
    if (Math.hypot(dxI, dzI) < 5) continue;
    if (z > ISL.z1 && z < ROAD.z1 + 3.5) continue; // street frontage
    if (onIsland(x, z)) continue;
    const y = height(x, z);
    if (y < SEA_Y + 3) continue;
    const e = 3;
    const sl = Math.hypot(height(x + e, z) - y, height(x, z + e) - y) / e;
    if (sl > 0.75) continue;
    // Sparser on the open front slope, denser on the hill behind and at the sides.
    if (z > ISL.z1 + 30 && R() < 0.8) continue;
    const isCypress = R() < 0.3;
    const far = r > 150;
    const slot = (far ? 2 : 0) + (isCypress ? 1 : 0);
    if (slot === 0 && r < 120) continue; // scanned hero trees (hero-trees.js) stand here
    const mesh = meshes[slot];
    if (mesh.count >= gens[slot].max) continue;
    const s = (0.7 + R() * 0.7) * (far ? 1.4 + (r / 1100) * 1.6 : 1);
    ee.set(0, R() * Math.PI * 2, 0);
    qt.setFromEuler(ee);
    sc.set(s * (0.9 + R() * 0.25), s * (0.85 + R() * 0.35), s * (0.9 + R() * 0.25));
    pv.set(x, y - 0.15, z);
    mtx.compose(pv, qt, sc);
    mesh.setMatrixAt(mesh.count, mtx);
    tint.setHSL(0.16 + (R() - 0.5) * 0.12, 0.08 + R() * 0.12, 0.62 + R() * 0.32);
    mesh.setColorAt(mesh.count, tint);
    mesh.count++;
  }
  for (const m of meshes) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  scene.add(group);
  return {
    group, height, onIsland,
    updateLight: (sun) => updateFoliageLight(foliageLight, sun),
    foliageLight,
    stats: () => ({ terrainVerts: nv, trees: meshes.map((m) => m.count) }),
  };
}
