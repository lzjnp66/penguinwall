/* M23 · analysis-driven auto style — pure functions, no I/O, no side effects.
 *
 * v1 §5.10 (docs/upgrade-plan-v1-archived.md @ 61b2b43, line 599): when a track has NO
 * dedicated animation, use the analysis result (BPM / energy / brightness) to pick a more
 * fitting default template / intensity; the decision is attached to the library entry as
 * the `audioReactive` intensity field. v1 §6.6 (line 726) defines brightness ≈ the energy
 * share of the top 3 of the 8 bands. v1 fixes those semantics but does NOT fix M23's
 * thresholds or a kill switch — both are M23 decisions, documented in upgrade-plan §2.5:
 *
 *   tier      lively  bpm >= 128 AND mean energy >= 110   (dance tempo + loud)
 *             calm    (0 < bpm < 90) OR mean energy < 55  (slow OR quiet)
 *             steady  everything else (incl. unknown bpm with decent energy)
 *   intensity base 0.6 / 1.0 / 1.3, brightness >= 0.40 adds +0.1, < 0.20 subtracts 0.1,
 *             clamped to [0.5, 1.4], rounded to 2 decimals.
 *
 * Anchors for the thresholds: v1 §6.6's own fixtures call 60 BPM low energy "悲/慢" and
 * 140 BPM high energy "燃/快"; 90/128 sit between them (128 = the common dance tempo).
 * Energy is the mean of the 0..255 envelope byte over all analysed frames; 55 ≈ 0.22,
 * 110 ≈ 0.43 of full scale. Unknown bpm (0 — no beats detected) never guesses "lively":
 * the tempo rule needs a real number, the energy rule still applies.
 *
 * The sidecar computes this per track from the cached audio_analysis row and ships it in
 * GET /v1/audio/analysis as `autoStyle` (additive; old kernels ignore it). The KERNEL
 * decides whether to use it — only for the "default" tier of LyricLibrary.Resolve(),
 * never over a bound/title match (D11 priority, guarded in MainWindow.TryAutoStyle).
 * Kill switch: ini auto_style=0 (default on) — the sidecar then omits autoStyle entirely
 * and behaviour is exactly pre-M23.
 */

export const TIERS = ['calm', 'steady', 'lively'];
export const BPM_LIVELY = 128;
export const BPM_CALM = 90;
export const ENERGY_LOUD = 110;    // mean envelope byte, 0..255
export const ENERGY_QUIET = 55;
export const BRIGHT_HI = 0.40;     // top-3-band share
export const BRIGHT_LO = 0.20;
export const BASE_INTENSITY = { calm: 0.6, steady: 1.0, lively: 1.3 };
export const INTENSITY_MIN = 0.5;
export const INTENSITY_MAX = 1.4;
const FRAME_BYTES = 10;            // [8 bands, energy, beat] — same as audio.mjs

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Track-level features from the frame bytes (Buffer or base64 string).
 * energy = mean energy byte (0..255); brightness = sum(top 3 bands) / sum(all 8 bands)
 * over every frame (v1 §6.6 line 726). Silent/empty input -> {energy:0, brightness:0},
 * never NaN, never throws.
 */
export function featuresFromFrames(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data == null ? '' : data), 'base64');
  const frames = Math.floor(buf.length / FRAME_BYTES);
  let energySum = 0, bandSum = 0, hiSum = 0;
  for (let f = 0; f < frames; f++) {
    const o = f * FRAME_BYTES;
    energySum += buf[o + 8];
    for (let b = 0; b < 8; b++) {
      const v = buf[o + b];
      bandSum += v;
      if (b >= 5) hiSum += v;
    }
  }
  return {
    energy: frames ? energySum / frames : 0,
    brightness: bandSum > 0 ? hiSum / bandSum : 0,
  };
}

/**
 * The pure decision. Inputs are normalized first (bpm 0..500 — the beat detector's
 * 120 ms gap caps real BPM at 500; energy 0..255; brightness 0..1; NaN/undefined -> 0),
 * so illegal values degrade to a sane pick instead of throwing. `reason` carries the
 * ACTUAL values and the rule that fired — the kernel writes it straight into the log.
 */
export function pickStyle({ bpm = 0, energy = 0, brightness = 0 } = {}) {
  const b = clamp(num(bpm), 0, 500);
  const e = clamp(num(energy), 0, 255);
  const br = clamp(num(brightness), 0, 1);

  let tier, why;
  if (b >= BPM_LIVELY && e >= ENERGY_LOUD) {
    tier = 'lively';
    why = 'bpm ' + r1(b) + ' >= ' + BPM_LIVELY + ' 且 energy ' + r1(e) + ' >= ' + ENERGY_LOUD + ' -> lively';
  } else if ((b > 0 && b < BPM_CALM) || e < ENERGY_QUIET) {
    tier = 'calm';
    why = (b > 0 && b < BPM_CALM)
      ? 'bpm ' + r1(b) + ' < ' + BPM_CALM + ' -> calm'
      : 'energy ' + r1(e) + ' < ' + ENERGY_QUIET + ' -> calm';
  } else {
    tier = 'steady';
    why = 'bpm ' + r1(b) + (b > 0 ? '' : '（未知）') + ' / energy ' + r1(e) + ' 介于门限之间 -> steady';
  }

  let intensity = BASE_INTENSITY[tier];
  let trim = '';
  if (br >= BRIGHT_HI) {
    intensity += 0.1;
    trim = '；brightness ' + r3(br) + ' >= ' + BRIGHT_HI + ' 强度 +0.1';
  } else if (br < BRIGHT_LO) {
    intensity -= 0.1;
    trim = '；brightness ' + r3(br) + ' < ' + BRIGHT_LO + ' 强度 -0.1';
  }
  intensity = clamp(Math.round(intensity * 100) / 100, INTENSITY_MIN, INTENSITY_MAX);

  return { tier, intensity, bpm: r1(b), energy: r1(e), brightness: r3(br), reason: why + trim };
}

/** Cached audio_analysis row -> the autoStyle object for GET /v1/audio/analysis (or null). */
export function autoStyleForRow(row) {
  if (!row || !row.frames) return null;
  const f = featuresFromFrames(row.frames);
  return pickStyle({ bpm: row.bpm, energy: f.energy, brightness: f.brightness });
}