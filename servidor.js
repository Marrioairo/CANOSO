// Mini servidor MCP para el agente. Sin dependencias ni base de datos: recibe
// partidos, los comprueba con las reglas de Canoso y devuelve el enlace.
//   node servidor.js        (necesita logic.js en la misma carpeta)
const http = require('http');
const L = require('./logic.js');
const APP = 'https://marrioairo.github.io/CANOSO/';

const str = (description) => ({ type: 'string', description });
const TOOL = {
  name: 'crear_enlace_canoso',
  description: 'Crea un enlace que abre Canoso con sedes, partidos, árbitros o marcadores listos para revisar. No guarda nada: la usuaria toca “Guardar todo” en Canoso. No inventes datos; si falta la sede o la fecha, pregúntala.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object', required: ['sedes'],
    properties: { sedes: { type: 'array', minItems: 1, items: {
      type: 'object', required: ['sede', 'fecha', 'partidos'],
      properties: {
        sede: str('Nombre del lugar'), fecha: str('AAAA-MM-DD'), liga: str('Opcional'),
        grupos: { type: 'array', description: 'Opcional. Un grupo de árbitros por turno.', items: {
          type: 'object', required: ['arbitros'],
          properties: { arbitros: { type: 'array', items: { type: 'string' } }, anota: str('Quién anota, opcional'), desde: str('HH:MM, si hay varios turnos'), hasta: str('HH:MM, si hay varios turnos') } } },
        partidos: { type: 'array', minItems: 1, items: {
          type: 'object', required: ['hora', 'local', 'visitante'],
          properties: { hora: str('HH:MM en 24 horas'), local: str('Equipo'), visitante: str('Equipo'), puntos_local: { type: 'integer' }, puntos_visitante: { type: 'integer' } } } },
      } } } },
  },
};

function crearEnlace({ sedes } = {}) {
  if (!Array.isArray(sedes) || !sedes.length) throw Error('Falta la lista de sedes.');
  const clean = (v, what) => {
    const t = String(v ?? '').replace(/[~,\s]+/g, ' ').trim();
    if (!t) throw Error(`Falta ${what}.`);
    return t;
  };
  const hour = (v) => { if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(v)) throw Error(`Hora no válida: ${v}. Usa HH:MM en 24 horas.`); return v; };
  const lines = [];
  for (const s of sedes) {
    const day = new Date(`${s.fecha}T00:00:00Z`);
    if (!/^\d{4}-\d\d-\d\d$/.test(s.fecha) || isNaN(day) || day.toISOString().slice(0, 10) !== s.fecha) throw Error(`Fecha no válida: ${s.fecha}. Usa AAAA-MM-DD.`);
    if (!s.partidos?.length) throw Error('Falta la lista de partidos.');
    lines.push(`Sede: ${clean(s.sede, 'el nombre de la sede')}`, `Fecha: ${s.fecha}`);
    if (s.liga) lines.push(`Liga: ${clean(s.liga, 'la liga')}`);
    for (const g of s.grupos || []) {
      const turn = g.desde && g.hasta ? ` ${hour(g.desde)} a ${hour(g.hasta)}` : '';
      lines.push(`Árbitros${turn}: ${(g.arbitros || []).map((n) => clean(n, 'el nombre de un árbitro')).join(', ')}`);
      if (g.anota) lines.push(`Anota: ${clean(g.anota, 'quién anota')}`);
    }
    for (const p of s.partidos) {
      const pts = [p.puntos_local, p.puntos_visitante], done = pts.every((n) => Number.isInteger(n) && n >= 0 && n < 1000);
      if (!done && pts.some((n) => n != null)) throw Error('El marcador necesita los puntos de los dos equipos.');
      const [a, b] = [clean(p.local, 'un equipo'), clean(p.visitante, 'un equipo')];
      lines.push(`${hour(p.hora)} ${done ? `${a} ${pts[0]} vs ${pts[1]} ${b}` : `${a} vs ${b}`}`);
    }
  }
  // Se lee igual que lo hará la app, para no entregar un enlace que pierda datos.
  const texto = lines.join('\n'), read = L.parseText(texto, sedes[0].fecha);
  const games = (list, key) => list.reduce((n, s) => n + s[key].length, 0);
  if (read.unknown.length || read.sessions.length !== sedes.length || games(read.sessions, 'games') !== games(sedes, 'partidos')) {
    throw Error(`Canoso no entendió todo. Revisa los nombres${read.unknown.length ? `: ${read.unknown.join('; ')}` : '.'}`);
  }
  return { enlace: `${APP}#importar=${encodeURIComponent(lines.join('~')).replace(/%20/g, '+')}`, texto };
}

function answer({ method, params = {} }) {
  if (method === 'initialize') return { protocolVersion: ['2025-06-18', '2025-03-26'].includes(params.protocolVersion) ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'canoso', version: '1.0.0' } };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'tools/call' && params.name === TOOL.name) {
    try {
      const { enlace, texto } = crearEnlace(params.arguments);
      return { content: [{ type: 'text', text: `${enlace}\n\nPor si hay que pegarlo a mano:\n${texto}` }] };
    } catch (e) { return { isError: true, content: [{ type: 'text', text: e.message }] }; }
  }
  return null;
}

const server = http.createServer((req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(body && JSON.stringify(body)); };
  if (req.headers.origin) return send(403); // las páginas web no deben llamarlo
  if (req.url !== '/mcp') return send(404);
  if (req.method !== 'POST') return send(405);
  const parts = []; let size = 0;
  req.on('data', (d) => { size += d.length; if (size > 1e5) { send(413); req.destroy(); } else parts.push(d); });
  req.on('end', () => {
    let m;
    try { m = JSON.parse(Buffer.concat(parts).toString()); } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON no válido' } }); }
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.method !== 'string') return send(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Petición no válida' } });
    if (m.id == null) return send(202);
    const result = answer(m);
    send(200, { jsonrpc: '2.0', id: m.id, ...(result ? { result } : { error: { code: -32601, message: 'No existe' } }) });
  });
});

module.exports = { crearEnlace, server, TOOL };
// Solo escucha dentro de la máquina del agente.
if (require.main === module) server.listen(process.env.PORT || 8787, '127.0.0.1', () => console.log('Canoso listo en /mcp'));
