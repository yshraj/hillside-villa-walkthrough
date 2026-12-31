// Replaces the reference house data with the Stage D design data (stage-d-data.js) in place, so every module that
// already imports these bindings (walker, plan drawing, viewpoints, dock) reads the Stage D geometry. Called only
// when the page is opened with ?scene=stageD; the default scene never calls it.
import { LEVELS, GROUND_WALLS, FIRST_WALLS, ROOF_WALLS, ROOF_PARAPET, RAMPS, GROUND_ROOMS, HOUSE } from './plan.js';
import { VIEWPOINTS, VIEWPOINT_BY_ID, VIEWPOINT_IDS, PLAN_MARKERS } from './viewpoints.js';
import { WALK } from './stage-d-walk.js';
import { prepareLevels } from '../movement/controller.js';
import { applyPhotoPoses } from './photo-poses.js';
import { STANDPOINTS } from './standpoints.js';
import { floorLayers } from '../movement/walker.js';

function replaceArray(target, source) {
  target.length = 0;
  for (const v of source) target.push(v);
}

export function installStageD(data) {
  // The stair's own geometry (treads, stringers, balusters) was exported as short wall segments inside the stair
  // footprint, so the walker was blocked on the stair. Those segments are removed from the ground and first-floor walls,
  // and the stair is walked as a ramp. Footprint from the stringers in the ground walls: x 14.87-15.74, y 2.53-5.97.
  // INFERRED from the export geometry (not from the design); the ramp is a linear approximation of the curved stair.
  const STAIR_FOOT = { x0: 14.87, y0: 2.53, x1: 15.74, y1: 5.97 };
  const inStair = (seg) => {
    const pad = 0.05;
    const within = (x, y) => x >= STAIR_FOOT.x0 - pad && x <= STAIR_FOOT.x1 + pad && y >= STAIR_FOOT.y0 - pad && y <= STAIR_FOOT.y1 + pad;
    return within(seg[0], seg[1]) && within(seg[2], seg[3]);
  };
  const groundWalls = data.levels[0].walls.filter((seg) => !inStair(seg));
  const firstWalls = data.levels[2].walls.filter((seg) => !inStair(seg));
  for (const k of Object.keys(LEVELS)) delete LEVELS[k];
  for (const [k, v] of Object.entries(data.levels)) {
    const walls = Number(k) === 0 ? groundWalls : Number(k) === 2 ? firstWalls : v.walls;
    LEVELS[Number(k)] = { key: v.key, elevation: v.elevation, bounds: v.bounds, walls };
  }
  replaceArray(GROUND_WALLS, groundWalls);
  replaceArray(FIRST_WALLS, firstWalls);
  replaceArray(ROOF_WALLS, []);
  replaceArray(ROOF_PARAPET, []);
  // Stair ramp over the footprint above. Linear from ground (0 m) to first floor (3.31 m): an APPROXIMATION of the curved stair.
  replaceArray(RAMPS, [{ name: 'Stair', rect: [STAIR_FOOT.x0, STAIR_FOOT.y0, STAIR_FOOT.x1, STAIR_FOOT.y1], y0: STAIR_FOOT.y0, y1: STAIR_FOOT.y1, from: 0, to: 2, wallHeight: 3.31 }]);
  replaceArray(GROUND_ROOMS, data.rooms['0'].map((r) => ({ name: r.name, rect: r.rect, floor: 'floor' })));
  Object.assign(HOUSE, data.house);
  prepareLevels();

  // arrival points snapped to spots a walker can reach (tools/walk/fix_views.mjs)
  for (const v of data.views) { const p = WALK.viewPos?.[v.id]; if (p) { v.x = p[0]; v.y = p[1]; } }
  applyPhotoPoses(data.views); // R2: photographic pitch/fov/yaw (see photo-poses.js)
  applyStandpoints(data.views); // Phase 6: authored standpoints (see standpoints.js)
  replaceArray(VIEWPOINTS, data.views);
  for (const id of Object.keys(VIEWPOINT_BY_ID)) delete VIEWPOINT_BY_ID[id];
  for (const v of data.views) VIEWPOINT_BY_ID[v.id] = v;
  replaceArray(VIEWPOINT_IDS, data.views.map((v) => v.id));
  for (const k of Object.keys(PLAN_MARKERS)) delete PLAN_MARKERS[k];
  Object.assign(PLAN_MARKERS, data.plan_markers);
  return { levels: Object.keys(LEVELS).length, views: data.views.length };
}

// Moves the listed viewpoints to their authored standpoints: position, the walk-grid floor nearest the authored floor, and
// eye height above it. WALK.viewFloor/viewPos follow, so arrival (teleport) lands on that floor.
export function applyStandpoints(views) {
  for (const v of views) {
    const sp = STANDPOINTS[v.id];
    if (!sp) continue;
    let f = null;
    for (const h of floorLayers(sp.x, sp.y)) if (Math.abs(h - sp.floor) < 0.5 && (f === null || Math.abs(h - sp.floor) < Math.abs(f - sp.floor))) f = h;
    if (f === null) { console.warn(`standpoint ${v.id}: no floor near ${sp.floor}`); f = sp.floor; }
    Object.assign(v, { x: sp.x, y: sp.y, eyeZ: f + sp.eye, yaw: sp.yaw, pitch: sp.pitch, fov: sp.fov });
    WALK.viewFloor[v.id] = f;
    (WALK.viewPos ||= {})[v.id] = [sp.x, sp.y];
  }
}
