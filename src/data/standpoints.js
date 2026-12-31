// Phase 6: authored standpoints for viewpoints whose generated position was not a place a person can stand.
// Applied by installStageD (and by tools/walk/fix_views.mjs, so walk restamps keep them). Each sets the plan position, the
// floor it stands on (resolved to the nearest walk-grid floor within 0.5 m) and the eye height above that floor.
// Chosen from captured candidates (research/implementation/renders/phase6/cand_board*.jpg), not by formula.
//   entry:  the generated pose hung 4.9 m above the street (eye at 1.6 m absolute over the -3.3 m street), so every arrival
//           dropped the camera 3.4 m. Now on the entrance steps, looking through the open pivot door into the foyer.
//   rear:   hung 3.85 m above the lower garden. Now on the garden terrace beyond the pool, looking back across it at the house.
//   street: was a raised establishing shot 5.5 m above the drive. Now at standing height on the drive (the house and its
//           garden stair read better from eye level, and a guided walk ends at a height a person has).
//   landing: (framing review) the generated pose at 13.16, 6.06 faced a blank wall at every heading. Now at the stair head
//           looking west down the first-floor corridor: stair glass as a leading line, bedroom doorway at the end
//           (renders/phase6/views24 before, and the candidates in the Phase 6 report).
export const STANDPOINTS = {
  landing: { x: 14.6, y: 6.35, floor: 3.31, eye: 1.55, yaw: -90, pitch: -4, fov: 60 },
  entry: { x: 14.32, y: -0.95, floor: -0.94, eye: 1.62, yaw: -5, pitch: 3, fov: 60 },
  rear: { x: 17.0, y: 23.1, floor: -0.45, eye: 1.6, yaw: -169, pitch: 1, fov: 54 },
  street: { x: 20.04, y: -12.02, floor: -3.3, eye: 1.6, yaw: -20, pitch: 4, fov: 58 },
};
