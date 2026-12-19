# HOOD JUNKIES PINBALL 💊💉

Trap-style browser pinball built around Hood Junkies (@Hood_Junkies · hoodjunkies.world) and **$JROK** ("Junkie Rock").
Made for Ogbe (@_0gbe). **Play:** https://0gbe.github.io/hood-junkies-pinball/

- Five hand-drawn Junkies (by Ogbe) host one mode each: Fire the Burners, Null Gang: Ghost Run, Rich Fienz: Stack It, Pack Runnerz: Every Angle, Smoke It All. Finish all five for King of the Junkies.
- Cook $JROK on the stoves, rocks and coin lanes to level up through the Trap auras (CCFF00 Power → Rasta → Overdrive / $JROK Storm); H-O-O-D lanes load Gold and Diamond Pipes; J-R-O-K lights the lock for JUNKIES ASSEMBLE multiball and the $JROK jackpot.
- **HIGH SCORES button on the main menu** — tap or click it (or press H) to see the ALL TIME / WEEK / TODAY boards with clickable @handles, then BACK (or Esc / Backspace) to return to the menu without starting a game.
- Top-10 high scores with initials: a **global online list** with ALL TIME / WEEK / TODAY boards (LootLocker guest leaderboards; the week resets Mondays 00:00 UTC, the day at 00:00 UTC), plus a local list in your browser. If the network or API is down the game keeps working on the local list, queues your score and retries later. Online/offline is shown on the high score screen; use ← → (or tap a tab) to switch boards. Your 3-letter initials are the name shown online; no account needed. After your initials you can add your **X handle** (optional, skip anytime): it shows as @handle on every board and tapping it opens x.com/handle.
- **THE TRAP GOT LACED** — pass 1,500,000 points and the ball leaves for the acid-trip bonus table for 30 seconds: melting, breathing walls, kaleidoscope trails, the Junkies and the afro-skull floating and multiplying, swirling $JROK rocks to grab, L-A-C-E-D targets and its own psychedelic sound palette (reverse-cymbal warp-in, bent-pitch bells, TB-303 acid zaps, swirling crystal arpeggios, glowing countdown ticks). Draining there doesn't cost the ball; you come back through The Trap with a ball save. It comes back at higher scores (each next trip needs about 2.5x more). Smooth colour cycling only, no strobing; it drops visual quality automatically on slow devices and calms down with reduced-motion settings.

**Controls:** ← / Z left flipper · → / "/" right flipper · hold SPACE or ↓ to launch · P pause · M mute · H high scores (on the main menu; Esc / Backspace goes back). Touch: tap left/right half, hold the right side to launch.

Vanilla JS + canvas, no build step. Images are embedded as WebP data URIs in `js/assets-data.js`; the headline font (Velum Stroke, from hoodjunkies.world) is embedded in `js/font.js`. All sound is custom-synthesized sound effects only (`js/sounds.js`, no audio files, **no music or background loop**): record scratches, gritty flipper clacks, 808 stove bumpers, butane-torch sizzle, spray-can rattles, $JROK crystal clinks, cash-register jackpots, airhorns and a vinyl power-down on drain; the acid stage has its own stereo psychedelic palette. Mute with M.

Fan game, not affiliated with Hood Junkies or Robinhood. Hood Junkies brand art by Glyf (@glyf82). Not financial advice.

### iPhone sound fix
On iPhone/iPad the side Ring/Silent switch mutes Web Audio (iOS plays it in the "ambient" session), which is why the game could be silent on iOS mobile.
Fix (same approach as Beast PinBall): on unlock the game sets `navigator.audioSession.type = 'playback'` (iOS 16.4+), and on iOS it also plays a 0.1 s silent
`<audio>` clip (playsinline, unmuted) inside the first tap so older iOS moves the page to the media channel. The clip is one-shot, not a loop and not music.
Unlock runs synchronously on touchstart, touchend, pointerdown/up, mouse, click and keydown (capture phase, and inside the canvas touch handlers before
`preventDefault()`); a context left `suspended` or `interrupted` (call, Siri, background) is resumed on the next tap and on
visibilitychange/pageshow/focus. The core sounds (flipper, bumper, sling, launch, ui, start, rock, wall) are rendered immediately on the first gesture.
The on-screen SOUND / MUTED pill (top right of the HUD, tap to toggle) shows TAP FOR SOUND if audio is still locked. Test: `node tests/ios_audio.js [url]`.
