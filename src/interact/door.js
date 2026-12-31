// Hinged-door state machine. No rendering here, so it is unit-tested directly (tests/unit/door.test.mjs).
//
// One number is the truth: t, how open the door is (0 closed .. 1 open), always moving toward `target`. Pressing the door
// again at any moment flips the target, so an interrupted swing reverses from where it is; there is no "busy" state to get
// stuck in. The angle, the collision solid and the sound timing are all derived from t.
const smooth = (x) => x * x * (3 - 2 * x);

export class Door {
  constructor(def) {
    this.def = def;
    this.t = def.startsOpen ? 1 : 0;
    this.target = this.t;
    const [x0, y0, x1, y1] = def.closedSolid;
    const [hx, hy] = def.hinge;
    // closed direction: along the long side of the closed footprint, away from the hinge
    if (x1 - x0 >= y1 - y0) this.d = [(x0 + x1) / 2 >= hx ? 1 : -1, 0];
    else this.d = [0, (y0 + y1) / 2 >= hy ? 1 : -1];
    // open direction: the closed direction turned back by closedRot
    const c = Math.cos(-def.closedRot), s = Math.sin(-def.closedRot);
    this.u = [this.d[0] * c - this.d[1] * s, this.d[0] * s + this.d[1] * c];
  }

  get open() { return smooth(this.t); }
  get angle() { return this.def.closedRot * (1 - this.open); }
  get moving() { return this.t !== this.target; }
  get wantsOpen() { return this.target > 0.5; }
  get solidOff() { return this.open >= 0.8; }
  get verb() { return this.wantsOpen ? 'Close' : 'Open'; }

  toggle() { this.target = this.wantsOpen ? 0 : 1; }

  step(dt, seconds) {
    const dist = dt / Math.max(0.001, seconds);
    if (this.t < this.target) this.t = Math.min(this.target, this.t + dist);
    else if (this.t > this.target) this.t = Math.max(this.target, this.t - dist);
  }

  // True when a body of `radius` at (px, py) is in the area the leaf sweeps between open and closed (and so would be hit).
  sweepBlocked(px, py, radius) {
    const [hx, hy] = this.def.hinge;
    const L = this.def.leafLength;
    for (let k = 0; k <= 8; k++) {
      const a = (this.def.closedRot * k) / 8;
      const c = Math.cos(a), s = Math.sin(a);
      const dx = this.u[0] * c - this.u[1] * s, dy = this.u[0] * s + this.u[1] * c;
      // distance from the point to the segment hinge -> hinge + L * dir
      const wx = px - hx, wy = py - hy;
      const proj = Math.max(0, Math.min(L, wx * dx + wy * dy));
      if (Math.hypot(wx - dx * proj, wy - dy * proj) < radius + 0.05) return true;
    }
    return false;
  }
}
