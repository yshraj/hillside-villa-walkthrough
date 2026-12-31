// Guided walks between viewpoints. Replaces the straight-line viewpoint flight, which cut through walls, slabs and
// furniture (research/implementation/tools/phase6/flights.mjs: 1.7 % of flights were clean before this module).
//
// planRoute(from, to) searches the same walk graph the visitor walks on (stage-d-walk.js floors + solids, walker.js step
// limits) with A*, keeps to the middle of corridors (clearance cost), plans through closed interactive doors (the walk
// opens them), string-pulls the cell path and rounds the corners only where the rounded path stays clear. The result is a
// list of samples every SPACING metres with the foot height of the floor under each one, smoothed so stairs glide.
// It never leaves walkable floor: when there is no route it returns null and the caller cuts instead of flying.
//
// buildWalk(route, start, vp) turns a route into a timed camera track: brisk walking speed, slower on stairs, eased start
// and stop, heading from a look-ahead point, and a final turn into the destination's authored yaw, pitch and fov.
// One interpolation stage (threejs-camera-controls-and-rigs §4): the rig evaluates this track and nothing smooths on top.
import { WALK } from '../data/stage-d-walk.js';
import { BODY, bodyBlocked, floorLayers } from './walker.js';
import { yawFromPlan, wrapAngle, DEG } from '../camera/angles.js';

const C = WALK.cell;
const SPACING = 0.1;          // m between route samples
const CLEAR_R = 0.24;         // body radius used for route checks (walker radius 0.22 + margin)
const COMFORT_R = 0.42;       // cells closer than this to a solid cost extra (keeps routes off walls and furniture)
const DROP = BODY.drop;
const RISE = 0.27;            // m, tallest rise between neighbouring cells on a route: one riser (the entrance kerb steps are
                              // 0.25 m; every flight of stairs walks as a ramp, walker.js RAMPS)
export const WALK_SPEED = 1.8; // m/s on level floor (a brisk walk; the WASD walk is 1.59)
export const STAIR_SPEED = 0.9; // m/s along a stair
const ACCEL = 1.6;            // m/s²
const MAX_SECONDS = 20;       // longer routes walk faster rather than take longer, up to MAX_PACE
const MAX_PACE = 1.35;        // ...never faster than 1.35x a brisk walk (2.4 m/s): past that a route takes longer, not a run

const TURN_RATE = 120 * Math.PI / 180;  // rad/s: the gaze never turns faster than a relaxed head turn
const TURN_ACCEL = 360 * Math.PI / 180; // rad/s²: and starts and stops turning smoothly
const ARRIVE_MAX = 3;                   // s: longest turn on the spot into the destination's yaw after the walk stops

const key = (ix, iy, h) => `${ix},${iy},${h}`;

function nearestLayer(x, y, z, tol = 0.6) {
  let best = null;
  for (const h of floorLayers(x, y)) if (Math.abs(h - z) <= tol && (best === null || Math.abs(h - z) < Math.abs(best - z))) best = h;
  return best;
}

// Clear for a body at foot height z: centre, or one of four small offsets (narrow doorways on the cell grid).
const OFF = [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]];
function cellClear(x, y, z) {
  return OFF.some(([a, b]) => !bodyBlocked(x + a, y + b, z, CLEAR_R - 0.02, true));
}
// The clear point of a cell: its centre or the first clear offset (so a raw cell path never grazes a jamb).
function clearPoint(c) {
  for (const [a, b] of OFF) if (!bodyBlocked(c.x + a, c.y + b, c.z, BODY.radius + 0.01, true)) return { x: c.x + a, y: c.y + b, z: c.z };
  return { ...c };
}

// Start cell: the cell under (x, y) at the layer nearest z, or the nearest clear cell within 1 m (a viewpoint standpoint can
// sit a few centimetres inside a chair's box).
function anchor(x, y, z) {
  let best = null;
  for (let r = 0; r <= 4 && !best; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const ix = Math.floor(x / C) + dx, iy = Math.floor(y / C) + dy;
      const cx = (ix + 0.5) * C, cy = (iy + 0.5) * C;
      const h = nearestLayer(cx, cy, z);
      if (h === null || !cellClear(cx, cy, h)) continue;
      const d = Math.hypot(cx - x, cy - y);
      if (!best || d < best.d) best = { ix, iy, h, d };
    }
  }
  return best;
}

class Heap {
  constructor() { this.a = []; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].f < a[m].f) m = l; if (r < a.length && a[r].f < a[m].f) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// A* over (cell, floor height). Returns the cell path as [{x, y, z}] or null.
function astar(s, g, maxNodes = 200000) {
  const gx = (g.ix + 0.5) * C, gy = (g.iy + 0.5) * C;
  const h0 = (ix, iy, h) => Math.hypot((ix + 0.5) * C - gx, (iy + 0.5) * C - gy) + Math.abs(h - g.h) * 1.5;
  const open = new Heap(), came = new Map(), cost = new Map(), comfort = new Map();
  const sk = key(s.ix, s.iy, s.h), gk = key(g.ix, g.iy, g.h);
  cost.set(sk, 0); open.push({ k: sk, ix: s.ix, iy: s.iy, h: s.h, f: h0(s.ix, s.iy, s.h) });
  let n = 0;
  while (open.size) {
    const cur = open.pop();
    if (cur.k === gk) {
      const out = []; let k = gk;
      while (k) { const [ix, iy, h] = k.split(',').map(Number); out.push({ x: (ix + 0.5) * C, y: (iy + 0.5) * C, z: h }); k = came.get(k); }
      return out.reverse();
    }
    if (++n > maxNodes) return null;
    const c0 = cost.get(cur.k);
    if (cur.f - h0(cur.ix, cur.iy, cur.h) > c0 + 1e-9) continue; // stale heap entry
    for (const [dx, dy] of DIRS) {
      const jx = cur.ix + dx, jy = cur.iy + dy, x = (jx + 0.5) * C, y = (jy + 0.5) * C;
      for (const h of floorLayers(x, y)) {
        if (h > cur.h + RISE || h < cur.h - DROP * 0.7) continue; // one riser per 0.25 m cell at most
        const k = key(jx, jy, h);
        if (!cellClear(x, y, h)) continue;
        if (dx && dy && (!cellClear((cur.ix + 0.5) * C, y, Math.max(cur.h, h)) || !cellClear(x, (cur.iy + 0.5) * C, Math.max(cur.h, h)))) continue;
        let pen = comfort.get(k);
        if (pen === undefined) { pen = bodyBlocked(x, y, h, COMFORT_R, true) ? 0.9 : 0; comfort.set(k, pen); }
        const step = Math.hypot(dx * C, dy * C, (h - cur.h) * 1.5) * (1 + pen);
        const nc = c0 + step;
        if (nc < (cost.get(k) ?? Infinity)) { cost.set(k, nc); came.set(k, cur.k); open.push({ k, ix: jx, iy: jy, h, f: nc + h0(jx, jy, h) }); }
      }
    }
  }
  return null;
}

// Floor within one riser of z under four points on the body edge (the walker's floorOk points plus a margin), so a pulled
// line keeps off an open edge such as the entrance steps' west side, where the walker would step down into the planting.
const EDGE = BODY.radius * 0.7 + 0.03;
const near = (x, y, z) => floorLayers(x, y).some((h) => Math.abs(h - z) <= RISE);
const floorUnder = (x, y, z) => near(x + EDGE, y, z) && near(x - EDGE, y, z) && near(x, y + EDGE, z) && near(x, y - EDGE, z);

// Straight line from a to b clear of solids in the body band of a person standing at a (the line of sight while walking).
function inSight(a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.15));
  for (let i = 1; i < n; i++) { const t = i / n; if (bodyBlocked(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z, 0.05, true)) return false; }
  return true;
}

// Walks a straight segment a -> b in SPACING steps; returns the samples (with floor heights) or null if any step leaves
// floor, exceeds a step limit, or touches a solid.
function walkSegment(a, b, z0) {
  const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / SPACING)), out = [];
  let z = z0;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    let f = null;
    for (const h of floorLayers(x, y)) if (h <= z + RISE && h >= z - DROP * 0.7 && (f === null || Math.abs(h - z) < Math.abs(f - z))) f = h;
    if (f === null || bodyBlocked(x, y, f, CLEAR_R, true) || !floorUnder(x, y, f)) return null;
    z = f; out.push({ x, y, z });
  }
  // must arrive on b's own floor (not on a floor above or below it, e.g. the hall under the upper landing)
  if (b.z !== undefined && Math.abs(z - b.z) > 0.05) return null;
  return out;
}

// String pulling: from each kept point, jump to the farthest later cell reachable in a straight clear line.
function pull(cells) {
  const keep = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) {
    let j = Math.min(cells.length - 1, i + 60);
    for (; j > i + 1; j--) if (walkSegment(cells[i], cells[j], cells[i].z)) break;
    keep.push(cells[j]); i = j;
  }
  return keep;
}

// Chaikin corner cutting (two rounds), kept only where every resulting segment is still walkable.
function round(pts) {
  let cur = pts;
  for (let it = 0; it < 2; it++) {
    const nxt = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      const q = { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25, z: a.z };
      const r = { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75, z: b.z };
      if (i > 0) nxt.push(q);
      if (i < cur.length - 2) nxt.push(r);
    }
    nxt.push(cur[cur.length - 1]);
    let ok = true, z = nxt[0].z;
    for (let i = 0; i < nxt.length - 1 && ok; i++) { const s = walkSegment(nxt[i], nxt[i + 1], z); if (!s) ok = false; else z = s[s.length - 1].z; }
    if (!ok) break;
    cur = nxt;
  }
  return cur;
}

// Zero-phase smoothing of foot height over distance, so stair treads read as a glide (as the walker's eye filter does).
function smoothZ(samples) {
  const a = 1 - Math.exp(-SPACING / 0.2);
  const f = samples.map((p) => p.z);
  for (let i = 1; i < f.length; i++) f[i] += (f[i - 1] - f[i]) * (1 - a);
  for (let i = f.length - 2; i >= 0; i--) f[i] += (f[i + 1] - f[i]) * (1 - a);
  samples.forEach((p, i) => { p.zs = f[i]; });
}

// from / to: {x, y, z} with z the foot (floor) height. Returns {samples, length, cells} or null when unreachable.
export function planRoute(from, to) {
  const s = anchor(from.x, from.y, from.z), g = anchor(to.x, to.y, to.z);
  if (!s || !g) return null;
  const cells = astar(s, g);
  if (!cells) return null;
  cells[0] = { x: from.x, y: from.y, z: s.h };
  cells[cells.length - 1] = { x: to.x, y: to.y, z: g.h };
  // Assemble dense samples from the rounded path; if any segment fails (step chain differs), from the pulled path; and
  // finally from the raw cell path, whose consecutive cells passed the A* rules.
  const assemble = (pts) => {
    const out = [{ x: pts[0].x, y: pts[0].y, z: pts[0].z }];
    for (let i = 0; i < pts.length - 1; i++) {
      const seg = walkSegment(out[out.length - 1], pts[i + 1], out[out.length - 1].z);
      if (!seg) return null;
      out.push(...seg);
    }
    return out;
  };
  const pulled = pull(cells);
  const samples = assemble(round(pulled)) || assemble(pulled) || cells.map(clearPoint);
  samples[0].s = 0;
  for (let i = 1; i < samples.length; i++) samples[i].s = samples[i - 1].s + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  smoothZ(samples);
  return { samples, length: samples[samples.length - 1].s, cells: cells.length };
}

function at(samples, s) {
  let lo = 0, hi = samples.length - 1;
  if (s <= 0) return samples[0];
  if (s >= samples[hi].s) return samples[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (samples[m].s <= s) lo = m; else hi = m; }
  const a = samples[lo], b = samples[hi], t = (s - a.s) / Math.max(1e-6, b.s - a.s);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, zs: a.zs + (b.zs - a.zs) * t, z: t < 0.5 ? a.z : b.z };
}

// A timed track: [{t, x, y, eyeZ, yaw, pitch, fov}] at 30 Hz, from the current pose `start` to viewpoint `vp`
// (vp.yaw/pitch in degrees, vp.eyeZ absolute). eyeOffset: eye above the floor while walking.
export function buildWalk(route, start, vp, eyeOffset = BODY.eye) {
  const S = route.samples, L = route.length;
  // speed limit along the route: slower where the floor climbs (stairs)
  const vmaxAt = (s) => { const a = at(S, s), b = at(S, s + 0.5); return Math.abs(b.zs - a.zs) / 0.5 > 0.15 ? STAIR_SPEED : WALK_SPEED; };
  // integrate a trapezoid-like profile with the local limit
  const fwd = [0], ds = 0.05, n = Math.max(2, Math.ceil(L / ds));
  const vlim = Array.from({ length: n + 1 }, (_, i) => vmaxAt(i * ds));
  const v = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) v[i] = Math.min(vlim[i], Math.sqrt(v[i - 1] ** 2 + 2 * ACCEL * ds));
  v[n] = 0;
  for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * ACCEL * ds));
  for (let i = 1; i <= n; i++) fwd.push(fwd[i - 1] + ds / Math.max(0.08, (v[i] + v[i - 1]) / 2));
  let T = fwd[n];
  const k = T > MAX_SECONDS ? Math.min(MAX_PACE, T / MAX_SECONDS) : 1; T /= k;
  const sOfT = (t) => { const tt = t * k; let i = 0; while (i < n && fwd[i + 1] < tt) i++; const a = fwd[i], b = fwd[Math.min(n, i + 1)]; return Math.min(L, (i + (b > a ? (tt - a) / (b - a) : 0)) * ds); };
  const turnIn = Math.min(0.9, T * 0.3), turnOut = Math.min(1.3, T * 0.4);
  const endYaw = vp.yaw * DEG, endPitch = vp.pitch * DEG, endEyeOff = vp.eyeZ - S[S.length - 1].z;
  const startEyeOff = start.eyeZ - S[0].z;
  const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
  const track = [];
  // Gaze: a target heading (look-ahead direction, blended into the destination yaw near the end) that the yaw follows with a
  // turn-rate and turn-acceleration limit, so it can never whip round when the look-ahead swings or wraps through 180°.
  let yaw = start.yaw, w = 0, held = start.yaw;
  const follow = (target, dt) => {
    const err = wrapAngle(target - yaw);
    const want = Math.sign(err) * Math.min(TURN_RATE, Math.sqrt(2 * TURN_ACCEL * Math.abs(err)));
    w += Math.max(-TURN_ACCEL * dt, Math.min(TURN_ACCEL * dt, want - w));
    if (Math.abs(err) < Math.abs(w * dt) && Math.sign(err) === Math.sign(w)) { yaw += err; w = 0; } else yaw += w * dt;
  };
  let last = null, prevT = 0;
  for (let t = 0; ; t += 1 / 30) {
    const tc = Math.min(t, T), s = sOfT(tc), p = at(S, s);
    // heading: the mean direction to points 0.8-2.6 m ahead (a person looks where they are going, so the gaze turns into a
    // doorway before the body reaches it); stairs pitch the gaze a little along the climb. Near the end, where the
    // look-ahead runs out, the last heading is held.
    // Only points in sight count: on a dog-leg stair the far look-ahead points are on the return flight behind the spine wall,
    // and turning to them would stare into the spine before the landing.
    let hx = 0, hy = 0;
    if (L - s > 0.6) for (const d of [0.8, 1.4, 2.0, 2.6]) {
      const r = at(S, Math.min(L, s + d)), dl = Math.hypot(r.x - p.x, r.y - p.y);
      if (dl <= 0.3) continue;
      if (!inSight(p, r)) break;
      hx += (r.x - p.x) / dl; hy += (r.y - p.y) / dl;
    }
    if (Math.hypot(hx, hy) > 0.5) held = yawFromPlan(hx, hy);
    const q = at(S, Math.min(L, s + 1.2));
    const climb = Math.atan2(q.zs - p.zs, Math.max(0.3, Math.hypot(q.x - p.x, q.y - p.y))) * 0.6;
    const wIn = smooth(tc / turnIn), wOut = smooth((tc - (T - turnOut)) / turnOut);
    const target = held + wrapAngle(endYaw - held) * wOut;
    if (tc > prevT) follow(target, tc - prevT);
    prevT = tc;
    const walkPitch = -3 * DEG + climb;
    let pitch = start.pitch + (walkPitch - start.pitch) * wIn;
    pitch += (endPitch - pitch) * wOut;
    // eye: walking height over the smoothed floor; eases from the start offset and into the destination's offset
    const eIn = smooth(s / 1.5), eOut = smooth((s - (L - 1.5)) / 1.5);
    let off = startEyeOff + (eyeOffset - startEyeOff) * eIn;
    off += (endEyeOff - off) * eOut;
    const fov = start.fov + (vp.fov - start.fov) * smooth(tc / T);
    // the glide never drops the eye below a stooping height or lifts it above tiptoe over the floor actually underfoot
    let eyeZ = Math.min(p.z + off + 0.25, Math.max(p.z + off - 0.2, p.zs + off));
    // ...and settles on the real floor at the end, so the last frame is the viewpoint's exact eye height (no snap on arrival)
    eyeZ += (p.z + off - eyeZ) * eOut;
    // the route's last cleared point can sit a few cm off the viewpoint (clearance nudge): ease onto it over the last 1.5 m
    const px = p.x + (vp.x - S[S.length - 1].x) * eOut, py = p.y + (vp.y - S[S.length - 1].y) * eOut;
    last = { t: tc, x: px, y: py, eyeZ, footZ: p.z, yaw, pitch, fov, s };
    track.push(last);
    if (t >= T) break;
  }
  // arrival: standing on the viewpoint, finish turning into its yaw at the same limits, then land on it exactly
  for (let t = T + 1 / 30; t < T + ARRIVE_MAX && (Math.abs(wrapAngle(endYaw - yaw)) > 0.005 || Math.abs(w) > 0.05); t += 1 / 30) {
    follow(endYaw, 1 / 30);
    track.push({ ...last, t, yaw });
  }
  track.push({ ...last, t: track[track.length - 1].t + 1 / 30, yaw: yaw + wrapAngle(endYaw - yaw) });
  return { track, seconds: track[track.length - 1].t, length: L };
}
