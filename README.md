# HOOD JUNKIES PINBALL 💊💉 — "In the trap, we trust."

A fan-made, junkie-trap-style browser pinball game built around **Hood Junkies** (@Hood_Junkies, hoodjunkies.world)
and **$JROK** ("Junkie Rock"), using Ogbe's five hand-drawn characters.

**Play:** open `index.html` in any modern browser (works from `file://`; no build, no server, no internet needed).

## Sound (SFX only — there is no song, no beat, no loop, no drone)
Every sound is a one-shot event, custom-synthesized in `js/sounds.js` (pure DSP, no audio files; ~120 buffers rendered in small idle slices at 32 kHz and
turned into AudioBuffers on first use; if a buffer isn't ready or `sounds.js` fails to load, the old oscillator voices play instead). Chain: one-shots →
(bonus stage only: live flanger + tape-wobble echo) → bus → compressor → brickwall-ish limiter → soft clipper (max 0.95) → master (M mutes). Rate limits, a voice cap
and per-hit pitch/velocity jitter keep it alive and clean; WebAudio is unlocked on the first touchend/click/key (iOS/Safari safe).
- **Main table:** `flipper` (gritty solenoid clack, L/R pitched), `bumper` (stove pop: saturated 808 + pot-lid tink), `sling` (chirp **record scratch** + snap),
  `wall` knock, `drop` (spray-can rattle + hiss), `punch` (time-clock ka-chunk + bell), `lane` (aerosol pssht + rim tick, pitched per lane), `rock` ($JROK crystal clink + sparkle),
  `ramp` (transform **scratch** + whoosh), `saucer` (butane torch igniter + fwoomp + sizzle + 808), `thump`, `launch` (spring twang + whack + 808 + vinyl chirp), `spring` (plunger tension ticks while pulling),
  `drain` (record/tape power-down + crackle + sub drop), `horn` (trap airhorn stab + scratch), `mode` (baby **scratch** + airhorn), `jackpot` (cash-register drawer, double bell, coin-stack clinks, brass stab, 808, baby scratch),
  `levelup` (rewind scratch + crystal arpeggio), `save` (rewind scratch + thump), `start` (needle drop + baby scratch + airhorn), `gameover` (long vinyl power-down + falling 808s), `ui` (clean click).
- **Acid bonus stage (stereo):** `a_in` (reverse-cymbal swell + vinyl warp + resonant shimmer + sub boom), `a_out` (comedown whoosh + tape stop + thump), `a_bumper` (bent-pitch FM bell + sub, shimmering ping-pong repeats),
  `a_sling` (warped liquid-filtered scratch + phaser + echo), `a_zap` (TB-303 style acid squelches on a phrygian scale), `a_rock` (swirling crystal arpeggios with tape wobble), `a_wall` (liquid bloop),
  `a_flip` (phaser thwip), `a_thump`, `a_saucer` (acid bass blurp), `a_jackpot` (FULLY LACED cascade + squelch riser + warped horn), `a_tick` (glowing countdown ticks, last 5 s).
  The live flanger/echo chain is created on entry and faded out, stopped and fully disconnected 4.6 s after exit (verified: 0 live nodes, silent output).
- Tests: `node tests/sfx_verify.js` (renders + inspects every buffer: NaN, clipping, DC, clicks, determinism, no loops/music code) and `node tests/audio.js [url]` (headless Chromium: init, every sound plays,
  events → samples, mute, silence between events = no music, limiter peak, rate limit, acid chain teardown, fallback, mobile unlock).

### iPhone sound fix
On iPhone/iPad the side Ring/Silent switch mutes Web Audio (iOS plays it in the "ambient" session), which is why the game could be silent on iOS mobile.
Fix (same approach as Beast PinBall): on unlock the game sets `navigator.audioSession.type = 'playback'` (iOS 16.4+), and on iOS it also plays a 0.1 s silent
`<audio>` clip (playsinline, unmuted) inside the first tap so older iOS moves the page to the media channel. The clip is one-shot, not a loop and not music.
Unlock runs synchronously on touchstart, touchend, pointerdown/up, mouse, click and keydown (capture phase, and inside the canvas touch handlers before
`preventDefault()`); a context left `suspended` or `interrupted` (call, Siri, background) is resumed on the next tap and on
visibilitychange/pageshow/focus. The core sounds (flipper, bumper, sling, launch, ui, start, rock, wall) are rendered immediately on the first gesture.
The on-screen SOUND / MUTED pill (top right of the HUD, tap to toggle) shows TAP FOR SOUND if audio is still locked. Test: `node tests/ios_audio.js [url]`.

## Controls
| Action | Keyboard | Touch |
|---|---|---|
| Left flipper | ← · Z · Left Shift | tap/hold left half |
| Right flipper | → · / · Right Shift | tap/hold right half |
| Launch | hold SPACE / ↓ / Enter, release (power meter) | hold right side while ball is in the shooter lane |
| Nudge | ↑ / N (up) · , (left) · . (right) — 2 warnings then TILT | tap upper-left / upper-right playfield sides |
| Pause | P / Esc | tap (when paused) |
| Mute | M | tap "SOUND" in the top-right of the display |
| High scores (from the main menu) | H opens the board · Esc / Backspace = BACK | tap the **HIGH SCORES** button · tap **BACK** |
| Initials | ← → change letter, SPACE/Enter confirm, type letters, Backspace | ◀ OK ▶ buttons |

## Rules (lore → game)
- **The Trap** (centre saucer): locks, mode starts and super jackpots. Always auto-ejects.
- **Stoves** (3 pop bumpers, character faces): every hit *cooks* +1 $JROK.
- **$JROK rocks** float on the playfield; grab them for +3 $JROK. Inlanes are **$JROK coin lanes** (+2).
- **Levels/Auras** (from the real Trap level-up system): 30 / 80 / 150 $JROK cooked this ball →
  L2 **CCFF00 Power** (2×, lime ball aura) → L3 **Rasta** (3×, rasta trail) → **Overdrive** (4× + **$JROK Storm** rock rain).
  Draining = "pulling out": level and aura reset (just like the real Trap).
- **H-O-O-D** top lanes (flippers rotate lit lanes; skill shot on launch) load **OG Pipes**: Gold 1.75×, then Diamond 2.5× (both = 4.375×, stacks on the level multiplier).
- **J-R-O-K** drop targets light the lock → lock at The Trap or a ramp; 2 locks = **JUNKIES ASSEMBLE** 3-ball multiball.
  Ramps/orbits score the **$JROK JACKPOT** (pot grows with every $JROK cooked); 3 jackpots light the **SUPER JACKPOT** at The Trap.
- **PUNCH IN** (3 standups) = clock in a shift → lights the next Junkie's mode at The Trap. 7 clock-ins = extra ball.
- **Modes** (one per character, timed, always time out cleanly):
  - PINK CAP — *Fire the Burners*: hit the stoves 20×
  - DAISY — *Null Gang: Ghost Run*: hit the moving ghost shot 4× ("show up and vanish")
  - CASH FIST — *Rich Fienz: Stack It*: 15 rocks/shots ("stack as a crew so the whole block eats")
  - FLATTOP — *Pack Runnerz: Every Angle*: hit all 5 shots ("every angle, all hustle")
  - LEAN — *Smoke It All*: 2-ball multiball, 2× scoring, 6 shots
  - All five → **KING OF THE JUNKIES** wizard: 3 balls, every shot 1,000,000 ("One crown.")
- End-of-ball bonus pays your cooked $JROK… minus the 2% **Furnace fee**.
- **Top-10 high scores** with initials, saved in `localStorage` (key `hoodjunkies_pinball_scores_v1`), plus a **global online list**
  (ALL TIME / WEEK / TODAY tabs) on LootLocker guest leaderboards, configured in `js/config.js` (client `dev_` key only; no server/admin keys).
  Offline/API failure → local list, pending submits are queued in `localStorage` (`hoodjunkies_pinball_pending_v1`) and retried. All fetches have an 8s timeout.
  Delete/blank `js/config.js` (or open with `?nonet`, or from `file://`) to run local-only. Tests: `tests/online.js` (mock API), `tests/real_roundtrip.js`.
- **X handles**: after the initials an optional handle step (a real `<input>`, so phone keyboards open; SAVE / SKIP, Enter / Esc).
  Leading @ stripped, validated to `^[A-Za-z0-9_]{1,15}$`, last one remembered (`hoodjunkies_pinball_xhandle_v1`) and prefilled.
  LootLocker's list endpoint returns empty `metadata`, so the handle rides in the guest player name as `ABC @handle` and is parsed back with the same regex;
  it is also kept in local scores and queued submits. Shown on every board; tapping/clicking opens `https://x.com/<handle>` (built only from a validated handle). No innerHTML.
- **Acid-trip bonus table ("THE TRAP GOT LACED")**: at `ACID.first` = 1,500,000 points (tuned with autoplay: reached in ~72% of games by the average bot,
  ~63% by the 0.8 bot) a calm single ball goes to a separate table (`TA`) for exactly 30 s, then returns held in The Trap with an 8 s ball save.
  Next trigger = max(2.5 × last threshold, score + last threshold). Draining on the trip respawns the ball (no ball lost). Main-table timers/state are frozen meanwhile.
  Real static collision geometry (walls, 2 face bumpers + afro-skull "third eye" bumper, slings, L-A-C-E-D standups, swirling $JROK rock sensors) with the same
  flippers + watchdog; all melting/breathing/kaleidoscope/feedback-trail visuals are render-only. Audio: its own psychedelic SFX palette (see **Sound** below), no music.
  Photosensitivity: no full-screen flashes during the trip (`flash()` is suppressed), smooth hue cycling; measured max frame-to-frame luminance change 0.017.
  Quality levels 2/1/0 (auto-drop when frames are slow; touch devices start at 1; `prefers-reduced-motion` → 0 and gentler motion).
  Tests: `tests/soak.js` (now includes two acid scenarios with many visits), `tests/acid_shots.js`, `tests/acid_tune.js`.

Character nicknames (PINK CAP, DAISY, CASH FIST, FLATTOP, LEAN) are placeholders — swap in real names in `CHARS` at the top of `js/game.js`.

## Reliability
Fixed 120 Hz physics × 10 substeps (≈2 px max travel per substep, no tunnelling), capsule/circle collision, flipper
surface-velocity transfer, speed clamp, one-way gates. Anti-stuck watchdog: a ball that stays in a tiny area ~3 s (or circles a
small zone ~10 s) gets kicked loose ("THE HOOD DON'T SLEEP"), then teleported to a safe spot if it happens again; NaN/out-of-bounds
balls are recovered; saucer and ramps are timed; the shooter lane auto-plunges after 9 s; multiball and modes always end cleanly.

## Tests
```
npm i playwright          # once (or set NODE_PATH to an existing install)
node tests/soak.js 1800   # 6 bot scenarios × 1800 simulated seconds, asserts no NaN/escape/stuck/soft-lock, game over + highscores
node tests/shots.js       # screenshots into shots/
node tests/perf.js        # real-time FPS check
```

## Files
`index.html` · `js/game.js` (game) · `js/font.js` (embedded Velum Stroke headline font from hoodjunkies.world) ·
`assets/characters/` (originals) · `assets/game/` (resized portraits, cut-outs, face caps, Hood Junkies logo sticker, $JROK rock, wordmark) ·
`research/LORE_NOTES.md` (sources) · `shots/` · `tests/`.

Fan game, not affiliated with Hood Junkies or Robinhood. Hood Junkies art by Glyf (@glyf82). Nothing here is financial advice.

## v2 Upgrades
1. **Dynamic lighting, ball trails & hit juice** — Glowing motion trail behind the ball, smooth-decaying lime & amber light flares off stove bumpers, slingshots and $JROK rocks, plus a micro hit-stop (18–25 ms) and subtle table shake on jackpots, ramps and mode completions (photosensitivity-safe, no >3 Hz full-screen flashing).
2. **Physical cabinet depth & materials** — Cast drop shadows under rails, ramps, plastics, slingshots and flippers; metallic specular reflections on the ball; brushed-metal sheen on guide rails; subtle rising heat shimmer over lit stove burners; automatic quality tiering on desktop/mobile.
3. **Tighter flipper control & mobile nudge/tilt** — Cradle damping so a held flipper can catch and aim the ball, sharper flipper-tip shot angles toward ramps, and gentle nudge (`↑` / `N` up, `,` left, `.` right on desktop; upper-side tap zones on mobile, clear of flippers, HUD and SOUND) with a 0.45 s cooldown, two tilt warnings, and a clean tilt that disables flippers until drain.
4. **Live Next-Rival HUD, `?beat=` challenge links & Share on X** — HUD pill tracking the next `@handle` (or initials) above you on the online all-time board (local fallback when offline) with pass callouts; strictly validated `?beat=<score>&by=<name>` challenge links with title/HUD pills, live beat callout and post-game outcome; one-tap **SHARE ON X** button on the post-game screen (never restarts the game).
5. **Character cut-ins & visible combo meter** — Comic sticker cut-in of the active Junkie (~1.8 s, clear of ball and flippers) on character mode starts, completions and 3×+ shot streaks, paired with a glowing combo multiplier and depleting timer bar.

- V2 tests: `node tests/v2.js [url]` (covers all 5 upgrades, strict challenge validation, desktop + mobile viewports, and a 600 s soak with nudges, tilts, cradle holds and acid trips).

## v3 Upgrades
1. **Playable Junkie crew with perks** — Pick one of the 5 Junkies on the title screen (tap a portrait, or Left/Right). The pick is saved in `localStorage` (`hoodjunkies_pinball_crew_v3`). Perks: PINK CAP +25% $JROK from rocks & stoves · DAISY +45% combo window · CASH FIST kickback lit every ball + 2 s longer ball save · FLATTOP acid trip 20% sooner · LEAN +35% Block Raid & spinner payouts. The ball trail takes the chosen Junkie's color.
2. **Spring plunger + Super Skill Shot** — Hold SPACE / ↓ to pull the spring (power gauge with a gold sweet-spot zone), release to launch; on touch, hold or drag down on the right side. A quick tap gives a medium launch. Multiball / ball-save serves still auto-plunge. The lit H-O-O-D lane right after a plunge = SKILL SHOT; THE TRAP within 6 s of a manual plunge = SUPER SKILL SHOT (1,500,000 + 15 $JROK).
3. **Left-outlane Kickback + $JROK Spinner** — Kickback is lit on ball 1 and re-lit by completing J-R-O-K; when lit it kicks a ball in the left outlane back up (KICKBACK SAVED). The $JROK spinner in the left orbit spins with ball speed, clicks once per spin, and pays points + $JROK. Both are sensor-only (no new collision geometry).
4. **Block Raid Hurry-Up** — After 6 shots in calm play (not in a mode, multiball, wizard or acid trip; 28 s cooldown) a 15 s Block Raid puts a jackpot that decays from 1,000,000 to 150,000 on one flashing shot, with siren pulses and a DMD countdown.
5. **X Score Card** — SAVE SCORE CARD on the post-game screen renders a 1200×675 PNG (branding, score, initials / @handle, chosen Junkie art, max combo, acid trips, modes done, $JROK, crew badges, URL) and downloads `hood-junkies-score.png` (mobile: share sheet with the file when supported), with an on-screen preview. SHARE ON X is unchanged.
6. **Animated DMD + ball-save warning** — Dot-matrix animations on the top display for jackpots, super jackpot, multiball, skill shots, kickback, Block Raid countdown, tilt warnings / TILT and acid trip entry. The BALL SAVE lamp pulses with a countdown and ticks during its last 3 seconds.
7. **How To Play + Daily Challenge** — HOW TO PLAY button on the title screen and pause overlay (or R) opens a rules sheet. Three daily goals rotate deterministically by UTC date; progress shows on title, pause and post-game screens, a banner pops when a goal is completed, and Crew Badges are kept in `localStorage` (`hoodjunkies_pinball_badges_v3`).
- New SFX (all one-shot, synthesized, no music): spin, pull, kickback, siren, raidcash, raidfail, dmd, badge, savetick, skillshot.
- V3 tests: `node tests/v3.js [url]`.

## v4 Upgrades — Full Arcade Visual Overhaul + Big Gameplay Expansion
1. **Clean title + PLAY** — Legacy title text no longer bleeds through the crew selector. A glowing PLAY button sits under the perk label; Space/Enter still start. HIGH SCORES, HOW TO PLAY and the Daily Challenge stay spaced.
2. **HUD portrait sync** — The top-left portrait follows the selected Junkie on the title screen and during play, switching only while a mode or cut-in is showing that character.
3. **Illuminated arrow inserts** — Recessed chevron inserts point into LEFT CORNER, THE FURNACE, THE TRAP, THE KITCHEN and RIGHT CORNER. They light lime/amber for modes, cyan/gold for locks and jackpots, red/amber for Block Raid, and purple/lime during Crew Overdrive.
4. **Cabinet materials** — Beveled acrylic ramps with brushed-chrome rails, stove light skirts and LED rings, chrome posts with rubber rings, glass sheen and side-rail depth. The ball-start banner is brief and sits at the top of the playfield.
5. **GI lightshow** — Ambient cabinet lighting sweeps on multiball, mode start, jackpot, super jackpot, Block Raid and Overdrive. Acid Trip still has no full-screen white flashes.
6. **Upper mini-flipper + Cross-Shot** — An upper-right mini-flipper follows the right flipper. Hitting the CROSS target on the upper left after a mini-flipper contact scores 250,000 + 8 $JROK.
7. **Crew Overdrive** — A meter charges from shots, combos, spinners, bumpers and cross-shots. At 100%, Shift, E, or tapping the meter starts 10 s of 2× scoring plus the chosen Junkie's boost.
8. **Camera micro-zoom** — Brief 1.035–1.05× punch on super skill shot, jackpot, super jackpot, Overdrive, cross-shot and acid entry, easing back in about 0.45 s.
- New SFX (one-shot, no music): odcharge, overdrive, odend, miniflip, crossshot.
- V4 tests: `node tests/v4.js [url]`.
