// Object pool for Vector2, Vector3, and Quaternion to avoid allocations in the frame loop.
// These are reusable scratch objects for calculations within a single frame. Callers must NOT
// store references to pooled objects across frames - copy the values if needed. The pool never
// grows unbounded: each type is capped at 16 instances, beyond which new objects are created
// (and will be garbage collected, but this should not happen in normal use).
//
// Usage:
//   const v = getVec3();
//   v.set(1, 2, 3);
//   // ... use v for calculation ...
//   releaseVec3(v);  // return to pool
import * as THREE from 'three';

const MAX_POOL_SIZE = 16;

// Vector2 pool
const vec2Pool = [];
let vec2InUse = 0;

/**
 * Get a Vector2 from the pool. The vector is NOT reset - set it before use.
 * Call releaseVec2() when done. Do not store the reference past immediate use.
 * @returns {THREE.Vector2}
 */
export function getVec2() {
  if (vec2Pool.length > 0) {
    vec2InUse++;
    return vec2Pool.pop();
  }
  vec2InUse++;
  return new THREE.Vector2();
}

/**
 * Return a Vector2 to the pool.
 * @param {THREE.Vector2} v
 */
export function releaseVec2(v) {
  if (!v) return;
  vec2InUse = Math.max(0, vec2InUse - 1);
  if (vec2Pool.length < MAX_POOL_SIZE) {
    vec2Pool.push(v);
  }
  // If pool is full, the object is dropped and will be GC'd
}

// Vector3 pool
const vec3Pool = [];
let vec3InUse = 0;

/**
 * Get a Vector3 from the pool. The vector is NOT reset - set it before use.
 * Call releaseVec3() when done. Do not store the reference past immediate use.
 * @returns {THREE.Vector3}
 */
export function getVec3() {
  if (vec3Pool.length > 0) {
    vec3InUse++;
    return vec3Pool.pop();
  }
  vec3InUse++;
  return new THREE.Vector3();
}

/**
 * Return a Vector3 to the pool.
 * @param {THREE.Vector3} v
 */
export function releaseVec3(v) {
  if (!v) return;
  vec3InUse = Math.max(0, vec3InUse - 1);
  if (vec3Pool.length < MAX_POOL_SIZE) {
    vec3Pool.push(v);
  }
}

// Quaternion pool
const quatPool = [];
let quatInUse = 0;

/**
 * Get a Quaternion from the pool. The quaternion is NOT reset - set it before use.
 * Call releaseQuat() when done. Do not store the reference past immediate use.
 * @returns {THREE.Quaternion}
 */
export function getQuat() {
  if (quatPool.length > 0) {
    quatInUse++;
    return quatPool.pop();
  }
  quatInUse++;
  return new THREE.Quaternion();
}

/**
 * Return a Quaternion to the pool.
 * @param {THREE.Quaternion} q
 */
export function releaseQuat(q) {
  if (!q) return;
  quatInUse = Math.max(0, quatInUse - 1);
  if (quatPool.length < MAX_POOL_SIZE) {
    quatPool.push(q);
  }
}

/**
 * Returns pool statistics for debugging.
 * @returns {{ vec2: { pooled: number, inUse: number }, vec3: { pooled: number, inUse: number }, quat: { pooled: number, inUse: number } }}
 */
export function poolStats() {
  return {
    vec2: { pooled: vec2Pool.length, inUse: vec2InUse },
    vec3: { pooled: vec3Pool.length, inUse: vec3InUse },
    quat: { pooled: quatPool.length, inUse: quatInUse },
  };
}
