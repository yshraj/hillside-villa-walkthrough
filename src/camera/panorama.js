// 360-degree look-around. Captures the scene as a cube map from the walker's eye position, then shows
// it as a skybox that the same drag and wheel controls rotate and zoom. The capture is taken once when the
// view opens (lighting changes after that are not reflected until it is reopened).
import * as THREE from 'three';
import { DEG, threeRotationY } from './angles.js';

const CUBE_SIZE = 1024;
const PITCH_LIMIT = 80 * DEG;

export class Panorama {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.active = false;
    // The cube map and its depth buffers (50 MB) exist only while the view is open.
    this.rt = null;
    this.cubeCam = new THREE.CubeCamera(0.05, 500, null);
    this.skyScene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
    this.yaw = 0;
    this.pitch = 0;
    this.fov = 70;
  }

  // Captures the cube map from the given pose (x, y in plan; eyeZ in metres; yaw in radians), then shows it.
  open(pose) {
    this.rt ||= new THREE.WebGLCubeRenderTarget(CUBE_SIZE, { generateMipmaps: false });
    this.cubeCam.renderTarget = this.rt;
    this.cubeCam.position.set(pose.x, pose.eyeZ, -pose.y);
    this.cubeCam.update(this.renderer, this.scene);
    this.skyScene.background = this.rt.texture;
    this.yaw = pose.yaw;
    this.pitch = 0;
    this.fov = 70;
    this.active = true;
  }

  close() {
    this.active = false;
    this.skyScene.background = null;
    this.rt?.dispose();
    this.rt = null;
    this.cubeCam.renderTarget = null;
  }

  look(dYaw, dPitch) {
    this.yaw += dYaw;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + dPitch));
  }

  zoom(factor) {
    this.fov = Math.max(30, Math.min(100, this.fov * factor));
  }

  // Draws the skybox at the current yaw, pitch and fov. Call instead of rendering the scene while active.
  render(aspect) {
    this.cam.aspect = aspect;
    this.cam.fov = this.fov;
    this.cam.updateProjectionMatrix();
    this.cam.position.set(0, 0, 0);
    this.cam.rotation.order = 'YXZ';
    this.cam.rotation.set(this.pitch, threeRotationY(this.yaw), 0);
    this.renderer.render(this.skyScene, this.cam);
  }
}
