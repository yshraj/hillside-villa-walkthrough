// QualityManager: Centralized adaptive quality settings for low-end hardware optimization.
// Manages hardware profiles (low/medium/high) with settings for pixel ratio, shadows, and post-processing.
// Includes dynamic resolution scaling with hysteresis-based quality adjustment.

export const QUALITY_TIERS = ['low', 'medium', 'high'];

/**
 * Quality settings per tier.
 * Low:    pixelRatio cap 1.0, no shadows, no post-processing, 30 FPS target
 * Medium: pixelRatio cap 1.5, shadowMapSize 2048, GTAO only at reduced AO pixel ratio, 45 FPS target
 * High:   pixelRatio cap 2.0, shadowMapSize 4096, full GTAO + bloom + SMAA, 60 FPS target
 */
const TIER_SETTINGS = {
  low: {
    pixelRatioCap: 1.0,
    shadowMapSize: 0,       // shadows disabled
    shadowsEnabled: false,
    postProcessing: {
      gtao: false,
      bloom: false,
      smaa: false,
    },
    aoPixelRatio: 0,
    targetFrameTime: 33,    // 30 FPS target
  },
  medium: {
    pixelRatioCap: 1.5,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    postProcessing: {
      gtao: true,
      bloom: false,
      smaa: false,
    },
    aoPixelRatio: 0.5,
    targetFrameTime: 22,    // ~45 FPS target
  },
  high: {
    pixelRatioCap: 2.0,
    shadowMapSize: 4096,
    shadowsEnabled: true,
    postProcessing: {
      gtao: true,
      bloom: true,
      smaa: true,
    },
    aoPixelRatio: 1.0,
    targetFrameTime: 16.7,  // 60 FPS target
  },
};

// Adaptive resolution constants
const MIN_PIXEL_RATIO = 0.5;
const PIXEL_RATIO_STEP = 0.25;
const FRAME_HISTORY_SIZE = 30;
const DOWNGRADE_THRESHOLD_MULTIPLIER = 1.2;  // Downgrade when p95 > target * 1.2
const UPGRADE_THRESHOLD_MULTIPLIER = 0.7;    // Upgrade when p95 < target * 0.7
const DOWNGRADE_SUSTAIN_MS = 2000;           // 2 seconds of sustained high frame times
const UPGRADE_SUSTAIN_MS = 5000;             // 5 seconds of sustained good performance
const DOWNGRADE_COOLDOWN_MS = 3000;          // 3 second cooldown after downgrade
const UPGRADE_COOLDOWN_MS = 5000;            // 5 second cooldown after upgrade

/**
 * Detect hardware capabilities and return an appropriate tier.
 * Uses navigator.deviceMemory, touch detection, and GPU renderer info.
 */
export function detectHardware(gl = null) {
  // Check URL override first
  const urlTier = new URLSearchParams(
    typeof location !== 'undefined' ? location.search : ''
  ).get('quality');
  if (QUALITY_TIERS.includes(urlTier)) {
    return { tier: urlTier, reason: 'url', autoDetected: false };
  }

  // Check for software renderer via WebGL debug info
  if (gl) {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) {
        return { tier: 'low', reason: `software renderer (${gpu})`, autoDetected: true };
      }
    }
  }

  // Touch-first device (likely mobile/tablet)
  const isTouch = typeof matchMedia !== 'undefined' &&
    matchMedia('(pointer: coarse)').matches;
  if (isTouch) {
    return { tier: 'medium', reason: 'touch-first device', autoDetected: true };
  }

  // Check device memory (Chrome/Edge only)
  const mem = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;
  if (mem !== undefined) {
    if (mem <= 2) {
      return { tier: 'low', reason: `deviceMemory ${mem}GB`, autoDetected: true };
    }
    if (mem <= 4) {
      return { tier: 'medium', reason: `deviceMemory ${mem}GB`, autoDetected: true };
    }
  }

  // Default to high for desktop with real GPU
  return { tier: 'high', reason: 'desktop GPU', autoDetected: true };
}

/**
 * QualityManager class for centralized quality control.
 * Manages tier-based settings and provides a single source of truth for rendering quality.
 * Includes adaptive resolution scaling with hysteresis to prevent oscillation.
 */
export class QualityManager {
  constructor(initialTier = 'high') {
    this._tier = 'high';
    this._manualOverride = false;
    this._autoDetected = false;
    this._detectionReason = '';

    // Current quality settings (populated by setTier)
    this.pixelRatioCap = 2.0;
    this.shadowMapSize = 4096;
    this.shadowsEnabled = true;
    this.postProcessing = {
      gtao: true,
      bloom: true,
      smaa: true,
    };
    this.aoPixelRatio = 1.0;
    this.targetFrameTime = 16.7;

    // Adaptive resolution properties
    this._currentPixelRatio = 2.0;  // Will be set to tier's cap
    this._frameTimeHistory = [];
    this._downgradeStartTime = null;  // When we first saw sustained high frame times
    this._upgradeStartTime = null;    // When we first saw sustained good performance
    this._lastDowngradeTime = -Infinity;  // For cooldown tracking (no initial cooldown)
    this._lastUpgradeTime = -Infinity;    // For cooldown tracking (no initial cooldown)
    this._adaptiveEnabled = true;     // Can be disabled via ?adaptive=0

    // Callbacks for when tier changes
    this._listeners = [];

    // Apply initial tier
    this.setTier(initialTier, false);
  }

  /**
   * Current quality tier: 'low', 'medium', or 'high'
   */
  get tier() {
    return this._tier;
  }

  /**
   * Whether the tier was auto-detected (vs manually set)
   */
  get autoDetected() {
    return this._autoDetected;
  }

  /**
   * Whether a manual override is active (prevents auto-detection changes)
   */
  get manualOverride() {
    return this._manualOverride;
  }

  /**
   * Reason for current tier selection
   */
  get detectionReason() {
    return this._detectionReason;
  }

  /**
   * Detect hardware and set tier automatically.
   * @param {WebGLRenderingContext} [gl] - Optional WebGL context for GPU detection
   * @returns {Object} Detection result with tier and reason
   */
  detectAndApply(gl = null) {
    const result = detectHardware(gl);
    this._detectionReason = result.reason;
    this._autoDetected = result.autoDetected;

    // Don't change tier if manual override is active (unless it's from URL)
    if (this._manualOverride && result.autoDetected) {
      return { tier: this._tier, reason: 'manual override active', changed: false };
    }

    const changed = this._tier !== result.tier;
    if (changed) {
      this.setTier(result.tier, !result.autoDetected);
    }

    return { tier: result.tier, reason: result.reason, changed };
  }

  /**
   * Set the quality tier and update all settings.
   * @param {string} tier - 'low', 'medium', or 'high'
   * @param {boolean} [manual=false] - If true, marks this as a manual override
   */
  setTier(tier, manual = false) {
    if (!QUALITY_TIERS.includes(tier)) {
      throw new Error(`Invalid quality tier: ${tier}. Must be one of: ${QUALITY_TIERS.join(', ')}`);
    }

    const settings = TIER_SETTINGS[tier];
    const prevTier = this._tier;

    this._tier = tier;
    this._manualOverride = manual;

    // Update all settings from tier definition
    this.pixelRatioCap = settings.pixelRatioCap;
    this.shadowMapSize = settings.shadowMapSize;
    this.shadowsEnabled = settings.shadowsEnabled;
    this.postProcessing = { ...settings.postProcessing };
    this.aoPixelRatio = settings.aoPixelRatio;
    this.targetFrameTime = settings.targetFrameTime;

    // Reset adaptive resolution to tier's starting pixel ratio
    this._currentPixelRatio = settings.pixelRatioCap;
    this._frameTimeHistory = [];
    this._downgradeStartTime = null;
    this._upgradeStartTime = null;

    // Notify listeners if tier changed
    if (prevTier !== tier) {
      for (const listener of this._listeners) {
        try {
          listener(tier, prevTier);
        } catch (e) {
          console.warn('QualityManager listener error:', e);
        }
      }
    }
  }

  /**
   * Register a callback for tier changes.
   * @param {Function} fn - Callback receiving (newTier, prevTier)
   * @returns {Function} Unsubscribe function
   */
  onTierChange(fn) {
    this._listeners.push(fn);
    return () => {
      const idx = this._listeners.indexOf(fn);
      if (idx >= 0) this._listeners.splice(idx, 1);
    };
  }

  /**
   * Enable or disable adaptive resolution scaling.
   * @param {boolean} enabled
   */
  setAdaptiveEnabled(enabled) {
    this._adaptiveEnabled = enabled;
    if (!enabled) {
      // Reset to tier's starting pixel ratio when disabled
      this._currentPixelRatio = this.pixelRatioCap;
      this._frameTimeHistory = [];
      this._downgradeStartTime = null;
      this._upgradeStartTime = null;
    }
  }

  /**
   * Whether adaptive resolution scaling is enabled.
   */
  get adaptiveEnabled() {
    return this._adaptiveEnabled;
  }

  /**
   * Get the current adaptive pixel ratio (may be lower than tier cap under load).
   */
  get currentPixelRatio() {
    return this._currentPixelRatio;
  }

  /**
   * Calculate the p95 (95th percentile) of frame times from recent history.
   * @returns {number} The p95 frame time in ms, or 0 if not enough samples
   */
  _calculateP95() {
    if (this._frameTimeHistory.length < 10) return 0;
    const sorted = [...this._frameTimeHistory].sort((a, b) => a - b);
    const idx = Math.floor(sorted.length * 0.95);
    return sorted[Math.min(idx, sorted.length - 1)];
  }

  /**
   * Record a frame time sample and determine if quality adjustment is needed.
   * Uses hysteresis to prevent rapid oscillation.
   * @param {number} ms - Frame time in milliseconds
   * @param {number} [now] - Current timestamp (default: performance.now())
   * @returns {{ shouldDowngrade: boolean, shouldUpgrade: boolean }}
   */
  recordFrameTime(ms, now = performance.now()) {
    // Add to history, keeping only the last FRAME_HISTORY_SIZE samples
    this._frameTimeHistory.push(ms);
    if (this._frameTimeHistory.length > FRAME_HISTORY_SIZE) {
      this._frameTimeHistory.shift();
    }

    // Not enough samples yet
    if (this._frameTimeHistory.length < FRAME_HISTORY_SIZE) {
      return { shouldDowngrade: false, shouldUpgrade: false };
    }

    // Adaptive scaling disabled
    if (!this._adaptiveEnabled) {
      return { shouldDowngrade: false, shouldUpgrade: false };
    }

    const p95 = this._calculateP95();
    const downgradeThreshold = this.targetFrameTime * DOWNGRADE_THRESHOLD_MULTIPLIER;
    const upgradeThreshold = this.targetFrameTime * UPGRADE_THRESHOLD_MULTIPLIER;

    let shouldDowngrade = false;
    let shouldUpgrade = false;

    // Check for downgrade condition
    if (p95 > downgradeThreshold) {
      // Reset upgrade tracking since we're not in good performance territory
      this._upgradeStartTime = null;

      // Can we downgrade further?
      if (this._currentPixelRatio > MIN_PIXEL_RATIO) {
        // Check cooldown
        if (now - this._lastDowngradeTime >= DOWNGRADE_COOLDOWN_MS) {
          if (this._downgradeStartTime === null) {
            // Start tracking sustained high frame times
            this._downgradeStartTime = now;
          } else if (now - this._downgradeStartTime >= DOWNGRADE_SUSTAIN_MS) {
            // Sustained high frame times for required duration
            shouldDowngrade = true;
          }
        }
      }
    } else {
      // Not above downgrade threshold, reset downgrade tracking
      this._downgradeStartTime = null;

      // Check for upgrade condition
      if (p95 < upgradeThreshold) {
        // Can we upgrade further?
        if (this._currentPixelRatio < this.pixelRatioCap) {
          // Check cooldown
          if (now - this._lastUpgradeTime >= UPGRADE_COOLDOWN_MS) {
            if (this._upgradeStartTime === null) {
              // Start tracking sustained good performance
              this._upgradeStartTime = now;
            } else if (now - this._upgradeStartTime >= UPGRADE_SUSTAIN_MS) {
              // Sustained good performance for required duration
              shouldUpgrade = true;
            }
          }
        }
      } else {
        // In the middle zone (not bad enough to downgrade, not good enough to upgrade)
        this._upgradeStartTime = null;
      }
    }

    return { shouldDowngrade, shouldUpgrade };
  }

  /**
   * Adjust the adaptive pixel ratio by one step.
   * @param {number} direction - Positive for upgrade, negative for downgrade
   * @param {number} [now] - Current timestamp for cooldown tracking
   * @returns {boolean} Whether the adjustment was made
   */
  adjustPixelRatio(direction, now = performance.now()) {
    const prevRatio = this._currentPixelRatio;
    
    if (direction < 0) {
      // Downgrade: decrease pixel ratio
      const newRatio = Math.max(MIN_PIXEL_RATIO, this._currentPixelRatio - PIXEL_RATIO_STEP);
      if (newRatio < this._currentPixelRatio) {
        this._currentPixelRatio = newRatio;
        this._lastDowngradeTime = now;
        this._downgradeStartTime = null;  // Reset sustain tracking
        this._frameTimeHistory = [];      // Clear history after adjustment
        return true;
      }
    } else if (direction > 0) {
      // Upgrade: increase pixel ratio (capped by tier's max)
      const newRatio = Math.min(this.pixelRatioCap, this._currentPixelRatio + PIXEL_RATIO_STEP);
      if (newRatio > this._currentPixelRatio) {
        this._currentPixelRatio = newRatio;
        this._lastUpgradeTime = now;
        this._upgradeStartTime = null;    // Reset sustain tracking
        this._frameTimeHistory = [];      // Clear history after adjustment
        return true;
      }
    }

    return false;
  }

  /**
   * Get the effective pixel ratio for rendering.
   * Uses the adaptive current pixel ratio, capped by tier's maximum.
   * @param {number} [devicePixelRatio] - Optional device pixel ratio (unused, kept for API compatibility)
   * @returns {number} The effective pixel ratio to use for rendering
   */
  getEffectivePixelRatio(devicePixelRatio) {
    // If called with devicePixelRatio, use the old behavior for backward compatibility
    // but also respect the adaptive current pixel ratio
    if (devicePixelRatio !== undefined) {
      return Math.min(devicePixelRatio, this._currentPixelRatio, this.pixelRatioCap);
    }
    return Math.min(this._currentPixelRatio, this.pixelRatioCap);
  }

  /**
   * Check if a specific post-processing effect is enabled for current tier.
   * @param {string} effect - 'gtao', 'bloom', or 'smaa'
   * @returns {boolean}
   */
  isEffectEnabled(effect) {
    return this.postProcessing[effect] ?? false;
  }

  /**
   * Get a summary of current quality settings.
   */
  info() {
    return {
      tier: this._tier,
      autoDetected: this._autoDetected,
      manualOverride: this._manualOverride,
      reason: this._detectionReason,
      settings: {
        pixelRatioCap: this.pixelRatioCap,
        shadowMapSize: this.shadowMapSize,
        shadowsEnabled: this.shadowsEnabled,
        postProcessing: { ...this.postProcessing },
        aoPixelRatio: this.aoPixelRatio,
        targetFrameTime: this.targetFrameTime,
      },
      adaptive: {
        enabled: this._adaptiveEnabled,
        currentPixelRatio: this._currentPixelRatio,
        frameHistorySize: this._frameTimeHistory.length,
        p95FrameTime: this._calculateP95(),
      },
    };
  }

  /**
   * Get status information for display in UI and perf overlay.
   * Returns a compact summary useful for debugging and user feedback.
   * @param {number} [heroTreeCount] - Optional hero tree count from app state
   * @returns {Object} Status object with tier, manual, adaptiveEnabled, currentPixelRatio, targetFPS, heroTreeCount
   */
  getStatus(heroTreeCount = null) {
    return {
      tier: this._tier,
      manual: this._manualOverride,
      adaptiveEnabled: this._adaptiveEnabled,
      currentPixelRatio: this._currentPixelRatio,
      targetFPS: Math.round(1000 / this.targetFrameTime),
      heroTreeCount,
    };
  }
}

// Singleton instance for app-wide use
let _instance = null;

/**
 * Get or create the global QualityManager instance.
 * @param {string} [initialTier] - Initial tier (only used on first call)
 * @returns {QualityManager}
 */
export function getQualityManager(initialTier = 'high') {
  if (!_instance) {
    _instance = new QualityManager(initialTier);
  }
  return _instance;
}

/**
 * Reset the singleton (for testing purposes).
 */
export function resetQualityManager() {
  _instance = null;
}
