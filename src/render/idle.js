// Render on demand (Phase 8). A still view does not need 60 new frames a second: the last one stays on the canvas. The loop
// keeps running (input, doors, lighting), and this decides which ticks draw:
//   - while anything moves, and for SETTLE_MS afterwards (lamp fades and indoor easing finish in under a second): every tick
//   - a still view with moving pool water on screen: WATER_MS
//   - otherwise: HEARTBEAT_MS, so a change nobody announced still appears at once to the eye
export const SETTLE_MS = 1500;
export const WATER_MS = 1000 / 30;
export const HEARTBEAT_MS = 250;
const SLACK = 4; // ms, so a 30 fps cap is not rounded down to 20 by the 60 Hz tick

export function createRenderGate() {
  let activeUntil = 0;
  let drawnAt = -Infinity;
  return {
    invalidate(now) { activeUntil = now + SETTLE_MS; },
    // moving: something changed this tick; water: animated water is in view; hidden: the view is fully covered
    due(now, { moving = false, water = false, hidden = false } = {}) {
      if (moving) activeUntil = now + SETTLE_MS;
      const every = hidden ? HEARTBEAT_MS : now < activeUntil ? 0 : water ? WATER_MS : HEARTBEAT_MS;
      if (now - drawnAt < every - SLACK) return false;
      drawnAt = now;
      return true;
    },
  };
}
