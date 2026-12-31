// The frame loop's clock: which animation frames to use, and how much time each one covers. The time comes from the
// stamp the browser hands to the frame (the display's tick). Reading the clock inside the callback instead measures when
// the script happened to run: on a 120 Hz screen that put an 8 ms and a 17 ms frame the same distance apart, so walking
// visibly stuttered.
//
// With pacing on, a fast screen is not fed every tick. A frame of this house takes 9 to 15 ms of GPU time at full Retina
// size, so a 120 Hz screen cannot be fed every time; drawing whenever the GPU caught up gave a mix of 8, 17 and 25 ms
// frames. Every n-th tick is even: n is 2 at 120 and 144 Hz (60 and 72 frames a second) and 1 up to 100 Hz.
const WINDOW = 60;      // ticks looked at to find the refresh period
const UNKNOWN = 0.010;  // s, the shortest interval used until enough ticks have been seen

// Ticks per frame on a screen whose refresh takes `period` seconds: the most that still gives 60 frames a second.
export const ticksPerFrame = (period) => Math.max(1, Math.floor(1 / period / 60 + 0.1));

export function createFrameClock(maxDt, paced = false) {
  let used = null, seen = null;
  const gaps = [];
  // a late frame makes a long gap, never a short one, so the refresh period is near the short end of what was seen
  const minInterval = () => {
    if (gaps.length < 10) return UNKNOWN;
    const short = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length * 0.1)];
    const one = gaps.filter((g) => g < 1.5 * short);   // the single-refresh gaps; their mean evens out inexact stamps
    const period = one.reduce((sum, g) => sum + g, 0) / one.length;
    return (ticksPerFrame(period) - 0.5) * period;
  };
  return {
    // seconds since the previous used frame, or null to skip this tick. 0 for the first frame and after a reset, never
    // negative, capped at maxDt.
    tick(now) {
      if (paced && seen !== null && now > seen) { gaps.push((now - seen) / 1000); if (gaps.length > WINDOW) gaps.shift(); }
      seen = now;
      if (used === null) { used = now; return 0; }
      const gap = (now - used) / 1000;
      if (paced && gap >= 0 && gap < minInterval()) return null;
      used = now;
      return Math.min(maxDt, Math.max(0, gap));
    },
    // after the page was hidden: the time away is not walked
    reset() { used = null; seen = null; },
  };
}
