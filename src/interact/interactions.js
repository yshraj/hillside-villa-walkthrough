// Interactive objects: hinged doors, sliding glass doors, the sectional garage door, and toggleable features (lamps, lights,
// TV, etc.), on one prompt, targeting and audio path.
//
// The browser animates nodes the Blender scene made for it, and keeps the collision in step: every item has a dynamic solid
// in the walker (a door leaf while it is mostly closed, a sliding leaf wherever it is along its track, the garage door from
// the bottom edge of its lowest panel up). Targeting: the nearest item within reach on the walker's floor that the visitor
// is facing (or is close to). Input: E, a tap on the prompt (the touch control), or a click on the leaf. Nothing is closed
// onto a body: doors refuse, the garage door stops and reverses if someone steps under it while it closes.
import * as THREE from 'three';
import { INTERACTIVES } from '../data/interactives.js';
import { P7_INTERACTIVES } from '../data/interactives-p7.js';
import { FEATURE_INTERACTIVES } from '../data/interactives-features.js';
import { Door } from './door.js';
import { Slider, GarageDoor } from './slider.js';
import { Toggle, findToggleTargets } from './toggle.js';
import { addDynamicSolid, BODY } from '../movement/walker.js';
import { getVec2, releaseVec2 } from '../core/pool.js';

const REACH = 2.1;          // m from a prompt point (the middle of the doorway, on either side)
const RAY_REACH = 3.0;
// Minimum time between click raycasts to prevent redundant queries from rapid double-clicks
const RAYCAST_THROTTLE_MS = 100;
const SECONDS = { door: 0.85, slider: 1.5, garage: 4.2, toggle: 0.4 };
// guided walks open an item this long before the camera reaches it: a hinged leaf must be clear of the swing, the garage
// door's bottom edge above head height (about 60% of its travel)
const LEAD = { door: 1.4, slider: 1.4, garage: 3.0 };
const NOUN = { door: 'door', slider: 'sliding door', garage: 'garage door', toggle: 'light' };
const toThree = (x, y, z) => new THREE.Vector3(x, z, -y);

export class Interactions {
  constructor({ scene, camera, canvas, walker, audio, reducedMotion }) {
    Object.assign(this, { scene, camera, canvas, walker, audio, reducedMotion });
    this.doors = [];
    this.sliders = [];
    this.garage = null;
    this.toggles = [];
    this.items = [];
    this.target = null;
    this.message = null;
    this.messageT = 0;
    this.promptEl = document.getElementById('interact-prompt');
    this.labelEl = document.getElementById('interact-label');
    this.ray = new THREE.Raycaster();
    this.canInteract = () => true;
    // Raycast throttling: prevent redundant queries from rapid double-clicks
    this.lastClickRaycast = 0;
    // Cache nearest() result per frame to avoid re-querying in activate()
    this.cachedNearest = null;
    this.cachedNearestPose = null;
    this.promptEl?.addEventListener('click', () => this.activate());
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select')) {
        if (this.activate()) e.preventDefault();
      }
    });
    // a click (not a drag) on a leaf
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 400;
      down = null;
      if (moved < 6 && quick && this.canInteract()) this.clickAt(e.clientX, e.clientY);
    });
  }

  // gltf-transform's quantisation moves each node's origin to its mesh centre, so pivots set in Blender do not survive into
  // the served GLB. Each moving part is re-parented, world transform kept, to a group placed at its pivot from the manifest.
  pivotFor(name, at, nodes) {
    const g = new THREE.Group();
    g.name = `pivot:${name}`;
    g.position.copy(at);
    this.scene.add(g);
    g.updateMatrixWorld(true);
    for (const n of nodes) { n.updateWorldMatrix(true, false); g.attach(n); }
    g.userData.home = at.clone();
    return g;
  }

  // Finds the nodes and registers the collision solids. Call once the model is in the scene.
  attach() {
    const node = (name) => { const n = this.scene.getObjectByName(name); if (!n) console.warn(`interactives: no node ${name}`); return n; };
    for (const def of INTERACTIVES.doors) {
      const leaf = node(def.leaf);
      if (!leaf) continue;
      const handle = def.handle ? this.scene.getObjectByName(def.handle) : null;
      const door = new Door(def);
      door.kind = 'door';
      door.nodes = [leaf, handle].filter(Boolean);
      door.pivot = this.pivotFor(def.id, toThree(...def.hinge), door.nodes);
      door.solid = addDynamicSolid([...def.closedSolid, `door:${def.id}`]);
      door.prompts = [def.prompt];
      door.footprint = def.closedSolid;
      this.doors.push(door);
    }
    for (const def of P7_INTERACTIVES.sliders) {
      const nodes = def.nodes.map(node).filter(Boolean);
      if (!nodes.length) continue;
      const s = new Slider(def);
      s.kind = 'slider';
      s.nodes = nodes;
      s.pivot = this.pivotFor(def.id, new THREE.Vector3(), nodes);
      s.solid = addDynamicSolid([...s.rect, def.z[0], def.z[1], `door:${def.id}`]);
      s.prompts = [def.prompt, def.promptOut];
      // a leaf built in its open position (the Phase 6 balcony leaf) is already displaced by the full travel in the model
      if (def.startsOpen) s.pivot.userData.home.x -= def.travel;
      this.sliders.push(s);
    }
    const gd = P7_INTERACTIVES.garage;
    if (gd) {
      const g = new GarageDoor(gd);
      g.kind = 'garage';
      g.panels = [];
      const cx = (gd.x0 + gd.x1) / 2;
      gd.panels.forEach((name, i) => {
        const n = node(name);
        if (!n) return;
        const extras = Object.entries(gd.extras).filter(([, k]) => k === i).map(([e]) => this.scene.getObjectByName(e)).filter(Boolean);
        const pv = this.pivotFor(name, toThree(cx, gd.trackY, gd.z0 + i * gd.panelH), [n, ...extras]);
        g.panels.push({ i, pivot: pv, nodes: [n, ...extras] });
      });
      if (g.panels.length) {
        g.nodes = g.panels.flatMap((p) => p.nodes);
        g.solid = addDynamicSolid([...g.solidBox, 'door:garage']);
        g.prompts = [gd.prompt, gd.promptInside];
        this.garage = g;
      }
    }
    this.items = [...this.doors, ...this.sliders, ...(this.garage ? [this.garage] : [])];
    for (const it of this.items) this.apply(it);

    // Attach toggle interactives (lamps, lights, TV, etc.)
    this.attachToggles();

    return this.items.length;
  }

  // Attach toggle-type interactives for lights, lamps, TV, etc.
  attachToggles() {
    for (const def of FEATURE_INTERACTIVES) {
      const toggle = new Toggle(def);
      const targets = findToggleTargets(this.scene, def);

      // Only add if we found something to control
      if (targets.nodes.length > 0 || targets.materials.length > 0) {
        toggle.nodes = targets.nodes;
        toggle.materials = targets.materials;
        toggle.apply(); // Set initial state
        this.toggles.push(toggle);
        this.items.push(toggle);
      }
    }
    return this.toggles.length;
  }

  apply(it) {
    if (it.kind === 'door') {
      it.pivot.rotation.y = it.angle;
      it.solid.off = it.solidOff;
    } else if (it.kind === 'slider') {
      it.pivot.position.x = it.pivot.userData.home.x + it.offset;
      const r = it.rect;
      for (let k = 0; k < 4; k++) it.solid[k] = r[k];
    } else if (it.kind === 'garage') {
      const cx = (it.def.x0 + it.def.x1) / 2;
      for (const p of it.panels) {
        const q = it.panel(p.i);
        p.pivot.position.set(cx, q.z, -q.y);
        p.pivot.rotation.x = -q.phi;     // tilt the panel's up (plan +z) toward plan +y, three -z
      }
      it.solid[4] = it.bottomZ;
    } else if (it.kind === 'toggle') {
      it.apply();
    }
  }

  nearest(px, py, pz, fx, fy) {
    let best = null;
    for (const it of this.items) {
      const reach = it.reach || REACH;
      for (const [qx, qy, qz] of it.prompts) {
        if (Math.abs(pz - qz) > 1.2) continue;
        const dx = qx - px, dy = qy - py;
        const dist = Math.hypot(dx, dy);
        if (dist > reach) continue;
        const facing = dist < 0.9 ? 1 : (dx * fx + dy * fy) / dist;
        if (facing < 0.25) continue;
        const score = dist - facing * 0.4;
        if (!best || score < best.score) best = { item: it, score };
      }
    }
    return best?.item ?? null;
  }

  soundPos(it) { const [x, y, z] = it.prompts[0]; return { x, y, z: z + 1 }; }

  start(it) {
    const wasMoving = it.moving;
    it.toggle();
    it.seconds = this.reducedMotion?.matches ? 0.05 : SECONDS[it.kind];
    const pos = this.soundPos(it);
    if (it.kind === 'door') {
      if (it.wantsOpen) this.audio?.play('door_open', { gain: 0.5, pos });
      else it.closeSoundIn = wasMoving ? 0.15 : it.seconds * 0.55;
    } else if (it.kind === 'slider') this.audio?.play('slide', { gain: 0.4, pos });
    else if (it.kind === 'garage') this.audio?.play('garage', { gain: 0.45, pos });
    // Toggle interactions (lights, etc.) play a soft click sound
    else if (it.kind === 'toggle') this.audio?.play('click', { gain: 0.3, pos });
  }

  // Toggles the targeted item. Returns true when there was one to act on (so the key press is consumed).
  activate(it = this.target) {
    if (!it || !this.canInteract()) return false;
    // closing onto someone is refused; so is a hinged door swinging open into them (toggles don't have this check)
    if (it.kind !== 'toggle' && (it.kind === 'door' || it.wantsOpen) && it.sweepBlocked(this.walker.x, this.walker.y, BODY.radius)) {
      this.say(`Step back: you are in the way of the ${NOUN[it.kind]}`);
      return true;
    }
    this.start(it);
    return true;
  }

  // Guided walks (route.js) plan through closed doors: open any item whose closed footprint the walk crosses within that
  // item's lead time (points: [{t, x, y, footZ}] ahead of the camera, the first one now). Toggles are skipped.
  openAhead(points) {
    let opened = 0;
    const t0 = points[0]?.t ?? 0;
    for (const it of this.items) {
      if (it.kind === 'toggle') continue; // Don't auto-toggle lights during guided walks
      if (it.wantsOpen) continue;
      const lead = LEAD[it.kind];
      if (!lead) continue; // Skip items without lead time
      const [x0, y0, x1, y1] = it.footprint, pad = 0.3, qz = it.prompts[0][2];
      const near = points.filter((p) => p.t - t0 <= lead);
      if (!near.some((p) => Math.abs((p.footZ ?? qz) - qz) < 1.2 && p.x > x0 - pad && p.x < x1 + pad && p.y > y0 - pad && p.y < y1 + pad)) continue;
      this.start(it);
      opened++;
    }
    return opened;
  }

  clickAt(cx, cy) {
    // Throttle raycasts to prevent redundant queries from rapid double-clicks
    const now = performance.now();
    if (now - this.lastClickRaycast < RAYCAST_THROTTLE_MS) return;
    this.lastClickRaycast = now;

    const r = this.canvas.getBoundingClientRect();
    // Use pooled Vector2 instead of creating new each click
    const ndc = getVec2();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    releaseVec2(ndc);
    
    this.ray.far = RAY_REACH;
    const meshes = this.items.flatMap((d) => d.nodes);
    const hit = this.ray.intersectObjects(meshes, true)[0];
    if (!hit) return;
    const it = this.items.find((d) => d.nodes.some((n) => n === hit.object || n.getObjectById(hit.object.id)));
    if (it) this.activate(it);
  }

  say(text) {
    this.message = text;
    this.messageT = 1.8;
  }

  update(dt, pose) {
    let animating = false;
    for (const it of this.items) {
      if (it.moving) {
        // the garage door's safety stop: someone under a closing door sends it back up
        if (it.kind === 'garage' && !it.wantsOpen && it.sweepBlocked(this.walker.x, this.walker.y, BODY.radius)) {
          it.toggle();
          this.say('The garage door stopped: you are under it');
        }
        it.step(dt, it.seconds ?? SECONDS[it.kind]);
        this.apply(it);
        animating = true;
      }
      if (it.closeSoundIn !== undefined) {
        it.closeSoundIn -= dt;
        if (it.closeSoundIn <= 0) {
          it.closeSoundIn = undefined;
          if (!it.wantsOpen) this.audio?.play('door_close', { gain: 0.5, pos: this.soundPos(it) });
        }
      }
    }
    // Cache nearest() result per frame - only recompute if pose changed
    const poseKey = `${pose.x.toFixed(3)},${pose.y.toFixed(3)},${pose.z.toFixed(3)},${pose.fx.toFixed(3)},${pose.fy.toFixed(3)}`;
    if (this.cachedNearestPose !== poseKey) {
      this.cachedNearest = this.canInteract() ? this.nearest(pose.x, pose.y, pose.z, pose.fx, pose.fy) : null;
      this.cachedNearestPose = poseKey;
    }
    this.target = this.cachedNearest;
    this.messageT = Math.max(0, this.messageT - dt);
    if (!this.promptEl) return animating;
    const show = this.canInteract() && (this.target || this.messageT > 0);
    // the page is touched only when something changes: this runs every frame
    // For toggles, use the full label; for doors/sliders, use "verb the noun"
    let text = null;
    if (show) {
      if (this.messageT > 0) {
        text = this.message;
      } else if (this.target.kind === 'toggle') {
        text = this.target.label;
      } else {
        text = `${this.target.verb} the ${NOUN[this.target.kind]}`;
      }
    }
    const state = this.messageT > 0 ? 'blocked' : 'ready';
    const key = `${text}|${state}`;
    if (key !== this.shown) {
      this.shown = key;
      this.promptEl.hidden = !show;
      if (show) { this.labelEl.textContent = text; this.promptEl.dataset.state = state; }
    }
    return animating;
  }
}
