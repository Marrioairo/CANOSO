const test = require('node:test');
const assert = require('node:assert');
const L = require('./logic.js');

const TODAY = '2026-12-22'; // martes
let n = 0;
const uid = () => `id${++n}`;
const blank = () => ({ refs: [], teams: [], sessions: [] });
const refs = (k) => Array.from({ length: k }, (_, i) => ({ id: `r${i}`, name: `R${i}`, active: true, off: [] }));
const crew = (refs = [], scorer = null, at = null) => ({ at, refs, scorer });
const who = (s) => s.crews.flatMap(L.members);
const session = (id, date, start, count, extra) => ({ id, venue: id, date, league: '', start, dur: 60, need: 3, scorer: false, crews: [crew()],
  games: Array.from({ length: count }, (_, i) => ({ id: `${id}${i}`, home: `${id}h${i}`, away: `${id}a${i}`, at: null })), ...extra });
const pairs = (s) => s.games.map((g) => `${g.home}-${g.away}`);

test('20 equipos son 10 partidos seguidos de una hora', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `t${i}`);
  const r = L.makeGames(blank(), ids);
  assert.equal(r.pairs.length, 10);
  assert.equal(new Set(r.pairs.flatMap((g) => [g.home, g.away])).size, 20);
  const g = L.schedule({ start: '09:00', dur: 60, games: r.pairs });
  assert.equal(L.clock(g[0].start), '9:00 am');
  assert.equal(L.clock(g[9].end), '7:00 pm');
});
test('evita repetir rivales y con impares descansa quien más jugó', () => {
  const st = { ...blank(), sessions: [{ games: [{ home: 'a', away: 'b' }, { home: 'c', away: 'd' }] }] };
  for (let i = 0; i < 20; i++) assert.ok(!L.makeGames(st, ['a', 'b', 'c', 'd']).pairs.some((g) => ['ab', 'cd'].includes([g.home, g.away].sort().join(''))));
  assert.equal(L.makeGames({ ...blank(), sessions: [{ games: [{ home: 'a', away: 'x' }] }] }, ['a', 'b', 'c']).rest, 'a');
});
test('grupos de 3 por sede, sin repetir árbitro el mismo día', () => {
  const st = { ...blank(), refs: refs(9), sessions: [session('A', '2026-12-27', '09:00', 10), session('B', '2026-12-27', '09:00', 3), session('C', '2026-12-27', '16:00', 2)] };
  const out = L.assignRefs(st, '2026-12-21');
  assert.equal(new Set(out.sessions.flatMap(who)).size, 9);
  assert.deepEqual(who(st.sessions[0]), []);
});
test('si faltan árbitros avisa; respeta no disponibles, días libres y lo manual', () => {
  const st = { ...blank(), refs: refs(4), sessions: [session('A', '2026-12-27', '09:00', 1, { crews: [crew(['r3'])] })] };
  st.refs[0].active = false; st.refs[1].off = [0];
  const out = L.assignRefs(st, '2026-12-21');
  assert.deepEqual(who(out.sessions[0]), ['r3', 'r2']);
  assert.ok(L.warnings(out, '2026-12-21').some((w) => /falta 1 árbitro/.test(w.text)));
});
test('reparte los partidos de la semana', () => {
  const st = { ...blank(), refs: refs(6), sessions: [session('A', '2026-12-26', '09:00', 10), session('B', '2026-12-27', '09:00', 2)] };
  const out = L.assignRefs(st, '2026-12-21');
  assert.ok(!who(out.sessions[1]).some((r) => who(out.sessions[0]).includes(r)));
});
test('avisa de árbitro y equipo en dos sitios a la vez', () => {
  const a = session('A', '2026-12-27', '09:00', 2, { crews: [crew(['r0'])] }), b = session('B', '2026-12-27', '10:00', 1, { crews: [crew(['r0'])] });
  b.games[0].home = 'Ah1';
  const st = { refs: refs(1), teams: [{ id: 'Ah1', name: 'Toros' }], sessions: [a, b] };
  const w = L.warnings(st, '2026-12-21').map((x) => x.text).join('\n');
  assert.match(w, /R0 está en A y en B/); assert.match(w, /Toros tiene dos partidos/);
});
test('fechas y horas en español', () => {
  const d = (t) => L.parseDate(t, TODAY);
  assert.equal(d('Domingo'), '2026-12-27');
  assert.equal(d('domingo 27 de diciembre'), '2026-12-27');
  assert.equal(d('27/12/26'), '2026-12-27');
  assert.equal(d('Sábado, 3 de enero'), '2027-01-03');
  assert.equal(d('31/02'), null); assert.equal(d('Toros'), null);
  const t = (x) => L.parseTime(x);
  assert.equal(t('9'), 540); assert.equal(t('nueve y media de la mañana'), 570); assert.equal(t('4'), 960);
  assert.equal(t('4:30 p. m.'), 990); assert.equal(t('a las 12 pm'), 720); assert.equal(t('18:00'), 1080);
});
test('lee mensajes de WhatsApp con varias sedes', () => {
  const r = L.parseText(`[22/12/26, 9:41:02 a. m.] Mamá: *Sede: Polideportivo Norte*
Fecha: domingo 27 de diciembre
Liga: Libre
Árbitros: Juan, María y Pedro
9-10 Toros vs Leones
10-11 Halcones vs. Tigres
11-12 Osos contra Lobos
12-1 Rayos vs Truenos
1-2 Pumas vs Linces
22/12/2026, 9:45 - Mamá: Gimnasio Municipal
1. 4:00 pm Zorros vs Búhos
2. 4:45 pm Gatos vs Perros
Buen día a todos`, TODAY);
  assert.equal(r.sessions.length, 2);
  const [a, b] = r.sessions;
  assert.deepEqual([a.venue, a.date, a.league, a.start, a.dur, a.crews[0].refs], ['Polideportivo Norte', '2026-12-27', 'Libre', '09:00', 60, ['Juan', 'María', 'Pedro']]);
  assert.deepEqual(a.games.map((g) => g.at), [null, null, null, null, null]);
  assert.deepEqual([b.venue, b.date, b.start, b.dur], ['Gimnasio Municipal', '2026-12-27', '16:00', 45]);
  assert.deepEqual(pairs(b), ['Zorros-Búhos', 'Gatos-Perros']);
  assert.deepEqual(r.unknown, ['Buen día a todos']);
});
test('lee dictado de corrido', () => {
  const [s] = L.parseText('sede Norte fecha domingo inicio nueve de la mañana partido Toros contra Leones partido Halcones contra Tigres árbitros Juan coma Ana y Luis', TODAY).sessions;
  assert.deepEqual([s.venue, s.date, s.start, s.crews[0].refs], ['Norte', '2026-12-27', '09:00', ['Juan', 'Ana', 'Luis']]);
  assert.deepEqual(pairs(s), ['Toros-Leones', 'Halcones-Tigres']);
});
test('lista de equipos sin partidos: se emparejan', () => {
  const [s] = L.parseText('Sede: Sur\nEquipos:\n- Toros\n- Leones\n- Osos\n- Lobos\n- Pumas', TODAY).sessions;
  assert.deepEqual(pairs(s), ['Toros-Leones', 'Osos-Lobos']);
  assert.equal(s.rest, 'Pumas'); assert.ok(s.guessed);
});
test('respeta huecos entre partidos', () => {
  const [s] = L.parseText('Sede: Sur\n9-10 A vs B\n10-11 C vs D\n4-5 pm E vs F', TODAY).sessions;
  assert.deepEqual(L.schedule(s).map((g) => g.start), [540, 600, 960]);
});
test('importar dos veces no duplica, y lo compartido se vuelve a leer igual', () => {
  const text = 'Sede: Norte\nFecha: 27/12/2026\nLiga: Libre\nÁrbitros: Ana, Luis, Eva\n9:00 am Toros vs Leones\n10:00 am Osos vs Lobos';
  const one = L.applyImport(blank(), L.parseText(text, TODAY), uid);
  const two = L.applyImport(one, L.parseText(text.toUpperCase(), TODAY), uid);
  assert.deepEqual(two, one);
  assert.equal(one.teams.length, 4); assert.equal(one.refs.length, 3);
  assert.deepEqual(L.applyImport(one, L.parseText(L.sessionText(one, one.sessions[0]), TODAY), uid), one);
});
test('dos tripletas en 12 partidos: 9 a 3 y 3 a 9', () => {
  const st = { ...blank(), refs: refs(7), sessions: [session('A', '2026-12-27', '09:00', 12, { crews: [crew(), crew()] })] };
  const out = L.assignRefs(st, '2026-12-21');
  assert.deepEqual(L.crews(out.sessions[0]).map((c) => [L.hours(c), c.games, c.refs.length]), [['9:00 am a 3:00 pm', 6, 3], ['3:00 pm a 9:00 pm', 6, 3]]);
  assert.equal(new Set(who(out.sessions[0])).size, 6);
  assert.deepEqual(L.crews(session('B', '2026-12-27', '09:00', 12, { crews: [crew(), crew([], null, 840)] })).map((c) => c.games), [5, 7]);
});
test('4 personas: 3 en cancha y 1 que anota', () => {
  const st = { ...blank(), refs: refs(4), sessions: [session('A', '2026-12-27', '09:00', 5, { scorer: true })] };
  assert.equal(L.missing(st.sessions[0]), 4);
  const [s] = L.assignRefs(st, '2026-12-21').sessions;
  assert.equal(s.crews[0].refs.length, 3); assert.ok(s.crews[0].scorer);
  assert.equal(new Set(who(s)).size, 4); assert.equal(L.missing(s), 0);
});
test('en dos sedes el mismo día solo avisa si se cruzan las horas', () => {
  const a = session('A', '2026-12-27', '09:00', 12, { crews: [crew(['r0']), crew()] });
  const at = (start) => L.warnings({ refs: refs(1), teams: [], sessions: [a, session('B', '2026-12-27', start, 2, { crews: [crew(['r0'])] })] }, '2026-12-21').some((w) => /misma hora/.test(w.text) && /^R0/.test(w.text));
  assert.ok(at('10:00')); assert.ok(!at('16:00'));
});
test('lee tripletas con horario y quien anota, y vuelve a leer lo compartido', () => {
  const games = Array.from({ length: 12 }, (_, i) => `A${i} vs B${i}`).join('\n');
  const text = `Sede: Norte\nFecha: 27/12/2026\nInicio: 9\nTripleta 1 (9 a 3): Ana, Luis, Eva\nAnota: Sol\nTripleta 2 de 3 a 9: Juan, Pedro y Leo\n${games}`;
  const p = L.parseText(text, TODAY);
  assert.deepEqual(p.sessions[0].crews, [crew(['Ana', 'Luis', 'Eva'], 'Sol'), crew(['Juan', 'Pedro', 'Leo'])]);
  assert.deepEqual(p.unknown, []);
  const one = L.applyImport(blank(), p, uid);
  assert.equal(one.refs.length, 7); assert.equal(one.sessions[0].need, 3);
  const shared = L.sessionText(one, one.sessions[0]);
  assert.match(shared, /Árbitros 3:00 pm a 9:00 pm: Juan, Pedro, Leo/);
  assert.deepEqual(L.applyImport(one, L.parseText(shared, TODAY), uid), one);
  one.sessions[0].crews[1].at = 14 * 60; // cambio a una hora puesta a mano
  assert.equal(L.parseText(L.sessionText(one, one.sessions[0]), TODAY).sessions[0].crews[1].at, 840);
});

// Liga de n equipos; t1 es el mejor. Cada resultado: [local, visitante, puntos, puntos]
const league = (k, results = [], extra = {}) => ({ ...blank(), teams: Array.from({ length: k }, (_, i) => ({ id: `t${i + 1}`, name: `T${i + 1}`, league: 'Libre' })),
  leagues: [{ name: 'Libre', weeks: 10, cut: 8, best: 1, from: '', playoffs: null, ...extra }],
  sessions: [{ id: 's', venue: 'S', date: '2026-12-27', league: 'Libre', start: '09:00', dur: 60, need: 3, scorer: false, crews: [crew()],
    games: results.map(([h, a, hs, as, po], i) => ({ id: `g${i}`, home: h, away: a, at: null, hs, as, ...(po && { po }) })) }] });
const seeds = (k) => Array.from({ length: k }, (_, i) => `t${i + 1}`);

test('temporada de 16 semanas con 20 equipos sin repetir rival de más', () => {
  const st = blank(), ids = seeds(20), met = {};
  for (let w = 0; w < 16; w++) st.sessions.push({ games: L.makeGames(st, ids).pairs });
  for (const s of st.sessions) { assert.equal(s.games.length, 10); for (const g of s.games) { const k = [g.home, g.away].sort().join(); met[k] = (met[k] || 0) + 1; } }
  assert.ok(Math.max(...Object.values(met)) <= 2);
  assert.ok(Object.values(met).filter((x) => x > 1).length <= 16);
});
test('tabla: 2 por ganar, 1 por perder y desempate entre ellos', () => {
  const st = league(4, [['t1', 't2', 50, 60], ['t1', 't3', 90, 40], ['t2', 't4', 40, 41], ['t3', 't4', 50, 40], ['t1', 't4', null, null]]);
  const r = L.standings(st, 'Libre');
  assert.deepEqual(r.map((x) => x.pts), [3, 3, 3, 3]);
  const h2h = L.standings(league(4, [['t1', 't2', 50, 60], ['t1', 't3', 90, 40], ['t2', 't4', 40, 80]]), 'Libre');
  assert.deepEqual(h2h.slice(0, 2).map((x) => x.id), ['t2', 't1']); // t1 tiene más diferencia, pero perdió con t2
  assert.equal(L.weeksPlayed(st, 'Libre'), 1);
});
test('playoffs de 8: 1-8, 4-5, 2-7, 3-6 hasta el campeón', () => {
  const st = league(10, [['t1', 't8', 60, 50, 'qf0'], ['t4', 't5', 50, 60, 'qf1'], ['t2', 't7', 60, 50, 'qf2'], ['t6', 't3', 40, 50, 'qf3']], { playoffs: { cut: 8, best: 1, seeds: seeds(8) } });
  assert.deepEqual(L.pendingTies(st, 'Libre').map((t) => [t.key, t.a, t.b]), [['sf0', 't1', 't5'], ['sf1', 't2', 't3']]);
  st.sessions[0].games.push({ id: 'x', home: 't1', away: 't5', at: null, hs: 1, as: 2, po: 'sf0' }, { id: 'y', home: 't2', away: 't3', at: null, hs: 2, as: 1, po: 'sf1' }, { id: 'z', home: 't5', away: 't2', at: null, hs: 9, as: 3, po: 'f0' });
  assert.equal(L.bracket(st, 'Libre').champion, 't5');
  assert.match(L.bracketText(st, 'Libre'), /Campeón: T5/);
  assert.equal(L.standings(st, 'Libre')[0].pj, 0); // los playoffs no cuentan en la tabla
  st.sessions[0].games[0].as = 99; // se corrige un marcador: pasa t8 y la semifinal ya no vale
  assert.ok(L.warnings(st, '2026-12-21').some((w) => /ya no corresponde/.test(w.text)));
});
test('playoffs de 12: 1 a 4 descansan y del 5 al 12 juegan play-in', () => {
  const st = league(14, [], { playoffs: { cut: 12, best: 1, seeds: seeds(12) } });
  assert.deepEqual(L.pendingTies(st, 'Libre').map((t) => `${t.a}-${t.b}`), ['t8-t9', 't5-t12', 't7-t10', 't6-t11']);
  st.sessions[0].games.push({ id: 'x', home: 't8', away: 't9', at: null, hs: 1, as: 2, po: 'pi0' });
  const qf = L.bracket(st, 'Libre').rounds[1].ties[0];
  assert.deepEqual([qf.a, qf.b], ['t1', 't9']);
});
test('series al mejor de 3', () => {
  const po = { playoffs: { cut: 4, best: 3, seeds: seeds(4) } };
  assert.equal(L.bracket(league(4, [['t1', 't4', 60, 50, 'sf0']], po), 'Libre').rounds[0].ties[0].winner, null);
  assert.equal(L.bracket(league(4, [['t1', 't4', 60, 50, 'sf0'], ['t4', 't1', 60, 50, 'sf0'], ['t1', 't4', 60, 50, 'sf0']], po), 'Libre').rounds[0].ties[0].winner, 't1');
});
test('intercambia equipos y encuentros', () => {
  const st = league(6, [['t1', 't2'], ['t3', 't4']]), g = st.sessions[0].games;
  assert.equal(L.swapTeam(st, 'g0', 'away', 't3'), g[1]);
  assert.deepEqual(pairs(st.sessions[0]), ['t1-t3', 't2-t4']);
  assert.equal(L.swapTeam(st, 'g0', 'home', 't3'), true); assert.deepEqual(pairs(st.sessions[0])[0], 't3-t1');
  L.swapTeam(st, 'g0', 'home', 't6'); assert.equal(g[0].home, 't6');
  g[1].at = 900; L.swapGames(st, 'g0', 'g1');
  assert.deepEqual(st.sessions[0].games.map((x) => [x.id, x.at]), [['g1', null], ['g0', 900]]);
  st.sessions[0].games[0].hs = 5; st.sessions[0].games[0].as = 3;
  assert.equal(L.swapTeam(st, 'g1', 'home', 't5'), null); // ya jugado
});

test('FIBA: perder por default da 0 puntos y queda 20-0', () => {
  const st = league(4, [['t1', 't2'], ['t3', 't4', 60, 50]]), g = st.sessions[0].games[0];
  L.setDefault(g, 'away');
  const r = Object.fromEntries(L.standings(st, 'Libre').map((x) => [x.id, x]));
  assert.deepEqual([g.hs, g.as, r.t1.pts, r.t2.pts, r.t4.pts, r.t2.pc], [20, 0, 2, 0, 1, 20]);
  L.setDefault(g, ''); assert.ok(!L.played(g) && !('df' in g));
});
test('FIBA: al separar a uno, el resto se desempata otra vez entre ellos', () => {
  // t1, t2 y t3 se ganan en ciclo. Diferencias: t1 +8, t2 -4, t3 -4; entre t2 y t3 ganó t2,
  // aunque t3 anotó más puntos entre los tres.
  const st = league(3, [['t1', 't2', 60, 50], ['t2', 't3', 56, 50], ['t3', 't1', 72, 70]]);
  assert.deepEqual(L.standings(st, 'Libre').map((x) => x.id), ['t1', 't2', 't3']);
});

test('el ejemplo de agente.json funciona tal cual', () => {
  const { ejemplo } = require('./agente.json');
  const text = L.linkText(new URL(ejemplo.enlace).hash);
  assert.equal(text, ejemplo.texto.join('\n'));
  assert.equal(L.linkText(ejemplo.enlace.slice(ejemplo.enlace.indexOf('#'))), text);
  const r = L.parseText(text, TODAY), [s] = r.sessions;
  assert.deepEqual([s.venue, s.date, s.start, s.crews, r.unknown], ['Norte', '2026-12-27', '09:00', [crew(['Juan', 'María', 'Pedro'], 'Ana')], []]);
  assert.deepEqual(pairs(s), ['Toros-Leones', 'Osos-Lobos']);
  assert.equal(L.linkText('#otra'), null); assert.equal(L.linkText('#importar=100%+x'), '100% x');
});
test('marcadores por texto: se anotan en el partido que ya existía', () => {
  const head = 'Sede: Norte\nFecha: 2026-12-27\n';
  const one = L.applyImport(blank(), L.parseText(head + '9:00 am Toros vs Leones\n10:00 am Sub 18 vs Osos', TODAY), uid);
  assert.ok(one.teams.some((t) => t.name === 'Sub 18'));
  const two = L.applyImport(one, L.parseText(head + '9:00 am Leones 58 vs 65 Toros', TODAY), uid);
  assert.equal(two.sessions[0].games.length, 2);
  assert.deepEqual([two.sessions[0].games[0].hs, two.sessions[0].games[0].as], [65, 58]);
});

test('el mini servidor crea enlaces que Canoso lee completos', async () => {
  const { server, crearEnlace } = require('./servidor.js');
  const { prueba } = require('./conector.json');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const rpc = async (method, params) => (await (await post({ jsonrpc: '2.0', id: 1, method, params })).json()).result;
  try {
    assert.equal((await rpc('initialize', { protocolVersion: '2025-03-26' })).protocolVersion, '2025-03-26');
    assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    assert.equal((await post({}, { Origin: 'https://otra.example' })).status, 403);
    const [tool] = (await rpc('tools/list')).tools;
    const out = await rpc('tools/call', { name: tool.name, arguments: prueba });
    const link = out.content[0].text.split('\n')[0];
    const [s] = L.parseText(L.linkText(new URL(link).hash), TODAY).sessions;
    assert.deepEqual([s.venue, s.date, s.crews], ['Norte', '2026-12-27', [crew(['Juan', 'María', 'Pedro'], 'Ana')]]);
    assert.deepEqual(pairs(s), ['Toros-Leones', 'Osos-Lobos']);
    assert.ok((await rpc('tools/call', { name: tool.name, arguments: { sedes: [{ sede: 'X', fecha: 'domingo', partidos: [] }] } })).isError);
  } finally { server.closeAllConnections(); server.close(); }
  const two = crearEnlace({ sedes: [{ sede: 'Sur', fecha: '2026-12-27', grupos: [{ arbitros: ['A', 'B', 'C'], desde: '09:00', hasta: '10:00' }, { arbitros: ['D', 'E', 'F'], desde: '10:00', hasta: '11:00' }], partidos: [{ hora: '09:00', local: 'Toros', visitante: 'Leones', puntos_local: 65, puntos_visitante: 58 }, { hora: '10:00', local: 'Osos', visitante: 'Lobos' }] }] });
  const [s] = L.parseText(two.texto, TODAY).sessions;
  assert.equal(s.crews.length, 2);
  assert.deepEqual([s.games[0].hs, s.games[0].as], [65, 58]);
});
