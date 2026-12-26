// CellCine - servidor de salas (Node puro, sem dependencias)
// Uso: node server.js  (porta 8787 ou PORT)
const http = require('http');
const https = require('https');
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
  if (u.pathname === '/proxy') {
    const id = u.searchParams.get('id') || '';
    if (!/^[\w-]+$/.test(id)) return send(res, 400, 'id invalido', 'text/plain');
    const headers = { 'User-Agent': 'Mozilla/5.0' };
    if (req.headers.range) headers.Range = req.headers.range;
    https.get('https://drive.usercontent.google.com/download?id=' + id + '&export=download&confirm=t', { headers }, (g) => {
      const h = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
      if (g.headers['content-length']) h['Content-Length'] = g.headers['content-length'];
      if (g.headers['content-range']) h['Content-Range'] = g.headers['content-range'];
      res.writeHead(g.statusCode === 206 ? 206 : 200, h);
      g.pipe(res);
    }).on('error', () => send(res, 502, 'erro drive', 'text/plain'));
    return;
  }
  if (u.pathname === '/stream') {
    // Pega a versao MP4 que o proprio Drive converte (funciona com MKV)
    const id = u.searchParams.get('id') || '';
    if (!/^[\w-]+$/.test(id)) return send(res, 400, 'id invalido', 'text/plain');
    https.get('https://drive.google.com/get_video_info?docid=' + id, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (g) => {
      let data = ''; g.on('data', c => data += c);
      g.on('end', () => {
        try {
          const info = new URLSearchParams(data);
          const map = info.get('fmt_stream_map') || '';
          const parts = map.split(',').map(x => { const i = x.indexOf('|'); return { itag: x.slice(0, i), url: x.slice(i + 1) }; });
          const pick = parts.find(x => x.itag === '22') || parts.find(x => x.itag === '18') || parts[0];
          if (!pick || !pick.url) return send(res, 404, 'sem stream', 'text/plain');
          res.writeHead(302, { Location: pick.url, 'Access-Control-Allow-Origin': '*' }); res.end();
        } catch (e) { send(res, 500, 'erro stream', 'text/plain'); }
      });
    }).on('error', () => send(res, 502, 'erro drive', 'text/plain'));
    return;
  }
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
