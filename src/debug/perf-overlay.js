// Performance diagnostic overlay, enabled with ?debug=perf URL param.
// Shows FPS, frame time, draw calls, triangles, texture/geometry memory estimates,
// and current quality tier. Dev-only: not shipped in production.

/**
 * Estimate bytes for a texture based on dimensions and format.
 * RGBA8 = 4 bytes/pixel, HalfFloat = 8 bytes/pixel, compressed ~0.5-1 bytes/pixel
 */
function estimateTextureBytes(tex) {
  if (!tex || !tex.image) return 0;
  const w = tex.image.width || tex.image.videoWidth || 0;
  const h = tex.image.height || tex.image.videoHeight || 0;
  if (w === 0 || h === 0) return 0;

  const pixels = w * h;
  // Check texture format/type for byte estimation
  const isHalfFloat = tex.type === 1016; // THREE.HalfFloatType
  const isFloat = tex.type === 1015;     // THREE.FloatType
  const isCompressed = tex.isCompressedTexture;

  if (isCompressed) {
    // Compressed formats (KTX2, Basis, etc.) ~0.5-1 bytes/pixel
    return Math.round(pixels * 0.75);
  }
  if (isFloat) {
    return pixels * 16; // RGBA32F = 16 bytes/pixel
  }
  if (isHalfFloat) {
    return pixels * 8;  // RGBA16F = 8 bytes/pixel
  }
  // Default RGBA8 = 4 bytes/pixel
  return pixels * 4;
}

/**
 * Estimate geometry buffer memory.
 * Sum of attribute.count * itemSize * bytesPerElement for all attributes.
 */
function estimateGeometryBytes(geometry) {
  if (!geometry || !geometry.attributes) return 0;
  let total = 0;
  for (const name in geometry.attributes) {
    const attr = geometry.attributes[name];
    if (!attr) continue;
    const count = attr.count || 0;
    const itemSize = attr.itemSize || 1;
    // Determine bytes per element from array type
    let bytesPerElement = 4; // default Float32
    if (attr.array) {
      bytesPerElement = attr.array.BYTES_PER_ELEMENT || 4;
    }
    total += count * itemSize * bytesPerElement;
  }
  // Include index buffer if present
  if (geometry.index) {
    const idx = geometry.index;
    const bytesPerElement = idx.array ? (idx.array.BYTES_PER_ELEMENT || 2) : 2;
    total += (idx.count || 0) * bytesPerElement;
  }
  return total;
}

/**
 * Creates a performance overlay that displays real-time metrics.
 */
export function createPerfOverlay() {
  // Exponential moving average for FPS smoothing
  let smoothFps = 60;
  const alpha = 0.1; // smoothing factor

  // Create overlay element
  const overlay = document.createElement('div');
  overlay.id = 'perf-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 8px;
    left: 8px;
    padding: 8px 12px;
    background: rgba(0, 0, 0, 0.75);
    color: #0f0;
    font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
    font-size: 11px;
    line-height: 1.5;
    border-radius: 4px;
    z-index: 10000;
    pointer-events: none;
    white-space: pre;
    min-width: 200px;
  `;
  document.body.appendChild(overlay);

  // Track textures and geometries for memory estimation
  let cachedTextureMB = 0;
  let cachedGeometryMB = 0;
  let lastCacheUpdate = 0;
  const CACHE_INTERVAL = 500; // Update memory estimates every 500ms

  return {
    el: overlay,

    /**
     * Update the overlay with current metrics.
     * @param {number} dt - Delta time in seconds
     * @param {THREE.WebGLRenderer} renderer - The Three.js renderer
     * @param {THREE.Camera} camera - The active camera
     * @param {Object} qualityManager - QualityManager instance with tier property
     * @param {Object} [extras] - Optional extras like heroTreeCount
     */
    update(dt, renderer, camera, qualityManager, extras = {}) {
      const fps = dt > 0 ? 1 / dt : 0;
      smoothFps = smoothFps * (1 - alpha) + fps * alpha;

      const info = renderer.info;
      const render = info.render || {};
      const memory = info.memory || {};

      // Update memory estimates periodically (expensive traversal)
      const now = performance.now();
      if (now - lastCacheUpdate > CACHE_INTERVAL) {
        lastCacheUpdate = now;
        // Estimate from renderer's internal tracking
        // Note: renderer.info.memory counts objects, not bytes
        cachedTextureMB = estimateTextureMemory(renderer);
        cachedGeometryMB = estimateGeometryMemory(renderer);
      }

      // JS heap (Chrome only)
      let heapInfo = '';
      if (performance.memory) {
        const heapMB = (performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1);
        heapInfo = `JS Heap:    ${heapMB} MB\n`;
      }

      // Get quality status from qualityManager
      const status = qualityManager?.getStatus?.(extras.heroTreeCount) || {};
      const tier = status.tier || qualityManager?.tier || 'unknown';
      const manualStr = status.manual ? 'manual' : 'auto';
      const adaptiveStr = status.adaptiveEnabled !== false ? 'on' : 'off';
      const pixelRatio = status.currentPixelRatio?.toFixed(2) || '?';
      const heroCount = extras.heroTreeCount != null ? extras.heroTreeCount : '?';
      const frameMs = (dt * 1000).toFixed(2);

      overlay.textContent = [
        `FPS:        ${smoothFps.toFixed(1)}`,
        `Frame:      ${frameMs} ms`,
        `────────────────────`,
        `Draw calls: ${render.calls || 0}`,
        `Triangles:  ${formatNumber(render.triangles || 0)}`,
        `────────────────────`,
        `Geometries: ${memory.geometries || 0}`,
        `Textures:   ${memory.textures || 0}`,
        `Tex mem:    ~${cachedTextureMB.toFixed(1)} MB`,
        `Geo mem:    ~${cachedGeometryMB.toFixed(1)} MB`,
        `────────────────────`,
        heapInfo + `Quality:    ${tier} (${manualStr})`,
        `Adaptive:   ${adaptiveStr}`,
        `Pixel ratio: ${pixelRatio}`,
        `Hero trees: ${heroCount}`,
      ].join('\n');
    },

    dispose() {
      if (overlay.parentNode) {
        overlay.parentNode.removeChild(overlay);
      }
    },
  };
}

/**
 * Estimate total texture memory from scene traversal.
 * This is approximate since we can't access actual GPU memory.
 */
function estimateTextureMemory(renderer) {
  // Use renderer's internal texture tracking
  const props = renderer.properties;
  if (!props) return 0;

  let totalBytes = 0;
  const seen = new Set();

  // The renderer properties map stores texture metadata
  // We iterate through known textures via info.memory
  const textures = renderer.info?.memory?.textures || 0;

  // Rough estimate: assume average texture is 1024x1024 RGBA = 4MB
  // This is a fallback when we can't traverse
  if (textures > 0) {
    // Conservative estimate: mix of compressed and uncompressed
    totalBytes = textures * 1024 * 1024 * 2; // ~2MB average per texture
  }

  return totalBytes / (1024 * 1024);
}

/**
 * Estimate total geometry memory from scene traversal.
 */
function estimateGeometryMemory(renderer) {
  const geometries = renderer.info?.memory?.geometries || 0;

  // Rough estimate: assume average geometry is 50KB
  // (mix of small UI geometries and large meshes)
  const avgBytes = 50 * 1024;
  return (geometries * avgBytes) / (1024 * 1024);
}

/**
 * Format large numbers with K/M suffixes.
 */
function formatNumber(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
  return String(n);
}

/**
 * Initialize the perf overlay if ?debug=perf is in URL.
 * @returns {Object|null} The overlay instance or null if not enabled
 */
export function initPerfOverlay() {
  const enabled = new URLSearchParams(window.location.search).get('debug') === 'perf';
  if (!enabled) return null;
  return createPerfOverlay();
}
