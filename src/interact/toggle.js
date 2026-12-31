/**
 * Toggle interaction handler for on/off objects (lamps, lights, TV, etc.)
 *
 * Similar pattern to Door and Slider: one number t (0 off .. 1 on) moves toward target.
 * Pressing again mid-transition reverses from where it is.
 */

const smooth = (x) => x * x * (3 - 2 * x);

export class Toggle {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.kind = 'toggle';
    this.t = def.startsOn ? 1 : 0;
    this.target = this.t;
    this.seconds = 0.4; // Faster than doors
    this.nodes = [];
    this.materials = [];
    this.prompts = [[...def.prompt]]; // Array for consistency with door/slider
    this.reach = def.reach || 2.0;
  }

  get open() { return smooth(this.t); }
  get moving() { return this.t !== this.target; }
  get wantsOn() { return this.target > 0.5; }
  get isOn() { return this.t > 0.5; }

  // Verb for the prompt
  get verb() {
    const labels = this.def.promptLabel;
    if (labels) {
      return this.wantsOn ? labels.on.replace(/^Turn /, '') : labels.off.replace(/^Turn /, '');
    }
    return this.wantsOn ? 'Turn off' : 'Turn on';
  }

  // Full label for the prompt
  get label() {
    const labels = this.def.promptLabel;
    if (labels) {
      return this.wantsOn ? labels.on : labels.off;
    }
    return this.wantsOn ? 'Turn off' : 'Turn on';
  }

  toggle() {
    this.target = this.wantsOn ? 0 : 1;
  }

  step(dt, seconds = this.seconds) {
    const dist = dt / Math.max(0.001, seconds);
    if (this.t < this.target) this.t = Math.min(this.target, this.t + dist);
    else if (this.t > this.target) this.t = Math.max(this.target, this.t - dist);
  }

  // Current value based on animation progress
  get value() {
    const { onValue, offValue } = this.def;
    return offValue + (onValue - offValue) * this.open;
  }

  // Apply current state to materials/nodes
  apply() {
    const val = this.value;
    const prop = this.def.property || 'emissiveIntensity';

    for (const mat of this.materials) {
      if (mat[prop] !== undefined) {
        mat[prop] = val;
        mat.needsUpdate = true;
      }
    }

    // For nodes that might have visibility toggle
    if (prop === 'visible') {
      for (const node of this.nodes) {
        node.visible = val > 0.5;
      }
    }
  }

  // Toggles don't block movement (unlike doors)
  sweepBlocked() {
    return false;
  }

  // Footprint for route planning (not used for toggles, but needed for interface)
  get footprint() {
    const [x, y] = this.prompts[0];
    return [x - 0.5, y - 0.5, x + 0.5, y + 0.5];
  }
}

/**
 * Find toggle targets in the scene.
 * Returns { nodes: Object3D[], materials: Material[] }
 */
export function findToggleTargets(scene, def) {
  const result = { nodes: [], materials: [] };
  const materialSet = new Set();

  scene.traverse((obj) => {
    // Check node names
    if (def.nodes && def.nodes.length > 0) {
      for (const nodeName of def.nodes) {
        if (obj.name === nodeName || obj.name?.includes(nodeName)) {
          result.nodes.push(obj);
          break;
        }
      }
    }

    // Check materials
    if (obj.isMesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || materialSet.has(mat.uuid)) continue;

        // Check material name patterns
        if (def.materials && def.materials.length > 0) {
          for (const pattern of def.materials) {
            if (mat.name === pattern || mat.name?.includes(pattern)) {
              materialSet.add(mat.uuid);
              result.materials.push(mat);
              break;
            }
          }
        }
      }
    }
  });

  return result;
}
