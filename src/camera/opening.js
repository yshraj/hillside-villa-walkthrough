// Opening shot (Phase 7): the camera starts raised and pulled back from the street start so the whole villa front and the whole car are
// in frame, then dollies down to the walker's own eye on the visitor's first move. The walker itself stays on the drive.
//
// Poses were chosen from rendered candidate boards (research/implementation/renders/phase7/opening/), not by formula: a search by
// geometry alone could not account for the oak canopy and the planting, which hide the villa from any standing eye height. Each
// tier keeps the street start's position (the walker stays there) or moves along the front of the plot, with the eye raised to
// about 4 m over the drive (above the planting), so the whole villa front and the whole car are in frame:
//   landscape (>= 1.2):  from the street start, lens 62 deg vertical
//   tablet portrait:      a little back along the drive, lens 80 deg vertical
//   phone portrait:       at the far edge of the plot (the tree-free side), lens 110 deg vertical (about 64 deg horizontal on a 9:19.5 screen)
// Frame: plan x, y, absolute eye height z (street ground is -3.3); yaw convention A (0 looks +y). fov is the raw vertical lens.
const TIERS = [   // aspect (width / height), descending
  { a: 1.2, x: 20.04, y: -12.02, eyeZ: 0.8, fov: 62, aim: [14, 0, 1.0] },
  { a: 0.75, x: 22.5, y: -13.5, eyeZ: 1.2, fov: 80, aim: [14, 0, 0.9] },
  { a: 0.5, x: 25, y: -14.3, eyeZ: 1.5, fov: 110, aim: [12.5, 0, 1.2] },
];
const lerp = (a, b, t) => a + (b - a) * t;

export function openingPose(aspect) {
  const a = Math.min(TIERS[0].a, Math.max(TIERS[TIERS.length - 1].a, aspect));
  let i = 0;
  while (i < TIERS.length - 2 && a < TIERS[i + 1].a) i++;
  const hi = TIERS[i], lo = TIERS[i + 1];
  const t = (hi.a - a) / (hi.a - lo.a);
  const L = (k) => lerp(hi[k], lo[k], t);
  const x = L('x'), y = L('y'), eyeZ = L('eyeZ'), fov = L('fov');
  const ax = lerp(hi.aim[0], lo.aim[0], t), ay = lerp(hi.aim[1], lo.aim[1], t), az = lerp(hi.aim[2], lo.aim[2], t);
  const dx = ax - x, dy = ay - y;
  return { x, y, eyeZ, fov, yaw: Math.atan2(dx, dy), pitch: Math.atan2(az - eyeZ, Math.hypot(dx, dy)) };   // angles in radians
}
