'use strict';
/* Realm server: serves the game files and runs the authoritative world over WebSocket (core.js).
   Stage 2: chunked procedural world. Players walk (server checks the terrain), monsters spawn and wander
   only around chunks that have a player nearby. */
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const Core = require('./core.js');

const PORT = process.env.PORT || 3000;
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/core.js': ['core.js', 'text/javascript; charset=utf-8']
};
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/health') { res.writeHead(200); return res.end('ok'); }
  const f = STATIC[u];
  if (!f) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, f[0]), (e, d) => {
    if (e) { res.writeHead(500); return res.end('Error'); }
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-cache' }); res.end(d);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 2048 });

const ACTIVE_RADIUS = 2;  /* chunks around each player where monsters are alive */
const VIEW = 110;         /* units: monsters further than this are not sent to a player */
const LIM = Core.WORLD / Core.CHUNK;
let nextId = 1, nextMon = 1;
const players = new Map(), monsters = new Map(), chunkMonsters = new Map();
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const broadcast = (o, except) => {
  const s = JSON.stringify(o);
  for (const p of players.values()) if (p.ws !== except && p.ws.readyState === 1) p.ws.send(s);
};
const pub = p => ({ id: p.id, name: p.name, x: Core.r2(p.x), z: Core.r2(p.z) });

wss.on('connection', ws => {
  let p = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'hello') {
      if (p) return;
      const sp = Core.spawnPoint();
      p = { id: nextId++, name: Core.cleanName(m.name), x: sp.x + (Math.random() - .5) * 6, z: sp.z + (Math.random() - .5) * 6, ws, lastChat: 0 };
      p.tx = p.x; p.tz = p.z;
      players.set(p.id, p);
      send(ws, { t: 'welcome', id: p.id, players: [...players.values()].map(pub) });
      broadcast(Object.assign({ t: 'join' }, pub(p)), ws);
      return;
    }
    if (!p) return;
    if (m.t === 'move') { p.tx = Core.clampWorld(Core.num(m.x)); p.tz = Core.clampWorld(Core.num(m.z)); }
    else if (m.t === 'chat') {
      const now = Date.now();
      if (now - p.lastChat < 1000) return;
      const text = Core.cleanChat(m.text);
      if (!text) return;
      p.lastChat = now;
      broadcast({ t: 'chat', name: p.name, text });
    }
  });
  ws.on('close', () => { if (p) { players.delete(p.id); broadcast({ t: 'leave', id: p.id }); } });
  ws.on('error', () => {});
});

/* spawn monsters in chunks near players, remove them when nobody is near */
function syncChunks() {
  const need = new Set();
  for (const p of players.values()) {
    const pcx = Math.floor(p.x / Core.CHUNK), pcz = Math.floor(p.z / Core.CHUNK);
    for (let dz = -ACTIVE_RADIUS; dz <= ACTIVE_RADIUS; dz++) for (let dx = -ACTIVE_RADIUS; dx <= ACTIVE_RADIUS; dx++) {
      const cx = pcx + dx, cz = pcz + dz;
      if (cx < -LIM || cx >= LIM || cz < -LIM || cz >= LIM) continue;
      need.add(cx + ',' + cz);
    }
  }
  for (const k of need) {
    if (chunkMonsters.has(k)) continue;
    const [cx, cz] = k.split(',').map(Number), arr = [];
    for (const s of Core.chunkFeatures(cx, cz).spawns) {
      const m = { id: nextMon++, type: s.type, lvl: s.lvl, hx: s.x, hz: s.z, x: s.x, z: s.z, tx: s.x, tz: s.z, next: 0 };
      arr.push(m); monsters.set(m.id, m);
    }
    chunkMonsters.set(k, arr);
  }
  for (const [k, arr] of chunkMonsters) if (!need.has(k)) { arr.forEach(m => monsters.delete(m.id)); chunkMonsters.delete(k); }
}
setInterval(syncChunks, 1000);

setInterval(() => {
  const dt = Core.TICK_MS / 1000, now = Date.now(), all = [];
  for (const p of players.values()) { Core.step(p, dt); all.push([p.id, Core.r2(p.x), Core.r2(p.z)]); }
  for (const m of monsters.values()) {
    if (now > m.next) {
      m.next = now + 2000 + Math.random() * 5000;
      if (Math.random() < .6) { const a = Math.random() * 6.283, d = Math.random() * 8; m.tx = m.hx + Math.cos(a) * d; m.tz = m.hz + Math.sin(a) * d; }
      else { m.tx = m.x; m.tz = m.z; }
    }
    Core.step(m, dt, Core.MONSTERS[m.type].speed * .6);
  }
  for (const p of players.values()) {
    const ms = [];
    for (const m of monsters.values()) if (Math.abs(m.x - p.x) < VIEW && Math.abs(m.z - p.z) < VIEW) ms.push([m.id, m.type, Core.r2(m.x), Core.r2(m.z), m.lvl]);
    send(p.ws, { t: 'snap', p: all, m: ms });
  }
}, Core.TICK_MS);

server.listen(PORT, () => console.log('Realm server listening on ' + PORT));
