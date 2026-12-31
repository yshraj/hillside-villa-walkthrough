// One KTX2 transcoder for every GLB (Phase 8). Each KTX2Loader starts its own Web Workers, each with a copy of the Basis
// WASM transcoder and its heap. The loads share one loader, and its workers are stopped once nothing is transcoding.
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

let loader = null;
let users = 0;

export function acquireKTX2(renderer) {
  loader ||= new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
  users++;
  return loader;
}

export function releaseKTX2() {
  if (users > 0 && --users === 0 && loader) {
    loader.dispose();
    loader = null;
  }
}
