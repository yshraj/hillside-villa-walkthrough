// Meshopt geometry is decoded on two worker threads while models load (on the main thread the house parts stall it for
// hundreds of milliseconds). The decoder is one shared module, so every loader takes it here: stopping the workers while
// another load still waits on them would leave that load hanging.
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

let users = 0;

export function acquireMeshopt() {
  if (users++ === 0) MeshoptDecoder.useWorkers(2);
  return MeshoptDecoder;
}

export function releaseMeshopt() {
  if (users > 0 && --users === 0) MeshoptDecoder.useWorkers(0);
}
