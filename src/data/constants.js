// Movement and camera constants. Values from research/nature-villa-deep-exploration/
// 14_FINAL_IMPLEMENTATION_HANDOFF.md §4 (CONFIRMED-CODE in the reference; their runtime
// effect was measured only partly). Each is documented where it is used.
export const MOVE = {
  walkSpeed: 1.59,        // m/s, W A S D
  runSpeed: 3.08,         // m/s with Shift
  turnRate: 1.58,         // rad/s, ArrowLeft / ArrowRight
  pitchRate: 1.12,        // rad/s, PageUp / PageDown
  pitchLimit: 1.495,      // rad, clamp
  radius: 0.115,          // m, collision radius (reference value; the PDF guide suggests 0.20)
  maxStep: 0.048,         // m, collision sub-step
  maxDt: 0.09,            // s, time step cap
  dragPerPixelLock: 0.0021, // rad/px with pointer lock
  wheelZoomK: 0.0011,     // zoom = exp(deltaY * k)
  fovMin: 24, fovMax: 106, // degrees (wheel)
  pinchFovMin: 25,         // degrees (pinch)
  // Look easing toward the input, 1 - exp(-k*dt): about 50 ms. The reference's 6.25 and 5 per second (160 and 200 ms)
  // made turning, and so steering while walking, feel late.
  yawSmooth: 20,          // per s
  pitchSmooth: 20,        // per s
  coverFade: 0.42,        // s
  controlFade: 0.16,      // s
  autoWalkExterior: 4.25, // m/s, Walk-to on exterior
  autoWalkStairs: 1.27,   // m/s
  autoWalkDefault: 1.8,   // m/s
};

export const ELEVATION = {
  storey: 3.3528,         // m, floor to floor (PDF guide p.3; reference constant)
  eyeGround: 1.5,         // m above the ground floor
  eyeFirst: 1.5,          // m above the first floor (4.85 m total)
  eyeRoof: 1.5,           // m above the roof terrace (8.21 m total)
};

// Transition durations (seconds) observed in the reference. Used as targets for the
// distance-based duration model in src/camera/rig.js (transitionSeconds).
export const OBSERVED_TRANSITIONS = [
  { from: 'approach', to: 'street', seconds: 2.9 },
  { from: 'living', to: 'kitchen', seconds: 5.0 },
  { from: 'kitchen', to: 'store', seconds: 3.8 },
  { from: 'dining', to: 'stair', seconds: 8.0 },
  { from: 'family', to: 'landing', seconds: 2.4 },
  { from: 'deck', to: 'roof', seconds: 3.4 },
];
