const L = Logic;
const $ = (s) => document.querySelector(s);
// Se conservan estas claves de la primera versión para no perder datos ya guardados.
const STORE = 'basket-reef-v1';
const DRAFT = 'basket-reef-borrador';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const today = () => L.iso(new Date());
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Datos ----------
function clean(s) {
  if (!s || ![s.refs, s.teams, s.sessions].every(Array.isArray)) return null;
  const refs = new Set(s.refs.map((r) => r.id)), teams = new Set(s.teams.map((t) => t.id));
  const num = (v, min, max, def) => Number.isFinite(+v) ? Math.min(max, Math.max(min, Math.round(+v))) : def;
  const score = (v) => v === '' || v == null || !Number.isFinite(+v) ? null : num(v, 0, 300, 0);
  const pick = (v, list, def) => list.includes(+v) ? +v : def;
  return {
    leagues: (Array.isArray(s.leagues) ? s.leagues : []).map((l) => {
      const p = l.playoffs, cut = p && pick(p.cut, [4, 8, 12], 0);
      const ok = cut && Array.isArray(p.seeds) && p.seeds.length === cut && p.seeds.every((id) => teams.has(id));
      return { name: String(l.name || ''), weeks: num(l.weeks, 1, 52, 10), cut: pick(l.cut, [4, 8, 12], 8), best: pick(l.best, [1, 3], 1),
        from: /^\d{4}-\d\d-\d\d$/.test(l.from) ? l.from : '', playoffs: ok ? { cut, best: pick(p.best, [1, 3], 1), seeds: p.seeds } : null };
    }),
    refs: s.refs.map((r) => ({ id: String(r.id), name: String(r.name), active: r.active !== false, off: (Array.isArray(r.off) ? r.off : []).filter((d) => d >= 0 && d <= 6) })),
    teams: s.teams.map((t) => ({ id: String(t.id), name: String(t.name), league: String(t.league || '') })),
    sessions: s.sessions.filter((x) => /^\d{4}-\d\d-\d\d$/.test(x.date) && /^\d\d:\d\d$/.test(x.start)).map((x) => ({
      id: String(x.id), venue: String(x.venue), date: x.date, league: String(x.league || ''), start: x.start,
      dur: num(x.dur, 10, 240, 60), need: num(x.need, 1, 20, 3),
      scorer: !!x.scorer,
      // las copias antiguas tenían un solo grupo en "refs"
      crews: (Array.isArray(x.crews) && x.crews.length ? x.crews : [{ refs: x.refs }]).map((c) => ({
        at: c.at == null ? null : num(c.at, 0, 2879, 0), refs: (c.refs || []).filter((id) => refs.has(id)), scorer: refs.has(c.scorer) ? c.scorer : null })),
      games: (x.games || []).filter((g) => teams.has(g.home) && teams.has(g.away)).map((g) => ({ id: String(g.id), home: g.home, away: g.away, at: g.at == null ? null : num(g.at, 0, 2879, 0),
        hs: score(g.hs), as: score(g.as), ...(/^(pi|qf|sf|f)[0-3]$/.test(g.po) ? { po: g.po } : {}),
        ...((g.df === 'home' && g.hs === 0 && g.as === 20) || (g.df === 'away' && g.hs === 20 && g.as === 0) ? { df: g.df } : {}) })),
    })),
  };
}
function load() {
  try { return clean(JSON.parse(localStorage.getItem(STORE))); } catch { return null; }
}
let state = load() || clean({ refs: [], teams: [], sessions: [] });
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch { toast('No se pudo guardar en este dispositivo. Haz una copia de seguridad antes de cerrar.'); }
}

// ---------- Estado de la pantalla ----------
const ui = { tab: 'semana', open: null, part: 'partidos', sheet: null, seeds: null, mon: L.monday(today()), league: null, lpart: 'tabla', draft: '', parsed: null, linked: false };
try { ui.draft = localStorage.getItem(DRAFT) || ''; } catch { /* sin almacenamiento */ }
let rec = null, installEvent = null;
const teamName = (id) => (state.teams.find((t) => t.id === id) || {}).name;
const refName = (id) => (state.refs.find((r) => r.id === id) || {}).name;
const leagues = () => [...new Set(state.teams.map((t) => t.league))].sort((a, b) => a.localeCompare(b));
const current = () => state.sessions.find((s) => s.id === ui.open);
const findGame = (id) => { for (const s of state.sessions) { const g = s.games.find((x) => x.id === id); if (g) return { s, g }; } };
const leagueLabel = (l) => l || 'Sin liga';
const roundOf = (po) => ({ pi: 'Play-in', qf: 'Cuartos', sf: 'Semifinal', f: 'Final' })[po.slice(0, -1)];
const range = (s) => { const x = L.span(s); return `${L.clock(x.start)} a ${L.clock(x.end)}`; };
const dayName = (d) => L.DAYS[L.weekday(d)];
const shortDate = (d) => L.toDate(d).toLocaleDateString('es', { day: 'numeric', month: 'short' });

// Ajustes de una liga; se guardan la primera vez que se cambian.
const leagueInfo = (name) => {
  const n = state.teams.filter((t) => t.league === name).length;
  return L.leagueOf(state, name) || { name, weeks: 10, best: 1, from: '', playoffs: null, cut: n >= 16 ? 12 : n >= 8 ? 8 : 4 };
};
function editLeague(name) {
  let l = L.leagueOf(state, name);
  if (!l) state.leagues.push(l = leagueInfo(name));
  return l;
}

// ---------- Piezas ----------
const options = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
const initials = (name) => { const [a, b] = name.trim().split(/\s+/); return b && /^\d/.test(b) ? b : ((a || '?')[0] + (b ? b[0] : '')).toUpperCase(); };
const dot = (id) => id ? `<i class="dot">${esc(initials(refName(id)))}</i>` : '<i class="dot none"></i>';
const segment = (act, list, sel) => `<div class="segment">${list.map(([v, t]) => `<button data-act="${act}" data-v="${v}" id="${act}-${v}" aria-pressed="${v === sel}">${t}</button>`).join('')}</div>`;
const pills = (act, list, sel) => `<div class="pills">${list.map(([v, t]) => `<button data-act="${act}" data-v="${esc(v)}" aria-pressed="${v === sel}">${esc(t)}</button>`).join('')}</div>`;
const stepper = (key, label, value, min, max) => `<div class="setting"><span>${label}</span><div class="stepper"><button data-act="step" data-v="${key}|-1" id="${key}-less" ${value <= min ? 'disabled' : ''} aria-label="${label}: menos">−</button><output>${value}</output><button data-act="step" data-v="${key}|1" id="${key}-more" ${value >= max ? 'disabled' : ''} aria-label="${label}: más">+</button></div></div>`;
const toggle = (attrs, label, on) => `<label class="setting"><span>${label}</span><input type="checkbox" class="switch" ${attrs} ${on ? 'checked' : ''}></label>`;
const problems = (list) => list.length ? `<ul class="problems">${list.map((w) => `<li>${esc(w.text)}</li>`).join('')}</ul>` : '';

// Elegir quién juega: equipos de una liga, o cruces pendientes si ya está en playoffs.
function choices(o, date) {
  if (leagueInfo(o.league).playoffs) return { ties: true, list: L.pendingTies(state, o.league).map((t) => ({ id: t.key, name: `${teamName(t.a)} vs ${teamName(t.b)}`, note: t.round, tie: t })) };
  const busy = new Set(state.sessions.filter((x) => x.date === date).flatMap((x) => x.games.flatMap((g) => [g.home, g.away])));
  return { ties: false, list: state.teams.filter((t) => t.league === o.league).map((t) => ({ id: t.id, name: t.name, note: busy.has(t.id) ? 'ya juega ese día' : '', busy: busy.has(t.id) })) };
}
function chosen(o, date) {
  const c = choices(o, date);
  if (!o.picks) o.picks = new Set(c.list.filter((x) => !x.busy).map((x) => x.id));
  const list = c.list.filter((x) => o.picks.has(x.id));
  return { ...c, all: c.list, list, count: c.ties ? list.length : Math.floor(list.length / 2) };
}
function picker(o, date) {
  const c = chosen(o, date), all = leagues();
  return `${all.length > 1 ? pills('pickLeague', all.map((l) => [l, leagueLabel(l)]), o.league) : ''}
    ${c.all.length ? `<div class="between"><span>${c.ties ? 'Cruces de playoffs' : 'Toca los que juegan'}</span><button class="quiet" data-act="pickAll">${c.list.length === c.all.length ? 'Quitar todos' : 'Elegir todos'}</button></div>
    <div class="picks ${c.ties ? 'one' : ''}">${c.all.map((x) => `<button data-act="pick" data-v="${x.id}" id="pick-${x.id}" aria-pressed="${o.picks.has(x.id)}">${esc(x.name)}${x.note ? `<small>${x.note}</small>` : ''}</button>`).join('')}</div>` : '<p>No hay cruces listos. Faltan resultados de la ronda anterior.</p>'}`;
}
function build(o, date) {
  const c = chosen(o, date);
  if (c.ties) return { games: c.list.map(({ tie }) => ({ id: uid(), home: tie.a, away: tie.b, at: null, hs: null, as: null, po: tie.key })), rest: null };
  const r = L.makeGames(state, c.list.map((x) => x.id));
  return { games: r.pairs.map((p) => ({ id: uid(), ...p, at: null, hs: null, as: null })), rest: r.rest };
}

// La cancha: cada árbitro es una ficha; las vacías se tocan para llenarlas.
const SPOTS = { 1: [[50, 45]], 2: [[24, 58], [76, 24]], 3: [[20, 60], [80, 48], [36, 14]], 4: [[18, 62], [82, 62], [22, 16], [78, 16]] };
function court(s, c, i) {
  const n = Math.max(s.need, c.refs.length), spots = SPOTS[n];
  const token = (id, slot, x, y) => `<button class="token ${id ? '' : 'empty'}" style="left:${x}%;top:${y}%" data-act="slot" data-v="${i}|${slot}" id="slot-${i}-${slot}" aria-label="${id ? `Cambiar a ${esc(refName(id))}` : 'Elegir árbitro'}"><i>${id ? esc(initials(refName(id))) : '+'}</i><span>${id ? esc(refName(id)) : 'Elegir'}</span></button>`;
  const seats = Array.from({ length: n }, (_, k) => { const [x, y] = spots ? spots[k] : [14 + 24 * (k % 4), 12 + 24 * Math.floor(k / 4)]; return token(c.refs[k], k, x, y); }).join('');
  return `<div class="court" ${spots ? '' : `style="height:${90 + 72 * Math.ceil(n / 4)}px"`}>
    <svg viewBox="0 0 360 250" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke"><rect x="125" y="-4" width="110" height="112" fill="#2440b8"/><path d="M125 108a55 46 0 0 0 110 0M28-4v44a152 150 0 0 0 304 0v-44M0 246h360M125 246a55 46 0 0 1 110 0"/><path d="M155 14h50" stroke-width="4"/><circle cx="180" cy="26" r="9" stroke="#ff8a3d" stroke-width="4"/></g></svg>${seats}</div>
    ${s.scorer ? `<button class="desk ${c.scorer ? '' : 'empty'}" data-act="slot" data-v="${i}|mesa" id="slot-${i}-mesa"><i>${c.scorer ? esc(initials(refName(c.scorer))) : '+'}</i><span>${c.scorer ? esc(refName(c.scorer)) : 'Elegir quién anota'}</span><small>Mesa</small></button>` : ''}`;
}

// ---------- Inicio: siempre dice cuál es el siguiente paso ----------
function nextStep(week, errors) {
  const step = (text, label, act, v = '') => `<section class="next"><p>${text}</p><button class="go" data-act="${act}" data-v="${v}">${label}</button></section>`;
  if (!state.refs.length) return step('Empieza por tus árbitros. Con los nombres basta.', 'Agregar árbitros', 'sheet', 'addRefs');
  if (!week.length) return step(state.sessions.length ? 'Esta semana no tiene sedes todavía.' : 'Listo. Ahora arma tu primera sede.', 'Armar una sede', 'newSite');
  const bare = week.find((s) => !s.games.length);
  if (bare) return step(`${esc(bare.venue)} no tiene partidos.`, 'Agregar partidos', 'openGames', bare.id);
  const miss = week.reduce((n, s) => n + L.missing(s), 0);
  if (miss) {
    const left = L.inWeek(L.assignRefs(state, ui.mon), ui.mon).reduce((n, s) => n + L.missing(s), 0);
    const lack = miss === 1 ? 'Falta 1 lugar' : `Faltan ${miss} lugares`;
    return left < miss ? step(`${lack} por cubrir con árbitros.`, 'Asignar solos', 'assign') : step(`${lack} por cubrir y ya no hay árbitros libres esos días.`, 'Ver árbitros', 'tab', 'arbitros');
  }
  if (errors.length) return step(errors.length === 1 ? 'Hay 1 problema por revisar.' : `Hay ${errors.length} problemas por revisar.`, 'Revisar', 'review', errors[0].ids[0]);
  const late = week.filter((s) => s.date < today()).flatMap((s) => s.games.filter((g) => !L.played(g)).map(() => s));
  if (late.length) return step(late.length === 1 ? 'Falta 1 marcador por anotar.' : `Faltan ${late.length} marcadores por anotar.`, 'Anotar marcadores', 'open', late[0].id);
  return step('La semana está lista.', 'Compartir por WhatsApp', 'shareWeek');
}

const VIEWS = {
  semana() {
    const week = L.inWeek(state, ui.mon), now = L.monday(today());
    const title = ui.mon === now ? 'Esta semana' : ui.mon === L.addDays(now, 7) ? 'Próxima semana' : ui.mon === L.addDays(now, -7) ? 'Semana pasada' : `Semana del ${shortDate(ui.mon)}`;
    const errors = L.warnings(state, ui.mon, today()).filter((w) => w.type === 'error');
    const days = [...new Set(week.map((s) => s.date))].map((d) => `<section class="day"><div class="date"><b>${L.toDate(d).getDate()}</b>${dayName(d).slice(0, 3).toLowerCase()}</div><div>${week.filter((s) => s.date === d).map((s) => `<button class="site" data-act="open" data-v="${s.id}"><strong>${esc(s.venue)}</strong><span>${plural(s.games.length, 'partido', 'partidos')}, ${range(s)}</span>
      <span class="dots">${s.crews.map((c) => `<span>${Array.from({ length: Math.max(s.need, c.refs.length) }, (_, k) => dot(c.refs[k])).join('')}${s.scorer ? dot(c.scorer) : ''}</span>`).join('')}</span></button>`).join('')}</div></section>`).join('');
    return [
      `<div class="weekbar"><button data-act="week" data-v="-7" aria-label="Semana anterior">‹</button><h1>${title}<small>${shortDate(ui.mon)} al ${shortDate(L.addDays(ui.mon, 6))}</small></h1><button data-act="week" data-v="7" aria-label="Semana siguiente">›</button></div>`,
      nextStep(week, errors), problems(errors), days, installHint(),
    ];
  },

  sede() {
    const s = current(), g = L.schedule(s);
    const errors = L.warnings(state, L.monday(s.date), today()).filter((w) => w.type === 'error' && w.ids.includes(s.id));
    const top = [
      `<div class="top"><button data-act="back" aria-label="Volver">‹</button><div><h1>${esc(s.venue)}</h1><p>${dayName(s.date)} ${shortDate(s.date)}<br>${range(s)}</p></div><button data-act="share">Compartir</button></div>`,
      segment('part', [['partidos', 'Partidos'], ['arbitros', 'Árbitros'], ['datos', 'Datos']], ui.part), problems(errors),
    ];
    if (ui.part === 'partidos') return [...top,
      `<div class="games">${g.map((x) => `<button class="game" data-act="game" data-v="${x.id}" id="game-${x.id}"><time>${L.clock(x.start)}${x.po ? `<small>${roundOf(x.po)}</small>` : ''}${x.df ? '<small>Default</small>' : ''}</time><span class="teams">${[['home', 'hs', 'as'], ['away', 'as', 'hs']].map(([t, me, him]) => `<span class="${L.played(x) && x[me] > x[him] ? 'won' : ''}">${esc(teamName(x[t]))}<b>${x[me] ?? ''}</b></span>`).join('')}</span></button>`).join('')}</div>${g.length ? '<p class="hint">Toca un partido para anotar el marcador o cambiarlo.</p>' : '<p class="hint">Todavía no hay partidos en esta sede.</p>'}`,
      `<button class="${g.length ? '' : 'go'} wide" data-act="addGames">Agregar partidos</button>`];
    if (ui.part === 'arbitros') return [...top,
      L.crews(s).map((c, i) => `<section class="crew">${s.crews.length > 1 ? `<div class="between"><h2>${['Primer', 'Segundo', 'Tercer', 'Cuarto'][i]} grupo</h2>${i ? `<label class="inline">Entra <input type="time" id="crewAt-${i}" data-crew-at="${i}" value="${L.toHHMM(c.start)}"></label>` : `<span>${L.hours(c)}</span>`}</div>` : ''}${court(s, c, i)}</section>`).join(''),
      L.missing(s) ? '<button class="go wide" data-act="assignSite">Asignar solos</button>' : '',
      `<div class="settings">${stepper('groups', 'Grupos que se turnan', s.crews.length, 1, 4)}${stepper('need', 'Árbitros en cancha', s.need, 1, 12)}${toggle('id="useScorer"', 'Alguien más anota', s.scorer)}</div>`];
    const f = (k, label, attrs, v) => `<label>${label}<input id="s-${k}" data-s="${k}" value="${esc(v)}" ${attrs}></label>`;
    return [...top,
      `<div class="fields">${f('venue', 'Nombre de la sede', 'maxlength="60"', s.venue)}${f('date', 'Fecha', 'type="date"', s.date)}${f('start', 'Primer partido', 'type="time"', s.start)}</div>`,
      `<div class="settings">${stepper('dur', 'Minutos por partido', s.dur, 10, 240)}</div>`,
      '<button class="danger wide" data-act="dropSession">Eliminar esta sede</button>'];
  },

  arbitros() {
    const free = state.refs.filter((r) => r.active).length, load = L.refLoad(state, L.inWeek(state, ui.mon));
    return [
      `<div class="between"><h1>Árbitros</h1><button data-act="sheet" data-v="addRefs">Agregar</button></div>${state.refs.length ? `<p>${plural(free, 'disponible', 'disponibles')}: alcanza para ${plural(Math.floor(free / 3), 'tripleta', 'tripletas')} al día.</p>` : '<p>Escribe los nombres de una vez, o solo cuántos son.</p>'}`,
      `<div class="list">${state.refs.map((r) => `<div class="row"><button data-act="ref" data-v="${r.id}" id="ref-${r.id}"><i class="dot">${esc(initials(r.name))}</i><span><strong>${esc(r.name)}</strong><small>${load[r.id] ? plural(load[r.id], 'partido', 'partidos') + ' esta semana' : 'Sin partidos esta semana'}${r.off.length ? `. No puede: ${r.off.map((d) => L.DAYS[d].toLowerCase()).join(', ')}` : ''}</small></span></button><input type="checkbox" class="switch" data-active="${r.id}" id="a-${r.id}" ${r.active ? 'checked' : ''} aria-label="${esc(r.name)} disponible"></div>`).join('')}</div>`,
    ];
  },

  ligas() {
    const all = leagues();
    if (!all.includes(ui.league)) ui.league = all.length ? all[0] : null;
    if (!all.length) return ['<h1>Ligas</h1><p>Escribe el nombre de tu liga y sus equipos. La tabla y los playoffs se arman con los marcadores.</p><button class="go wide" data-act="sheet" data-v="addTeams">Agregar equipos</button>'];
    const l = ui.league, v = esc(l), info = leagueInfo(l), teams = state.teams.filter((t) => t.league === l), b = L.bracket(state, l), done = L.weeksPlayed(state, l);
    const top = [
      all.length > 1 ? `<h1>Ligas</h1>${pills('league', all.map((x) => [x, leagueLabel(x)]), l)}` : `<h1>${esc(leagueLabel(l))}</h1>`,
      `<div class="season"><span>${b ? (b.champion ? 'Temporada terminada' : 'En playoffs') : `${done} de ${info.weeks} semanas jugadas`}</span><div aria-hidden="true">${Array.from({ length: info.weeks }, (_, i) => `<i class="${b || i < done ? 'on' : ''}"></i>`).join('')}</div></div>`,
      segment('lpart', [['tabla', 'Tabla'], ['playoffs', 'Playoffs'], ['equipos', 'Equipos'], ['reglas', 'Reglas']], ui.lpart),
    ];
    return [...top, ...LEAGUE[ui.lpart]({ l, v, info, teams, b, done })];
  },

  importar() {
    const p = ui.parsed, talk = window.SpeechRecognition || window.webkitSpeechRecognition;
    let out = '';
    if (p) out = '<h2>Esto entendí</h2>' + p.sessions.map((s) => `<section class="read"><strong>${esc(s.venue)}</strong><span>${L.longDate(s.date)}${s.guessed ? ' (no venía la fecha)' : ''}${s.league ? `, liga ${esc(s.league)}` : ''}</span>
        ${L.crews(s).map((c) => `<span>Árbitros${s.crews.length > 1 ? ` ${L.hours(c)}` : ''}: ${esc(c.refs.join(', ') || 'por asignar')}${c.scorer ? `. Anota ${esc(c.scorer)}` : ''}</span>`).join('')}<ol>${L.schedule(s).map((g) => `<li><time>${L.clock(g.start)}</time> ${esc(g.home)} ${g.hs == null ? 'vs' : `<b>${g.hs} - ${g.as}</b>`} ${esc(g.away)}</li>`).join('')}</ol>${s.rest ? `<span>Queda sin partido: ${esc(s.rest)}</span>` : ''}</section>`).join('')
      + (!p.sessions.length && p.teams.length ? `<section class="read"><strong>Equipos</strong><span>${esc(p.teams.map((t) => t.name + (t.league ? ` (${t.league})` : '')).join(', '))}</span></section>` : '')
      + (!p.sessions.length && p.refs.length ? `<section class="read"><strong>Árbitros</strong><span>${esc(p.refs.join(', '))}</span></section>` : '')
      + (p.unknown.length ? `<section class="read unknown"><strong>Esto no lo entendí y no se guardará</strong>${p.unknown.map((x) => `<span>${esc(x)}</span>`).join('')}</section>` : '')
      + (p.sessions.length || p.refs.length || p.teams.length ? '<button class="go wide" data-act="apply">Guardar todo</button>' : '');
    return [
      '<h1>Dictar o pegar</h1>',
      talk ? `<button class="mic ${rec ? 'live' : ''}" data-act="mic" id="mic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>${rec ? 'Te escucho. Toca para parar' : 'Tocar y hablar'}</button>` : '<p>Para dictar, toca el cuadro y usa el micrófono del teclado.</p>',
      '<textarea id="draft" aria-label="Texto con los partidos" placeholder="O pega aquí el mensaje de WhatsApp"></textarea>',
      '<div class="pair"><button data-act="wipe">Borrar</button><button class="go" data-act="read">Revisar</button></div>',
      `<div id="parsed">${ui.linked && p ? '<section class="read"><strong>Se abrió en el navegador</strong><span>Si usas Canoso desde su ícono, copia estos datos y pégalos ahí. Lo que guardes aquí puede no aparecer en la app.</span><button data-act="copyDraft">Copiar datos</button></section>' : ''}${out}</div>`,
      `<details><summary>Cómo dictarlo</summary><p>“Sede Norte, fecha domingo, inicio nueve de la mañana, partido Toros contra Leones, partido Osos contra Lobos”.</p><p>También entiende “tripleta 1 de 9 a 3” con los nombres, y “anota” con quien va en la mesa.</p><p>Según el teléfono, tu voz puede enviarse a Google o Apple para convertirla en texto.</p></details>
       <details><summary>Conectar con mi agente de Muse</summary><p>Copia las instrucciones y mándaselas una sola vez. Desde entonces, cuando le cuentes tus partidos te dará un enlace que los abre aquí.</p><p>Incluyen los nombres de tus árbitros, equipos y sedes, para que los escriba igual.</p><button data-act="prompt">Copiar instrucciones</button></details>
       <details><summary>Abrir un chat exportado</summary><p>En WhatsApp, exporta el chat sin archivos y elige aquí el .txt.</p><label class="file">Elegir archivo<input type="file" id="chat" accept=".txt,text/plain"></label></details>`,
    ];
  },

  mas() {
    return [
      '<h1>Más</h1>',
      '<h2>Copia de seguridad</h2><p>Todo se guarda solo en este teléfono. Guarda una copia cada semana.</p><div class="pair"><button class="go" data-act="backup">Guardar copia</button><label class="file">Recuperar copia<input type="file" id="restore" accept=".json,application/json"></label></div>',
      '<h2>WhatsApp y Muse</h2><p>Canoso lee los mensajes que pegues o dictes, y los enlaces que te mande tu agente de Muse.</p><button class="wide" data-act="tab" data-v="importar">Dictar o pegar partidos</button>',
      installHint(),
    ];
  },
};

const LEAGUE = {
  tabla({ l, v, info, b }) {
    const rows = L.standings(state, l), bye = info.cut === 12 ? 4 : 0, cut = b ? b.seeds.length : info.cut;
    return [`<table><thead><tr><th></th><th>Equipo</th><th><abbr title="Ganados">G</abbr></th><th><abbr title="Perdidos">P</abbr></th><th><abbr title="Diferencia de puntos">Dif</abbr></th><th>Pts</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${i < bye ? 'bye' : i < cut ? 'in' : ''}"><td>${i + 1}</td><td>${esc(teamName(r.id))}</td><td>${r.g}</td><td>${r.p}</td><td>${r.pf - r.pc}</td><td>${r.pts}</td></tr>`).join('')}</tbody></table>
      <p class="key">${bye ? '<span><i class="bye"></i>Pasa directo</span><span><i class="in"></i>Play-in</span>' : '<span><i class="in"></i>Clasifica a playoffs</span>'}</p>`,
      `<button class="wide" data-act="shareTable" data-v="${v}">Compartir tabla</button>`];
  },
  playoffs({ v, info, teams, b, done }) {
    if (b) {
      const num = Object.fromEntries(b.seeds.map((id, i) => [id, i + 1]));
      const tie = (t) => {
        const last = b.best === 1 && t.games.find(L.played), next = t.games.find((g) => !L.played(g)), open = next || t.games.at(-1);
        const side = (id, wins) => `<span class="${t.winner && t.winner === id ? 'won' : ''}"><small>${id ? num[id] : ''}</small>${id ? esc(teamName(id)) : 'Por definir'}<b>${last ? (last.home === id ? last.hs : last.as) : id && b.best > 1 ? wins : ''}</b></span>`;
        const note = !t.winner && t.a && t.b ? `<em>${next ? L.longDate(next.date) : 'Agrégalo al armar una sede'}</em>` : '';
        return open ? `<button class="tie" data-act="game" data-v="${open.id}">${side(t.a, t.wa)}${side(t.b, t.wb)}${note}</button>` : `<div class="tie">${side(t.a, t.wa)}${side(t.b, t.wb)}${note}</div>`;
      };
      return [b.champion ? `<div class="champion"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.500 5M17 6h3c0 3-1 5-3.500 5M12 14v4M8 20h8"/></svg>${esc(teamName(b.champion))}<small>es campeón</small></div>` : '',
        b.rounds.map((r) => `<h2>${r.name}</h2>${r.ties.map(tie).join('')}`).join(''),
        `<div class="pair"><button data-act="shareBracket" data-v="${v}">Compartir</button><button class="danger" data-act="stopPlayoffs" data-v="${v}">Deshacer playoffs</button></div>`];
    }
    if (ui.seeds) return [`<p>Revisa el orden. Sube a un equipo si tu reglamento desempata distinto.</p><div class="list">${ui.seeds.map((id, i) => `${i === info.cut ? '<p class="out">Quedan fuera</p>' : ''}<div class="row"><b>${i + 1}</b><span><strong>${esc(teamName(id))}</strong>${info.cut === 12 && i < 4 ? '<small>Pasa directo</small>' : ''}</span><button data-act="seedUp" data-v="${i}" id="seed-${i}" ${i ? '' : 'disabled'} aria-label="Subir a ${esc(teamName(id))}">↑</button></div>`).join('')}</div>`,
      `<div class="pair"><button data-act="cancelSeeds">Cancelar</button><button class="go" data-act="startPlayoffs" data-v="${v}">Empezar</button></div>`];
    const how = info.cut === 12 ? 'Los 4 primeros pasan directo a cuartos. Del 5 al 12 se juegan el pase en el play-in: 5-12, 6-11, 7-10 y 8-9.' : info.cut === 8 ? 'Clasifican los 8 mejores: 1-8, 2-7, 3-6 y 4-5.' : 'Clasifican los 4 mejores: 1-4 y 2-3.';
    return [`<p>${how}</p>${teams.length < info.cut ? `<p>Hacen falta ${info.cut} equipos y la liga tiene ${teams.length}. Puedes cambiarlo en Reglas.</p>` : `${done < info.weeks ? `<p>Van ${done} de ${info.weeks} semanas. Lo normal es prepararlos al terminar.</p>` : ''}<button class="${done >= info.weeks ? 'go' : ''} wide" data-act="prepare" data-v="${v}">Preparar playoffs</button>`}`];
  },
  equipos({ teams }) {
    return [`<div class="between"><p>${plural(teams.length, 'equipo', 'equipos')}</p><button data-act="sheet" data-v="addTeams">Agregar</button></div><div class="list">${teams.map((t) => `<div class="row"><button data-act="team" data-v="${t.id}" id="team-${t.id}"><span><strong>${esc(t.name)}</strong></span></button></div>`).join('')}</div>`];
  },
  reglas({ v, info, b }) {
    return [`<div class="settings">${stepper('weeks', 'Semanas de temporada', info.weeks, 1, 52)}</div>`,
      b ? '<p>Los playoffs ya empezaron, así que su formato no se puede cambiar.</p>' : `<h2>¿Cuántos clasifican?</h2>${pills('cut', [['4', '4'], ['8', '8'], ['12', '12 con play-in']], String(info.cut))}<h2>¿Cómo se gana un cruce?</h2>${pills('best', [['1', 'A un partido'], ['3', 'Al mejor de 3']], String(info.best))}`,
      '<h2>Puntos</h2><p>Reglas FIBA: 2 por ganar, 1 por perder y 0 por perder por default.</p>',
      `<button class="wide" data-act="newSeason" data-v="${v}">Empezar temporada nueva</button>`];
  },
};

// ---------- Hojas que suben desde abajo ----------
const close = '<button class="quiet" data-act="closeSheet">Cerrar</button>';
const heading = (t, extra = close) => `<div class="between"><h2 tabindex="-1" autofocus>${t}</h2>${extra}</div>`;
const SHEETS = {
  add: () => `${heading('¿Qué quieres hacer?')}<div class="menu">
    <button data-act="newSite"><strong>Armar una sede</strong><small>Lugar, hora, equipos y árbitros en 4 pasos</small></button>
    <button data-act="tab" data-v="importar"><strong>Dictar o pegar</strong><small>Desde un mensaje de WhatsApp o con tu voz</small></button>
    <button data-act="sheet" data-v="addTeams"><strong>Agregar equipos</strong></button><button data-act="sheet" data-v="addRefs"><strong>Agregar árbitros</strong></button></div>`,

  site(o) {
    const nav = (label) => `<div class="pair stick">${o.step > 1 ? '<button data-act="wizard" data-v="-1">Atrás</button>' : '<button data-act="closeSheet">Cancelar</button>'}<button class="go" data-act="wizard" data-v="1">${label}</button></div>`;
    const bar = `<div class="steps" aria-label="Paso ${o.step} de 4">${[1, 2, 3, 4].map((n) => `<i class="${n <= o.step ? 'on' : ''}"></i>`).join('')}</div>`;
    if (o.step === 1) {
      const known = [...new Set(state.sessions.map((s) => s.venue))].slice(-8);
      return `${bar}${heading('¿Dónde se juega?', '')}${known.length ? pills('venue', known.map((k) => [k, k]), o.venue) : ''}<label>${known.length ? 'O escribe otra sede' : 'Nombre de la sede'}<input id="w-venue" data-w="venue" maxlength="60" value="${esc(known.includes(o.venue) ? '' : o.venue)}"></label>${nav('Siguiente')}`;
    }
    if (o.step === 2) {
      const mon = L.monday(o.date);
      return `${bar}${heading('¿Cuándo?', '')}<div class="weekbar"><button data-act="wizWeek" data-v="-7" aria-label="Semana anterior">‹</button><span>${shortDate(mon)} al ${shortDate(L.addDays(mon, 6))}</span><button data-act="wizWeek" data-v="7" aria-label="Semana siguiente">›</button></div>
        <div class="daypick">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const d = L.addDays(mon, i); return `<button data-act="wizDay" data-v="${d}" aria-pressed="${d === o.date}" aria-label="${L.longDate(d)}"><small>${'LMXJVSD'[i]}</small>${L.toDate(d).getDate()}</button>`; }).join('')}</div>
        <label>Hora del primer partido<input type="time" id="w-start" data-w="start" value="${o.start}"></label>${nav('Siguiente')}`;
    }
    if (o.step === 3) {
      if (!state.teams.length) return `${bar}${heading('¿Quiénes juegan?', '')}<label>Liga<input id="w-newLeague" data-w="newLeague" maxlength="40" value="${esc(o.newLeague)}"></label><label>Equipos, separados por comas<textarea id="w-names" data-w="names">${esc(o.names)}</textarea></label>${nav('Siguiente')}`;
      const n = chosen(o, o.date).count, end = L.toMin(o.start) + n * 60;
      return `${bar}${heading('¿Quiénes juegan?', '')}${picker(o, o.date)}<p class="sum" role="status">${n ? `${plural(n, 'partido', 'partidos')}, de ${L.clock(L.toMin(o.start))} a ${L.clock(end)}` : 'Elige al menos 2 equipos'}</p>${nav('Siguiente')}`;
    }
    const n = chosen(o, o.date).count, half = Math.round(n / 2) * 60, a = L.toMin(o.start);
    return `${bar}${heading('¿Cuántos árbitros?', '')}<div class="menu"><button data-act="wizGroups" data-v="1" aria-pressed="${o.groups === 1}"><strong>Una tripleta</strong><small>Todo el día, de ${L.clock(a)} a ${L.clock(a + n * 60)}</small></button>
      ${n > 1 ? `<button data-act="wizGroups" data-v="2" aria-pressed="${o.groups === 2}"><strong>Dos tripletas</strong><small>${L.clock(a)} a ${L.clock(a + half)} y ${L.clock(a + half)} a ${L.clock(a + n * 60)}</small></button>` : ''}</div>${toggle('id="w-scorer"', 'Alguien más anota', o.scorer)}${nav('Crear sede')}`;
  },

  games(o) {
    const s = current(), n = chosen(o, s.date).count;
    return `${heading('Agregar partidos')}${state.teams.length ? `${picker(o, s.date)}<button class="go wide" data-act="buildGames" ${n ? '' : 'disabled'}>${n ? `Armar ${plural(n, 'partido', 'partidos')}` : 'Elige al menos 2 equipos'}</button>` : ''}
      <details ${state.teams.length ? '' : 'open'}><summary>Elegir un partido a mano</summary><form data-form="game"><label>Equipo<input name="home" maxlength="40" list="teamlist" required></label><label>Contra<input name="away" maxlength="40" list="teamlist" required></label><button class="wide">Agregar este partido</button></form><datalist id="teamlist">${state.teams.filter((t) => t.league === o.league).map((t) => `<option value="${esc(t.name)}">`).join('')}</datalist></details>`;
  },

  game(o) {
    const { s, g } = findGame(o.id), done = L.played(g), at = L.schedule(s).find((x) => x.id === g.id).start;
    const side = (t, k) => `<div class="score"><label><span>${esc(teamName(g[t]))}</span><input type="number" inputmode="numeric" min="0" max="300" id="sc-${k}" data-score="${k}" value="${g[k] ?? ''}" placeholder="0"></label><div>${[1, 2, 3].map((n) => `<button data-act="point" data-v="${k}|${n}" id="pt-${k}-${n}" aria-label="${n} más para ${esc(teamName(g[t]))}">+${n}</button>`).join('')}<button data-act="point" data-v="${k}|-1" id="pt-${k}-0" aria-label="Quitar 1 a ${esc(teamName(g[t]))}">−1</button></div></div>`;
    const league = (state.teams.find((t) => t.id === g.home) || {}).league;
    const teams = state.teams.filter((t) => t.league === league || t.id === g.away).map((t) => [t.id, t.name]);
    const where = (x) => `${x.venue}, ${dayName(x.date).slice(0, 3).toLowerCase()} ${L.toDate(x.date).getDate()}`;
    const others = L.inWeek(state, L.monday(s.date)).flatMap((x) => L.schedule(x).filter((y) => y.id !== g.id && !L.played(y)).map((y) => [y.id, `${teamName(y.home)} vs ${teamName(y.away)} (${where(x)}, ${L.clock(y.start)})`]));
    const near = state.sessions.filter((x) => x !== s && x.date >= L.addDays(s.date, -7) && x.date <= L.addDays(s.date, 28)).sort((a, b) => a.date.localeCompare(b.date)).map((x) => [x.id, where(x)]);
    const sel = (label, attrs, list, v) => `<label>${label}<select ${attrs}>${options(list, v)}</select></label>`;
    const part = (id, label, html) => `<button class="fold" data-act="fold" data-v="${id}" id="fold-${id}" aria-expanded="${o.fold === id}">${label}</button>${o.fold === id ? `<div class="folded">${html}</div>` : ''}`;
    return `${heading(`${L.clock(at)}, ${esc(s.venue)}`, '<button class="go" data-act="closeSheet">Listo</button>')}<div class="scores">${side('home', 'hs')}${side('away', 'as')}</div>
      ${g.hs != null && g.hs === g.as ? '<p class="problems">En basket no hay empate. Así no cuenta en la tabla.</p>' : ''}
      ${done || g.po ? '' : part('teams', 'Cambiar equipos', `<p>Si eliges un equipo que ya juega esa semana, los dos cambian de lugar.</p>${sel('Equipo', 'id="side-home" data-side="home"', teams, g.home)}${sel('Contra', 'id="side-away" data-side="away"', teams, g.away)}`)}
      ${part('time', 'Cambiar hora o sede', `<label>Hora<input type="time" id="g-time" data-game="${g.id}" value="${L.toHHMM(at)}"></label>${!done && others.length ? sel('Intercambiar con otro partido', 'id="swapWith"', [['', 'Elegir…'], ...others], '') : ''}${!done && near.length ? sel('Mover a otra sede', 'id="moveTo"', [['', 'Elegir…'], ...near], '') : ''}`)}
      ${part('df', 'Alguien perdió por default', `${pills('df', [['', 'Nadie'], ['home', teamName(g.home)], ['away', teamName(g.away)]], g.df || '')}<p>Queda 20-0 y ese equipo no suma puntos.</p>`)}
      ${part('drop', 'Borrar', `${g.hs != null || g.as != null ? '<button class="wide" data-act="clearScore">Borrar solo el marcador</button>' : ''}<button class="danger wide" data-act="dropGame">Eliminar el partido</button>`)}`;
  },

  slot(o) {
    const s = current(), c = s.crews[o.crew], now = o.slot === 'mesa' ? c.scorer : c.refs[o.slot];
    const load = L.refLoad(state, L.inWeek(state, L.monday(s.date)));
    const list = state.refs.filter((r) => r.id !== now && !L.members(c).includes(r.id)).map((r) => ({ r, why: L.blocker(state, r, s, o.crew) })).sort((a, b) => !!a.why - !!b.why || load[a.r.id] - load[b.r.id]);
    return `${heading(now ? `Cambiar a ${esc(refName(now))}` : o.slot === 'mesa' ? '¿Quién anota?' : '¿Quién va?')}${now ? '<button class="danger wide" data-act="unseat">Quitar de esta sede</button>' : ''}
      ${list.length ? `<div class="list">${list.map(({ r, why }) => `<div class="row ${why ? 'off' : ''}"><button data-act="seat" data-v="${r.id}"><i class="dot">${esc(initials(r.name))}</i><span><strong>${esc(r.name)}</strong><small>${why ? esc(why[0].toUpperCase() + why.slice(1)) : load[r.id] ? `Libre. Lleva ${plural(load[r.id], 'partido', 'partidos')} esta semana` : 'Libre'}</small></span></button></div>`).join('')}</div>` : '<p>No hay más árbitros.</p>'}<button class="wide" data-act="sheet" data-v="addRefs">Agregar árbitros</button>`;
  },

  ref(o) {
    const r = state.refs.find((x) => x.id === o.id);
    return `${heading(esc(r.name), '<button class="go" data-act="closeSheet">Listo</button>')}<label>Nombre<input data-ref="${r.id}" id="r-name" maxlength="40" value="${esc(r.name)}"></label>
      <p>Toca los días que no puede</p><div class="daypick">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button data-act="offDay" data-v="${d}" id="off-${d}" aria-pressed="${r.off.includes(d)}" aria-label="${L.DAYS[d]}">${'DLMXJVS'[d]}</button>`).join('')}</div><button class="danger wide" data-act="dropRef">Eliminar árbitro</button>`;
  },
  team(o) {
    const t = state.teams.find((x) => x.id === o.id);
    return `${heading(esc(t.name), '<button class="go" data-act="closeSheet">Listo</button>')}<label>Nombre<input data-team="${t.id}" id="t-name" maxlength="40" value="${esc(t.name)}"></label><button class="danger wide" data-act="dropTeam">Eliminar equipo</button>`;
  },
  addRefs: () => `${heading('Agregar árbitros')}<form data-form="refs"><label>Nombres, separados por comas<textarea name="names" required placeholder="Juan, María, Pedro"></textarea></label><button class="go wide">Agregar</button></form>
    <details><summary>Solo sé cuántos son</summary><form data-form="count"><label>Cantidad<input name="n" type="number" min="1" max="100" inputmode="numeric" required></label><button class="wide">Agregar sin nombres</button></form></details>`,
  addTeams: () => `${heading('Agregar equipos')}<form data-form="teams"><label>Liga<input name="league" maxlength="40" list="leaguelist" value="${esc(ui.league ?? leagues()[0] ?? '')}"></label><datalist id="leaguelist">${leagues().map((x) => `<option value="${esc(x)}">`).join('')}</datalist><label>Equipos, separados por comas<textarea name="names" required placeholder="Toros, Leones, Halcones"></textarea></label><button class="go wide">Agregar</button></form>`,
};

function installHint() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone || !/^https?:$/.test(location.protocol)) return '';
  if (installEvent) return '<section class="install"><p>Pon Canoso en tu pantalla de inicio. Funciona sin internet.</p><button data-act="install">Instalar</button></section>';
  return /iphone|ipad/i.test(navigator.userAgent) ? '<section class="install"><p>Para instalar Canoso: en Safari toca Compartir y luego “Agregar a inicio”.</p></section>' : '';
}

// ---------- Dibujar ----------
let drawn = null, blocks = [], sheetHtml = null, sheetKey = null, guard = false;
const typing = (box) => box.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), textarea');
// soft: no toca el bloque donde se está escribiendo; se pone al día al salir del campo.
function render(soft) {
  soft = soft === true;
  if (ui.open && !current()) ui.open = null;
  if (ui.sheet && ui.sheet.type === 'game' && !findGame(ui.sheet.id)) ui.sheet = null;
  const name = ui.open ? 'sede' : ui.tab, where = [name, ui.open, name === 'sede' && ui.part, name === 'ligas' && ui.lpart].join();
  const html = VIEWS[name](), focus = document.activeElement && document.activeElement.id, view = $('#view');
  if (where !== drawn || view.children.length !== html.length) {
    view.innerHTML = html.map(() => '<div></div>').join('');
    if (where !== drawn) scrollTo(0, 0);
    blocks = []; drawn = where;
  }
  document.querySelectorAll('nav button').forEach((b) => b.dataset.v === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  html.forEach((h, i) => { if (blocks[i] !== h && !(soft && typing(view.children[i]))) { view.children[i].innerHTML = h; blocks[i] = h; } });
  if ($('#draft') && $('#draft').value !== ui.draft) $('#draft').value = ui.draft;

  const box = $('#sheet');
  if (!ui.sheet) { if (box.open) box.close(); sheetHtml = sheetKey = null; }
  else {
    const h = SHEETS[ui.sheet.type](ui.sheet), key = [ui.sheet.type, ui.sheet.step, ui.sheet.id].join();
    if (h !== sheetHtml && !(soft && key === sheetKey && typing(box))) { $('#sheet-body').innerHTML = h; sheetHtml = h; }
    if (!box.open) box.showModal();
    else if (key !== sheetKey) box.querySelector('h2').focus();
    if (key !== sheetKey) { box.scrollTop = 0; $('#toast').classList.remove('on'); }
    sheetKey = key;
  }
  (box.open ? box : document.body).append($('#toast')); // un aviso debajo de la hoja no se vería
  if (focus && (document.activeElement === document.body || document.activeElement === box)) document.getElementById(focus)?.focus({ preventScroll: true });

  // El botón "atrás" del teléfono cierra lo que esté abierto en vez de salir de la app.
  if (!guard && (ui.sheet || ui.open || ui.tab !== 'semana')) { history.pushState(null, ''); guard = true; }
}
addEventListener('popstate', () => {
  // Un enlace del agente también dispara popstate: no es "atrás", lo atiende openLink.
  if (L.linkText(location.hash) != null) { guard = true; return; }
  guard = false;
  if (ui.sheet) ui.sheet = null; else if (ui.open) ui.open = null; else if (ui.tab !== 'semana') ui.tab = 'semana'; else return history.back();
  render();
});
// Tras editar un campo se espera un instante para no perder el toque siguiente.
let later;
function commit(wait) { save(); clearTimeout(later); if (wait) later = setTimeout(render, 200, true); else render(); }

let toastTimer;
function toast(text) {
  $('#toast').textContent = text; $('#toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 4000);
}
async function copy(text, ok) {
  try { await navigator.clipboard.writeText(text); toast(ok); }
  catch { prompt('Copia este texto:', text); }
}
async function share(text) {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copy(text, 'Copiado. Pégalo en WhatsApp.');
}
function setDraft(text) {
  ui.draft = text;
  try { localStorage.setItem(DRAFT, text); } catch { /* se conserva en pantalla */ }
}
function read() {
  ui.parsed = L.parseText(ui.draft, today());
  render();
  if (!ui.draft.trim()) toast('Primero pega o dicta los partidos.');
  else $('#parsed').scrollIntoView({ block: 'start' });
}
function addTeam(name, league) {
  let t = state.teams.find((x) => L.same(x.name, name) && (!league || L.same(x.league, league)));
  if (!t) state.teams.push(t = { id: uid(), name, league });
  return t.id;
}
const splitNames = (s) => s.split(/[,;\n]/).map((x) => x.trim().slice(0, 40)).filter(Boolean);
function addTeams(league, names) {
  const l = leagues().find((x) => L.same(x, league)) ?? league.trim();
  splitNames(names).forEach((n) => { if (!state.teams.some((t) => L.same(t.name, n) && t.league === l)) state.teams.push({ id: uid(), name: n, league: l }); });
  return l;
}
const lack = (s) => { const n = L.missing(s); return n ? ` ${n === 1 ? 'Falta 1 árbitro' : `Faltan ${n} árbitros`}.` : ''; };

// Instrucciones para el agente, con los nombres que ya existen para que los escriba igual.
let agent = null;
fetch('agente.json').then((r) => r.json()).then((x) => { agent = x; }).catch(() => {});
function agentText() {
  const datos = { arbitros: state.refs.map((r) => r.name), equipos: Object.fromEntries(leagues().map((l) => [leagueLabel(l), state.teams.filter((t) => t.league === l).map((t) => t.name)])), sedes: [...new Set(state.sessions.map((x) => x.venue))] };
  return `Guarda estas instrucciones y úsalas cada vez que te hable de partidos, árbitros o ligas de basket:\n\n${JSON.stringify({ ...agent, mis_datos: datos }, null, 2)}`;
}

// ---------- Acciones ----------
const ACTIONS = {
  tab(v) { ui.tab = v; ui.open = ui.sheet = ui.seeds = null; if (rec) rec.stop(); render(); },
  week(v) { ui.mon = L.addDays(ui.mon, +v); render(); },
  open(v) { ui.open = v; ui.part = 'partidos'; render(); },
  review(v) { ACTIONS.open(v); if (/equipo|partido/i.test(L.warnings(state, ui.mon, today()).find((w) => w.type === 'error' && w.ids.includes(v)).text)) return; ui.part = 'arbitros'; render(); },
  back() { ui.mon = L.monday(current().date); ui.open = null; render(); },
  part(v) { ui.part = v; render(); },
  sheet(v) { ui.sheet = { type: v }; render(); },
  closeSheet() { ui.sheet = null; render(); },

  // Armar una sede
  newSite() {
    const now = L.monday(today()), sunday = L.addDays(ui.mon < now ? now : ui.mon, 6), last = state.sessions.at(-1);
    ui.sheet = { type: 'site', step: 1, venue: '', date: sunday, start: last ? last.start : '09:00', league: ui.league ?? leagues()[0] ?? '', newLeague: '', names: '', picks: null, groups: 0, scorer: !!(last && last.scorer) };
    render();
  },
  venue(v) { ui.sheet.venue = v; ACTIONS.wizard(1); },
  wizWeek(v) { ui.sheet.date = L.addDays(ui.sheet.date, +v); ui.sheet.picks = null; render(); },
  wizDay(v) { ui.sheet.date = v; ui.sheet.picks = null; render(); },
  wizGroups(v) { ui.sheet.groups = +v; render(); },
  wizard(v) {
    const o = ui.sheet;
    if (+v < 0) { o.step--; return render(); }
    if (o.step === 1 && !o.venue.trim()) return toast('Escribe el nombre de la sede.');
    if (o.step === 3) {
      if (!state.teams.length) {
        if (splitNames(o.names).length < 2) return toast('Escribe al menos 2 equipos.');
        o.league = addTeams(o.newLeague, o.names); o.picks = null; save();
      }
      const n = chosen(o, o.date).count;
      if (!n) return toast('Elige al menos 2 equipos.');
      if (!o.groups || n < 2) o.groups = n >= 8 ? 2 : 1;
    }
    if (o.step < 4) { o.step++; return render(); }
    const { games, rest } = build(o, o.date);
    const s = { id: uid(), venue: o.venue.trim(), date: o.date, league: o.league, start: o.start, dur: 60, need: 3, scorer: o.scorer, crews: Array.from({ length: o.groups }, () => ({ at: null, refs: [], scorer: null })), games };
    state.sessions.push(s); state = L.assignRefs(state, L.monday(s.date), s.id);
    ui.sheet = null; ui.tab = 'semana'; ui.open = s.id; ui.part = 'partidos'; ui.mon = L.monday(s.date); commit();
    toast(`Sede lista.${rest ? ` Descansa ${teamName(rest)}.` : ''}${lack(current())}`);
  },
  pickLeague(v) { ui.sheet.league = v; ui.sheet.picks = null; render(); },
  pick(v) { const p = ui.sheet.picks; if (p.has(v)) p.delete(v); else p.add(v); render(); },
  pickAll() {
    const o = ui.sheet, c = chosen(o, o.date || current().date);
    o.picks = new Set(c.list.length === c.all.length ? [] : c.all.map((x) => x.id)); render();
  },
  openGames(v) { ACTIONS.open(v); ACTIONS.addGames(); },
  addGames() { const s = current(); ui.sheet = { type: 'games', league: leagues().includes(s.league) ? s.league : leagues()[0] ?? '', picks: null }; render(); },
  buildGames() {
    const { games, rest } = build(ui.sheet, current().date);
    current().games.push(...games); ui.sheet = null; commit(); toast(`${games.length === 1 ? 'Partido agregado' : 'Partidos agregados'}.${rest ? ` Descansa ${teamName(rest)}.` : ''}`);
  },

  // Un partido
  game(v) { ui.sheet = { type: 'game', id: v, fold: null }; render(); },
  fold(v) { ui.sheet.fold = ui.sheet.fold === v ? null : v; render(); },
  point(v) {
    const [k, n] = v.split('|'), { g } = findGame(ui.sheet.id);
    delete g.df;
    g.hs ??= 0; g.as ??= 0; g[k] = Math.min(300, Math.max(0, g[k] + +n)); commit();
  },
  df(v) { L.setDefault(findGame(ui.sheet.id).g, v); commit(); },
  clearScore() { L.setDefault(findGame(ui.sheet.id).g, ''); commit(); },
  dropGame() {
    const { s, g } = findGame(ui.sheet.id);
    if (L.played(g) && !confirm('Este partido ya tiene marcador. ¿Eliminarlo? También saldrá de la tabla.')) return;
    s.games = s.games.filter((x) => x !== g); ui.sheet = null; commit(); toast('Partido eliminado.');
  },

  // Árbitros de una sede
  slot(v) { const [crew, slot] = v.split('|'); ui.sheet = { type: 'slot', crew: +crew, slot: slot === 'mesa' ? slot : +slot }; render(); },
  seat(v) {
    const { crew, slot } = ui.sheet, c = current().crews[crew];
    if (slot === 'mesa') c.scorer = v; else if (c.refs[slot]) c.refs[slot] = v; else c.refs.push(v);
    ui.sheet = null; commit();
  },
  unseat() {
    const { crew, slot } = ui.sheet, c = current().crews[crew];
    if (slot === 'mesa') c.scorer = null; else c.refs.splice(slot, 1);
    ui.sheet = null; commit();
  },
  assign() {
    state = L.assignRefs(state, ui.mon); commit();
    const miss = L.inWeek(state, ui.mon).reduce((n, s) => n + L.missing(s), 0);
    toast(miss ? `Asignados. ${miss === 1 ? 'Queda 1 lugar' : `Quedan ${miss} lugares`} sin cubrir.` : 'Todas las sedes tienen sus árbitros.');
  },
  assignSite() { const s = current(); state = L.assignRefs(state, L.monday(s.date), s.id); commit(); toast(lack(current()) ? `${lack(current()).trim()} No hay más libres ese día.` : 'Árbitros asignados.'); },
  step(v) {
    const [k, n] = v.split('|'), s = current();
    if (k === 'weeks') { const l = editLeague(ui.league); l.weeks = Math.min(52, Math.max(1, l.weeks + +n)); }
    else if (k === 'dur') s.dur = Math.min(240, Math.max(10, s.dur + n * 5));
    else if (k === 'need') s.need += +n;
    else {
      if (+n > 0) s.crews.push({ at: null, refs: [], scorer: null });
      else { if (L.members(s.crews.at(-1)).length && !confirm('Se quitarán los árbitros del último grupo. ¿Continuar?')) return; s.crews.pop(); }
      s.crews.forEach((c) => { c.at = null; });
    }
    commit();
  },
  dropSession() {
    if (!confirm(`¿Eliminar ${current().venue} con sus partidos?`)) return;
    state.sessions = state.sessions.filter((s) => s.id !== ui.open); ui.open = null; commit(); toast('Sede eliminada.');
  },
  shareWeek() { share(L.inWeek(state, ui.mon).map((s) => L.sessionText(state, s)).join('\n\n')); },
  share() { share(L.sessionText(state, current())); },

  // Árbitros y equipos
  ref(v) { ui.sheet = { type: 'ref', id: v }; render(); },
  offDay(v) { const r = state.refs.find((x) => x.id === ui.sheet.id), d = +v; r.off = r.off.includes(d) ? r.off.filter((x) => x !== d) : [...r.off, d]; commit(); },
  dropRef() {
    const v = ui.sheet.id;
    if (!confirm(`¿Eliminar a ${refName(v)}? También se quitará de sus sedes, incluidas las pasadas.`)) return;
    ui.sheet = null; state.refs = state.refs.filter((r) => r.id !== v);
    for (const s of state.sessions) for (const c of s.crews) { c.refs = c.refs.filter((x) => x !== v); if (c.scorer === v) c.scorer = null; }
    commit();
  },
  team(v) { ui.sheet = { type: 'team', id: v }; render(); },
  dropTeam() {
    const v = ui.sheet.id;
    if (state.leagues.some((l) => l.playoffs && l.playoffs.seeds.includes(v))) return toast('Ese equipo está en los playoffs. Primero deshazlos o empieza otra temporada.');
    const n = state.sessions.reduce((k, s) => k + s.games.filter((g) => [g.home, g.away].includes(v)).length, 0);
    if (!confirm(`¿Eliminar ${teamName(v)}?${n ? ` También se borrarán sus partidos (${n}).` : ''}`)) return;
    ui.sheet = null; state.teams = state.teams.filter((t) => t.id !== v);
    for (const s of state.sessions) s.games = s.games.filter((g) => g.home !== v && g.away !== v);
    commit();
  },

  // Ligas
  league(v) { ui.league = v; ui.seeds = null; render(); },
  lpart(v) { ui.lpart = v; ui.seeds = null; render(); },
  cut(v) { editLeague(ui.league).cut = +v; commit(); },
  best(v) { editLeague(ui.league).best = +v; commit(); },
  prepare(v) { ui.seeds = L.standings(state, v).map((r) => r.id); render(); },
  seedUp(v) { const i = +v; [ui.seeds[i - 1], ui.seeds[i]] = [ui.seeds[i], ui.seeds[i - 1]]; render(); },
  cancelSeeds() { ui.seeds = null; render(); },
  startPlayoffs(v) {
    const l = editLeague(v);
    l.playoffs = { cut: l.cut, best: l.best, seeds: ui.seeds.slice(0, l.cut) }; ui.seeds = null; commit();
    toast('Playoffs listos. Arma una sede y elige los cruces.');
  },
  stopPlayoffs(v) {
    const ids = new Set(L.leagueGames(state, v).filter((g) => g.po).map((g) => g.id));
    if (!confirm(`¿Deshacer los playoffs?${ids.size ? ` Se borrarán sus partidos (${ids.size}).` : ''} La tabla no cambia.`)) return;
    editLeague(v).playoffs = null;
    for (const s of state.sessions) s.games = s.games.filter((g) => !ids.has(g.id));
    commit();
  },
  newSeason(v) {
    if (!confirm('¿Empezar una temporada nueva? La tabla y los playoffs vuelven a cero. Los partidos anteriores siguen en su semana.')) return;
    const last = L.leagueGames(state, v).map((g) => g.date).sort().pop(), l = editLeague(v);
    l.from = last ? L.addDays(last, 1) : today(); l.playoffs = null; commit();
    toast(`La temporada nueva cuenta desde el ${L.longDate(l.from).toLowerCase()}.`);
  },
  shareTable(v) { share(L.tableText(state, v)); },
  shareBracket(v) { share(L.bracketText(state, v)); },

  // Dictar o pegar
  read,
  wipe() { setDraft(''); ui.parsed = null; ui.linked = false; render(); $('#draft').focus(); },
  apply() {
    const p = ui.parsed;
    state = L.applyImport(state, p, uid);
    if (p.sessions.length) { ui.mon = L.monday(p.sessions[0].date); ui.tab = 'semana'; } else ui.tab = p.teams.length ? 'ligas' : 'arbitros';
    setDraft(''); ui.parsed = null; ui.linked = false; commit(); toast('Guardado.');
  },
  prompt() { if (agent) copy(agentText(), 'Copiado. Pégalo en el chat de tu agente.'); else toast('No se pudieron cargar las instrucciones. Abre Canoso con internet.'); },
  copyDraft() { copy(ui.draft, 'Copiado. Abre Canoso desde su ícono y pégalo ahí.'); },
  mic() {
    if (rec) { rec.stop(); return; }
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = rec = new R();
    r.lang = navigator.language.startsWith('es') ? navigator.language : 'es-MX'; r.continuous = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
        const t = e.results[i][0].transcript.trim();
        if (t) setDraft(ui.draft + (ui.draft && !ui.draft.endsWith('\n') ? '\n' : '') + t);
      }
      ui.parsed = null; render();
    };
    r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Falta el permiso del micrófono.' : 'No se pudo dictar aquí. Usa el micrófono del teclado.'); };
    r.onend = () => { if (rec === r) rec = null; render(); };
    try { r.start(); } catch { rec = null; toast('No se pudo dictar aquí. Usa el micrófono del teclado.'); }
    render();
  },
  backup() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    a.download = `canoso-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  install() { installEvent.prompt(); installEvent = null; render(); },
};
document.addEventListener('click', (e) => {
  if (e.target === $('#sheet')) return ACTIONS.closeSheet(); // toque fuera de la hoja
  const b = e.target.closest('[data-act]');
  if (b) ACTIONS[b.dataset.act](b.dataset.v);
});
$('#sheet').addEventListener('close', () => { if (ui.sheet && !$('#sheet').open) { ui.sheet = null; render(); } });

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
  if (kind === 'game') {
    const home = v.home.trim(), away = v.away.trim(), league = ui.sheet.league;
    if (!home || !away) return;
    if (L.same(home, away)) return toast('Un equipo no puede jugar contra sí mismo.');
    current().games.push({ id: uid(), home: addTeam(home, league), away: addTeam(away, league), at: null, hs: null, as: null });
  } else if (kind === 'teams') {
    if (!splitNames(v.names).length) return;
    ui.league = addTeams(v.league, v.names);
  } else if (kind === 'refs') {
    splitNames(v.names).forEach((n) => { if (!state.refs.some((r) => L.same(r.name, n))) state.refs.push({ id: uid(), name: n, active: true, off: [] }); });
  } else {
    let k = 1;
    for (let i = 0; i < Math.min(100, +v.n); i++) {
      while (state.refs.some((r) => L.same(r.name, `Árbitro ${k}`))) k++;
      state.refs.push({ id: uid(), name: `Árbitro ${k}`, active: true, off: [] });
    }
  }
  ui.sheet = null; commit();
  toast({ game: 'Partido agregado.', teams: 'Equipos guardados.' }[kind] || 'Árbitros guardados.');
});

document.addEventListener('focusout', (e) => { if (e.target.matches('#view input, #sheet input')) { clearTimeout(later); later = setTimeout(render, 200, true); } });
document.addEventListener('input', (e) => {
  if (e.target.id === 'draft') setDraft(e.target.value);
  else if (e.target.dataset.w && (e.target.dataset.w !== 'start' || e.target.value)) ui.sheet[e.target.dataset.w] = e.target.value;
});
document.addEventListener('change', async (e) => {
  const t = e.target, d = t.dataset;
  if (d.s) {
    const s = current();
    if (t.value.trim()) s[d.s] = t.value.trim();
    t.value = s[d.s]; commit(true);
  } else if (d.crewAt) {
    const s = current(), c = s.crews[d.crewAt];
    c.at = t.value ? L.toMin(t.value) : null; // vacío: se reparte en partes iguales
    if (c.at != null && c.at < L.toMin(s.start)) c.at += 1440;
    commit(true);
  } else if (t.id === 'useScorer') {
    const s = current(); s.scorer = t.checked;
    if (!s.scorer) s.crews.forEach((c) => { c.scorer = null; });
    commit();
  } else if (t.id === 'w-scorer') { ui.sheet.scorer = t.checked; render(); }
  else if (d.game) {
    const { s } = findGame(d.game), i = s.games.findIndex((g) => g.id === d.game);
    if (!t.value) { t.value = L.toHHMM(L.schedule(s)[i].start); return; }
    s.games[i].at = null; // si coincide con la hora corrida, no hace falta fijarla
    const at = L.toMin(t.value);
    if (L.schedule(s)[i].start !== at) s.games[i].at = at;
    commit(true);
  } else if (d.score) {
    const { g } = findGame(ui.sheet.id);
    g[d.score] = t.value === '' ? null : Math.min(300, Math.max(0, Math.round(+t.value) || 0));
    delete g.df; // un marcador escrito a mano ya no es default
    t.value = g[d.score] ?? ''; commit(true);
  } else if (d.side) {
    const r = L.swapTeam(state, ui.sheet.id, d.side, t.value);
    commit();
    if (!r) t.value = findGame(ui.sheet.id).g[d.side];
    toast(!r ? 'No se puede: esos equipos ya juegan entre sí en otro partido de la semana.' : r === true ? 'Equipo cambiado.' : `Listo. El otro partido queda ${teamName(r.home)} vs ${teamName(r.away)}.`);
  } else if (t.id === 'swapWith') { if (t.value) { L.swapGames(state, ui.sheet.id, t.value); ui.sheet = null; commit(); toast('Partidos intercambiados.'); } }
  else if (t.id === 'moveTo') {
    if (!t.value) return;
    const { s, g } = findGame(ui.sheet.id), to = state.sessions.find((x) => x.id === t.value);
    s.games = s.games.filter((x) => x !== g); to.games.push({ ...g, at: null }); ui.sheet = null; commit(); toast(`Partido movido a ${to.venue}.`);
  } else if (d.team || d.ref) {
    const x = (d.team ? state.teams : state.refs).find((y) => y.id === (d.team || d.ref));
    if (t.value.trim()) x.name = t.value.trim();
    t.value = x.name; commit(true);
  } else if (d.active) { state.refs.find((r) => r.id === d.active).active = t.checked; commit(); }
  else if (t.id === 'chat' && t.files[0]) { setDraft(await t.files[0].text()); t.value = ''; read(); }
  else if (t.id === 'restore' && t.files[0]) {
    let data = null;
    try { data = clean(JSON.parse(await t.files[0].text())); } catch { /* no es una copia */ }
    t.value = '';
    if (!data) return toast('Ese archivo no es una copia de Canoso.');
    if (!confirm(`La copia tiene ${plural(data.sessions.length, 'sede', 'sedes')} y ${plural(data.refs.length, 'árbitro', 'árbitros')}. Reemplazará lo que hay ahora. ¿Continuar?`)) return;
    state = data; ui.tab = 'semana'; commit(); toast('Copia recuperada.');
  }
});

// ---------- Instalación, uso sin internet y "Compartir" desde WhatsApp ----------
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; render(); });
async function receiveShared() {
  if (!new URLSearchParams(location.search).has('compartido')) return;
  history.replaceState(null, '', location.pathname);
  const box = await caches.open('compartido'), hit = await box.match('texto');
  if (!hit) return;
  setDraft(await hit.text()); await box.delete('texto');
  ui.tab = 'importar'; read();
}
// Enlace del agente. Lo que va tras "#" no sale del teléfono, y nada se guarda sin revisarlo.
function openLink() {
  const text = L.linkText(location.hash);
  if (text == null) return;
  history.replaceState(null, '', location.pathname);
  setDraft(text);
  ui.linked = !(matchMedia('(display-mode: standalone)').matches || navigator.standalone);
  ui.tab = 'importar'; ui.open = ui.sheet = null; read();
}
addEventListener('hashchange', openLink);
render();
openLink();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  receiveShared().catch(() => toast('No se pudo abrir lo compartido. Copia el texto y pégalo aquí.'));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
