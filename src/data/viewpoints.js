// 24 viewpoints. Positions, eye heights, yaw, pitch, FOV and links are the reference's
// observed registry (research/nature-villa-reverse-engineering/03 §5, CONFIRMED-CODE).
// Units: metres, plan frame (x east, y north), z = eye height above the floor datum.
// yaw convention is UNVERIFIED (see research/implementation/05 §3); it is isolated in
// src/camera/angles.js so it can be flipped in one place.
export const LEVELS = {
  0: { key: 'outside', label: 'Outside' },
  1: { key: 'ground', label: 'Ground floor' },
  2: { key: 'first', label: 'First floor' },
  3: { key: 'terrace', label: 'Roof terrace' },
};

export const VIEWPOINTS = [
  { id: 'approach', title: 'Street view', level: 0, x: 11.336, y: -15.96, eyeZ: 1.395, yaw: -23.07, pitch: 0, fov: 47.56, room: 'Street', links: [] },
  { id: 'street', title: 'Front gate', level: 0, x: 6.2, y: -10.4, eyeZ: 1.35, yaw: -11, pitch: 14, fov: 62, room: 'Front gate', links: ['entry', 'garden'] },
  { id: 'entry', title: 'Entrance court', level: 0, x: 5.56, y: 4.84, eyeZ: 1.51, yaw: -98, pitch: -2, fov: 82, room: 'Entrance court', links: ['living', 'street'] },
  { id: 'garden', title: 'Side garden', level: 0, x: 10.4, y: 1.75, eyeZ: 1.45, yaw: -91, pitch: 17, fov: 76, room: 'Side garden', links: ['street', 'rear'] },
  { id: 'rear', title: 'Main road', level: 0, x: 6.2, y: 22.2, eyeZ: 1.38, yaw: -159, pitch: 17, fov: 76, room: 'Main road', links: ['garden'] },
  { id: 'living', title: 'Living room', level: 1, x: 2.63, y: 4.24, eyeZ: 1.5, yaw: -163, pitch: -10, fov: 82, room: 'Living room', links: ['dining', 'entry'] },
  { id: 'dining', title: 'Dining room', level: 1, x: 3.76, y: 7.65, eyeZ: 1.53, yaw: -38, pitch: -5, fov: 72, room: 'Dining room', links: ['living', 'kitchen', 'hall', 'stair'] },
  { id: 'kitchen', title: 'Kitchen', level: 1, x: 5.58, y: 8.42, eyeZ: 1.52, yaw: 126, pitch: -7, fov: 78, room: 'Kitchen', links: ['dining', 'store'] },
  { id: 'hall', title: 'Passage', level: 1, x: 2.88, y: 11.015, eyeZ: 1.512, yaw: 4, pitch: -2, fov: 76, room: 'Passage', links: ['dining', 'wash', 'cupboard', 'olive'] },
  { id: 'olive', title: 'Olive suite', level: 1, x: 4.25, y: 14.1, eyeZ: 1.49, yaw: 41, pitch: -10, fov: 71, room: 'Olive suite', links: ['inlay', 'hall'] },
  { id: 'inlay', title: 'Inlay bath', level: 1, x: 1.44, y: 14.78, eyeZ: 1.51, yaw: -16, pitch: -14, fov: 83, room: 'Inlay bath', links: ['olive'] },
  { id: 'store', title: 'Utility', level: 1, x: 6.17, y: 12.07, eyeZ: 1.46, yaw: -64, pitch: -12, fov: 82, room: 'Utility', links: ['kitchen'] },
  { id: 'wash', title: 'Powder room', level: 1, x: 4.03, y: 12.36, eyeZ: 1.53, yaw: 59, pitch: -21, fov: 83, room: 'Powder room', links: ['hall'] },
  { id: 'cupboard', title: 'Under-stair store', level: 1, x: 1.46, y: 12.4, eyeZ: 1.42, yaw: -85, pitch: -10, fov: 82, room: 'Under-stair store', links: ['hall'] },
  { id: 'stair', title: 'Stair landing', level: 1, x: 1.28, y: 12.31, eyeZ: 3.82, yaw: 144, pitch: 0, fov: 77, room: 'Stair landing', links: ['family', 'dining'] },
  { id: 'family', title: 'Family lounge', level: 2, x: 2.35, y: 7.59, eyeZ: 4.86, yaw: -116, pitch: -17, fov: 84, room: 'Family lounge', links: ['landing', 'living', 'stair'] },
  { id: 'landing', title: 'Upper passage', level: 2, x: 2.87, y: 10.35, eyeZ: 4.857, yaw: 153, pitch: -2, fov: 77, room: 'Upper passage', links: ['family', 'ochre', 'graphite', 'roof'] },
  { id: 'ochre', title: 'Ochre suite', level: 2, x: 6.61, y: 9.16, eyeZ: 4.83, yaw: -116, pitch: -11, fov: 73, room: 'Ochre suite', links: ['veranda', 'landing', 'bath'] },
  { id: 'bath', title: 'Brass bath', level: 2, x: 6.3, y: 11.78, eyeZ: 4.86, yaw: -36, pitch: -14, fov: 80, room: 'Brass bath', links: ['ochre'] },
  { id: 'veranda', title: 'Swing verandah', level: 2, x: 6.18, y: 2.72, eyeZ: 4.86, yaw: 4, pitch: -8, fov: 81, room: 'Swing verandah', links: ['ochre'] },
  { id: 'graphite', title: 'Graphite suite', level: 2, x: 4.25, y: 14.1, eyeZ: 4.85, yaw: 41, pitch: -11, fov: 71, room: 'Graphite suite', links: ['indigo', 'landing'] },
  { id: 'indigo', title: 'Indigo bath', level: 2, x: 1.43, y: 14.6, eyeZ: 4.86, yaw: -16, pitch: -13, fov: 82, room: 'Indigo bath', links: ['graphite'] },
  { id: 'roof', title: 'Roof terrace', level: 3, x: 4.58, y: 6.52, eyeZ: 8.22, yaw: 175, pitch: -3, fov: 75, room: 'Roof terrace', links: ['deck', 'landing'] },
  { id: 'deck', title: 'Pavilion', level: 3, x: 2.64, y: 2.62, eyeZ: 8.21, yaw: 86, pitch: -1, fov: 76, room: 'Pavilion', links: ['roof'] },
];

export const VIEWPOINT_IDS = VIEWPOINTS.map((v) => v.id);
export const VIEWPOINT_BY_ID = Object.fromEntries(VIEWPOINTS.map((v) => [v.id, v]));

// Plan-map markers: the reference shows numbered markers on each floor plan. The
// numbering below matches the reference plan crop (ground 1-11). Each marker moves
// the 3D camera to the viewpoint for that room. Not every marker has a 3D viewpoint
// of its own, so markers map to the nearest registry viewpoint.
export const PLAN_MARKERS = {
  ground: [
    { n: 1, label: 'Entrance court', viewpoint: 'entry' },
    { n: 2, label: 'Living room', viewpoint: 'living' },
    { n: 3, label: 'Dining room', viewpoint: 'dining' },
    { n: 4, label: 'Kitchen', viewpoint: 'kitchen' },
    { n: 5, label: 'Passage', viewpoint: 'hall' },
    { n: 6, label: 'Olive suite', viewpoint: 'olive' },
    { n: 7, label: 'Powder room', viewpoint: 'wash' },
    { n: 8, label: 'Utility', viewpoint: 'store' },
    { n: 9, label: 'Inlay bath', viewpoint: 'inlay' },
    { n: 10, label: 'Under-stair store', viewpoint: 'cupboard' },
    { n: 11, label: 'Stair landing', viewpoint: 'stair' },
  ],
  first: [
    { n: 1, label: 'Family lounge', viewpoint: 'family' },
    { n: 2, label: 'Upper passage', viewpoint: 'landing' },
    { n: 3, label: 'Ochre suite', viewpoint: 'ochre' },
    { n: 4, label: 'Brass bath', viewpoint: 'bath' },
    { n: 5, label: 'Swing verandah', viewpoint: 'veranda' },
    { n: 6, label: 'Graphite suite', viewpoint: 'graphite' },
    { n: 7, label: 'Indigo bath', viewpoint: 'indigo' },
  ],
  terrace: [
    { n: 1, label: 'Roof terrace', viewpoint: 'roof' },
    { n: 2, label: 'Pavilion', viewpoint: 'deck' },
  ],
};
