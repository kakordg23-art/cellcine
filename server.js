// CellCine - servidor de salas (Node puro, sem dependencias)
// Uso: node server.js  (porta 8787 ou PORT)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8787;
const rooms = new Map();

function room(code) {
  if (!rooms.has(code)) rooms.set(code, { url: '', playing: false, time: 0, updatedAt: Date.now(), chat: [], members: new Map(), signals: [] });
  return rooms.get(code);
}
function state(r) {
  const now = Date.now();
  for (const [n, t] of r.members) if (now - t > 20000) r.members.delete(n);
  const t = r.playing ? r.time + (now - r.updatedAt) / 1000 : r.time;
  return { url: r.url, playing: r.playing, time: t, chat: r.chat.slice(-50), members: [...r.members.keys()] };
}
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(body);
}

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/' || u.pathname === '/index.html') {
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'index.html')), 'text/html; charset=utf-8');
  }
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    let d = {};
    try { d = JSON.parse(body || '{}'); } catch (e) {}
    const code = String(d.room || '').toUpperCase().trim();
    if (!code) return send(res, 400, JSON.stringify({ erro: 'sem sala' }));
    const r = room(code);
    if (d.name) r.members.set(d.name, Date.now());
    if (u.pathname === '/state') return send(res, 200, JSON.stringify(state(r)));
    if (u.pathname === '/set') {
      r.url = d.url || ''; r.time = 0; r.playing = true; r.updatedAt = Date.now();
      r.chat.push({ name: d.name || '?', text: 'colocou um filme pra rodar' });
      return send(res, 200, JSON.stringify(state(r)));
    }
    if (u.pathname === '/control') {
      r.time = Number(d.time) || 0; r.playing = !!d.playing; r.updatedAt = Date.now();
      return send(res, 200, JSON.stringify(state(r)));
    }
    if (u.pathname === '/chat') {
      if (d.text) r.chat.push({ name: d.name || '?', text: String(d.text).slice(0, 300) });
      return send(res, 200, JSON.stringify(state(r)));
    }
    // Sinalizacao da voz (WebRTC): recados entre celulares da sala
    if (u.pathname === '/signal') {
      r.signals.push({ to: d.to, from: d.name, data: d.data, at: Date.now() });
      r.signals = r.signals.filter(s => Date.now() - s.at < 30000);
      return send(res, 200, '{}');
    }
    if (u.pathname === '/signals') {
      const mine = r.signals.filter(s => s.to === d.name);
      r.signals = r.signals.filter(s => s.to !== d.name);
      return send(res, 200, JSON.stringify(mine));
    }
    return send(res, 404, JSON.stringify({ erro: 'rota nao existe' }));
  });
}).listen(PORT, () => console.log('CellCine rodando na porta ' + PORT));
