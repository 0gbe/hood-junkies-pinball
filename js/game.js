/* HOOD JUNKIES PINBALL — vanilla JS / canvas. In the trap, we trust. 💊💉
   Fan game built from hoodjunkies.world lore. Logical playfield 600 x 1100, HUD 170 on top. */
(() => {
'use strict';

// ---------------------------------------------------------------- constants
const LW = 600, HUD = 170, TH = 1100, LH = HUD + TH;
const GRAV = 1650, BALL_R = 11, MAX_SPEED = 3000;
const TICK = 1 / 120, SUBSTEPS = 10;
const LIME = '#ccff00', LIME_DIM = '#8fb000', INK = '#050605', SOOT = '#0d0f0c', GRIME = '#1a1d17',
      PAPER = '#d9d2b6', RUST = '#7a3b1d', DANGER = '#ff4d3d', PINK = '#ff3fd8', CYAN = '#22e6ff',
      PURPLE = '#a74dff', GOLD = '#ffc531', DIAMOND = '#9ff4ff';
const FONT = '"Velum Stroke", "Arial Black", Impact, sans-serif';
const BODY = '"Space Grotesk", "Arial", sans-serif';
const UI_FONT = '"Arial Narrow","Helvetica Neue",Arial,sans-serif';
function uiFont(sz, w = 800) { return `${w} ${sz}px ${UI_FONT}`; }

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function fitFont(c, text, size, maxW, family = FONT) { c.font = `${size}px ${family}`; const w = c.measureText(text).width; if (w > maxW) c.font = `${Math.floor(size * maxW / w)}px ${family}`; }
const fmt = n => Math.floor(n).toLocaleString('en-US');

// ---------------------------------------------------------------- characters (user-supplied art)
// Display names are game nicknames (descriptive placeholders), not official lore names.
const CHARS = [
  { key: 'char1_pink_cap_beard', nick: 'PINK CAP', color: CYAN,
    mode: 'FIRE THE BURNERS', desc: 'Hit the stoves 20x', line: 'Firing the burners…' },
  { key: 'char2_red_hat_flower', nick: 'DAISY', color: LIME,
    mode: 'NULL GANG: GHOST RUN', desc: 'Hit the ghost shot 4x', line: 'Show up and vanish.' },
  { key: 'char3_pepe_cash_fist', nick: 'CASH FIST', color: GOLD,
    mode: 'RICH FIENZ: STACK IT', desc: 'Stack 15 rocks & shots', line: 'Stack as a crew so the whole block eats.' },
  { key: 'char4_purple_flattop', nick: 'FLATTOP', color: PURPLE,
    mode: 'PACK RUNNERZ: EVERY ANGLE', desc: 'Hit all 5 shots', line: 'Every angle, all hustle.' },
  { key: 'char5_green_hair_cup', nick: 'LEAN', color: PINK,
    mode: 'SMOKE IT ALL', desc: '2-ball, 6 shots, 2x score', line: 'You smoke what you cook.' },
];

// ---------------------------------------------------------------- assets
const IMG = {};
const assetList = {
  logo: 'assets/game/brand_stickers_logo.png', rock: 'assets/game/jrok-rock.png', wordmark: 'assets/game/wordmark.png',
  playfield: 'assets/game/playfield_v6.webp', backglass: 'assets/game/backglass_v5.webp', acid: 'assets/game/acid_v6.webp',
};
CHARS.forEach((c, i) => {
  assetList['p' + i] = `assets/game/${c.key}.jpg`;
  assetList['cut' + i] = `assets/game/${c.key}_cut.png`;
  assetList['face' + i] = `assets/game/face${i + 1}.png`;
});
function loadAssets() {
  const ps = Object.entries(assetList).map(([k, src]) => new Promise(res => {
    const data = window.HJ_ASSETS && window.HJ_ASSETS[k];
    const im = new Image(); im.onload = () => { IMG[k] = im; res(); };
    im.onerror = () => { if (data && im.src !== src && !im.dataset.fb) { im.dataset.fb = 1; im.src = src; } else { IMG[k] = null; res(); } };
    im.src = data || src;
  }));
  if (window.HJ_FONT_URL && window.FontFace) {
    ps.push(new FontFace('Velum Stroke', `url(${window.HJ_FONT_URL})`).load()
      .then(f => document.fonts.add(f)).catch(() => {}));
  }
  return Promise.all(ps);
}

// ---------------------------------------------------------------- audio (all synthesized)
const Audio = (() => {
  // ============================================================ custom Hood Junkies SFX engine
  // SFX ONLY: no song, no beat, no loop, no drone. Every sound is a one-shot event.
  // Sound buffers are synthesized by js/sounds.js (HJ_SFX) in small idle slices, turned into AudioBuffers on first
  // use, and played through: [dry | acid FX chain] -> bus -> compressor -> brickwall limiter -> master -> speakers.
  // If a buffer isn't ready (or synthesis fails) the old procedural oscillator voice plays instead.
  let ac = null, master = null, bus = null, comp = null, lim = null, noiseBuf = null, analyser = null;
  let muted = false, acidOn = false, acidChain = null;
  const SFXLIB = (typeof window !== 'undefined' && window.HJ_SFX) || null;
  const CACHE = {}, BUFS = {}, lastPlay = {}, lastVar = {};
  const stats = { played: 0, fallback: 0, skipped: 0, muted: 0, active: 0, maxActive: 0, byName: {}, acidNodesLive: 0, acidChains: 0, errors: 0, rendered: 0, renderMs: 0 };
  const evlog = [];
  // ---- background synthesis in idle slices: main-table sounds first, then the bonus stage
  const FIRST = ['ui', 'start', 'flipper', 'launch', 'spring', 'bumper', 'sling', 'wall', 'drop', 'punch', 'rock', 'lane', 'thump', 'saucer', 'ramp', 'drain', 'horn', 'mode', 'jackpot', 'levelup', 'save', 'gameover'];
  const rank = a => a[2] === 'main' ? FIRST.indexOf(a[0]) : 100;
  const queue = SFXLIB ? SFXLIB.PLAN.slice().sort((a, b) => rank(a) - rank(b) || a[1] - b[1]) : [];
  let pumpT = null;
  const HEAVY = { a_in: 1, a_out: 1, a_jackpot: 1, a_rock: 1, a_thump: 1, gameover: 1 }; // 30-90ms each: never synthesize these mid-play (frame hitch on phones)
  function pump() {
    pumpT = null; if (!queue.length) return;
    if (queue[0] && HEAVY[queue[0][0]] && typeof G !== 'undefined' && G.mode === 'play' && !(G.acidNext && G.score > G.acidNext * 0.6)) { const j = queue.findIndex(q => !HEAVY[q[0]]); if (j < 0) { pumpT = setTimeout(pump, 600); return; } queue.unshift(queue.splice(j, 1)[0]); }
    const t0 = performance.now();
    do { const [n, v] = queue.shift(); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } } while (queue.length && performance.now() - t0 < 4 && !(HEAVY[queue[0][0]] && typeof G !== 'undefined' && G.mode === 'play'));
    stats.renderMs += performance.now() - t0;
    pumpT = setTimeout(pump, 16);
  }
  function startSynth() { if (!pumpT && queue.length) pumpT = setTimeout(pump, 40); }
  // Core sounds (first flip / bumper / sling / launch / menu click...) are rendered right away on the first gesture so the very
  // first hit on a slow phone already plays the real custom sound instead of the fallback beep.
  const CORE = { flipper: 1, bumper: 1, sling: 1, launch: 1, ui: 1, start: 1, rock: 1, wall: 1 };
  let coreDone = false;
  function renderCore() {
    if (coreDone || !SFXLIB) return; coreDone = true;
    for (let i = queue.length - 1; i >= 0; i--) { const [n, v] = queue[i]; if (!CORE[n]) continue; queue.splice(i, 1); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } }
  }

  // ---- iPhone / iPad sound unlock -----------------------------------------------------------------------------------------------------
  // iOS plays Web Audio in the "ambient" audio session, which the side Ring/Silent switch mutes (HTML <audio> is not muted). Two fixes, both applied:
  //  (a) ask for the "playback" session: navigator.audioSession.type = 'playback' (Safari 16.4+ / iOS 16.4+);
  //  (b) on iOS, start a tiny silent <audio> clip (plays inline, not muted) inside the tap, which moves the page onto the media channel on older iOS.
  // The silent clip is one-shot (0.1 s, not a loop, not music) and is only restarted after returning from the background / an interruption.
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const SILENT_WAV = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
  let silEl = null, silPlays = 0, unlocked = false, gestures = 0, resumes = 0;
  function iosPlayback(force) {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!IOS) return;
    try {
      if (!silEl) {
        const a = document.createElement('audio'); a.id = 'hj-ios-silent'; a.src = SILENT_WAV; a.preload = 'auto';
        a.setAttribute('playsinline', ''); a.setAttribute('webkit-playsinline', ''); a.playsInline = true; a.muted = false; a.volume = 1;
        a.setAttribute('aria-hidden', 'true'); a.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
        (document.body || document.documentElement).appendChild(a); silEl = a;
      }
      // first tap: always play it (inside the gesture). Later taps: only if the session may have been lost (force) — never overlap a playing clip.
      if (silEl.paused && (force || silPlays === 0)) { silPlays++; const pr = silEl.play(); if (pr && pr.catch) pr.catch(() => { silPlays--; }); }
    } catch (e) {}
  }
  function silentTick() { // iOS unlock: a 1-sample silent buffer started synchronously inside the gesture
    try { const sb = ac.createBuffer(1, 1, ac.sampleRate || 22050), s = ac.createBufferSource(); s.buffer = sb; s.connect(ac.destination); s.start(0); } catch (e) {}
  }
  function wake() { // resume from 'suspended' or iOS 'interrupted'
    if (!ac || ac.state === 'running' || ac.state === 'closed') return;
    resumes++;
    try { const p = ac.resume(); if (p && p.then) p.then(() => {}, () => {}); } catch (e) {}
    if (ac.state === 'interrupted') { const c = ac; setTimeout(() => { if (ac === c && c.state === 'interrupted') { try { const q = c.suspend(); (q && q.then ? q : Promise.resolve()).then(() => c.resume()).catch(() => {}); } catch (e) {} } }, 250); }
  }
  // Called synchronously from every gesture (touchstart, touchend, pointerup, click, keydown, and the canvas touch handlers).
  function gesture(fromGesture) {
    gestures += fromGesture ? 1 : 0;
    if (fromGesture) iosPlayback(false);
    if (ac && ac.state === 'closed') { ac = null; master = null; }
    if (!ac) { if (fromGesture) init(); return; }
    wake();
    if (fromGesture && !unlocked) { unlocked = true; silentTick(); }
  }
  function init() {
    iosPlayback(false); renderCore();
    if (ac) { wake(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      bus = ac.createGain(); bus.gain.value = 1;
      comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.15;
      lim = ac.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
      // last-resort soft clipper: linear to 0.7, then a smooth knee that can never exceed 0.95
      const clip = ac.createWaveShaper(), cv = new Float32Array(2049); for (let i = 0; i < cv.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); cv[i] = (a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)) * (x < 0 ? -1 : 1); } clip.curve = cv;
      const warm = ac.createBiquadFilter(); warm.type = 'highshelf'; warm.frequency.value = 6000; warm.gain.value = -3.8;
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.74;
      bus.connect(comp); comp.connect(lim); lim.connect(clip); clip.connect(warm); warm.connect(master); master.connect(ac.destination);
      analyser = ac.createAnalyser(); analyser.fftSize = 2048; master.connect(analyser);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // iOS/Safari unlock: resume + a silent one-sample buffer inside the gesture
      try { ac.resume(); } catch (e) {}
      silentTick(); unlocked = true;
      try { ac.addEventListener('statechange', () => { if (ac && ac.state !== 'running' && ac.state !== 'closed' && !document.hidden) setTimeout(() => { if (ac && ac.state !== 'running' && !document.hidden) wake(); }, 300); }); } catch (e) {}
    } catch (e) { ac = null; }
    startSynth();
  }
  const ok = () => ac && ac.state !== 'closed';
  // ---- play a synthesized one-shot. opts: v (variant), gain, rate, jit (pitch jitter), gap (rate limit s), prio (2 = never dropped)
  function getBuf(name, v) {
    const key = name + '#' + v; let b = BUFS[key]; if (b) return b;
    const arr = CACHE[name] && CACHE[name][v]; if (!arr) return null;
    b = ac.createBuffer(arr.length, arr[0].length, SFXLIB.SR); for (let c = 0; c < arr.length; c++) { if (b.copyToChannel) b.copyToChannel(arr[c], c); else b.getChannelData(c).set(arr[c]); }
    CACHE[name][v] = 0; // the AudioBuffer owns the samples now (halves memory)
    return (BUFS[key] = b);
  }
  function play(name, o) {
    o = o || {};
    if (!ok() || !SFXLIB) return false;
    const now = ac.currentTime, key = o.key || name; if (o.gap && now - (lastPlay[key] || -9) < o.gap) { stats.skipped++; return true; }
    if (stats.active >= (o.prio >= 2 ? 40 : 26)) { stats.skipped++; return true; }
    const nv = SFXLIB.DEFS[name].n; let v = o.v;
    if (v == null) { do { v = Math.floor(Math.random() * nv); } while (nv > 1 && v === lastVar[name]); }
    lastVar[name] = v;
    const buf = getBuf(name, v % nv); if (!buf) return false;
    lastPlay[key] = now; stats.played++; stats.byName[name] = (stats.byName[name] || 0) + 1; evlog.push(name); if (evlog.length > 400) evlog.shift();
    if (muted) { stats.muted++; return true; }
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - 0.5) * (o.jit == null ? 0.07 : o.jit));
    g.gain.value = (o.gain == null ? 1 : o.gain) * (1 + (Math.random() - 0.5) * 0.16);
    src.connect(g); g.connect(o.dry ? bus : (acidOn && acidChain ? acidChain.input : bus));
    stats.active++; stats.maxActive = Math.max(stats.maxActive, stats.active);
    src.onended = () => { stats.active--; try { src.disconnect(); g.disconnect(); } catch (e) {} };
    try { src.start(); } catch (e) { stats.active--; stats.errors++; }
    return true;
  }
  // ---- bonus-stage FX chain: slow flanger + wobbling echo. Created on entry, torn down (and every node disconnected) after exit.
  function makeAcidChain() {
    const nodes = [], oscs = []; const N = n => { nodes.push(n); stats.acidNodesLive++; return n; };
    const input = N(ac.createGain());
    input.connect(bus);                                              // dry
    const fl = N(ac.createDelay(0.03)); fl.delayTime.value = 0.004; // flanger
    const fo = N(ac.createOscillator()), fg = N(ac.createGain()); fo.frequency.value = 0.23; fg.gain.value = 0.0028; fo.connect(fg); fg.connect(fl.delayTime); oscs.push(fo);
    const fw = N(ac.createGain()); fw.gain.value = 0.3; input.connect(fl); fl.connect(fw); fw.connect(bus);
    const ec = N(ac.createDelay(1.2)); ec.delayTime.value = 0.34;   // tape-wobble echo
    const eo = N(ac.createOscillator()), eg = N(ac.createGain()); eo.frequency.value = 0.55; eg.gain.value = 0.006; eo.connect(eg); eg.connect(ec.delayTime); oscs.push(eo);
    const lp = N(ac.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 2200; const fb = N(ac.createGain()); fb.gain.value = 0.34; const ew = N(ac.createGain()); ew.gain.value = 0.28;
    input.connect(ec); ec.connect(lp); lp.connect(fb); fb.connect(ec); lp.connect(ew); ew.connect(bus);
    oscs.forEach(o => o.start());
    stats.acidChains++;
    return { input, fw, ew, fb, oscs, nodes, dead: false };
  }
  function killAcidChain(ch) { // fade the wet tails, then stop LFOs and disconnect everything
    if (!ch || ch.dead) return; const t = ac.currentTime;
    try { ch.fw.gain.setTargetAtTime(0, t, 0.4); ch.ew.gain.setTargetAtTime(0, t, 0.5); ch.fb.gain.setTargetAtTime(0, t, 0.25); } catch (e) {}
    setTimeout(() => { ch.dead = true; ch.oscs.forEach(o => { try { o.stop(); } catch (e) {} }); ch.nodes.forEach(n => { try { n.disconnect(); } catch (e) {} stats.acidNodesLive--; }); }, 4600);
  }
  // ---- procedural fallback voices (only used if a synthesized buffer isn't ready or the engine failed)
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function fbKick(t, vol, f0, f1, dec) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.12); env(g, t, 0.003, vol, dec); o.connect(g); g.connect(bus); o.start(t); o.stop(t + dec + 0.05); }
  function fbNoise(t, dur, vol, hp, bp) { const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = bp ? 'bandpass' : 'highpass'; f.frequency.value = bp || hp; const g = ac.createGain(); env(g, t, 0.001, vol, dur); s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); }
  function fbTone(t, type, f, dur, vol, f2) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); env(g, t, 0.005, vol, dur); o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05); }
  const FB = {
    flipper() { const t = ac.currentTime; fbNoise(t, 0.05, 0.25, 2500); fbTone(t, 'square', 120, 0.04, 0.08, 60); },
    bumper() { const t = ac.currentTime; fbKick(t, 0.6, 220, 60, 0.18); fbTone(t, 'square', 600, 0.07, 0.07, 300); },
    sling() { const t = ac.currentTime; fbNoise(t, 0.06, 0.3, 0, 1800); fbKick(t, 0.4, 180, 70, 0.1); },
    wall() { const t = ac.currentTime; fbNoise(t, 0.03, 0.08, 0, 900); },
    target() { const t = ac.currentTime; fbTone(t, 'square', 880, 0.08, 0.1, 440); fbNoise(t, 0.05, 0.2, 4000); },
    rock() { const t = ac.currentTime; fbTone(t, 'triangle', 1318, 0.08, 0.16); fbTone(t + 0.06, 'triangle', 1975, 0.16, 0.14); },
    lane() { const t = ac.currentTime; fbTone(t, 'sine', 660, 0.12, 0.15, 990); },
    ramp() { const t = ac.currentTime; fbTone(t, 'sawtooth', 200, 0.9, 0.06, 1200); fbNoise(t, 0.9, 0.05, 3000); },
    thump() { const t = ac.currentTime; fbKick(t, 0.8, 120, 38, 0.5); },
    big() { const t = ac.currentTime; fbKick(t, 0.9, 160, 40, 0.6); [0, .08, .16, .24].forEach((d, i) => fbTone(t + d, 'square', [784, 988, 1175, 1568][i], 0.12, 0.08)); },
    tick() { fbTone(ac.currentTime, 'square', 1500, 0.02, 0.05); },
    drain() { const t = ac.currentTime; fbKick(t, 0.9, 82, 30, 1.0); fbTone(t, 'sawtooth', 300, 0.8, 0.06, 80); },
  };
  const FBMAP = { flipper: 'flipper', bumper: 'bumper', sling: 'sling', wall: 'wall', drop: 'target', punch: 'target', rock: 'rock', lane: 'lane', ramp: 'ramp', saucer: 'thump', thump: 'thump', launch: 'thump', spring: 'tick', drain: 'drain', horn: 'big', jackpot: 'big', levelup: 'big', ui: 'tick', start: 'big', gameover: 'drain', save: 'thump', mode: 'big' };
  function ev(name, o) {
    try {
      if (!ok()) return;
      if (play(name, o)) return;
      // fallback voice
      const g = name.replace(/^a_/, ''); const f = FB[FBMAP[g] || 'thump']; if (f && !muted && !(o && o.gap && ac.currentTime - (lastPlay['fb_' + g] || -9) < o.gap)) { lastPlay['fb_' + g] = ac.currentTime; stats.fallback++; f(); }
    } catch (e) { stats.errors++; }
  }
  const rv = n => Math.floor(Math.random() * n);
  const S = {
    flipper(i) { ev(acidOn ? 'a_flip' : 'flipper', { v: (i ? 1 : 0) + 2 * rv(acidOn ? 2 : 3), key: 'flip' + (i ? 1 : 0), gap: 0.03, prio: 2, jit: 0.05 }); },
    bumper(i) { ev(acidOn ? 'a_bumper' : 'bumper', { v: (i == null ? rv(3) : i % 3) + 3 * rv(2), gap: 0.045, jit: 0.04 }); },
    sling() { ev(acidOn ? 'a_sling' : 'sling', { gap: 0.09, prio: 1 }); },
    wall(v) { ev(acidOn ? 'a_wall' : 'wall', { gain: clamp(v / 2500, 0.25, 1), gap: 0.07 }); },
    target(kind) { if (acidOn) ev('a_zap', { gap: 0.05, prio: 1 }); else ev(kind === 'punch' ? 'punch' : 'drop', { gap: 0.05, prio: 1 }); },
    rock() { ev(acidOn ? 'a_rock' : 'rock', { gap: 0.04, prio: 1 }); },
    lane(i) { ev('lane', { v: (i || 0) % 4, gap: 0.06, prio: 1, jit: 0.04 }); },
    ramp() { ev('ramp', { prio: 1, gap: 0.2 }); },
    saucer() { ev(acidOn ? 'a_saucer' : 'saucer', { prio: 1, gap: 0.15 }); },
    thump() { ev(acidOn ? 'a_thump' : 'thump', { prio: 1, gap: 0.1 }); },
    launch(p) { ev('launch', { gain: 0.6 + 0.4 * clamp(p, 0, 1), rate: 0.92 + 0.16 * clamp(p, 0, 1), prio: 2, jit: 0.03 }); },
    spring(p) { if (Math.abs(p - (S._sp || 0)) < 0.07) return; S._sp = p; ev('spring', { v: Math.min(3, Math.floor(p * 4)), rate: 0.85 + 0.5 * p, gain: 0.5 + 0.4 * p, gap: 0.05, jit: 0.02 }); },
    drain() { ev('drain', { prio: 2, jit: 0.02, gap: 0.4 }); },
    horn() { ev(acidOn ? 'a_jackpot' : 'horn', { prio: 2, jit: 0.02, gap: 0.25 }); },
    mode() { ev('mode', { prio: 2, jit: 0.02, gap: 0.25 }); },
    jackpot() { ev(acidOn ? 'a_jackpot' : 'jackpot', { prio: 2, jit: 0.02, gap: 0.25 }); },
    levelup() { ev('levelup', { prio: 2, jit: 0.02, gap: 0.25 }); },
    save() { ev('save', { prio: 2, jit: 0.02, gap: 0.25 }); },
    tick() { ev('ui', { v: rv(2), gap: 0.03, prio: 2, jit: 0.03 }); },
    start() { ev('start', { prio: 2, jit: 0.01 }); },
    gameover() { ev('gameover', { prio: 2, jit: 0.01 }); },
    laced() { ev('a_in', { prio: 2, jit: 0.01, dry: true }); },
    comedown() { ev('a_out', { prio: 2, jit: 0.01, dry: true }); },
    acidTick(n) { ev('a_tick', { v: clamp(5 - n, 0, 5), prio: 2, jit: 0.01, gain: n <= 3 ? 1 : 0.8 }); },
    // v3 one-shots
    spin(k) { ev('spin', { v: (k || 0) % 4, gain: 0.7, gap: 0.035, prio: 1, jit: 0.05 }); },
    pull(p) { ev('pull', { v: Math.min(3, Math.floor(clamp(p, 0, 0.999) * 4)), gain: 0.6, gap: 0.08, jit: 0.03 }); },
    kickback() { ev('kickback', { prio: 2, jit: 0.02, gap: 0.2 }); },
    siren() { ev('siren', { prio: 1, jit: 0.02, gap: 0.5 }); },
    raidcash() { ev('raidcash', { prio: 2, jit: 0.02, gap: 0.25 }); },
    raidfail() { ev('raidfail', { prio: 1, jit: 0.02, gap: 0.25 }); },
    dmd(v) { ev('dmd', { v: (v || 0) % 3, gain: 0.6, gap: 0.12, prio: 1, jit: 0.02 }); },
    badge() { ev('badge', { prio: 2, jit: 0.01, gap: 0.3 }); },
    savetick(v) { ev('savetick', { v: clamp(v | 0, 0, 2), prio: 2, jit: 0.01, gap: 0.15 }); },
    skillshot(sup) { ev('skillshot', { v: sup ? 1 : 0, prio: 2, jit: 0.01, gap: 0.3 }); },
    odcharge() { ev('odcharge', { prio: 2, jit: 0.01, gap: 0.4 }); },
    overdrive() { ev('overdrive', { prio: 2, jit: 0.01, gap: 0.3 }); },
    odend() { ev('odend', { prio: 2, jit: 0.01, gap: 0.3 }); },
    miniflip() { ev('miniflip', { v: 0, prio: 2, jit: 0.04, gap: 0.05 }); },
    lighter() { ev('lighter', { prio: 1, jit: 0.03, gap: 0.08 }); },
    bong() { ev('bong', { prio: 1, jit: 0.03, gap: 0.18 }); },
    spray() { ev('spray', { prio: 1, jit: 0.04, gap: 0.12 }); },
    acidRain(v) { ev('a_rain', { v: (v || 0) % 4, prio: 1, jit: 0.04, gap: 0.04 }); },
    crossshot() { ev('crossshot', { prio: 2, jit: 0.02, gap: 0.2 }); },
  };
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  return {
    init, S, FB,
    acid(on) {
      if (on) { if (!ok()) { acidOn = true; return; } if (!acidChain || acidChain.dead) { try { acidChain = makeAcidChain(); } catch (e) { acidChain = null; stats.errors++; } } acidOn = true; }
      else { acidOn = false; if (acidChain) { killAcidChain(acidChain); acidChain = null; } }
    },
    get acidOn() { return acidOn; },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.9; return muted; },
    get muted() { return muted; },
    // test/debug hooks
    stats() { return { ...stats, queue: queue.length, state: ac ? ac.state : 'none', sampleRate: ac ? ac.sampleRate : 0, acidChain: !!acidChain, library: !!SFXLIB, ios: IOS, gestures, resumes, session: (typeof navigator !== 'undefined' && navigator.audioSession) ? navigator.audioSession.type : 'n/a', silentEl: silEl ? { plays: silPlays, paused: silEl.paused, muted: silEl.muted, volume: silEl.volume, inline: silEl.hasAttribute('playsinline') } : null, coreDone, masterGain: master ? master.gain.value : null }; },
    gesture, back() { if (document.hidden) return; try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {} if (IOS && silEl) iosPlayback(true); if (ac) wake(); },
    events: evlog,
    playTest(name, v) { return play(name, { v, prio: 2, jit: 0 }); },
    names() { return SFXLIB ? Object.keys(SFXLIB.DEFS) : []; },
    variants(n) { return SFXLIB.DEFS[n].n; },
    peak() { if (!analyser) return 0; const a = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(a); let p = 0; for (let i = 0; i < a.length; i++) p = Math.max(p, Math.abs(a[i])); return p; },
    ready() { return !queue.length; },
    renderAllNow() { while (queue.length) { const [n, v] = queue.shift(); try { (CACHE[n] = CACHE[n] || [])[v] = SFXLIB.render(n, v); stats.rendered++; } catch (e) { stats.errors++; } } },
    startSynth,
  };

})();

// ---------------------------------------------------------------- table geometry
const T = { segs: [], circs: [], flippers: [], drops: [], punches: [], bumpers: [], slings: [], arc: [] };
const SHOTS = ['lorbit', 'lramp', 'saucer', 'rramp', 'rorbit'];
const SHOT_NAME = { lorbit: 'LEFT CORNER', lramp: 'THE FURNACE', saucer: 'THE TRAP', rramp: 'THE KITCHEN', rorbit: 'RIGHT CORNER' };
const SHOT_POS = { lorbit: [47, 600], lramp: [143, 585], saucer: [280, 610], rramp: [417, 585], rorbit: [513, 600] };
const SAUCER = { x: 280, y: 560, r: 17 };
const LANES = [182, 247, 312, 377];     // H O O D top lane centres
const LANE_LETTERS = ['H', 'O', 'O', 'D'];
const ROCK_SPOTS = [[160, 640], [400, 640], [280, 700], [215, 440], [345, 440], [280, 190], [110, 420], [450, 420],
  [210, 760], [350, 760], [280, 430], [130, 300], [430, 300], [240, 620], [320, 620]];
const SAFE_SPOT = { x: 280, y: 660 };
// ramp paths (visual wireforms; ball is carried along them)
const RAMP_L = [[143, 505], [146, 430], [158, 330], [160, 262], [146, 222], [118, 210], [96, 232], [88, 300], [86, 420], [86, 560], [84, 680], [80, 790]];
const RAMP_R = RAMP_L.map(([x, y]) => [560 - x, y]);

function buildTable() {
  const seg = (ax, ay, bx, by, o = {}) => {
    const s = Object.assign({ type: 'seg', ax, ay, bx, by, r: 3, e: 0.45, f: 0.06, kind: 'wall', draw: 'rail', on: true, cool: 0 }, o);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); s.len = L; s.tx = dx / L; s.ty = dy / L;
    if (o.blockSide) { // one-way: normal points to the side that is blocked
      let nx = -s.ty, ny = s.tx; const [px, py] = o.blockSide;
      if ((px - ax) * nx + (py - ay) * ny < 0) { nx = -nx; ny = -ny; }
      s.nx = nx; s.ny = ny; s.oneWay = true;
    }
    T.segs.push(s); return s;
  };
  const poly = (pts, o) => { const out = []; for (let i = 0; i < pts.length - 1; i++) out.push(seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o)); return out; };
  const circ = (x, y, r, o = {}) => { const c = Object.assign({ type: 'circ', x, y, r, e: 0.5, kind: 'post', on: true, cool: 0, flash: 0 }, o); T.circs.push(c); return c; };

  // outer shell: left wall, top arc, right wall (shooter lane outer)
  const arc = [];
  for (let i = 0; i <= 56; i++) { const a = Math.PI + (i / 56) * Math.PI; arc.push([300 + 280 * Math.cos(a), 300 + 280 * Math.sin(a)]); }
  T.arc = arc;
  poly([[20, 1120], [20, 300]], { r: 4, e: 0.4 });
  poly(arc, { r: 4, e: 0.4, draw: 'arc' });
  poly([[580, 300], [580, 1120]], { r: 4, e: 0.35 });
  // shooter lane inner wall + plunger floor + one-way gate
  seg(540, 1120, 540, 336, { r: 4, e: 0.3 });
  T.plunger = seg(542, 1052, 578, 1052, { r: 4, e: 0.05, f: 0.5, kind: 'plunger', draw: 'none' });
  T.gate = seg(541, 334, 579, 290, { r: 3, e: 0.35, blockSide: [520, 290], draw: 'gate' });
  // orbit corridors
  seg(76, 560, 76, 282, { r: 5, draw: 'guide' });
  seg(484, 560, 484, 340, { r: 5, draw: 'guide' });
  // orbit exit one-way deflectors (block balls coming DOWN the corridor, let shots go UP)
  seg(22, 566, 70, 616, { r: 4, e: 0.3, blockSide: [30, 540], draw: 'gate' });
  seg(538, 566, 490, 616, { r: 4, e: 0.3, blockSide: [530, 540], draw: 'gate' });
  // top lane dividers
  [150, 215, 280, 345, 410].forEach(x => seg(x, 96, x, 140, { r: 4, draw: 'post' }));
  // ramp entrances (with peaked roofs so nothing can rest on top)
  [[118, 168], [392, 442]].forEach(([a, b], i) => {
    const m = (a + b) / 2;
    seg(a, 548, a, 492, { r: 5, draw: 'guide' }); seg(b, 548, b, 492, { r: 5, draw: 'guide' });
    seg(a, 492, m, 466, { r: 5, draw: 'guide' }); seg(m, 466, b, 492, { r: 5, draw: 'guide' });
  });
  // inlane / outlane guides
  poly([[60, 782], [60, 905], [188, 978]], { r: 4, draw: 'guide' });
  poly([[500, 782], [500, 905], [372, 978]], { r: 4, draw: 'guide' });
  // slingshots: vertical back, bottom, kicking face
  const slingL = [[100, 792], [100, 876], [164, 922]], slingR = [[460, 792], [460, 876], [396, 922]];
  [slingL, slingR].forEach((p, i) => {
    seg(p[0][0], p[0][1], p[1][0], p[1][1], { r: 5, draw: 'sling' });
    seg(p[1][0], p[1][1], p[2][0], p[2][1], { r: 5, draw: 'sling' });
    const k = seg(p[2][0], p[2][1], p[0][0], p[0][1], { r: 5, e: 0.6, kind: 'sling', draw: 'slingface', side: i });
    k.flash = 0; T.slings.push(k);
  });
  // drop targets J R O K on left wall, punch (clock-in) standups on right wall
  for (let i = 0; i < 4; i++) T.drops.push(seg(35, 632 + i * 32, 35, 656 + i * 32, { r: 6, e: 0.3, kind: 'drop', draw: 'drop', idx: i }));
  for (let i = 0; i < 3; i++) T.punches.push(seg(525, 622 + i * 42, 525, 650 + i * 42, { r: 6, e: 0.35, kind: 'punch', draw: 'punch', idx: i, lit: false }));
  // pop bumpers = the stoves
  [[205, 238], [355, 238], [280, 322]].forEach(([x, y], i) => T.bumpers.push(circ(x, y, 27, { kind: 'bumper', e: 0.9, idx: i })));
  // flippers
  const mk = (side, px, py) => ({ side, px, py, len: 74, r0: 12.5, r1: 6.5,
    rest: side === 0 ? 0.52 : Math.PI - 0.52, up: side === 0 ? -0.46 : Math.PI + 0.46, a: 0, w: 0, held: false });
  T.flippers = [mk(0, 195, 992), mk(1, 365, 992)];
  T.flippers.forEach(f => f.a = f.rest);
}

// ---------------------------------------------------------------- physics
function hitSeg(b, s) {
  const abx = s.bx - s.ax, aby = s.by - s.ay;
  let t = ((b.x - s.ax) * abx + (b.y - s.ay) * aby) / (s.len * s.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = s.ax + abx * t, qy = s.ay + aby * t; let dx = b.x - qx, dy = b.y - qy;
  const R = b.r + s.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  if (s.oneWay && ((b.x - s.ax) * s.nx + (b.y - s.ay) * s.ny) < 0) return;
  let d = Math.sqrt(d2), nx, ny;
  if (d < 1e-6) { nx = s.oneWay ? s.nx : -s.ty; ny = s.oneWay ? s.ny : s.tx; d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  resolve(b, nx, ny, 0, 0, s.e, s.f, s);
}
function hitCirc(b, c) {
  let dx = b.x - c.x, dy = b.y - c.y; const R = b.r + c.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  let d = Math.sqrt(d2), nx, ny; if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  resolve(b, nx, ny, 0, 0, c.e, 0.05, c);
}
let FLIP_PASS = 0; // collision iteration inside the substep (feel tweaks run once per substep)
function it_first(b) { return FLIP_PASS === 0; }
function hitFlipper(b, f) {
  const ca = Math.cos(f.a), sa = Math.sin(f.a), tx = f.px + ca * f.len, ty = f.py + sa * f.len;
  const abx = tx - f.px, aby = ty - f.py;
  let t = ((b.x - f.px) * abx + (b.y - f.py) * aby) / (f.len * f.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = f.px + abx * t, qy = f.py + aby * t; const rr = f.r0 + (f.r1 - f.r0) * t;
  let dx = b.x - qx, dy = b.y - qy; const R = b.r + rr, d2 = dx * dx + dy * dy;
  if (d2 >= R * R) return;
  let d = Math.sqrt(d2), nx, ny; if (d < 1e-6) { nx = -sa; ny = ca; if (ny > 0) { nx = -nx; ny = -ny; } d = 0; } else { nx = dx / d; ny = dy / d; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  // surface velocity of the flipper at contact point
  const rx = qx - f.px, ry = qy - f.py; const svx = -f.w * ry, svy = f.w * rx;
  resolve(b, nx, ny, svx, svy, 0.35, 0.12, f);
  if (it_first(b)) flipperFeel(b, f, t, nx, ny);
  if (f.held || f.w !== 0) b.lastFlip = G.time;
}
function resolve(b, nx, ny, svx, svy, e, fr, obj) {
  const rvx = b.vx - svx, rvy = b.vy - svy; const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;
  // restitution along the normal, Coulomb friction (proportional to the normal impulse → substep-independent)
  const ee = -vn < 60 ? 0 : e; // kill micro-bounces on resting contact
  const jn = -(1 + ee) * vn;
  let nvx = rvx + jn * nx, nvy = rvy + jn * ny;
  const tx = -ny, ty = nx, vt = nvx * tx + nvy * ty, dvt = Math.min(Math.abs(vt), fr * jn) * Math.sign(vt);
  if (ny < -0.96 && obj && obj.kind !== 'plunger' && obj.type !== undefined) {
    // balanced on top of a post/peak: no static friction + a tiny nudge so nothing can ever perch there
    nvx += dvt * tx; nvy += dvt * ty;
    if (Math.abs(nvx) < 10) nvx += (b.x >= (obj.x !== undefined ? obj.x : (obj.ax + obj.bx) / 2) ? 1 : -1) * 30;
  }
  b.vx = nvx + svx; b.vy = nvy + svy;
  if (obj && obj.kind) onContact(b, obj, -vn, nx, ny);
}
function ballBall(a, c) {
  let dx = c.x - a.x, dy = c.y - a.y; const R = a.r + c.r, d2 = dx * dx + dy * dy;
  if (d2 >= R * R || d2 < 1e-9) return;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, p = (R - d) / 2;
  a.x -= nx * p; a.y -= ny * p; c.x += nx * p; c.y += ny * p;
  const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny; if (rv >= 0) return;
  const j = -(1 + 0.9) * rv / 2; a.vx -= j * nx; a.vy -= j * ny; c.vx += j * nx; c.vy += j * ny;
}
function stepFlippers(h) {
  for (const f of T.flippers) {
    const target = f.held ? f.up : f.rest, dir = Math.sign(target - f.a);
    const speed = f.held ? 26 : 17;
    if (Math.abs(target - f.a) < 1e-4) { f.w = 0; continue; }
    let na = f.a + dir * speed * h;
    if ((dir > 0 && na > target) || (dir < 0 && na < target)) { na = target; }
    f.w = (na - f.a) / h; f.a = na;
  }
}
function physicsTick() {
  const h = TICK / SUBSTEPS;
  const balls = G.balls, TT = G.acid ? TA : T; // bonus table swaps in its own (real) collision geometry; flippers are shared
  for (let s = 0; s < SUBSTEPS; s++) {
    stepFlippers(h);
    for (const b of balls) {
      if (b.state !== 'play') continue;
      const px = b.x, py = b.y;
      b.vy += GRAV * h;
      b.x += b.vx * h; b.y += b.vy * h;
      for (let it = 0; it < 2; it++) {
        for (const sg of TT.segs) if (sg.on) hitSeg(b, sg);
        for (const c of TT.circs) if (c.on) hitCirc(b, c);
        FLIP_PASS = it;
        for (const f of T.flippers) { if (f.mini && G.acid) continue; hitFlipper(b, f); }
      }
      const sp = Math.hypot(b.vx, b.vy); if (sp > MAX_SPEED) { b.vx *= MAX_SPEED / sp; b.vy *= MAX_SPEED / sp; }
      if (G.acid) acidSensors(b, px, py); else { sensors(b, px, py); v3Sensors(b, px, py); if (typeof v4Sensors === 'function') v4Sensors(b, px, py); }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++)
      if (balls[i].state === 'play' && balls[j].state === 'play') ballBall(balls[i], balls[j]);
  }
}

// ---------------------------------------------------------------- game state
const G = {
  mode: 'loading', // loading | title | play | bonus | initials | scores | paused
  time: 0, balls: [], score: 0, ballNum: 1, ballsPerGame: 3, extra: 0,
  stats: { kicks: 0, teleports: 0, drains: 0, oob: 0, nan: 0, maxStuck: 0, games: 0, ballsPlayed: 0, saved: 0 },
};
const FX = { parts: [], smoke: [], pops: [], callouts: [], chars: [], shake: 0, flash: 0, flashColor: LIME };
let bot = false, botState = { plungeT: 0, plungeHold: 0, flipT: [0, 0] }, headless = false;

function newGameState() {
  Object.assign(G, {
    score: 0, ballNum: 1, extra: 0, balls: [], lastScore: 0,
    jrok: 0, levelJrok: 0, level: 1, pipes: { gold: false, diamond: false }, hoodDone: 0,
    lanes: [false, false, false, false], drops: [false, false, false, false], dropReset: 0,
    lockLit: false, locks: 0, multiball: false, mbKind: '', jackpot: 500000, jackpots: 0, superLit: false,
    punches: [false, false, false], modeLit: false, clockIns: 0, streakAwarded: false,
    litChar: 0, done: [false, false, false, false, false], md: null, wizard: false,
    ballSave: 0, saveFlash: 0, serveQueue: 0, serveT: 0, rocks: [], rockT: 2, storm: 0,
    ballStartScore: 0, ballJrok: 0, skill: { lane: 0, t: 0 }, bonusX: 1, laneSpin: 0,
    combo: { last: '', t: 0, n: 0 }, ghost: { shot: 'lramp', t: 0 },
    acid: null, acidNext: ACID.first, acidVisits: 0, acidFade: 0, acidLast: null,
  });
  T.drops.forEach(d => d.on = true); T.punches.forEach(p => p.lit = false);
}
function mult() { return G.level * (G.pipes.gold ? 1.75 : 1) * (G.pipes.diamond ? 2.5 : 1) * (G.md && G.md.id === 4 ? 2 : 1) * (typeof OD !== 'undefined' && OD.active ? 2 : 1); }
function addScore(base, x, y, label) {
  const v = Math.round(base * mult() / 10) * 10; G.score += v;
  if (x !== undefined) pop(x, y, label ? `${label} +${fmt(v)}` : '+' + fmt(v), v >= 250000 ? LIME : '#fff');
  return v;
}
function addJrok(n, x, y) {
  G.jrok += n; G.levelJrok += n; G.ballJrok += n; G.jackpot += n * 7500;
  if (x !== undefined) pop(x, y - 16, `+${n} $JROK`, LIME);
  const th = [0, 30, 80, 150];
  if (G.level < 4 && G.levelJrok >= th[G.level]) levelUp();
}
const AURA = ['', 'NO AURA', 'CCFF00 POWER', 'RASTA', 'OVERDRIVE'];
function levelUp() {
  G.level++;
  Audio.S.levelup(); shake(10); flash(LIME);
  if (G.level === 2) callout('LEVEL 2', 'CCFF00 POWER AURA · 2X', LIME);
  if (G.level === 3) callout('LEVEL 3', 'RASTA AURA · 3X', '#ffd31a');
  if (G.level === 4) { callout('OVERDRIVE', '$JROK STORM · 4X', LIME); G.storm = 20; Audio.S.horn(); }
}

// ---------------------------------------------------------------- balls
function makeBall(x, y, vx = 0, vy = 0) {
  return { x, y, vx, vy, r: BALL_R, state: 'play', id: Math.random(), hist: [], histT: 0, longHist: [], kicks: 0, lastKick: -99,
    stuckT: 0, trail: [], ramp: null, held: 0, lastFlip: -99, waitT: 0, born: G.time };
}
function serveBall() { G.balls.push(makeBall(560, 1052 - 4 - BALL_R - 1)); }
function inShooter(b) { return b.x > 541 && b.y > 340; }
function shooterBall() { return G.balls.find(b => b.state === 'play' && inShooter(b) && b.y > 990); }
function laneBusy() { return G.balls.some(b => b.state === 'play' && inShooter(b) && b.y > 850); }
let plunge = { held: false, p: 0, auto: 0 };
function launch(power, manual) {
  const b = shooterBall(); if (!b) return false;
  b.vy = -(1250 + 1350 * clamp(power, 0, 1)); b.vx = 0; b.waitT = 0;
  Audio.S.launch(power); shake(4);
  G.skill.t = 4.5; G.skill.manual = !!manual; G.skill.power = clamp(power, 0, 1); G.skill.super = !!manual; G.skill.at = G.time;
  return true;
}
function addMultiballBalls(n) { G.serveQueue += n; G.serveT = 0.4; G.mbStartT = G.time; }

// ---------------------------------------------------------------- effects
function pop(x, y, text, color = '#fff') { FX.pops.push({ x: clamp(x, 90, 470), y: y + HUD, text, color, t: 0, dur: 1.1 }); if (FX.pops.length > 24) FX.pops.shift(); }
function callout(title, sub = '', color = LIME, dur = 1.8) {
  if (FX.callouts.length > 3) FX.callouts.splice(1, FX.callouts.length - 3);
  FX.callouts.push({ title, sub, color, t: 0, dur });
}
function charPop(i, text) { FX.chars = [{ i, t: 0, dur: 2.4, text, side: i % 2 }]; if (G.mode === 'play' && !G.acid) Audio.S.spray(); }
function shake(n) { FX.shake = Math.min(18, FX.shake + n); }
function flash(c, a = 0.35) { if (G.acid) return; FX.flash = a; FX.flashColor = c; } // no full-screen flashes on the trip (photosensitivity)
function burst(x, y, color, n = 14, sp = 260) {
  if (headless) return;
  for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), v = rand(sp * 0.3, sp);
    FX.parts.push({ x, y: y + HUD, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, dur: rand(0.4, 0.9), c: color, s: rand(2, 5) }); }
  if (FX.parts.length > 400) FX.parts.splice(0, FX.parts.length - 400);
}
function puff(x, y, color = 'rgba(160,255,60,', n = 2) {
  if (headless) return;
  for (let i = 0; i < n; i++) FX.smoke.push({ x: x + rand(-8, 8), y: y + HUD + rand(-8, 8), vx: rand(-12, 12), vy: rand(-40, -15), t: 0, dur: rand(1.4, 2.4), s: rand(10, 18), c: color });
  if (FX.smoke.length > 160) FX.smoke.splice(0, FX.smoke.length - 160);
}

// ---------------------------------------------------------------- contacts & sensors
function onContact(b, o, imp, nx, ny) {
  if (o.acid) { acidContact(b, o, imp, nx, ny); return; }
  if (o.kind === 'bumper') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 820) { b.vx += (820 - vn) * nx; b.vy += (820 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.06; o.flash = 1;
    Audio.S.bumper(o.idx); shake(3); burst(o.x, o.y, LIME, 8, 200); puff(o.x, o.y - 10, undefined, 3);
    lightPool(o.x, o.y, o.idx === 2 ? AMBER : LIME, 78, 0.75, 0.55);
    addScore(5000, o.x, o.y - 34); addJrok(perkIs(0) ? 1.25 : 1); odCharge(2);
    if (G.md && G.md.id === 0) modeProgress(1, o.x, o.y);
  } else if (o.kind === 'sling') {
    if (imp < 70 || o.cool > 0) return;
    // only the kicking face kicks: normal must face toward table centre
    const kick = 620; b.vx += nx * kick; b.vy += ny * kick; o.cool = 0.1; o.flash = 1;
    Audio.S.sling(); shake(2); addScore(1000);
    lightPool((o.ax + o.bx) / 2, (o.ay + o.by) / 2, AMBER, 60, 0.6, 0.45);
    G.litChar = nextChar(G.litChar); // slings rotate the lit Junkie
  } else if (o.kind === 'drop') {
    if (imp < 40 || !o.on) return;
    o.on = false; G.drops[o.idx] = true; G.stats.dropHits = (G.stats.dropHits || 0) + 1; Audio.S.target('drop'); burst(o.ax, (o.ay + o.by) / 2, LIME, 10);
    addScore(25000, o.ax + 30, o.ay, 'JROK'[o.idx]);
    if (G.drops.every(Boolean)) {
      if (!G.multiball) { G.lockLit = true; callout('J · R · O · K', 'LOCK IS LIT — HIT THE TRAP', LIME); }
      else callout('J · R · O · K', '+' + fmt(addScore(250000)), LIME);
      Audio.S.horn(); G.dropReset = 1.6;
      if (!KICK.lit) { KICK.lit = true; pop(70, 600, 'KICKBACK LIT', LIME); }
    }
  } else if (o.kind === 'punch') {
    if (imp < 40 || o.cool > 0) return; o.cool = 0.25;
    Audio.S.target('punch'); addScore(15000, o.ax - 30, o.ay, 'PUNCH');
    if (!G.punches[o.idx]) { G.punches[o.idx] = true; o.lit = true; }
    if (G.punches.every(Boolean)) {
      G.punches = [false, false, false]; T.punches.forEach(p => p.lit = false);
      G.clockIns++; addJrok(5);
      if (!G.md && !G.modeLit && !G.wizard) { G.modeLit = true; callout('CLOCKED IN', `SHIFT ${G.clockIns} · MODE LIT AT THE TRAP`, LIME); }
      else callout('CLOCKED IN', `SHIFT STREAK ${G.clockIns}`, LIME);
      if (G.clockIns >= 7 && !G.streakAwarded) { G.streakAwarded = true; G.extra++; callout('7 SHIFT STREAK', "EXTRA BALL · WE AIN'T GOING NOWHERE", GOLD, 2.4); Audio.S.jackpot(); }
    }
  } else if (o.kind === 'wall' || o.kind === 'plunger') {
    if (imp > 900) Audio.S.wall(imp);
  }
}
function crossH(py, y, line) { return py < line && y >= line; } // moving down across
function crossUp(py, y, line) { return py > line && y <= line; }
function sensors(b, px, py) {
  // top lanes (rolling down through)
  if (crossH(py, b.y, 118) && b.y < 160) {
    for (let i = 0; i < 4; i++) if (Math.abs(b.x - LANES[i]) < 30) laneHit(i, b);
  }
  // $JROK coin lanes (inlanes) and outlanes
  if (crossH(py, b.y, 850)) {
    if ((b.x > 62 && b.x < 98) || (b.x > 462 && b.x < 498)) { Audio.S.rock(); addJrok(2, b.x, 850); addScore(5000); burst(b.x, 850, LIME, 8, 150); G.stats.coinLanes = (G.stats.coinLanes || 0) + 1; }
    else if (b.x < 58 || (b.x > 502 && b.x < 540)) { if (G.ballSave <= 0 && !G.multiball) callout('OUTLANE', 'MOVE WRONG, WAKE UP WITH EMPTY HANDS', DANGER, 1.2); }
  }
  // orbits (moving up the corridor)
  if (crossUp(py, b.y, 520)) {
    if (b.x < 76 && b.x > 20) shotMade('lorbit', b);
    else if (b.x > 484 && b.x < 540) shotMade('rorbit', b);
  }
  // ramp entrances
  if (b.vy < -240 && b.y < 532 && b.y > 480) {
    if (b.x > 124 && b.x < 162) captureRamp(b, 'lramp');
    else if (b.x > 398 && b.x < 436) captureRamp(b, 'rramp');
  }
  if (b.state !== 'play') return;
  // saucer
  const dx = b.x - SAUCER.x, dy = b.y - SAUCER.y, d = Math.hypot(dx, dy);
  const sv = Math.hypot(b.vx, b.vy), cool = G.time - (b.ejectT || -99) < 1.6;
  const want = G.lockLit || G.modeLit || G.superLit;
  if (d < (want ? 18 : 15) && sv < (want ? 1400 : 800) && !cool) { b.state = 'held'; b.held = 0; b.x = SAUCER.x; b.y = SAUCER.y; b.vx = b.vy = 0; saucerHit(b); }
  else if (d < 30 && !cool && sv < 900) { b.vx -= dx * 2.5 * TICK; b.vy -= dy * 2.5 * TICK; }
  // $JROK rocks
  for (const r of G.rocks) if (!r.got && Math.abs(b.x - r.x) < 26 && Math.abs(b.y - r.y) < 26 && Math.hypot(b.x - r.x, b.y - r.y) < 25) {
    r.got = true; Audio.S.rock(); burst(r.x, r.y, LIME, 12, 220); lightPool(r.x, r.y, LIME, 64, 0.8, 0.6);
    addJrok(perkIs(0) ? 3.75 : 3, r.x, r.y); addScore(10000);
    if (G.md && G.md.id === 2) modeProgress(1, r.x, r.y);
  }
}
function laneHit(i, b) {
  if (G.lanes[i]) { addScore(2500); return; }
  G.lanes[i] = true; Audio.S.lane(i); addScore(10000, LANES[i], 125, LANE_LETTERS[i]);
  if (G.skill.t > 0 && i === G.skill.lane) { callout('SKILL SHOT', 'PICK YOUR CORNER', LIME, 1.4); addScore(500000); addJrok(10); G.skill.t = 0; RUN.skill++; G.stats.skillShots = (G.stats.skillShots || 0) + 1; Audio.S.skillshot(false); }
  if (G.lanes.every(Boolean)) {
    G.lanes = [false, false, false, false]; G.hoodDone++;
    if (!G.pipes.gold) { G.pipes.gold = true; callout('H · O · O · D', 'GOLD PIPE LOADED · 1.75X', GOLD); }
    else if (!G.pipes.diamond) { G.pipes.diamond = true; callout('H · O · O · D', 'DIAMOND PIPE · BOTH = 4.375X', DIAMOND); }
    else { G.bonusX = Math.min(G.bonusX + 1, 9); callout('H · O · O · D', `BONUS ${G.bonusX}X`, LIME); }
    Audio.S.horn(); flash(GOLD, 0.25);
  }
}
function captureRamp(b, shot) {
  b.state = 'ramp'; b.ramp = { path: shot === 'lramp' ? RAMP_L : RAMP_R, t: 0, dur: 1.05 };
  Audio.S.ramp(); shotMade(shot, b); hitStop(20); shake(3);
}
function saucerHit(b) {
  Audio.S.saucer(); shake(6); burst(SAUCER.x, SAUCER.y, LIME, 18, 300);
  b.holdFor = 1.1;
  shotMade('saucer', b);
  if (G.skill.super && G.skill.manual && G.time - G.skill.at < 6 && !G.multiball) {
    G.skill.super = false; RUN.superSkill++; G.stats.superSkill = (G.stats.superSkill || 0) + 1;
    const sv = addScore(1500000); addJrok(15);
    callout('SUPER SKILL SHOT', 'STRAIGHT TO THE TRAP · ' + fmt(sv), GOLD, 2.4); Audio.S.skillshot(true); flash(GOLD, 0.4); shake(12); hitStop(24);
  }
  if (G.multiball && G.superLit) {
    G.superLit = false; G.jackpots = 0; const v = addScore(G.jackpot * 3);
    callout('SUPER JACKPOT', 'THE COOK LIGHTS THE BLOCK · ' + fmt(v), LIME, 2.4); Audio.S.jackpot(); flash(LIME, 0.6); shake(16); hitStop(25);
  } else if (G.lockLit && !G.multiball && !G.wizard) {
    b.holdFor = 1.6; doLock();
  } else if (G.modeLit && !G.md && !G.multiball && !G.wizard) {
    G.modeLit = false; b.holdFor = 2.2; startMode(G.litChar);
  } else if (!G.md || G.md.id !== 3) {
    addScore(100000, SAUCER.x, SAUCER.y - 20, 'TRAPPED'); addJrok(3);
  }
}
function doLock() {
  G.lockLit = false; G.locks++;
  if (G.locks >= 2) { G.locks = 0; startMultiball('assemble'); }
  else { callout(`JUNKIE TRAPPED ${G.locks}`, 'TRAP IT. IT COOKS.', LIME); Audio.S.thump(); }
}
function nextChar(i) { for (let k = 1; k <= 5; k++) { const j = (i + k) % 5; if (!G.done[j]) return j; } return i; }

// ---------------------------------------------------------------- shots, combos, modes, multiball
function shotMade(shot, b) {
  G.stats.shots = G.stats.shots || {}; G.stats.shots[shot] = (G.stats.shots[shot] || 0) + 1;
  const [sx, sy] = SHOT_POS[shot];
  if (shot !== 'saucer') {
    addScore(shot.includes('ramp') ? 75000 : 50000, sx, sy - 40, SHOT_NAME[shot]);
    addJrok(shot.includes('ramp') ? 5 : 3);
  }
  // combos
  if (G.combo.t > 0 && G.combo.last !== shot) { G.combo.n++; addScore(100000 * G.combo.n); callout(`${G.combo.n + 1}X COMBO`, 'FLIP IT', CYAN, 1.1);
    if (G.combo.n + 1 >= 3) stickerCut(G.md ? G.md.id : (G.litChar || 0), `${G.combo.n + 1}X COMBO`); } else G.combo.n = 0;
  G.combo.last = shot; G.combo.t = comboWindow(); G.combo.max = comboWindow();
  RUN.maxCombo = Math.max(RUN.maxCombo, G.combo.n + 1);
  RAID.shots++; raidShot(shot);
  odCharge(8 + (G.combo.n > 0 ? 6 : 0));
  if (shot.includes('ramp') && G.lockLit && !G.multiball && !G.wizard) doLock();
  // multiball jackpots on ramps & orbits
  if (G.multiball && shot !== 'saucer') {
    const v = addScore(G.wizard ? 1000000 : G.jackpot);
    G.jackpots++; Audio.S.jackpot(); flash(LIME, 0.4); shake(10); hitStop(24);
    callout(G.wizard ? 'CROWN SHOT' : '$JROK JACKPOT', fmt(v), LIME, 1.5);
    G.jackpot += 250000;
    if (!G.wizard && G.jackpots >= 3 && !G.superLit) { G.superLit = true; callout('SUPER JACKPOT LIT', 'SHOOT THE TRAP', LIME); }
  }
  const md = G.md; if (!md) return;
  if (md.id === 1 && shot === G.ghost.shot) { modeProgress(1, sx, sy); G.ghost.t = 0; pickGhost(); }
  else if (md.id === 2 && shot !== 'saucer') modeProgress(1, sx, sy);
  else if (md.id === 3 && !md.hit[shot]) { md.hit[shot] = true; modeProgress(1, sx, sy); }
  else if (md.id === 4) modeProgress(1, sx, sy);
}
function pickGhost() { const opts = SHOTS.filter(s => s !== G.ghost.shot); G.ghost.shot = opts[Math.floor(Math.random() * opts.length)]; }
const MODE_GOAL = [20, 4, 15, 5, 6], MODE_TIME = [30, 35, 35, 40, 45];
function startMode(i) {
  const c = CHARS[i]; G.stats.modes = (G.stats.modes || 0) + 1;
  G.md = { id: i, t: MODE_TIME[i], prog: 0, goal: MODE_GOAL[i], hit: {} };
  stickerCut(i, c.mode); callout(c.mode, c.desc.toUpperCase(), c.color, 2.4); Audio.S.mode(); flash(c.color, 0.35);
  if (i === 1) { G.ghost.t = 0; pickGhost(); }
  if (i === 2) { for (let k = 0; k < 6; k++) spawnRock(true); }
  if (i === 4) { addMultiballBalls(1); G.multiball = true; G.mbKind = 'smoke'; G.ballSave = Math.max(G.ballSave, 8); }
}
function modeProgress(n, x, y) {
  const md = G.md; if (!md) return;
  md.prog += n; addScore(50000 * md.prog, x, y - 20);
  if (md.prog >= md.goal) {
    const v = addScore(2000000 + 500000 * G.done.filter(Boolean).length);
    G.stats.modesDone = (G.stats.modesDone || 0) + 1;
    G.done[md.id] = true; callout('MODE COMPLETE', `${CHARS[md.id].mode} · ${fmt(v)}`, CHARS[md.id].color, 2.4);
    Audio.S.jackpot(); flash(CHARS[md.id].color, 0.5); shake(12); addJrok(15); hitStop(25);
    stickerCut(md.id, 'MODE COMPLETE');
    endMode();
    if (G.done.every(Boolean)) startWizard();
  }
}
function endMode() {
  G.md = null; G.litChar = nextChar(G.litChar === undefined ? 0 : G.litChar);
  if (G.done[G.litChar]) G.litChar = nextChar(G.litChar);
}
function startMultiball(kind) {
  G.multiball = true; G.mbKind = kind; G.jackpots = 0; G.superLit = false; G.stats.mb = (G.stats.mb || 0) + 1;
  callout('JUNKIES ASSEMBLE', '3-BALL MULTIBALL · RAMPS & ORBITS = JACKPOT', LIME, 2.6);
  Audio.S.jackpot(); flash(LIME, 0.6); shake(14);
  addMultiballBalls(2); G.ballSave = Math.max(G.ballSave, 10);
}
function startWizard() { G.stats.wizard = (G.stats.wizard || 0) + 1;
  G.wizard = true; G.done = [false, false, false, false, false];
  G.multiball = true; G.mbKind = 'wizard'; G.wizT = 60; charPop(G.litChar, 'KING OF THE JUNKIES');
  callout('KING OF THE JUNKIES', 'ONE CROWN · EVERY SHOT 1,000,000', GOLD, 3); addMultiballBalls(2); G.ballSave = 12;
}
function endMultiball() {
  if (!G.multiball) return;
  if (G.wizard) { G.wizard = false; callout('CROWN NAMED', 'IT LASTS UNTIL THE NEXT DAWN', GOLD); }
  if (G.md && G.md.id === 4) { endMode(); }
  G.multiball = false; G.mbKind = ''; G.superLit = false;
}
function spawnRock(force) {
  if (G.rocks.filter(r => !r.got).length >= (G.storm > 0 || (G.md && G.md.id === 2) ? 9 : 3) && !force) return;
  const free = ROCK_SPOTS.filter(([x, y]) => !G.rocks.some(r => !r.got && r.x === x && r.y === y));
  if (!free.length) return;
  const [x, y] = free[Math.floor(Math.random() * free.length)];
  G.rocks.push({ x, y, t: 0, got: false, life: G.storm > 0 ? 9 : 14, ph: rand(0, 6) });
}

// ---------------------------------------------------------------- ACID TRIP bonus table ("THE TRAP GOT LACED")
// Pass the score threshold → the ball leaves for a separate 30 s table, then comes back through The Trap with a ball save.
// Collision geometry here is real and static; all the melting / breathing / kaleidoscope is drawn on top as an effect.
const ACID = { first: 1500000, grow: 2.5, dur: 30 };
const TA = { segs: [], circs: [], flippers: null, bumpers: [], stands: [], slings: [], kickers: [], megas: [], deflectors: [], posts: [], walls: [], arc: [] };
const LACED = ['L', 'A', 'C', 'E', 'D'];
function buildAcid() {
  TA.segs = []; TA.circs = []; TA.bumpers = []; TA.stands = []; TA.slings = []; TA.kickers = []; TA.megas = []; TA.deflectors = []; TA.posts = []; TA.walls = []; TA.arc = [];
  const seg = (ax, ay, bx, by, o = {}) => {
    const sg = Object.assign({ type: 'seg', ax, ay, bx, by, r: 4, e: 0.42, f: 0.06, kind: 'wall', on: true, cool: 0, acid: true }, o);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); sg.len = L; sg.tx = dx / L; sg.ty = dy / L; TA.segs.push(sg); return sg;
  };
  const poly = (pts, o) => { TA.walls.push(pts); for (let i = 0; i < pts.length - 1; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], o); };
  const circ = (x, y, r, o = {}) => { const c = Object.assign({ type: 'circ', x, y, r, e: 0.5, kind: 'post', on: true, cool: 0, flash: 0, acid: true }, o); TA.circs.push(c); return c; };
  const arc = []; for (let i = 0; i <= 48; i++) { const a = Math.PI + (i / 48) * Math.PI; arc.push([280 + 260 * Math.cos(a), 300 + 260 * Math.sin(a)]); }
  TA.arc = arc;
  poly([[186, 975], [20, 880], [20, 300]]); poly(arc); poly([[540, 300], [540, 880], [374, 975]]);
  // v6: Upper arch deflectors & crown posts — breaks top-arch looping and drops balls into center targets
  const dl = seg(20, 295, 92, 208, { r: 6, e: 0.92, kind: 'aciddeflect', side: 0 }); dl.flash = 0; TA.deflectors.push(dl);
  const dr = seg(540, 295, 468, 208, { r: 6, e: 0.92, kind: 'aciddeflect', side: 1 }); dr.flash = 0; TA.deflectors.push(dr);
  [[138, 120, 13], [214, 94, 13], [280, 84, 14], [346, 94, 13], [422, 120, 13]].forEach(([x, y, r], i) => {
    TA.posts.push(circ(x, y, r, { kind: 'acidpost', e: 0.95, idx: i }));
  });
  // v6: Mid-table angled side kickers
  const kl = seg(20, 415, 76, 488, { r: 6, e: 0.85, kind: 'acidkicker', side: 0 }); kl.flash = 0; TA.kickers.push(kl);
  const kr = seg(540, 415, 484, 488, { r: 6, e: 0.85, kind: 'acidkicker', side: 1 }); kr.flash = 0; TA.kickers.push(kr);
  // Slingshots
  [[[100, 792], [100, 876], [164, 922]], [[460, 792], [460, 876], [396, 922]]].forEach((p, i) => {
    seg(p[0][0], p[0][1], p[1][0], p[1][1], { r: 5 }); seg(p[1][0], p[1][1], p[2][0], p[2][1], { r: 5 });
    const k = seg(p[2][0], p[2][1], p[0][0], p[0][1], { r: 5, e: 0.65, kind: 'acidsling', side: i }); k.flash = 0; k.pts = p; TA.slings.push(k);
  });
  // v6: 5-bumper staggered psychedelic cluster
  [[175, 295, 27, 0], [385, 295, 27, 1], [280, 395, 35, -1], [158, 505, 25, 2], [402, 505, 25, 3]].forEach(([x, y, r, i], idx) => {
    TA.bumpers.push(circ(x, y, r, { kind: 'acidbumper', e: 0.92, face: i, idx }));
  });
  // v6: 2 Trap Mega Pop-Targets on mid-lower flanks
  [[78, 635, 15, 0], [482, 635, 15, 1]].forEach(([x, y, r, idx]) => {
    TA.megas.push(circ(x, y, r, { kind: 'acidmega', e: 0.95, idx }));
  });
  // 5 L-A-C-E-D standups right below the crown posts
  for (let i = 0; i < 5; i++) TA.stands.push(circ(176 + i * 52, 188, 11, { kind: 'acidstand', e: 0.6, idx: i }));
  TA.flippers = T.flippers;
}
function spawnAcidRainDrop(A, yOverride) {
  return {
    x: rand(54, 506),
    y: yOverride != null ? yOverride : rand(-90, -15),
    vy: rand(125, 205),
    swayA: rand(10, 26),
    swayF: rand(1.6, 3.2),
    ph: rand(0, 6.28),
    rot: rand(0, 6.28),
    vrot: rand(-3.5, 3.5),
    sz: rand(24, 34),
    baseX: 0
  };
}
function spawnAcidRainBurst(A, n) {
  for (let i = 0; i < n; i++) {
    const d = spawnAcidRainDrop(A, rand(-40, 120));
    d.baseX = d.x; d.vy = rand(155, 235);
    if (A.rain.length < 26) A.rain.push(d);
  }
}
function acidHue(k = 0, l = 60) { return `hsl(${((72 + (G.acid ? G.acid.el : 0) * 14 + k) % 360 + 360) % 360},100%,${l}%)`; }
function acidContact(b, o, imp, nx, ny) {
  const A = G.acid; if (!A) return;
  const rm = A.rainMult || 1;
  if (o.kind === 'acidbumper') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 860) { b.vx += (860 - vn) * nx; b.vy += (860 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.055; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.bumper(o.idx); shake(3.5); burst(o.x, o.y, acidHue(o.x), 12, 260);
    if (o.face < 0) { addScore(Math.round(50000 * rm), o.x, o.y - 50, rm > 1 ? `THIRD EYE ${rm.toFixed(1)}X` : 'THIRD EYE'); addJrok(5); A.eye++; }
    else { addScore(Math.round(25000 * rm), o.x, o.y - 36); addJrok(3); }
  } else if (o.kind === 'acidpost') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 580) { b.vx += (580 - vn) * nx; b.vy += (580 - vn) * ny; }
    if (b.vy < 180) b.vy += 220;
    if (o.cool > 0) return; o.cool = 0.08; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.target(); burst(o.x, o.y, LIME, 7, 190);
    addScore(Math.round(15000 * rm), o.x, o.y + 22); addJrok(2);
  } else if (o.kind === 'aciddeflect') {
    b.vx += (o.side === 0 ? 340 : -340); b.vy += 200;
    if (o.cool > 0) return; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling();
    addScore(Math.round(18000 * rm), (o.ax + o.bx) / 2, (o.ay + o.by) / 2); addJrok(2);
  } else if (o.kind === 'acidkicker') {
    b.vx += nx * 560 + (o.side === 0 ? 220 : -220); b.vy += ny * 460 - 180;
    if (o.cool > 0) return; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling(); shake(2.5);
    burst((o.ax + o.bx) / 2, (o.ay + o.by) / 2, PINK, 10, 240);
    addScore(Math.round(25000 * rm), (o.ax + o.bx) / 2, (o.ay + o.by) / 2, 'TRAP KICK'); addJrok(3);
  } else if (o.kind === 'acidmega') {
    const vn = b.vx * nx + b.vy * ny; if (vn < 760) { b.vx += (760 - vn) * nx; b.vy += (760 - vn) * ny; }
    if (o.cool > 0) return; o.cool = 0.18; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.bong(); shake(4);
    burst(o.x, o.y, LIME, 16, 300);
    addScore(Math.round(60000 * rm), o.x, o.y - 26, '$JROK STORM!'); addJrok(6, o.x, o.y);
    spawnAcidRainBurst(A, 5);
  } else if (o.kind === 'acidsling') {
    if (imp < 70 || o.cool > 0) return;
    b.vx += nx * 640; b.vy += ny * 640; o.cool = 0.1; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.sling(); shake(2); addScore(Math.round(12000 * rm));
  } else if (o.kind === 'acidstand') {
    if (imp < 35 || o.cool > 0) return; o.cool = 0.22; o.flash = 1; A.hits = (A.hits || 0) + 1; Audio.S.target();
    if (!A.laced[o.idx] && A.resetT <= 0) {
      A.laced[o.idx] = true; addScore(Math.round(45000 * rm), o.x, o.y + 34, LACED[o.idx]); addJrok(3);
      if (A.laced.every(Boolean)) {
        A.fully++; const v = addScore(Math.round(500000 * rm)); addJrok(20);
        callout('FULLY LACED', '$JROK RAIN FRENZY · +' + fmt(v), LIME, 2.0);
        Audio.S.jackpot(); spawnAcidRainBurst(A, 8); A.resetT = 1.2;
      }
    } else addScore(Math.round(20000 * rm));
  } else if (o.kind === 'wall') { if (imp > 900) Audio.S.wall(imp); }
}
function acidSensors(b) {
  const A = G.acid; if (!A || b.state !== 'play') return;
  const rm = A.rainMult || 1;
  for (const r of A.rocks) if (!r.got && Math.abs(b.x - r.x) < 30 && Math.abs(b.y - r.y) < 30 && Math.hypot(b.x - r.x, b.y - r.y) < 28) {
    r.got = true; r.respawn = 1.1; A.rocksGot++; Audio.S.rock(); burst(r.x, r.y, LIME, 14, 240); addJrok(5, r.x, r.y); addScore(Math.round(25000 * rm));
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i];
      if (Math.abs(b.x - d.x) < 30 && Math.abs(b.y - d.y) < 30 && Math.hypot(b.x - d.x, b.y - d.y) < 30) {
        A.rainCaught++; A.rainStreak++; A.rainStreakT = 4.0;
        A.rainMult = Math.min(5, 1 + Math.floor(A.rainStreak / 3) * 0.5);
        addScore(Math.round(30000 * A.rainMult), d.x, d.y, A.rainMult > 1 ? `$JROK ${A.rainMult.toFixed(1)}X` : '+$JROK');
        addJrok(3, d.x, d.y);
        burst(d.x, d.y, i % 2 ? LIME : PINK, 12, 230);
        Audio.S.acidRain(A.rainCaught);
        const nd = spawnAcidRainDrop(A); nd.baseX = nd.x; A.rain[i] = nd;
      }
    }
  }
}
function tryAcid() {
  if (G.acid || G.mode !== 'play' || G.score < G.acidNext) return;
  const b = G.balls[0];
  if (G.multiball || G.wizard || G.serveQueue > 0 || G.balls.length !== 1 || !b || b.state !== 'play' || inShooter(b)) return;
  G.acidVisits++; G.stats.acid = (G.stats.acid || 0) + 1;
  const rain = [];
  for (let i = 0; i < 16; i++) { const d = spawnAcidRainDrop(null, rand(-40, 820)); d.baseX = d.x; rain.push(d); }
  const ambientRain = [];
  for (let i = 0; i < 28; i++) ambientRain.push({ x: rand(24, 536), y: rand(0, 1080), vy: rand(190, 340), sz: rand(10, 18), ph: rand(0, 6.28), a: rand(0.22, 0.52) });
  G.acid = { t: ACID.dur, el: 0, start: G.score, threshold: G.acidNext, visit: G.acidVisits, rocks: [], rain, ambientRain,
    rainCaught: 0, rainStreak: 0, rainStreakT: 0, rainMult: 1, hits: 0,
    laced: [false, false, false, false, false], resetT: 0, drains: 0, rocksGot: 0, eye: 0, fully: 0, ballNum: G.ballNum };
  for (let i = 0; i < 6; i++) G.acid.rocks.push({ ph: i * 1.05, sp: (i % 2 ? 0.58 : -0.48) * (1 + i * 0.05), rr: 110 + (i * 39) % 85, got: false, respawn: 0, x: 280, y: 560 });
  TA.circs.forEach(c => { c.cool = 0; c.flash = 0; });
  TA.slings.forEach(s => s.flash = 0); TA.kickers.forEach(s => s.flash = 0); TA.deflectors.forEach(s => s.flash = 0);
  b.state = 'acidhold'; b.held = 0; b.holdFor = 1.6; b.x = 280; b.y = 640; b.vx = b.vy = 0; b.trail.length = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null;
  FX.pops = []; FX.callouts = []; FX.chars = []; FX.flash = 0;
  callout('THE TRAP GOT LACED', `${ACID.dur} SECONDS · CATCH RAINING $JROK`, LIME, 2.8);
  Audio.S.laced(); Audio.acid(true); acidQualityInit();
}
function acidRespawn(b) {
  const A = G.acid; A.drains++; G.stats.acidDrains = (G.stats.acidDrains || 0) + 1;
  b.state = 'acidhold'; b.held = 0; b.holdFor = 0.65; b.x = 280; b.y = 640; b.vx = b.vy = 0; b.trail.length = 0;
  Audio.S.saucer(); pop(280, 600, "STILL TRIPPIN'", LIME);
}
function acidUpdate(dt) {
  const A = G.acid; const prevT = A.t; A.t -= dt; A.el += dt;
  for (let k = 5; k >= 1; k--) if (prevT > k && A.t <= k) Audio.S.acidTick(k);
  physicsTick();
  for (const b of G.balls) {
    if (b.state === 'acidhold') {
      b.held += dt; b.x = 280; b.y = 640; b.vx = b.vy = 0;
      if (b.held >= b.holdFor) { b.state = 'play'; b.vx = rand(-260, 260); b.vy = -rand(920, 1180); b.hist.length = 0; b.longHist.length = 0; Audio.S.thump(); }
    }
    watchdog(b, dt);
  }
  for (const c of TA.circs) { c.cool = Math.max(0, c.cool - dt); c.flash = Math.max(0, c.flash - dt * 3); }
  for (const sg of TA.segs) { if (sg.cool) sg.cool = Math.max(0, sg.cool - dt); if (sg.flash) sg.flash = Math.max(0, sg.flash - dt * 4); }
  if (A.resetT > 0) { A.resetT -= dt; if (A.resetT <= 0) A.laced = [false, false, false, false, false]; }
  if (A.rainStreakT > 0) { A.rainStreakT -= dt; if (A.rainStreakT <= 0) { A.rainStreak = 0; A.rainMult = 1; } }
  for (const r of A.rocks) {
    if (r.got) { r.respawn -= dt; if (r.respawn <= 0) { r.got = false; r.ph = rand(0, 6.28); } }
    const a = r.ph + A.el * r.sp, rad = r.rr * (0.85 + 0.15 * Math.sin(A.el * 0.9 + r.ph));
    r.x = 280 + Math.cos(a) * rad * 0.95; r.y = 560 + Math.sin(a) * rad * 1.25;
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i];
      d.y += d.vy * dt; d.rot += d.vrot * dt;
      d.x = clamp(d.baseX + Math.sin(A.el * d.swayF + d.ph) * d.swayA, 48, 512);
      if (d.y > 965) { const nd = spawnAcidRainDrop(A); nd.baseX = nd.x; A.rain[i] = nd; }
    }
  }
  if (A.ambientRain) {
    for (const d of A.ambientRain) {
      d.y += d.vy * dt;
      if (d.y > 1090) { d.y = rand(-40, -5); d.x = rand(24, 536); }
    }
  }
  if (A.t <= 0) acidExit();
}
function acidExit() {
  const A = G.acid; if (!A) return;
  const total = Math.floor(G.score - A.start);
  G.acid = null; G.acidFade = 1.4; G.acidLast = { total, visit: A.visit, rainCaught: A.rainCaught || 0 };
  G.acidNext = Math.ceil(Math.max(A.threshold * ACID.grow, G.score + A.threshold) / 10000) * 10000;
  if (perkIs(3)) G.acidNext = Math.round(G.acidNext * 0.8);
  for (const b of G.balls) { b.state = 'held'; b.held = 0; b.holdFor = 1.4; b.x = SAUCER.x; b.y = SAUCER.y; b.vx = b.vy = 0; b.trail.length = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null; }
  G.ballSave = Math.max(G.ballSave, 8);
  FX.pops = []; FX.callouts = [];
  callout('COMING DOWN', `TRIP BONUS +${fmt(total)}`, LIME, 3.2);
  Audio.acid(false); Audio.S.comedown();
  (G.stats.acidTotals = G.stats.acidTotals || []).push(total);
}
// ---- trip visuals (render only; never touches physics)
const AV = { q: 2, inited: false, reduce: false, fb: null, fb2: null, sc: 0.5, pl: null, plc: null, img: null, slowT: 0 };
function acidQualityInit() {
  if (AV.inited) return; AV.inited = true;
  AV.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  AV.q = AV.reduce ? 0 : (isTouch ? 1 : 2);
}
function avBuffers() {
  const sc = AV.q >= 2 ? 0.5 : 0.36, w = Math.round(LW * sc), h = Math.round(TH * sc);
  if (!AV.fb || AV.fb.width !== w) { const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }; AV.fb = mk(); AV.fb2 = mk(); AV.sc = sc; }
  if (!AV.pl) { AV.pl = document.createElement('canvas'); AV.pl.width = 40; AV.pl.height = 72; AV.plc = AV.pl.getContext('2d'); AV.img = AV.plc.createImageData(40, 72); }
}
function avPlasma(t) {
  const d = AV.img.data, W = 40, H = 72, base = 72 + t * 14;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const v = Math.sin(x * 0.21 + t * 0.9) + Math.sin(y * 0.13 - t * 0.6) + Math.sin((x + y) * 0.11 + t * 0.7) + Math.sin(Math.hypot(x - 20, y - 36) * 0.28 - t * 1.3);
    const hh = (((base + v * 40) % 360) + 360) % 360 / 60, l = 0.26 + 0.1 * Math.sin(v * 1.5 + t), cc = (1 - Math.abs(2 * l - 1)), xx = cc * (1 - Math.abs(hh % 2 - 1)), m = l - cc / 2;
    let r = 0, g = 0, bl = 0; const k = hh | 0;
    if (k === 0) { r = cc; g = xx; } else if (k === 1) { r = xx; g = cc; } else if (k === 2) { g = cc; bl = xx; } else if (k === 3) { g = xx; bl = cc; } else if (k === 4) { r = xx; bl = cc; } else { r = cc; bl = xx; }
    d[i] = (r + m) * 255; d[i + 1] = (g + m) * 255; d[i + 2] = (bl + m) * 255; d[i + 3] = 255;
  }
  AV.plc.putImageData(AV.img, 0, 0);
}
function wob(x, y, t, R) { const a = 4.5 * R; return [x + Math.sin(y * 0.015 + t * 1.8) * a, y + HUD + Math.cos(x * 0.018 - t * 1.5) * a]; }
function wobPath(pts, t, R, close) {
  ctx.beginPath(); let first = true;
  for (let i = 0; i < pts.length - (close ? 0 : 1); i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 18));
    for (let k = 0; k <= n; k++) { if (k === 0 && !first) continue; const [x, y] = wob(lerp(ax, bx, k / n), lerp(ay, by, k / n), t, R); if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y); }
  }
  if (close) ctx.closePath();
}
function kaleido(t, R) {
  const cx = 280, cy = HUD + 470, rad = 240, segs = 8, src = AV.fb, s = AV.sc, sw = 150 * s;
  ctx.save(); ctx.globalAlpha = 0.24;
  for (let k = 0; k < segs; k++) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.15 * R + k * Math.PI * 2 / segs); if (k % 2) ctx.scale(1, -1);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rad, -Math.PI / segs - 0.01, Math.PI / segs + 0.01); ctx.closePath(); ctx.clip();
    ctx.drawImage(src, 220 * s, 300 * s, sw, sw * 1.6, 0, -rad * 0.5, rad, rad);
    ctx.restore();
  }
  ctx.restore();
}
function drawAcid(dt) {
  const A = G.acid, t = A.el, R = AV.reduce ? 0.35 : 1;
  avBuffers();
  if (t > 0.8) { AV.slowT = frameDt > 1 / 42 ? AV.slowT + frameDt : Math.max(0, AV.slowT - frameDt * 0.5); if (AV.slowT > 1.2 && AV.q > 0) { AV.q--; AV.slowT = 0; avBuffers(); } }
  const f = AV.fb2, c = f.getContext('2d'), w = f.width, h = f.height, s = AV.sc;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = INK; c.fillRect(0, 0, w, h);
  if (AV.q > 0) { c.save(); c.globalAlpha = 0.82; c.translate(w / 2, h * 0.46); c.rotate(0.01 * Math.sin(t * 0.5) * R); const z = 1 + 0.025 * R; c.scale(z, z * (1 + 0.01 * Math.sin(t))); c.translate(-w / 2, -h * 0.46); c.drawImage(AV.fb, 0, 0); c.restore(); }
  avPlasma(t); c.globalAlpha = AV.q > 0 ? 0.28 : 0.45; c.imageSmoothingEnabled = true; c.drawImage(AV.pl, 0, 0, w, h);
  const maxN = AV.q >= 2 ? 14 : AV.q === 1 ? 9 : 5, n = Math.min(maxN, 4 + Math.floor(t / ACID.dur * maxN));
  c.globalAlpha = 0.72;
  for (let i = 0; i < n; i++) {
    const kind = i % 6, img = kind === 5 ? IMG.logo : (i % 12 < 6 ? IMG['face' + kind] : IMG['cut' + kind]); if (!img) continue;
    const ph = i * 2.399, sp = 0.25 + (i % 5) * 0.06;
    const x = (280 + Math.sin(t * sp * R + ph) * 220 + Math.sin(t * 0.37 + i) * 35) * s, y = (520 + Math.cos(t * sp * 0.8 * R + ph * 1.3) * 410) * s;
    const sz = (52 + 30 * Math.sin(t * 0.9 + ph)) * s * (kind === 5 ? 1.4 : 1), sq = 1 + 0.24 * Math.sin(t * 1.6 + ph) * R, ar = img.height / img.width;
    c.save(); c.translate(x, y); c.rotate((t * 0.4 + ph) * (i % 2 ? 1 : -1) * R); c.scale(sq, 2 - sq); c.drawImage(img, -sz / 2, -sz * ar / 2, sz, sz * ar); c.restore();
  }
  AV.fb2 = AV.fb; AV.fb = f;
  // v6: Bespoke psychedelic Hood Junkies mural + breathing warp + feedback overlay
  ctx.save(); ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip(); ctx.imageSmoothingEnabled = true;
  if (IMG.acid) {
    const breathe = 1.02 + 0.02 * Math.sin(t * 1.1) * R;
    ctx.save();
    ctx.translate(LW / 2, HUD + TH / 2); ctx.scale(breathe, breathe); ctx.rotate(0.014 * Math.sin(t * 0.7) * R);
    ctx.drawImage(IMG.acid, -LW / 2, -TH / 2, LW, TH);
    ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.36; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(AV.fb, 0, HUD, LW, TH); ctx.restore();
  } else {
    ctx.drawImage(AV.fb, 0, HUD, LW, TH);
  }
  if (AV.q >= 2) kaleido(t, R);
  const lg = ctx.createLinearGradient(0, HUD + 620, 0, HUD + TH);
  lg.addColorStop(0, 'rgba(6,2,14,0)'); lg.addColorStop(1, 'rgba(6,2,14,0.58)');
  ctx.fillStyle = lg; ctx.fillRect(0, HUD + 620, LW, TH - 620);

  ctx.beginPath(); ctx.rect(0, HUD, LW, TH);
  const field = TA.walls[0].slice().concat(TA.arc.slice(1), TA.walls[2].slice(1));
  field.forEach(([x, y], i) => { const [wx, wy] = wob(x, y, t, R); if (i) ctx.lineTo(wx, wy); else ctx.moveTo(wx, wy); });
  ctx.lineTo(374, HUD + TH); ctx.lineTo(186, HUD + TH); ctx.closePath();
  ctx.fillStyle = 'rgba(5,3,10,0.65)'; ctx.fill('evenodd');

  const rk = IMG.rock;
  if (A.ambientRain) {
    ctx.save();
    for (const d of A.ambientRain) {
      ctx.globalAlpha = d.a;
      ctx.strokeStyle = d.ph > 3.14 ? LIME : PINK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(d.x, d.y + HUD - 14); ctx.lineTo(d.x, d.y + HUD); ctx.stroke();
      if (rk) ctx.drawImage(rk, d.x - d.sz / 2, d.y + HUD - d.sz / 2, d.sz, d.sz);
    }
    ctx.restore();
  }

  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  TA.walls.forEach((pts, wi) => {
    wobPath(pts, t, R, false);
    ctx.strokeStyle = acidHue(wi * 90, 55); ctx.globalAlpha = 0.24; ctx.lineWidth = 16; ctx.stroke();
    ctx.globalAlpha = 0.7; ctx.lineWidth = 6; ctx.stroke();
    ctx.globalAlpha = 1; ctx.strokeStyle = '#f4ffd0'; ctx.lineWidth = 2.2; ctx.stroke();
  });
  for (const df of TA.deflectors) {
    ctx.save(); ctx.strokeStyle = df.flash > 0.1 ? '#fff' : CYAN; ctx.lineWidth = 8 + df.flash * 4;
    if (!headless) { ctx.shadowColor = CYAN; ctx.shadowBlur = 14; }
    ctx.beginPath(); ctx.moveTo(df.ax, df.ay + HUD); ctx.lineTo(df.bx, df.by + HUD); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();
  }
  for (const kk of TA.kickers) {
    ctx.save(); ctx.strokeStyle = kk.flash > 0.1 ? '#fff' : PINK; ctx.lineWidth = 9 + kk.flash * 5;
    if (!headless) { ctx.shadowColor = PINK; ctx.shadowBlur = 16; }
    ctx.beginPath(); ctx.moveTo(kk.ax, kk.ay + HUD); ctx.lineTo(kk.bx, kk.by + HUD); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.restore();
  }
  for (const p of TA.posts) {
    const py = p.y + HUD, pr = p.r + p.flash * 4;
    ctx.save();
    ctx.fillStyle = p.flash > 0.1 ? '#fff' : LIME;
    if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 12 + p.flash * 10; }
    ctx.beginPath(); ctx.arc(p.x, py, pr, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#0c0814'; ctx.beginPath(); ctx.arc(p.x, py, pr * 0.45, 0, 6.2832); ctx.fill();
    ctx.restore();
  }
  for (const sl of TA.slings) {
    wobPath(sl.pts, t, R, true); ctx.fillStyle = acidHue(180 + sl.side * 60, 50); ctx.globalAlpha = 0.28 + 0.5 * sl.flash; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = sl.flash > 0.1 ? '#fff' : acidHue(sl.side * 60, 65); ctx.lineWidth = 4; ctx.stroke();
  }
  for (const b of TA.bumpers) {
    const br = b.r * (1 + 0.06 * Math.sin(t * 2.6 + b.x) * R) + b.flash * 6;
    ctx.globalAlpha = 0.35 + 0.45 * b.flash; ctx.fillStyle = acidHue(b.x, 50); ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br + 11, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
    if (b.face < 0) {
      const lg = IMG.logo;
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.fill();
      if (lg) { const sz = br * 2.5, ar = lg.height / lg.width; ctx.save(); ctx.translate(b.x, b.y + HUD); ctx.rotate(0.12 * Math.sin(t * 1.3) * R); ctx.drawImage(lg, -sz / 2, -sz * ar / 2 - 5, sz, sz * ar); ctx.restore(); }
    } else {
      const k = t / 3 + b.face * 2.1, i0 = Math.floor(k) % 5, i1 = (i0 + 1) % 5, mix = clamp((k % 1) * 3 - 2, 0, 1);
      ctx.save(); ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.clip(); ctx.fillStyle = INK; ctx.fill();
      if (IMG['face' + i0]) { ctx.globalAlpha = 1 - mix; ctx.drawImage(IMG['face' + i0], b.x - br, b.y + HUD - br, br * 2, br * 2); }
      if (IMG['face' + i1] && mix > 0) { ctx.globalAlpha = mix; ctx.drawImage(IMG['face' + i1], b.x - br, b.y + HUD - br, br * 2, br * 2); }
      ctx.restore();
    }
    ctx.strokeStyle = b.flash > 0.1 ? '#fff' : acidHue(b.x + 120, 62); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, br, 0, 6.2832); ctx.stroke();
  }
  for (const m of TA.megas) {
    const my = m.y + HUD, mr = m.r + m.flash * 5;
    ctx.save();
    ctx.fillStyle = '#0e0618'; ctx.beginPath(); ctx.arc(m.x, my, mr, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = m.flash > 0.1 ? '#fff' : GOLD; ctx.lineWidth = 3.5;
    if (!headless) { ctx.shadowColor = GOLD; ctx.shadowBlur = 14 + m.flash * 12; }
    ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = uiFont(10, 900); ctx.fillStyle = LIME;
    ctx.fillText('JROK', m.x, my + 1);
    ctx.restore();
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const st of TA.stands) {
    const lit = A.laced[st.idx], y = st.y + HUD + Math.sin(t * 2 + st.idx) * 2 * R;
    ctx.fillStyle = lit ? LIME : 'rgba(5,6,5,0.88)'; ctx.beginPath(); ctx.arc(st.x, y, st.r + 3, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = st.flash > 0.1 ? '#fff' : lit ? LIME : acidHue(st.idx * 50, 62); ctx.lineWidth = 3; ctx.stroke();
    ctx.font = uiFont(13, 900); ctx.fillStyle = lit ? INK : acidHue(st.idx * 50, 72); ctx.fillText(LACED[st.idx], st.x, y + 1);
  }
  for (const r of A.rocks) {
    if (r.got) continue;
    const x = r.x, y = r.y + HUD, sz = 30 + 3 * Math.sin(t * 3 + r.ph);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(LIME, x, y, 22, 0.45); ctx.restore();
    if (rk) { ctx.save(); ctx.translate(x, y); ctx.rotate(t * 2 + r.ph); ctx.drawImage(rk, -sz / 2, -sz / 2, sz, sz); ctx.restore(); }
  }
  if (A.rain) {
    for (let i = 0; i < A.rain.length; i++) {
      const d = A.rain[i], x = d.x, y = d.y + HUD;
      if (y < HUD - 20 || y > HUD + TH + 20) continue;
      const tg = ctx.createLinearGradient(x, y - 34, x, y);
      tg.addColorStop(0, 'rgba(204,255,0,0)'); tg.addColorStop(1, i % 3 === 0 ? 'rgba(255,63,216,0.75)' : 'rgba(204,255,0,0.85)');
      ctx.strokeStyle = tg; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(x, y - 34); ctx.lineTo(x, y); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(i % 3 === 0 ? PINK : LIME, x, y, d.sz * 0.85, 0.48); ctx.restore();
      if (rk) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(d.rot);
        ctx.drawImage(rk, -d.sz / 2, -d.sz / 2, d.sz, d.sz);
        ctx.restore();
      } else {
        ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(x, y, d.sz * 0.35, 0, 6.2832); ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  for (const b of G.balls) {
    b.ghosts = b.ghosts || []; b.ghosts.push([b.x, b.y]); if (b.ghosts.length > 9) b.ghosts.shift();
    b.ghosts.forEach(([gx, gy], i) => { ctx.globalAlpha = 0.07 + i * 0.03; ctx.fillStyle = acidHue(i * 36, 60); ctx.beginPath(); ctx.arc(gx + Math.sin(t * 2 + i) * 3 * R, gy + HUD, b.r * (1.6 - i * 0.05), 0, 6.2832); ctx.fill(); });
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawFlippers();
}
function drawAcidTop() {
  const A = G.acid; if (!A) return; const t = A.el, left = Math.max(0, A.t), secs = Math.ceil(left);
  ctx.save();
  for (const b of G.balls) { ctx.strokeStyle = LIME; ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y + HUD, b.r + 4, 0, 6.2832); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = uiFont(12, 900); ctx.fillStyle = PAPER; ctx.fillText('TRIP', 552, HUD + 20);
  const big = secs <= 5 ? 50 + 5 * Math.sin(t * 3.2) : 46; ctx.font = `${big}px ${FONT}`; ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.strokeText(String(secs), 552, HUD + 84); ctx.fillStyle = secs <= 5 ? '#fff' : acidHue(0, 62); ctx.fillText(String(secs), 552, HUD + 84);
  ctx.textAlign = 'left'; ctx.font = uiFont(12, 900); ctx.fillStyle = PAPER; ctx.fillText('ACID TRIP · $JROK RAIN', 14, HUD + 26);
  ctx.font = `20px ${FONT}`; ctx.fillStyle = acidHue(140, 65); ctx.fillText('+' + fmt(G.score - A.start), 14, HUD + 52);
  ctx.font = uiFont(12, 800); ctx.fillStyle = LIME; ctx.fillText(`RAIN ${A.rainCaught || 0} · ${(A.rainMult || 1).toFixed(1)}X`, 14, HUD + 72);
  const bx = 558, by0 = HUD + 330, bhMax = 720, bh = bhMax * left / ACID.dur;
  ctx.fillStyle = 'rgba(204,255,0,0.1)'; ctx.fillRect(bx, by0, 24, bhMax);
  const gr = ctx.createLinearGradient(0, by0 + bhMax - bh, 0, by0 + bhMax); gr.addColorStop(0, acidHue(0, 60)); gr.addColorStop(0.5, acidHue(120, 55)); gr.addColorStop(1, acidHue(240, 55));
  ctx.fillStyle = gr; ctx.fillRect(bx, by0 + bhMax - bh, 24, bh);
  for (let i = 0; i < 3; i++) drip(ctx, bx + 4 + i * 8, by0 + bhMax - bh, 6 + 8 * (0.5 + 0.5 * Math.sin(t * 1.5 + i * 2)), 4, acidHue(i * 40, 60));
  if (secs <= 5) { ctx.textAlign = 'center'; ctx.font = uiFont(14, 900); ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 3); ctx.fillText('COMING DOWN', 280, HUD + 1085); }
  if (t < 1.2) { ctx.globalAlpha = (1 - t / 1.2) * 0.85; ctx.fillStyle = INK; ctx.fillRect(0, HUD, LW, TH); }
  ctx.restore();
}
function drawAcidFade(dt) { // the trip's afterglow fades smoothly off the main table
  G.acidFade = Math.max(0, G.acidFade - dt); if (!AV.fb) return;
  ctx.save(); ctx.globalAlpha = (G.acidFade / 1.4) * 0.7; ctx.drawImage(AV.fb, 0, HUD, LW, TH); ctx.restore();
}

// ---------------------------------------------------------------- highscores
const HS_KEY = 'hoodjunkies_pinball_scores_v1';
const DEFAULT_HS = [['OVR', 12000000], ['TRP', 8000000], ['ROK', 6000000], ['JNK', 4500000], ['COK', 3500000],
  ['FNZ', 2500000], ['NUL', 1800000], ['PAK', 1200000], ['CUZ', 800000], ['HOD', 400000]];
function loadScores() {
  try { const s = JSON.parse(localStorage.getItem(HS_KEY)); if (Array.isArray(s) && s.length) return s.filter(e => Array.isArray(e) && typeof e[1] === 'number').slice(0, 10).map(e => [cleanName(e[0]) || 'JNK', e[1], typeof e[2] === 'number' ? e[2] : 0, cleanHandle(e[3])]); } catch (e) {}
  return DEFAULT_HS.map(e => e.slice());
}
function saveScores(list) { try { localStorage.setItem(HS_KEY, JSON.stringify(list.slice(0, 10))); } catch (e) {} }
const NAME_BAD = /[^A-Z0-9$!\-_ ]/g;
function cleanName(s, max) { return String(s == null ? '' : s).toUpperCase().replace(NAME_BAD, '').trim().slice(0, max || 3); }
// X handles: validated to ^[A-Za-z0-9_]{1,15}$ (leading @ stripped). Online they ride in the guest name as "ABC @handle".
const HANDLE_KEY = 'hoodjunkies_pinball_xhandle_v1', HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
function cleanHandle(h) { if (typeof h !== 'string') return ''; h = h.trim().replace(/^@+/, ''); return HANDLE_RE.test(h) ? h : ''; }
function splitName(raw) { const t = String(raw == null ? '' : raw).trim(), m = t.match(/^(.*?)\s*@([A-Za-z0-9_]{1,15})$/); return m ? [cleanName(m[1], 10) || '???', m[2]] : [cleanName(t, 10) || '???', '']; }
function joinName(name, handle) { const h = cleanHandle(handle); return h ? name + ' @' + h : name; }
function xUrl(h) { h = cleanHandle(h); return h ? 'https://x.com/' + h : null; }
function storedHandle() { try { return cleanHandle(localStorage.getItem(HANDLE_KEY) || ''); } catch (e) { return ''; } }
let HS = DEFAULT_HS.map(e => e.slice());
function qualifies(score) { return score > 0 && (HS.length < 10 || score > HS[HS.length - 1][1] || qualifiesOnline(score)); }
// ---------------------------------------------------------------- online high scores (LootLocker guest leaderboards)
// Everything here is async, time-limited and failure-tolerant: the game never waits on the network.
// Without js/config.js (or offline, or on file://) the game just uses the localStorage list above.
const PEND_KEY = 'hoodjunkies_pinball_pending_v1', PID_KEY = 'hoodjunkies_pinball_pid_v1';
const BOARD_KEYS = ['alltime', 'weekly', 'daily'], TAB_NAMES = ['ALL TIME', 'WEEK', 'TODAY'];
const NET = { sess: null, sessP: null, ok: null, fetching: false, boards: {}, tab: 0, lastFetch: 0, flushing: false, retryT: null, retryN: 0, lastName: null, pend: 0, pidMem: null, submitted: 0 };
function netCfg() { const c = window.HJ_CONFIG; return c && c.lootlockerDomain && c.gameKey && c.boards ? c : null; }
function netOn() { return !headless && !!netCfg() && /^https?:$/.test(location.protocol) && !/[?&]nonet\b/.test(location.search); }
function netBase() { return netCfg().lootlockerDomain.replace(/\/*$/, '/'); }
function netMs() { return (netCfg() && netCfg().timeoutMs) || 8000; }
function rndHex(n) { let o = ''; try { const a = new Uint8Array(n); crypto.getRandomValues(a); for (const v of a) o += (v & 255).toString(16).padStart(2, '0'); } catch (e) { while (o.length < n * 2) o += Math.floor(Math.random() * 16).toString(16); } return o; }
function getPid() {
  try { let p = localStorage.getItem(PID_KEY); if (!p || !/^[A-Za-z0-9_-]{8,64}$/.test(p)) { p = 'hj-' + rndHex(12); localStorage.setItem(PID_KEY, p); } return p; }
  catch (e) { return NET.pidMem || (NET.pidMem = 'hj-' + rndHex(12)); }
}
function loadPending() { try { const q = JSON.parse(localStorage.getItem(PEND_KEY)); if (Array.isArray(q)) return q.filter(e => e && typeof e.score === 'number' && typeof e.name === 'string' && Array.isArray(e.boards)).map(e => Object.assign(e, { name: cleanName(e.name) || 'JNK', handle: cleanHandle(e.handle) })); } catch (e) {} return []; }
function savePending(q) { NET.pend = q.length; try { localStorage.setItem(PEND_KEY, JSON.stringify(q.slice(0, 20))); } catch (e) {} }
// fetch with a hard timeout; resolves {status, ok, json}, rejects on network error/timeout
function lootFetch(url, opts, ms) {
  return new Promise((resolve, reject) => {
    let done = false; const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = setTimeout(() => { if (done) return; done = true; try { if (ctl) ctl.abort(); } catch (e) {} reject(Object.assign(new Error('timeout'), { timeout: true })); }, ms);
    fetch(url, Object.assign({}, opts, ctl ? { signal: ctl.signal } : {}))
      .then(r => r.text().then(t => { let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {} return { status: r.status, ok: r.ok, json: j }; }))
      .then(res => { if (done) return; done = true; clearTimeout(to); resolve(res); })
      .catch(err => { if (done) return; done = true; clearTimeout(to); reject(err); });
  });
}
function netSession(force) {
  if (!force && NET.sess) return Promise.resolve(NET.sess);
  if (NET.sessP) return NET.sessP;
  const c = netCfg();
  NET.sessP = lootFetch(netBase() + 'game/v2/session/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ game_key: c.gameKey, game_version: c.gameVersion || '1.0', player_identifier: getPid() }) }, netMs())
    .then(r => {
      if (!r.ok || !r.json || !r.json.session_token) throw Object.assign(new Error('session ' + r.status), { status: r.status });
      NET.sess = { token: r.json.session_token, pid: String(r.json.player_id) }; NET.lastName = typeof r.json.player_name === 'string' ? r.json.player_name : null;
      return NET.sess;
    })
    .then(v => { NET.sessP = null; return v; }, e => { NET.sessP = null; throw e; });
  return NET.sessP;
}
// authenticated call; refreshes the session once on 401/403 and retries
function netApi(method, path, body, retried) {
  let used = null;
  return netSession(false).then(s => { used = s.token; return lootFetch(netBase() + path, { method, headers: { 'Content-Type': 'application/json', 'x-session-token': s.token }, body: body ? JSON.stringify(body) : undefined }, netMs()); })
    .then(r => {
      if ((r.status === 401 || r.status === 403) && !retried) { if (NET.sess && NET.sess.token === used) NET.sess = null; return netSession(false).then(() => netApi(method, path, body, true)); }
      if (!r.ok) { if (r.status >= 500 || r.status === 401 || r.status === 403 || r.status === 429) NET.ok = false; throw Object.assign(new Error('http ' + r.status), { status: r.status }); }
      NET.ok = true; return r.json;
    }, e => { NET.ok = false; throw e; });
}
function permanentErr(e) { const s = e && e.status; return s >= 400 && s < 500 && s !== 401 && s !== 403 && s !== 429 && s !== 408; }
function normItems(j) {
  const a = j && Array.isArray(j.items) ? j.items : [], pid = NET.sess ? NET.sess.pid : null, out = [];
  for (const it of a) {
    const sc = Number(it && it.score); if (!isFinite(sc) || sc < 0) continue;
    const pl = it.player || {}, [nm, hd] = splitName(typeof it.metadata === 'string' && it.metadata.trim() ? it.metadata : pl.name);
    out.push([nm, Math.floor(sc), pid != null && (String(it.member_id) === pid || String(pl.id) === pid), hd]);
  }
  return out.sort((x, y) => y[1] - x[1]).slice(0, 10);
}
function refreshBoards(force) {
  if (!netOn()) return;
  const now = Date.now(), c = netCfg();
  if (NET.fetching || now - NET.lastFetch < (force ? 4000 : 60000)) return;
  NET.fetching = true; NET.lastFetch = now;
  Promise.all(BOARD_KEYS.map(b => netApi('GET', 'game/leaderboards/' + c.boards[b].key + '/list?count=10').then(j => [b, normItems(j)])))
    .then(rs => { for (const [b, rows] of rs) NET.boards[b] = { t: Date.now(), rows }; NET.fetching = false; }, () => { NET.fetching = false; });
}
function scheduleRetry() {
  clearTimeout(NET.retryT); NET.retryN = Math.min(NET.retryN + 1, 5);
  NET.retryT = setTimeout(() => { NET.retryT = null; flushPending(); }, Math.min(300000, 10000 * Math.pow(2, NET.retryN)));
}
function queueSubmit(name, score, handle) {
  if (!netOn() || !(score > 0)) return;
  const q = loadPending(); q.push({ name, score, handle: cleanHandle(handle), ts: Date.now(), boards: BOARD_KEYS.slice(), tries: 0 }); savePending(q.slice(-20));
  NET.retryN = 0; flushPending();
}
function flushPending() {
  if (!netOn() || NET.flushing) return Promise.resolve();
  const q = loadPending(); NET.pend = q.length; if (!q.length) return Promise.resolve();
  const c = netCfg(); NET.flushing = true; clearTimeout(NET.retryT); NET.retryT = null;
  const step = () => {
    const e = q[0]; if (!e) return Promise.resolve();
    const full = joinName(e.name, e.handle);
    const patch = n => netApi('PATCH', 'game/player/name', { name: n }).then(() => { NET.lastName = n; });
    const setName = NET.lastName === full ? Promise.resolve() : patch(full).catch(err => { if (!permanentErr(err)) throw err; if (full !== e.name) return patch(e.name).catch(er2 => { if (!permanentErr(er2)) throw er2; }); });
    return setName.then(() => {
      const next = () => {
        const b = e.boards[0]; if (!b) return Promise.resolve();
        return netApi('POST', 'game/leaderboards/' + c.boards[b].key + '/submit', { score: e.score, member_id: NET.sess.pid, metadata: full })
          .then(() => { e.boards.shift(); savePending(q); return next(); }, err => { if (permanentErr(err)) { e.boards.shift(); savePending(q); return next(); } throw err; });
      };
      return next();
    }).then(() => { q.shift(); NET.submitted++; savePending(q); return step(); });
  };
  return step().then(() => { NET.flushing = false; NET.retryN = 0; refreshBoards(true); setTimeout(() => refreshBoards(true), 4500); /* board reads lag submits by a few seconds */ }, () => {
    NET.flushing = false; if (q[0] && ++q[0].tries > 40) q.shift(); savePending(q); scheduleRetry();
  });
}
function netKick() { if (!netOn()) return; if (!NET.retryT) flushPending(); refreshBoards(false); }
window.addEventListener('online', () => { NET.retryN = 0; NET.lastFetch = 0; if (netOn()) { flushPending(); refreshBoards(true); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && netOn() && NET.pend) flushPending(); });
function weekStartUTC() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * 864e5; }
function dayStartUTC() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
// rows for a tab: online list when reachable, otherwise this device's saved scores
function boardRows(tab) {
  const b = BOARD_KEYS[tab];
  if (netOn() && NET.ok !== false) {
    if (NET.boards[b]) return { src: 'online', rows: NET.boards[b].rows };
    if (NET.fetching || NET.sessP) return { src: 'loading', rows: [] };
  }
  if (tab === 0) return { src: 'local', rows: HS };
  const from = tab === 1 ? weekStartUTC() : dayStartUTC();
  return { src: 'local', rows: HS.filter(e => e[2] >= from) };
}
function qualifiesOnline(score) {
  if (!netOn() || NET.ok === false) return false;
  return BOARD_KEYS.some(b => { const r = NET.boards[b] && NET.boards[b].rows; return r && (r.length < 10 || score > r[r.length - 1][1]); });
}
function bestScore() { const a = NET.boards.alltime; return netOn() && NET.ok !== false && a && a.rows.length ? a.rows[0][1] : (HS[0] ? HS[0][1] : 0); }
function switchTab(d) { NET.tab = (NET.tab + d + 3) % 3; G.modeT = Math.min(G.modeT, 1); Audio.S.tick(); }
const TAB_X = 65, TAB_W = 150, TAB_GAP = 10;
function tabHit(x, y) { if (y < HUD + 180 || y > HUD + 232 || x < TAB_X - 6 || x > TAB_X + 3 * TAB_W + 2 * TAB_GAP + 6) return -1; return Math.max(0, Math.min(2, Math.floor((x - TAB_X + TAB_GAP / 2) / (TAB_W + TAB_GAP)))); }
const INIT = { letters: [0, 0, 0], pos: 0, newIdx: -1 };
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$!-_ ';
function commitInitials() {
  INIT.name = cleanName(INIT.letters.map(i => ALPHA[i]).join('')) || 'JNK'; INIT.score = Math.floor(G.score);
  if (headless || !document.body) { finishEntry(''); return; }
  G.mode = 'handle'; G.modeT = 0; showHandleUI(); // optional X handle step (real <input>, so phone keyboards open)
}
function finishEntry(handle) {
  const name = INIT.name || 'JNK', sc = INIT.score || 0, h = cleanHandle(handle);
  HS.push([name, sc, Date.now(), h]); HS.sort((a, b) => b[1] - a[1]); HS = HS.slice(0, 10);
  INIT.newIdx = HS.findIndex(e => e[0] === name && e[1] === sc);
  saveScores(HS); G.stats.saved++;
  queueSubmit(name, sc, h);
  goScores();
}
// ---- X handle entry overlay (DOM built with createElement/textContent only)
const HUI = { el: null, input: null, err: null };
function handleUI() {
  if (HUI.el) return HUI;
  const css = document.createElement('style');
  css.textContent = `#hjHandle{position:fixed;z-index:20;display:none;flex-direction:column;align-items:stretch;gap:.7em;box-sizing:border-box;font-family:"Velum Stroke","Arial Black",Impact,sans-serif;color:#ccff00}
#hjHandle .hjh-row{display:flex;align-items:center;border:3px solid #ccff00;background:#050605;padding:.15em .6em;box-shadow:0 0 14px rgba(204,255,0,.35)}
#hjHandle .hjh-at{font-size:1.7em;margin-right:.15em}
#hjHandle input{flex:1;min-width:0;background:transparent;border:0;outline:0;color:#ccff00;font-family:"Velum Stroke","Space Grotesk",system-ui,sans-serif;caret-color:#ccff00;padding:.45em 0;letter-spacing:0}
#hjHandle input::placeholder{color:#55642f}
#hjHandle .hjh-btns{display:flex;gap:.8em}
#hjHandle button{flex:1;font:inherit;font-size:1.3em;padding:.55em 0;cursor:pointer;background:#050605;color:#ccff00;border:3px solid #ccff00;touch-action:manipulation}
#hjHandle button.hjh-save{background:#ccff00;color:#050605}
#hjHandle .hjh-err{min-height:1.1em;font-size:.85em;color:#ff4d3d;text-align:center}
#hjHandle button:focus-visible,#hjHandle input:focus-visible{outline:2px dashed #fff;outline-offset:3px}`;
  document.head.appendChild(css);
  const el = document.createElement('div'); el.id = 'hjHandle'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Add your X handle (optional)');
  const row = document.createElement('label'); row.className = 'hjh-row';
  const at = document.createElement('span'); at.className = 'hjh-at'; at.textContent = '@';
  const input = document.createElement('input');
  input.type = 'text'; input.maxLength = 16; input.placeholder = 'yourhandle'; input.autocomplete = 'off'; input.spellcheck = false; input.name = 'xhandle';
  input.setAttribute('autocapitalize', 'none'); input.setAttribute('autocorrect', 'off'); input.setAttribute('enterkeyhint', 'done'); input.setAttribute('aria-label', 'X handle (optional)');
  const err = document.createElement('div'); err.className = 'hjh-err'; err.setAttribute('aria-live', 'polite');
  const btns = document.createElement('div'); btns.className = 'hjh-btns';
  const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'hjh-skip'; skip.textContent = 'SKIP';
  const save = document.createElement('button'); save.type = 'button'; save.className = 'hjh-save'; save.textContent = 'SAVE';
  row.append(at, input); btns.append(skip, save); el.append(row, err, btns); document.body.appendChild(el);
  input.addEventListener('input', () => { const c = input.value.replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 15); if (c !== input.value) input.value = c; err.textContent = ''; G.modeT = 0; });
  input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); submitHandle(true); } else if (e.key === 'Escape') { e.preventDefault(); submitHandle(false); } });
  save.addEventListener('click', () => submitHandle(true)); skip.addEventListener('click', () => submitHandle(false));
  [save, skip].forEach(b => b.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') submitHandle(false); }));
  Object.assign(HUI, { el, input, err, save, skip }); return HUI;
}
function placeHandleUI() {
  if (!HUI.el || HUI.el.style.display === 'none') return;
  const r = canvas.getBoundingClientRect();
  Object.assign(HUI.el.style, { left: (r.left + 80 * VS) + 'px', top: (r.top + (HUD + 410) * VS) + 'px', width: ((LW - 160) * VS) + 'px', fontSize: Math.max(11, 17 * VS) + 'px' });
  HUI.input.style.fontSize = Math.max(16, 24 * VS) + 'px'; // >=16px so iOS does not zoom
}
function showHandleUI() {
  const ui = handleUI(); ui.input.value = storedHandle(); ui.err.textContent = ''; ui.el.style.display = 'flex'; placeHandleUI();
  try { ui.input.focus({ preventScroll: true }); if (ui.input.value) ui.input.select(); } catch (e) {}
}
function hideHandleUI() { if (HUI.el) { HUI.el.style.display = 'none'; try { HUI.input.blur(); } catch (e) {} } try { canvas.focus({ preventScroll: true }); } catch (e) {} }
function submitHandle(save) {
  if (G.mode !== 'handle') return;
  let h = '';
  if (save && HUI.input) {
    const raw = HUI.input.value.trim().replace(/^@+/, '');
    if (raw && !HANDLE_RE.test(raw)) { HUI.err.textContent = 'LETTERS, NUMBERS AND _ ONLY · MAX 15'; return; }
    h = raw; if (h) try { localStorage.setItem(HANDLE_KEY, h); } catch (e) {}
  }
  hideHandleUI(); Audio.S.tick(); finishEntry(h);
}
function drawHandle() {
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 180, 560);
  ctx.textAlign = 'center'; graffiti(ctx, 'NEW HIGH SCORE', LW / 2, HUD + 250, 44, -0.04, LIME, 1, 5, seeded(3), 500);
  ctx.font = `30px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(`${INIT.name || ''}  ${fmt(INIT.score || 0)}`, LW / 2, HUD + 305);
  fitFont(ctx, 'ADD YOUR X HANDLE', 24, 480); ctx.fillStyle = LIME; ctx.fillText('ADD YOUR X HANDLE', LW / 2, HUD + 355);
  fitFont(ctx, 'OPTIONAL · THE WHOLE BLOCK SEES IT', 13, 480); ctx.fillStyle = '#8a9678'; ctx.fillText('OPTIONAL · THE WHOLE BLOCK SEES IT', LW / 2, HUD + 382);
  ctx.font = `12px ${FONT}`; ctx.fillStyle = '#5f6955'; ctx.fillText(isTouch ? 'TAP SAVE OR SKIP' : 'ENTER = SAVE · ESC = SKIP', LW / 2, HUD + 700);
  ctx.restore();
}
// clickable @handles on the boards (rects in logical coords, rebuilt every frame the board is drawn)
const HANDLE_HITS = []; let pendingLink = null;
function handleHit(x, y) { if (G.mode !== 'scores' && G.mode !== 'attract') return null; for (const r of HANDLE_HITS) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.handle; return null; }
function openX(h) { const u = xUrl(h); if (!u) return; try { window.open(u, '_blank', 'noopener,noreferrer'); } catch (e) {} }
function goScores() { G.menuBoard = false; G.mode = 'scores'; G.modeT = 0; NET.tab = 0; refreshBoards(true); }

// ---------------------------------------------------------------- game flow
function startGame() {
  Audio.init(); Audio.S.start(); netKick();
  nudgeResetBall(); rivalReset(); FX.lights = []; FX.cut = null; HITSTOP.left = 0;
  newGameState(); G.mode = 'play'; G.modeT = 0; G.stats.games++;
  FX.callouts = []; FX.pops = [];
  v3StartGame();
  v4StartGame();
  startBall(true);
  callout('THE TRAP IS OPEN', CHARS[CREW.sel].nick + ' · ' + PERKS[CREW.sel].short, CHARS[CREW.sel].color, 1.05);
}
function startBall(first) {
  G.balls = []; serveBall(); G.ballSave = 10; G.ballStartScore = G.score; G.ballJrok = 0;
  G.level = 1; G.levelJrok = 0; G.bonusX = 1; G.storm = 0;
  G.skill.lane = Math.floor(Math.random() * 4); G.skill.t = 0;
  plunge = { held: false, p: 0, auto: 0 }; G.stats.ballsPlayed++; nudgeResetBall(); v3StartBall();
  if (!first) callout(`BALL ${G.ballNum}`, 'GET ON OR GET OFF', LIME, 1.6);
}
function drainBall(b) {
  b.state = 'gone'; G.stats.drains++;
  const live = G.balls.filter(x => x.state !== 'gone').length;
  if (G.ballSave > 0) {
    G.serveQueue++; G.serveT = 0.6; callout('BALL SAVED', 'YOU STILL OWN IT THE WHOLE TIME', LIME, 1.4); Audio.S.save(); return;
  }
  if (live + G.serveQueue >= 2) { return; }
  if (live + G.serveQueue === 1) { endMultiball(); return; }
  // ball over
  endMultiball(); if (G.md) { G.md = null; }
  Audio.S.drain(); shake(8); flash(DANGER, 0.3);
  const raw = (G.ballJrok * 2500 + G.clockIns * 25000 + G.hoodDone * 50000) * G.bonusX;
  const fee = Math.round(raw * 0.02);
  G.bonus = { raw, fee, t: 0, dur: 3.2, given: false, x: G.bonusX };
  G.mode = 'bonus'; G.modeT = 0;
  G.pipes = { gold: false, diamond: false }; G.rocks = [];
}
function finishBonus() {
  if (!G.bonus.given) { G.score += G.bonus.raw - G.bonus.fee; G.bonus.given = true; }
  if (G.extra > 0) { G.extra--; G.mode = 'play'; startBall(); callout('SHOOT AGAIN', "WE AIN'T GOING NOWHERE", GOLD); return; }
  if (G.ballNum < G.ballsPerGame) { G.ballNum++; G.mode = 'play'; startBall(); return; }
  gameOver();
}
function gameOver() {
  Audio.S.gameover(); G.balls = []; (G.stats.scores = G.stats.scores || []).push(Math.floor(G.score));
  G.lastScore = G.score; RUN.score = Math.max(RUN.score, Math.floor(G.score)); RUN.jrok = Math.max(RUN.jrok, G.jrok); dailyCheck(); CARD.preview = false;
  if (qualifies(G.score)) { G.mode = 'initials'; G.modeT = 0; INIT.letters = [0, 0, 0]; INIT.pos = 0; }
  else goScores();
}

// ---------------------------------------------------------------- anti-stuck watchdog
function watchdog(b, dt) {
  if (b.state !== 'play') { b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0; return; }
  // never-escape safety net
  if (!isFinite(b.x) || !isFinite(b.y) || !isFinite(b.vx) || !isFinite(b.vy)) { G.stats.nan++; teleport(b); return; }
  if (b.y > TH + 10 && b.x < 541) { if (G.acid) acidRespawn(b); else drainBall(b); return; }
  if (b.x < 0 || b.x > LW || b.y < -40 || b.y > TH + 60) { G.stats.oob++; teleport(b); return; }
  if (inShooter(b) && b.y > 990) { // resting on the plunger is legit; auto-plunge after a while
    b.waitT += dt; b.stuckT = 0; b.hist.length = 0;
    const limit = (G.multiball || G.serveQueue || b.autoServe) ? 0.7 : 9;
    if (b.waitT > limit && !plunge.held) { if (launch(rand(0.75, 1))) { if (limit > 1) callout('GET ON OR GET OFF', 'AUTO PLUNGE', LIME, 1.1); } }
    return;
  }
  b.waitT = 0;
  b.histT += dt;
  if (b.histT >= 0.1) {
    b.histT = 0; b.hist.push([b.x, b.y]); if (b.hist.length > 30) b.hist.shift();
    b.longHist.push([b.x, b.y]); if (b.longHist.length > 100) b.longHist.shift();
  }
  // cradled on a held flipper is a player choice, not a stuck ball (but cap it at 12s)
  // ball being worked by a held/moving flipper (cradle, post pass, juggling) is player control, not stuck
  const cradled = G.time - b.lastFlip < 0.6 || T.flippers.some(f => G.time - (f.lastHeld || -99) < 0.6 && Math.hypot(b.x - f.px, b.y - f.py) < 90);
  const box = h => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of h) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return Math.max(x1 - x0, y1 - y0); };
  let stuck = '';
  if (b.hist.length >= 28 && box(b.hist) < 28 && !cradled) stuck = 'still';            // ~3 s in a tiny area
  b.cradleT = cradled && b.hist.length >= 10 && box(b.hist.slice(-10)) < 40 ? (b.cradleT || 0) + dt : 0;
  if (b.cradleT > 15) stuck = 'afk-cradle';                                                  // AFK cradle cap
  if (b.longHist.length >= 100 && box(b.longHist) < 90 && !cradled) stuck = 'circling';   // ~10 s circling a small zone
  // measure (for tests): continuous time in small area
  if (b.hist.length >= 5) { const bx = box(b.hist.slice(-5)); b.stuckT = (bx < 6 && !cradled) ? b.stuckT + dt : 0; G.stats.maxStuck = Math.max(G.stats.maxStuck, b.stuckT); }
  if (stuck) unstick(b, stuck);
}
function unstick(b, why = '') {
  G.stats.kicks++; (G.stats.kickAt = G.stats.kickAt || []).push([Math.round(b.x), Math.round(b.y), why, T.flippers.map(f => (f.held ? 'H' : 'r') + f.a.toFixed(2)).join('|'), +(G.time - b.lastFlip).toFixed(2)]);
  if (G.time - b.lastKick < 8) b.kicks++; else b.kicks = 1;
  b.lastKick = G.time; b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0;
  if (b.kicks >= 3) { teleport(b); return; }
  b.vx = rand(-420, 420) + (b.x < 280 ? 200 : -200); b.vy = -rand(900, 1300);
  shake(8); burst(b.x, b.y, LIME, 16); callout("THE HOOD DON'T SLEEP", 'BALL KICKED LOOSE', LIME, 1.2);
}
function teleport(b) {
  G.stats.teleports++;
  b.x = SAFE_SPOT.x + rand(-30, 30); b.y = SAFE_SPOT.y; b.vx = rand(-150, 150); b.vy = -rand(200, 500);
  b.state = 'play'; b.kicks = 0; b.hist.length = 0; b.longHist.length = 0; b.ramp = null;
  burst(b.x, b.y, CYAN, 20);
}

// ---------------------------------------------------------------- per-tick update
function update(dt) {
  G.time += dt;
  if (G.mode !== 'play') return;
  // input → flippers
  const prevHeld = T.flippers.map(f => f.held);
  T.flippers[0].held = !NUDGE.tilt && (keys.left || touch.left || (bot && botState.flip[0]));
  T.flippers[1].held = !NUDGE.tilt && (keys.right || touch.right || (bot && botState.flip[1]));
  if (T.mini) { const mh = !G.acid && T.flippers[1].held; if (mh && !T.mini.held) Audio.S.miniflip(); T.mini.held = mh; }
  T.flippers.forEach(f => { if (f.held) f.lastHeld = G.time; });
  T.flippers.forEach((f, i) => { if (f.held && !prevHeld[i]) { Audio.S.flipper(i); if (!G.acid) { G.laneSpin++; rotateLanes(i === 0 ? -1 : 1); } } });
  nudgeUpdate(dt);
  if (G.acid) { acidUpdate(dt); if (bot) botThink(dt); rivalUpdate(); challengeUpdate(); return; } // main table state is frozen while tripping
  // plunger
  const pHeld = keys.plunge || touch.plunge || (bot && botState.plunge);
  if (pHeld) {
    if (!plunge.held) { PLUNGE.downT = 0; if (shooterBall()) Audio.S.pull(0); }
    plunge.held = true; PLUNGE.downT += dt;
    const before = plunge.p;
    plunge.p = Math.min(1, plunge.p + dt * 1.1);
    if (PLUNGE.dragId !== null && PLUNGE.dragged) plunge.p = Math.max(plunge.p, PLUNGE.dragP);
    if (shooterBall()) { Audio.S.spring(plunge.p); if (Math.floor(before * 4) !== Math.floor(plunge.p * 4)) Audio.S.pull(plunge.p); }
  } else if (plunge.held) {
    plunge.held = false;
    const tap = PLUNGE.downT < 0.18 && !(PLUNGE.dragged);
    if (shooterBall()) plungerRelease(plunge.p, tap); else launch(plunge.p);
    plunge.p = 0; PLUNGE.dragged = false; PLUNGE.dragId = null;
  }
  // serve queued balls (multiball / ball save) one at a time
  if (G.serveQueue > 0) { G.serveT -= dt; if (G.serveT <= 0 && !laneBusy()) { serveBall(); G.balls[G.balls.length - 1].autoServe = true; G.serveQueue--; G.serveT = 0.9; } }
  physicsTick();
  // ramps (scripted wireform ride) and saucer holds
  for (const b of G.balls) {
    if (b.state === 'ramp') {
      const r = b.ramp; r.t += dt / r.dur;
      const p = pathPoint(r.path, Math.min(1, r.t)); b.x = p[0]; b.y = p[1];
      if (!headless && Math.random() < 0.5) burst(b.x, b.y, LIME, 1, 60);
      if (r.t >= 1) { const e = r.path[r.path.length - 1]; b.x = e[0]; b.y = e[1]; b.vx = 0; b.vy = 380; b.state = 'play'; b.ramp = null; b.hist.length = 0; }
    } else if (b.state === 'held') {
      b.held += dt;
      if (b.held >= (b.holdFor || 1.1)) {
        b.state = 'play'; b.x = SAUCER.x; b.y = SAUCER.y - 4;
        const side = Math.random() < 0.5 ? -1 : 1; b.vx = side * rand(300, 420); b.vy = -rand(250, 480);
        Audio.S.thump(); shake(5); b.hist.length = 0; b.ejectT = G.time;
      }
    }
    watchdog(b, dt);
  }
  G.balls = G.balls.filter(b => b.state !== 'gone');
  // timers
  if (G.ballSave > 0) G.ballSave = Math.max(0, G.ballSave - dt);
  if (G.skill.t > 0) G.skill.t -= dt;
  if (G.combo.t > 0 && !(typeof OD !== 'undefined' && OD.active && CREW.sel === 1)) G.combo.t -= dt;
  for (const c of T.circs) { c.cool = Math.max(0, c.cool - dt); c.flash = Math.max(0, c.flash - dt * 4); }
  for (const s of T.segs) if (s.cool) s.cool = Math.max(0, s.cool - dt);
  T.slings.forEach(s => s.flash = Math.max(0, s.flash - dt * 5));
  if (G.dropReset > 0) { G.dropReset -= dt; if (G.dropReset <= 0) { G.drops = [false, false, false, false]; T.drops.forEach(d => d.on = true); } }
  if (G.storm > 0) { G.storm -= dt; }
  G.rockT -= dt; if (G.rockT <= 0) { spawnRock(); G.rockT = G.storm > 0 ? 0.35 : (G.md && G.md.id === 2 ? 0.8 : rand(2.5, 4.5)); }
  for (const r of G.rocks) { r.t += dt; if (r.t > r.life) r.got = true; }
  G.rocks = G.rocks.filter(r => !r.got);
  if (G.md) {
    G.md.t -= dt;
    if (G.md.id === 1) { G.ghost.t += dt; if (G.ghost.t > 3.5) { G.ghost.t = 0; pickGhost(); } }
    if (G.md && G.md.t <= 0) { callout('TIME UP', `${CHARS[G.md.id].mode} — RE-LIGHT IT`, DANGER, 1.6); const wasSmoke = G.md.id === 4; G.md = null; endMode(); if (wasSmoke && G.multiball && G.mbKind === 'smoke') G.mbKind = 'smoke-done'; }
  }
  if (G.wizard) { G.wizT -= dt; if (G.wizT <= 0) { G.wizard = false; G.mbKind = 'assemble'; callout('CROWN NAMED', 'IT LASTS UNTIL THE NEXT DAWN', GOLD); } }
  // safety: multiball flag but only one ball and nothing queued → end it cleanly
  if (G.multiball && G.serveQueue === 0 && G.balls.filter(b => b.state !== 'gone').length <= 1 && G.time - (G.mbStartT || 0) > 3) endMultiball();
  if (G.balls.length === 0 && G.serveQueue === 0 && G.mode === 'play') { // should never happen; recover
    serveBall();
  }
  if (G.score >= G.acidNext) tryAcid();
  rivalUpdate(); challengeUpdate();
  v3Update(dt);
  if (typeof v4Update === 'function') v4Update(dt);
  if (bot) botThink(dt);
}
function rotateLanes(dir) { // lane change: flippers rotate lit H-O-O-D lanes
  const l = G.lanes; if (dir > 0) l.unshift(l.pop()); else l.push(l.shift());
  G.skill.lane = (G.skill.lane + (dir > 0 ? 1 : 3)) % 4;
}
function pathPoint(path, t) {
  // arc-length param
  if (!path.cum) { let s = 0; path.cum = [0]; for (let i = 1; i < path.length; i++) { s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); path.cum.push(s); } path.total = s; }
  const d = t * path.total; let i = 1; while (i < path.length - 1 && path.cum[i] < d) i++;
  const s0 = path.cum[i - 1], s1 = path.cum[i], k = (d - s0) / (s1 - s0 || 1);
  return [lerp(path[i - 1][0], path[i][0], k), lerp(path[i - 1][1], path[i][1], k)];
}

// ---------------------------------------------------------------- autoplay bot (attract mode + soak tests)
function botThink(dt) {
  for (let s = 0; s < 2 && !botState.noflip; s++) {
    if (botState.flipT[s] > 0) { botState.flipT[s] -= dt; if (botState.flipT[s] <= 0) botState.flip[s] = false; continue; }
    const f = T.flippers[s];
    const want = G.balls.some(b => b.state === 'play' && b.y > 905 && b.y < 1010 && b.vy > -50 &&
      (s === 0 ? (b.x > 150 && b.x < 280) : (b.x > 280 && b.x < 410)) && Math.hypot(b.x - f.px, b.y - f.py) < 95);
    if (want && Math.random() < (botState.skill || 0.55)) { botState.flip[s] = true; botState.flipT[s] = rand(0.12, 0.3); }
    else if (Math.random() < 0.004) { botState.flip[s] = true; botState.flipT[s] = rand(0.05, 0.4); }
  }
  if (shooterBall() && !botState.plunge) { botState.plungeT += dt; if (botState.plungeT > 0.5) { botState.plunge = true; botState.plungeHold = rand(0.1, 1.0); } }
  if (botState.plunge) { botState.plungeHold -= dt; if (botState.plungeHold <= 0) { botState.plunge = false; botState.plungeT = 0; } }
}
botState.flip = [false, false];

// ---------------------------------------------------------------- rendering
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let VS = 1, VX = 0, VY = 0, DPR = 1; // view scale / offset (css px) for logical coords
let staticLayer = null, hudLayer = null, dotLayer = null, bgLayer = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = window.innerWidth, h = window.innerHeight;
  VS = Math.min(w / LW, h / LH); const cw = Math.floor(LW * VS), ch = Math.floor(LH * VS);
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  canvas.width = Math.floor(cw * DPR); canvas.height = Math.floor(ch * DPR);
  const r = canvas.getBoundingClientRect(); VX = r.left; VY = r.top;
  if (IMG.logo !== undefined) buildStatic();
}
function mkLayer(w, h, scale) { const c = document.createElement('canvas'); c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale); const x = c.getContext('2d'); x.scale(scale, scale); return [c, x]; }
function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

function drip(x2, x, y, len, w, color) {
  x2.fillStyle = color; x2.beginPath(); x2.moveTo(x - w / 2, y); x2.lineTo(x - w / 2, y + len); x2.arc(x, y + len, w / 2, Math.PI, 0, true); x2.lineTo(x + w / 2, y); x2.fill();
}
function graffiti(x2, text, x, y, size, rot, color, alpha, drips, R, maxW = 540) {
  x2.save(); x2.translate(x, y); x2.rotate(rot); x2.globalAlpha = alpha;
  x2.font = `${size}px ${FONT}`; const mw = x2.measureText(text).width; if (mw > maxW) { size = Math.floor(size * maxW / mw); x2.font = `${size}px ${FONT}`; } x2.textAlign = 'center'; x2.textBaseline = 'middle';
  x2.lineJoin = 'round'; x2.lineWidth = size * 0.16; x2.strokeStyle = 'rgba(0,0,0,0.9)'; x2.strokeText(text, 0, 0);
  x2.fillStyle = color; x2.fillText(text, 0, 0);
  if (drips) { const w = x2.measureText(text).width; for (let i = 0; i < drips; i++) drip(x2, 0, -w / 2 + R() * w, size * 0.25, size * (0.2 + R() * 0.8), size * 0.06 + R() * size * 0.05, color); }
  x2.restore();
}
function splat(x2, x, y, r, color, R) {
  x2.fillStyle = color; x2.beginPath(); x2.arc(x, y, r, 0, Math.PI * 2); x2.fill();
  for (let i = 0; i < 14; i++) { const a = R() * Math.PI * 2, d = r * (0.9 + R() * 1.4), rr = r * (0.06 + R() * 0.22); x2.beginPath(); x2.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, 0, Math.PI * 2); x2.fill(); }
}
function neonStroke(x2, draw, color, w, glow = 14) {
  x2.save(); x2.lineCap = 'round'; x2.lineJoin = 'round';
  x2.strokeStyle = '#000'; x2.lineWidth = w + 6; draw(); x2.stroke();
  x2.shadowColor = color; x2.shadowBlur = glow; x2.strokeStyle = color; x2.lineWidth = w; draw(); x2.stroke();
  x2.shadowBlur = 0; x2.strokeStyle = 'rgba(255,255,255,0.55)'; x2.lineWidth = Math.max(1, w * 0.3); draw(); x2.stroke();
  x2.restore();
}
function buildStatic() {
  const sc = VS * DPR;
  let x2; [staticLayer, x2] = mkLayer(LW, TH, sc);
  const R = seeded(1337);
  // v5: custom illustrated playfield deck art (street-art / graffiti mural), with the old brick wall as fallback
  if (IMG.playfield) {
    x2.drawImage(IMG.playfield, 0, 0, LW, TH);
    // gentle overall tone so hardware and the ball read crisply
    x2.fillStyle = 'rgba(6,2,14,0.16)'; x2.fillRect(0, 0, LW, TH);
    // darker, moodier lower playfield (flipper zone) so the silver ball and flippers pop
    const lz = x2.createLinearGradient(0, 560, 0, 1000); lz.addColorStop(0, 'rgba(4,1,10,0)'); lz.addColorStop(0.55, 'rgba(4,1,10,0.42)'); lz.addColorStop(1, 'rgba(4,1,10,0.62)');
    x2.fillStyle = lz; x2.fillRect(0, 560, LW, TH - 560);
    // spotlight pools
    for (const [sx, sy, sr, col] of [[280, 250, 260, 'rgba(204,255,0,0.10)'], [120, 520, 200, 'rgba(255,63,216,0.08)'], [450, 520, 200, 'rgba(167,77,255,0.10)']]) {
      const sp = x2.createRadialGradient(sx, sy, 10, sx, sy, sr); sp.addColorStop(0, col); sp.addColorStop(1, 'rgba(0,0,0,0)'); x2.fillStyle = sp; x2.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    }
  } else {
    const g = x2.createLinearGradient(0, 0, 0, TH); g.addColorStop(0, '#0e130a'); g.addColorStop(0.5, '#0a0d08'); g.addColorStop(1, '#050605');
    x2.fillStyle = g; x2.fillRect(0, 0, LW, TH);
  }
  // lineup frame (5 junkies) — painted plates
  for (let i = 0; i < 5; i++) { const x = 196 + i * 42, y = 790; x2.fillStyle = 'rgba(0,0,0,0.6)'; x2.beginPath(); x2.arc(x, y, 19, 0, Math.PI * 2); x2.fill(); }
  graffiti(x2, 'THE CREW', 280, 760, 13, 0, PAPER, 0.5, 0, R);
  // shooter lane floor (v5: brushed dark metal channel with neon edge strips)
  { const slg = x2.createLinearGradient(541, 0, 580, 0); slg.addColorStop(0, '#1b1d22'); slg.addColorStop(0.5, '#0a0b0e'); slg.addColorStop(1, '#23262c'); x2.fillStyle = slg; x2.fillRect(541, 300, 39, 800);
    x2.fillStyle = 'rgba(204,255,0,0.35)'; x2.fillRect(542, 300, 1.5, 800); x2.fillStyle = 'rgba(255,63,216,0.35)'; x2.fillRect(577, 300, 1.5, 800); }
  for (let y = 360; y < 1040; y += 40) { x2.fillStyle = 'rgba(204,255,0,0.25)'; x2.beginPath(); x2.moveTo(560, y); x2.lineTo(553, y + 12); x2.lineTo(567, y + 12); x2.fill(); }
  // orbit corridor floors
  x2.fillStyle = 'rgba(8,3,18,0.42)'; x2.fillRect(22, 282, 52, 290); x2.fillRect(486, 340, 52, 230);
  // apron: v5 sculpted metallic lower apron (drawn by v5StaticApron)
  v5StaticApron(x2, R);
  bakeDepth(x2);
  // walls
  for (const s of T.segs) {
    if (s.draw === 'none' || s.draw === 'drop' || s.draw === 'punch' || s.draw === 'slingface') continue;
    if (s.draw === 'gate') { neonStroke(x2, () => { x2.beginPath(); x2.moveTo(s.ax, s.ay); x2.lineTo(s.bx, s.by); }, CYAN, Math.max(2, s.r * 0.9), 10); continue; }
    v5ChromeRail(x2, s);
  }
  // sling bodies: v5 solid painted comic-graffiti slingshot plastics
  v5StaticSlings(x2);
  // $JROK coin lanes (inlanes)
  [[80, 840], [480, 840]].forEach(([x, y]) => { if (IMG.rock) { x2.globalAlpha = 0.85; x2.drawImage(IMG.rock, x - 11, y - 11, 22, 22); x2.globalAlpha = 1; } });
  // saucer hole
  const sh = x2.createRadialGradient(SAUCER.x, SAUCER.y, 2, SAUCER.x, SAUCER.y, 24); sh.addColorStop(0, '#000'); sh.addColorStop(0.7, '#050605'); sh.addColorStop(1, 'rgba(204,255,0,0.4)');
  x2.fillStyle = sh; x2.beginPath(); x2.arc(SAUCER.x, SAUCER.y, 24, 0, Math.PI * 2); x2.fill();
  // lane letters plates
  LANES.forEach((x, i) => { x2.fillStyle = 'rgba(0,0,0,0.5)'; x2.beginPath(); x2.arc(x, 165, 13, 0, Math.PI * 2); x2.fill(); });
  // labels
  const label = (t, x, y, rot = 0, c = PAPER, s = 11) => { x2.save(); x2.translate(x, y); x2.rotate(rot); x2.font = uiFont(s + 1, 900); x2.textAlign = 'center'; x2.textBaseline = 'middle'; const tw = x2.measureText(t).width; x2.globalAlpha = 0.78; x2.fillStyle = '#07040e'; x2.beginPath(); x2.roundRect ? x2.roundRect(-tw / 2 - 7, -s * 0.8, tw + 14, s * 1.6, 5) : x2.rect(-tw / 2 - 7, -s * 0.8, tw + 14, s * 1.6); x2.fill(); x2.strokeStyle = c; x2.globalAlpha = 0.45; x2.lineWidth = 1; x2.stroke(); x2.globalAlpha = 0.98; x2.fillStyle = c; x2.fillText(t, 0, 0.5); x2.restore(); };
  label('FURNACE', 143, 566, 0, LIME); label('KITCHEN', 417, 566, 0, LIME);
  label('STOVES', 280, 385, 0, PAPER, 10);
  label('PUNCH IN', 505, 750, -Math.PI / 2, PAPER, 10);
  label('J R O K', 55, 700, -Math.PI / 2, PAPER, 10);
  label('$JROK', 80, 868, 0, LIME, 9); label('$JROK', 480, 868, 0, LIME, 9);

  // background beside the table (desktop letterbox handled by body bg) — DMD dot pattern
  let d2; [dotLayer, d2] = mkLayer(LW, HUD, sc);
  d2.fillStyle = 'rgba(0,0,0,0.28)'; for (let y = 0; y < HUD; y += 3) for (let x = 0; x < LW; x += 3) d2.fillRect(x + 2, y + 2, 1, 1);
}

// ---------------------------------------------------------------- sprite cache (cheap glows instead of per-frame gradients/shadowBlur)
const SPR = {};
function glow(key, inner, outer = 'rgba(0,0,0,0)') {
  if (SPR[key]) return SPR[key];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (SPR[key] = c);
}
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function glowAt(color, x, y, r, a = 1) { const sp = glow(color, hexA(color, 0.9), hexA(color, 0)); ctx.globalAlpha = a; ctx.drawImage(sp, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }

// ---------------------------------------------------------------- dynamic draw
function insert(x, y, color, on, blink, size = 10, dir = -Math.PI / 2) {
  const a = on ? (blink ? 0.45 + 0.55 * (Math.sin(G.time * 12) > 0 ? 1 : 0.15) : 1) : 0.13;
  ctx.save(); ctx.translate(x, y + HUD); ctx.rotate(dir + Math.PI / 2);
  if (on) { ctx.globalCompositeOperation = 'lighter'; glowAt(color, 0, 0, size * 2.6, a * 0.6); ctx.globalCompositeOperation = 'source-over'; }
  ctx.globalAlpha = a; ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, -size * 1.4); ctx.lineTo(size, size * 0.6); ctx.lineTo(-size, size * 0.6); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawTable(dt) {
  ctx.drawImage(staticLayer, 0, HUD, LW, TH);
  const t = G.time;
  drawRailSheen(); drawLights(dt || 0);
  // shot arrows: lit by modes / multiball / ghost
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s]; let on = false, blink = false, col = LIME;
    if (G.multiball && s !== 'saucer') { on = true; blink = true; col = G.wizard ? GOLD : LIME; }
    if (s.includes('ramp') && G.lockLit && !G.multiball) { on = true; blink = true; col = LIME; }
    if (s === 'saucer' && (G.lockLit || G.modeLit || G.superLit)) { on = true; blink = true; col = G.superLit ? GOLD : G.lockLit ? LIME : CHARS[G.litChar].color; }
    if (G.md) {
      const c = CHARS[G.md.id].color;
      if (G.md.id === 1 && G.ghost.shot === s) { on = true; blink = true; col = c; }
      if ((G.md.id === 2 || G.md.id === 4) && s !== 'saucer') { on = true; col = c; }
      if (G.md.id === 3 && !G.md.hit[s]) { on = true; blink = true; col = c; }
    }
    if (G.combo.t > 0 && G.combo.last !== s && !on) { on = true; col = CYAN; }
    const dir = s === 'lorbit' ? -Math.PI / 2 - 0.15 : s === 'rorbit' ? -Math.PI / 2 + 0.15 : -Math.PI / 2;
    // v4 draws recessed arrow inserts instead
  }
  // v6: Illuminated H-O-O-D circular arcade rollover bulbs with dark metallic bezels
  LANES.forEach((x, i) => {
    const lit = G.lanes[i], skill = G.skill.t > 0 && G.skill.lane === i, cy = 166 + HUD, r = 15;
    const blinkOn = skill && Math.sin(t * 14) > 0;
    const activeCol = lit ? LIME : skill ? GOLD : '#4e5a44';
    ctx.save();
    if (lit || blinkOn) {
      ctx.globalCompositeOperation = 'lighter';
      glowAt(lit ? LIME : GOLD, x, cy, 30, lit ? 0.65 : 0.55);
      ctx.globalCompositeOperation = 'source-over';
    }
    const bz = ctx.createLinearGradient(x - r, cy - r, x + r, cy + r);
    bz.addColorStop(0, '#cfd6df'); bz.addColorStop(0.5, '#3b414a'); bz.addColorStop(1, '#111318');
    ctx.fillStyle = bz; ctx.beginPath(); ctx.arc(x, cy, r + 2.5, 0, Math.PI * 2); ctx.fill();
    const dg = ctx.createRadialGradient(x - 3, cy - 4, 2, x, cy, r);
    if (lit) { dg.addColorStop(0, '#f8ffc2'); dg.addColorStop(0.55, LIME); dg.addColorStop(1, '#486600'); }
    else if (blinkOn) { dg.addColorStop(0, '#fff4b8'); dg.addColorStop(0.55, GOLD); dg.addColorStop(1, '#6a4500'); }
    else { dg.addColorStop(0, '#2a2238'); dg.addColorStop(1, '#0c0814'); }
    ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = activeCol; ctx.lineWidth = lit || blinkOn ? 2 : 1.2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.38)'; ctx.beginPath(); ctx.ellipse(x - 3, cy - 6, 5.5, 2.5, -0.35, 0, Math.PI * 2); ctx.fill();
    ctx.font = uiFont(15, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = (lit || blinkOn) ? '#080c02' : 'rgba(232,240,220,0.75)';
    ctx.fillText(LANE_LETTERS[i], x, cy + 1);
    ctx.restore();
  });
  // v6: Dark-backed neon bevel plates for GOLD PIPE & DIAMOND PIPE
  [[205, 'GOLD PIPE', GOLD, G.pipes.gold], [355, 'DIAMOND PIPE', DIAMOND, G.pipes.diamond]].forEach(([px, txt, col, on]) => {
    ctx.save();
    const py = 197 + HUD, pw = 86, ph = 18;
    ctx.fillStyle = on ? 'rgba(18,14,6,0.92)' : 'rgba(8,6,14,0.82)';
    v5RR(ctx, px - pw / 2, py - ph / 2, pw, ph, 5); ctx.fill();
    ctx.strokeStyle = col; ctx.globalAlpha = on ? 0.95 : 0.42; ctx.lineWidth = on ? 1.8 : 1;
    if (on && !headless) { ctx.shadowColor = col; ctx.shadowBlur = 10; }
    v5RR(ctx, px - pw / 2, py - ph / 2, pw, ph, 5); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.font = uiFont(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = col; ctx.globalAlpha = on ? 1 : 0.58;
    ctx.fillText(txt, px, py + 0.5);
    ctx.restore();
  });
  // drop targets
  T.drops.forEach((d, i) => {
    ctx.save(); const y0 = d.ay + HUD, y1 = d.by + HUD;
    if (d.on) { ctx.fillStyle = '#111'; ctx.fillRect(d.ax - 7, y0 - 4, 14, y1 - y0 + 8); ctx.fillStyle = LIME; ctx.fillRect(d.ax - 5, y0 - 2, 10, y1 - y0 + 4);
      ctx.fillStyle = INK; ctx.font = `11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('JROK'[i], d.ax, (y0 + y1) / 2); }
    else { ctx.fillStyle = 'rgba(204,255,0,0.15)'; ctx.fillRect(d.ax - 5, y0 - 2, 10, y1 - y0 + 4); }
    ctx.restore();
    insert(62, (d.ay + d.by) / 2, LIME, G.drops[i], false, 4, 0);
  });
  // lock lights
  for (let i = 0; i < 2; i++) insert(255 + i * 50, 520, LIME, G.locks > i, false, 6, Math.PI / 2);
  // punch standups
  T.punches.forEach((p, i) => {
    ctx.save(); const y0 = p.ay + HUD, y1 = p.by + HUD; ctx.fillStyle = '#111'; ctx.fillRect(p.ax - 7, y0 - 4, 14, y1 - y0 + 8);
    ctx.fillStyle = G.punches[i] ? PINK : '#5a1b4f'; if (G.punches[i]) { ctx.globalCompositeOperation = 'lighter'; glowAt(PINK, p.ax, (y0 + y1) / 2, 26, 0.7); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = PINK; }
    ctx.fillRect(p.ax - 5, y0 - 2, 10, y1 - y0 + 4); ctx.restore();
  });
  // slingshot faces
  T.slings.forEach(s => {
    ctx.save(); ctx.lineCap = 'round';
    ctx.strokeStyle = hexA(PINK, 0.25 + s.flash * 0.4); ctx.lineWidth = 16 + s.flash * 10; ctx.beginPath(); ctx.moveTo(s.ax, s.ay + HUD); ctx.lineTo(s.bx, s.by + HUD); ctx.stroke();
    ctx.strokeStyle = s.flash > 0 ? '#fff' : PINK; ctx.lineWidth = 7 + s.flash * 4;
    ctx.beginPath(); ctx.moveTo(s.ax, s.ay + HUD); ctx.lineTo(s.bx, s.by + HUD); ctx.stroke(); ctx.restore();
  });
  // lineup of the five junkies (lit = completed, blinking = next mode)
  for (let i = 0; i < 5; i++) {
    const x = 196 + i * 42, y = 790 + HUD, img = IMG['face' + i];
    const cur = G.mode === 'play' && G.litChar === i, done = G.done && G.done[i];
    ctx.save(); ctx.globalAlpha = done ? 1 : cur ? (0.55 + 0.45 * Math.abs(Math.sin(t * 5))) : 0.3;
    if (img) ctx.drawImage(img, x - 17, y - 17, 34, 34);
    ctx.globalAlpha = 1; ctx.strokeStyle = done ? LIME : cur ? CHARS[i].color : '#333'; ctx.lineWidth = cur || done ? 3 : 2;
    ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  // saucer glow + held ball pulse
  const sl = G.lockLit || G.modeLit || G.superLit;
  if (sl) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(G.superLit ? GOLD : LIME, SAUCER.x, SAUCER.y + HUD, 46 + Math.sin(t * 8) * 6, 0.6); ctx.restore(); }
  ctx.save(); const slTxt = G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK' : G.modeLit ? 'START MODE' : 'THE TRAP';
  ctx.font = uiFont(11, 900); const slW = ctx.measureText(slTxt).width + 14;
  ctx.fillStyle = 'rgba(7,4,14,0.82)'; v5RR(ctx, SAUCER.x - slW / 2, SAUCER.y + HUD + 25, slW, 18, 5); ctx.fill();
  ctx.strokeStyle = sl ? LIME : 'rgba(204,255,0,0.4)'; ctx.lineWidth = 1.2; v5RR(ctx, SAUCER.x - slW / 2, SAUCER.y + HUD + 25, slW, 18, 5); ctx.stroke();
  ctx.fillStyle = sl ? LIME : PAPER; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(slTxt, SAUCER.x, SAUCER.y + HUD + 34.5); ctx.restore();
  // $JROK rocks
  for (const r of G.rocks) {
    const bob = Math.sin(t * 3 + r.ph) * 3, fade = Math.min(1, r.t * 4, (r.life - r.t) * 2), s = 26 + Math.sin(t * 6 + r.ph) * 1.5;
    ctx.save(); ctx.globalAlpha = clamp(fade, 0, 1);
    ctx.globalCompositeOperation = 'lighter'; glowAt(LIME, r.x, r.y + HUD + bob, 26, 0.55 * clamp(fade, 0, 1));
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = clamp(fade, 0, 1); if (IMG.rock) ctx.drawImage(IMG.rock, r.x - s / 2, r.y + HUD + bob - s / 2, s, s);
    ctx.restore();
  }
  // bumpers (stoves) with junkie faces
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash, rr = c.r + fl * 4, face = IMG['face' + ((G.litChar || 0) + i) % 5];
    ctx.save();
    // burner ring
    ctx.globalCompositeOperation = 'lighter';
    glowAt(LIME, x, y, rr + 22 + fl * 14, 0.4 + fl * 0.6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0b0b0b'; ctx.beginPath(); ctx.arc(x, y, rr + 4, 0, Math.PI * 2); ctx.fill();
    // burner flames (little blue/green teeth)
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2 + t * 0.6, fx = x + Math.cos(a) * (rr + 1), fy = y + Math.sin(a) * (rr + 1);
      ctx.fillStyle = k % 2 ? LIME : CYAN; ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 20 + k); ctx.beginPath(); ctx.arc(fx, fy, 2.4 + fl * 1.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x, y, rr - 2, 0, Math.PI * 2); ctx.clip();
    if (face) ctx.drawImage(face, x - rr, y - rr, rr * 2, rr * 2);
    if (fl > 0) { ctx.fillStyle = `rgba(255,255,255,${fl * 0.5})`; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    ctx.restore();
    ctx.save(); ctx.strokeStyle = fl > 0.2 ? '#fff' : LIME; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, rr - 1, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  });
  // plunger
  const pb = shooterBall(); const pull = plunge.held ? plunge.p : 0;
  ctx.save(); ctx.fillStyle = '#222'; ctx.fillRect(548, 1056 + HUD + pull * 28, 24, 44);
  const pg = ctx.createLinearGradient(546, 0, 574, 0); pg.addColorStop(0, '#666'); pg.addColorStop(0.5, '#eee'); pg.addColorStop(1, '#555');
  ctx.fillStyle = pg; ctx.fillRect(544, 1050 + HUD + pull * 28, 32, 7);
  ctx.fillStyle = LIME; for (let k = 0; k < 6; k++) { ctx.globalAlpha = pull > k / 6 ? 1 : 0.15; ctx.fillRect(546 + k * 5, 1088 + HUD, 4, 8); }
  ctx.restore();
  if (pb && G.mode === 'play' && !headless) { ctx.save(); ctx.font = `11px ${FONT}`; ctx.fillStyle = LIME; ctx.textAlign = 'center'; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6);
    ctx.translate(561, 930 + HUD); ctx.rotate(-Math.PI / 2); ctx.fillText('HOLD SPACE · LAUNCH', 0, 4); ctx.restore(); }
  drawHeatHaze();
  v5DrawSlingFaces();
  v5DrawBumpers();
  drawFlippers();
  // ball save lamp (v3: pulsing countdown in the last 3 s)
  drawBallSaveLamp();
  drawV3Table();
  drawV4Playfield();
  // ramps (elevated neon wireforms, drawn above playfield)
  drawV4Glass();
}
function drawFlippers() {
  T.flippers.forEach(f => {
    if (f.mini) return;
    const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px, y0 = f.py + HUD, x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
    const nx = -sa, ny = ca;
    const shape = (pad) => { ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath(); };
    ctx.save();
    ctx.save(); ctx.translate(4, 6); shape(1); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill(); ctx.translate(2, 3); shape(4); ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fill(); ctx.restore();
    shape(f.held ? 7 : 4); ctx.fillStyle = hexA(LIME, f.held ? 0.35 : 0.15); ctx.fill();
    shape(2); ctx.fillStyle = INK; ctx.fill();
    shape(0); const fg = ctx.createLinearGradient(x0, y0 - 10, x0, y0 + 10); fg.addColorStop(0, '#e9ff8a'); fg.addColorStop(1, LIME_DIM); ctx.fillStyle = fg; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x0 + ca * 10 - sa * -3, y0 + sa * 10 + ca * -3); ctx.lineTo(x1 - ca * 6 - sa * -2, y1 - sa * 6 + ca * -2); ctx.stroke();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x0, y0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.font = `9px ${FONT}`; ctx.save(); ctx.translate((x0 + x1) / 2, (y0 + y1) / 2); ctx.rotate(f.side ? f.a - Math.PI : f.a); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK; ctx.fillText('JUNKIE', 0, 1); ctx.restore();
    ctx.restore();
  });
}
function drawRamp(path, col) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const tr = () => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD; i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }); };
  ctx.globalAlpha = 0.22; ctx.strokeStyle = '#000'; ctx.lineWidth = 30; ctx.translate(6, 8); tr(); ctx.stroke(); ctx.translate(-6, -8);
  ctx.globalAlpha = 0.3; ctx.strokeStyle = '#000'; ctx.lineWidth = 34; ctx.translate(9, 13); tr(); ctx.stroke(); ctx.translate(-9, -13);
  ctx.globalAlpha = 0.18; ctx.strokeStyle = col; ctx.lineWidth = 24; tr(); ctx.stroke();
  ctx.globalAlpha = 0.85; ctx.lineWidth = 2.5; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 10; }
  ctx.setLineDash([]); ctx.save(); ctx.translate(-9, 0); tr(); ctx.stroke(); ctx.restore(); ctx.save(); ctx.translate(9, 0); tr(); ctx.stroke(); ctx.restore();
  ctx.globalAlpha = 0.6; ctx.lineWidth = 2; ctx.setLineDash([3, 14]); ctx.lineDashOffset = -G.time * 60; tr(); ctx.stroke();
  ctx.restore();
}
function drawMotionTrail(b, x, y, r) {
  if (headless || b.state === 'held' || b.state === 'acidhold') return;
  const mt = b.mtrail || (b.mtrail = []);
  const last = mt[mt.length - 1];
  if (!last || Math.hypot(last[0] - x, last[1] - y) > 1.5) mt.push([x, y]);
  const sp = b.state === 'ramp' ? 1400 : Math.hypot(b.vx, b.vy);
  const maxN = Math.round(clamp(4 + sp / 160, 4, VQ.q >= 1 ? 22 : 12)) + (G.multiball ? 4 : 0) + (G.acid ? 6 : 0);
  while (mt.length > maxN) mt.shift();
  if (mt.length < 2 || sp < 60) return;
  const vivid = G.acid ? 1.35 : G.multiball ? 1.2 : 1;
  const speedK = clamp(sp / 1800, 0.25, 1);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < mt.length; i++) {
    const k = i / (mt.length - 1); // 0 tail → 1 head
    ctx.strokeStyle = G.acid ? acidHue(i * 20, 65) : (G.multiball ? '#e6ff66' : crewTint());
    ctx.globalAlpha = Math.min(0.6, 0.42 * k * speedK * vivid);
    ctx.lineWidth = r * (0.35 + 1.25 * k);
    ctx.beginPath(); ctx.moveTo(mt[i - 1][0], mt[i - 1][1]); ctx.lineTo(mt[i][0], mt[i][1]); ctx.stroke();
  }
  ctx.restore();
}
function drawBall(b) {
  const x = b.x, y = b.y + HUD; const lift = b.state === 'ramp' ? 1.25 : 1; const r = b.r * lift;
  drawMotionTrail(b, x, y, r);
  // aura trail by level (CCFF00 Power, Rasta, $JROK Storm)
  b.trail.push([x, y]); if (b.trail.length > 14) b.trail.shift();
  const lvl = G.level || 1;
  if (lvl > 1 && !headless) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    b.trail.forEach(([tx, ty], i) => {
      const k = i / b.trail.length; let c;
      if (lvl === 2) c = `rgba(204,255,0,${k * 0.5})`;
      else if (lvl === 3) c = [`rgba(255,40,40,${k * 0.5})`, `rgba(255,210,0,${k * 0.5})`, `rgba(40,200,60,${k * 0.5})`][i % 3];
      else c = `rgba(204,255,0,${k * 0.7})`;
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(tx, ty, r * (0.4 + k * 0.9), 0, Math.PI * 2); ctx.fill();
    });
    if (lvl === 4 && Math.random() < 0.5) burst(x, y - HUD, LIME, 1, 80);
    ctx.restore();
  }
  ctx.save();
  if (b.state === 'ramp') { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(x + 7, y + 10, r, 0, Math.PI * 2); ctx.fill(); }
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#d8dde0'); g.addColorStop(0.75, '#6d7377'); g.addColorStop(1, '#2a2d2f');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(204,255,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  // metallic specular: crisp highlight + soft reflected rim + directional shading on the lower-right
  const sh = ctx.createRadialGradient(x + r * 0.35, y + r * 0.4, r * 0.1, x + r * 0.35, y + r * 0.4, r * 0.95);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = sh; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.ellipse(x - r * 0.36, y - r * 0.4, r * 0.26, r * 0.17, -0.7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(204,255,0,0.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0.35, 1.35); ctx.stroke();
  ctx.restore();
}

function drawFX(dt) {
  // smoke
  ctx.save();
  for (const s of FX.smoke) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.s += dt * 14; const a = Math.max(0, 1 - s.t / s.dur) * 0.22;
    ctx.globalAlpha = a; ctx.drawImage(glow('smoke' + s.c, s.c + '1)', s.c + '0)'), s.x - s.s, s.y - s.s, s.s * 2, s.s * 2); }
  ctx.globalAlpha = 1;
  FX.smoke = FX.smoke.filter(s => s.t < s.dur);
  // particles
  ctx.globalCompositeOperation = 'lighter';
  for (const p of FX.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; const a = Math.max(0, 1 - p.t / p.dur);
    ctx.globalAlpha = a; ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  FX.parts = FX.parts.filter(p => p.t < p.dur);
  ctx.restore();
  // score pops
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of FX.pops) { p.t += dt; const a = Math.max(0, 1 - p.t / p.dur); ctx.globalAlpha = a; ctx.font = `13px ${FONT}`;
    ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(p.text, p.x, p.y - p.t * 40); ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - p.t * 40); }
  FX.pops = FX.pops.filter(p => p.t < p.dur); ctx.restore();
  // smoke-it-all haze / storm rain
  if (G.md && G.md.id === 4 && !headless && !G.acid) { ctx.save(); ctx.globalAlpha = 0.12 + 0.05 * Math.sin(G.time * 2); ctx.fillStyle = '#c9a6ff'; ctx.fillRect(0, HUD, LW, TH); ctx.restore(); if (Math.random() < 0.3) puff(rand(40, 520), rand(300, 950), 'rgba(200,160,255,', 1); }
  // character pop-in (mode start)
  for (const c of FX.chars) {
    c.t += dt; const k = c.t / c.dur, img = IMG['cut' + c.i]; if (!img) continue;
    const ease = k < 0.15 ? 1 - Math.pow(1 - k / 0.15, 3) : k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
    const s = 380, x = c.side ? LW - s * 0.85 * ease : -s * 0.15 + (s * 0.15) * ease - s + s * ease, y = HUD + TH - s - 120;
    ctx.save(); ctx.globalAlpha = clamp(ease * 1.2, 0, 1);
    ctx.shadowColor = CHARS[c.i].color; if (!headless) ctx.shadowBlur = 30;
    ctx.drawImage(img, c.side ? x : x, y, s, s); ctx.restore();
  }
  FX.chars = FX.chars.filter(c => c.t < c.dur);
  // callouts (one at a time, big graffiti text)
  const co = FX.callouts[0];
  if (co) {
    co.t += dt; const k = co.t / co.dur;
    const sc = k < 0.12 ? 0.4 + 0.6 * (k / 0.12) * 1.15 : k < 0.2 ? 1.15 - (k - 0.12) / 0.08 * 0.15 : 1;
    const a = k > 0.82 ? 1 - (k - 0.82) / 0.18 : 1;
    const bannerTop = co.title === 'THE TRAP IS OPEN';
    ctx.save(); ctx.translate(LW / 2 - 20, HUD + (bannerTop ? 86 : 455)); ctx.scale(bannerTop ? sc * 0.58 : sc, bannerTop ? sc * 0.58 : sc); ctx.rotate(bannerTop ? 0 : -0.05); ctx.globalAlpha = clamp(a, 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fs = 52; ctx.font = `${fs}px ${FONT}`; const w = ctx.measureText(co.title).width; if (w > 520) { fs = Math.floor(fs * 520 / w); ctx.font = `${fs}px ${FONT}`; }
    // backdrop slab
    ctx.fillStyle = 'rgba(5,6,5,0.78)'; ctx.fillRect(-275, -fs * 0.75, 550, fs * 1.5 + (co.sub ? 30 : 0));
    ctx.fillStyle = co.color; ctx.fillRect(-275, -fs * 0.75, 550, 4); ctx.fillRect(-275, fs * 0.75 + (co.sub ? 30 : 0) - 4, 550, 4);
    // drips from slab
    for (let i = 0; i < 6; i++) { const dx = -250 + i * 97 + ((i * 37) % 23); drip(ctx, dx, fs * 0.75 + (co.sub ? 30 : 0) - 2, 10 + ((i * 53) % 30) * Math.min(1, k * 4), 5, co.color); }
    ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = '#000'; ctx.strokeText(co.title, 0, 0);
    if (!headless) { ctx.shadowColor = co.color; ctx.shadowBlur = 20; }
    ctx.fillStyle = co.color; ctx.fillText(co.title, 0, 0); ctx.shadowBlur = 0;
    if (co.sub) { let ss = 17; ctx.font = `${ss}px ${FONT}`; const w2 = ctx.measureText(co.sub).width; if (w2 > 520) ctx.font = `${Math.floor(ss * 520 / w2)}px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(co.sub, 0, fs * 0.55 + 12); }
    ctx.restore();
    if (co.t >= co.dur) FX.callouts.shift();
  }
}
function drawHUD() {
  // panel
  const g = ctx.createLinearGradient(0, 0, 0, HUD); g.addColorStop(0, '#0d0f0c'); g.addColorStop(1, '#050605');
  ctx.fillStyle = g; ctx.fillRect(0, 0, LW, HUD);
  ctx.fillStyle = LIME; ctx.fillRect(0, HUD - 4, LW, 4);
  for (let i = 0; i < 9; i++) drip(ctx, 20 + i * 70 + (i * 29) % 30, HUD - 2, 6 + (i * 41) % 18, 5, LIME);
  // portrait of the lit junkie
  const ci = hudPortrait(), pimg = IMG['p' + ci];
  ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(12, 12, 140, 140);
  if (pimg) ctx.drawImage(pimg, 14, 14, 136, 136);
  ctx.strokeStyle = CHARS[ci].color; ctx.lineWidth = 3; ctx.strokeRect(13, 13, 138, 138);
  ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(14, 126, 136, 24); ctx.font = uiFont(13, 900); ctx.fillStyle = CHARS[ci].color; ctx.textAlign = 'center'; ctx.fillText(CHARS[ci].nick, 82, 143);
  ctx.restore();
  // DMD area
  const X = 164, Wd = LW - X - 12;
  ctx.save(); ctx.fillStyle = '#060805'; ctx.fillRect(X, 12, Wd, 140); ctx.strokeStyle = '#30382b'; ctx.lineWidth = 2; ctx.strokeRect(X, 12, Wd, 140);
  ctx.beginPath(); ctx.rect(X, 12, Wd, 140); ctx.clip();
  ctx.textBaseline = 'alphabetic';
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') {
    fitFont(ctx, fmt(G.score), 46, Wd - 110); ctx.textAlign = 'right'; ctx.fillStyle = LIME; if (!headless && (G.time * 2 | 0) % 2 === 0 || true) { ctx.shadowColor = LIME; ctx.shadowBlur = 8; }
    ctx.fillText(fmt(G.score), X + Wd - 12, 62); ctx.shadowBlur = 0;
    ctx.font = uiFont(13, 900); ctx.textAlign = 'left'; ctx.fillStyle = PAPER;
    ctx.fillText(`BALL ${G.ballNum}/${G.ballsPerGame}${G.extra ? ' +' + G.extra : ''}`, X + 10, 30);
    // $JROK stash
    if (IMG.rock) ctx.drawImage(IMG.rock, X + 8, 72, 22, 22);
    ctx.font = `17px ${FONT}`; ctx.fillStyle = LIME; ctx.fillText(`${fmt(G.jrok)} $JROK`, X + 34, 90);
    ctx.textAlign = 'right'; ctx.fillStyle = G.level === 3 ? '#ffd31a' : G.level > 1 ? LIME : PAPER; ctx.font = uiFont(13, 900);
    ctx.fillText(`L${G.level} ${AURA[G.level]} · ${mult().toFixed(mult() % 1 ? 3 : 0).replace(/\.?0+$/, '')}X`, X + Wd - 10, 90);
    // status line
    let line = '', col = PAPER, bar = -1;
    if (G.md) { line = `${CHARS[G.md.id].mode}  ${G.md.prog}/${G.md.goal}`; col = CHARS[G.md.id].color; bar = G.md.t / MODE_TIME[G.md.id]; }
    else if (G.wizard) { line = `KING OF THE JUNKIES ${Math.ceil(G.wizT)}`; col = GOLD; bar = G.wizT / 60; }
    else if (G.multiball) { line = `JACKPOT ${fmt(G.jackpot * mult())}`; col = LIME; }
    else if (G.lockLit) { line = 'LOCK LIT — SHOOT THE TRAP'; col = LIME; }
    else if (G.modeLit) { line = `${CHARS[G.litChar].mode} LIT AT THE TRAP`; col = CHARS[G.litChar].color; }
    else line = `JACKPOT POT ${fmt(G.jackpot)} · LOCKS ${G.locks}/2`;
    ctx.textAlign = 'left'; fitFont(ctx, line, 13, Wd - 20, UI_FONT); ctx.font = '800 ' + ctx.font; ctx.fillStyle = col; ctx.fillText(line, X + 10, 116);
    if (bar >= 0) { ctx.fillStyle = '#1a1d17'; ctx.fillRect(X + 10, 124, Wd - 20, 8); ctx.fillStyle = col; ctx.fillRect(X + 10, 124, (Wd - 20) * clamp(bar, 0, 1), 8); }
    else if (RIVAL.target || RIVAL.top) { /* rival pill occupies bottom-left; SOUND button occupies bottom-right */ }
    else { ctx.font = `11px ${BODY}`; ctx.fillStyle = '#8a9678'; ctx.fillText(G.pipes.gold || G.pipes.diamond ? `PIPES: ${G.pipes.gold ? 'GOLD 1.75×' : ''} ${G.pipes.diamond ? 'DIAMOND 2.5×' : ''}` : 'IN THE TRAP, WE TRUST 💊💉', X + 10, 140); }
  } else {
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText('HOOD JUNKIES', X + Wd / 2, 58);
    { const t2 = G.mode === 'initials' ? 'PUT YOUR NAME ON THE BLOCK' : 'THE TRAP IS OPEN'; fitFont(ctx, t2, 15, Wd - 20); ctx.fillStyle = PAPER; ctx.fillText(t2, X + Wd / 2, 88); }
    ctx.font = `12px ${FONT}`; ctx.fillStyle = '#8a9678'; ctx.fillText(G.lastScore ? `LAST SCORE ${fmt(G.lastScore)}` : `HIGH SCORE ${fmt(bestScore())}`, X + Wd / 2, 118);
  }
  ctx.restore();
  ctx.drawImage(dotLayer, 0, 0, LW, HUD);
  // mute button
  ctx.save(); ctx.font = uiFont(11, 900); ctx.textAlign = 'center';
  { const lbl = Audio.muted ? 'MUTED' : (Audio.stats().state === 'running' || Audio.stats().state === 'none' ? 'SOUND' : 'TAP FOR SOUND');
    const w = Math.max(58, ctx.measureText(lbl).width + 18), x0 = LW - 12 - w;
    ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(x0, 132, w, 20); ctx.strokeStyle = Audio.muted ? DANGER : (lbl === 'TAP FOR SOUND' ? LIME : '#3a4433'); ctx.lineWidth = 1.5; ctx.strokeRect(x0, 132, w, 20);
    ctx.fillStyle = Audio.muted ? DANGER : (lbl === 'TAP FOR SOUND' ? LIME : '#9aaa86'); ctx.fillText(lbl, x0 + w / 2, 146); }
  ctx.restore();
}
function panel(y, h) { ctx.fillStyle = 'rgba(5,6,5,0.88)'; ctx.fillRect(30, y, LW - 60, h); ctx.strokeStyle = LIME; ctx.lineWidth = 3; ctx.strokeRect(30, y, LW - 60, h); }
function drawTitle() {
  // v4: opaque backdrop + wordmark only. Legacy prompt, tagline, controls and duplicate HIGH SCORES
  // are intentionally not drawn — they used to bleed through the crew selector.
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(0, HUD, LW, TH);
  const t = G.time;
  if (IMG.wordmark) { const w = 520, h = w * IMG.wordmark.height / IMG.wordmark.width; ctx.save(); ctx.translate(LW / 2, HUD + 168); ctx.rotate(-0.04 + Math.sin(t * 1.3) * 0.01); ctx.drawImage(IMG.wordmark, -w / 2, -h / 2, w, h); ctx.restore(); }
  ctx.restore();
  drawTitleV3();
}
// title-screen layout offsets (logical px) that make room for the HIGH SCORES button
const TITLE_SHIFT = { prompt: 474, lineup: 26, box: 8 };
// menu buttons: HIGH SCORES on the title screen, BACK on the board opened from the menu
const MENU_HS_BTN = { x: 150, y: HUD + 512, w: 300, h: 60 };
const MENU_BACK_BTN = { x: 170, y: HUD + 890, w: 260, h: 58 };
function inRect(r, x, y) { const p = 6; return x >= r.x - p && x <= r.x + r.w + p && y >= r.y - p && y <= r.y + r.h + p; }
function drawMenuBtn(r, label, primary) {
  ctx.save();
  ctx.fillStyle = primary ? 'rgba(204,255,0,0.14)' : '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 12; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.font = `30px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 11);
  ctx.restore();
}
function openMenuScores() { G.menuBoard = true; G.mode = 'scores'; G.modeT = 0; NET.tab = 0; INIT.newIdx = -1; Audio.S.tick(); if (netOn()) { flushPending(); NET.lastFetch = 0; refreshBoards(true); } }
function closeMenuScores() { G.menuBoard = false; G.mode = 'title'; G.modeT = 0; INIT.newIdx = -1; Audio.S.tick(); }
function drawScores(title = 'THE BLOCK — TOP 10') {
  const attract = G.mode === 'attract', tab = attract ? Math.floor(G.modeT / 2.3) % 3 : NET.tab, br = boardRows(tab), rows = br.rows;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.72)'; ctx.fillRect(0, HUD, LW, TH);
  panel(HUD + 120, 760);
  if (IMG.logo) { const w = 110, h = w * IMG.logo.height / IMG.logo.width; ctx.drawImage(IMG.logo, LW / 2 - w / 2, HUD + 10, w, h * 0.68 > 110 ? 150 : h); }
  ctx.textAlign = 'center'; graffiti(ctx, title, LW / 2, HUD + 170, 34, -0.03, LIME, 1, 4, seeded(9), 500);
  // quiet online/offline indicator
  if (netCfg()) {
    const on = netOn() && NET.ok === true, txt = (on ? 'ONLINE' : netOn() && NET.ok === null && (NET.fetching || NET.sessP) ? 'CONNECTING' : 'OFFLINE') + (NET.pend ? ` · ${NET.pend} QUEUED` : '');
    ctx.font = `11px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = on ? LIME_DIM : '#5f6955'; ctx.fillText(txt, LW - 70, HUD + 250);
    const tw = ctx.measureText(txt).width; ctx.beginPath(); ctx.arc(LW - 70 - tw - 9, HUD + 246, 3, 0, 6.2832); ctx.fill();
  }
  // tabs
  for (let t = 0; t < 3; t++) {
    const x = TAB_X + t * (TAB_W + TAB_GAP), y = HUD + 190, on = t === tab;
    ctx.fillStyle = on ? 'rgba(204,255,0,0.15)' : 'rgba(255,255,255,0.04)'; ctx.fillRect(x, y, TAB_W, 32);
    ctx.strokeStyle = on ? LIME : '#30382b'; ctx.lineWidth = on ? 2.5 : 1.5; ctx.strokeRect(x, y, TAB_W, 32);
    ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = on ? LIME : '#8a9678'; ctx.fillText(TAB_NAMES[t], x + TAB_W / 2, y + 22);
  }
  HANDLE_HITS.length = 0;
  rows.forEach(([n, s, mine, hd], i) => {
    const y = HUD + 290 + i * 54, me = (i === INIT.newIdx && G.mode === 'scores' && br.src === 'local') || (mine === true && G.mode === 'scores' && G.lastScore);
    ctx.globalAlpha = me ? (0.6 + 0.4 * Math.sin(G.time * 8)) : 1;
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = i === 0 ? GOLD : me ? LIME : PAPER; ctx.fillText(`${i + 1}.`, 70, y);
    const face = IMG['face' + (i % 5)]; if (face) ctx.drawImage(face, 120, y - 30, 38, 38);
    const h = cleanHandle(hd);
    fitFont(ctx, n, h ? 22 : 26, 150); ctx.fillText(n, 175, h ? y - 4 : y); const nw = ctx.measureText(n).width;
    ctx.font = `26px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = i === 0 ? GOLD : me ? LIME : '#fff'; ctx.fillText(fmt(s), LW - 70, y);
    if (h) {
      const t = '@' + h; fitFont(ctx, t, 14, 165); ctx.textAlign = 'left'; ctx.fillStyle = LIME; ctx.fillText(t, 175, y + 15);
      const tw = ctx.measureText(t).width; ctx.globalAlpha *= 0.5; ctx.fillRect(175, y + 18, tw, 1.5);
      HANDLE_HITS.push({ x: 168, y: y - 30, w: Math.max(nw, tw) + 16, h: 52, handle: h });
    }
    if (i === 0 && tab === 0) { ctx.globalAlpha = me ? ctx.globalAlpha : 1; ctx.font = `10px ${FONT}`; ctx.fillStyle = GOLD; ctx.textAlign = 'right'; ctx.fillText('KING OF THE JUNKIES', LW - 70, y + 16); }
    ctx.globalAlpha = 1;
  });
  if (!rows.length) {
    const msg = br.src === 'loading' ? 'LOADING THE BLOCK…' : br.src === 'online' ? 'NO SCORES YET. BE THE FIRST.' : tab === 1 ? 'NO SCORES THIS WEEK YET' : 'NO SCORES TODAY YET';
    ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678'; fitFont(ctx, msg, 20, 480); ctx.fillText(msg, LW / 2, HUD + 480);
  }
  ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678';
  if (G.mode === 'scores' && G.lastScore && rows.length) {
    let riv = null; for (let i = rows.length - 1; i >= 0; i--) if (rows[i][1] > G.lastScore) { riv = rows[i]; break; }
    const t = riv ? `NEXT RIVAL: ${riv[0]}  ${fmt(riv[1])}` : 'NOBODY ABOVE YOU. KING OF THE JUNKIES.';
    ctx.fillStyle = PAPER; fitFont(ctx, t, 15, 500); ctx.fillText(t, LW / 2, HUD + 852);
  }
  if (G.mode === 'scores') { ctx.font = `11px ${FONT}`; ctx.fillStyle = '#5f6955'; const ht = (isTouch ? 'TAP A TAB TO SWITCH BOARDS' : 'LEFT / RIGHT SWITCHES BOARDS') + (HANDLE_HITS.length ? ' · TAP AN @HANDLE TO OPEN X' : ''); fitFont(ctx, ht, 11, 520); ctx.fillText(ht, LW / 2, HUD + 872); }
  ctx.font = `15px ${FONT}`; ctx.fillStyle = '#8a9678';
  if (G.mode === 'scores' && G.lastScore) { fitFont(ctx, 'THE HOOD KNOWS BOTH KINDS. IT ONLY RESPECTS ONE.', 15, 520); ctx.fillText('THE HOOD KNOWS BOTH KINDS. IT ONLY RESPECTS ONE.', LW / 2, HUD + 920); }
  if (CHAL.on && G.mode === 'scores' && !G.menuBoard && G.lastScore) {
    const won = G.lastScore > CHAL.score; ctx.font = `15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = won ? LIME : PINK;
    const ct = won ? `CHALLENGE BEATEN · YOU PASSED ${challengeBy()} (${fmt(CHAL.score)})` : `CHALLENGE NOT BEATEN · ${challengeBy()} SET ${fmt(CHAL.score)}`;
    fitFont(ctx, ct, 15, 520); ctx.fillText(ct, LW / 2, HUD + 896);
  }
  if (shareVisible()) {
    const r = SHARE_BTN; ctx.fillStyle = '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = `20px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = LIME; ctx.fillText('SHARE ON X', r.x + r.w / 2, r.y + 27);
  }
  if (G.mode === 'scores' && G.menuBoard) {
    drawMenuBtn(MENU_BACK_BTN, '◀ BACK', false);
    ctx.font = `11px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#5f6955'; ctx.fillText(isTouch ? 'BACK TO THE MAIN MENU' : 'ESC / BACKSPACE = BACK TO THE MAIN MENU', LW / 2, MENU_BACK_BTN.y + MENU_BACK_BTN.h + 18);
  } else { ctx.fillStyle = LIME; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(G.time * 4); ctx.fillText(isTouch ? 'TAP TO PLAY AGAIN' : 'PRESS SPACE TO PLAY', LW / 2, HUD + 960); }
  ctx.restore();
}
function drawInitials() {
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 180, 620);
  ctx.textAlign = 'center'; graffiti(ctx, 'NEW HIGH SCORE', LW / 2, HUD + 250, 44, -0.04, LIME, 1, 5, seeded(3), 500);
  ctx.font = `36px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(fmt(G.score), LW / 2, HUD + 320);
  fitFont(ctx, 'PUT YOUR NAME ON THE BLOCK', 15, 500); ctx.fillStyle = PAPER; ctx.fillText('PUT YOUR NAME ON THE BLOCK', LW / 2, HUD + 360);
  for (let i = 0; i < 3; i++) {
    const x = LW / 2 + (i - 1) * 100, y = HUD + 480, on = i === INIT.pos;
    ctx.fillStyle = on ? 'rgba(204,255,0,0.15)' : 'rgba(255,255,255,0.05)'; ctx.fillRect(x - 40, y - 70, 80, 100);
    ctx.strokeStyle = on ? LIME : '#30382b'; ctx.lineWidth = 3; ctx.strokeRect(x - 40, y - 70, 80, 100);
    ctx.font = `72px ${FONT}`; ctx.fillStyle = on ? LIME : '#fff'; ctx.globalAlpha = on ? 0.7 + 0.3 * Math.sin(G.time * 10) : 1; ctx.fillText(ALPHA[INIT.letters[i]] === ' ' ? '_' : ALPHA[INIT.letters[i]], x, y + 8); ctx.globalAlpha = 1;
  }
  // touch buttons
  const btn = (x, label) => { ctx.fillStyle = 'rgba(204,255,0,0.12)'; ctx.fillRect(x - 70, HUD + 580, 140, 70); ctx.strokeStyle = LIME; ctx.strokeRect(x - 70, HUD + 580, 140, 70); ctx.font = `26px ${FONT}`; ctx.fillStyle = LIME; ctx.fillText(label, x, HUD + 626); };
  btn(130, '◀'); btn(300, 'OK'); btn(470, '▶');
  ctx.font = `13px ${BODY}`; ctx.fillStyle = '#8a9678'; ctx.fillText('← → change letter · SPACE / ENTER confirm · BACKSPACE back', LW / 2, HUD + 700);
  ctx.restore();
}
function drawBonus() {
  const b = G.bonus; if (!b) return; const k = b.t;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.6)'; ctx.fillRect(0, HUD, LW, TH); panel(HUD + 300, 360);
  ctx.textAlign = 'center'; graffiti(ctx, 'PULLED OUT', LW / 2, HUD + 360, 46, -0.04, DANGER, 1, 4, seeded(11));
  ctx.font = `14px ${FONT}`; ctx.fillStyle = PAPER; ctx.fillText('LEVEL & AURA RESET · PIPES UNLOADED', LW / 2, HUD + 400);
  const rows = [[`$JROK COOKED THIS BALL`, G.ballJrok], [`CLOCK-INS × 25,000`, G.clockIns], [`BONUS MULTIPLIER`, b.x + 'X'], [`FURNACE FEE 2%`, '-' + fmt(b.fee)], [`TOTAL`, fmt(b.raw - b.fee)]];
  rows.forEach(([l, v], i) => { if (k < 0.3 + i * 0.35) return; const y = HUD + 450 + i * 40; ctx.font = `17px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = i === 4 ? LIME : i === 3 ? DANGER : '#fff'; ctx.fillText(l, 70, y); ctx.textAlign = 'right'; ctx.fillText(String(typeof v === 'number' ? fmt(v) : v), LW - 70, y); });
  ctx.restore();
}

// ---------------------------------------------------------------- main loop
let last = 0, acc = 0, frameDt = 0; const PROF = { u: 0, r: 0, n: 0 };
function frame(ts) {
  const now = ts / 1000; let dt = last ? now - last : 0; last = now; dt = Math.min(dt, 0.1);
  if (document.hidden) dt = 0;
  frameDt = dt;
  const p0 = performance.now();
  vqFrame(dt);
  if (HITSTOP.cool > 0) HITSTOP.cool -= dt;
  let simDt = dt;
  if (HITSTOP.left > 0) { HITSTOP.left -= dt; simDt = 0; } // micro hit-stop: simulation (and the balls) pause for ~20 ms
  if (G.mode === 'play') { acc += simDt; let n = 0; while (acc >= TICK && n < 12) { update(TICK); acc -= TICK; n++; } if (n >= 12) acc = 0; }
  else { G.time += dt; acc = 0; tickScreens(dt); }
  const p1 = performance.now();
  render(dt);
  const p2 = performance.now(); PROF.u += p1 - p0; PROF.r += p2 - p1; PROF.n++;
  requestAnimationFrame(frame);
}
function tickScreens(dt) {
  G.modeT = (G.modeT || 0) + dt;
  if ((G.mode === 'title' || G.mode === 'attract' || G.mode === 'scores') && netOn() && performance.now() - (tickScreens.k || 0) > 5000) { tickScreens.k = performance.now(); netKick(); }
  if (G.mode === 'bonus') { G.bonus.t += dt; if (G.bonus.t >= G.bonus.dur) finishBonus(); }
  if (G.mode === 'handle' && G.modeT > 120) submitHandle(false);
  if (G.mode === 'scores' && !G.menuBoard && G.modeT > 14) { G.mode = 'title'; G.modeT = 0; INIT.newIdx = -1; }
  if (RULES.open && (G.mode === 'title' || G.mode === 'attract')) G.modeT = 0;
  if (G.mode === 'title' && G.modeT > 12) { G.mode = 'attract'; G.modeT = 0; }
  if (G.mode === 'attract' && G.modeT > 7) { G.mode = 'title'; G.modeT = 0; }
}
function render(dt) {
  if (!staticLayer) return;
  const sc = VS * DPR;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = INK; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(sc, 0, 0, sc, 0, 0);
  // screen shake (playfield only)
  FX.shake = Math.max(0, FX.shake - dt * 40);
  let sx = FX.shake > 0.3 ? rand(-1, 1) * FX.shake * 0.5 : 0, sy = FX.shake > 0.3 ? rand(-1, 1) * FX.shake * 0.5 : 0;
  if (NUDGE.bump > 0) { sx += NUDGE.dir * -4 * NUDGE.bump; sy += (NUDGE.dir === 0 ? 4 : 2) * NUDGE.bump; }
  ctx.save(); ctx.translate(sx, sy); applyCamera();
  if (G.acid) drawAcid(dt); else { drawTable(dt); if (G.acidFade > 0) drawAcidFade(dt); }
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') for (const b of G.balls) if (b.state !== 'gone') drawBall(b);
  if (G.acid) drawAcidTop(dt);
  if (G.mode === 'play' && !G.acid && Math.random() < 0.25) { const c = T.bumpers[Math.floor(Math.random() * 3)]; puff(c.x, c.y - 20, 'rgba(160,255,60,', 1); }
  drawFX(dt);
  drawCut(dt); drawNudgeFX(); drawComboMeter();
  ctx.restore();
  if (FX.flash > 0) { ctx.save(); ctx.globalAlpha = FX.flash; ctx.fillStyle = FX.flashColor; ctx.globalCompositeOperation = 'lighter'; ctx.fillRect(0, HUD, LW, TH); ctx.restore(); FX.flash = Math.max(0, FX.flash - dt * 1.6); }
  // vignette
  if (!render.vg) { render.vg = ctx.createRadialGradient(LW / 2, HUD + TH / 2, TH * 0.35, LW / 2, HUD + TH / 2, TH * 0.75); render.vg.addColorStop(0, 'rgba(0,0,0,0)'); render.vg.addColorStop(1, 'rgba(0,0,0,0.55)'); }
  ctx.fillStyle = render.vg; ctx.fillRect(0, HUD, LW, TH);
  if (G.mode === 'title') drawTitle();
  if (G.mode === 'attract') drawScores();
  if (G.mode === 'scores') drawScores();
  if (G.mode === 'initials') drawInitials();
  if (G.mode === 'handle') drawHandle();
  if (G.mode === 'bonus') drawBonus();
  if (G.mode === 'paused') { ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.7)'; ctx.fillRect(0, HUD, LW, TH); ctx.textAlign = 'center'; graffiti(ctx, 'PAUSED', LW / 2, HUD + 480, 70, -0.05, LIME, 1, 4, seeded(2)); ctx.font = `16px ${FONT}`; ctx.fillStyle = PAPER; ctx.fillText('THE HOOD DON\'T SLEEP — PRESS P', LW / 2, HUD + 540); ctx.restore(); }
  if (G.mode === 'loading') { ctx.fillStyle = LIME; ctx.font = `24px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('FIRING THE BURNERS…', LW / 2, LH / 2); }
  if (G.mode === 'paused' && !RULES.open) { drawMenuBtn(PAUSE_RULES_BTN, 'HOW TO PLAY', false); ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(30, HUD + 660, LW - 60, 130); drawDailyPanel(HUD + 684, true); ctx.restore(); }
  if (G.mode === 'scores' && !G.menuBoard && G.lastScore > 0) { ctx.save(); drawDailyPanel(HUD + 1022, 'tiny'); ctx.restore(); }
  drawCardButton();
  drawHUD();
  drawDMD();
  drawRivalHud(); drawChallengeHud();
  drawBanner(dt);
  drawRules();
  drawCardPreview();
}

// ---------------------------------------------------------------- input
const keys = { left: false, right: false, plunge: false };
const touch = { left: false, right: false, plunge: false };
let isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
function anyStart() {
  Audio.init();
  if (G.mode === 'title' || G.mode === 'attract' || (G.mode === 'scores' && !G.menuBoard && G.modeT > 0.8)) { INIT.newIdx = -1; startGame(); return true; }
  return false;
}
function initialsInput(a) {
  if (G.modeT < 0.4) return;
  if (a === 'left') INIT.letters[INIT.pos] = (INIT.letters[INIT.pos] + ALPHA.length - 1) % ALPHA.length;
  if (a === 'right') INIT.letters[INIT.pos] = (INIT.letters[INIT.pos] + 1) % ALPHA.length;
  if (a === 'ok') { Audio.S.tick(); if (INIT.pos < 2) INIT.pos++; else commitInitials(); }
  if (a === 'back' && INIT.pos > 0) INIT.pos--;
  if (a !== 'ok') Audio.S.tick();
}
const KEYMAP = { ArrowLeft: 'left', KeyZ: 'left', ShiftLeft: 'left', ArrowRight: 'right', Slash: 'right', ShiftRight: 'right', Space: 'plunge', ArrowDown: 'plunge', Enter: 'plunge' };
window.addEventListener('keydown', e => {
  if (G.mode === 'handle') { // the input handles its own keys; keys landing elsewhere still work
    if (e.key === 'Enter') { e.preventDefault(); submitHandle(true); } else if (e.key === 'Escape') { e.preventDefault(); submitHandle(false); } else if (HUI.input && document.activeElement !== HUI.input && e.key.length === 1) HUI.input.focus();
    return;
  }
  const k = KEYMAP[e.code];
  if (k || e.code === 'ArrowUp') e.preventDefault();
  if (e.repeat) return;
  Audio.init();
  if (e.code === 'KeyM') { Audio.toggleMute(); return; }
  if (G.mode === 'play' && (e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && OD.meter >= 100 && !OD.active) { activateOverdrive(); }
  if (G.mode === 'play' && (e.code === 'ArrowUp' || e.code === 'KeyN')) { doNudge(0); return; }
  if (G.mode === 'play' && (e.code === 'Comma' || e.code === 'Period')) { doNudge(e.code === 'Comma' ? -1 : 1); return; }
  if (G.mode === 'initials') {
    if (k === 'left') initialsInput('left'); else if (k === 'right') initialsInput('right');
    else if (k === 'plunge') initialsInput('ok'); else if (e.code === 'Backspace') initialsInput('back');
    else if (/^Key[A-Z]$/.test(e.code) && e.code !== 'KeyZ' || /^Digit\d$/.test(e.code)) { e.preventDefault(); const ch = e.code.slice(-1); INIT.letters[INIT.pos] = ALPHA.indexOf(ch); initialsInput('ok'); }
    return;
  }
  if (RULES.open) { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyP') { e.preventDefault(); closeRules(); } return; }
  if (CARD.preview) { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); CARD.preview = false; } return; }
  if ((G.mode === 'title' || G.mode === 'attract') && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { if (G.mode === 'attract') { G.mode = 'title'; } crewSelect(CREW.sel + (e.code === 'ArrowLeft' ? -1 : 1)); return; }
  if (e.code === 'KeyR' && (G.mode === 'title' || G.mode === 'attract' || G.mode === 'paused')) { openRules(); return; }
  if (e.code === 'KeyH' && (G.mode === 'title' || G.mode === 'attract')) { openMenuScores(); return; }
  if (G.mode === 'scores' && G.menuBoard && (e.code === 'Escape' || e.code === 'Backspace')) { e.preventDefault(); closeMenuScores(); return; }
  if ((e.code === 'KeyP' || e.code === 'Escape') && (G.mode === 'play' || G.mode === 'paused')) { G.mode = G.mode === 'play' ? 'paused' : 'play'; keys.left = keys.right = keys.plunge = false; return; }
  if (G.mode === 'scores' && (k === 'left' || k === 'right')) { switchTab(k === 'left' ? -1 : 1); return; }
  if (k === 'plunge' && anyStart()) return;
  if (k) keys[k] = true;
});
window.addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys[k] = false; });
// iOS/Safari unlock: run synchronously inside every kind of gesture (capture phase, so it runs even if a handler stops the event).
// touchstart alone is not always enough on iOS, so touchend/pointerup/click/keydown all unlock and re-resume too.
['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'keydown'].forEach(t => window.addEventListener(t, () => Audio.gesture(true), { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => Audio.back());
window.addEventListener('pageshow', () => Audio.back());
window.addEventListener('focus', () => Audio.back());
window.addEventListener('blur', () => { keys.left = keys.right = keys.plunge = false; if (G.mode === 'play') G.mode = 'paused'; });
function toLogical(t) { const r = canvas.getBoundingClientRect(); return [(t.clientX - r.left) / VS, (t.clientY - r.top) / VS]; }
const activeTouches = new Map();
function refreshTouch() {
  touch.left = touch.right = touch.plunge = false;
  for (const z of activeTouches.values()) touch[z] = true;
}
function zoneFor(x, y) {
  if (x > 520 && y > HUD + 700 && shooterBall()) return 'plunge';
  if (shooterBall() && y > HUD + 350 && x > 300) return 'plunge';
  return x < LW / 2 ? 'left' : 'right';
}
function onPointerDown(x, y, id) {
  Audio.init();
  if (y < 160 && x > LW - 90 && y > 120) { Audio.toggleMute(); return; }
  if (G.mode === 'handle') { if (HUI.input) try { HUI.input.focus({ preventScroll: true }); } catch (e) {} return; }
  { const hh = handleHit(x, y); if (hh) { pendingLink = { h: hh, id }; return; } }
  if (G.mode === 'initials') { if (y > HUD + 570 && y < HUD + 660) { if (x < 215) initialsInput('left'); else if (x < 385) initialsInput('ok'); else initialsInput('right'); } return; }
  if (RULES.open) { closeRules(); return; }
  if (CARD.preview) { CARD.preview = false; return; }
  if (G.mode === 'paused') { if (inRect(PAUSE_RULES_BTN, x, y)) { openRules('paused'); return; } G.mode = 'play'; return; }
  if (G.mode === 'play' && !G.acid && inRect({ x: OD_BTN.x, y: OD_BTN.y + HUD, w: OD_BTN.w, h: OD_BTN.h }, x, y) && OD.meter >= 100 && !OD.active) { activateOverdrive(); return; }
  if (G.mode === 'title' || G.mode === 'attract') {
    if (inRect(PLAY_BTN, x, y)) { anyStart(); return; }
    if (inRect(TITLE_HS_BTN, x, y)) { openMenuScores(); return; }
    if (inRect(TITLE_RULES_BTN, x, y)) { openRules('title'); return; }
    for (let i = 0; i < 5; i++) if (inRect(crewSlot(i), x, y)) { G.mode = 'title'; crewSelect(i); return; }
  }
  if (G.mode === 'scores' && G.menuBoard && inRect(MENU_BACK_BTN, x, y)) { closeMenuScores(); return; }
  if (shareVisible() && inRect(SHARE_BTN_L, x, y)) { openShare(); return; } // never restarts the game
  if (cardVisible() && inRect(CARD_BTN, x, y)) { saveScoreCard(); return; }
  if (G.mode === 'scores') { const t = tabHit(x, y); if (t >= 0) { if (t !== NET.tab) { NET.tab = t; G.modeT = Math.min(G.modeT, 1); Audio.S.tick(); } return; } }
  if (anyStart()) return;
  if (G.mode === 'play') { const nz = nudgeZone(x, y); if (nz !== null && !inShooter({ x })) { doNudge(nz); return; } activeTouches.set(id, zoneFor(x, y)); refreshTouch(); }
}
canvas.addEventListener('touchstart', e => { Audio.gesture(true); e.preventDefault(); isTouch = true; for (const t of e.changedTouches) { const [x, y] = toLogical(t); onPointerDown(x, y, t.identifier); } }, { passive: false });
const endT = e => { if (e.type === 'touchend') Audio.gesture(true); e.preventDefault(); for (const t of e.changedTouches) { activeTouches.delete(t.identifier); if (pendingLink && pendingLink.id === t.identifier) { const [x, y] = toLogical(t), h = pendingLink.h; pendingLink = null; if (e.type === 'touchend' && handleHit(x, y) === h) openX(h); } } refreshTouch(); };
canvas.addEventListener('touchend', endT, { passive: false }); canvas.addEventListener('touchcancel', endT, { passive: false });
function plungeDragStart(x, y, id) {
  if (G.mode !== 'play' || !shooterBall()) return;
  if (zoneFor(x, y) !== 'plunge') return;
  PLUNGE.dragId = id; PLUNGE.dragY0 = y; PLUNGE.dragP = 0; PLUNGE.dragged = false;
}
function plungeDragMove(x, y, id) {
  if (PLUNGE.dragId !== id) return;
  const dy = y - PLUNGE.dragY0;
  if (dy > 10) { PLUNGE.dragged = true; PLUNGE.dragP = clamp(dy / 170, 0, 1); }
}
canvas.addEventListener('touchstart', e => { for (const t of e.changedTouches) { const [x, y] = toLogical(t); plungeDragStart(x, y, t.identifier); } }, { passive: true });
canvas.addEventListener('touchmove', e => { for (const t of e.changedTouches) { const [x, y] = toLogical(t); plungeDragMove(x, y, t.identifier); } }, { passive: true });
canvas.addEventListener('mousedown', e => { const [x, y] = toLogical(e); plungeDragStart(x, y, 'mouse'); });
window.addEventListener('mousemove', e => { if (PLUNGE.dragId === 'mouse') { const [x, y] = toLogical(e); plungeDragMove(x, y, 'mouse'); } });
canvas.addEventListener('mousedown', e => { if (isTouch && e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return; const [x, y] = toLogical(e); onPointerDown(x, y, 'mouse'); });
window.addEventListener('mouseup', e => { activeTouches.delete('mouse'); refreshTouch(); if (pendingLink && pendingLink.id === 'mouse') { const h = pendingLink.h; pendingLink = null; const [x, y] = toLogical(e); if (handleHit(x, y) === h) openX(h); } });
canvas.addEventListener('mousemove', e => { const [x, y] = toLogical(e); const c = handleHit(x, y) || (G.mode === 'title' && inRect(MENU_HS_BTN, x, y)) || (G.mode === 'scores' && G.menuBoard && inRect(MENU_BACK_BTN, x, y)) || (shareVisible() && inRect(SHARE_BTN, x, y)) ? 'pointer' : ''; if (canvas.style.cursor !== c) canvas.style.cursor = c; });
window.addEventListener('resize', () => { resize(); placeHandleUI(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'play') G.mode = 'paused'; });

// ---------------------------------------------------------------- boot + debug/test API

window.HJ = {
  G, T, FX, CHARS, PROF, IMG, Audio,
  start() { startGame(); },
  keys, setBot(on, skill = 0.55, noflip = false) { bot = on; botState.skill = skill; botState.noflip = noflip; botState.flip = [false, false]; botState.plunge = false; },
  setHeadless(h) { headless = h; },
  // run the simulation synchronously (no rendering) — used by the soak tests
  simulate(seconds, opts = {}) {
    const steps = Math.round(seconds / TICK); let gameOvers = 0;
    for (let i = 0; i < steps; i++) {
      if (G.mode === 'play') update(TICK);
      else if (G.mode === 'bonus') { G.time += TICK; G.bonus.t += TICK; if (G.bonus.t >= G.bonus.dur) finishBonus(); }
      else if (G.mode === 'initials') { G.modeT = 1; INIT.letters = [9, 13, 10]; INIT.pos = 2; commitInitials(); gameOvers++; if (!opts.restart) return { gameOvers, i }; startGame(); }
      else if (G.mode === 'scores' || G.mode === 'title' || G.mode === 'attract') { if (G.mode === 'scores') gameOvers++; if (!opts.restart) return { gameOvers, i }; startGame(); }
      if (opts.check) { const bad = opts.check(); if (bad) return { error: bad, i, gameOvers }; }
    }
    return { gameOvers, steps };
  },
  net: NET, boardRows, flushPending, refreshBoards, queueSubmit, submitHandle, splitName, cleanHandle, xUrl, handleHits: HANDLE_HITS, TA, ACID, AV, tryAcid, acidExit, openX,
  scores: () => HS.slice(), resetScores() { HS = DEFAULT_HS.map(e => e.slice()); saveScores(HS); },
  launch, serveBall, makeBall, startMode, startMultiball, startWizard, unstick, modeProgress,
  openMenuScores, closeMenuScores, menuButtons: { hs: MENU_HS_BTN, back: MENU_BACK_BTN },
  beginInitials() { G.mode = 'initials'; G.modeT = 1; INIT.letters = [0, 0, 0]; INIT.pos = 0; },
  get mode() { return G.mode; }, set mode(m) { G.mode = m; },
  get V3() { return { CREW, PERKS, crewSelect, RUN, PLUNGE, KICK, SPIN, RAID, raidStart, DMD, dmdShow, RULES, openRules, closeRules, dailyGoals, utcDay, DAILY, badges, dailyCheck,
    renderScoreCard, scoreCardDataURL, saveScoreCard, CARD, CARD_BTN, SHARE_BTN_L, TITLE_HS_BTN, TITLE_RULES_BTN, PAUSE_RULES_BTN, crewSlot, kickbackFire, spinnerPass, plungeDragStart, plungeDragMove, plungerRelease, comboWindow }; },
  get V4() { return { PLAY_BTN, OD_BTN, OD, CAM, GI, CROSS, MINI, hudPortrait, arrowInsertState, activateOverdrive, odCharge, camPunch, giStart, crossShot }; },
  get V2() { return { NUDGE, RIVAL, CHAL, VQ, HITSTOP, FX, doNudge, nudgeZone, parseChallenge, shareUrl, shareLink, rivalNext, rivalLabel, stickerCut, comboMult, SHARE_BTN, shareVisible, lightPool }; },
};

// ==================================================================== V2 UPGRADES
// 1 dynamic lighting / trails / hit juice · 2 cabinet depth & materials · 3 cradle, tip control, nudge & tilt
// 4 next-rival HUD + ?beat= challenges + Share on X · 5 character cut-ins + combo meter.  Render/FX never change the rules.

// ---- quality tier for the new effects (2 desktop, 1 touch, drops to 0 if frames run slow; reduced-motion → calmer)
const VQ = { q: 2, reduce: false, slowT: 0, inited: false };
function vqInit() { if (VQ.inited) return; VQ.inited = true; VQ.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); VQ.q = isTouch ? 1 : 2; }
function vqFrame(dt) { vqInit(); if (dt > 0.034) VQ.slowT += dt; else VQ.slowT = Math.max(0, VQ.slowT - dt * 0.5); if (VQ.slowT > 1.5 && VQ.q > 0) { VQ.q--; VQ.slowT = 0; } }

// ---- 1. light pools (local, smoothly decaying; never full-screen, never faster than 3 Hz)
FX.lights = [];
function lightPool(x, y, color, r, a, dur) {
  if (headless) return;
  for (const l of FX.lights) if (Math.abs(l.x - x) < 4 && Math.abs(l.y - y) < 4 && l.c === color) { l.a = Math.min(1, Math.max(l.a * (1 - l.t / l.dur), a)); l.t = 0; l.r = Math.max(l.r, r); return; }
  FX.lights.push({ x, y, c: color, r, a, t: 0, dur }); if (FX.lights.length > 14) FX.lights.shift();
}
function drawLights(dt) {
  if (!FX.lights.length) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const l of FX.lights) { l.t += dt; const k = 1 - l.t / l.dur; if (k <= 0) continue; const e = k * k; glowAt(l.c, l.x, l.y + HUD, l.r * (1 + (1 - k) * 0.35), l.a * e); }
  ctx.restore();
  FX.lights = FX.lights.filter(l => l.t < l.dur);
}
const AMBER = '#ff9a1f';

// ---- 1. hit-stop: a ~20 ms freeze of the simulation (visuals + physics) on big hits. Never during the acid trip.
const HITSTOP = { left: 0, cool: 0, count: 0 };
function hitStop(ms) { if (headless || G.acid || VQ.reduce) return; if (HITSTOP.cool > 0) return; HITSTOP.left = Math.max(HITSTOP.left, clamp(ms, 18, 25) / 1000); HITSTOP.cool = 0.35; HITSTOP.count++; }

// ---- 2. cabinet depth: baked drop shadows under rails/guides/ramps/slings (static layer) + brushed-metal sheen on rails
function bakeDepth(x2) {
  x2.save();
  for (const s of T.segs) {
    if (s.draw === 'none' || s.draw === 'slingface') continue;
    x2.save(); x2.lineCap = 'round';
    x2.strokeStyle = 'rgba(0,0,0,0.42)'; x2.lineWidth = s.r * 2 + 5;
    x2.beginPath(); x2.moveTo(s.ax + 4, s.ay + 6); x2.lineTo(s.bx + 4, s.by + 6); x2.stroke();
    x2.strokeStyle = 'rgba(0,0,0,0.22)'; x2.lineWidth = s.r * 2 + 12;
    x2.beginPath(); x2.moveTo(s.ax + 6, s.ay + 9); x2.lineTo(s.bx + 6, s.by + 9); x2.stroke();
    x2.restore();
  }
  // slingshot bodies + drop/punch plastics
  [[[100, 792], [100, 876], [164, 922]], [[460, 792], [460, 876], [396, 922]]].forEach(p => {
    x2.save(); x2.translate(5, 7); x2.beginPath(); x2.moveTo(...p[0]); x2.lineTo(...p[1]); x2.lineTo(...p[2]); x2.closePath();
    x2.fillStyle = 'rgba(0,0,0,0.45)'; x2.fill(); x2.restore();
  });
  x2.restore();
}
function drawRailSheen() {
  ctx.save(); ctx.lineCap = 'round';
  for (const s of T.segs) {
    if (!(s.draw === 'rail' || s.draw === 'guide' || s.draw === 'arc')) continue;
    // brushed sheen: a thin bright line offset toward the light (upper-left), plus sparse fine grain ticks
    ctx.strokeStyle = 'rgba(235,245,220,0.42)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(s.ax - 1.2, s.ay + HUD - 1.4); ctx.lineTo(s.bx - 1.2, s.by + HUD - 1.4); ctx.stroke();
    if (VQ.q >= 1 && s.len > 40) {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 0.8;
      const n = Math.floor(s.len / 22);
      for (let i = 1; i < n; i++) { const t = i / n, x = lerp(s.ax, s.bx, t), y = lerp(s.ay, s.by, t) + HUD; ctx.beginPath(); ctx.moveTo(x - s.ty * s.r * 0.6, y + s.tx * s.r * 0.6); ctx.lineTo(x + s.ty * s.r * 0.6, y - s.tx * s.r * 0.6); ctx.stroke(); }
    }
  }
  ctx.restore();
}
// heat haze over the stove burners while cooking (lit mode / level 2+ / recent hits): slow rising translucent wisps
function drawHeatHaze() {
  if (VQ.q < 1 || VQ.reduce || headless) return;
  const t = G.time;
  ctx.save();
  T.bumpers.forEach((c, i) => {
    const heat = (G.md ? 1 : 0) + (G.level >= 2 ? 0.6 : 0) + (G.storm > 0 ? 0.6 : 0) + c.flash * 0.8 + 0.35;
    const a = Math.min(0.16, 0.05 * heat);
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.55 + k / 3 + i * 0.21) % 1, y = c.y + HUD - 10 - ph * 62, x = c.x + Math.sin(t * 2.2 + k * 2.1 + i) * 7;
      const w = 16 + ph * 18, h = 7 + ph * 6;
      ctx.globalAlpha = a * Math.sin(ph * Math.PI);
      ctx.drawImage(glow('haze', 'rgba(220,255,170,0.9)', 'rgba(220,255,170,0)'), x - w, y - h, w * 2, h * 2);
    }
  });
  ctx.restore();
}

// ---- 3. nudge + tilt
const NUDGE = { cd: 0, warn: 0, warnT: 0, tilt: false, bump: 0, dir: 0, count: 0, tiltCount: 0 };
function nudgeFlippersOff() { return NUDGE.tilt; }
function doNudge(dir) { // dir -1 = from the left (ball pushed right), +1 = from the right, 0 = up
  if (G.mode !== 'play' || G.acid || NUDGE.tilt) return false;
  if (NUDGE.cd > 0) return false;
  NUDGE.cd = 0.45; NUDGE.count++;
  NUDGE.bump = 1; NUDGE.dir = dir;
  NUDGE.warn++; NUDGE.warnT = 3.5;
  if (NUDGE.warn >= 3) {
    NUDGE.tilt = true; NUDGE.tiltCount++; G.stats.tilts = (G.stats.tilts || 0) + 1;
    G.ballSave = 0; // tilted ball drains cleanly to end the current ball
    callout('TILT!', 'TOO ROUGH · FLIPPERS DEAD UNTIL THE BALL DRAINS', DANGER, 2.2); Audio.S.drain(); shake(10);
  } else {
    callout('WARNING ' + NUDGE.warn + '/2', 'EASY ON THE TABLE', GOLD, 1.0); Audio.S.tick(); shake(5);
    for (const b of G.balls) {
      if (b.state !== 'play' || (inShooter(b) && b.y > 330)) continue;
      const ix = dir === 0 ? rand(-60, 60) : -dir * 230, iy = dir === 0 ? -170 : -90;
      b.vx += ix; b.vy += iy;
      const sp = Math.hypot(b.vx, b.vy); if (sp > MAX_SPEED) { b.vx *= MAX_SPEED / sp; b.vy *= MAX_SPEED / sp; }
    }
  }
  G.stats.nudges = (G.stats.nudges || 0) + 1;
  return true;
}
function nudgeUpdate(dt) {
  if (NUDGE.cd > 0) NUDGE.cd -= dt;
  if (NUDGE.bump > 0) NUDGE.bump = Math.max(0, NUDGE.bump - dt * 5);
  if (NUDGE.warnT > 0) { NUDGE.warnT -= dt; if (NUDGE.warnT <= 0 && !NUDGE.tilt) NUDGE.warn = 0; }
}
function nudgeResetBall() { NUDGE.tilt = false; NUDGE.warn = 0; NUDGE.warnT = 0; NUDGE.cd = 0; }
function drawNudgeFX() {
  if (G.mode !== 'play' && G.mode !== 'paused') return;
  if (NUDGE.bump > 0 && !G.acid) { // table bump: a quick edge flash on the nudged side
    ctx.save(); ctx.globalAlpha = NUDGE.bump * 0.35; ctx.globalCompositeOperation = 'lighter';
    const x = NUDGE.dir < 0 ? 20 : NUDGE.dir > 0 ? LW - 20 : LW / 2;
    glowAt(GOLD, x, HUD + 520, 120, NUDGE.bump * 0.5); ctx.restore();
  }
  if (isTouch && G.mode === 'play' && !NUDGE.tilt) {
    ctx.save(); ctx.font = `10px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#8a9678'; ctx.globalAlpha = 0.45;
    ctx.fillText('NUDGE', 60, HUD + 372); ctx.fillText('NUDGE', 512, HUD + 372); ctx.restore();
  }
  if (NUDGE.tilt) {
    ctx.save(); ctx.font = `30px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = DANGER; ctx.globalAlpha = 0.75 + 0.25 * Math.sin(G.time * 6);
    if (!headless) { ctx.shadowColor = DANGER; ctx.shadowBlur = 14; } ctx.fillText('TILT', 280, HUD + 880); ctx.restore();
  } else if (NUDGE.warn > 0 && G.mode === 'play') {
    ctx.save(); ctx.font = `12px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText('TILT WARNING ' + NUDGE.warn + '/2', 280, HUD + 880); ctx.restore();
  }
}
// mobile nudge zones: upper-left / upper-right of the playfield (below the HUD, above the flipper halves, clear of the shooter lane)
function nudgeZone(x, y) {
  if (y < HUD + 190 || y > HUD + 560) return null;
  if (x >= 22 && x <= 100) return -1;
  if (x >= 484 && x <= 538) return 1;
  return null;
}

// ---- 3. flipper cradle damping + tip control
function flipperFeel(b, f, t, nx, ny) {
  const sp = Math.hypot(b.vx, b.vy);
  const up = Math.abs(f.a - f.up) < 0.03;
  // cradle: held up, ball resting on the upper face in the inner (crotch) part of the flipper, slow/medium speed
  if (f.held && up && ny < -0.3 && t < 0.62 && sp < 520) {
    const k = 0.90; b.vx *= k; b.vy *= k;
    if (Math.hypot(b.vx, b.vy) < 14) { b.vx = 0; b.vy = 0; }
    b.cradleHold = G.time;
  }
  // tip control: a moving flipper striking with its outer third sends the ball up toward the lanes/ramps on that side
  const movingUp = f.held && Math.abs(f.w) > 2;
  if (movingUp && t > 0.66 && ny < 0.2 && sp > 300) {
    const tipx = f.side === 0 ? 0.20 : -0.20; // slight outward lean toward the same-side ramp/orbit
    const want = Math.atan2(-1, tipx), cur = Math.atan2(b.vy, b.vx);
    let d = want - cur; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < 0.9 && b.vy < 0) { const na = cur + d * 0.22; b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp; }
  }
}

// ---- 4. next-rival HUD + challenges + share
function shortScore(n) { n = Math.floor(n); if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M'; if (n >= 1e4) return (n / 1e3).toFixed(0) + 'K'; return fmt(n); }
function rivalRows() {
  const a = NET.boards.alltime;
  if (netOn() && NET.ok !== false && a && a.rows.length) return { src: 'online', rows: a.rows };
  return { src: 'local', rows: HS };
}
const RIVAL = { target: null, top: false, passed: 0 };
function rivalLabel(r) { const h = cleanHandle(r[3]); return h ? '@' + h.toUpperCase() : (cleanName(r[0], 10) || '???'); }
function rivalNext(score) { // lowest-ranked row strictly above score
  const rows = rivalRows().rows.filter(r => Array.isArray(r) && typeof r[1] === 'number');
  let best = null; for (const r of rows) if (r[1] > score && (!best || r[1] < best[1])) best = r;
  return best;
}
function rivalUpdate() {
  if (G.mode !== 'play' && G.mode !== 'bonus') return;
  const rows = rivalRows().rows;
  if (!rows.length) { RIVAL.target = null; return; }
  if (RIVAL.target && G.score > RIVAL.target[1]) {
    const passed = RIVAL.target; RIVAL.passed++;
    const nx = rivalNext(G.score);
    callout('PASSED ' + rivalLabel(passed) + '!', nx ? 'NEXT: ' + rivalLabel(nx) + ' · ' + shortScore(nx[1]) : '#1 HIGH SCORE!', GOLD, 1.8);
    Audio.S.levelup(); burst(300, 40, GOLD, 14, 200);
    RIVAL.target = nx; RIVAL.top = !nx;
    if (!nx) callout('#1 HIGH SCORE!', 'KING OF THE JUNKIES', GOLD, 2.2);
    return;
  }
  if (!RIVAL.target && !RIVAL.top) { RIVAL.target = rivalNext(G.score); RIVAL.top = !RIVAL.target && rows.some(r => r[1] <= G.score); }
  else if (RIVAL.target && !rows.includes(RIVAL.target)) { RIVAL.target = rivalNext(G.score); }
}
function rivalReset() { RIVAL.target = null; RIVAL.top = false; RIVAL.passed = 0; CHAL.beaten = false; CHAL.announced = false; }
// ?beat=<score>&by=<NAME_OR_HANDLE>
const CHAL = { on: false, score: 0, by: '', beaten: false, announced: false };
function parseChallenge(search) {
  try {
    const q = new URLSearchParams(search || '');
    if (!q.has('beat')) return null;
    const beat = q.get('beat') || '';
    if (!/^[0-9]{1,9}$/.test(beat)) return null;
    const score = parseInt(beat, 10); if (!(score > 0)) return null;
    let by = q.has('by') ? (q.get('by') || '') : '';
    by = by.trim().replace(/^@+/, '').toUpperCase();
    if (by && !/^[A-Z0-9_]{1,15}$/.test(by)) by = '';
    return { score, by: by || 'A JUNKIE' };
  } catch (e) { return null; }
}
function loadChallenge() { const c = parseChallenge(location.search); if (c) { CHAL.on = true; CHAL.score = c.score; CHAL.by = c.by; } }
function challengeBy() { return /^[A-Z0-9_]{1,15}$/.test(CHAL.by) && CHAL.by !== 'A JUNKIE' ? '@' + CHAL.by : CHAL.by; }
function challengeUpdate() {
  if (!CHAL.on || CHAL.beaten || (G.mode !== 'play' && G.mode !== 'bonus')) return;
  if (G.score > CHAL.score) { CHAL.beaten = true; callout('CHALLENGE BEATEN!', 'YOU PASSED ' + challengeBy() + ' · ' + shortScore(CHAL.score), LIME, 2.2); Audio.S.jackpot(); }
}
function challengeText() { return 'BEAT ' + challengeBy() + ' · ' + shortScore(CHAL.score); }
const GAME_URL = 'https://0gbe.github.io/hood-junkies-pinball/';
function shareWho() { const h = storedHandle(); if (h) return h.toUpperCase(); return (INIT.name && Math.floor(G.lastScore || 0) === INIT.score ? cleanName(INIT.name, 10) : '') || 'A_JUNKIE'; }
function shareLink(score, who) {
  score = Math.floor(score); who = String(who || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 15) || 'A_JUNKIE';
  return GAME_URL + '?beat=' + score + '&by=' + who;
}
function shareUrl() {
  const score = Math.floor(G.lastScore || 0), who = shareWho();
  const text = 'I scored ' + fmt(score) + ' on HOOD JUNKIES PINBALL 💊💉 In the trap we trust. Beat my score:';
  return 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(shareLink(score, who));
}
const SHARE_BTN = { x: 68, y: HUD + 976, w: 220, h: 42 }; // v3: left half, beside SAVE SCORE CARD
function shareVisible() { return G.mode === 'scores' && !G.menuBoard && G.lastScore > 0 && G.modeT > 0.3; }
function openShare() { const u = shareUrl(); try { const w = window.open(u, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; } catch (e) {} }
function drawPill(text, cx, y, color, maxW) {
  ctx.save(); ctx.font = `12px ${FONT}`; let fs = 12; const w0 = ctx.measureText(text).width; if (w0 > maxW - 20) { fs = Math.max(8, Math.floor(12 * (maxW - 20) / w0)); ctx.font = `${fs}px ${FONT}`; }
  const w = ctx.measureText(text).width + 20, x = cx - w / 2;
  ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(x, y, w, 20); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, 20);
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, cx, y + 10.5); ctx.restore();
}
function drawRivalHud() {
  if (!(G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused')) return;
  let txt, col = GOLD;
  if (RIVAL.target) txt = 'NEXT: ' + rivalLabel(RIVAL.target) + ' · ' + shortScore(RIVAL.target[1]);
  else if (RIVAL.top) txt = '#1 HIGH SCORE!';
  else return;
  // slim pill along the bottom edge of the HUD panel (clear of the score, ball count and SOUND button)
  ctx.save(); ctx.font = `11px ${FONT}`; const w = Math.min(250, ctx.measureText(txt).width + 16);
  const x = 164 + 10, y = 133;
  ctx.fillStyle = 'rgba(5,6,5,0.9)'; ctx.fillRect(x, y, w, 16); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.strokeRect(x, y, w, 16);
  ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; fitFont(ctx, txt, 11, w - 8); ctx.fillText(txt, x + w / 2, y + 8.5); ctx.restore();
}
function drawChallengeHud() {
  if (!CHAL.on) return;
  if (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') drawPill((CHAL.beaten ? 'BEATEN: ' : 'CHALLENGE: ') + challengeText(), 300, HUD + 8, CHAL.beaten ? LIME : PINK, 330);
}

// ---- 5. combo meter + sticker cut-ins
FX.cut = null;
function stickerCut(i, label) {
  if (headless) return;
  FX.cut = { i, label, t: 0, dur: 1.8, side: i % 2 };
}
function drawCut(dt) {
  const c = FX.cut; if (!c) return;
  c.t += dt; if (c.t >= c.dur) { FX.cut = null; return; }
  const img = IMG['cut' + c.i] || IMG['p' + c.i]; if (!img) return;
  const k = c.t / c.dur, col = CHARS[c.i].color;
  const ease = k < 0.12 ? 1 - Math.pow(1 - k / 0.12, 3) : k > 0.86 ? 1 - (k - 0.86) / 0.14 : 1;
  const s = 150, y = HUD + 560;
  const xEnd = c.side ? LW - s - 26 : 26, x = c.side ? lerp(LW + 10, xEnd, ease) : lerp(-s - 10, xEnd, ease);
  ctx.save(); ctx.globalAlpha = clamp(ease * 1.1, 0, 1); ctx.translate(x + s / 2, y + s / 2); ctx.rotate(c.side ? 0.06 : -0.06);
  // sticker: white border slab + drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(-s / 2 + 6, -s / 2 + 8, s + 8, s + 30);
  ctx.fillStyle = '#f1ecd8'; ctx.fillRect(-s / 2 - 6, -s / 2 - 6, s + 12, s + 36);
  ctx.fillStyle = '#0b0d09'; ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.font = `14px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0b0d09';
  fitFont(ctx, c.label, 14, s + 4, FONT); ctx.fillText(c.label, 0, s / 2 + 15);
  ctx.restore();
}
function comboMult() { return G.combo && G.combo.t > 0 ? G.combo.n + 1 : 1; }
function drawComboMeter() {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid) return;
  const m = comboMult(); if (m < 2) return;
  const w = 150, h = 10, x = 300 - w / 2, y = HUD + 905;
  const frac = clamp(G.combo.t / (G.combo.max || 3), 0, 1), col = m >= 4 ? PINK : m >= 3 ? GOLD : CYAN;
  ctx.save();
  ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(x - 4, y - 24, w + 8, 40);
  ctx.font = `18px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = col; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 10 + 4 * Math.sin(G.time * 8); }
  ctx.fillText(m + 'X COMBO', 300, y - 6); ctx.shadowBlur = 0;
  ctx.fillStyle = '#1a1d17'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = col; if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 8; } ctx.fillRect(x, y, w * frac, h);
  ctx.restore();
}


// ---------------------------------------------------------------- v6 Visual Overhaul: $JROK centerpiece, live atmosphere, hit bursts, spotlight cones, reactive portrait border
const V6 = { wisps: [], embers: [], bursts: [], bumperChain: 0, bumperChainT: 0 };
for (let i = 0; i < 15; i++) {
  V6.wisps.push({ bi: i % 3, x: 0, y: 0, vy: 18 + (i % 5) * 6, vx: ((i % 3) - 1) * 5, r: 9 + (i % 4) * 5, age: (i / 15) * 2.4, life: 2.2 + (i % 3) * 0.4 });
}
for (let i = 0; i < 14; i++) {
  V6.embers.push({ a: i * 0.45, rad: 16 + (i % 5) * 10, vy: 14 + (i % 4) * 6, age: (i / 14) * 1.8, life: 1.6 + (i % 3) * 0.35, col: i % 2 ? LIME : GOLD });
}
const BURST_WORDS = ['LIT!', 'COOK!', 'ZAP!', 'RIP!', 'BOOM!'];
function v6SpawnHitBurst(x, y, color) {
  V6.bumperChainT = 1.1; V6.bumperChain++;
  const word = V6.bumperChain >= 2 ? BURST_WORDS[(V6.bumperChain - 2) % BURST_WORDS.length] : '';
  V6.bursts.push({ x, y, color: color || LIME, word, t: 0, dur: 0.45, rot: (Math.random() - 0.5) * 0.35 });
  if (V6.bursts.length > 10) V6.bursts.shift();
}
const _onContactV5 = onContact;
onContact = function (b, o, imp, nx, ny) {
  _onContactV5(b, o, imp, nx, ny);
  if (!G.acid && o && o.kind === 'bumper' && o.flash > 0.9) {
    v6SpawnHitBurst(o.x, o.y, o.idx % 2 ? PINK : LIME);
  }
};
if (typeof activateOverdrive === 'function') {
  const _actOdV5 = activateOverdrive;
  activateOverdrive = function () {
    const was = OD.active;
    const res = _actOdV5();
    if (!was && OD.active) Audio.S.bong();
    return res;
  };
}
const _launchV5 = launch;
launch = function (power, manual) {
  _launchV5(power, manual);
  if (manual && power > 0.45) Audio.S.lighter();
};

function drawV6Centerpiece(t) {
  const cx = 280, cy = 536 + HUD;
  const charge = clamp((G.jackpot - 250000) / 1500000, 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(t * (3.2 + charge * 4));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glowAt(LIME, cx, cy, 46 + charge * 26 + pulse * 10, 0.28 + charge * 0.32 + pulse * 0.12);
  if (charge > 0.35) glowAt(PINK, cx, cy, 34 + pulse * 8, 0.16 * charge);
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8, rx = cx + Math.cos(a) * 32, ry = cy + Math.sin(a) * 25;
    i ? ctx.lineTo(rx, ry) : ctx.moveTo(rx, ry);
  }
  ctx.closePath();
  const bg = ctx.createRadialGradient(cx, cy - 6, 4, cx, cy, 34);
  bg.addColorStop(0, '#1e320c'); bg.addColorStop(0.65, '#0c1208'); bg.addColorStop(1, '#05040a');
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = charge > 0.5 ? GOLD : LIME; ctx.lineWidth = 2 + charge * 1.2;
  if (!headless) { ctx.shadowColor = charge > 0.5 ? GOLD : LIME; ctx.shadowBlur = 10 + charge * 12; }
  ctx.stroke(); ctx.shadowBlur = 0;
  if (IMG.rock) {
    const sz = 28 + pulse * 3 + charge * 4;
    ctx.drawImage(IMG.rock, cx - sz / 2, cy - sz / 2 - 4, sz, sz);
  }
  ctx.font = uiFont(12, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = '#050605'; ctx.strokeText('$JROK', cx, cy + 13);
  ctx.fillStyle = charge > 0.5 ? '#fff6a8' : '#e6ff80'; ctx.fillText('$JROK', cx, cy + 13);
  const nSparks = 3 + Math.floor(charge * 4);
  for (let i = 0; i < nSparks; i++) {
    const a = t * (1.4 + charge * 1.6) + i * (Math.PI * 2 / nSparks);
    const sx = cx + Math.cos(a) * (30 + pulse * 3), sy = cy + Math.sin(a) * (22 + pulse * 2);
    ctx.fillStyle = i % 2 ? LIME : GOLD; ctx.globalAlpha = 0.55 + 0.4 * pulse;
    ctx.beginPath(); ctx.arc(sx, sy, 1.8 + charge, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawV6Atmosphere(dt) {
  const t = G.time;
  if (V6.bumperChainT > 0) { V6.bumperChainT -= dt; if (V6.bumperChainT <= 0) V6.bumperChain = 0; }
  ctx.save();
  for (const w of V6.wisps) {
    w.age += dt;
    const bm = T.bumpers[w.bi]; if (!bm) continue;
    if (w.age >= w.life) w.age = 0;
    const u = w.age / w.life;
    const wx = bm.x + Math.sin(t * 2.2 + w.bi * 2 + u * 4) * 14 + w.vx * u;
    const wy = bm.y + HUD - bm.r * 0.4 - u * 64;
    const rad = w.r * (0.7 + u * 1.3);
    const alpha = Math.sin(u * Math.PI) * (0.14 + bm.flash * 0.18);
    if (alpha > 0.01) {
      const wg = ctx.createRadialGradient(wx, wy, 1, wx, wy, rad);
      wg.addColorStop(0, w.bi === 1 ? `rgba(255,63,216,${alpha})` : `rgba(204,255,0,${alpha})`);
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(wx, wy, rad, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (const e of V6.embers) {
    e.age += dt; if (e.age >= e.life) e.age = 0;
    const u = e.age / e.life;
    const ex = SAUCER.x + Math.cos(e.a + t * 0.9) * e.rad;
    const ey = SAUCER.y + HUD - u * 48;
    ctx.globalAlpha = Math.sin(u * Math.PI) * 0.55;
    ctx.fillStyle = e.col; ctx.beginPath(); ctx.arc(ex, ey, 1.8 * (1 - u * 0.4), 0, Math.PI * 2); ctx.fill();
  }
  T.slings.forEach((s, si) => {
    const cx = si === 0 ? 122 : 438, cy = 864 + HUD;
    if (s.flash > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glowAt(si === 0 ? LIME : PINK, cx, cy, 52 + s.flash * 26, s.flash * 0.72);
      ctx.restore();
    }
    ctx.save(); ctx.translate(cx, cy); ctx.globalAlpha = 0.55 + s.flash * 0.45;
    ctx.strokeStyle = si === 0 ? LIME : PINK; ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (si === 0) { ctx.moveTo(-10, -18); ctx.lineTo(4, -2); ctx.lineTo(-4, 2); ctx.lineTo(12, 18); }
    else { ctx.moveTo(10, -18); ctx.lineTo(-4, -2); ctx.lineTo(4, 2); ctx.lineTo(-12, 18); }
    ctx.stroke(); ctx.restore();
  });
  for (let i = V6.bursts.length - 1; i >= 0; i--) {
    const b = V6.bursts[i]; b.t += dt;
    if (b.t >= b.dur) { V6.bursts.splice(i, 1); continue; }
    const u = b.t / b.dur, a = 1 - u;
    ctx.save(); ctx.translate(b.x, b.y + HUD); ctx.rotate(b.rot);
    ctx.strokeStyle = b.color; ctx.globalAlpha = a * 0.85; ctx.lineWidth = 3 * (1 - u * 0.5);
    ctx.beginPath(); ctx.arc(0, 0, 22 + u * 34, 0, Math.PI * 2); ctx.stroke();
    if (b.word) {
      ctx.font = `${Math.round(16 + u * 5)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#05040a'; ctx.strokeText(b.word, 0, -24 - u * 18);
      ctx.fillStyle = b.color; ctx.fillText(b.word, 0, -24 - u * 18);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawV6CabinetLighting() {
  const t = G.time;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sway = Math.sin(t * 0.8) * 18;
  const g1 = ctx.createLinearGradient(150, HUD, 190 + sway, HUD + 560);
  g1.addColorStop(0, 'rgba(204,255,0,0.11)'); g1.addColorStop(0.55, 'rgba(204,255,0,0.035)'); g1.addColorStop(1, 'rgba(204,255,0,0)');
  ctx.fillStyle = g1;
  ctx.beginPath(); ctx.moveTo(95, HUD); ctx.lineTo(205, HUD); ctx.lineTo(310 + sway, HUD + 560); ctx.lineTo(50 + sway, HUD + 560); ctx.closePath(); ctx.fill();
  const g2 = ctx.createLinearGradient(430, HUD, 390 - sway, HUD + 560);
  g2.addColorStop(0, 'rgba(255,63,216,0.10)'); g2.addColorStop(0.55, 'rgba(255,63,216,0.03)'); g2.addColorStop(1, 'rgba(255,63,216,0)');
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.moveTo(375, HUD); ctx.lineTo(485, HUD); ctx.lineTo(530 - sway, HUD + 560); ctx.lineTo(270 - sway, HUD + 560); ctx.closePath(); ctx.fill();
  const railCol = OD.active ? PINK : (G.combo.count >= 3 ? CYAN : LIME);
  const pulse = 0.22 + 0.1 * Math.sin(t * 3.5);
  const rl = ctx.createLinearGradient(0, HUD, 22, HUD); rl.addColorStop(0, hexA(railCol, pulse)); rl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rl; ctx.fillRect(0, HUD, 22, TH);
  const rr = ctx.createLinearGradient(LW, HUD, LW - 22, HUD); rr.addColorStop(0, hexA(OD.active ? LIME : PINK, pulse)); rr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rr; ctx.fillRect(LW - 22, HUD, 22, TH);
  ctx.restore();
}

const _drawTableV5 = drawTable;
drawTable = function (dt) {
  _drawTableV5(dt);
  drawV6Centerpiece(G.time);
  drawV6Atmosphere(dt || 1 / 60);
  drawV6CabinetLighting();
};

const _drawHUDV5 = drawHUD;
drawHUD = function () {
  _drawHUDV5();
  const t = G.time;
  const isOD = OD.active, isRaid = RAID && RAID.on, isCombo = G.combo && G.combo.t > 0 && G.combo.count >= 2;
  if (!isOD && !isRaid && !isCombo) return;
  const col = isOD ? (Math.sin(t * 14) > 0 ? PINK : LIME) : isRaid ? GOLD : CYAN;
  const pulse = 0.6 + 0.4 * Math.sin(t * (isOD ? 16 : 9));
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = isOD ? 4.5 : 3.5;
  if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 16 + pulse * 14; }
  ctx.strokeRect(11, 11, 142, 142);
  ctx.shadowBlur = 0;
  ctx.fillStyle = col; ctx.globalAlpha = 0.75 + 0.25 * pulse;
  const len = 18;
  [[10, 10, 1, 1], [154, 10, -1, 1], [10, 154, 1, -1], [154, 154, -1, -1]].forEach(([x, y, dx, dy]) => {
    ctx.fillRect(x, y, dx * len, dy * 3); ctx.fillRect(x, y, dx * 3, dy * len);
  });
  ctx.restore();
};

if (window.HJ) { window.HJ.v6 = { V6, TA, spawnAcidRainBurst }; }

// boot (after all feature blocks are initialised)

// ==================================================================== V3 UPGRADES
// 1 playable Junkie crew + perks · 2 spring plunger + skill / super skill shot · 3 left-outlane kickback + $JROK spinner
// 4 Block Raid hurry-up · 5 X score card PNG · 6 animated DMD + ball-save warning · 7 How To Play + Daily Challenge + Crew Badges
// New geometry is sensor-only or a kicker that always pushes the ball UP and out, so nothing new can trap a ball.

// ---- 1. playable crew
const CREW_KEY = 'hoodjunkies_pinball_crew_v3';
const PERKS = [
  { short: '+25% $JROK ROCKS & STOVES', long: 'Bigger $JROK payouts from rocks and stoves (+25%)' },
  { short: '+45% COMBO WINDOW', long: 'Combo timer lasts 45% longer' },
  { short: 'KICKBACK LIT + 2s BALL SAVE', long: 'Every ball starts with Kickback lit and a 2s longer ball save' },
  { short: 'ACID TRIP 20% SOONER', long: 'Reaches the Acid Trip bonus table 20% sooner' },
  { short: '+35% HURRY-UP & SPINNER', long: 'Bigger Block Raid Hurry-Up and $JROK Spinner payouts (+35%)' },
];
const CREW = { sel: 0 };
try { const v = parseInt(localStorage.getItem(CREW_KEY) || '0', 10); if (v >= 0 && v < 5) CREW.sel = v; } catch (e) {}
function crewSelect(i, quiet) {
  i = ((i % 5) + 5) % 5; CREW.sel = i;
  try { localStorage.setItem(CREW_KEY, String(i)); } catch (e) {}
  if (!quiet) Audio.S.tick();
  G.modeT = 0; // browsing the crew keeps the title screen up
}
function perkIs(i) { return CREW.sel === i; }
function comboWindow() { return perkIs(1) ? 3 * 1.45 : 3; }
function acidScale() { return perkIs(3) ? 0.8 : 1; }
function leanBoost() { return perkIs(4) ? 1.35 : 1; }
function crewTint() { return CHARS[CREW.sel].color; }

// run stats for the score card + daily goals (reset every game)
const RUN = { maxCombo: 0, acid: 0, modes: 0, jrok: 0, raids: 0, raidsHit: 0, kickbacks: 0, spins: 0, skill: 0, superSkill: 0, score: 0, crew: 0, name: '', handle: '' };
function runReset() { Object.assign(RUN, { maxCombo: 0, acid: 0, modes: 0, jrok: 0, raids: 0, raidsHit: 0, kickbacks: 0, spins: 0, skill: 0, superSkill: 0, score: 0, crew: CREW.sel, name: '', handle: '' }); }

// ---- 2. spring plunger state
const PLUNGE = { downT: 0, tap: false, dragId: null, dragY0: 0, dragP: 0, dragged: false, spring: 0, release: 0 };
const SWEET = [0.56, 0.72];
function plungerRelease(p, tap) {
  if (tap && p < 0.2) p = 0.62; // quick tap = medium launch, so casual players never dribble the ball
  PLUNGE.release = 1;
  return launch(p, true);
}

// ---- 3. kickback + spinner
const KICK = { lit: true, flash: 0, cool: 0, saves: 0 };
const SPIN = { ang: 0, vel: 0, flash: 0, total: 0, x: 48, y: 420 };
function kickbackFire(b) {
  KICK.lit = false; KICK.flash = 1; KICK.cool = 0.6; KICK.saves++; RUN.kickbacks++;
  b.vy = -Math.max(1500, Math.abs(b.vy) * 0.6 + 1200); b.vx = 60 + Math.abs(b.vx) * 0.2;
  b.hist.length = 0; b.longHist.length = 0; b.stuckT = 0;
  G.stats.kickbackSaves = (G.stats.kickbackSaves || 0) + 1;
  callout('KICKBACK SAVED', 'BACK IN THE TRAP', LIME, 1.4); Audio.S.kickback(); shake(7); burst(b.x, b.y, LIME, 22, 320);
  lightPool(40, 960, LIME, 90, 0.9, 0.6); dmdShow('KICKBACK', 'SAVED', LIME, 1.4);
  dailyCheck();
}
function spinnerPass(b) {
  const sp = Math.hypot(b.vx, b.vy);
  const n = clamp(Math.round(sp / 230), 2, 12);
  SPIN.vel = Math.min(60, 14 + sp / 45) * (b.vy < 0 ? 1 : -1); SPIN.flash = 1;
  const per = Math.round(3000 * leanBoost() * odBoost());
  let pts = 0;
  for (let k = 0; k < n; k++) { pts += addScore(per); SPINQ.push(0.035 * k); }
  SPIN.total += n; RUN.spins += n; odCharge(4); G.stats.spins = (G.stats.spins || 0) + n;
  const jr = Math.max(1, Math.round(n / 3 * leanBoost()));
  addJrok(jr, SPIN.x + 40, SPIN.y);
  pop(SPIN.x + 70, SPIN.y - 30, 'SPINNER x' + n + ' +' + fmt(Math.round(pts * mult() / 10) * 10), DIAMOND);
  burst(SPIN.x, SPIN.y, DIAMOND, 6 + n, 180);
  dailyCheck();
}
const SPINQ = []; // pending click sounds, one per spin, spaced in time
function spinnerUpdate(dt) {
  SPIN.ang += SPIN.vel * dt; SPIN.vel *= Math.pow(0.25, dt); if (Math.abs(SPIN.vel) < 0.05) SPIN.vel = 0;
  SPIN.flash = Math.max(0, SPIN.flash - dt * 3);
  for (let i = SPINQ.length - 1; i >= 0; i--) { SPINQ[i] -= dt; if (SPINQ[i] <= 0) { Audio.S.spin(SPIN.total + i); SPINQ.splice(i, 1); } }
  if (SPINQ.length > 24) SPINQ.length = 24;
}

// ---- 4. Block Raid hurry-up
const RAID = { on: false, shot: '', t: 0, dur: 15, value: 0, start: 1000000, floor: 150000, shots: 0, cool: 0, sirenT: 0, flash: 0, last: null };
function raidCanStart() {
  return G.mode === 'play' && !G.acid && !G.md && !G.wizard && !G.multiball && !RAID.on && RAID.cool <= 0 && G.serveQueue === 0 &&
    !G.balls.some(b => b.state === 'held' || b.state === 'acidhold') && !shooterBall();
}
function raidStart(shot) {
  if (RAID.on) return false;
  RAID.on = true; RAID.t = RAID.dur; RAID.shot = SHOTS.includes(shot) ? shot : SHOTS[Math.floor(Math.random() * SHOTS.length)];
  RAID.value = RAID.start; RAID.sirenT = 0; RAID.flash = 1; RAID.shots = 0;
  RUN.raids++; G.stats.raids = (G.stats.raids || 0) + 1;
  callout('BLOCK RAID HURRY-UP', 'SHOOT ' + SHOT_NAME[RAID.shot] + ' · ' + fmt(RAID.value), DANGER, 2.0);
  Audio.S.siren(); dmdShow('BLOCK RAID', SHOT_NAME[RAID.shot], DANGER, 1.6);
  dailyCheck();
  return true;
}
function raidValue() { return Math.round(lerp(RAID.start, RAID.floor, clamp(1 - RAID.t / RAID.dur, 0, 1)) * leanBoost() * (OD.active ? 2 : 1) * odBoost() / 10) * 10; }
function raidEnd(cashed, v) {
  RAID.on = false; RAID.cool = 28; RAID.shots = 0;
  RAID.last = { cashed, v: v || 0 };
}
function raidShot(shot) {
  if (!RAID.on || shot !== RAID.shot) return;
  const v = raidValue();
  G.score += v; RUN.raidsHit++; G.stats.raidsHit = (G.stats.raidsHit || 0) + 1;
  const [x, y] = SHOT_POS[shot];
  pop(x, y - 60, 'RAID +' + fmt(v), GOLD);
  callout('BLOCK RAID CASHED', '+' + fmt(v), GOLD, 2.2); Audio.S.raidcash(); flash(GOLD, 0.45); shake(12); hitStop(24);
  burst(x, y, GOLD, 30, 360); dmdShow('RAID CASHED', fmt(v), GOLD, 2.0);
  raidEnd(true, v);
  dailyCheck();
}
function raidUpdate(dt) {
  if (RAID.cool > 0) RAID.cool -= dt;
  if (RAID.flash > 0) RAID.flash = Math.max(0, RAID.flash - dt * 2);
  if (!RAID.on) return;
  if (G.md || G.wizard || G.multiball) { raidEnd(false); return; } // a mode started: the raid quietly steps aside
  RAID.t -= dt;
  RAID.value = raidValue();
  RAID.sirenT -= dt; if (RAID.sirenT <= 0) { Audio.S.siren(); RAID.sirenT = RAID.t < 5 ? 0.8 : 1.6; }
  if (RAID.t <= 0) { raidEnd(false); callout('RAID OVER', 'THE BLOCK WENT QUIET', '#8a9678', 1.2); Audio.S.raidfail(); }
}

// ---- 6. DMD
const DMD = { ev: null, q: [] };
function dmdShow(title, sub, color, dur, kind) {
  const e = { title: String(title || ''), sub: String(sub || ''), color: color || LIME, t: 0, dur: dur || 1.6, kind: kind || '' };
  if (DMD.ev && DMD.ev.t < DMD.ev.dur * 0.5 && DMD.q.length < 3) DMD.q.push(e); else DMD.ev = e;
}
function dmdUpdate(dt) {
  if (DMD.ev) { DMD.ev.t += dt; if (DMD.ev.t >= DMD.ev.dur) DMD.ev = DMD.q.shift() || null; }
  else if (DMD.q.length) DMD.ev = DMD.q.shift();
}
// watch callouts so every big event gets its dot-matrix moment without touching each call site
let dmdSeen = null;
function dmdWatch() {
  const c = FX.callouts.length ? FX.callouts[FX.callouts.length - 1] : null;
  if (!c || c === dmdSeen) return;
  dmdSeen = c;
  const t = c.title || '';
  if (/^SUPER JACKPOT$/.test(t)) dmdShow('SUPER JACKPOT', c.sub, GOLD, 2.0);
  else if (/JACKPOT|CROWN SHOT/.test(c.sub || '') || /JACKPOT/.test(t)) dmdShow(t, c.sub, LIME, 1.6);
  else if (/ASSEMBLE/.test(t)) dmdShow('MULTIBALL', 'JUNKIES ASSEMBLE', LIME, 2.0);
  else if (/^SKILL SHOT$/.test(t)) dmdShow('SKILL SHOT', c.sub, CYAN, 1.6);
  else if (/^SUPER SKILL SHOT$/.test(t)) dmdShow('SUPER SKILL', c.sub, GOLD, 2.0);
  else if (/^TILT!$/.test(t)) dmdShow('TILT', 'FLIPPERS DEAD', DANGER, 2.2);
  else if (/^WARNING \d/.test(t)) dmdShow('TILT ' + t.replace('WARNING ', ''), 'EASY ON THE TABLE', GOLD, 1.2);
  else if (/LACED/.test(t)) dmdShow('ACID TRIP', 'THE TRAP GOT LACED', PINK, 2.2);
  else if (/^BALL SAVED$/.test(t)) dmdShow('BALL SAVED', '', LIME, 1.2);
  else if (/^MODE COMPLETE$/.test(t)) dmdShow('MODE COMPLETE', c.sub, c.color, 1.8);
}
let dmdLayer = null, dmdCtx = null;
function dmdDots(text, sub, color, ox, t) {
  if (!dmdLayer) { dmdLayer = document.createElement('canvas'); dmdLayer.width = 106; dmdLayer.height = 35; dmdCtx = dmdLayer.getContext('2d', { willReadFrequently: true }); }
  const d = dmdCtx; d.clearRect(0, 0, 106, 35);
  d.fillStyle = '#fff'; d.textAlign = 'center'; d.textBaseline = 'middle';
  let fs = sub ? 13 : 17; d.font = 'bold ' + fs + 'px ' + FONT;
  while (d.measureText(text).width > 102 && fs > 6) { fs--; d.font = 'bold ' + fs + 'px ' + FONT; }
  d.fillText(text, 53, sub ? 11 : 18);
  if (sub) { let s2 = 9; d.font = 'bold ' + s2 + 'px ' + BODY; while (d.measureText(sub).width > 102 && s2 > 5) { s2--; d.font = 'bold ' + s2 + 'px ' + BODY; } d.fillText(sub, 53, 26); }
  let data; try { data = d.getImageData(0, 0, 106, 35).data; } catch (e) { return; }
  const px = 4, X = ox, Y = 12;
  ctx.save();
  for (let y = 0; y < 35; y++) for (let x = 0; x < 106; x++) { ctx.globalAlpha = 1; ctx.fillStyle = '#1a0d06'; ctx.fillRect(X + x * px + 0.6, Y + y * px + 0.6, px - 1.2, px - 1.2); }
  for (let y = 0; y < 35; y++) for (let x = 0; x < 106; x++) {
    const a = data[(y * 106 + x) * 4 + 3]; if (a < 90) continue;
    const flick = 0.85 + 0.15 * Math.sin(t * 20 + x * 0.7 + y);
    ctx.globalAlpha = (a / 255) * flick; ctx.fillStyle = color;
    ctx.fillRect(X + x * px + 0.5, Y + y * px + 0.5, px - 1, px - 1);
  }
  ctx.restore();
}
function drawDMD() {
  if (!(G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused')) return;
  const X = 164, Wd = LW - X - 12;
  let title = '', sub = '', col = LIME;
  if (DMD.ev) { title = DMD.ev.title; sub = DMD.ev.sub; col = DMD.ev.color; }
  else if (RAID.on && !G.acid) { title = 'BLOCK RAID ' + Math.ceil(RAID.t); sub = SHOT_NAME[RAID.shot] + ' ' + fmt(RAID.value); col = (Math.sin(G.time * 10) > 0) ? DANGER : GOLD; }
  else if (G.acid) { title = 'ACID TRIP ' + Math.ceil(G.acid.t); sub = 'HOLD ON'; col = acidHue(0, 65); }
  else if (NUDGE.tilt) { title = 'TILT'; sub = ''; col = DANGER; }
  if (!title) return;
  ctx.save(); ctx.beginPath(); ctx.rect(X + 2, 14, Wd - 4, 136); ctx.clip();
  ctx.fillStyle = 'rgba(8,4,2,0.94)'; ctx.fillRect(X + 2, 14, Wd - 4, 136);
  if (!headless) dmdDots(title, sub, col, X + (Wd - 106 * 4) / 2, G.time);
  else { ctx.fillStyle = col; ctx.font = '20px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(title, X + Wd / 2, 80); }
  ctx.restore();
}

// ---- 6b. ball save warning
const SAVEW = { lastSec: -1 };
function ballSaveWarnUpdate() {
  if (G.mode !== 'play' || G.acid) { SAVEW.lastSec = -1; return; }
  if (G.ballSave > 0 && G.ballSave <= 3) {
    const s = Math.ceil(G.ballSave);
    if (s !== SAVEW.lastSec) { SAVEW.lastSec = s; Audio.S.savetick(3 - s); }
  } else SAVEW.lastSec = -1;
}
function drawBallSaveLamp() {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid || G.ballSave <= 0) return;
  const warn = G.ballSave <= 3, t = G.time;
  const blink = warn ? (Math.sin(t * (G.ballSave < 1.5 ? 30 : 20)) > 0 ? 1 : 0.15) : 0.95;
  const x = 280, y = 936 + HUD;
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(x - 62, y - 16, 124, 30);
  ctx.strokeStyle = warn ? DANGER : LIME; ctx.lineWidth = 2; ctx.strokeRect(x - 62, y - 16, 124, 30);
  if (!headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(warn ? DANGER : LIME, x, y, warn ? 60 : 44, 0.55 * blink); ctx.globalCompositeOperation = 'source-over'; }
  ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = warn ? '#fff' : LIME;
  ctx.fillText(warn ? 'BALL SAVE ' + Math.ceil(G.ballSave) : 'BALL SAVE', x, y);
  ctx.restore();
}

// ---- 7. How To Play + Daily Challenge + Crew Badges
const RULES = { open: false, from: '' };
function openRules(from) { RULES.open = true; RULES.from = from || G.mode; G.modeT = 0; Audio.S.tick(); keys.left = keys.right = keys.plunge = false; }
function closeRules() { RULES.open = false; G.modeT = 0; Audio.S.tick(); }
const RULE_LINES = [
  ['FLIPPERS', 'Left / Z left flipper, Right / "/" right flipper. On touch, tap the left or right half.'],
  ['PLUNGER', 'Hold SPACE / Down (or drag down on the right) to pull the spring, then release. A quick tap gives a medium launch. Roll through the lit H-O-O-D lane for a SKILL SHOT; hit THE TRAP right after a plunge for a SUPER SKILL SHOT.'],
  ['NUDGE / TILT', 'Up / N / comma / period, or tap the upper sides. 2 warnings, then TILT kills the flippers.'],
  ['LOCKS & MULTIBALL', 'Knock down J-R-O-K to light the lock. Lock at THE TRAP or a ramp; 2 locks = JUNKIES ASSEMBLE multiball. Ramps and orbits score jackpots.'],
  ['MODES', 'PUNCH IN x3 lights a Junkie mode at THE TRAP. Finish all 5 for KING OF THE JUNKIES.'],
  ['KICKBACK', 'Lit on ball 1 and re-lit by completing J-R-O-K. Saves a ball from the left outlane once.'],
  ['SPINNER', 'The $JROK SPINNER sits in the left orbit. Faster shots spin it more for rapid points.'],
  ['HURRY-UP', 'BLOCK RAID: a flashing shot holds a decaying jackpot for 15 seconds. Hit it before time runs out.'],
  ['ACID TRIP', 'Reach the score threshold to enter the 30-second acid bonus table. Draining there never costs a ball.'],
  ['CREW', 'Pick your Junkie on the title screen (Left / Right). Each one has a perk.'],
  ['UPPER FLIPPER', 'The upper-right mini-flipper follows the right flipper. Smack the ball into the CROSS target on the upper left.'],
  ['OVERDRIVE', 'Shots, combos, spinners, bumpers and cross-shots charge OVERDRIVE. At 100%, press Shift or E, or tap the meter, for 10s of 2x scoring plus your Junkie boost.'],
];
const RULES_CLOSE = { x: 200, y: HUD + 800, w: 200, h: 52 };
const TITLE_RULES_BTN = { x: 312, y: HUD + 546, w: 200, h: 50 };
const PAUSE_RULES_BTN = { x: 180, y: HUD + 580, w: 240, h: 54 };
const TITLE_HS_BTN = { x: 88, y: HUD + 546, w: 210, h: 50 };
function drawRules() {
  if (!RULES.open) return;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.92)'; ctx.fillRect(0, 0, LW, LH);
  panel(HUD - 120, 1000);
  ctx.textAlign = 'center'; graffiti(ctx, 'HOW TO PLAY', LW / 2, HUD - 60, 40, -0.03, LIME, 1, 3, seeded(4), 480);
  let y = HUD - 8;
  for (const [h, txt] of RULE_LINES) {
    ctx.textAlign = 'left'; ctx.font = '16px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText(h, 56, y);
    ctx.font = '13px ' + BODY; ctx.fillStyle = PAPER;
    const words = txt.split(' '); let line = '';
    for (const w of words) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > 488) { ctx.fillText(line, 56, y + 20); y += 18; line = w; } else line = test; }
    if (line) ctx.fillText(line, 56, y + 20);
    y += 50;
  }
  drawMenuBtn(RULES_CLOSE, 'CLOSE', false);
  ctx.restore();
}

// daily challenge
const DAILY_KEY = 'hoodjunkies_pinball_daily_v3', BADGE_KEY = 'hoodjunkies_pinball_badges_v3';
const GOALS = [
  { id: 'acid2', text: 'REACH 2 ACID TRIPS', goal: 2, get: () => RUN.acid },
  { id: 'combo4', text: 'HIT A 4X COMBO', goal: 4, get: () => RUN.maxCombo },
  { id: 'jrok150', text: 'COLLECT 150 $JROK', goal: 150, get: () => Math.floor(RUN.jrok) },
  { id: 'raid', text: 'CASH A BLOCK RAID', goal: 1, get: () => RUN.raidsHit },
  { id: 'score15', text: 'SCORE 1,500,000+', goal: 1500000, get: () => RUN.score },
  { id: 'skill', text: 'LAND A SKILL SHOT', goal: 1, get: () => RUN.skill + RUN.superSkill },
  { id: 'kick', text: 'GET A KICKBACK SAVE', goal: 1, get: () => RUN.kickbacks },
  { id: 'modes2', text: 'COMPLETE 2 MODES', goal: 2, get: () => RUN.modes },
  { id: 'spin40', text: 'SPIN THE $JROK SPINNER 40X', goal: 40, get: () => RUN.spins },
];
function utcDay(d) { d = d || new Date(); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
function daySeed(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function dailyGoals(day) {
  day = day || utcDay();
  let s = daySeed('hoodjunkies-' + day) || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const idx = GOALS.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, 3).map(i => GOALS[i]);
}
const DAILY = { day: '', best: {}, done: {} };
function dailyLoad() {
  const day = utcDay();
  if (DAILY.day === day) return;
  DAILY.day = day; DAILY.best = {}; DAILY.done = {};
  try { const o = JSON.parse(localStorage.getItem(DAILY_KEY) || 'null'); if (o && o.day === day) { DAILY.best = o.best && typeof o.best === 'object' ? o.best : {}; DAILY.done = o.done && typeof o.done === 'object' ? o.done : {}; } } catch (e) {}
}
function dailySave() { try { localStorage.setItem(DAILY_KEY, JSON.stringify({ day: DAILY.day, best: DAILY.best, done: DAILY.done })); } catch (e) {} }
function badges() { try { const a = JSON.parse(localStorage.getItem(BADGE_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string' && GOALS.some(g => g.id === x)) : []; } catch (e) { return []; } }
function awardBadge(id) { const b = badges(); if (b.includes(id)) return false; b.push(id); try { localStorage.setItem(BADGE_KEY, JSON.stringify(b)); } catch (e) {} return true; }
const BANNER = { text: '', sub: '', t: 0 };
function dailyCheck() {
  if (G.mode !== 'play' && G.mode !== 'bonus') return;
  dailyLoad();
  RUN.score = Math.max(RUN.score, Math.floor(G.score));
  RUN.jrok = Math.max(RUN.jrok, G.jrok);
  RUN.acid = Math.max(RUN.acid, G.acidVisits || 0);
  RUN.modes = Math.max(RUN.modes, G.stats.modesDone || 0);
  let changed = false;
  for (const g of dailyGoals(DAILY.day)) {
    const v = Math.max(0, g.get() || 0);
    if (v > (DAILY.best[g.id] || 0)) { DAILY.best[g.id] = v; changed = true; }
    if (!DAILY.done[g.id] && v >= g.goal) {
      DAILY.done[g.id] = true; changed = true;
      const fresh = awardBadge(g.id);
      BANNER.text = 'DAILY GOAL COMPLETE'; BANNER.sub = g.text + (fresh ? ' · CREW BADGE UNLOCKED' : ''); BANNER.t = 3.2;
      Audio.S.badge();
    }
  }
  if (changed) dailySave();
}
function dailyProgress(g) { dailyLoad(); const live = (G.mode === 'play' || G.mode === 'bonus' || G.mode === 'paused') ? (g.get() || 0) : 0; return Math.min(g.goal, Math.max(DAILY.best[g.id] || 0, live)); }
function drawDailyPanel(y, compact) {
  dailyLoad();
  const goals = dailyGoals(DAILY.day);
  ctx.save(); ctx.textAlign = 'center';
  ctx.font = '14px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText('DAILY CHALLENGE · ' + DAILY.day, LW / 2, y);
  const step = compact === 'tiny' ? 15 : compact ? 20 : 24;
  goals.forEach((g, i) => {
    const yy = y + 22 + i * step, p = dailyProgress(g), done = !!DAILY.done[g.id] || p >= g.goal;
    ctx.font = uiFont(13, 700); ctx.textAlign = 'left'; ctx.fillStyle = done ? LIME : PAPER;
    ctx.fillText((done ? '[x] ' : '[ ] ') + g.text, 70, yy);
    ctx.textAlign = 'right'; ctx.fillStyle = done ? LIME : '#8a9678';
    ctx.fillText(done ? 'DONE' : fmt(p) + ' / ' + fmt(g.goal), LW - 70, yy);
  });
  const nb = badges().length;
  ctx.textAlign = 'center'; ctx.font = '12px ' + FONT; ctx.fillStyle = nb ? LIME : '#8a9678';
  ctx.fillText('CREW BADGES ' + nb + '/' + GOALS.length, LW / 2, y + 22 + 3 * step + 2);
  ctx.restore();
}
function drawBanner(dt) {
  if (BANNER.t <= 0) return;
  BANNER.t -= dt;
  const a = clamp(Math.min(BANNER.t / 0.4, (3.2 - BANNER.t) / 0.25), 0, 1);
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(5,6,5,0.9)'; ctx.fillRect(60, HUD + 40, LW - 120, 52);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(60, HUD + 40, LW - 120, 52);
  ctx.textAlign = 'center'; ctx.font = '16px ' + FONT; ctx.fillStyle = GOLD; ctx.fillText(BANNER.text, LW / 2, HUD + 62);
  ctx.font = '12px ' + BODY; ctx.fillStyle = PAPER; fitFont(ctx, BANNER.sub, 12, LW - 140, BODY); ctx.fillText(BANNER.sub, LW / 2, HUD + 82);
  ctx.restore();
}

// ---- title crew selector
const CREW_Y = HUD + 318;
function crewSlot(i) { return { x: 40 + i * 104, y: CREW_Y, w: 96, h: 118 }; }
function drawCrewSelector() {
  ctx.save(); ctx.textAlign = 'center';
  ctx.font = '14px ' + FONT; ctx.fillStyle = PAPER; ctx.fillText(isTouch ? 'PICK YOUR JUNKIE' : 'PICK YOUR JUNKIE  ·  LEFT / RIGHT', LW / 2, CREW_Y - 10);
  for (let i = 0; i < 5; i++) {
    const r = crewSlot(i), on = i === CREW.sel, img = IMG['face' + i] || IMG['p' + i];
    ctx.fillStyle = on ? 'rgba(204,255,0,0.16)' : 'rgba(255,255,255,0.04)'; ctx.fillRect(r.x, r.y, r.w, r.h);
    if (img) { ctx.save(); ctx.beginPath(); ctx.rect(r.x + 8, r.y + 6, r.w - 16, 74); ctx.clip(); ctx.globalAlpha = on ? 1 : 0.6; ctx.drawImage(img, r.x + 8, r.y + 6, r.w - 16, 74); ctx.restore(); }
    ctx.strokeStyle = on ? CHARS[i].color : '#30382b'; ctx.lineWidth = on ? 3.5 : 1.5;
    if (on && !headless) { ctx.shadowColor = CHARS[i].color; ctx.shadowBlur = 14; }
    ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
    ctx.font = '12px ' + FONT; ctx.fillStyle = on ? CHARS[i].color : '#8a9678'; fitFont(ctx, CHARS[i].nick, 12, r.w - 6); ctx.fillText(CHARS[i].nick, r.x + r.w / 2, r.y + 98);
  }
  const c = CHARS[CREW.sel];
  const label = c.nick + ' PERK: ' + PERKS[CREW.sel].short;
  ctx.font = uiFont(14, 900); ctx.fillStyle = c.color; fitFont(ctx, label, 14, 530, UI_FONT); ctx.font = '800 ' + ctx.font; ctx.fillText(label, LW / 2, CREW_Y + 140);
  ctx.restore();
}
function drawSmallBtn(r, label, primary) {
  ctx.save();
  ctx.fillStyle = primary ? 'rgba(204,255,0,0.14)' : '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 12; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = LIME; fitFont(ctx, label, 22, r.w - 18); ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}
function drawTitleV3() {
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(0, HUD + 300, LW, TH - 300);
  drawCrewSelector();
  drawPlayBtn();
  drawSmallBtn(TITLE_HS_BTN, 'HIGH SCORES', true);
  drawSmallBtn(TITLE_RULES_BTN, 'HOW TO PLAY', false);
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.85)'; ctx.fillRect(30, HUD + 610, LW - 60, 146); ctx.strokeStyle = '#30382b'; ctx.lineWidth = 2; ctx.strokeRect(30, HUD + 610, LW - 60, 146);
  drawDailyPanel(HUD + 632, false);
  ctx.restore();
  for (let k = 0; k < 5; k++) { const img = IMG['cut' + k]; if (!img) continue; ctx.save(); ctx.globalAlpha = k === CREW.sel ? 0.95 : 0.45; ctx.drawImage(img, 10 + k * 116, HUD + 778 + (k % 2) * 12, 146, 146); ctx.restore(); }
  if (CHAL.on) drawPill('CHALLENGE FROM ' + challengeBy() + ' · BEAT ' + fmt(CHAL.score), LW / 2, HUD + 436, PINK, 520);
  ctx.restore();
}

// ---- 5. score card
const CARD_BTN = { x: 312, y: HUD + 976, w: 220, h: 42 };
const SHARE_BTN_L = { x: 68, y: HUD + 976, w: 220, h: 42 };
const CARD = { canvas: null, url: '', status: '', preview: false };
function cardVisible() { return shareVisible(); }
function cardWho() {
  const h = storedHandle();
  const nm = (INIT.name && Math.floor(G.lastScore || 0) === INIT.score ? cleanName(INIT.name, 10) : '') || '';
  return { name: nm, handle: h };
}
function renderScoreCard() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675;
  const x = c.getContext('2d');
  const crew = RUN.crew >= 0 && RUN.crew < 5 ? RUN.crew : CREW.sel;
  const col = CHARS[crew].color;
  const bg = x.createLinearGradient(0, 0, 1200, 675); bg.addColorStop(0, '#141a0c'); bg.addColorStop(0.6, '#0a0d07'); bg.addColorStop(1, '#050605');
  x.fillStyle = bg; x.fillRect(0, 0, 1200, 675);
  x.save(); x.globalAlpha = 0.08; x.fillStyle = LIME; for (let i = -675; i < 1200; i += 48) { x.beginPath(); x.moveTo(i, 675); x.lineTo(i + 675, 0); x.lineTo(i + 689, 0); x.lineTo(i + 14, 675); x.fill(); } x.restore();
  const R = seeded(17); x.save(); for (let i = 0; i < 40; i++) { x.globalAlpha = 0.05 + R() * 0.08; x.fillStyle = i % 3 ? LIME : col; x.beginPath(); x.arc(R() * 1200, R() * 675, 4 + R() * 26, 0, 7); x.fill(); } x.restore();
  x.strokeStyle = LIME; x.lineWidth = 10; x.strokeRect(18, 18, 1164, 639);
  x.strokeStyle = col; x.lineWidth = 3; x.strokeRect(34, 34, 1132, 607);
  if (IMG.wordmark) { const w = 520, h = w * IMG.wordmark.height / IMG.wordmark.width; x.drawImage(IMG.wordmark, 60, 44, w, Math.min(h, 150)); }
  x.fillStyle = LIME; x.font = '64px ' + FONT; x.textAlign = 'left'; x.fillText('PINBALL', 600, 140);
  x.fillStyle = PAPER; x.font = '26px ' + BODY; x.fillText('IN THE TRAP, WE TRUST', 604, 180);
  const art = IMG['cut' + crew] || IMG['p' + crew];
  x.save(); x.fillStyle = '#000'; x.fillRect(70, 220, 360, 360);
  if (art) x.drawImage(art, 70, 220, 360, 360);
  x.strokeStyle = col; x.lineWidth = 6; x.strokeRect(70, 220, 360, 360); x.restore();
  x.fillStyle = 'rgba(0,0,0,0.75)'; x.fillRect(70, 526, 360, 54);
  x.fillStyle = col; x.font = '34px ' + FONT; x.textAlign = 'center'; x.fillText(CHARS[crew].nick, 250, 564);
  const score = Math.floor(G.lastScore || RUN.score || 0);
  x.textAlign = 'left'; x.fillStyle = '#8a9678'; x.font = '28px ' + FONT; x.fillText('FINAL SCORE', 480, 260);
  x.fillStyle = LIME; let sz = 92; x.font = sz + 'px ' + FONT; const sTxt = fmt(score); while (x.measureText(sTxt).width > 660 && sz > 40) { sz -= 4; x.font = sz + 'px ' + FONT; } x.fillText(sTxt, 480, 350);
  const who = cardWho();
  x.font = '34px ' + FONT; x.fillStyle = '#fff';
  x.fillText((who.name ? who.name : 'JUNKIE') + (who.handle ? '   @' + who.handle.toUpperCase() : ''), 480, 400);
  const stats = [
    ['MAX COMBO', RUN.maxCombo > 1 ? RUN.maxCombo + 'X' : '-'],
    ['ACID TRIPS', String(RUN.acid)],
    ['MODES DONE', String(RUN.modes)],
    ['$JROK', fmt(RUN.jrok)],
  ];
  stats.forEach(([l, v], i) => {
    const sx = 480 + (i % 2) * 340, sy = 460 + Math.floor(i / 2) * 80;
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(sx, sy - 30, 320, 68);
    x.strokeStyle = '#30382b'; x.lineWidth = 2; x.strokeRect(sx, sy - 30, 320, 68);
    x.fillStyle = '#8a9678'; x.font = '20px ' + FONT; x.textAlign = 'left'; x.fillText(l, sx + 14, sy - 4);
    x.fillStyle = GOLD; x.font = '32px ' + FONT; x.textAlign = 'right'; x.fillText(v, sx + 306, sy + 26);
  });
  x.textAlign = 'left'; x.fillStyle = PAPER; x.font = '22px ' + BODY; x.fillText('CREW BADGES ' + badges().length + '/' + GOALS.length, 480, 624);
  x.textAlign = 'right'; x.fillStyle = LIME; x.font = '24px ' + FONT; x.font = '22px ' + BODY; x.fillText('0gbe.github.io/hood-junkies-pinball/', 1130, 624);
  return c;
}
function scoreCardDataURL() { const c = renderScoreCard(); CARD.canvas = c; CARD.url = c.toDataURL('image/png'); return CARD.url; }
function downloadBlob(blob) {
  const a = document.createElement('a'); const u = URL.createObjectURL(blob);
  a.href = u; a.download = 'hood-junkies-score.png'; a.rel = 'noopener'; document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 4000);
}
async function saveScoreCard() {
  const c = renderScoreCard(); CARD.canvas = c; CARD.preview = true; CARD.status = '';
  Audio.S.tick();
  const blob = await new Promise(res => { try { c.toBlob(res, 'image/png'); } catch (e) { res(null); } });
  if (!blob) { CARD.status = 'PREVIEW'; return 'preview'; }
  try {
    const file = new File([blob], 'hood-junkies-score.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] }) && isTouch) {
      try { await navigator.share({ files: [file], title: 'Hood Junkies Pinball' }); CARD.status = 'SHARED'; return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') { CARD.status = 'PREVIEW'; return 'cancel'; } }
    }
  } catch (e) {}
  try { downloadBlob(blob); CARD.status = 'SAVED'; return 'download'; } catch (e) { CARD.status = 'PREVIEW'; return 'preview'; }
}
function drawCardButton() {
  if (!cardVisible()) return;
  const s = SHARE_BTN_L;
  ctx.save();
  ctx.fillStyle = '#050605'; ctx.fillRect(40, s.y - 4, LW - 80, s.h + 8);
  for (const [r, label] of [[s, 'SHARE ON X'], [CARD_BTN, 'SAVE SCORE CARD']]) {
    ctx.fillStyle = '#050605'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = '20px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = LIME; fitFont(ctx, label, 20, r.w - 12); ctx.fillText(label, r.x + r.w / 2, r.y + 27);
  }
  ctx.restore();
}
const CARD_CLOSE = { x: 200, y: HUD + 720, w: 200, h: 54 };
function drawCardPreview() {
  if (!CARD.preview || !CARD.canvas) return;
  ctx.save(); ctx.fillStyle = 'rgba(5,6,5,0.92)'; ctx.fillRect(0, 0, LW, LH);
  const w = 560, h = w * 675 / 1200, y = HUD + 250;
  ctx.drawImage(CARD.canvas, 20, y, w, h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 3; ctx.strokeRect(20, y, w, h);
  ctx.textAlign = 'center'; ctx.font = '26px ' + FONT; ctx.fillStyle = LIME; ctx.fillText('YOUR X SCORE CARD', LW / 2, y - 30);
  ctx.font = '15px ' + BODY; ctx.fillStyle = PAPER;
  ctx.fillText(CARD.status === 'SAVED' ? 'Saved as hood-junkies-score.png' : CARD.status === 'SHARED' ? 'Shared' : 'Long-press or right-click the card to save it', LW / 2, y + h + 40);
  drawMenuBtn(CARD_CLOSE, 'CLOSE', false);
  ctx.restore();
}

// ---- v3 table drawing: kickback, spinner, plunger spring + gauge, hurry-up shot
function drawV3Table() {
  if (G.acid) return;
  const t = G.time;
  ctx.save();
  const lit = KICK.lit, fl = KICK.flash;
  ctx.lineCap = 'round';
  ctx.strokeStyle = lit || fl > 0 ? LIME : '#2a3024'; ctx.lineWidth = 7 + fl * 6;
  if ((lit || fl > 0) && !headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 12 + fl * 16; }
  ctx.beginPath(); ctx.moveTo(26, 985 + HUD - 10 * fl); ctx.lineTo(56, 985 + HUD - 10 * fl); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.translate(40, 930 + HUD); ctx.rotate(-Math.PI / 2);
  ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = lit ? LIME : '#4d5645'; ctx.globalAlpha = lit ? 0.75 + 0.25 * Math.sin(t * 6) : 0.8;
  ctx.fillText('KICKBACK', 0, 3);
  ctx.restore();
  insert(40, 890, LIME, lit, lit, 6, Math.PI / 2);
  ctx.save();
  const sx = SPIN.x, sy = SPIN.y + HUD;
  ctx.translate(sx, sy);
  ctx.strokeStyle = '#8a9678'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(24, 0); ctx.stroke();
  const w = Math.abs(Math.cos(SPIN.ang));
  ctx.fillStyle = SPIN.flash > 0 ? '#fff' : DIAMOND; ctx.globalAlpha = 0.55 + 0.45 * w;
  ctx.beginPath(); ctx.ellipse(0, 0, 20, 3 + 9 * w, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, 7); ctx.fill();
  if (SPIN.flash > 0 && !headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(DIAMOND, 0, 0, 40, SPIN.flash * 0.7); }
  ctx.restore();
  ctx.save(); ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = DIAMOND; ctx.globalAlpha = 0.8; ctx.fillText('$JROK', sx, sy + 24); ctx.restore();
  if (RAID.on) {
    const [x, y] = SHOT_POS[RAID.shot];
    const on = Math.sin(t * 12) > 0;
    ctx.save(); ctx.globalAlpha = on ? 1 : 0.35;
    if (!headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(DANGER, x, y + HUD, 54, 0.8); ctx.globalCompositeOperation = 'source-over'; }
    ctx.strokeStyle = DANGER; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y + HUD, 26 + 4 * Math.sin(t * 12), 0, 7); ctx.stroke();
    ctx.font = '12px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText(fmt(RAID.value), x, y + HUD - 36);
    ctx.restore();
  }
  const pb = shooterBall();
  const pull = plunge.held ? plunge.p : 0;
  ctx.save();
  const top = 1057 + HUD + pull * 28, bot = 1100 + HUD;
  ctx.strokeStyle = '#b9c0b0'; ctx.lineWidth = 2.2; ctx.beginPath();
  const coils = 7;
  for (let k = 0; k <= coils * 2; k++) { const yy = top + 7 + (bot - top - 7) * k / (coils * 2); const xx = 560 + (k % 2 ? 9 : -9) * (k === 0 || k === coils * 2 ? 0 : 1); if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy); }
  ctx.stroke();
  if (pb && G.mode === 'play') {
    const gx = 526, gy0 = 800 + HUD, gh = 200;
    ctx.fillStyle = 'rgba(5,6,5,0.8)'; ctx.fillRect(gx - 4, gy0 - 4, 14, gh + 8);
    ctx.strokeStyle = '#30382b'; ctx.lineWidth = 1.5; ctx.strokeRect(gx - 4, gy0 - 4, 14, gh + 8);
    const sy1 = gy0 + gh * (1 - SWEET[1]), sy0 = gy0 + gh * (1 - SWEET[0]);
    ctx.fillStyle = 'rgba(255,197,49,0.55)'; ctx.fillRect(gx - 2, sy1, 10, sy0 - sy1);
    const inSweet = pull >= SWEET[0] && pull <= SWEET[1];
    ctx.fillStyle = inSweet ? GOLD : LIME; ctx.fillRect(gx, gy0 + gh * (1 - pull), 6, gh * pull);
    ctx.save(); ctx.translate(gx - 8, (sy0 + sy1) / 2); ctx.rotate(-Math.PI / 2); ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.fillText('SWEET SPOT', 0, 0); ctx.restore();
  }
  ctx.restore();
}

// ---- v3 per-tick hooks
function v3StartGame() {
  runReset();
  G.acidNext = Math.round(ACID.first * acidScale());
  KICK.saves = 0; SPIN.total = 0; RAID.on = false; RAID.cool = 12; RAID.shots = 0; DMD.ev = null; DMD.q = []; BANNER.t = 0;
  dailyLoad();
}
function v3StartBall() {
  KICK.lit = G.ballNum === 1 || perkIs(2);
  KICK.flash = 0; KICK.cool = 0;
  if (perkIs(2)) G.ballSave += 2;
  PLUNGE.downT = 0;
}
function v3Update(dt) {
  spinnerUpdate(dt);
  if (KICK.flash > 0) KICK.flash = Math.max(0, KICK.flash - dt * 2.5);
  if (KICK.cool > 0) KICK.cool -= dt;
  if (PLUNGE.release > 0) PLUNGE.release = Math.max(0, PLUNGE.release - dt * 6);
  raidUpdate(dt);
  if (!RAID.on && RAID.shots >= 6 && raidCanStart()) raidStart();
  dmdUpdate(dt); dmdWatch(); ballSaveWarnUpdate();
  dailyCheck();
}
function v3Sensors(b, px, py) {
  if (b.state !== 'play') return;
  if (b.x > 22 && b.x < 74 && ((py > SPIN.y && b.y <= SPIN.y) || (py < SPIN.y && b.y >= SPIN.y)) && Math.abs(b.vy) > 120) spinnerPass(b);
  if (KICK.lit && KICK.cool <= 0 && b.x < 58 && b.x > 20 && b.y > 940 && b.vy > 0 && !G.acid) kickbackFire(b);
}


// ==================================================================== V4 UPGRADES
// Full arcade visual overhaul + upper mini-flipper / cross-shot + crew Overdrive + camera punch + GI lightshow.

const PLAY_BTN = { x: 175, y: HUD + 470, w: 250, h: 58 };
const OD_BTN = { x: 214, y: 918, w: 172, h: 28 };
function drawPlayBtn() {
  const r = PLAY_BTN, pulse = 0.55 + 0.45 * Math.sin(G.time * 3.2);
  ctx.save();
  ctx.fillStyle = 'rgba(204,255,0,0.18)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = LIME; ctx.lineWidth = 4;
  if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 16 + pulse * 14; }
  ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = LIME; ctx.font = '36px ' + FONT;
  ctx.fillText('PLAY', r.x + r.w / 2, r.y + r.h / 2 + 2);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}
Object.assign(MENU_HS_BTN, TITLE_HS_BTN);

function hudPortrait() {
  if (G.mode === 'play' || G.mode === 'paused' || G.mode === 'bonus') {
    if (G.md) return G.md.id;
    if (FX.cut && FX.cut.t < FX.cut.dur) return FX.cut.i;
    if (FX.chars && FX.chars.length) return FX.chars[0].i;
  }
  return CREW.sel;
}

function installMiniFlipper() {
  if (T.mini && T.flippers.includes(T.mini)) return;
  const f = { side: 1, mini: true, px: 508, py: 236, len: 32, r0: 8, r1: 5,
    rest: Math.PI - 0.42, up: Math.PI + 0.55, a: 0, w: 0, held: false };
  f.a = f.rest;
  T.mini = f;
  T.flippers.push(f);
}
installMiniFlipper();

const CROSS = { x: 108, y: 198, r: 26, cool: 0, flash: 0, hits: 0 };
const MINI = { hitT: -99 };

const OD = { meter: 0, active: false, t: 0, dur: 10, readyAnnounced: false, acidBoost: 0, activations: 0, charges: 0 };
const CAM = { z: 1, t: 0, dur: 0.45, cx: LW / 2, cy: HUD + 520, peak: 1.04, count: 0 };
const GI = { kind: 'idle', t: 0, dur: 0, color: LIME, color2: '#7a3cff', sweep: 0 };

function odCharge(n) {
  if (OD.active || G.mode !== 'play' || G.acid) return;
  const before = OD.meter;
  OD.meter = clamp(OD.meter + n, 0, 100);
  OD.charges++;
  if (before < 100 && OD.meter >= 100 && !OD.readyAnnounced) {
    OD.readyAnnounced = true;
    Audio.S.odcharge();
    dmdShow('OVERDRIVE READY', 'SHIFT / E / TAP', GOLD, 1.4);
  }
}
function odBoost() { return OD.active && CREW.sel === 4 ? 2 : 1; }

function giStart(kind, color, color2, dur) {
  if (G.acid) return;
  GI.kind = kind; GI.color = color; GI.color2 = color2 || color; GI.t = 0; GI.dur = dur || 1.6; GI.sweep = 0;
}
function camPunch(x, y, peak) {
  CAM.count++;
  if (headless || VQ.reduce) { CAM.z = 1; return; }
  CAM.t = 0; CAM.dur = 0.45; CAM.peak = peak || 1.042;
  CAM.cx = x == null ? LW / 2 : x;
  CAM.cy = y == null ? HUD + 480 : y + HUD;
}
function camUpdate(dt) {
  if (CAM.t >= CAM.dur) { CAM.z = 1; return; }
  CAM.t += dt;
  const k = clamp(CAM.t / CAM.dur, 0, 1);
  const env = k < 0.18 ? (k / 0.18) : Math.pow(1 - (k - 0.18) / 0.82, 1.6);
  CAM.z = 1 + (CAM.peak - 1) * Math.max(0, env);
  if (k >= 1) CAM.z = 1;
}

function activateOverdrive() {
  if (G.mode !== 'play' || G.acid || OD.active || OD.meter < 100) return false;
  OD.active = true; OD.t = OD.dur; OD.meter = 0; OD.readyAnnounced = false; OD.activations++;
  const who = CREW.sel;
  const boosts = [
    '2X SCORING + $JROK ROCK FRENZY',
    '2X SCORING + COMBO TIMER FROZEN',
    '2X SCORING + KICKBACK + BALL SAVE',
    '2X SCORING + ACID TRIP CHARGING',
    '2X SCORING + DOUBLE SPINNER & RAID',
  ];
  callout('CREW OVERDRIVE', CHARS[who].nick + ' · ' + boosts[who], CHARS[who].color, 1.8);
  charPop(who, 'CREW OVERDRIVE');
  stickerCut(who, 'OVERDRIVE');
  dmdShow('CREW OVERDRIVE', CHARS[who].nick, CHARS[who].color, 2.0);
  Audio.S.overdrive();
  giStart('overdrive', '#b44cff', LIME, 10);
  camPunch(280, 420, 1.048);
  hitStop(22); shake(8);
  if (who === 2) { KICK.lit = true; G.ballSave = Math.max(G.ballSave, 10); }
  if (who === 1 && G.combo.t > 0) G.combo.t = G.combo.max || comboWindow();
  return true;
}
function endOverdrive() {
  if (!OD.active) return;
  OD.active = false; OD.t = 0;
  Audio.S.odend();
  dmdShow('OVERDRIVE END', 'METER RESET', '#8a9678', 1.1);
  if (GI.kind === 'overdrive') { GI.kind = 'idle'; GI.dur = 0; }
}

function v4StartGame() {
  OD.meter = 0; OD.active = false; OD.t = 0; OD.readyAnnounced = false; OD.acidBoost = 0;
  CROSS.cool = 0; CROSS.flash = 0; MINI.hitT = -99;
  CAM.z = 1; CAM.t = CAM.dur;
  GI.kind = 'idle'; GI.dur = 0;
}
function v4Update(dt) {
  camUpdate(dt);
  if (CROSS.cool > 0) CROSS.cool -= dt;
  if (CROSS.flash > 0) CROSS.flash = Math.max(0, CROSS.flash - dt * 2);
  if (OD.active) {
    OD.t -= dt;
    if (CREW.sel === 3) OD.acidBoost += dt * 220000;
    if (CREW.sel === 0 && Math.random() < dt * 1.6) spawnRock(true);
    if (CREW.sel === 1 && G.combo.t > 0) G.combo.t = G.combo.max || comboWindow();
    if (OD.t <= 0) endOverdrive();
  }
  if (OD.acidBoost > 0 && G.score + OD.acidBoost >= G.acidNext && !G.acid && G.mode === 'play') tryAcid();
  const c = FX.callouts.length ? FX.callouts[FX.callouts.length - 1] : null;
  if (c && c !== v4Update.seen) {
    v4Update.seen = c;
    const t = c.title || '';
    if (t === 'SUPER SKILL SHOT') { camPunch(280, 520, 1.05); giStart('jackpot', GOLD, CYAN, 1.4); }
    else if (t === '$JROK JACKPOT' || t === 'CROWN SHOT') { camPunch(280, 500, 1.04); giStart('jackpot', CYAN, GOLD, 1.3); }
    else if (t === 'SUPER JACKPOT') { camPunch(SAUCER.x, SAUCER.y, 1.05); giStart('super', GOLD, CYAN, 1.6); }
    else if (t === 'THE TRAP GOT LACED') { camPunch(280, 480, 1.038); }
    else if (t === 'JUNKIES ASSEMBLE' || t === 'KING OF THE JUNKIES') giStart('multiball', LIME, CYAN, 2.2);
    else if (t.indexOf('MODE') === 0 || t === 'CLOCKED IN') giStart('mode', AMBER, LIME, 1.6);
    else if (t.indexOf('BLOCK RAID') === 0) giStart('raid', DANGER, AMBER, 1.8);
  }
  if (GI.kind !== 'overdrive' && GI.dur > 0) { GI.t += dt; if (GI.t >= GI.dur) { GI.kind = 'idle'; GI.dur = 0; } }
  else if (GI.kind === 'overdrive') GI.t += dt;
  GI.sweep += dt;
}
function v4Sensors(b, px, py) {
  if (b.state !== 'play' || G.acid) return;
  if (T.mini) {
    const f = T.mini;
    const ca = Math.cos(f.a), sa = Math.sin(f.a);
    const tx = f.px + ca * f.len, ty = f.py + sa * f.len;
    const abx = tx - f.px, aby = ty - f.py;
    let t = ((b.x - f.px) * abx + (b.y - f.py) * aby) / (f.len * f.len); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = f.px + abx * t, qy = f.py + aby * t;
    if (Math.hypot(b.x - qx, b.y - qy) < b.r + 16) MINI.hitT = G.time;
  }
  if (CROSS.cool <= 0 && Math.hypot(b.x - CROSS.x, b.y - CROSS.y) < CROSS.r + b.r && G.time - MINI.hitT < 1.6) crossShot(b);
}
function crossShot(b) {
  CROSS.cool = 0.8; CROSS.flash = 1; CROSS.hits++;
  const v = addScore(250000, CROSS.x, CROSS.y - 28, 'CROSS-SHOT');
  addJrok(8, CROSS.x, CROSS.y);
  odCharge(18);
  if (G.combo.t > 0) { G.combo.n++; } else { G.combo.n = 0; }
  G.combo.t = comboWindow(); G.combo.max = comboWindow(); G.combo.last = 'cross';
  callout('CROSS-SHOT', '+' + fmt(v) + ' · +8 $JROK', CYAN, 1.5);
  dmdShow('CROSS-SHOT', fmt(v), CYAN, 1.5);
  Audio.S.crossshot(); shake(7); hitStop(22);
  camPunch(CROSS.x, CROSS.y, 1.045);
  burst(CROSS.x, CROSS.y, CYAN, 22, 300);
  lightPool(CROSS.x, CROSS.y, CYAN, 80, 0.9, 0.6);
  giStart('jackpot', CYAN, LIME, 1.1);
  return v;
}

function arrowInsertState(shot) {
  const pulse = 0.5 + 0.5 * Math.sin(G.time * 8);
  if (OD.active) {
    const wave = 0.5 + 0.5 * Math.sin(G.time * 6 + SHOTS.indexOf(shot) * 0.9);
    return { state: 'overdrive', col: wave > 0.5 ? '#b44cff' : LIME, on: true, blink: false, a: 0.55 + 0.45 * wave };
  }
  if (RAID.on && RAID.shot === shot) {
    const strobe = Math.sin(G.time * 14) > 0;
    return { state: 'raid', col: strobe ? DANGER : AMBER, on: true, blink: true, a: strobe ? 1 : 0.35 };
  }
  if (G.superLit && shot === 'saucer') return { state: 'super', col: GOLD, on: true, blink: true, a: 0.6 + 0.4 * pulse };
  if (G.multiball && shot !== 'saucer') return { state: 'jackpot', col: G.wizard ? GOLD : CYAN, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  if (G.lockLit && (shot === 'saucer' || shot.includes('ramp'))) return { state: 'lock', col: shot === 'saucer' ? GOLD : CYAN, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  if (G.md) {
    let hit = false;
    if (G.md.id === 1 && G.ghost.shot === shot) hit = true;
    if ((G.md.id === 2 || G.md.id === 4) && shot !== 'saucer') hit = true;
    if (G.md.id === 3 && G.md.hit && !G.md.hit[shot]) hit = true;
    if (G.md.id === 0) hit = true;
    if (hit) return { state: 'mode', col: G.md.id % 2 ? AMBER : LIME, on: true, blink: true, a: 0.55 + 0.45 * pulse };
  }
  if (G.modeLit && shot === 'saucer') return { state: 'mode', col: AMBER, on: true, blink: true, a: 0.6 + 0.4 * pulse };
  return { state: 'idle', col: '#6d7a48', on: false, blink: false, a: 0.55 };
}

function drawArrowInserts() {
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s];
    const st = arrowInsertState(s);
    const dir = s === 'lorbit' ? -Math.PI / 2 - 0.18 : s === 'rorbit' ? -Math.PI / 2 + 0.18 : -Math.PI / 2;
    const size = 13;
    ctx.save();
    ctx.translate(x, y + HUD + 28);
    ctx.rotate(dir + Math.PI / 2);
    ctx.fillStyle = '#070806';
    ctx.beginPath(); ctx.moveTo(0, -size * 1.55); ctx.lineTo(size * 1.15, size * 0.85); ctx.lineTo(-size * 1.15, size * 0.85); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#1c2118'; ctx.lineWidth = 3; ctx.stroke();
    ctx.globalAlpha = st.on ? st.a : 0.28;
    ctx.fillStyle = st.col;
    ctx.beginPath(); ctx.moveTo(0, -size * 1.15); ctx.lineTo(size * 0.78, size * 0.55); ctx.lineTo(-size * 0.78, size * 0.55); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = st.on ? 0.85 : 0.25;
    ctx.strokeStyle = st.on ? '#fff' : '#6a735c'; ctx.lineWidth = 1.2; ctx.stroke();
    if (st.on && !headless) { ctx.globalCompositeOperation = 'lighter'; glowAt(st.col, 0, 0, size * 2.8, 0.45 * st.a); }
    ctx.restore();
  }
}

function drawMiniFlipper() {
  if (!T.mini || G.acid) return;
  const f = T.mini;
  const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px, y0 = f.py + HUD, x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
  const nx = -sa, ny = ca;
  const shape = (pad) => { ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath(); };
  ctx.save();
  ctx.save(); ctx.translate(3, 5); shape(1); ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill(); ctx.restore();
  shape(2); ctx.fillStyle = '#10120e'; ctx.fill();
  shape(0); ctx.fillStyle = f.held ? '#e9ff8a' : '#b6d84a'; ctx.fill();
  ctx.strokeStyle = CYAN; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(x0, y0, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawCrossTarget() {
  if (G.acid) return;
  const x = CROSS.x, y = CROSS.y + HUD;
  ctx.save();
  ctx.fillStyle = '#0a0c08'; ctx.beginPath(); ctx.arc(x, y, 16, 0, 7); ctx.fill();
  ctx.strokeStyle = CROSS.flash > 0 ? '#fff' : CYAN; ctx.lineWidth = 3;
  if (CROSS.flash > 0 && !headless) { ctx.shadowColor = CYAN; ctx.shadowBlur = 14; }
  ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.font = '8px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = CYAN; ctx.fillText('CROSS', x, y + 28);
  ctx.restore();
}

function drawAcrylicRamps() {
  const ramp = (path, col) => {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tr = (ox, oy) => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD + (oy || 0); const xx = x + (ox || 0); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }); };
    ctx.globalAlpha = 0.38; ctx.strokeStyle = '#000'; ctx.lineWidth = 36; tr(7, 10); ctx.stroke();
    ctx.globalAlpha = 0.28; ctx.strokeStyle = col; ctx.lineWidth = 26; tr(0, 0); ctx.stroke();
    ctx.globalAlpha = 0.16; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 10; tr(-2, -2); ctx.stroke();
    ctx.globalAlpha = 0.95;
    for (const off of [-11, 11]) {
      ctx.strokeStyle = '#8d9488'; ctx.lineWidth = 4.2; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#f2f6ea'; ctx.lineWidth = 1.3; tr(off - 1.1, -1.2); ctx.stroke();
      ctx.strokeStyle = '#3a4036'; ctx.lineWidth = 1; tr(off + 1.2, 1.3); ctx.stroke();
    }
    ctx.restore();
  };
  ramp(RAMP_L, LIME); ramp(RAMP_R, PINK);
}

function drawBumperSkirts() {
  if (G.acid) return;
  const t = G.time;
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    glowAt(i === 2 ? AMBER : LIME, x, y + 16, 54 + fl * 16, 0.22 + fl * 0.35);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.28 + fl * 0.25;
    ctx.fillStyle = i === 2 ? 'rgba(255,180,60,0.55)' : 'rgba(204,255,0,0.45)';
    ctx.beginPath(); ctx.arc(x, y, c.r + 7, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = fl > 0.2 ? '#fff' : (i === 2 ? AMBER : LIME); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, c.r + 5, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 + t * 0.4;
      ctx.fillStyle = k % 2 ? '#fff' : LIME; ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 5 + k);
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * (c.r + 5), y + Math.sin(a) * (c.r + 5), 1.6, 0, 7); ctx.fill();
    }
    ctx.restore();
  });
}

function drawChromePosts() {
  if (G.acid) return;
  const posts = [];
  [150, 215, 280, 345, 410].forEach(x => { posts.push([x, 96]); posts.push([x, 140]); });
  [[100, 792], [100, 876], [164, 922], [460, 792], [460, 876], [396, 922]].forEach(p => posts.push(p));
  for (const [x, y] of posts) {
    const yy = y + HUD;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + 2, yy + 3, 8, 6, 0, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(x - 2, yy - 2, 1, x, yy, 7);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#c5ccc0'); g.addColorStop(1, '#4a5048');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, yy, 6.2, 0, 7); ctx.fill();
    ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(x, yy, 8.2, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,30,30,0.9)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, yy, 9.4, 0, 7); ctx.stroke();
    ctx.restore();
  }
}

function drawGlassAndRails() {
  if (G.acid) return;
  ctx.save();
  const lg = ctx.createLinearGradient(0, 0, 18, 0); lg.addColorStop(0, 'rgba(0,0,0,0.55)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lg; ctx.fillRect(0, HUD, 18, TH);
  const rg = ctx.createLinearGradient(LW, 0, LW - 18, 0); rg.addColorStop(0, 'rgba(0,0,0,0.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.fillRect(LW - 18, HUD, 18, TH);
  ctx.fillStyle = 'rgba(180,190,170,0.18)'; ctx.fillRect(2, HUD, 2, TH); ctx.fillRect(LW - 4, HUD, 2, TH);
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(40, HUD); ctx.lineTo(150, HUD); ctx.lineTo(520, HUD + TH); ctx.lineTo(400, HUD + TH); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.035;
  ctx.beginPath(); ctx.moveTo(200, HUD); ctx.lineTo(250, HUD); ctx.lineTo(600, HUD + TH); ctx.lineTo(540, HUD + TH); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawGI() {
  if (G.acid || GI.kind === 'idle') return;
  const life = GI.kind === 'overdrive' ? 1 : clamp(1 - GI.t / GI.dur, 0, 1);
  if (life <= 0) return;
  const sweep = (Math.sin(GI.sweep * 1.6) * 0.5 + 0.5);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD, LW, TH); ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const gx = lerp(40, LW - 40, sweep);
  const g = ctx.createRadialGradient(gx, HUD + 280, 30, gx, HUD + 420, 520);
  g.addColorStop(0, hexA(GI.color, 0.16 * life));
  g.addColorStop(0.55, hexA(GI.color2, 0.07 * life));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, HUD, LW, TH);
  ctx.restore();
}

function drawOverdriveMeter() {
  if (G.acid || !(G.mode === 'play' || G.mode === 'paused')) return;
  const r = OD_BTN;
  const ready = !OD.active && OD.meter >= 100;
  const frac = OD.active ? clamp(OD.t / OD.dur, 0, 1) : OD.meter / 100;
  ctx.save();
  ctx.fillStyle = 'rgba(5,6,5,0.82)'; ctx.fillRect(r.x, r.y + HUD, r.w, r.h);
  ctx.fillStyle = OD.active ? '#b44cff' : ready ? GOLD : LIME;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(r.x + 2, r.y + HUD + 2, (r.w - 4) * frac, r.h - 4);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ready ? GOLD : OD.active ? '#d7a6ff' : '#3a4433';
  ctx.lineWidth = ready ? 2.5 : 1.5;
  if (ready && !headless) { ctx.shadowColor = GOLD; ctx.shadowBlur = 10 + 8 * Math.abs(Math.sin(G.time * 6)); }
  ctx.strokeRect(r.x, r.y + HUD, r.w, r.h); ctx.shadowBlur = 0;
  ctx.font = '11px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = ready || OD.active ? '#050605' : PAPER;
  const label = OD.active ? 'OVERDRIVE ' + Math.ceil(OD.t) : ready ? 'OVERDRIVE READY' : 'OVERDRIVE ' + Math.floor(OD.meter) + '%';
  ctx.fillText(label, r.x + r.w / 2, r.y + HUD + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

function drawV4Playfield() {
  if (G.acid) return;
  drawGI();
  drawBumperSkirts();
  drawChromePosts();
  drawArrowInserts();
  drawCrossTarget();
  drawMiniFlipper();
  drawOverdriveMeter();
}
function drawV4Glass() { drawGlassAndRails(); if (!G.acid) drawAcrylicRamps(); }

function applyCamera() {
  if (CAM.z <= 1.001 || G.acid) return;
  const cx = CAM.cx, cy = CAM.cy;
  ctx.translate(cx, cy); ctx.scale(CAM.z, CAM.z); ctx.translate(-cx, -cy);
}


// =====================================================================
// v5 — unmistakable visual overhaul: illustrated deck art, arcade cabinet
// hardware, painted slingshot plastics, 3D flippers/bumpers/ball, backglass
// title screen and backbox HUD. Rendering only: no physics or geometry changes.
// =====================================================================
const V5 = { bolt: null };

function v5RR(c, x, y, w, h, r) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
}
function v5Bolt(c, x, y, r) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#c9d0d6'); g.addColorStop(0.75, '#6b727a'); g.addColorStop(1, '#23262b');
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.arc(x + 1.2, y + 1.8, r + 1, 0, 7); c.fill();
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.strokeStyle = 'rgba(10,10,12,0.9)'; c.lineWidth = 1; c.stroke();
  c.strokeStyle = 'rgba(20,20,24,0.85)'; c.lineWidth = Math.max(1, r * 0.28); c.beginPath(); c.moveTo(x - r * 0.55, y + r * 0.2); c.lineTo(x + r * 0.55, y - r * 0.2); c.stroke();
  c.restore();
}
function v5MetalGrad(c, x0, y0, x1, y1, stops) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([k, col]) => g.addColorStop(k, col));
  return g;
}
const V5_GUNMETAL = [[0, '#15171b'], [0.12, '#4a4f57'], [0.3, '#aeb5bd'], [0.42, '#e8edf1'], [0.52, '#8b929a'], [0.7, '#3c4047'], [0.86, '#6d747c'], [1, '#111317']];
const V5_CHROME = [[0, '#2b2f35'], [0.15, '#7d858e'], [0.32, '#f4f7fa'], [0.45, '#b9c1c9'], [0.6, '#5a616a'], [0.8, '#cfd6dc'], [1, '#1d2025']];

// ---- static: chrome rails / guides / posts
function v5ChromeRail(x2, s) {
  const w = Math.max(2, s.r * 0.9);
  x2.save(); x2.lineCap = 'round';
  const line = (ox, oy) => { x2.beginPath(); x2.moveTo(s.ax + ox, s.ay + oy); x2.lineTo(s.bx + ox, s.by + oy); x2.stroke(); };
  // dark outline + body
  x2.strokeStyle = '#07080a'; x2.lineWidth = w * 2 + 4.5; line(0, 0);
  if (s.draw === 'post') {
    x2.strokeStyle = '#e9edf0'; x2.lineWidth = w * 2 + 1; line(0, 0);
  } else {
    const g = x2.createLinearGradient(s.ax - s.ty * w, s.ay + s.tx * w, s.ax + s.ty * w, s.ay - s.tx * w);
    V5_CHROME.forEach(([k, col]) => g.addColorStop(k, col));
    x2.strokeStyle = g; x2.lineWidth = w * 2 + 1.2; line(0, 0);
    // neon under-glow tint on the lower edge (lime left side, magenta right side) for arcade colour
    const mid = (s.ax + s.bx) / 2;
    x2.strokeStyle = s.draw === 'sling' ? 'rgba(255,63,216,0.0)' : mid < 300 ? 'rgba(204,255,0,0.55)' : 'rgba(255,63,216,0.5)';
    x2.lineWidth = 1.4; line(s.ty * w * 0.55, -s.tx * w * 0.55);
  }
  // specular highlight toward upper-left
  x2.strokeStyle = 'rgba(255,255,255,0.85)'; x2.lineWidth = Math.max(0.9, w * 0.32); line(-0.9, -1.1);
  x2.restore();
}

// ---- static: sculpted lower apron + cabinet side rails
function v5StaticApron(x2, R) {
  // carbon-fibre lower deck across the whole bottom (under the corner aprons)
  x2.save();
  x2.beginPath(); x2.rect(16, 1000, 524, 100); x2.clip();
  const cg = x2.createLinearGradient(0, 1000, 0, 1100); cg.addColorStop(0, 'rgba(18,18,22,0)'); cg.addColorStop(0.25, 'rgba(20,20,25,0.92)'); cg.addColorStop(1, '#0b0b0e');
  x2.fillStyle = cg; x2.fillRect(16, 1000, 524, 100);
  x2.globalAlpha = 0.16;
  for (let y = 1010; y < 1100; y += 6) for (let x = 16 + ((y / 6) % 2) * 6; x < 540; x += 12) { x2.fillStyle = ((x + y) / 6) % 2 ? '#9aa0a8' : '#3a3d44'; x2.fillRect(x, y, 6, 3); }
  x2.restore();

  const apron = (pts, txt, tx, ty, mirror) => {
    x2.save();
    // drop shadow onto the deck
    x2.save(); x2.translate(mirror ? -4 : 4, 5); x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath(); x2.fillStyle = 'rgba(0,0,0,0.55)'; x2.fill(); x2.restore();
    x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath();
    const ag = x2.createLinearGradient(0, 905, 0, 1100); ag.addColorStop(0, '#34373f'); ag.addColorStop(0.18, '#1d1f25'); ag.addColorStop(0.7, '#141519'); ag.addColorStop(1, '#0a0a0d');
    x2.fillStyle = ag; x2.fill();
    x2.save(); x2.clip();
    // carbon weave
    x2.globalAlpha = 0.22;
    for (let y = 905; y < 1100; y += 7) for (let x = ((y / 7) % 2) * 7; x < 600; x += 14) { x2.fillStyle = ((x + y) / 7) % 2 ? '#a4abb3' : '#2c2f35'; x2.fillRect(x, y, 7, 3.5); }
    x2.globalAlpha = 1;
    // glossy sheen sweep
    const sh = x2.createLinearGradient(mirror ? 500 : 60, 920, mirror ? 380 : 190, 1060); sh.addColorStop(0, 'rgba(255,255,255,0.16)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.02)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    x2.fillStyle = sh; x2.fillRect(0, 900, 600, 200);
    x2.restore();
    // neon pinstripes along the diagonal top edge
    const [p0, p1] = [pts[0], pts[1]];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const sgn = mirror ? -1 : 1;
    [[5, LIME, 2.4], [10, PINK, 1.6], [14, PURPLE, 1.2]].forEach(([off, col, lw]) => {
      x2.save(); x2.strokeStyle = col; x2.lineWidth = lw; x2.globalAlpha = 0.9;
      x2.shadowColor = col; x2.shadowBlur = 6;
      x2.beginPath(); x2.moveTo(p0[0] + nx * off * sgn + (mirror ? 0 : 0), p0[1] + ny * off); x2.lineTo(p1[0] + nx * off * sgn, p1[1] + ny * off); x2.stroke();
      x2.restore();
    });
    // chrome bevel on the diagonal edge
    x2.save(); x2.lineCap = 'round';
    x2.strokeStyle = '#0a0a0c'; x2.lineWidth = 6; x2.beginPath(); x2.moveTo(p0[0], p0[1]); x2.lineTo(p1[0], p1[1]); x2.stroke();
    x2.strokeStyle = v5MetalGrad(x2, p0[0], p0[1] - 3, p0[0], p0[1] + 3, V5_CHROME); x2.lineWidth = 3.4; x2.beginPath(); x2.moveTo(p0[0], p0[1]); x2.lineTo(p1[0], p1[1]); x2.stroke();
    x2.restore();
    // engraved badge plate
    x2.save();
    const bw = 104, bh = 44, bx = tx - bw / 2, by = ty - 24;
    x2.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(x2, bx + 2, by + 3, bw, bh, 6); x2.fill();
    x2.fillStyle = v5MetalGrad(x2, bx, by, bx, by + bh, [[0, '#3a3e46'], [0.5, '#1c1e23'], [1, '#2a2d33']]); v5RR(x2, bx, by, bw, bh, 6); x2.fill();
    x2.strokeStyle = mirror ? PINK : LIME; x2.lineWidth = 1.6; x2.globalAlpha = 0.85; v5RR(x2, bx + 1, by + 1, bw - 2, bh - 2, 5); x2.stroke(); x2.globalAlpha = 1;
    [[bx + 6, by + 6], [bx + bw - 6, by + 6], [bx + 6, by + bh - 6], [bx + bw - 6, by + bh - 6]].forEach(([x, y]) => v5Bolt(x2, x, y, 2.4));
    x2.restore();
    graffiti(x2, txt, tx, ty - 7, 13, 0, mirror ? '#ffd6f6' : '#eaff8a', 1, 0, R, 90);
    x2.restore();
  };
  apron([[64, 912], [188, 984], [188, 1100], [64, 1100]], 'IN THE TRAP', 124, 1030, false);
  apron([[496, 912], [372, 984], [372, 1100], [496, 1100]], 'WE TRUST', 436, 1030, true);
  x2.save(); x2.font = '9px ' + BODY; x2.fillStyle = 'rgba(217,210,182,0.6)'; x2.textAlign = 'center'; x2.fillText('HOODJUNKIES.WORLD', 124, 1044); x2.fillText('@HOOD_JUNKIES', 436, 1044); x2.restore();

  // cabinet side rails: brushed gunmetal with inner recessed wall + corner bolts
  const rail = (x, w) => {
    x2.fillStyle = v5MetalGrad(x2, x, 0, x + w, 0, V5_GUNMETAL); x2.fillRect(x, 0, w, TH);
    x2.save(); x2.globalAlpha = 0.18; x2.strokeStyle = '#ffffff'; x2.lineWidth = 0.6;
    for (let y = 0; y < TH; y += 5) { x2.beginPath(); x2.moveTo(x + 1, y); x2.lineTo(x + w - 1, y + 2); x2.stroke(); }
    x2.restore();
    x2.fillStyle = 'rgba(0,0,0,0.7)'; x2.fillRect(x === 0 ? w - 2 : x, 0, 2, TH);
  };
  rail(0, 16); rail(584, 16);
  // recessed inner cabinet walls just inside the rails
  const iw = (x, dir) => {
    const g = x2.createLinearGradient(x, 0, x + 10 * dir, 0); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x2.fillStyle = g; x2.fillRect(dir > 0 ? x : x - 10, 0, 10, TH);
  };
  iw(16, 1); iw(584, -1);
  // neon rim accent on the rails
  x2.fillStyle = 'rgba(204,255,0,0.75)'; x2.fillRect(7, 0, 1.6, TH);
  x2.fillStyle = 'rgba(255,63,216,0.75)'; x2.fillRect(591, 0, 1.6, TH);
  for (let y = 40; y < TH; y += 170) { v5Bolt(x2, 8, y, 4.2); v5Bolt(x2, 592, y, 4.2); }

  // glossy chrome lockdown bar edge at the very bottom
  x2.fillStyle = 'rgba(0,0,0,0.6)'; x2.fillRect(0, 1084, LW, 3);
  x2.fillStyle = v5MetalGrad(x2, 0, 1087, 0, 1100, V5_CHROME); x2.fillRect(0, 1087, LW, 13);
  x2.fillStyle = 'rgba(255,255,255,0.75)'; x2.fillRect(0, 1089, LW, 1.2);
  x2.fillStyle = '#050507'; x2.fillRect(0, 1098, LW, 2);
  for (let x = 30; x < LW; x += 90) v5Bolt(x2, x, 1093, 3.2);
}

// ---- static: solid painted slingshot plastics
function v5StaticSlings(x2) {
  const slings = [{ p: [[100, 792], [100, 876], [164, 922]], left: true }, { p: [[460, 792], [460, 876], [396, 922]], left: false }];
  slings.forEach(({ p, left }) => {
    const path = (pts) => { x2.beginPath(); pts.forEach(([x, y], i) => i ? x2.lineTo(x, y) : x2.moveTo(x, y)); x2.closePath(); };
    const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
    const shrink = (k) => p.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
    x2.save();
    // under-plastic LED glow
    x2.save(); x2.globalCompositeOperation = 'lighter';
    const ug = x2.createRadialGradient(cx, cy, 4, cx, cy, 80); ug.addColorStop(0, left ? 'rgba(255,63,216,0.42)' : 'rgba(204,255,0,0.36)'); ug.addColorStop(1, 'rgba(0,0,0,0)');
    x2.fillStyle = ug; x2.fillRect(cx - 80, cy - 80, 160, 160); x2.restore();
    // cast shadow
    x2.save(); x2.translate(5, 8); path(p); x2.fillStyle = 'rgba(0,0,0,0.55)'; x2.fill(); x2.restore();
    // rubber bounce band around the perimeter (dark rubber with coloured edge)
    x2.lineJoin = 'round';
    path(p); x2.strokeStyle = '#0b0b0d'; x2.lineWidth = 11; x2.stroke();
    path(p); x2.strokeStyle = '#26262b'; x2.lineWidth = 7; x2.stroke();
    path(p); x2.strokeStyle = 'rgba(255,255,255,0.18)'; x2.lineWidth = 2; x2.stroke();
    // plastic body: layered comic colours
    const body = shrink(1);
    path(body);
    const bg = x2.createLinearGradient(cx - 30, 790, cx + 30, 925);
    if (left) { bg.addColorStop(0, '#b832d6'); bg.addColorStop(0.5, '#ff3fd8'); bg.addColorStop(1, '#7a1a8f'); }
    else { bg.addColorStop(0, '#8a3ff0'); bg.addColorStop(0.5, '#c04dff'); bg.addColorStop(1, '#4d1a99'); }
    x2.fillStyle = bg; x2.fill();
    x2.save(); path(body); x2.clip();
    // halftone dots
    x2.fillStyle = 'rgba(20,0,30,0.22)';
    for (let y = 785; y < 930; y += 7) for (let x = 80; x < 480; x += 7) { x2.beginPath(); x2.arc(x + ((y / 7) % 2) * 3.5, y, 1.5, 0, 7); x2.fill(); }
    // diagonal comic stripe
    x2.fillStyle = left ? 'rgba(204,255,0,0.85)' : 'rgba(255,63,216,0.8)';
    x2.beginPath(); x2.moveTo(cx - 60, cy + 14); x2.lineTo(cx + 60, cy - 26); x2.lineTo(cx + 60, cy - 14); x2.lineTo(cx - 60, cy + 26); x2.closePath(); x2.fill();
    x2.fillStyle = 'rgba(255,255,255,0.75)';
    x2.beginPath(); x2.moveTo(cx - 60, cy + 28); x2.lineTo(cx + 60, cy - 12); x2.lineTo(cx + 60, cy - 9); x2.lineTo(cx - 60, cy + 31); x2.closePath(); x2.fill();
    // starburst behind the rock
    x2.fillStyle = 'rgba(255,197,49,0.55)';
    x2.beginPath();
    for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, rr = k % 2 ? 11 : 24; const px = cx + Math.cos(a) * rr, py = cy + 2 + Math.sin(a) * rr; k ? x2.lineTo(px, py) : x2.moveTo(px, py); }
    x2.closePath(); x2.fill();
    if (IMG.rock) { x2.globalAlpha = 0.95; x2.drawImage(IMG.rock, cx - 15, cy - 13, 30, 30); x2.globalAlpha = 1; }
    // bevel: light top edge, dark bottom edge
    path(shrink(0.9)); x2.strokeStyle = 'rgba(255,255,255,0.35)'; x2.lineWidth = 2; x2.stroke();
    // glossy specular strip
    const gl = x2.createLinearGradient(cx - 30, cy - 40, cx + 10, cy + 10); gl.addColorStop(0, 'rgba(255,255,255,0.42)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    x2.fillStyle = gl; x2.fillRect(cx - 60, cy - 80, 120, 90);
    x2.restore();
    // ink outline
    path(body); x2.strokeStyle = '#08060c'; x2.lineWidth = 2.4; x2.stroke();
    // chrome mounting posts + nuts at the three corners
    p.forEach(([x, y]) => {
      x2.save();
      x2.fillStyle = 'rgba(0,0,0,0.5)'; x2.beginPath(); x2.arc(x + 2, y + 3, 9, 0, 7); x2.fill();
      x2.fillStyle = '#111'; x2.beginPath(); x2.arc(x, y, 9, 0, 7); x2.fill();
      const g = x2.createRadialGradient(x - 2.5, y - 3, 1, x, y, 7.5);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#cfd6dc'); g.addColorStop(0.8, '#6c737b'); g.addColorStop(1, '#2a2d33');
      x2.fillStyle = g; x2.beginPath(); x2.arc(x, y, 7.2, 0, 7); x2.fill();
      x2.strokeStyle = '#15171b'; x2.lineWidth = 1.2; x2.stroke();
      x2.fillStyle = '#3a3e45'; x2.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; const px = x + Math.cos(a) * 3.4, py = y + Math.sin(a) * 3.4; k ? x2.lineTo(px, py) : x2.moveTo(px, py); } x2.closePath(); x2.fill();
      x2.restore();
    });
    x2.restore();
  });
}

// ---- dynamic: slingshot rubber faces (redrawn over the old neon band)
function v5DrawSlingFaces() {
  if (G.acid) return;
  T.slings.forEach(s => {
    const y0 = s.ay + HUD, y1 = s.by + HUD, fl = s.flash;
    ctx.save(); ctx.lineCap = 'round';
    if (fl > 0) { ctx.globalCompositeOperation = 'lighter'; glowAt(PINK, (s.ax + s.bx) / 2, (y0 + y1) / 2, 50, fl * 0.8); ctx.globalCompositeOperation = 'source-over'; }
    ctx.strokeStyle = '#08080a'; ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(s.ax, y0); ctx.lineTo(s.bx, y1); ctx.stroke();
    ctx.strokeStyle = fl > 0.05 ? '#ffd2f4' : '#2a1a28'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(s.ax, y0); ctx.lineTo(s.bx, y1); ctx.stroke();
    ctx.strokeStyle = fl > 0.05 ? '#ffffff' : PINK; ctx.lineWidth = 3.2; ctx.globalAlpha = fl > 0.05 ? 1 : 0.9;
    if (fl <= 0.05 && !headless) { ctx.shadowColor = PINK; ctx.shadowBlur = 8; }
    ctx.beginPath(); ctx.moveTo(s.ax - 1, y0 - 1.5); ctx.lineTo(s.bx - 1, y1 - 1.5); ctx.stroke();
    ctx.restore();
  });
}

// ---- dynamic: sculpted 3D flippers
function v5FlipperShape(f, pad, ox, oy) {
  const ca = Math.cos(f.a), sa = Math.sin(f.a), x0 = f.px + (ox || 0), y0 = f.py + HUD + (oy || 0), x1 = x0 + ca * f.len, y1 = y0 + sa * f.len;
  const nx = -sa, ny = ca;
  ctx.beginPath(); ctx.arc(x0, y0, f.r0 + pad, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.arc(x1, y1, f.r1 + pad, Math.atan2(-ny, -nx), Math.atan2(ny, nx)); ctx.closePath();
  return { x0, y0, x1, y1, ca, sa, nx, ny };
}
function v5DrawFlipper(f, mini) {
  const held = f.held;
  ctx.save();
  // cast shadow on the playfield
  v5FlipperShape(f, 3, 6, 9); ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
  v5FlipperShape(f, 1, 3.5, 5.5); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
  // thick rubber ring
  const g0 = v5FlipperShape(f, mini ? 3 : 4.5);
  ctx.fillStyle = '#07070a'; ctx.fill();
  v5FlipperShape(f, mini ? 2 : 3.2);
  const rg = ctx.createLinearGradient(g0.x0, g0.y0 - 14, g0.x0, g0.y0 + 14);
  rg.addColorStop(0, '#4a4a52'); rg.addColorStop(0.45, '#1c1c21'); rg.addColorStop(1, '#0a0a0d');
  ctx.fillStyle = rg; ctx.fill();
  // neon rubber trim line
  v5FlipperShape(f, mini ? 1.6 : 2.4);
  ctx.strokeStyle = held ? '#f4ffb0' : mini ? CYAN : LIME; ctx.lineWidth = mini ? 1.2 : 1.6;
  if (!headless) { ctx.shadowColor = mini ? CYAN : LIME; ctx.shadowBlur = held ? 14 : 6; }
  ctx.stroke(); ctx.shadowBlur = 0;
  // molded body (ivory with lime tint), bevel shading across the width
  const g1 = v5FlipperShape(f, 0);
  const bx = -g1.ny, by = g1.nx; // across
  const bg = ctx.createLinearGradient(g1.x0 + bx * 12, g1.y0 + by * 12, g1.x0 - bx * 12, g1.y0 - by * 12);
  if (mini) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.35, '#d8fffb'); bg.addColorStop(0.7, '#5fe0d6'); bg.addColorStop(1, '#1d7f86'); }
  else { bg.addColorStop(0, '#fefff0'); bg.addColorStop(0.3, '#ecff9a'); bg.addColorStop(0.62, LIME); bg.addColorStop(1, '#5f7d00'); }
  ctx.fillStyle = bg; ctx.fill();
  // lower bevel shadow band
  ctx.save(); v5FlipperShape(f, 0); ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = mini ? 3 : 5;
  ctx.beginPath(); ctx.moveTo(g1.x0 - bx * (mini ? 6 : 9), g1.y0 - by * (mini ? 6 : 9)); ctx.lineTo(g1.x1 - bx * (mini ? 4 : 5), g1.y1 - by * (mini ? 4 : 5)); ctx.stroke();
  // glossy top highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = mini ? 1.4 : 2.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(g1.x0 + g1.ca * 12 + bx * (mini ? 3 : 5), g1.y0 + g1.sa * 12 + by * (mini ? 3 : 5)); ctx.lineTo(g1.x1 - g1.ca * 6 + bx * (mini ? 2 : 3), g1.y1 - g1.sa * 6 + by * (mini ? 2 : 3)); ctx.stroke();
  if (!mini) {
    ctx.font = '9px ' + FONT; ctx.save(); ctx.translate((g1.x0 + g1.x1) / 2, (g1.y0 + g1.y1) / 2); ctx.rotate(f.side ? f.a - Math.PI : f.a); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(10,14,4,0.9)'; ctx.fillText('JUNKIE', 0, 1); ctx.restore();
  }
  ctx.restore();
  // ink edge
  v5FlipperShape(f, 0); ctx.strokeStyle = 'rgba(8,10,4,0.85)'; ctx.lineWidth = 1.2; ctx.stroke();
  // chrome pivot bolt
  const px = f.px, py = f.py + HUD, pr = mini ? 4.2 : 6.2;
  ctx.fillStyle = '#0b0b0d'; ctx.beginPath(); ctx.arc(px, py, pr + 1.6, 0, 7); ctx.fill();
  const pg = ctx.createRadialGradient(px - pr * 0.35, py - pr * 0.4, 0.5, px, py, pr);
  pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.4, '#d3d9de'); pg.addColorStop(0.8, '#6d747c'); pg.addColorStop(1, '#2b2e34');
  ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,24,0.9)'; ctx.lineWidth = Math.max(1, pr * 0.3); ctx.beginPath(); ctx.moveTo(px - pr * 0.55, py); ctx.lineTo(px + pr * 0.55, py); ctx.stroke();
  ctx.restore();
}
drawFlippers = function () { T.flippers.forEach(f => { if (!f.mini) v5DrawFlipper(f, false); }); };
drawMiniFlipper = function () { if (!T.mini || G.acid) return; v5DrawFlipper(T.mini, true); };

// ---- dynamic: glossy 3D pop bumpers ("stoves")
function v5DrawBumpers() {
  if (G.acid) return;
  const t = G.time;
  T.bumpers.forEach((c, i) => {
    const x = c.x, y = c.y + HUD, fl = c.flash, rr = c.r;
    const col = i === 2 ? AMBER : i === 1 ? PINK : LIME;
    const face = IMG['face' + ((G.litChar || 0) + i) % 5];
    ctx.save();
    // radial light pool cast onto the deck art
    ctx.globalCompositeOperation = 'lighter';
    glowAt(col, x, y + 6, rr + 46 + fl * 22, 0.32 + fl * 0.5);
    ctx.globalCompositeOperation = 'source-over';
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(x + 5, y + 8, rr + 12, rr + 9, 0, 0, 7); ctx.fill();
    // chrome skirt ring
    const sk = ctx.createRadialGradient(x - 8, y - 10, rr * 0.6, x, y, rr + 12);
    sk.addColorStop(0, '#f6f8fa'); sk.addColorStop(0.35, '#9aa2aa'); sk.addColorStop(0.6, '#3d424a'); sk.addColorStop(0.8, '#c5ccd3'); sk.addColorStop(1, '#1c1f24');
    ctx.fillStyle = sk; ctx.beginPath(); ctx.arc(x, y, rr + 11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#07080a'; ctx.lineWidth = 2; ctx.stroke();
    // neon ring inset in the skirt
    ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.globalAlpha = 0.9;
    if (!headless) { ctx.shadowColor = col; ctx.shadowBlur = 10 + fl * 14; }
    ctx.beginPath(); ctx.arc(x, y, rr + 6.5, 0, 7); ctx.stroke(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    // skirt rivets
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.5; v5Bolt(ctx, x + Math.cos(a) * (rr + 9), y + Math.sin(a) * (rr + 9), 1.7); }
    // translucent neon dome cap with portrait inside
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, rr + 1, 0, 7); ctx.clip();
    ctx.fillStyle = '#0a0a0c'; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    if (face) { ctx.globalAlpha = 0.98; ctx.drawImage(face, x - rr, y - rr, rr * 2, rr * 2); ctx.globalAlpha = 1; }
    const tint = ctx.createRadialGradient(x, y, rr * 0.3, x, y, rr + 1);
    tint.addColorStop(0, hexA(col, 0.05)); tint.addColorStop(0.75, hexA(col, 0.22)); tint.addColorStop(1, hexA(col, 0.6));
    ctx.fillStyle = tint; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (fl * 0.6) + ')'; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    // glass highlight
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(x - rr * 0.38, y - rr * 0.48, rr * 0.42, rr * 0.2, -0.6, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rr - 3, 0.4, 2.2); ctx.stroke();
    ctx.restore();
    // dome rim
    ctx.strokeStyle = fl > 0.2 ? '#ffffff' : '#e6ebef'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(x, y, rr + 1, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#0a0a0c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, rr + 2.6, 0, 7); ctx.stroke();
    // hit shockwave ring
    if (fl > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = hexA(col, fl * 0.9); ctx.lineWidth = 2 + fl * 3;
      ctx.beginPath(); ctx.arc(x, y, rr + 12 + (1 - fl) * 34, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,' + (fl * 0.6) + ')'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x, y, rr + 8 + (1 - fl) * 22, 0, 7); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  });
}
drawBumperSkirts = function () {};

// ---- dynamic: mirror-bright chrome pinball
const _drawBallV4 = drawBall;
drawBall = function (b) {
  const x = b.x, y = b.y + HUD, lift = b.state === 'ramp' ? 1.25 : 1, r = b.r * lift;
  if (!G.acid && b.state !== 'held' && b.state !== 'acidhold') {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.beginPath(); ctx.ellipse(x + 6, y + 9, r * 1.15, r * 0.9, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x + 3.5, y + 5.5, r * 0.95, r * 0.8, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  _drawBallV4(b);
  if (G.acid) return;
  ctx.save();
  // neon rim reflections from the table lights: lime upper-left, magenta lower-right
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(204,255,0,0.75)'; ctx.beginPath(); ctx.arc(x, y, r - 1, Math.PI * 0.95, Math.PI * 1.5); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,63,216,0.7)'; ctx.beginPath(); ctx.arc(x, y, r - 1, Math.PI * 0.05, Math.PI * 0.55); ctx.stroke();
  // crisp mirror highlight + tiny secondary sparkle
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(x - r * 0.34, y - r * 0.38, r * 0.24, r * 0.15, -0.7, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(x + r * 0.3, y + r * 0.32, r * 0.09, 0, 7); ctx.fill();
  ctx.restore();
};

// ---- dynamic: recessed acrylic arrow inserts
drawArrowInserts = function () {
  if (G.acid) return;
  for (const s of SHOTS) {
    const [x, y] = SHOT_POS[s];
    const st = arrowInsertState(s);
    const dir = s === 'lorbit' ? -0.18 : s === 'rorbit' ? 0.18 : 0;
    const size = 14;
    const idleCol = s === 'saucer' ? GOLD : s.includes('ramp') ? LIME : PINK;
    const col = st.on ? st.col : idleCol;
    const a = st.on ? st.a : 0.72 + 0.12 * Math.sin(G.time * 2 + x);
    ctx.save();
    ctx.translate(x, y + HUD + 30);
    ctx.rotate(dir);
    const tri = (k, oy) => { ctx.beginPath(); ctx.moveTo(0, -size * 1.5 * k + (oy || 0)); ctx.lineTo(size * 1.2 * k, size * 0.9 * k + (oy || 0)); ctx.lineTo(-size * 1.2 * k, size * 0.9 * k + (oy || 0)); ctx.closePath(); };
    // light spill on the deck
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, 0, 0, size * 3.2, (st.on ? 0.55 : 0.28) * a); ctx.restore();
    // recessed shadow + bezel
    tri(1.25, 3); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
    tri(1.22); ctx.fillStyle = v5MetalGrad(ctx, 0, -size * 1.8, 0, size * 1.2, V5_CHROME); ctx.fill();
    tri(1.08); ctx.fillStyle = '#060608'; ctx.fill();
    // acrylic lens
    tri(0.92);
    const lg = ctx.createLinearGradient(0, -size * 1.4, 0, size * 0.9);
    lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.25, col); lg.addColorStop(1, col);
    ctx.globalAlpha = a; ctx.fillStyle = lg; ctx.fill();
    ctx.globalAlpha = 1;
    // inner glow core
    tri(0.55, size * 0.15); ctx.fillStyle = st.on ? 'rgba(255,255,255,0.85)' : hexA(col, 0.55); ctx.fill();
    // glass gloss
    ctx.save(); tri(0.92); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.moveTo(-size, -size * 0.2); ctx.lineTo(size * 0.2, -size * 1.4); ctx.lineTo(size * 0.55, -size * 1.4); ctx.lineTo(-size * 0.6, size * 0.2); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; tri(0.92); ctx.stroke();
    ctx.restore();
  }
};

// ---- dynamic: tinted acrylic ramp channels with twin chrome rails and entrance gates
drawAcrylicRamps = function () {
  const ramp = (path, col) => {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tr = (ox, oy) => { ctx.beginPath(); path.forEach(([x, y], i) => { const yy = y + HUD + (oy || 0); const xx = x + (ox || 0); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }); };
    // cast shadow
    ctx.globalAlpha = 0.45; ctx.strokeStyle = '#000'; ctx.lineWidth = 38; tr(8, 12); ctx.stroke();
    // dark channel base
    ctx.globalAlpha = 0.55; ctx.strokeStyle = '#05040a'; ctx.lineWidth = 30; tr(0, 0); ctx.stroke();
    // tinted glass
    ctx.globalAlpha = 0.42; ctx.strokeStyle = col; ctx.lineWidth = 26; tr(0, 0); ctx.stroke();
    ctx.globalAlpha = 0.22; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 12; tr(-3, -2); ctx.stroke();
    ctx.globalAlpha = 0.35; ctx.strokeStyle = col; ctx.lineWidth = 3; tr(0, 0); ctx.stroke();
    // twin chrome rails
    ctx.globalAlpha = 1;
    for (const off of [-12, 12]) {
      ctx.strokeStyle = '#0a0b0d'; ctx.lineWidth = 6.4; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#7c848d'; ctx.lineWidth = 4.6; tr(off, 0); ctx.stroke();
      ctx.strokeStyle = '#f7fafc'; ctx.lineWidth = 1.6; tr(off - 1.2, -1.2); ctx.stroke();
      ctx.strokeStyle = hexA(col, 0.55); ctx.lineWidth = 1; tr(off + 1.4, 1.4); ctx.stroke();
    }
    // entrance gate at the bottom of the ramp
    const [ex, ey] = path[path.length - 1];
    ctx.save(); ctx.translate(ex, ey + HUD);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(-17, 1, 34, 7);
    ctx.fillStyle = v5MetalGrad(ctx, 0, -4, 0, 4, V5_CHROME); v5RR(ctx, -17, -4, 34, 7, 3); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.restore();
  };
  ramp(RAMP_L, LIME); ramp(RAMP_R, PINK);
};

// ---- dynamic: ball save insert (kept between the flippers, clear of Overdrive)
drawBallSaveLamp = function () {
  if (!(G.mode === 'play' || G.mode === 'paused') || G.acid || G.ballSave <= 0) return;
  const warn = G.ballSave <= 3, t = G.time;
  const blink = warn ? (Math.sin(t * (G.ballSave < 1.5 ? 30 : 20)) > 0 ? 1 : 0.15) : 0.95;
  const x = 280, y = 936 + HUD, col = warn ? DANGER : LIME;
  ctx.save();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, x, y, warn ? 64 : 48, 0.5 * blink); ctx.restore();
  // bezel
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(ctx, x - 66, y - 15, 132, 32, 15); ctx.fill();
  ctx.fillStyle = v5MetalGrad(ctx, x, y - 18, x, y + 18, V5_CHROME); v5RR(ctx, x - 66, y - 17, 132, 32, 16); ctx.fill();
  ctx.globalAlpha = blink;
  const lg = ctx.createLinearGradient(0, y - 14, 0, y + 12);
  lg.addColorStop(0, warn ? '#ffd2cc' : '#f4ffb8'); lg.addColorStop(0.4, col); lg.addColorStop(1, warn ? '#8a1a10' : '#5f7a00');
  ctx.fillStyle = lg; v5RR(ctx, x - 62, y - 13, 124, 24, 12); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; v5RR(ctx, x - 56, y - 11, 112, 6, 3); ctx.fill();
  ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0a0c04';
  ctx.fillText(warn ? 'BALL SAVE ' + Math.ceil(G.ballSave) : 'BALL SAVE', x, y);
  ctx.restore();
};

// ---- dynamic: Overdrive meter on the lower centre apron, below the flippers
OD_BTN.x = 196; OD_BTN.y = 1046; OD_BTN.w = 168; OD_BTN.h = 30;
drawOverdriveMeter = function () {
  if (G.acid || !(G.mode === 'play' || G.mode === 'paused')) return;
  const r = OD_BTN, x = r.x, y = r.y + HUD, w = r.w, h = r.h;
  const ready = !OD.active && OD.meter >= 100;
  const frac = OD.active ? clamp(OD.t / OD.dur, 0, 1) : OD.meter / 100;
  const col = OD.active ? '#c77dff' : ready ? GOLD : LIME;
  ctx.save();
  if (ready || OD.active) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(col, x + w / 2, y + h / 2, 90, 0.35 + 0.2 * Math.abs(Math.sin(G.time * 6))); ctx.restore(); }
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; v5RR(ctx, x - 3, y - 1, w + 8, h + 7, 8); ctx.fill();
  ctx.fillStyle = v5MetalGrad(ctx, x, y - 4, x, y + h + 4, V5_CHROME); v5RR(ctx, x - 4, y - 4, w + 8, h + 8, 8); ctx.fill();
  ctx.fillStyle = '#07070a'; v5RR(ctx, x, y, w, h, 5); ctx.fill();
  // segmented fill
  ctx.save(); v5RR(ctx, x, y, w, h, 5); ctx.clip();
  const fg = ctx.createLinearGradient(x, y, x, y + h);
  fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.25, col); fg.addColorStop(1, OD.active ? '#5a1f8a' : ready ? '#9a6a00' : '#5f7a00');
  ctx.fillStyle = fg; ctx.globalAlpha = 0.92; ctx.fillRect(x + 2, y + 2, (w - 4) * frac, h - 4);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (let k = 1; k < 10; k++) ctx.fillRect(x + (w * k) / 10 - 1, y, 2, h);
  ctx.restore();
  ctx.strokeStyle = ready ? GOLD : OD.active ? '#e2c2ff' : 'rgba(204,255,0,0.6)'; ctx.lineWidth = 1.4; v5RR(ctx, x, y, w, h, 5); ctx.stroke();
  ctx.font = '12px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = OD.active ? 'OVERDRIVE ' + Math.ceil(OD.t) : ready ? 'OVERDRIVE READY' : 'OVERDRIVE ' + Math.floor(OD.meter) + '%';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(label, x + w / 2, y + h / 2 + 1);
  ctx.fillStyle = '#ffffff'; ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};

// ---- top HUD: arcade backbox bezel
const _drawHUDV4 = drawHUD;
drawHUD = function () {
  _drawHUDV4();
  const ci = hudPortrait();
  ctx.save();
  // brushed dark metal backbox frame around the whole HUD
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 0, 10, V5_GUNMETAL); ctx.fillRect(0, 0, LW, 8);
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 10, 0, V5_GUNMETAL); ctx.fillRect(0, 0, 8, HUD);
  ctx.fillStyle = v5MetalGrad(ctx, LW - 10, 0, LW, 0, V5_GUNMETAL); ctx.fillRect(LW - 8, 0, 8, HUD);
  [[6, 6], [LW - 6, 6], [6, HUD - 12], [LW - 6, HUD - 12]].forEach(([x, y]) => v5Bolt(ctx, x, y, 3.2));
  // portrait frame: chrome + glowing crew colour border
  const pc = CHARS[ci].color;
  ctx.strokeStyle = v5MetalGrad(ctx, 8, 8, 156, 156, V5_CHROME); ctx.lineWidth = 5; ctx.strokeRect(9, 9, 146, 146);
  ctx.strokeStyle = pc; ctx.lineWidth = 2.5;
  if (!headless) { ctx.shadowColor = pc; ctx.shadowBlur = 12; }
  ctx.strokeRect(13, 13, 138, 138); ctx.shadowBlur = 0;
  // DMD glass: dark bezel + diagonal reflection
  ctx.strokeStyle = v5MetalGrad(ctx, 160, 8, 160, 156, V5_CHROME); ctx.lineWidth = 4; ctx.strokeRect(162, 10, LW - 164 - 10, 144);
  ctx.save();
  ctx.beginPath(); ctx.rect(164, 12, LW - 176, 140); ctx.clip();
  ctx.globalAlpha = 0.07; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(200, 12); ctx.lineTo(270, 12); ctx.lineTo(200, 152); ctx.lineTo(150, 152); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(290, 12); ctx.lineTo(312, 12); ctx.lineTo(242, 152); ctx.lineTo(226, 152); ctx.closePath(); ctx.fill();
  ctx.restore();
  // neon rim accent along the bottom edge of the backbox
  const rim = ctx.createLinearGradient(0, 0, LW, 0); rim.addColorStop(0, LIME); rim.addColorStop(0.5, '#f4ffb0'); rim.addColorStop(1, PINK);
  ctx.fillStyle = rim; ctx.fillRect(0, HUD - 5, LW, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(0, HUD - 5, LW, 1);
  ctx.restore();
};

// ---- title screen: arcade backglass
function v5GlassPanel(x, y, w, h, r, accent) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; v5RR(ctx, x + 3, y + 5, w, h, r); ctx.fill();
  const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, 'rgba(16,10,28,0.82)'); g.addColorStop(1, 'rgba(5,3,10,0.88)');
  ctx.fillStyle = g; v5RR(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = accent || 'rgba(204,255,0,0.55)'; ctx.lineWidth = 1.6; v5RR(ctx, x, y, w, h, r); ctx.stroke();
  ctx.save(); v5RR(ctx, x, y, w, h, r); ctx.clip();
  const sh = ctx.createLinearGradient(x, y, x + w * 0.4, y + h); sh.addColorStop(0, 'rgba(255,255,255,0.08)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sh; ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.restore();
}
drawTitle = function () {
  ctx.save();
  if (IMG.backglass) ctx.drawImage(IMG.backglass, 0, HUD, LW, TH);
  else { ctx.fillStyle = '#050605'; ctx.fillRect(0, HUD, LW, TH); }
  // vignette so the logo and menu stay readable over the mural edges
  const vg = ctx.createRadialGradient(LW / 2, HUD + 420, 80, LW / 2, HUD + 520, 760);
  vg.addColorStop(0, 'rgba(4,2,10,0.30)'); vg.addColorStop(0.6, 'rgba(4,2,10,0.55)'); vg.addColorStop(1, 'rgba(2,1,6,0.86)');
  ctx.fillStyle = vg; ctx.fillRect(0, HUD, LW, TH);
  const t = G.time;
  // logo glow
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(LIME, LW / 2, HUD + 170, 300, 0.22 + 0.05 * Math.sin(t * 2)); ctx.restore();
  if (IMG.wordmark) { const w = 520, h = w * IMG.wordmark.height / IMG.wordmark.width; ctx.save(); ctx.translate(LW / 2, HUD + 168); ctx.rotate(-0.04 + Math.sin(t * 1.3) * 0.01); ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6; ctx.drawImage(IMG.wordmark, -w / 2, -h / 2, w, h); ctx.restore(); }
  ctx.restore();
  drawTitleV3();
  // cabinet side rails framing the backglass
  ctx.save();
  ctx.fillStyle = v5MetalGrad(ctx, 0, 0, 12, 0, V5_GUNMETAL); ctx.fillRect(0, HUD, 10, TH);
  ctx.fillStyle = v5MetalGrad(ctx, LW - 12, 0, LW, 0, V5_GUNMETAL); ctx.fillRect(LW - 10, HUD, 10, TH);
  ctx.fillStyle = 'rgba(204,255,0,0.7)'; ctx.fillRect(4, HUD, 1.4, TH);
  ctx.fillStyle = 'rgba(255,63,216,0.7)'; ctx.fillRect(LW - 6, HUD, 1.4, TH);
  ctx.fillStyle = v5MetalGrad(ctx, 0, LH - 12, 0, LH, V5_CHROME); ctx.fillRect(0, LH - 10, LW, 10);
  ctx.restore();
};
drawTitleV3 = function () {
  ctx.save();
  v5GlassPanel(26, CREW_Y - 30, LW - 52, 184, 12, 'rgba(204,255,0,0.45)');
  drawCrewSelector();
  drawPlayBtn();
  drawSmallBtn(TITLE_HS_BTN, 'HIGH SCORES', true);
  drawSmallBtn(TITLE_RULES_BTN, 'HOW TO PLAY', false);
  v5GlassPanel(30, HUD + 610, LW - 60, 146, 10, 'rgba(255,197,49,0.55)');
  drawDailyPanel(HUD + 632, false);
  // crew lineup on a lit stage strip
  const sg = ctx.createLinearGradient(0, HUD + 770, 0, HUD + 940); sg.addColorStop(0, 'rgba(4,2,10,0)'); sg.addColorStop(0.4, 'rgba(4,2,10,0.55)'); sg.addColorStop(1, 'rgba(4,2,10,0.2)');
  ctx.fillStyle = sg; ctx.fillRect(10, HUD + 770, LW - 20, 180);
  for (let k = 0; k < 5; k++) {
    const img = IMG['cut' + k]; if (!img) continue;
    const on = k === CREW.sel;
    if (on) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glowAt(CHARS[k].color, 10 + k * 116 + 73, HUD + 850 + (k % 2) * 12, 90, 0.45); ctx.restore(); }
    ctx.save(); ctx.globalAlpha = on ? 1 : 0.62; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4; ctx.drawImage(img, 10 + k * 116, HUD + 778 + (k % 2) * 12, 146, 146); ctx.restore();
  }
  if (CHAL.on) drawPill('CHALLENGE FROM ' + challengeBy() + ' · BEAT ' + fmt(CHAL.score), LW / 2, HUD + 436, PINK, 520);
  ctx.restore();
};
drawPlayBtn = function () {
  const r = PLAY_BTN, pulse = 0.55 + 0.45 * Math.sin(G.time * 3.2);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; v5RR(ctx, r.x + 3, r.y + 6, r.w, r.h, 10); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, '#f2ff9a'); g.addColorStop(0.45, LIME); g.addColorStop(1, '#6f9400');
  ctx.fillStyle = g; v5RR(ctx, r.x, r.y, r.w, r.h, 10); ctx.fill();
  ctx.strokeStyle = '#f7ffd0'; ctx.lineWidth = 3;
  if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 18 + pulse * 16; }
  v5RR(ctx, r.x, r.y, r.w, r.h, 10); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; v5RR(ctx, r.x + 8, r.y + 5, r.w - 16, r.h * 0.32, 6); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0a0e02'; ctx.font = '38px ' + FONT;
  ctx.fillText('PLAY', r.x + r.w / 2, r.y + r.h / 2 + 2);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};
drawSmallBtn = function (r, label, primary) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; v5RR(ctx, r.x + 2, r.y + 4, r.w, r.h, 8); ctx.fill();
  const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); g.addColorStop(0, 'rgba(30,22,46,0.95)'); g.addColorStop(1, 'rgba(8,5,14,0.95)');
  ctx.fillStyle = g; v5RR(ctx, r.x, r.y, r.w, r.h, 8); ctx.fill();
  ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; if (!headless) { ctx.shadowColor = LIME; ctx.shadowBlur = 10; }
  v5RR(ctx, r.x, r.y, r.w, r.h, 8); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = LIME; fitFont(ctx, label, 22, r.w - 18); ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
};

// boot (after all feature blocks are initialised)
buildTable(); buildAcid(); installMiniFlipper();
HS = loadScores(); NET.pend = loadPending().length;
newGameState();
Audio.startSynth();
loadChallenge();
loadAssets().then(() => { resize(); G.mode = 'title'; G.modeT = 0; });
requestAnimationFrame(frame);
})();

