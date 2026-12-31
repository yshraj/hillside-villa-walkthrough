// Walking, collision and floor height. Collision is circle-vs-AABB against each level's
// wall segments (inflated by half the wall thickness), with axis-separated sliding and
// sub-steps no longer than MOVE.maxStep. Stairs are linear floor ramps (plan.js RAMPS).
import { MOVE } from '../data/constants.js';
import { LEVELS, RAMPS, WALL_T } from '../data/plan.js';

export const EYE_HEIGHT = 1.5; // m above the floor surface (assumption; reference 1.35-1.53 on the ground)

function segmentBox(seg) {
  const [x0, y0, x1, y1] = seg;
  const h = WALL_T / 2;
  return [Math.min(x0, x1) - h, Math.min(y0, y1) - h, Math.max(x0, x1) + h, Math.max(y0, y1) + h];
}

// Builds each level's wall boxes. Also called after the Stage D data replaces the reference levels.
export function prepareLevels() {
  for (const level of Object.values(LEVELS)) {
    level.boxes = level.walls.map(segmentBox);
  }
}
prepareLevels();

function circleHitsBox(x, y, r, b) {
  const cx = Math.max(b[0], Math.min(x, b[2]));
  const cy = Math.max(b[1], Math.min(y, b[3]));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy < r * r;
}

function inRect(x, y, r) {
  return x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
}

export class Walker {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.level = 0;
    this.elev = 0;
  }

  teleport(x, y, level) {
    this.x = x;
    this.y = y;
    this.level = level;
    this.resolveFloor();
  }

  blocked(x, y) {
    const r = MOVE.radius;
    const L = LEVELS[this.level];
    const b = L.bounds;
    if (x - r < b[0] || x + r > b[2] || y - r < b[1] || y + r > b[3]) return true;
    for (const box of L.boxes) {
      if (circleHitsBox(x, y, r, box)) return true;
    }
    return false;
  }

  // Moves by (dx, dy) metres in plan space, sliding along walls.
  step(dx, dy) {
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return;
    const n = Math.max(1, Math.ceil(dist / MOVE.maxStep));
    const sx = dx / n;
    const sy = dy / n;
    for (let i = 0; i < n; i++) {
      if (!this.blocked(this.x + sx, this.y)) this.x += sx;
      if (!this.blocked(this.x, this.y + sy)) this.y += sy;
    }
    this.resolveFloor();
  }

  // A ramp applies only to a walker on one of its two levels, so a passage on the ground
  // floor is not lifted by a stair opening above it.
  resolveFloor() {
    for (const r of RAMPS) {
      if ((this.level === r.from || this.level === r.to) && inRect(this.x, this.y, r.rect)) {
        const t = Math.min(1, Math.max(0, (this.y - r.y0) / (r.y1 - r.y0)));
        const from = LEVELS[r.from].elevation;
        const to = LEVELS[r.to].elevation;
        this.elev = from + (to - from) * t;
        this.level = t >= 0.5 ? r.to : r.from;
        return;
      }
    }
    this.elev = LEVELS[this.level].elevation;
  }

  get eyeZ() {
    return this.elev + EYE_HEIGHT;
  }
}
