// Sliding glass door and sectional garage door state. No rendering here (tests/unit/slider.test.mjs), the same pattern as
// door.js: one number t (0 closed .. 1 open) moves toward `target`; pressing again mid-travel reverses from where it is.
// Positions and the collision box are derived from t, so the leaf is physical at every point of its travel.
const smooth = (x) => x * x * (3 - 2 * x);

class Travel {
  constructor(def) {
    this.def = def;
    this.t = def.startsOpen ? 1 : 0;
    this.target = this.t;
  }
  get open() { return smooth(this.t); }
  get moving() { return this.t !== this.target; }
  get wantsOpen() { return this.target > 0.5; }
  get verb() { return this.wantsOpen ? 'Close' : 'Open'; }
  toggle() { this.target = this.wantsOpen ? 0 : 1; }
  step(dt, seconds) {
    const dist = dt / Math.max(0.001, seconds);
    if (this.t < this.target) this.t = Math.min(this.target, this.t + dist);
    else if (this.t > this.target) this.t = Math.max(this.target, this.t - dist);
  }
}

// A glass leaf on the inner track of a fixed glazing line, sliding along plan x behind the neighbouring fixed pane.
export class Slider extends Travel {
  get offset() { return this.def.travel * this.open; }
  // the leaf's footprint now (plan x0, y0, x1, y1)
  get rect() { const [x0, y0, x1, y1] = this.def.closed, o = this.offset; return [x0 + o, y0, x1 + o, y1]; }
  // footprint used by guided walks to decide to open it: the closed leaf
  get footprint() { return this.def.closed; }
  // A body of radius r at (px, py) in the strip the leaf would sweep through on its way to the other end of its travel.
  sweepBlocked(px, py, r) {
    const [x0, y0, x1, y1] = this.def.closed;
    const to = this.wantsOpen ? 0 : this.def.travel;      // where a toggle would send it
    const a = Math.min(this.offset, to), b = Math.max(this.offset, to);
    const bx0 = x0 + a, bx1 = x1 + b;
    const cx = Math.max(bx0, Math.min(bx1, px)), cy = Math.max(y0, Math.min(y1, py));
    return Math.hypot(px - cx, py - cy) < r + 0.03;
  }
}

// Sectional overhead door (low-headroom track): panels run up vertical tracks in the door plane to the head of the opening
// (bendZ; every panel stands vertical when closed), round a bend of radius R, and run along horizontal tracks just under the
// garage ceiling. Plan frame: the door plane is y = trackY, panels open toward +y (into the garage).
export class GarageDoor extends Travel {
  constructor(def) {
    super(def);
    this.H = def.z1 - def.z0;
    this.R = def.radius;
    this.bendZ = def.bendZ ?? def.z1;
    this.Lv = this.bendZ - def.z0;                   // straight vertical run before the bend
    this.arc = (Math.PI * this.R) / 2;
    this.travel = this.Lv + this.arc + 0.04;         // fully open: the bottom panel has rounded the bend
  }
  // point at distance s along the track from the bottom of the opening: {y, z}
  point(s) {
    const { trackY: y, z0 } = this.def, R = this.R;
    if (s <= this.Lv) return { y, z: z0 + s };
    if (s <= this.Lv + this.arc) { const a = (s - this.Lv) / R; return { y: y + R - R * Math.cos(a), z: this.bendZ + R * Math.sin(a) }; }
    return { y: y + R + (s - this.Lv - this.arc), z: this.bendZ + R };
  }
  // The panels are a rigid hinged chain with a roller at every hinge: panel 0's bottom roller is `travel * open` along the
  // track, and each next hinge is the point further along the track exactly one panel height away in a straight line.
  // Returns, per panel, its bottom hinge {y, z} and its tilt phi from vertical toward +y (0 closed, pi/2 overhead).
  chain() {
    if (this._chainT === this.t) return this._chain;
    const PH = this.def.panelH, n = this.def.panels.length, out = [];
    let s = this.travel * this.open, a = this.point(s);
    for (let i = 0; i < n; i++) {
      // the straight-line distance to a point along this convex track grows with the distance along it: bisect
      let lo = s + PH, hi = s + PH * 1.6;
      for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2, q = this.point(m); if (Math.hypot(q.y - a.y, q.z - a.z) < PH) lo = m; else hi = m; }
      const b = this.point(hi);
      out.push({ y: a.y, z: a.z, phi: Math.atan2(b.y - a.y, b.z - a.z) });
      s = hi; a = b;
    }
    this._chainT = this.t; this._chain = out;
    return out;
  }
  panel(i) { return this.chain()[i]; }
  // the lowest edge across the opening: the bottom of panel 0 while it is in the door plane
  get bottomZ() { return this.point(this.travel * this.open).z; }
  get footprint() { const { x0, x1, trackY } = this.def; return [x0, trackY - 0.1, x1, trackY + 0.1]; }
  get solidBox() { const { x0, x1, trackY, z1 } = this.def; return [x0, trackY - 0.06, x1, trackY + 0.06, this.bottomZ, z1]; }
  // a body of radius r standing in the opening, under the door line (the photo-eye zone)
  sweepBlocked(px, py, r) {
    const { x0, x1, trackY } = this.def;
    return px > x0 - r && px < x1 + r && Math.abs(py - trackY) < r + 0.08;
  }
}
