// First-person walker for the coastal hillside villa (supplied GLB): collision solids and layered floors come from Blender.
//
// Collision is circle-vs-box in plan, but each box (wall, rail, furniture) carries a height range, so a stair run under a
// first-floor wall is not blocked by it. Floors are rectangles at a fixed height or a ramp. A move is accepted only where
// a floor exists within a step-up / drop-down limit of the current foot height, which keeps the walker on stairs and
// stops it at void edges without special-casing them. Velocity eases in and out (no instant start or stop); the camera
// eye height follows the floor under it on a critically damped spring, so stair treads and entry steps glide.
import { WALK } from '../data/stage-d-walk.js';
import { MOVE } from '../data/constants.js';

export const BODY = {
  radius: 0.22,     // m, collision radius (a person is about 0.45 m across)
  height: 1.75,     // m, body height for wall overlap
  eye: 1.51,        // m above the floor
  stepUp: 0.34,     // m, highest rise between two 0.25 m floor cells that can be walked up (two risers; a 0.38 m coffee table is not)
  drop: 0.62,       // m, deepest drop that can be walked off (steps, kerb)
  skin: 0.35,       // m, features lower than this above the foot do not block (door sills, rugs)
  shoulder: 1.45,   // m, above this only the head is left: a solid whose underside is higher tests against headRadius
  headRadius: 0.12, // m, a head and neck are about 0.2 m across (a handrail or soffit edge passes beside it, not the shoulders)
};
// Radius of the body at a solid: the full shoulder radius, or the head's when the whole solid is above the shoulders.
const reach = (s, z, r) => (s[4] >= z + BODY.shoulder ? Math.min(r, BODY.headRadius) : r);
export const FEEL = {
  accel: 11,        // 1/s, velocity easing toward the wanted velocity
  decel: 14,        // 1/s, easing when no key is held
  eyeSpring: 22,    // rad/s, eye height: critically damped, so it eases into a step instead of starting at full speed
  eyeAhead: 0.3,    // m, look-ahead along the motion: the eye starts to rise (or sink) before the foot reaches a step
  eyeLean: 0.5,     // share of the step ahead the eye anticipates
  eyeRate: 1.5,     // m/s, fastest vertical eye speed at a walk or less (a 0.25 m kerb step takes about 0.2 s, not one frame)
};

// Solids: [x0, y0, x1, y1, zlo, zhi, name], exported from the Blender scene (tools/walk/export_walk.py), indexed on a
// grid so a collision query only looks at the few solids near the body. Floors: for each 0.25 m cell the list of
// walkable surface heights (ray cast down through the scene), so stairs, terrace steps and slopes are the real geometry.
const CELL = WALK.cell;
const SOLIDS = WALK.solids;
const BUCKET = new Map();
SOLIDS.forEach((s, i) => {
  for (let ix = Math.floor(s[0] / 1) ; ix <= Math.floor(s[2] / 1); ix++) {
    for (let iy = Math.floor(s[1] / 1); iy <= Math.floor(s[3] / 1); iy++) {
      const k = ix * 4096 + iy;
      const l = BUCKET.get(k);
      if (l) l.push(i); else BUCKET.set(k, [i]);
    }
  }
});
// Dynamic solids (doors): added at runtime and switched with `solid.off = true`. A switched-off solid is ignored.
export function addDynamicSolid(s) {
  const i = SOLIDS.length;
  SOLIDS.push(s);
  for (let ix = Math.floor(s[0] / 1); ix <= Math.floor(s[2] / 1); ix++) {
    for (let iy = Math.floor(s[1] / 1); iy <= Math.floor(s[3] / 1); iy++) {
      const k = ix * 4096 + iy;
      const l = BUCKET.get(k);
      if (l) l.push(i); else BUCKET.set(k, [i]);
    }
  }
  return s;
}
const NONE = [];
function nearSolids(x, y, r) {
  // solids whose 1 m buckets touch the square around (x, y); duplicates are harmless
  const out = [];
  for (let ix = Math.floor(x - r); ix <= Math.floor(x + r); ix++) {
    for (let iy = Math.floor(y - r); iy <= Math.floor(y + r); iy++) {
      const l = BUCKET.get(ix * 4096 + iy);
      if (l) for (const i of l) out.push(SOLIDS[i]);
    }
  }
  return out;
}
const CELLS = new Map(Object.entries(WALK.cells));
// Phase 7: stair flights are exact ramps through the middle of each tread (tools/blender/phase7_additions.py), so the foot height
// on a stair is continuous instead of sampled on the 0.25 m grid (which aliased 0.18-0.30 m goings into 0.35 m jumps and left
// tread edges without floor). Outside a ramp nothing changes.
export const RAMPS = WALK.ramps || [];
export function rampZ(rp, x, y) {
  const s = rp.axis === 'x' ? x : y;
  const t = Math.max(0, Math.min(1, (s - rp.from) / (rp.to - rp.from)));
  return rp.z0 + (rp.z1 - rp.z0) * t;
}
function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) c = !c;
  }
  return c;
}
// Inside the flight's bounding rect and, for a flight with a stepped plan (the entrance steps), inside its outline.
const inRamp = (rp, x, y) => x >= rp.rect[0] && x <= rp.rect[2] && y >= rp.rect[1] && y <= rp.rect[3] && (!rp.poly || inPoly(rp.poly, x, y));
// The ramp under (x, y) whose height is nearest z (within tol), or null.
export function rampAt(x, y, z, tol = 0.6) {
  let best = null, bd = tol;
  for (const rp of RAMPS) if (inRamp(rp, x, y)) { const d = Math.abs(rampZ(rp, x, y) - z); if (d <= bd) { bd = d; best = rp; } }
  return best;
}

// True when a body circle of `radius` standing at foot height z overlaps a solid. Route planning (route.js) uses it with a
// larger radius to keep paths in the middle of corridors, and with ignoreDoors to plan through closed interactive doors
// (the guided walk opens them on the way).
export function bodyBlocked(x, y, z, radius = BODY.radius, ignoreDoors = false) {
  const lo = z + BODY.skin, hi = z + BODY.height;
  for (const s of nearSolids(x, y, radius)) {
    if (s.off || s[5] <= lo || s[4] >= hi) continue;
    if (ignoreDoors && typeof s[6] === 'string' && s[6].startsWith('door:')) continue;
    const cx = x < s[0] ? s[0] : x > s[2] ? s[2] : x;
    const cy = y < s[1] ? s[1] : y > s[3] ? s[3] : y;
    const rr = reach(s, z, radius);
    if ((x - cx) ** 2 + (y - cy) ** 2 < rr * rr) return s;
  }
  return null;
}
// Floor layers of the 0.25 m cell containing (x, y).
export function floorLayers(x, y) {
  const base = CELLS.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) || NONE;
  let out = null;
  for (const rp of RAMPS) {
    if (!inRamp(rp, x, y)) continue;
    // under a flight there is no floor between its base and its top (the treads themselves, or the floor under a closed mass)
    const lo = (rp.base ?? Math.min(rp.z0, rp.z1)) - 0.12, hi = Math.max(rp.z0, rp.z1) + 0.12;
    out = (out || base).filter((h) => h < lo || h > hi);
    out.push(rampZ(rp, x, y));
  }
  return out || base;
}

// Highest floor under (x, y) that is at most stepUp above and at most `drop` below z; null when there is none.
export function floorAt(x, y, z, stepUp = BODY.stepUp, drop = BODY.drop) {
  const l = floorLayers(x, y);
  if (!l.length) return null;
  let best = null;
  for (const h of l) {
    if (h > z + stepUp || h < z - drop) continue;
    if (best === null || h > best) best = h;
  }
  return best;
}

// The floor height the eye rides over: continuous, unlike the floor the feet collide with. Floor heights are stored per
// 0.25 m cell, so on sloping ground they are a staircase of small treads and the camera bobbed at every one; blending
// the four nearest cell centres makes it a slope. A neighbour occupied by a solid (a table, a wall) is left out, so it
// does not lift the eye. A stair ramp is already exact and is used as it is.
export function eyeGround(x, y, z) {
  if (rampAt(x, y, z, 0.1)) return floorAt(x, y, z) ?? z;
  const c = floorAt(x, y, z) ?? z;
  const u = x / CELL - 0.5, v = y / CELL - 0.5;
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const h = (a, b) => {
    const px = (i + a + 0.5) * CELL, py = (j + b + 0.5) * CELL, f = floorAt(px, py, z, BODY.stepUp, BODY.stepUp);
    return f === null || bodyBlocked(px, py, z, 0.02) ? c : f;
  };
  return (h(0, 0) * (1 - fx) + h(1, 0) * fx) * (1 - fy) + (h(0, 1) * (1 - fx) + h(1, 1) * fx) * fy;
}

// Level key of a foot height, the keys of the Stage D room data: 1 site and garage (-3.31 m), 0 ground floor,
// 2 first floor, 3 roof terrace. A stair switches level three quarters of the way up.
export function levelOfZ(z) {
  if (z < -1.65) return 1;
  if (z < 2.5) return 0;
  if (z < 5.8) return 2;
  return 3;
}

// Simulation frequency for collision substeps. At the default 120Hz, a 1.6 m/s walk produces substeps
// of about 0.013m, well under the 0.04m limit that ensures the body doesn't pass through thin walls.
// Low-end tier uses 60Hz to halve CPU cost: substeps grow to ~0.027m, still safe for all villa geometry
// (narrowest wall is ~0.15m). Do not reduce below 60Hz without auditing collision accuracy.
let SIM_HZ = 120;

export class Walker {
  /**
   * Sets the simulation frequency for all Walker instances. Call this once at startup based on
   * the detected quality tier. Low tier: 60Hz (halves collision CPU cost). Medium/high: 120Hz.
   * @param {number} hz - Simulation frequency (60 or 120)
   */
  static setSimHz(hz) {
    if (hz !== 60 && hz !== 120) {
      console.warn(`Walker.setSimHz: unsupported frequency ${hz}, using 120`);
      hz = 120;
    }
    SIM_HZ = hz;
  }

  /**
   * Returns the current simulation frequency.
   * @returns {number}
   */
  static getSimHz() {
    return SIM_HZ;
  }

  constructor() {
    this.x = 0;
    this.y = 0;
    this.z = 0;          // foot height
    this.vx = 0;
    this.vy = 0;
    this.eye = BODY.eye;
    this.eyeV = 0;       // m/s, the eye's vertical speed
    this.level = 0;
  }

  // Places the walker on the floor of height floorZ. Eye height is set at once (no glide).
  // If floorAt() finds no floor within tolerance, the walker lands at the provided floorZ so
  // it never floats mid-air; this is a defensive fallback for edge cells or viewpoints outside
  // the collision grid.
  teleport(x, y, floorZ) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    const f = floorAt(x, y, floorZ, 0.12, 0.5);
    // Defensive floor clamping: if floorAt returns null (no floor cell under this point within
    // tolerance), use the provided floorZ so the walker lands at a reasonable height instead of
    // potentially using an undefined or stale value.
    this.z = f !== null ? f : floorZ;
    this.eye = this.z + BODY.eye;
    this.eyeV = 0;
    this.level = levelOfZ(this.z);
  }

  get elev() {
    return this.z;
  }

  get eyeZ() {
    return this.eye;
  }

  // The solid that overlaps the body circle at (x, y, z), or null. A 1 mm tolerance: resolve() leaves the walker exactly
  // one radius from a face, which is touching, not inside.
  blockedBy(x, y, z) {
    const r = BODY.radius - 0.001;
    const lo = z + BODY.skin;
    const hi = z + BODY.height;
    let hit = null;
    for (const s of nearSolids(x, y, r)) {
      if (s.off || s[5] <= lo || s[4] >= hi) continue;
      const cx = x < s[0] ? s[0] : x > s[2] ? s[2] : x;
      const cy = y < s[1] ? s[1] : y > s[3] ? s[3] : y;
      const dx = x - cx;
      const dy = y - cy;
      const rr = reach(s, z, r);
      if (dx * dx + dy * dy < rr * rr) {
        hit = s;
        break;
      }
    }
    return hit;
  }

  // Pushes (x, y) out of every overlapping solid (several passes so corners settle).
  resolve(x, y, z) {
    const r = BODY.radius;
    const lo = z + BODY.skin;
    const hi = z + BODY.height;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      const near = nearSolids(x, y, r + 0.05);
      // Flat faces first, then corners. A long wall is a row of small boxes: taken in list order, the corner of the next
      // box pushed the body back or forward at every seam, and sliding along the wall pulsed. Once the faces have pushed
      // the body out, the seam corners no longer overlap it.
      for (const faces of [true, false]) {
        for (const s of near) {
          if (s.off || s[5] <= lo || s[4] >= hi) continue;
          const cx = x < s[0] ? s[0] : x > s[2] ? s[2] : x;
          const cy = y < s[1] ? s[1] : y > s[3] ? s[3] : y;
          let dx = x - cx;
          let dy = y - cy;
          if (faces && dx !== 0 && dy !== 0) continue;   // a corner contact waits for the second round
          const d2 = dx * dx + dy * dy;
          const rs = reach(s, z, r);
          if (d2 >= rs * rs - 1e-12) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            x = cx + (dx / d) * rs;
            y = cy + (dy / d) * rs;
          } else {
            // centre inside the box: leave by the nearest face
            const l = x - s[0];
            const rr = s[2] - x;
            const b = y - s[1];
            const t = s[3] - y;
            const m = Math.min(l, rr, b, t);
            if (m === l) x = s[0] - rs;
            else if (m === rr) x = s[2] + rs;
            else if (m === b) y = s[1] - rs;
            else y = s[3] + rs;
          }
          moved = true;
        }
      }
      if (!moved) break;
    }
    return [x, y];
  }

  // Standing position is valid when a floor lies under the body centre and under four points on the body edge.
  floorOk(x, y, z) {
    const e = BODY.radius * 0.7;
    return floorAt(x, y, z) !== null && floorAt(x + e, y, z) !== null && floorAt(x - e, y, z) !== null
      && floorAt(x, y + e, z) !== null && floorAt(x, y - e, z) !== null;
  }

  // wantX, wantY: wanted velocity in m/s (plan frame). Advances by dt seconds with easing, sliding and floor following.
  update(dt, wantX, wantY) {
    // In steps of at most 1/120 s, so that easing, collision and floors behave the same at any frame rate.
    const n = Math.max(1, Math.ceil(dt * SIM_HZ - 0.01));
    for (let i = 0; i < n; i++) this.advance(dt / n, wantX, wantY);
  }

  advance(dt, wantX, wantY) {
    const hasWant = wantX !== 0 || wantY !== 0;
    const k = 1 - Math.exp(-(hasWant ? FEEL.accel : FEEL.decel) * dt);
    this.vx += (wantX - this.vx) * k;
    this.vy += (wantY - this.vy) * k;
    if (!hasWant && Math.hypot(this.vx, this.vy) < 0.02) {
      this.vx = 0;
      this.vy = 0;
    }
    const dist = Math.hypot(this.vx, this.vy) * dt;
    if (dist > 0) {
      const n = Math.max(1, Math.ceil(dist / 0.04));
      const sx = (this.vx * dt) / n;
      const sy = (this.vy * dt) / n;
      for (let i = 0; i < n; i++) this.stepOnce(sx, sy);
    }
    // eye height follows the foot height, leaning toward the floor just ahead while moving, through a first-order filter
    // with a speed limit, so a step is a short glide instead of a jump
    let foot = eyeGround(this.x, this.y, this.z);
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > 0) {
      // the look-ahead grows with the speed, so starting and stopping move the target smoothly
      const ahead = FEEL.eyeAhead * Math.min(1, sp / MOVE.walkSpeed) / sp;
      foot += (eyeGround(this.x + this.vx * ahead, this.y + this.vy * ahead, this.z) - foot) * FEEL.eyeLean;
    }
    const target = foot + BODY.eye;
    // exact step of the spring, stable at any dt
    const y = this.eye - target, decay = Math.exp(-FEEL.eyeSpring * dt), t = (this.eyeV + FEEL.eyeSpring * y) * dt;
    let rise = target + (y + t) * decay - this.eye;
    this.eyeV = (this.eyeV - FEEL.eyeSpring * t) * decay;
    const top = Math.max(FEEL.eyeRate, sp);   // never slower than the walk itself: on a flight (at most 0.82 m/m) it keeps up
    if (Math.abs(rise) > top * dt) {
      rise = Math.sign(rise) * top * dt;
      this.eyeV = Math.sign(rise) * top;
    }
    this.eye += rise;
    if (Math.abs(target - this.eye) < 0.0005 && Math.abs(this.eyeV) < 0.01) { this.eye = target; this.eyeV = 0; }
  }

  // Candidate positions in order: the move pushed out of solids (slides along a wall), then each axis alone. The first one
  // that is outside every solid and has a floor under the whole body wins; otherwise the walker stays and loses speed.
  stepOnce(sx, sy) {
    const [rx, ry] = this.resolve(this.x + sx, this.y + sy, this.z);
    const tries = [[rx, ry], [this.x + sx, this.y], [this.x, this.y + sy]];
    for (let i = 0; i < tries.length; i++) {
      const [tx, ty] = tries[i];
      if (this.blockedBy(tx, ty, this.z) || !this.floorOk(tx, ty, this.z)) continue;
      const nz = floorAt(tx, ty, this.z);
      let cx = tx, cy = ty;
      if (nz !== null && nz !== this.z && this.blockedBy(tx, ty, nz)) {
        // the floor it would step onto has a solid in the body band (a rail rising with a stair beside the walking line):
        // push clear at that height, then the pushed position must pass every check again
        [cx, cy] = this.resolve(tx, ty, nz);
        if (Math.hypot(cx - tx, cy - ty) > 0.05 || this.blockedBy(cx, cy, this.z) || !this.floorOk(cx, cy, this.z)) continue;
        const nz2 = floorAt(cx, cy, this.z);
        if (nz2 !== null && nz2 !== this.z && this.blockedBy(cx, cy, nz2)) continue;
      }
      this.commit(cx, cy);
      // only the speed into the obstacle is lost: along it the walker keeps going
      if (i === 1) this.vy = 0;
      if (i === 2) this.vx = 0;
      return;
    }
    this.vx *= 0.5;
    this.vy *= 0.5;
  }

  commit(x, y) {
    this.x = x;
    this.y = y;
    const f = floorAt(x, y, this.z);
    if (f !== null) this.z = f;
    this.level = levelOfZ(this.z);
  }
}
