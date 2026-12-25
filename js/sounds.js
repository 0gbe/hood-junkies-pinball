/* HOOD JUNKIES PINBALL — custom SFX synthesizer (text-only, no audio files).
 * Pure DSP: every sound is built sample-by-sample (modal metal, 808 sub, record-scratch engine, 303 acid zaps,
 * tape stops, vinyl crackle, ping-pong echo, phaser) into Float32 arrays at 32 kHz, then handed to WebAudio
 * as AudioBuffers by js/game.js. No music, no loops: every buffer is a one-shot event sound.
 * Also runs in Node (module.exports) so tests can render + inspect every sound.
 */
(function (root) {
'use strict';
const SR = 32000, TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const mk = sec => new Float32Array(Math.max(1, Math.round(sec * SR)));
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// TPT state-variable filter. m: 0 low-pass, 1 band-pass (unity peak), 2 high-pass
function SVF() {
  let s1 = 0, s2 = 0, lf = -1, lq = -1, a1 = 0, a2 = 0, a3 = 0, k = 1;
  return (x, fc, Q, m) => {
    if (fc !== lf || Q !== lq) { lf = fc; lq = Q; const g = Math.tan(Math.PI * clamp(fc, 20, SR * 0.46) / SR); k = 1 / Q; a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
    const v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    return m === 0 ? v2 : m === 1 ? k * v1 : x - k * v1 - v2;
  };
}
const sat = (x, d) => Math.tanh(x * d);
// damped sine modes [freq, decay(s), amp] added into dst at t0 (metal, glass, wood, springs)
function modal(dst, t0, modes, g) {
  const o = Math.round(t0 * SR); g = g == null ? 1 : g;
  for (const m of modes) {
    const f = m[0], d = m[1], a = m[2] * g, n = Math.min(dst.length - o, Math.round(d * 7 * SR)); if (n <= 0) continue;
    const w = TAU * f / SR, dk = Math.exp(-1 / (d * SR)); let e = a;
    for (let i = 0; i < n; i++) { dst[o + i] += e * Math.sin(w * i); e *= dk; }
  }
}
function crackle(dst, t0, dur, rate, amp, R) { // vinyl dust + hiss
  const o = Math.round(t0 * SR), n = Math.min(dst.length - o - 2, Math.round(dur * SR)), p = rate / SR;
  for (let i = 0; i < n; i++) {
    if (R() < p) { const a = amp * (0.25 + R() * R() * 1.8) * (R() < 0.5 ? -1 : 1); dst[o + i] += a; dst[o + i + 1] -= a * 0.55; }
    dst[o + i] += (R() * 2 - 1) * amp * 0.035;
  }
}
function noiseBurst(dst, t0, dur, amp, fc, Q, m, R, decay) { // filtered noise with exp decay
  const o = Math.round(t0 * SR), n = Math.min(dst.length - o, Math.round(dur * SR)), f = SVF(), d = decay || dur / 4;
  for (let i = 0; i < n; i++) dst[o + i] += f(R() * 2 - 1, fc, Q, m) * amp * Math.exp(-i / SR / d) * (i < 12 ? i / 12 : 1);
}
function sub808(dst, t0, f0, f1, dur, amp, drive) { // saturated sine kick/bass
  const o = Math.round(t0 * SR), n = Math.min(dst.length - o, Math.round(dur * SR)); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, f = f1 + (f0 - f1) * Math.exp(-t / 0.035); ph += f / SR; dst[o + i] += sat(Math.sin(TAU * ph) * Math.exp(-t / (dur * 0.4)), drive || 2.2) * amp * (i < 40 ? i / 40 : 1) * Math.min(1, (n - i) / (0.03 * SR)); }
}
function add(dst, src, t0, g) { const o = Math.round(t0 * SR); for (let i = 0; i < src.length && o + i < dst.length; i++) dst[o + i] += src[i] * (g == null ? 1 : g); }
function hpDC(a, fc) { const f = SVF(); for (let i = 0; i < a.length; i++) a[i] = f(a[i], fc || 25, 0.7, 2); }

// ---------------------------------------------------------------- the record-scratch engine
// A bright vocal/brass stab is "pressed" into a virtual record; the scratch is a read-head moving over it at
// variable speed/direction, with a crossfader gate, cartridge velocity response, needle hiss and vinyl dust.
function voiceSrc(kind, R) {
  const n = Math.round(0.8 * SR), o = new Float32Array(n);
  const forms = [[[800, 9], [1200, 9], [2800, 10]], [[520, 8], [1900, 9], [2750, 10]], [[650, 8], [1080, 9], [2450, 10]]][kind % 3];
  const fs = forms.map(SVF), nz = SVF(); let p1 = 0, p2 = 0, p3 = 0; const base = [196, 233, 174][kind % 3];
  for (let i = 0; i < n; i++) {
    const t = i / SR, f0 = base * (1 + 0.025 * Math.sin(t * 40) + (kind === 1 ? 0.18 * Math.exp(-t / 0.08) : 0));
    p1 += f0 / SR; p2 += f0 * 1.007 / SR; p3 += f0 * 0.994 / SR;
    const x = ((p1 % 1) + (p2 % 1) + (p3 % 1)) * 2 / 3 - 1;
    let y = 0; for (let k = 0; k < 3; k++) y += fs[k](x, forms[k][0] * (kind === 1 ? 1 + 0.3 * Math.exp(-t / 0.1) * (k === 1 ? 1 : 0) : 1), forms[k][1], 1) * (k === 2 ? 1.3 : 1);
    y += nz(R() * 2 - 1, 5500, 1.2, 1) * 0.5 * Math.exp(-t / 0.03);
    o[i] = y * (t < 0.004 ? t / 0.004 : 1) * Math.exp(-t / 0.45);
  }
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(o[i])); for (let i = 0; i < n; i++) o[i] /= pk || 1;
  return o;
}
const SRCS = {}; // cached per (kind) so variants are cheap
function getSrc(kind) { return SRCS[kind] || (SRCS[kind] = voiceSrc(kind, rng(777 + kind))); }
function scratchRender(src, dur, posf, gatef, R, o) {
  o = o || {}; const out = mk(dur), hp = SVF(), nz = SVF(); let prev = posf(0);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, p = posf(t), idx = p * SR; let y = 0;
    if (idx >= 0 && idx < src.length - 2) { const j = idx | 0, fr = idx - j; y = src[j] * (1 - fr) + src[j + 1] * fr; }
    const speed = Math.abs(p - prev) * SR; prev = p;
    const amp = Math.pow(clamp(speed * 0.7, 0, 1), 0.6), g = gatef(t);
    y = y * amp * g;
    y += nz(R() * 2 - 1, 1500 + speed * 900, 1.1, 1) * clamp(speed * 0.13, 0, 0.2) * g; // needle hiss
    out[i] = sat(hp(y, 170, 0.7, 2), (o.drive || 1.7));
  }
  crackle(out, 0, dur, 140, 0.05, R);
  return out;
}
const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const gateEnv = (t, d, a, r) => sm(t / a) * sm((d - t) / r);
function scratchChirp(R, kind) { const src = getSrc(kind), d = 0.1 + R() * 0.04, L = 0.2 + R() * 0.12; return scratchRender(src, d + 0.03, t => 0.05 + L * sm(t / d), t => gateEnv(t, d, 0.012, 0.045), R); }
function scratchBaby(R, kind, dur) {
  const src = getSrc(kind), f = 3 + R() * 1.4, amp = 0.16 + R() * 0.07, ph = R() * 6;
  return scratchRender(src, dur, t => 0.25 + amp * Math.sin(TAU * f * t + ph) * (1 + 0.25 * Math.sin(t * 17)) + 0.04 * t, t => gateEnv(t, dur, 0.02, 0.09), R);
}
function scratchTransform(R, kind, dur) {
  const src = getSrc(kind), f = 3 + R() * 0.8, amp = 0.2, hz = 11 + R() * 5;
  return scratchRender(src, dur, t => 0.28 + amp * Math.sin(TAU * f * t), t => { const c = 0.5 + 0.5 * Math.sign(Math.sin(TAU * hz * t)) * Math.min(1, Math.abs(Math.sin(TAU * hz * t)) * 6); return gateEnv(t, dur, 0.01, 0.08) * clamp(c, 0, 1); }, R, { drive: 2 });
}
function scratchRewind(R, kind, dur) { const src = getSrc(kind), L = 0.45; return scratchRender(src, dur, t => L * (1 - Math.pow(clamp(t / dur, 0, 1), 1.7)) + 0.02, t => gateEnv(t, dur, 0.004, 0.03), R); }

// ---------------------------------------------------------------- shared dsp pieces
function airhorn(dur, base, R, pulses) {
  const out = mk(dur), lp = SVF(); const ph = [0, 0, 0, 0, 0]; const mult = [1, 1.0065, 1.4983, 0.5, 2.0];
  const P = pulses || [[0, 0.11], [0.14, 0.11], [0.28, dur - 0.3]];
  for (let i = 0; i < out.length; i++) {
    const t = i / SR; let g = 0; for (const [s, d] of P) if (t >= s && t < s + d) g = Math.max(g, sm((t - s) / 0.012) * sm((s + d - t) / 0.02));
    if (g <= 0) { for (let k = 0; k < 5; k++) ph[k] += base * mult[k] / SR; continue; }
    const vib = 1 + 0.012 * Math.sin(TAU * 6.8 * t) - 0.06 * Math.max(0, (t - 0.28) / dur);
    let x = 0; for (let k = 0; k < 5; k++) { ph[k] += base * mult[k] * vib / SR; x += ((ph[k] % 1) * 2 - 1) * (k === 4 ? 0.25 : 1); }
    x = x / 4; x = lp(x, 2400 + 1800 * Math.exp(-t / 0.1), 1.3, 0); out[i] = sat(x * 1.6, 1.7) * g;
  }
  // tail room
  const tailN = Math.round(0.12 * SR); for (let i = 0; i < out.length; i++) { const j = i - tailN; if (j >= 0) out[i] += out[j] * 0.22; }
  return out;
}
function glassNote(dst, t0, f, amp, dec) { modal(dst, t0, [[f, dec, amp], [f * 2.76, dec * 0.55, amp * 0.5], [f * 5.4, dec * 0.3, amp * 0.3], [f * 8.93, dec * 0.18, amp * 0.18], [f * 0.5, dec * 1.2, amp * 0.25]]); }
function pingpong(L, R_, dl, dr, fb, lpHz, tailSec, wet) {
  const n = L.length + Math.round(tailSec * SR), oL = new Float32Array(n), oR = new Float32Array(n);
  const nl = Math.round(dl * SR), nr = Math.round(dr * SR), bL = new Float32Array(nl), bR = new Float32Array(nr); let pl = 0, pr = 0, fl = 0, fr = 0;
  const a = 1 - Math.exp(-TAU * lpHz / SR);
  for (let i = 0; i < n; i++) {
    const xl = i < L.length ? L[i] : 0, xr = i < R_.length ? R_[i] : 0, yl = bL[pl], yr = bR[pr];
    oL[i] = xl + wet * yl; oR[i] = xr + wet * yr;
    fl += a * (yr - fl); fr += a * (yl - fr); // cross-feed with a low-pass in the loop
    bL[pl] = xl + fb * fl; bR[pr] = xr + fb * fr; if (++pl >= nl) pl = 0; if (++pr >= nr) pr = 0;
  }
  return [oL, oR];
}
function phaser(a, hz, depth, mix, ph0) { // 4-stage all-pass phaser
  const st = [0, 0, 0, 0], z = [0, 0, 0, 0]; const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const t = i / SR, fc = 400 + 2200 * (0.5 + 0.5 * Math.sin(TAU * hz * t + (ph0 || 0))) * depth + 200, c = (Math.tan(Math.PI * fc / SR) - 1) / (Math.tan(Math.PI * fc / SR) + 1);
    let x = a[i]; for (let k = 0; k < 4; k++) { const y = c * x + z[k]; z[k] = x - c * y; x = y; }
    out[i] = a[i] * (1 - mix * 0.5) + x * mix;
  }
  return out;
}
function tapeStop(dur, notes, k, R, amp) { // spinning-down chord/record
  const out = mk(dur), ph = notes.map(() => 0), lp = SVF(); let sp = 1;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR; sp = Math.exp(-t * k); let x = 0;
    notes.forEach((f, j) => { ph[j] += f * sp / SR; x += (ph[j] % 1) * 2 - 1; });
    x = lp(x / notes.length, 300 + 3500 * sp, 1.4, 0);
    out[i] = x * (amp || 0.7) * Math.pow(sp, 0.6) * (i < 60 ? i / 60 : 1);
  }
  return out;
}
function squelch(note, dur, cutHi, cutLo, Q, drive, slideFrom, R, ctime) { // TB-303-ish: saw -> resonant LP with decaying cutoff
  const out = mk(dur), f = mtof(note), flt = SVF(); let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, fr = f * (slideFrom ? 1 + (slideFrom - 1) * Math.exp(-t / 0.035) : 1); ph += fr / SR;
    const saw = (ph % 1) * 2 - 1, fc = cutLo + (cutHi - cutLo) * Math.exp(-t / (ctime || 0.07));
    out[i] = sat(flt(saw, fc, Q, 0), drive) * Math.exp(-t / (dur * 0.4)) * (t < 0.002 ? t / 0.002 : 1);
  }
  return out;
}
const PHRYG = [0, 1, 4, 5, 7, 8, 10, 12, 13, 16, 17, 19, 20, 22, 24];


function warmTilt(chs, cutHz) { // gentle 1-pole low-pass to tame shrill high-frequency harshness
  const a = 1 - Math.exp(-TAU * (cutHz || 5400) / SR);
  for (const c of chs) { let y = 0; for (let i = 0; i < c.length; i++) { y += a * (c[i] - y); c[i] = y; } }
  return chs;
}
function lighterFlick(dst, t0, R, amp) { // metallic flint wheel grind + spark snap + brief warm butane flame fwoomp
  const a = amp == null ? 0.9 : amp;
  // 3 rapid flint-wheel serration ticks (8ms apart)
  for (let k = 0; k < 3; k++) {
    const tk = t0 + k * 0.009 + R() * 0.002;
    noiseBurst(dst, tk, 0.011, 0.65 * a, 3200 + k * 420 + R() * 300, 1.3, 1, R, 0.003);
    modal(dst, tk, [[2800 + R() * 500, 0.009, 0.42 * a], [4600 + R() * 400, 0.006, 0.22 * a]]);
  }
  // crisp striker latch click
  modal(dst, t0 + 0.028, [[1450 + R() * 180, 0.016, 0.55 * a], [3600, 0.008, 0.25 * a]]);
  // warm butane flame ignition "fwoomp" (filtered noise sweeping low-mid)
  const f = SVF(), i0 = Math.round((t0 + 0.032) * SR), i1 = Math.min(dst.length, i0 + Math.round(0.24 * SR));
  for (let i = i0; i < i1; i++) {
    const tt = (i - i0) / SR;
    const fc = 360 + 620 * Math.sin(Math.min(1, tt / 0.12) * Math.PI) + 140;
    const env = sm(tt / 0.018) * Math.exp(-tt / 0.085);
    dst[i] += f(R() * 2 - 1, fc, 0.9, 1) * 0.68 * a * env;
  }
}
function bongRumble(dst, t0, dur, R, amp, pitch) { // deep glass water-pipe bubbling rumble
  const a = amp == null ? 0.85 : amp, p = pitch || 1;
  const i0 = Math.round(t0 * SR), i1 = Math.min(dst.length, i0 + Math.round(dur * SR));
  const fGlass = SVF(), fSub = SVF();
  // schedule discrete water bubbles across the pull
  const bubbles = [];
  let bt = 0.015;
  while (bt < dur - 0.06) {
    bubbles.push({ t: bt, f0: (170 + R() * 140) * p, f1: (360 + R() * 240) * p, w: 0.028 + R() * 0.022, g: 0.45 + R() * 0.45 });
    bt += 0.032 + R() * 0.036;
  }
  for (let i = i0; i < i1; i++) {
    const tt = (i - i0) / SR;
    const env = sm(tt / 0.04) * sm((dur - tt) / 0.11);
    // warm low-end airflow + glass chamber resonance
    const air = R() * 2 - 1;
    const lowRumble = fSub(air, 135 * p, 1.8, 0) * 0.65;
    const chamber = fGlass(air, (265 + 45 * Math.sin(TAU * 13 * tt)) * p, 2.6, 1) * 0.35;
    // bubbling water bloop modulation
    let bub = 0;
    for (let k = 0; k < bubbles.length; k++) {
      const b = bubbles[k], dt = tt - b.t;
      if (dt > 0 && dt < b.w) {
        const u = dt / b.w;
        const fq = b.f0 + (b.f1 - b.f0) * u * u;
        bub += Math.sin(TAU * fq * dt) * Math.sin(Math.PI * u) * b.g;
      }
    }
    dst[i] += sat((lowRumble + chamber + bub * 0.55) * a * env, 1.35);
  }
}
function sprayCan(dst, t0, dur, R, amp) { // metal ball-bearing rattle + smooth aerosol hiss
  const a = amp == null ? 0.8 : amp;
  let tk = t0;
  for (let k = 0; k < 4; k++) {
    modal(dst, tk, [[1950 + R() * 750, 0.012, 0.42 * a], [3350 + R() * 600, 0.008, 0.22 * a]]);
    tk += 0.038 + R() * 0.02;
  }
  const f = SVF(), i0 = Math.round((t0 + 0.07) * SR), i1 = Math.min(dst.length, i0 + Math.round(Math.max(0.08, dur - 0.07) * SR));
  const hDur = (i1 - i0) / SR;
  for (let i = i0; i < i1; i++) {
    const tt = (i - i0) / SR;
    const env = sm(tt / 0.015) * sm((hDur - tt) / 0.06);
    dst[i] += f(R() * 2 - 1, 3600 + 800 * Math.sin(TAU * 2.5 * tt), 0.9, 1) * 0.52 * a * env;
  }
}

function fin(chs, peak, tailFade) { // v6: warm tilt + toned-down normalise to `peak`, kill DC + click at the ends
  warmTilt(chs, 5600); peak = Math.max(0.28, peak * 0.78);
  let pk = 0; for (const c of chs) for (let i = 0; i < c.length; i++) { const v = c[i]; if (!isFinite(v)) c[i] = 0; else if (Math.abs(v) > pk) pk = Math.abs(v); }
  for (const c of chs) hpDC(c, 22); pk = 0; for (const c of chs) for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > pk) pk = Math.abs(c[i]);
  const g = pk > 0 ? peak / pk : 0, fo = Math.min(Math.round((tailFade || 0.02) * SR), chs[0].length >> 1);
  for (const c of chs) { for (let i = 0; i < c.length; i++) c[i] *= g; for (let i = 0; i < 24 && i < c.length; i++) c[i] *= i / 24; for (let i = 0; i < fo; i++) c[c.length - 1 - i] *= (i / fo) * (i / fo) * (3 - 2 * (i / fo)); }
  return chs;
}

// ---------------------------------------------------------------- the sound catalog
const DEFS = {};
function def(name, group, n, peak, fn, tail) { DEFS[name] = { name, group, n, peak, fn, tail }; }

// ===== MAIN TABLE =====
def('flipper', 'main', 6, 0.85, (v, R) => { // gritty solenoid clack; even = left, odd = right
  const side = v & 1, p = (side ? 0.93 : 1.05) * (1 + (R() - 0.5) * 0.07), o = mk(0.2); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, f = (side ? 98 : 112) * p * (1 + 1.1 * Math.exp(-t / 0.012)); ph += f / SR; o[i] += sat(Math.sin(TAU * ph) * Math.exp(-t / 0.05), 1.8) * 0.8; }
  noiseBurst(o, 0, 0.02, 1.0, 2400, 0.8, 2, R, 0.004);
  modal(o, 0, [[760 * p, 0.045, 0.3], [1850 * p, 0.03, 0.35], [3100 * p, 0.02, 0.25], [4700 * p, 0.012, 0.2]]);
  noiseBurst(o, 0.021, 0.02, 0.5, 3200, 0.8, 2, R, 0.003); modal(o, 0.021, [[210 * p, 0.03, 0.4], [1250 * p, 0.02, 0.2]]);
  return o;
});
def('bumper', 'main', 6, 0.78, (v, R) => { // stove pop: heavy 808 + pot-lid tink; idx = v%3
  const idx = v % 3, f = [52, 58, 65][idx] * (1 + (R() - 0.5) * 0.04), o = mk(0.5);
  sub808(o, 0, f * 3.2, f, 0.48, 1.0, 2.2);
  modal(o, 0, [[1180, 0.06, 0.28], [2230, 0.045, 0.22], [3470, 0.03, 0.16], [5200, 0.02, 0.1]], 1.0 + idx * 0.05);
  noiseBurst(o, 0, 0.03, 0.55, 2800, 0.9, 2, R, 0.008);
  for (let i = 0; i < o.length; i++) o[i] = sat(o[i], 1.35);
  return o;
});
def('sling', 'main', 8, 0.9, (v, R) => { // short chirp scratch + rubber snap + thump
  const o = scratchChirp(R, v % 3), big = mk(0.32); add(big, o, 0.0, 0.95);
  noiseBurst(big, 0, 0.025, 0.6, 3000, 0.8, 2, R, 0.005); sub808(big, 0, 150, 70, 0.14, 0.55, 2); return big;
});
def('wall', 'main', 4, 0.5, (v, R) => { const o = mk(0.12), p = 1 + (R() - 0.5) * 0.1; modal(o, 0, [[320 * p, 0.03, 0.6], [780 * p, 0.022, 0.35], [1500 * p, 0.012, 0.2]]); noiseBurst(o, 0, 0.03, 0.5, 900, 0.8, 0, R, 0.01); return o; });
def('drop', 'main', 4, 0.76, (v, R) => { // v6: warm spray-can rattle + filtered aerosol hiss
  const o = mk(0.38);
  sprayCan(o, 0.0, 0.34, R, 0.92);
  modal(o, 0, [[185, 0.05, 0.45], [760, 0.03, 0.18]]);
  return o;
});
def('punch', 'main', 3, 0.85, (v, R) => { // time-clock "ka-chunk" + tiny bell
  const o = mk(0.4); modal(o, 0, [[170, 0.05, 0.9], [640, 0.04, 0.4], [1450, 0.025, 0.25]]); noiseBurst(o, 0, 0.015, 0.7, 2500, 0.8, 2, R, 0.004);
  modal(o, 0.075, [[110, 0.07, 0.9], [330, 0.05, 0.4], [2100, 0.02, 0.3]]); noiseBurst(o, 0.075, 0.02, 0.6, 1600, 0.8, 2, R, 0.005);
  modal(o, 0.11, [[2637 * (1 + v * 0.06), 0.22, 0.35], [6900, 0.1, 0.12]]); return o;
});
def('lane', 'main', 4, 0.7, (v, R) => { // H-O-O-D lanes: aerosol "pssht" climbing + street rim-tick; v = lane idx
  const o = mk(0.34), f = SVF(); const up = 1 + v * 0.13;
  for (let i = 0; i < o.length; i++) { const t = i / SR; if (t < 0.15) o[i] = f(R() * 2 - 1, (3500 + 4500 * t / 0.15) * up, 1.1, 1) * 0.9 * sm(t / 0.006) * sm((0.15 - t) / 0.05); }
  modal(o, 0.155, [[1800 * up, 0.04, 0.8], [3700 * up, 0.02, 0.4], [620 * up, 0.05, 0.5]]); noiseBurst(o, 0.155, 0.02, 0.5, 3500, 0.8, 2, R, 0.004); return o;
});
def('rock', 'main', 6, 0.85, (v, R) => { // $JROK crystal clink + sparkle (pentatonic pitches)
  const f = [2093, 2349, 2637, 3136, 3520, 4186][v % 6], o = mk(0.85); glassNote(o, 0, f, 0.55, 0.22);
  for (let k = 0; k < 6; k++) modal(o, 0.02 + R() * 0.22, [[5200 + R() * 4500, 0.025 + R() * 0.02, 0.1 + R() * 0.1]]);
  modal(o, 0.05, [[f * 1.5, 0.4, 0.18]]); noiseBurst(o, 0, 0.012, 0.4, 6500, 1, 2, R, 0.003); return o;
});
def('ramp', 'main', 3, 0.9, (v, R) => { // transform scratch + whoosh
  const o = mk(1.0), sc = scratchTransform(R, v, 0.62), f = SVF(); add(o, sc, 0, 1);
  for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] += f(R() * 2 - 1, 500 + 5500 * Math.sin(Math.PI * clamp(t / 0.95, 0, 1)), 1.4, 1) * 0.22 * Math.sin(Math.PI * clamp(t / 0.95, 0, 1)); }
  sub808(o, 0, 120, 60, 0.18, 0.4, 2); return o;
});
def('saucer', 'main', 3, 0.88, (v, R) => { // v6: lighter flick into warm bubbling bong rumble + deep sub
  const o = mk(1.18);
  lighterFlick(o, 0.0, R, 0.75);
  bongRumble(o, 0.14, 0.92, R, 0.95, 0.92 + v * 0.06);
  sub808(o, 0.16, 86, 44, 0.55, 0.65, 2.0);
  return o;
});
def('thump', 'main', 3, 0.82, (v, R) => { const o = mk(0.75), f = [44, 49, 55][v % 3]; sub808(o, 0, f * 3.6, f, 0.7, 1, 2.4); noiseBurst(o, 0, 0.02, 0.5, 1800, 0.8, 0, R, 0.006); for (let i = 0; i < o.length; i++) o[i] = sat(o[i], 1.3); return o; });
def('launch', 'main', 4, 0.86, (v, R) => { // v6: crisp lighter flick + spring release + warm 808
  const o = mk(0.72);
  lighterFlick(o, 0.0, R, 0.9);
  const N = Math.round(SR / (145 + v * 10)), ks = new Float32Array(N); for (let i = 0; i < N; i++) ks[i] = R() * 2 - 1; let pI = 0, last = 0;
  for (let i = 0; i < Math.round(0.38 * SR); i++) { const y = ks[pI]; o[i] += y * 0.4 * Math.exp(-i / SR / 0.26); const nv = 0.5 * (ks[pI] + last) * 0.994; last = y; ks[pI] = nv; pI = (pI + 1) % N; }
  sub808(o, 0.03, 145, 46, 0.3, 0.72, 2.0);
  return o;
});
def('spring', 'main', 4, 0.5, (v, R) => { const o = mk(0.1); noiseBurst(o, 0, 0.012, 0.6, 3000, 1, 2, R, 0.003); modal(o, 0, [[1100 + v * 140, 0.035, 0.6], [2750 + v * 200, 0.02, 0.3], [330, 0.04, 0.3]]); return o; });
def('drain', 'main', 1, 0.95, (v, R) => { // power-down: platter spins down + crackle + sub drop
  const o = mk(1.7); add(o, tapeStop(1.5, [110, 164.8, 220, 329.6], 2.7, R, 0.85), 0.05, 1); crackle(o, 0, 1.6, 260, 0.1, R); sub808(o, 0, 100, 28, 1.1, 0.8, 2.4); return o;
});
def('horn', 'main', 2, 0.9, (v, R) => { // trap airhorn stab + scratch tail + 808
  const o = mk(1.35); add(o, airhorn(1.0, v ? 523 : 466, R), 0, 0.95); sub808(o, 0, 160, 42, 0.6, 0.9, 2.5); add(o, scratchChirp(R, v), 0.82, 0.6); return o;
}, 0.3);
def('jackpot', 'main', 2, 0.97, (v, R) => { // cash register: drawer, double bell, coin stack, brass, 808
  const o = mk(2.1);
  noiseBurst(o, 0, 0.12, 0.35, 1500, 0.7, 1, R, 0.05); modal(o, 0, [[140, 0.08, 0.7]]);
  modal(o, 0.08, [[2637, 0.7, 0.5], [3951, 0.45, 0.3], [6330, 0.25, 0.18], [8100, 0.12, 0.1]]); modal(o, 0.19, [[2637, 0.9, 0.5], [3951, 0.5, 0.3], [6330, 0.3, 0.18]]);
  for (let k = 0; k < 14; k++) { const t = 0.3 + R() * 0.7, f = 3000 + R() * 4500; modal(o, t, [[f, 0.03 + R() * 0.03, 0.18 + R() * 0.2], [f * 1.51, 0.02, 0.1]]); }
  add(o, airhorn(0.55, v ? 392 : 349, R, [[0, 0.16], [0.2, 0.3]]), 0.02, 0.7); sub808(o, 0.0, 170, 42, 0.8, 1.0, 2.8);
  add(o, scratchBaby(R, 2, 0.5), 1.05, 0.65); return o;
}, 0.4);
def('levelup', 'main', 2, 0.92, (v, R) => { // rewind scratch -> crystal arpeggio -> 808
  const o = mk(1.3); add(o, scratchRewind(R, 0, 0.26), 0, 1); [72, 76, 79, 84].forEach((m, i) => glassNote(o, 0.26 + i * 0.075, mtof(m) * 2, 0.5, 0.2)); sub808(o, 0.26, 130, 45, 0.7, 0.9, 2.6); return o;
});
def('ui', 'main', 2, 0.5, (v, R) => { const o = mk(0.07); modal(o, 0, [[1750 + v * 200, 0.014, 0.8], [3500 + v * 400, 0.008, 0.3]]); noiseBurst(o, 0, 0.006, 0.35, 5000, 1, 2, R, 0.002); return o; });
def('start', 'main', 1, 0.95, (v, R) => { // needle drop, baby scratch, airhorn, 808
  const o = mk(2.1); crackle(o, 0, 0.5, 700, 0.18, R); sub808(o, 0.03, 80, 40, 0.18, 0.5, 2); add(o, scratchBaby(R, 0, 0.55), 0.18, 0.95);
  add(o, airhorn(0.95, 440, R), 0.78, 0.9); sub808(o, 0.78, 160, 40, 0.9, 1, 2.6); return o;
}, 0.4);
def('gameover', 'main', 1, 0.95, (v, R) => { const o = mk(3.1); add(o, tapeStop(2.6, [98, 146.8, 196, 233.1], 1.4, R, 0.8), 0, 1); crackle(o, 0, 3.0, 220, 0.09, R); [49, 43.65, 38.9, 32.7].forEach((f, i) => sub808(o, i * 0.3, f * 3, f, 0.5, 0.7, 2.2)); return o; });
def('save', 'main', 2, 0.9, (v, R) => { const o = mk(0.85); add(o, scratchRewind(R, 1, 0.32), 0, 1); sub808(o, 0.3, 140, 45, 0.5, 0.95, 2.6); modal(o, 0.3, [[880, 0.12, 0.2]]); return o; });
def('mode', 'main', 3, 0.95, (v, R) => { const o = mk(1.7); add(o, scratchBaby(R, v, 0.45), 0, 0.95); add(o, airhorn(0.85, [392, 440, 349][v % 3], R), 0.4, 0.85); sub808(o, 0.4, 150, 42, 0.8, 0.95, 2.6); return o; }, 0.3);

// ===== ACID BONUS STAGE (stereo, psychedelic) =====
const sterify = (a, d, w) => { const n = a.length, R_ = new Float32Array(n), dd = Math.round(d * SR); for (let i = 0; i < n; i++) R_[i] = a[i >= dd ? i - dd : 0] * w + a[i] * (1 - w); return [a, R_]; }; // Haas widener
def('a_in', 'acid', 1, 0.97, (v, R) => { // THE TRAP GOT LACED: reverse cymbal + vinyl warp + resonant shimmer + sub boom
  const n = Math.round(3.6 * SR), L = new Float32Array(n), Rr = new Float32Array(n), fl = SVF(), fr = SVF(); let pw = 0, ps = [0, 0, 0, 0, 0];
  const sh = [1760, 2217, 2637, 3322, 4186];
  for (let i = 0; i < n; i++) {
    const t = i / SR, sw = t < 2.2 ? Math.pow(t / 2.2, 2.6) : 0, bandC = 400 + 9000 * Math.pow(clamp(t / 2.2, 0, 1), 1.6);
    const nl = fl(R() * 2 - 1, bandC, 1.6, 1) * sw * 1.0, nr = fr(R() * 2 - 1, bandC * 1.03, 1.6, 1) * sw * 1.0;
    // pitch-bending vinyl warp: record slows then wow-wows
    const fw = 330 * Math.pow(2, -1.4 * clamp(t / 2.2, 0, 1) + 0.5 * Math.sin(TAU * 4.5 * t) * clamp(t / 1.5, 0, 1) * Math.exp(-Math.max(0, t - 2) * 3)); pw += fw / SR;
    const warp = sat(Math.sin(TAU * pw) * 0.6 + (((pw * 2) % 1) * 2 - 1) * 0.2, 1.8) * sm(t / 0.5) * (t < 2.2 ? 1 : Math.exp(-(t - 2.2) / 0.3)) * 0.45;
    let s = 0; for (let k = 0; k < 5; k++) { ps[k] += sh[k] * (1 + 0.006 * Math.sin(TAU * (5 + k) * t + k)) / SR; s += Math.sin(TAU * ps[k]) / (1 + k * 0.5); }
    const shim = s * 0.18 * (0.65 + 0.35 * Math.sin(TAU * 6 * t)) * sm(t / 1.6) * (t < 2.2 ? 1 : Math.exp(-(t - 2.2) / 0.7));
    L[i] = nl + warp + shim * (0.8 + 0.2 * Math.sin(t * 3)); Rr[i] = nr + warp * 0.9 + shim * (0.8 - 0.2 * Math.sin(t * 3));
  }
  const boom = new Float32Array(n); sub808(boom, 2.2, 140, 32, 1.3, 1.0, 2.2); for (let i = 0; i < n; i++) { L[i] += boom[i]; Rr[i] += boom[i]; }
  const sc = scratchBaby(R, 1, 0.5); add(L, sc, 1.55, 0.5); add(Rr, sc, 1.57, 0.5);
  return pingpong(L, Rr, 0.27, 0.41, 0.4, 2600, 0.5, 0.3);
}, 0.5);
def('a_out', 'acid', 1, 0.95, (v, R) => { // comedown whoosh: descending band sweep + tape stop + sub thump + echoes
  const n = Math.round(2.8 * SR), L = new Float32Array(n), Rr = new Float32Array(n), fl = SVF(), fr = SVF();
  for (let i = 0; i < n; i++) { const t = i / SR, g = Math.sin(Math.PI * clamp(t / 1.5, 0, 1)), c = 9000 * Math.exp(-t * 2.4) + 180; L[i] = fl(R() * 2 - 1, c, 2, 1) * g * 1.1; Rr[i] = fr(R() * 2 - 1, c * 0.96, 2, 1) * g * 1.1; }
  const ts = tapeStop(1.6, [220, 277.2, 329.6, 415.3], 2.2, R, 0.7); add(L, ts, 0.05, 1); add(Rr, ts, 0.07, 1);
  const bm = new Float32Array(n); sub808(bm, 1.1, 120, 36, 0.9, 1.0, 2.6); for (let i = 0; i < n; i++) { L[i] += bm[i]; Rr[i] += bm[i]; }
  glassNote(L, 1.1, 1760, 0.25, 0.5); glassNote(Rr, 1.13, 2217, 0.25, 0.5);
  return pingpong(L, Rr, 0.31, 0.47, 0.42, 2200, 0.7, 0.3);
}, 0.5);
def('a_bumper', 'acid', 6, 0.82, (v, R) => { // v6: bubbling water-pipe pop + warm bent FM bell + psychedelic echo
  const idx = v % 3, f0 = [196, 246.9, 293.7][idx] * 2, bend = (v < 3 ? 1 : -1) * (4 + R() * 4), n = Math.round(0.68 * SR), L = new Float32Array(n); let ph = 0, pm = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, f = f0 * Math.pow(2, bend / 12 * (1 - Math.exp(-t / 0.07))) * (1 + 0.004 * Math.sin(TAU * 5 * t)); ph += f / SR; pm += f * 1.5 / SR; L[i] = Math.sin(TAU * ph + 2.2 * Math.exp(-t / 0.16) * Math.sin(TAU * pm)) * Math.exp(-t / 0.28) * (t < 0.004 ? t / 0.004 : 1) * 0.65; }
  bongRumble(L, 0.0, 0.32, R, 0.72, 1.0 + idx * 0.12);
  sub808(L, 0, 145, 56, 0.26, 0.62, 1.9);
  return pingpong(L, L.slice(), 0.19 + idx * 0.02, 0.29 + idx * 0.03, 0.42, 2400, 0.8, 0.44);
}, 0.8);
def('a_sling', 'acid', 4, 0.9, (v, R) => { // warped, liquid-filtered scratch
  const sc = scratchChirp(R, v % 3), n = sc.length + 8, f = SVF(), o = new Float32Array(n);
  for (let i = 0; i < sc.length; i++) { const t = i / SR; o[i] = f(sc[i], 700 + 3600 * (0.5 + 0.5 * Math.sin(TAU * 8 * t + v)), 3.5, 1) * 1.6 + sc[i] * 0.3; }
  sub808(o, 0, 130, 55, 0.2, 0.5, 2);
  const ph = phaser(o, 1.6, 1, 0.8, v); return pingpong(ph, phaser(o, 1.3, 1, 0.8, v + 2), 0.23, 0.34, 0.45, 2800, 0.8, 0.45);
}, 0.8);
def('a_zap', 'acid', 8, 0.88, (v, R) => { // TB-303 zaps on a phrygian-dominant scale
  const note = 40 + PHRYG[(v * 2 + (R() * 2 | 0)) % PHRYG.length], z = squelch(note + 12, 0.34, 3800, 260, 13, 2.4, 1.6, R, 0.09);
  return pingpong(z, z.slice(), 0.24, 0.37, 0.45, 2400, 1.0, 0.5);
}, 1.0);
def('a_rock', 'acid', 6, 0.82, (v, R) => { // swirling crystal arpeggio, tape wobble, ping-pong
  const n = Math.round(1.1 * SR), L = new Float32Array(n), Rr = new Float32Array(n), start = (v * 2) % 7;
  const seq = [0, 1, 2, 3, 4, 3, 2, 1, 0].map(k => PHRYG[(start + k) % PHRYG.length]);
  seq.forEach((st, i) => { const t = i * 0.062, m = 76 + st, nt = new Float32Array(n); const f = mtof(m); let ph = 0;
    for (let j = 0; j < Math.round(0.55 * SR) && Math.round(t * SR) + j < n; j++) { const tt = j / SR; ph += f * (1 + 0.012 * Math.sin(TAU * 5.2 * (tt + t))) / SR; nt[Math.round(t * SR) + j] = (Math.sin(TAU * ph) + 0.35 * Math.sin(TAU * ph * 2.76) * Math.exp(-tt / 0.1)) * Math.exp(-tt / 0.17) * (tt < 0.002 ? tt / 0.002 : 1) * 0.5; }
    const pan = 0.5 + 0.5 * Math.sin(i * 0.9 + v); for (let j = 0; j < n; j++) { L[j] += nt[j] * (1 - pan); Rr[j] += nt[j] * pan; } });
  return pingpong(L, Rr, 0.21, 0.33, 0.52, 3200, 1.1, 0.5);
}, 1.1);
def('a_wall', 'acid', 3, 0.5, (v, R) => { const n = Math.round(0.3 * SR), o = new Float32Array(n), f = SVF(); let ph = 0; for (let i = 0; i < n; i++) { const t = i / SR; ph += (240 + 520 * (1 - Math.exp(-t / 0.05))) * (1 + v * 0.1) / SR; o[i] = f(Math.sin(TAU * ph), 900 + 1500 * Math.exp(-t / 0.05), 5, 0) * Math.exp(-t / 0.07); } return pingpong(o, o.slice(), 0.17, 0.26, 0.4, 2000, 0.5, 0.35); }, 0.5);
def('a_flip', 'acid', 4, 0.7, (v, R) => { // trippy flipper thwip (even = left, odd = right)
  const n = Math.round(0.32 * SR), o = new Float32Array(n), f = SVF(); let ph = 0; const side = v & 1;
  for (let i = 0; i < n; i++) { const t = i / SR, c = 350 + 3500 * (1 - Math.exp(-t / 0.05)); ph += (650 + 700 * (1 - Math.exp(-t / 0.04))) * (side ? 1.12 : 1) / SR; o[i] = (f(R() * 2 - 1, c, 2.5, 1) * 1.2 + Math.sin(TAU * ph) * 0.5) * Math.exp(-t / 0.07) * sm(t / 0.004); }
  const L = phaser(o, 2.2, 1, 0.7, v), P = side ? [L, phaser(o, 2.0, 1, 0.7, 1.5)] : [phaser(o, 2.0, 1, 0.7, 1.5), L];
  const out = [P[0], P[1]]; for (let i = 0; i < n; i++) { out[0][i] *= side ? 0.55 : 1; out[1][i] *= side ? 1 : 0.55; } return out;
}, 0.1);
def('a_thump', 'acid', 2, 0.9, (v, R) => { const n = Math.round(1.1 * SR), L = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / SR, f = (30 + 90 * Math.exp(-t / 0.05)) * (1 + 0.05 * Math.sin(TAU * 3 * t)); ph += f / SR; L[i] = sat(Math.sin(TAU * ph) * Math.exp(-t / 0.4), 2.6) * sm(t / 0.004); } noiseBurst(L, 0, 0.05, 0.3, 1200, 1, 0, R, 0.015); return pingpong(phaser(L, 0.5, 1, 0.6, 0), phaser(L, 0.4, 1, 0.6, 2), 0.3, 0.45, 0.4, 1800, 0.6, 0.35); }, 0.6);
def('a_jackpot', 'acid', 2, 0.97, (v, R) => { // FULLY LACED: cascading arpeggio + acid squelch riser + warped horn + sub
  const n = Math.round(2.6 * SR), L = new Float32Array(n), Rr = new Float32Array(n);
  for (let i = 0; i < 16; i++) { const t = i * 0.055, m = 72 + PHRYG[(i + v) % 11] , a = new Float32Array(n); glassNote(a, t, mtof(m) * (i > 7 ? 2 : 1), 0.4, 0.16); const pan = 0.5 + 0.5 * Math.sin(i * 0.8); for (let j = 0; j < n; j++) { L[j] += a[j] * (1 - pan); Rr[j] += a[j] * pan; } }
  const sq = squelch(40, 1.2, 6500, 200, 11, 2.2, 0, R, 0.5); const f = SVF(); let ph = 0; const rs = new Float32Array(n);
  for (let i = 0; i < Math.round(1.2 * SR); i++) { const t = i / SR; ph += mtof(40) * (1 + 0.5 * t) / SR; rs[i] = sat(f((ph % 1) * 2 - 1, 180 + 5200 * Math.pow(t / 1.2, 2), 12, 0), 2.2) * sm(t / 0.05) * sm((1.2 - t) / 0.1) * 0.7; }
  const hb = airhorn(1.1, 392, R, [[0, 0.2], [0.25, 0.8]]), hn = new Float32Array(n); for (let i = 0; i < hb.length; i++) { const t = i / SR; hn[Math.round(i * (1 - 0.1 * t / 1.1))] = hb[i]; }
  sub808(rs, 0.05, 150, 36, 1.0, 0.9, 2.6);
  for (let j = 0; j < n; j++) { L[j] += rs[j] * 0.8 + hn[j] * 0.35; Rr[j] += rs[j] * 0.8 + hn[j] * 0.35; }
  return pingpong(phaser(L, 0.7, 1, 0.5, 0), phaser(Rr, 0.6, 1, 0.5, 2), 0.29, 0.43, 0.42, 2800, 0.9, 0.35);
}, 0.9);
def('a_tick', 'acid', 6, 0.7, (v, R) => { // glowing countdown tick, rising pitch; v 5 = final
  const f = mtof(84 + PHRYG[v] ), n = Math.round(0.55 * SR), L = new Float32Array(n); modal(L, 0, [[f, 0.12, 0.7], [f * 2.76, 0.05, 0.25], [f * 0.5, 0.2, 0.25]]); noiseBurst(L, 0, 0.006, 0.3, 6000, 1, 2, R, 0.002);
  if (v >= 3) glassNote(L, 0.001, f * 1.5, 0.25, 0.18);
  return pingpong(L, L.slice(), 0.17, 0.26, 0.5, 3500, 0.8, 0.55);
}, 0.8);
def('a_saucer', 'acid', 2, 0.9, (v, R) => { // liquid acid bass blurp when the trap re-serves the ball
  const sq = squelch(28 + v * 3, 0.8, 1500, 90, 10, 2.6, 2.0, R, 0.18); const o = sq.slice(); sub808(o, 0, 100, 40, 0.5, 0.5, 2);
  return pingpong(phaser(o, 0.9, 1, 0.6, 0), phaser(o, 0.7, 1, 0.6, 1.7), 0.26, 0.4, 0.42, 2200, 0.8, 0.4);
}, 0.8);

// ---------------------------------------------------------------- v3 one-shot SFX (spinner, plunger, kickback, block raid, DMD, badges, ball save)
def('spin', 'main', 4, 0.62, (v, R) => { // $JROK spinner: dry mechanical leaf-switch click + tiny crystal tick, pitch varies per spin
  const o = mk(0.09), p = 1 + v * 0.07 + (R() - 0.5) * 0.04;
  noiseBurst(o, 0, 0.01, 0.9, 4200 * p, 1.2, 2, R, 0.0025); modal(o, 0, [[2600 * p, 0.012, 0.8], [5300 * p, 0.007, 0.35], [900 * p, 0.018, 0.4]]);
  modal(o, 0.012, [[3900 * p, 0.02, 0.25], [6100, 0.012, 0.1]]); return o;
});
def('pull', 'main', 4, 0.55, (v, R) => { // plunger pulled back: spring stretch creak, rising with pull (v = pull step)
  const o = mk(0.16), f0 = 180 + v * 70, f = SVF();
  for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = f(R() * 2 - 1, 900 + v * 300, 2.2, 1) * 0.25 * sm(t / 0.01) * Math.exp(-t / 0.07); }
  let ph = 0; for (let i = 0; i < o.length; i++) { const t = i / SR, fq = f0 * (1 + 0.9 * t / 0.16) * (1 + 0.03 * Math.sin(TAU * 38 * t)); ph += fq / SR; o[i] += Math.sin(TAU * ph) * 0.5 * sm(t / 0.008) * Math.exp(-t / 0.06); }
  modal(o, 0.0, [[1400 + v * 200, 0.02, 0.3]]); return o;
});
def('kickback', 'main', 2, 0.95, (v, R) => { // kickback fires: solenoid slam + spring boing up + 808
  const o = mk(0.7); noiseBurst(o, 0, 0.025, 1, 1800, 0.8, 2, R, 0.006); modal(o, 0, [[210, 0.05, 0.8], [640, 0.03, 0.4]]);
  let ph = 0; for (let i = 0; i < Math.round(0.5 * SR); i++) { const t = i / SR, fq = (300 + v * 30) + 900 * (1 - Math.exp(-t / 0.12)); ph += fq / SR; o[i] += (Math.sin(TAU * ph) + 0.3 * Math.sin(TAU * ph * 2.01)) * 0.45 * Math.exp(-t / 0.18); }
  sub808(o, 0, 190, 48, 0.35, 0.9, 2.4); add(o, scratchChirp(R, v), 0.2, 0.45); return o;
});
def('siren', 'main', 2, 0.7, (v, R) => { // block raid alert: one short two-tone street siren wail (one-shot, never looped)
  const o = mk(0.62); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = 620 + v * 40 + 260 * Math.sin(TAU * 3.2 * t); ph += fq / SR; const e = sm(t / 0.02) * sm((0.62 - t) / 0.12); o[i] = sat(Math.sin(TAU * ph) + 0.35 * Math.sin(TAU * ph * 2), 1.6) * 0.5 * e; }
  return o;
});
def('raidcash', 'main', 2, 0.96, (v, R) => { // block raid cashed: register ding + coin spill + scratch + 808
  const o = mk(1.3); modal(o, 0, [[120, 0.06, 0.6]]); modal(o, 0.03, [[2793, 0.6, 0.5], [4186, 0.35, 0.3], [6700, 0.2, 0.15]]);
  for (let k = 0; k < 12; k++) { const t = 0.12 + R() * 0.55, f = 3200 + R() * 4200; modal(o, t, [[f, 0.03 + R() * 0.03, 0.16 + R() * 0.18], [f * 1.5, 0.02, 0.08]]); }
  sub808(o, 0, 160, 42, 0.6, 0.9, 2.6); add(o, scratchBaby(R, v, 0.4), 0.62, 0.6); return o;
});
def('raidfail', 'main', 1, 0.7, (v, R) => { // block raid escaped: short descending buzz + tape dip
  const o = mk(0.5); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = 420 * Math.exp(-t / 0.35); ph += fq / SR; o[i] = sat(((ph % 1) * 2 - 1), 1.4) * 0.5 * sm(t / 0.01) * Math.exp(-t / 0.22); }
  noiseBurst(o, 0, 0.04, 0.3, 1200, 0.8, 0, R, 0.01); return o;
});
def('dmd', 'main', 3, 0.5, (v, R) => { // DMD event blip: short dot-matrix chirp, v = variant
  const o = mk(0.14), f = [1320, 1760, 990][v % 3]; let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = f * (1 + 0.5 * t / 0.14); ph += fq / SR; o[i] = ((ph % 1) < 0.5 ? 0.5 : -0.5) * sm(t / 0.004) * Math.exp(-t / 0.045); }
  modal(o, 0, [[f * 3, 0.02, 0.15]]); return o;
});
def('badge', 'main', 2, 0.85, (v, R) => { // crew badge / daily goal unlocked: bright crystal chime pair + sparkle
  const o = mk(1.1), base = v ? 1568 : 1318; glassNote(o, 0, base, 0.5, 0.3); glassNote(o, 0.11, base * 1.26, 0.5, 0.32); glassNote(o, 0.22, base * 1.5, 0.55, 0.45);
  for (let k = 0; k < 8; k++) modal(o, 0.25 + R() * 0.4, [[5000 + R() * 4000, 0.03, 0.08 + R() * 0.08]]); return o;
});
def('savetick', 'main', 3, 0.6, (v, R) => { // ball-save expiring warning tick, rising urgency with v
  const o = mk(0.12), f = 900 + v * 260; modal(o, 0, [[f, 0.03, 0.8], [f * 2.3, 0.015, 0.3]]); noiseBurst(o, 0, 0.008, 0.4, 5000, 1, 2, R, 0.002); sub808(o, 0, 140, 70, 0.08, 0.3, 2); return o;
});
def('skillshot', 'main', 2, 0.95, (v, R) => { // skill shot / super skill shot: scratch rip + crystal run + 808 (v=1 super)
  const o = mk(1.2); add(o, scratchTransform(R, v, 0.4), 0, 0.9); const ns = v ? [1568, 1976, 2349, 3136] : [1318, 1760, 2093];
  ns.forEach((f, i) => glassNote(o, 0.28 + i * 0.08, f, 0.4, 0.3)); sub808(o, 0.25, 150, 40, 0.6, 0.85, 2.5); if (v) add(o, airhorn(0.4, 466, R, [[0, 0.3]]), 0.3, 0.5); return o;
});

// ---------------------------------------------------------------- v4 one-shot SFX (crew overdrive, upper mini-flipper, cross-shot)
def('odcharge', 'main', 1, 0.7, (v, R) => { // overdrive meter hits 100%: short rising coil whine + crystal ping
  const o = mk(0.42); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = 280 + 980 * (t / 0.42); ph += fq / SR; o[i] = sat(Math.sin(TAU * ph) + 0.25 * Math.sin(TAU * ph * 2), 1.3) * 0.42 * sm(t / 0.02) * sm((0.42 - t) / 0.08); }
  glassNote(o, 0.28, 1760, 0.28, 0.35); return o;
});
def('overdrive', 'main', 1, 0.95, (v, R) => { // crew overdrive trigger: power-up riser + solenoid slam + scratch + 808
  const o = mk(1.05); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = 140 + 720 * Math.min(1, t / 0.35); ph += fq / SR; o[i] += sat(Math.sin(TAU * ph) + 0.3 * ((ph % 1) * 2 - 1), 1.5) * 0.38 * sm(t / 0.015) * Math.exp(-Math.max(0, t - 0.4) / 0.28); }
  noiseBurst(o, 0, 0.03, 0.8, 1600, 0.8, 2, R, 0.004); sub808(o, 0.02, 170, 42, 0.55, 0.85, 2.4);
  add(o, scratchTransform(R, 1, 0.35), 0.18, 0.55); glassNote(o, 0.32, 1318, 0.35, 0.28); glassNote(o, 0.42, 1976, 0.32, 0.22); return o;
});
def('odend', 'main', 1, 0.8, (v, R) => { // overdrive end: short falling whoosh + tape dip
  const o = mk(0.55); let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / SR, fq = 900 * Math.exp(-t / 0.22); ph += fq / SR; o[i] = sat(Math.sin(TAU * ph), 1.2) * 0.4 * sm(t / 0.01) * Math.exp(-t / 0.2); }
  const f = SVF();
  for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] += f(R() * 2 - 1, 2400 * Math.exp(-t / 0.25) + 300, 1.1, 0) * 0.35 * sm(t / 0.02) * Math.exp(-t / 0.16); }
  return o;
});
def('miniflip', 'main', 2, 0.7, (v, R) => { // upper mini-flipper snap: tight plastic clack + spring tick
  const o = mk(0.12), p = 1 + v * 0.08;
  noiseBurst(o, 0, 0.008, 0.9, 3200 * p, 1.1, 2, R, 0.002);
  modal(o, 0, [[780 * p, 0.025, 0.7], [1680 * p, 0.016, 0.35], [240, 0.03, 0.4]]);
  return o;
});
def('crossshot', 'main', 1, 0.9, (v, R) => { // upper cross-shot: bright chime pair + sparkle + light 808
  const o = mk(0.7); glassNote(o, 0, 1568, 0.4, 0.45); glassNote(o, 0.07, 2093, 0.38, 0.4); glassNote(o, 0.14, 2637, 0.32, 0.28);
  for (let k = 0; k < 6; k++) modal(o, 0.16 + R() * 0.25, [[4800 + R() * 3000, 0.025, 0.08]]);
  sub808(o, 0, 150, 50, 0.22, 0.45, 2.2); return o;
});


// ---------------------------------------------------------------- v6 authentic junkie SFX (lighter flick, bong rumble, spray can, $JROK rain chime)
def('lighter', 'main', 3, 0.82, (v, R) => { // crisp lighter flick + warm butane ignition
  const o = mk(0.36); lighterFlick(o, 0.0, R, 0.95);
  if (v === 2) lighterFlick(o, 0.11, R, 0.65); // double-flick variant
  return o;
});
def('bong', 'main', 3, 0.85, (v, R) => { // deep bubbling bong rumble
  const o = mk(0.95); bongRumble(o, 0.0, 0.88, R, 0.98, 0.9 + v * 0.08);
  sub808(o, 0.02, 92, 42, 0.45, 0.55, 1.8); return o;
});
def('spray', 'main', 3, 0.76, (v, R) => { // graffiti spray-can rattle + smooth hiss
  const o = mk(0.44); sprayCan(o, 0.0, 0.4, R, 0.95); return o;
});
def('a_rain', 'acid', 4, 0.78, (v, R) => { // Acid Trip $JROK rain crystal catch: liquid chime + stereo echo
  const f = [1174.7, 1318.5, 1568.0, 1760.0][v % 4], o = mk(0.55);
  glassNote(o, 0, f, 0.45, 0.24); glassNote(o, 0.05, f * 1.5, 0.3, 0.26);
  bongRumble(o, 0.0, 0.18, R, 0.35, 1.35 + v * 0.1);
  return pingpong(o, o.slice(), 0.14, 0.21, 0.35, 2600, 0.45, 0.4);
}, 0.45);

// ---------------------------------------------------------------- public API
function render(name, v) {
  const d = DEFS[name]; if (!d) throw new Error('no sound ' + name);
  v = v | 0; const R = rng(hash(name) * 131 + v * 7919 + 1); let out = d.fn(v, R); if (!Array.isArray(out)) out = [out];
  return fin(out, d.peak, d.tail ? Math.min(0.12, d.tail * 0.2) : 0.025);
}
const PLAN = []; for (const k in DEFS) for (let v = 0; v < DEFS[k].n; v++) PLAN.push([k, v, DEFS[k].group]);
const API = { SR, DEFS, PLAN, render, rng, groups: { main: Object.keys(DEFS).filter(k => DEFS[k].group === 'main'), acid: Object.keys(DEFS).filter(k => DEFS[k].group === 'acid') } };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.HJ_SFX = API;
})(typeof window !== 'undefined' ? window : globalThis);
