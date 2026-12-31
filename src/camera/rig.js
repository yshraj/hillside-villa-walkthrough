// Camera rig: one owner for pose, look smoothing, FOV and viewpoint transitions.
// Writers: the viewpoint tween (when active) or the user look/zoom targets.
import { OBSERVED_TRANSITIONS, MOVE } from '../data/constants.js';
import { VIEWPOINT_BY_ID } from '../data/viewpoints.js';
import { DEG, threeRotationY, wrapAngle } from './angles.js';

export function transitionSeconds(fromId, toId) {
  const hit = OBSERVED_TRANSITIONS.find((t) => t.from === fromId && t.to === toId);
  if (hit) return hit.seconds;
  const a = VIEWPOINT_BY_ID[fromId];
  const b = VIEWPOINT_BY_ID[toId];
  const d = Math.hypot(a.x - b.x, a.y - b.y) + Math.abs(a.eyeZ - b.eyeZ);
  return Math.min(8, Math.max(1.8, 0.6 + d / 1.2));
}

const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    // pose: plan position, absolute eye height, yaw/pitch in radians, fov in degrees
    this.pose = { x: 0, y: 0, eyeZ: 1.5, yaw: 0, pitch: 0, fov: 60 };
    this.target = { yaw: 0, pitch: 0, fov: 60 };
    this.tween = null;
    this.currentId = null;
    camera.rotation.order = 'YXZ';
  }

  setFromViewpoint(vp) {
    this.pose.x = vp.x;
    this.pose.y = vp.y;
    this.pose.eyeZ = vp.eyeZ;
    this.pose.yaw = vp.yaw * DEG;
    this.pose.pitch = vp.pitch * DEG;
    this.pose.fov = vp.fov;
    this.target.yaw = this.pose.yaw;
    this.target.pitch = this.pose.pitch;
    this.target.fov = this.pose.fov;
    this.currentId = vp.id;
  }

  get tweening() {
    return this.tween !== null;
  }

  // Starts a tween to a viewpoint over `seconds`. onDone runs when it completes.
  tweenTo(vp, seconds, onDone) {
    const from = { ...this.pose };
    this.tween = {
      from,
      to: {
        x: vp.x,
        y: vp.y,
        eyeZ: vp.eyeZ,
        yaw: from.yaw + wrapAngle(vp.yaw * DEG - from.yaw),
        pitch: vp.pitch * DEG,
        fov: vp.fov,
      },
      t: 0,
      dur: Math.max(0.0001, seconds),
      vp,
      onDone,
    };
  }

  // Follows a guided-walk track (route.js buildWalk: samples at 30 Hz with t, x, y, eyeZ, yaw, pitch, fov). The track is the
  // single interpolation stage: frames are blended linearly by time and nothing smooths on top. It ends on the viewpoint's
  // exact pose (setFromViewpoint), so the handoff to walking has no jump.
  followTrack(track, vp, onDone) {
    this.tween = { track, t: 0, dur: track[track.length - 1].t, vp, onDone, i: 0 };
  }

  // The part of a running guided walk between now and `ahead` seconds later (doors on the way open from this).
  upcoming(ahead = 1.4) {
    const tw = this.tween;
    if (!tw?.track) return [];
    return tw.track.filter((p) => p.t >= tw.t && p.t <= tw.t + ahead);
  }

  cancelTween() {
    this.tween = null;
  }

  // Ends a running flight at its destination and runs its completion callback. Returns true if one was running.
  finishTween() {
    const tw = this.tween;
    if (!tw) return false;
    this.setFromViewpoint(tw.vp);
    this.tween = null;
    if (tw.onDone) tw.onDone();
    return true;
  }

  // Look input in radians (yaw right is positive, pitch up is positive) and zoom in degrees of FOV.
  addLook(dYaw, dPitch) {
    this.target.yaw += dYaw;
    this.target.pitch = clamp(this.target.pitch + dPitch, -MOVE.pitchLimit, MOVE.pitchLimit);
  }

  zoom(factor) {
    this.target.fov = clamp(this.target.fov * factor, MOVE.fovMin, MOVE.fovMax);
  }

  update(dt) {
    if (this.tween?.track) {
      const tw = this.tween;
      tw.t += dt;
      const tr = tw.track;
      while (tw.i < tr.length - 2 && tr[tw.i + 1].t <= tw.t) tw.i++;
      const a = tr[tw.i], b = tr[Math.min(tr.length - 1, tw.i + 1)];
      const k = clamp((tw.t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
      for (const f of ['x', 'y', 'eyeZ', 'pitch', 'fov']) this.pose[f] = a[f] + (b[f] - a[f]) * k;
      this.pose.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
      this.target.yaw = this.pose.yaw;
      this.target.pitch = this.pose.pitch;
      this.target.fov = this.pose.fov;
      if (tw.t >= tw.dur) {
        this.setFromViewpoint(tw.vp);
        this.tween = null;
        if (tw.onDone) tw.onDone();
      }
      return;
    }
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt;
      const k = smooth(clamp(tw.t / tw.dur, 0, 1));
      const f = tw.from;
      const g = tw.to;
      this.pose.x = f.x + (g.x - f.x) * k;
      this.pose.y = f.y + (g.y - f.y) * k;
      this.pose.eyeZ = f.eyeZ + (g.eyeZ - f.eyeZ) * k;
      this.pose.yaw = f.yaw + (g.yaw - f.yaw) * k;
      this.pose.pitch = f.pitch + (g.pitch - f.pitch) * k;
      this.pose.fov = f.fov + (g.fov - f.fov) * k;
      this.target.yaw = this.pose.yaw;
      this.target.pitch = this.pose.pitch;
      this.target.fov = this.pose.fov;
      if (tw.t >= tw.dur) {
        this.setFromViewpoint(tw.vp);
        this.tween = null;
        if (tw.onDone) tw.onDone();
      }
      return;
    }
    // Eased look toward the targets, the same at any frame rate (fov 8/s).
    const ky = 1 - Math.exp(-dt * MOVE.yawSmooth);
    const kp = 1 - Math.exp(-dt * MOVE.pitchSmooth);
    this.pose.yaw += wrapAngle(this.target.yaw - this.pose.yaw) * ky;
    this.pose.pitch += (this.target.pitch - this.pose.pitch) * kp;
    this.pose.pitch = clamp(this.pose.pitch, -MOVE.pitchLimit, MOVE.pitchLimit);
    this.pose.fov += (this.target.fov - this.pose.fov) * Math.min(1, dt * 8);
  }

  apply() {
    applyPose(this.camera, this.pose);
  }
}

// Writes a pose into any PerspectiveCamera (used for the main view and for captures).
export function applyPose(camera, pose) {
  camera.position.set(pose.x, pose.eyeZ, -pose.y);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pose.pitch, threeRotationY(pose.yaw), 0);
  // Viewpoint lenses are vertical FOVs authored for a landscape screen. On a portrait screen the same vertical FOV leaves
  // a narrow slit of the scene, so the vertical FOV grows (capped at 100 degrees) to keep a usable horizontal view.
  const aspect = camera.aspect || 1;
  const boost = aspect < 1 ? Math.min(1.9, 1 / aspect) ** 0.75 : 1;
  const fov = Math.min(100, (Math.atan(Math.tan((pose.fov * Math.PI) / 360) * boost) * 360) / Math.PI);
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}
