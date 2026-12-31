// House geometry rebuilt as original data from the reference floor plan
// (research/implementation/asset-metadata/ref-ground-plan-crop.png, 65.6 px/m, checked
// against the viewpoint registry to about 0.2 m). Door gaps, wall positions and openings
// are ASSUMPTIONS within about ±0.3 m. The first floor and roof are NOT measured yet
// (research/implementation/04 §4); their values are approximate and marked as such.
// Units: metres. Plan frame: x east, y north. Three.js: x = plan x, z = -plan y, y = up.

export const STOREY = 3.3528;   // floor-to-floor (PDF guide p.3)
export const WALL_T = 0.2;      // wall thickness (assumption)
export const WALL_H = 3.2;      // clear wall height on the ground floor (assumption)
export const PLOT = { x0: -5, x1: 14.5, y0: -16, y1: 25 };
export const HOUSE = { x0: 0, y0: 0, x1: 7.2, y1: 17.2 };

// Ground floor. Segments are [x0, y0, x1, y1]; door openings are the gaps between segments.
export const GROUND_WALLS = [
  [0, 0, 4.8, 0],                                  // south, living room (street side)
  [0, 0, 0, 17.2],                                 // west envelope
  [0, 17.2, 7.2, 17.2],                            // north envelope
  [7.2, 6.0, 7.2, 17.2],                           // east envelope (kitchen, utility, olive)
  [4.8, 0, 4.8, 3.9], [4.8, 5.1, 4.8, 6.0],        // living east wall, entrance door 3.9-5.1
  [4.8, 6.0, 7.2, 6.0],                            // kitchen south
  [4.8, 10.9, 5.9, 10.9], [6.6, 10.9, 7.2, 10.9],  // kitchen / utility, door 5.9-6.6
  [4.8, 10.9, 4.8, 13.4],                          // utility west
  [0, 13.4, 2.6, 13.4], [3.6, 13.4, 4.8, 13.4],    // passage / olive, door 2.6-3.6
  [4.8, 13.4, 7.2, 13.4],                          // utility north / olive south (east part)
  [1.9, 13.4, 1.9, 14.6], [1.9, 15.6, 1.9, 17.2],  // inlay bath / olive, door 14.6-15.6
  [0, 12.2, 2.1, 12.2],                            // under-stair store, south
  [2.1, 12.2, 2.1, 12.6], [2.1, 13.2, 2.1, 13.4],  // under-stair store / passage, door 12.6-13.2
  [3.4, 11.9, 3.4, 12.3], [3.4, 12.9, 3.4, 13.4],  // powder room / passage, door 12.3-12.9
  [3.4, 11.9, 4.6, 11.9],                          // powder room south
  [4.6, 11.9, 4.6, 13.4],                          // powder room east
];

// First floor (approximate; not yet measured). Storey 1 sits at Z = STOREY.
export const FIRST_WALLS = [
  [0, 6.2, 4.8, 6.2],                              // guard rail over the living void
  [4.8, 0, 4.8, 6.2],                              // veranda west edge, guard rail
  [4.8, 0, 7.2, 0],                                // veranda south edge
  [7.2, 0, 7.2, 17.2],                             // east envelope
  [0, 17.2, 7.2, 17.2],                            // north envelope
  [0, 6.2, 0, 17.2],                               // west envelope
  [3.4, 6.2, 3.4, 9.0], [3.4, 10.0, 3.4, 13.4],   // ochre west, door 9.0-10.0
  [4.6, 11.2, 5.8, 11.2], [6.6, 11.2, 7.2, 11.2], // bath / ochre, door 5.8-6.6
  [4.6, 11.2, 4.6, 13.4],                          // brass bath west
  [0, 13.4, 2.4, 13.4], [3.4, 13.4, 7.2, 13.4],   // landing to graphite, door 2.4-3.4
  [1.9, 13.4, 1.9, 14.8], [1.9, 15.8, 1.9, 17.2], // indigo / graphite, door 14.8-15.8
];

// Roof terrace: a parapet around the footprint and a small walled pavilion (approximate).
export const ROOF_PARAPET = [
  [0, 0, 7.2, 0], [0, 17.2, 7.2, 17.2], [0, 0, 0, 17.2], [7.2, 0, 7.2, 17.2],
];
export const ROOF_WALLS = [
  [1.4, 1.5, 4.0, 1.5], [4.0, 1.5, 4.0, 3.8], [1.4, 3.8, 4.0, 3.8],
  [1.4, 1.5, 1.4, 2.6], [1.4, 3.0, 1.4, 3.8], // pavilion west, door 2.6-3.0
];

// Floor slabs with openings for the stair and the roof stair (approximate).
// Each rect is [x0, y0, x1, y1]; the first floor slab top sits at STOREY.
export const FIRST_SLABS = [
  [4.8, 0, 7.2, 6.2],
  [0, 6.2, 1.4, 8.0],
  [1.4, 6.2, 2.2, 17.2],
  [2.2, 6.2, 3.4, 10.4],
  [2.2, 12.8, 3.4, 17.2],
  [3.4, 6.2, 7.2, 17.2],
  [0, 10.3, 1.4, 17.2],
];
export const ROOF_SLABS = [
  [0, 0, 7.2, 6.2],
  [0, 6.2, 2.2, 17.2],
  [2.2, 6.2, 3.4, 10.4],
  [2.2, 12.8, 3.4, 17.2],
  [3.4, 6.2, 7.2, 17.2],
];

// Levels: elevation of the floor surface, walkable bounds, and wall segments.
export const LEVELS = {
  0: {
    key: 'ground', elevation: 0,
    bounds: [PLOT.x0 - 1, PLOT.y0 - 1, PLOT.x1 + 1, PLOT.y1 + 1],
    walls: GROUND_WALLS,
  },
  2: {
    key: 'first', elevation: STOREY,
    bounds: [HOUSE.x0, HOUSE.y0, HOUSE.x1, HOUSE.y1],
    walls: FIRST_WALLS,
  },
  3: {
    key: 'roof', elevation: 2 * STOREY,
    bounds: [HOUSE.x0, HOUSE.y0, HOUSE.x1, HOUSE.y1],
    walls: [...ROOF_PARAPET, ...ROOF_WALLS],
  },
};

// Stairs: a flight that rises along plan y between two levels. Inside the rect, the
// floor height is linear in y from y0 (level `from`) to y1 (level `to`).
export const RAMPS = [
  { name: 'Stair', rect: [0, 8.0, 1.4, 10.3], y0: 8.0, y1: 10.3, from: 0, to: 2, wallHeight: WALL_H },
  { name: 'Roof stair', rect: [2.2, 10.4, 3.4, 12.8], y0: 10.4, y1: 12.8, from: 2, to: 3, wallHeight: 1 },
];

// Ground-floor rooms for labels and floor finishes. `floor` names the finish role.
export const GROUND_ROOMS = [
  { name: 'Living room', rect: [0, 0, 4.8, 6.0], floor: 'timber' },
  { name: 'Dining room', rect: [0, 6.0, 4.8, 10.9], floor: 'timber' },
  { name: 'Kitchen', rect: [4.8, 6.0, 7.2, 10.9], floor: 'floor' },
  { name: 'Utility', rect: [4.8, 10.9, 7.2, 13.4], floor: 'floor' },
  { name: 'Passage', rect: [2.1, 10.9, 4.8, 13.4], floor: 'timber' },
  { name: 'Under-stair store', rect: [0, 12.2, 2.1, 13.4], floor: 'floor' },
  { name: 'Powder room', rect: [3.4, 11.9, 4.6, 13.4], floor: 'floor' },
  { name: 'Olive suite', rect: [1.9, 13.4, 7.2, 17.2], floor: 'timber' },
  { name: 'Inlay bath', rect: [0, 13.4, 1.9, 17.2], floor: 'floor' },
];
