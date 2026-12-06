/* Realm core: shared game rules, no rendering. Runs on the server (authoritative) and in the browser. */
(function (root) {
'use strict';
const Core = {
  SPEED: 4,        /* units per second */
  BOUND: 50,       /* half-size of the zone */
  TICK_MS: 100,    /* server tick */
  clamp(v) { return Math.max(-Core.BOUND, Math.min(Core.BOUND, v)); },
  num(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; },
  r2(v) { return Math.round(v * 100) / 100; },
  cleanName(s) { return String(s || '').replace(/[^\w ]/g, '').trim().slice(0, 16) || 'Wanderer'; },
  cleanChat(s) { return String(s || '').trim().slice(0, 120); },
  /* move player p (x, z) toward its target (tx, tz) for dt seconds */
  step(p, dt) {
    const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz), s = Core.SPEED * dt;
    if (d <= s) { p.x = p.tx; p.z = p.tz; } else { p.x += dx / d * s; p.z += dz / d * s; }
  }
};
if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof self !== 'undefined' ? self : this);
