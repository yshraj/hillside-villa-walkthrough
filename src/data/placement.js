// Library pieces from the credited GLB (CC-BY-4.0, Visthétique, Sketchfab). Each entry
// selects the mesh nodes whose names start with `prefix`, scales the group so its largest
// dimension equals `size` metres, rotates it by `rot` degrees about Y, and stands it on
// the floor of `level` with its bounding-box centre at `at` (plan x, y).
// `size` values are chosen real-world sizes (assumption). The source GLB has no verified
// metre scale (research/implementation/02 §3), so these are not calibrated to the reference.
export const LIBRARY_PLACEMENTS = [
  { id: 'sofa-living', prefix: 'Cylinder_Couch', at: [1.5, 1.8], level: 0, rot: 0, size: 2.2 },
  { id: 'dining-set', prefix: 'DiningTable.001_', at: [2.3, 8.4], level: 0, rot: 0, size: 1.8 },
  { id: 'kitchen-faucet', prefix: 'Faucet1_', at: [6.4, 9.2], level: 0, rot: 90, size: 0.6 },
  { id: 'inlay-faucet', prefix: 'Faucet2_', at: [0.8, 15.6], level: 0, rot: 0, size: 0.5 },
  { id: 'roof-sunbeds', prefix: 'sunbed', at: [5.4, 12.8], level: 3, rot: 90, size: 2.0 },
  { id: 'courtyard-bonsai', prefix: 'Bonsai', at: [6.4, 2.2], level: 0, rot: 0, size: 0.9 },
];
