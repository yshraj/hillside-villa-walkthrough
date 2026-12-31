// Yaw convention. UNVERIFIED: see research/implementation/05 §3. Both candidates are kept
// behind these helpers so one constant decides the convention for the whole app.
//   'A': forward (plan) = (sin ψ, cos ψ)     three rotation.y = -ψ
//   'B': forward (plan) = (-sin ψ, -cos ψ)   three rotation.y = π - ψ
// Registry yaw/pitch values are read as DEGREES (assumption; the unit was not confirmed).
// ?yaw=B selects candidate B for the convention test only (research/implementation/05 §3).
export const YAW_CONVENTION = new URLSearchParams(globalThis.window?.location?.search ?? '').get('yaw') === 'B' ? 'B' : 'A';
export const DEG = Math.PI / 180;

// Reusable scratch objects for forwardPlan/rightPlan to avoid allocations in the frame loop.
// IMPORTANT: Callers must NOT store references to these objects past their immediate use.
// Copy the values if needed: { x: result.x, y: result.y } or use result.x/y directly.
const _forwardScratch = { x: 0, y: 0 };
const _rightScratch = { x: 0, y: 0 };

/**
 * Returns the forward direction in plan coordinates for the given yaw.
 * WARNING: Returns a reusable object - do not store the reference past immediate use.
 * @param {number} yaw - Yaw angle in radians
 * @returns {{ x: number, y: number }}
 */
export function forwardPlan(yaw) {
  if (YAW_CONVENTION === 'A') {
    _forwardScratch.x = Math.sin(yaw);
    _forwardScratch.y = Math.cos(yaw);
  } else {
    _forwardScratch.x = -Math.sin(yaw);
    _forwardScratch.y = -Math.cos(yaw);
  }
  return _forwardScratch;
}

/**
 * Returns the right-hand direction in plan coordinates (facing north, right is east).
 * WARNING: Returns a reusable object - do not store the reference past immediate use.
 * @param {number} yaw - Yaw angle in radians
 * @returns {{ x: number, y: number }}
 */
export function rightPlan(yaw) {
  // Compute forward first (updates _forwardScratch), then derive right
  const f = forwardPlan(yaw);
  _rightScratch.x = f.y;
  _rightScratch.y = -f.x;
  return _rightScratch;
}

export function threeRotationY(yaw) {
  return YAW_CONVENTION === 'A' ? -yaw : Math.PI - yaw;
}

export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Yaw (radians) that faces the plan direction (dx, dy): the inverse of forwardPlan.
export function yawFromPlan(dx, dy) {
  return YAW_CONVENTION === 'A' ? Math.atan2(dx, dy) : Math.atan2(-dx, -dy);
}
