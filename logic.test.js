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
