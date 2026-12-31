// Phase 5 R2: photographic framing for the 24 viewpoints. Applied by installStageD on top of the generated STAGE_D.views
// (stage-d-data.js is generated, so the framing lives here and is traceable). Position and eye height are NOT changed, so
// every arrival point stays a reachable, snapped standpoint.
// Rules (from PHASE_4_VISUAL_GAP_AUDIT.md): pitch about 0 to -3 degrees so verticals stay parallel, fov 45-60 degrees.
// Chosen by looking at a yaw sweep of each standpoint (research/implementation/tools/phase5/sweep.mjs), not by formula.
// Documented exceptions (pitch below -4): the subject itself is below eye level and the room is too small to step back.
//   landing: looks down the stair void (a photographer does the same from the landing).
//   wash: 1.1 m wide powder room, the basin is 0.7 m below the eye at 1.2 m distance.
//   indigo: 2.3 m bath, vanity below the eye at close range.
export const PHOTO_POSES = {
  street: { pitch: -2, fov: 58 },
  entry: { pitch: 0, fov: 58 },
  garden: { pitch: 0, fov: 58 },
  rear: { pitch: -1, fov: 54 },
  living: { pitch: -3, fov: 58 },
  dining: { pitch: -3, fov: 58 },
  kitchen: { pitch: -3, fov: 58 },
  hall: { pitch: -2, fov: 58 },
  olive: { pitch: -3, fov: 60 },
  inlay: { pitch: -3, fov: 60 },
  store: { pitch: -3, fov: 60 },
  wash: { pitch: -7, fov: 62 },
  cupboard: { pitch: -3, fov: 60, yaw: -32 },
  stair: { pitch: -2, fov: 58 },
  family: { pitch: -3, fov: 58, yaw: -50 },
  landing: { pitch: -8, fov: 60, yaw: 135 },
  ochre: { pitch: -3, fov: 58 },
  bath: { pitch: -4, fov: 60, yaw: -172 },
  veranda: { pitch: -3, fov: 58 },
  graphite: { pitch: -3, fov: 58 },
  indigo: { pitch: -5, fov: 60, yaw: 172 },
  roof: { pitch: -2, fov: 58 },
  deck: { pitch: -3, fov: 58 },
};

export function applyPhotoPoses(views) {
  for (const v of views) Object.assign(v, PHOTO_POSES[v.id] || {});
}
