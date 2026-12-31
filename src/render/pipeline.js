// Render pipeline with quality tiers.
//
//   low    renderer.render straight to the canvas (hardware MSAA from the context). No post-processing.
//   medium scene -> HDR target -> GTAO (runtime ambient occlusion at aoPixelRatio=0.5) -> OutputPass (tone mapping + sRGB)
//          No bloom or SMAA - only GTAO is enabled to reduce GPU load.
//   high   medium + restrained bloom (only HDR values above the threshold, i.e. lamps and sun glints) + SMAA
//
// Tone mapping stays on renderer.toneMapping (ACES) so every tier looks the same: on the low tier the renderer applies it
// when it draws to the canvas, on the others OutputPass applies it once at the end (render targets are never tone mapped by
// three.js, so nothing is mapped twice). The composer is created lazily, so the low tier never pays for it.
//
// The tier comes from ?quality=low|medium|high, otherwise from the device: a software renderer (SwiftShader, llvmpipe) or a
// touch-first phone gets low, a desktop with a real GPU gets high. This is a heuristic; it is reported in info().
import * as THREE from 'three';

export const TIERS = ['low', 'medium', 'high'];

export function detectTier(renderer, search = (typeof location !== 'undefined' ? location.search : '')) {
  const forced = new URLSearchParams(search).get('quality');
  if (TIERS.includes(forced)) return { tier: forced, why: 'url' };
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return { tier: 'low', why: `software renderer (${gpu})` };
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  if (coarse) return { tier: 'medium', why: 'touch-first device' };
  const mem = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;
  if (mem !== undefined && mem < 4) return { tier: 'medium', why: `deviceMemory ${mem}` };
  return { tier: 'high', why: 'desktop GPU' };
}

export class RenderPipeline {
  constructor(renderer, scene, camera, tier = 'low') {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.tier = null; // Start with null to ensure setTier always applies the initial tier
    this.composer = null;
    this.passes = {};
    this.size = new THREE.Vector2();
    this.aoCam = new THREE.PerspectiveCamera();
    this.stats = { builds: 0, disposes: 0 };
    // Post-processing pass enable flags (controlled by setTier)
    this.aoEnabled = false;
    this.bloomEnabled = false;
    this.smaaEnabled = false;
    this.params = {
      // radius in metres: contact darkening in corners and under furniture, not a room-wide dirt layer
      gtao: { radius: 0.35, distanceExponent: 2, thickness: 0.3, scale: 0.7, samples: 16 },
      gtaoBlend: 0.8,
      // aoPixelRatio: AO computed at reduced resolution for medium tier (0.5), full resolution for high (1.0)
      aoPixelRatio: 0, // initialized to 0, updated by setTier based on tier
      bloom: { strength: 0.12, radius: 0.25, threshold: 6.0 },
      bloomClamp: 9.0,
      aoFar: 60,
    };
    this.setTier(tier);
  }

  get active() { return this.tier !== 'low'; }

  setTier(tier) {
    if (!TIERS.includes(tier)) throw new Error(`unknown quality tier ${tier}`);
    if (tier === this.tier && (tier === 'low' || this.composer)) return;
    this.tier = tier;
    // Update pass enable flags based on tier
    this._updatePassFlags(tier);
    this.disposeComposer();
    if (tier !== 'low') this.build();
  }

  /**
   * Update post-processing pass enable flags based on tier.
   * Low:    no post-processing (composer is null)
   * Medium: GTAO only at aoPixelRatio=0.5 (no bloom, no SMAA)
   * High:   GTAO + bloom + SMAA at full resolution
   */
  _updatePassFlags(tier) {
    switch (tier) {
      case 'low':
        this.aoEnabled = false;
        this.bloomEnabled = false;
        this.smaaEnabled = false;
        this.params.aoPixelRatio = 0;
        break;
      case 'medium':
        this.aoEnabled = true;
        this.bloomEnabled = false;
        this.smaaEnabled = false;
        this.params.aoPixelRatio = 0.5;  // compute AO at half resolution
        break;
      case 'high':
        this.aoEnabled = true;
        this.bloomEnabled = true;
        this.smaaEnabled = true;
        this.params.aoPixelRatio = 1;
        break;
    }
  }

  async build() {
    const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'),
      import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/GTAOPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
    ]);
    if (this.tier === 'low') return; // tier changed while the modules loaded
    this.renderer.getSize(this.size);
    const pr = this.renderer.getPixelRatio();
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(pr);
    composer.setSize(this.size.x, this.size.y);
    const render = new RenderPass(this.scene, this.camera);
    composer.addPass(render);
    this.passes = { render };

    // GTAO pass: added for medium and high tiers
    if (this.aoEnabled) {
      const gtao = new GTAOPass(this.scene, this.camera, this.size.x * pr, this.size.y * pr);
      gtao.updateGtaoMaterial(this.params.gtao);
      gtao.blendIntensity = this.params.gtaoBlend;
      // AO is soft, low-frequency shading: on dense screens compute it (and its scene depth/normal pass) at CSS resolution,
      // which is what a 1x screen gets, and let the blend scale it up. The colour passes keep the full pixel ratio. The cap
      // lives in setSize so window resizes and pixel ratio changes cannot undo it.
      // The denoiser's radius is in pixels of its own target, so it shrinks with it to cover the same area of the screen.
      const sizeAo = gtao.setSize.bind(gtao);
      const denoiseRadius = gtao.pdMaterial.uniforms.radius.value;
      gtao.setSize = (w, h) => {
        const k = Math.min(1, this.params.aoPixelRatio / this.renderer.getPixelRatio());
        sizeAo(Math.round(w * k), Math.round(h * k));
        gtao.pdMaterial.uniforms.radius.value = denoiseRadius * k;
      };
      composer.addPass(gtao);
      this.passes.gtao = gtao;
    }

    // Bloom and SMAA passes: added for high tier only
    if (this.bloomEnabled || this.smaaEnabled) {
      const [{ UnrealBloomPass }, { SMAAPass }] = await Promise.all([
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/SMAAPass.js'),
      ]);
      this.SMAAPass = SMAAPass;
      if (this.tier !== 'high') { composer.dispose(); return; }

      if (this.bloomEnabled) {
        const b = this.params.bloom;
        const bloom = new UnrealBloomPass(new THREE.Vector2(this.size.x, this.size.y), b.strength, b.radius, b.threshold);
        // The sun disc in the HDR sky is thousands of times brighter than a lamp; unclamped it would bloom across the frame.
        // Clamp what enters the bloom to BLOOM_CLAMP so only lamps and glints glow and the sun gets a modest halo.
        const hp = bloom.materialHighPassFilter;
        hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', `vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = min(texel.rgb, vec3(${this.params.bloomClamp.toFixed(1)}));`);
        hp.needsUpdate = true;
        composer.addPass(bloom);
        this.passes.bloom = bloom;
      }
    }

    const out = new OutputPass();
    composer.addPass(out);
    this.passes.output = out;

    // SMAA pass: added after output for high tier
    if (this.smaaEnabled && this.SMAAPass) {
      const smaa = new this.SMAAPass(this.size.x * pr, this.size.y * pr);
      // SMAA's edge and weight buffers hold 0..1 values of an LDR image; the reference implementation uses 8 bits, three
      // allocates half floats (twice the memory).
      for (const rt of [smaa._edgesRT, smaa._weightsRT]) if (rt) rt.texture.type = THREE.UnsignedByteType;
      composer.addPass(smaa);
      this.passes.smaa = smaa;
    }

    this.composer = composer;
    this.stats.builds++;
  }

  /**
   * Dispose an individual pass by name and remove it from the composer.
   * @param {string} name - Pass name ('gtao', 'bloom', 'smaa', 'output', 'render')
   */
  disposePass(name) {
    const pass = this.passes[name];
    if (!pass) return;
    pass.dispose?.();
    if (this.composer) {
      const idx = this.composer.passes.indexOf(pass);
      if (idx >= 0) this.composer.passes.splice(idx, 1);
    }
    delete this.passes[name];
  }

  /**
   * Rebuild the composer if the current state doesn't match what should be built.
   * Used after setTier to handle runtime tier changes.
   */
  rebuildIfNeeded() {
    if (this.tier === 'low') {
      this.disposeComposer();
      return;
    }
    // Check if current passes match what the tier expects
    const hasGtao = Boolean(this.passes.gtao);
    const hasBloom = Boolean(this.passes.bloom);
    const hasSmaa = Boolean(this.passes.smaa);
    const needsRebuild = hasGtao !== this.aoEnabled ||
                         hasBloom !== this.bloomEnabled ||
                         hasSmaa !== this.smaaEnabled;
    if (needsRebuild) {
      this.disposeComposer();
      this.build();
    }
  }

  // Resolves once the composer for the current tier exists (tests and captures wait on this).
  async ready() {
    for (let i = 0; i < 400 && this.tier !== 'low' && !this.composer; i++) await new Promise((r) => setTimeout(r, 25));
    return this.tier === 'low' || Boolean(this.composer);
  }

  // Builds the shader programs `object` needs, for the target the current tier draws the scene into (the programs for
  // a render target differ from those for the canvas: no tone mapping, linear output). object is compiled with the
  // lights, fog and environment of the app's scene.
  compile(object, camera = this.camera) {
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer ? this.composer.readBuffer : null);
    const done = this.renderer.compileAsync(object, camera, this.scene);
    this.renderer.setRenderTarget(previous);
    return done;
  }

  setSize(w, h) {
    if (this.composer) this.composer.setSize(w, h);
    this.size.set(w, h);
  }

  // Draws scene from cam (default: the walk camera) to the canvas. Falls back to a plain render while the composer builds.
  render(cam = this.camera) {
    if (!this.composer) { this.renderer.render(this.scene, cam); return; }
    const { render, gtao } = this.passes;
    render.camera = cam;
    // AO only matters near the viewer. A 2500 m far plane wrecks depth precision (grey smears on flat worktops), so the AO
    // pass sees a copy of the camera with a short far plane; the colour pass keeps the real one.
    if (gtao) {
      const ao = this.aoCam;
      ao.copy(cam, false);
      ao.far = this.params.aoFar;
      ao.updateProjectionMatrix();
      ao.updateMatrixWorld(true);
      gtao.camera = ao;
    }
    this.composer.render();
  }

  disposeComposer() {
    if (!this.composer) return;
    for (const p of Object.values(this.passes)) p.dispose?.();
    this.composer.dispose();
    this.composer = null;
    this.passes = {};
    this.stats.disposes++;
  }

  dispose() { this.tier = 'low'; this.disposeComposer(); }

  info() {
    return {
      tier: this.tier,
      composer: Boolean(this.composer),
      passes: Object.keys(this.passes),
      aoEnabled: this.aoEnabled,
      bloomEnabled: this.bloomEnabled,
      smaaEnabled: this.smaaEnabled,
      aoPixelRatio: this.params.aoPixelRatio,
      ...this.stats
    };
  }
}
