/* Hood Junkies Pinball — online high score config (LootLocker guest leaderboards).
 * gameKey is a CLIENT "dev_" Game API key: it is designed to ship in browser JS and can only
 * start guest sessions, set a guest's name, and read/submit scores. No server or admin keys live here.
 * Delete this file (or blank the values) to run offline-only with localStorage high scores. */
window.HJ_CONFIG = {
  lootlockerDomain: 'https://2a1g3m61.api.lootlocker.com/',
  gameKey: 'dev_8640221572d54e7b8ba6e420904014a1',
  gameVersion: '1.0',
  timeoutMs: 8000,
  boards: {
    alltime: { key: 'hj_alltime', id: 39772 },   // never resets
    weekly:  { key: 'hj_weekly',  id: 39773 },   // resets Mondays 00:00 UTC
    daily:   { key: 'hj_daily',   id: 39774 },   // resets daily 00:00 UTC
  },
};
