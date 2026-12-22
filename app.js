const L = Logic;
const $ = (s) => document.querySelector(s);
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

// ---------- Pantallas ----------
const ui = { tab: 'semana', open: null, edit: null, seeds: null, mon: L.monday(today()), league: null, pick: null, draft: '', parsed: null };
try { ui.draft = localStorage.getItem(DRAFT) || ''; } catch { /* sin almacenamiento */ }
let rec = null, installEvent = null;
const teamName = (id) => (state.teams.find((t) => t.id === id) || {}).name;
const refName = (id) => (state.refs.find((r) => r.id === id) || {}).name;
const leagues = () => [...new Set(state.teams.map((t) => t.league))].sort((a, b) => a.localeCompare(b));
const current = () => state.sessions.find((s) => s.id === ui.open);
const options = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
const warnList = (w) => w.length ? `<ul class="warn">${w.map((x) => `<li class="${x.type}">${esc(x.text)}</li>`).join('')}</ul>` : '';
const range = (s) => { const x = L.span(s); return `${L.clock(x.start)} a ${L.clock(x.end)}`; };

// Ajustes de una liga; se guardan la primera vez que se cambian.
const leagueInfo = (name) => L.leagueOf(state, name) || { name, weeks: 10, best: 1, from: '', playoffs: null,
  cut: state.teams.filter((t) => t.league === name).length >= 16 ? 12 : state.teams.filter((t) => t.league === name).length >= 8 ? 8 : 4 };
function editLeague(name) {
  let l = L.leagueOf(state, name);
  if (!l) state.leagues.push(l = leagueInfo(name));
  return l;
}
const leagueLabel = (l) => l || 'Sin liga';
const roundOf = (po) => ({ pi: 'Play-in', qf: 'Cuartos', sf: 'Semifinal', f: 'Final' })[po.slice(0, -1)];
const findGame = (id) => { for (const s of state.sessions) { const g = s.games.find((x) => x.id === id); if (g) return { s, g }; } };
const crewLines = (s) => L.crews(s).map((c) => {
  const who = [...c.refs.map(refName), ...(c.scorer ? [`${refName(c.scorer)} (anota)`] : [])].join(', ');
  return `${s.crews.length > 1 ? `<span class="soft">${L.hours(c)}:</span> ` : ''}${who ? esc(who) : '<span class="soft">Sin árbitros</span>'}`;
}).join('<br>');

function gameRow(s, x) {
  const line = (id, k) => `<label class="team ${L.played(x) && x[k] > x[k === 'hs' ? 'as' : 'hs'] ? 'won' : ''}"><span>${esc(teamName(id))}</span><input type="number" inputmode="numeric" min="0" max="300" id="${k}-${x.id}" data-score="${x.id}|${k}" value="${x[k] ?? ''}" aria-label="Puntos de ${esc(teamName(id))}"></label>`;
  return `<div class="game"><div><input type="time" data-game="${x.id}" id="g-${x.id}" value="${L.toHHMM(x.start)}" aria-label="Hora de ${esc(teamName(x.home))} contra ${esc(teamName(x.away))}">${x.po ? `<small>${roundOf(x.po)}</small>` : ''}${x.df ? '<small>Por default</small>' : ''}</div>
    <div>${line(x.home, 'hs')}${line(x.away, 'as')}</div><button data-act="edit" data-v="${x.id}" id="e-${x.id}" aria-expanded="${ui.edit === x.id}" aria-label="Cambiar ${esc(teamName(x.home))} contra ${esc(teamName(x.away))}">⇄</button></div>${ui.edit === x.id ? gameEditor(s, x) : ''}`;
}
function gameEditor(s, x) {
  const league = (state.teams.find((t) => t.id === x.home) || {}).league, done = L.played(x);
  const teams = state.teams.filter((t) => t.league === league || t.id === x.away).map((t) => [t.id, t.name]);
  const day = (d) => `${L.DAYS[L.weekday(d)].slice(0, 3)} ${L.toDate(d).getDate()}`;
  const week = L.inWeek(state, L.monday(s.date));
  const games = week.flatMap((o) => L.schedule(o).filter((y) => y.id !== x.id && !L.played(y)).map((y) => [y.id, `${teamName(y.home)} vs ${teamName(y.away)} (${o.venue}, ${day(o.date)}, ${L.clock(y.start)})`]));
  const near = state.sessions.filter((o) => o !== s && o.date >= L.addDays(s.date, -7) && o.date <= L.addDays(s.date, 28)).sort((a, b) => a.date.localeCompare(b.date)).map((o) => [o.id, `${o.venue}, ${day(o.date)}`]);
  const sel = (label, attrs, list, v) => `<label>${label}<select ${attrs}>${options(list, v)}</select></label>`;
  return `<div class="editor">${sel('Perdió por default', 'id="df" data-df', [['', 'Ninguno'], ['home', teamName(x.home)], ['away', teamName(x.away)]], x.df || '')}${done ? `<p>Ya tiene marcador. Para cambiar el encuentro, primero bórralo${x.df ? ' eligiendo “Ninguno”' : ''}.</p>` : `
    ${x.po ? '<p>Los equipos de playoffs salen de la tabla; aquí solo se cambia la sede o la hora.</p>' : `<p>Si eliges un equipo que ya juega esa semana, los dos cambian de lugar.</p>${sel('Equipo', `id="side-home" data-side="home"`, teams, x.home)}${sel('Contra', `id="side-away" data-side="away"`, teams, x.away)}`}
    ${games.length ? sel('Cambiar sede y hora con otro encuentro', 'id="swapWith"', [['', 'Elegir…'], ...games], '') : ''}
    ${near.length ? sel('Mover a otra sede', 'id="moveTo"', [['', 'Elegir…'], ...near], '') : ''}`}
    <button data-act="dropGame" data-v="${x.id}">Eliminar partido</button></div>`;
}

// Cada pantalla es una lista de bloques; solo se redibuja el que cambió.
const VIEWS = {
  semana() {
    const week = L.inWeek(state, ui.mon), warns = L.warnings(state, ui.mon, today());
    const short = (d) => L.toDate(d).toLocaleDateString('es', { day: 'numeric', month: 'short' });
    const head = `<div class="bar"><button data-act="week" data-v="-7" aria-label="Semana anterior">←</button><h1>${short(ui.mon)} – ${short(L.addDays(ui.mon, 6))}</h1><button data-act="week" data-v="7" aria-label="Semana siguiente">→</button></div>
      <div class="two"><button class="primary wide" data-act="newSession">Agregar sede</button>${week.length ? '<button data-act="assign">Asignar árbitros</button><button data-act="shareWeek">Compartir semana</button>' : ''}</div>`;
    let html = '', day = '';
    for (const s of week) {
      if (s.date !== day) { day = s.date; html += `<h2>${L.longDate(day)}</h2>`; }
      html += `<button class="card" data-act="open" data-v="${s.id}"><span class="count"><i>${s.games.length}</i>${s.games.length === 1 ? 'partido' : 'partidos'}</span><b>${esc(s.venue)}</b><br>
        <span class="soft">${range(s)}${s.league ? ` · ${esc(s.league)}` : ''}</span><br>${crewLines(s)}</button>`;
    }
    if (!week.length) html = '<div class="card"><b>No hay sedes esta semana</b><p class="soft">Agrega una sede a mano, o entra en “Dictar o pegar” para cargar todo desde un mensaje de WhatsApp.</p></div>';
    return [head, warnList(warns), html, installHint()];
  },

  sede() {
    const s = current(), g = L.schedule(s);
    const f = (k, label, attrs, v) => `<label>${label}<input id="s-${k}" data-s="${k}" value="${esc(v)}" ${attrs}></label>`;
    const venues = [...new Set(state.sessions.map((x) => x.venue))];
    const busy = new Set(state.sessions.filter((x) => x.date === s.date).flatMap((x) => x.games.flatMap((y) => [y.home, y.away])));
    const pool = state.teams.filter((t) => (!s.league || L.same(t.league, s.league)) && !leagueInfo(t.league).playoffs);
    const ties = leagues().filter((l) => !s.league || L.same(l, s.league)).flatMap((l) => L.pendingTies(state, l).map((t) => ({ ...t, league: l })));
    const picked = ui.pick || new Set(pool.filter((t) => !busy.has(t.id)).map((t) => t.id));
    const n = pool.filter((t) => picked.has(t.id)).length;
    return [
      `<div class="bar"><button data-act="back">← Volver</button><h1>${esc(s.venue)}</h1></div>`,
      warnList(L.warnings(state, L.monday(s.date), today()).filter((w) => w.ids.includes(s.id))),
      `<div class="card two"><div class="wide">${f('venue', 'Sede', 'maxlength="60" list="venues"', s.venue)}</div>${f('date', 'Fecha', 'type="date"', s.date)}${f('start', 'Primer partido', 'type="time"', s.start)}
        ${f('dur', 'Minutos por partido', 'type="number" min="10" max="240" inputmode="numeric"', s.dur)}${f('need', 'Árbitros en cancha', 'type="number" min="1" max="20" inputmode="numeric"', s.need)}
        <label class="wide">Liga<select id="s-league" data-s="league">${options([['', 'Todas'], ...[...new Set([...leagues(), s.league])].filter(Boolean).map((x) => [x, x])], s.league)}</select></label></div>
        <datalist id="venues">${venues.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`,
      `<h2 class="ref">Árbitros</h2><div class="card two"><label>Grupos que se turnan<select id="crewCount">${options([1, 2, 3, 4].map((n) => [String(n), plural(n, 'grupo', 'grupos')]), String(s.crews.length))}</select></label>
        <label class="check" style="align-self:end"><input type="checkbox" id="useScorer" ${s.scorer ? 'checked' : ''}>Lleva quien anote</label></div>` +
      L.crews(s).map((c, i) => {
        const pick = (id) => state.refs.filter((r) => r.id === id || !L.members(c).includes(r.id)).map((r) => { const why = r.id !== id && L.blocker(state, r, s, i); return [r.id, r.name + (why ? ` (${why})` : '')]; });
        const none = state.refs.length ? 'Elegir…' : 'Primero agrega árbitros';
        return `<div class="card"><b>${s.crews.length > 1 ? `Grupo ${i + 1}` : 'Todo el día'}</b> <span class="soft">${L.hours(c)} · ${plural(c.games, 'partido', 'partidos')}</span>
          ${i ? `<label>Entra a las<input type="time" id="crewAt-${i}" data-crew-at="${i}" value="${L.toHHMM(c.start)}"></label>` : ''}
          ${c.refs.map((id) => `<div class="line"><span>${esc(refName(id))}</span><button data-act="dropRef" data-v="${i}|${id}" aria-label="Quitar a ${esc(refName(id))}">×</button></div>`).join('')}
          <label style="margin-top:6px">En cancha (${c.refs.length} de ${s.need})<select id="addRef-${i}" data-add-ref="${i}">${options([['', none], ...pick()], '')}</select></label>
          ${s.scorer ? `<label style="margin-top:6px">Anota<select id="scorer-${i}" data-scorer="${i}">${options([['', none], ...pick(c.scorer)], c.scorer || '')}</select></label>` : ''}</div>`;
      }).join(''),
      `<h2>${plural(g.length, 'partido', 'partidos')}</h2><div class="card board">${g.map((x) => gameRow(s, x)).join('') || '<p class="soft">Todavía no hay partidos.</p>'}</div>`,
      `<form data-form="game" class="card"><div class="two"><label>Equipo<input name="home" maxlength="40" list="teamlist" required></label><label>Contra<input name="away" maxlength="40" list="teamlist" required></label><button class="wide">Agregar partido</button></div></form>`,
      ties.length ? `<h2>Cruces de playoffs</h2><div class="card">${ties.map((t) => `<div class="line"><span>${esc(teamName(t.a))} vs ${esc(teamName(t.b))}<br><span class="soft">${t.round}${s.league ? '' : ` · ${esc(leagueLabel(t.league))}`}</span></span><button data-act="addTie" data-v="${t.key}|${t.a}|${t.b}">Agregar</button></div>`).join('')}</div>` : '',
      `<datalist id="teamlist">${pool.map((t) => `<option value="${esc(t.name)}">`).join('')}</datalist>`,
      pool.length > 1 ? `<h2>Armar partidos al azar</h2><div class="card"><p class="soft">Marca los equipos que juegan. Los que ya tienen partido ese día salen sin marcar.</p>${pool.map((t) => `<label class="check"><input type="checkbox" data-pick="${t.id}" id="p-${t.id}" ${picked.has(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}
        <button class="primary" data-act="make" ${n < 2 ? 'disabled' : ''}>${n < 2 ? 'Marca al menos 2 equipos' : `Armar ${plural(Math.floor(n / 2), 'partido', 'partidos')} con ${n} equipos`}</button></div>` : '',
      `<div class="two"><button class="primary" data-act="share">Compartir sede</button><button class="danger" data-act="dropSession">Eliminar sede</button></div>`,
    ];
  },

  importar() {
    const p = ui.parsed;
    const talk = window.SpeechRecognition || window.webkitSpeechRecognition;
    let out = '';
    if (p) {
      const names = p.refs.length + p.teams.length;
      out = `<h2>Esto es lo que entendí</h2>` + p.sessions.map((s) => `<div class="card"><span class="count"><i>${s.games.length}</i>${s.games.length === 1 ? 'partido' : 'partidos'}</span><b>${esc(s.venue)}</b><br><span class="soft">${L.longDate(s.date)}${s.guessed ? ' (no venía la fecha)' : ''}${s.league ? ` · ${esc(s.league)}` : ''}</span>
        <p>${L.crews(s).map((c) => `Árbitros${s.crews.length > 1 ? ` ${L.hours(c)}` : ''}: ${esc(c.refs.join(', ') || 'por asignar')}${c.scorer ? `. Anota: ${esc(c.scorer)}` : ''}`).join('<br>')}</p>${L.schedule(s).map((g) => `<div>${L.clock(g.start)} · ${esc(g.home)} vs ${esc(g.away)}</div>`).join('')}${s.rest ? `<div class="soft">Queda sin partido: ${esc(s.rest)}</div>` : ''}</div>`).join('')
        + (!p.sessions.length && p.teams.length ? `<div class="card"><b>Equipos</b><br>${esc(p.teams.map((t) => t.name + (t.league ? ` (${t.league})` : '')).join(', '))}</div>` : '')
        + (!p.sessions.length && p.refs.length ? `<div class="card"><b>Árbitros</b><br>${esc(p.refs.join(', '))}</div>` : '')
        + (p.unknown.length ? `<div class="card"><b>No entendí estas líneas</b><p class="soft">No se guardarán. Si hacen falta, corrígelas arriba.</p>${p.unknown.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : '')
        + (p.sessions.length || names ? '<button class="primary" data-act="apply" style="width:100%">Guardar todo</button>' : '');
    }
    return [
      '<h1>Dictar o pegar</h1><p class="soft">Pega un mensaje de WhatsApp o dicta los partidos. Antes de guardar verás cómo quedó.</p>',
      `<div class="two">${talk ? `<button data-act="mic" class="${rec ? 'live' : ''}">${rec ? 'Detener dictado' : 'Dictar por voz'}</button>` : ''}<label class="file">Abrir chat exportado (.txt)<input type="file" id="chat" accept=".txt,text/plain" style="position:absolute;opacity:0;width:1px;min-height:0;height:1px"></label></div>
        ${talk ? '' : '<p class="soft">Para dictar, toca el cuadro y usa el micrófono del teclado.</p>'}`,
      `<textarea id="draft" aria-label="Texto con los partidos" placeholder="Sede: Polideportivo Norte&#10;Fecha: domingo 27 de diciembre&#10;Liga: Libre&#10;Árbitros: Juan, María, Pedro&#10;9:00 am Toros vs Leones&#10;10:00 am Osos vs Lobos"></textarea>`,
      '<div class="two" style="margin-top:8px"><button class="primary" data-act="read">Revisar</button><button data-act="wipe">Borrar texto</button></div>',
      `<div id="parsed">${out}</div>`,
      `<h2>Con Meta AI en WhatsApp</h2><div class="card"><p>Copia estas instrucciones y mándaselas a Meta AI junto con tus datos, escritos o por voz. Después pega aquí su respuesta.</p><button data-act="prompt">Copiar instrucciones</button></div>
       <h2>Al dictar</h2><div class="card"><p>Di por ejemplo: “sede Norte, fecha domingo, inicio nueve de la mañana, partido Toros contra Leones, partido Osos contra Lobos”.</p><p class="soft">Según el teléfono, el dictado puede enviar tu voz a Google o Apple para convertirla en texto.</p></div>
       <h2>Copia de seguridad</h2><div class="card"><p>Los datos viven solo en este teléfono. Guarda una copia de vez en cuando.</p><div class="two"><button data-act="backup">Guardar copia</button><label class="file">Recuperar copia<input type="file" id="restore" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;min-height:0;height:1px"></label></div></div>`,
    ];
  },

  equipos() {
    const all = leagues();
    if (!all.includes(ui.league)) ui.league = all.length ? all[0] : null;
    const l = ui.league, form = `<h2>Agregar equipos</h2><form data-form="teams" class="card"><label>Liga<input name="league" maxlength="40" list="leaguelist" value="${esc(l || '')}"></label><label style="margin-top:8px">Equipos, separados por comas<input name="names" required></label><button class="primary" style="margin-top:10px;width:100%">Agregar equipos</button></form>
      <datalist id="leaguelist">${all.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
    if (l == null) return ['<h1>Ligas</h1><p class="soft">Escribe el nombre de la liga y sus equipos para empezar.</p>', form];
    const v = esc(l), info = leagueInfo(l), teams = state.teams.filter((t) => t.league === l), rows = L.standings(state, l), b = L.bracket(state, l);
    const done = L.weeksPlayed(state, l), late = L.leagueGames(state, l).filter((g) => !L.played(g) && g.date < today()).length;
    const bye = info.cut === 12 ? 4 : 0, cut = b ? b.seeds.length : info.cut;
    const num = b && Object.fromEntries(b.seeds.map((id, i) => [id, i + 1]));
    const tie = (t) => {
      const last = b.best === 1 && t.games.find(L.played);
      const side = (id, wins) => `<div class="side ${t.winner && t.winner === id ? 'won' : ''}"><small>${id ? num[id] : ''}</small><span>${id ? esc(teamName(id)) : 'Por definir'}</span><b>${last ? (last.home === id ? last.hs : last.as) : id && b.best > 1 ? wins : ''}</b></div>`;
      const next = t.games.find((g) => !L.played(g));
      return `<div class="tie">${side(t.a, t.wa)}${side(t.b, t.wb)}${!t.winner && t.a && t.b ? `<div class="soft">${next ? `Se juega el ${L.longDate(next.date).toLowerCase()}` : 'Falta programarlo dentro de una sede'}</div>` : ''}</div>`;
    };
    const cutName = (n) => n === 12 ? '12, con play-in' : `${n} mejores`;
    let po;
    if (b) po = `${b.champion ? `<div class="champion"><small>Campeón</small>${esc(teamName(b.champion))}</div>` : ''}${b.rounds.map((r) => `<h3>${r.name}</h3>${r.ties.map(tie).join('')}`).join('')}
        <div class="two" style="margin-top:12px"><button data-act="shareBracket" data-v="${v}">Compartir playoffs</button><button class="danger" data-act="stopPlayoffs" data-v="${v}">Deshacer playoffs</button></div>`;
    else if (ui.seeds) po = `<div class="card"><p>Revisa el orden. Si tu reglamento desempata de otra forma, súbelos con la flecha.</p>${ui.seeds.map((id, i) => `${i === info.cut ? '<p class="soft" style="margin:10px 0 0">Quedan fuera</p>' : ''}<div class="line"><span>${i + 1}. ${esc(teamName(id))} ${i < bye ? '<span class="soft">descansa</span>' : ''}</span><button data-act="seedUp" data-v="${i}" ${i ? '' : 'disabled'} aria-label="Subir a ${esc(teamName(id))}">↑</button></div>`).join('')}
        <div class="two" style="margin-top:12px"><button class="primary" data-act="startPlayoffs" data-v="${v}">Empezar playoffs</button><button data-act="cancelSeeds">Cancelar</button></div></div>`;
    else po = `<div class="card"><p>${info.cut === 12 ? 'Los 4 primeros pasan directo a cuartos. Del 5 al 12 juegan el play-in: 5-12, 6-11, 7-10 y 8-9.' : info.cut === 8 ? 'Cuartos de final: 1-8, 2-7, 3-6 y 4-5.' : 'Semifinales: 1-4 y 2-3.'}</p>
        ${teams.length < info.cut ? `<p class="soft">Hacen falta ${info.cut} equipos y la liga tiene ${teams.length}.</p>` : `${done < info.weeks ? `<p class="soft">Van ${done} de ${info.weeks} semanas. Normalmente se preparan al terminar.</p>` : ''}<button class="${done >= info.weeks ? 'primary' : ''}" data-act="prepare" data-v="${v}">Preparar playoffs</button>`}</div>`;
    return [
      `<h1>Ligas</h1>${all.length > 1 ? `<label class="card">Liga<select id="league">${options(all.map((x) => ['=' + x, leagueLabel(x)]), '=' + l)}</select></label>` : `<h2>${esc(leagueLabel(l))}</h2>`}`,
      `<div class="card"><b>${b ? (b.champion ? 'Temporada terminada' : 'En playoffs') : `Semana ${done} de ${info.weeks}`}</b><div class="weeks" aria-hidden="true">${Array.from({ length: info.weeks }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')}</div>${late ? `<p class="soft" style="margin:6px 0 0">${late === 1 ? 'Falta el marcador de 1 partido' : `Faltan los marcadores de ${late} partidos`}. Se anotan dentro de cada sede.</p>` : ''}</div>`,
      `<h2>Tabla</h2><div class="card board"><table><thead><tr><th>#</th><th>Equipo</th><th>JJ</th><th>G</th><th>P</th><th>Dif</th><th>Pts</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${i === cut - 1 && rows.length > cut ? 'cut' : ''} ${bye && i === bye - 1 ? 'bye' : ''}"><td>${i + 1}</td><td>${esc(teamName(r.id))}</td><td>${r.pj}</td><td>${r.g}</td><td>${r.p}</td><td>${r.pf - r.pc}</td><td>${r.pts}</td></tr>`).join('')}</tbody></table></div><p class="soft">Puntos FIBA: 2 por ganar, 1 por perder y 0 por perder por default. Clasifican los primeros ${cut}${bye ? '; los 4 primeros pasan directo' : ''}.</p><button data-act="shareTable" data-v="${v}">Compartir tabla</button>`,
      `<h2>Playoffs</h2>${po}`,
      `<h2>Reglas de la liga</h2><div class="card"><div class="two" style="margin:0"><label>Semanas de temporada<input type="number" min="1" max="52" inputmode="numeric" id="l-weeks" data-league="weeks" value="${info.weeks}"></label>
        ${b ? '' : `<label>Clasifican<select id="l-cut" data-league="cut">${options([4, 8, 12].map((n) => [String(n), cutName(n)]), String(info.cut))}</select></label><label class="wide">Cada cruce de playoffs<select id="l-best" data-league="best">${options([['1', 'A un partido'], ['3', 'Al mejor de 3']], String(info.best))}</select></label>`}
        <button class="wide" data-act="newSeason" data-v="${v}">Empezar temporada nueva</button></div></div>`,
      `<h2>Equipos (${teams.length})</h2><div class="card">${teams.map((x) => `<div class="line"><input data-team="${x.id}" id="t-${x.id}" maxlength="40" value="${esc(x.name)}" aria-label="Nombre del equipo"><button data-act="dropTeam" data-v="${x.id}" aria-label="Eliminar ${esc(x.name)}">×</button></div>`).join('')}</div>`,
      form,
    ];
  },

  arbitros() {
    const free = state.refs.filter((r) => r.active).length, load = L.refLoad(state, L.inWeek(state, ui.mon));
    return [
      `<h1 class="ref">Árbitros</h1><div class="card"><b>${plural(free, 'disponible', 'disponibles')} de ${state.refs.length}</b><br><span class="soft">Alcanza para ${plural(Math.floor(free / 3), 'grupo', 'grupos')} de 3 al día.</span></div>`,
      `<form data-form="refs" class="card"><label>Nombres, separados por comas<input name="names" required></label><button class="primary" style="margin-top:10px;width:100%">Agregar árbitros</button></form>
       <form data-form="count" class="card"><label>O solo la cantidad (los nombres se ponen después)<input name="n" type="number" min="1" max="100" inputmode="numeric" required></label><button style="margin-top:10px;width:100%">Agregar por cantidad</button></form>`,
      state.refs.map((r) => `<div class="card"><div class="line" style="border:0;padding:0"><input data-ref="${r.id}" id="r-${r.id}" maxlength="40" value="${esc(r.name)}" aria-label="Nombre"><button data-act="dropRefAll" data-v="${r.id}" aria-label="Eliminar a ${esc(r.name)}">×</button></div>
        <label class="check"><input type="checkbox" data-active="${r.id}" id="a-${r.id}" ${r.active ? 'checked' : ''}>Disponible <span class="soft">· ${plural(load[r.id], 'partido', 'partidos')} esta semana</span></label>
        <fieldset><legend>Días que no puede</legend><div class="days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label><input type="checkbox" data-off="${r.id}" value="${d}" id="o-${r.id}-${d}" aria-label="${L.DAYS[d]}" ${r.off.includes(d) ? 'checked' : ''}><span aria-hidden="true">${'DLMXJVS'[d]}</span></label>`).join('')}</div></fieldset></div>`).join(''),
    ];
  },
};

function installHint() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone || !/^https?:$/.test(location.protocol)) return '';
  if (installEvent) return '<div class="card"><b>Instalar en el teléfono</b><p class="soft">Queda como una app más y funciona sin internet.</p><button data-act="install">Instalar app</button></div>';
  return /iphone|ipad/i.test(navigator.userAgent) ? '<div class="card"><b>Instalar en el iPhone</b><p class="soft">En Safari, toca Compartir y luego “Agregar a inicio”.</p></div>' : '';
}

let drawn = null, blocks = [];
// soft: no toca el bloque donde se está escribiendo; se pone al día al salir del campo.
function render(soft) {
  if (ui.open && !current()) ui.open = null;
  const name = ui.open ? 'sede' : ui.tab, where = `${name}:${ui.open || ''}`;
  const html = VIEWS[name](), focus = document.activeElement && document.activeElement.id;
  if (where !== drawn || $('#view').children.length !== html.length) {
    $('#view').innerHTML = html.map(() => '<div></div>').join('');
    if (where !== drawn) scrollTo(0, 0);
    blocks = []; drawn = where;
    document.querySelectorAll('nav button').forEach((b) => b.dataset.v === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  html.forEach((h, i) => { if (blocks[i] !== h && !(soft === true && $('#view').children[i].contains(document.activeElement) && document.activeElement.matches('input'))) { $('#view').children[i].innerHTML = h; blocks[i] = h; } });
  if ($('#draft') && $('#draft').value !== ui.draft) $('#draft').value = ui.draft;
  if (focus && document.activeElement === document.body) document.getElementById(focus)?.focus({ preventScroll: true });
}
// Tras editar un campo se espera un instante para no perder el toque siguiente.
let later;
function commit(wait) { save(); clearTimeout(later); if (wait) later = setTimeout(render, 200, true); else render(); }

let toastTimer;
function toast(text) {
  $('#toast').textContent = text; $('#toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 4500);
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

const PROMPT = `Ordena los datos de basket que te voy a dar y responde solo con texto en este formato, sin comentarios. Repite el bloque por cada sede y por cada fecha. No inventes datos: si falta una línea, omítela.

Sede: nombre de la sede
Fecha: domingo 27/12/2026
Liga: nombre de la liga
Árbitros: Nombre 1, Nombre 2, Nombre 3
Anota: Nombre 4
9:00 am Equipo A vs Equipo B
10:00 am Equipo C vs Equipo D

Si en una sede se turnan varios grupos de árbitros, escribe una línea por grupo con su horario:
Árbitros 9:00 am a 3:00 pm: Nombre 1, Nombre 2, Nombre 3
Árbitros 3:00 pm a 9:00 pm: Nombre 4, Nombre 5, Nombre 6

Si solo te doy equipos sin partidos, en lugar de los partidos escribe:
Equipos: Equipo A, Equipo B, Equipo C

Estos son mis datos:
`;

// ---------- Acciones ----------
const ACTIONS = {
  tab(v) { ui.tab = v; ui.open = ui.pick = ui.edit = ui.seeds = null; if (rec) rec.stop(); render(); },
  week(v) { ui.mon = L.addDays(ui.mon, +v); render(); },
  open(v) { ui.open = v; ui.pick = ui.edit = null; render(); },
  back() { ui.mon = L.monday(current().date); ui.open = ui.pick = ui.edit = null; render(); },
  newSession() {
    const n = L.inWeek(state, ui.mon).length + 1;
    const s = { id: uid(), venue: `Sede ${n}`, date: L.addDays(ui.mon, 6), league: '', start: '09:00', dur: 60, need: 3, scorer: false, crews: [{ at: null, refs: [], scorer: null }], games: [] };
    state.sessions.push(s); ui.open = s.id; ui.pick = null; commit(); $('#s-venue').select();
  },
  assign() {
    state = L.assignRefs(state, ui.mon); commit();
    const miss = L.inWeek(state, ui.mon).reduce((n, s) => n + L.missing(s), 0);
    toast(miss ? `Asignados. ${miss === 1 ? 'Falta 1 puesto' : `Faltan ${miss} puestos`} por cubrir.` : 'Todas las sedes tienen sus árbitros.');
  },
  shareWeek() { share(L.inWeek(state, ui.mon).map((s) => L.sessionText(state, s)).join('\n\n')); },
  share() { share(L.sessionText(state, current())); },
  dropRef(v) { const [i, id] = v.split('|'), c = current().crews[i]; c.refs = c.refs.filter((x) => x !== id); commit(); },
  dropGame(v) {
    const { s, g } = findGame(v);
    if (L.played(g) && !confirm('Este partido ya tiene marcador. ¿Eliminarlo? También saldrá de la tabla.')) return;
    s.games = s.games.filter((x) => x.id !== v); ui.edit = null; commit();
  },
  edit(v) { ui.edit = ui.edit === v ? null : v; render(); document.getElementById(`e-${v}`)?.focus({ preventScroll: true }); },
  addTie(v) { const [po, home, away] = v.split('|'); current().games.push({ id: uid(), home, away, at: null, hs: null, as: null, po }); commit(); toast('Cruce agregado.'); },
  prepare(v) { ui.seeds = L.standings(state, v).map((r) => r.id); render(); },
  seedUp(v) { const i = +v; [ui.seeds[i - 1], ui.seeds[i]] = [ui.seeds[i], ui.seeds[i - 1]]; render(); },
  cancelSeeds() { ui.seeds = null; render(); },
  startPlayoffs(v) {
    const l = editLeague(v);
    l.playoffs = { cut: l.cut, best: l.best, seeds: ui.seeds.slice(0, l.cut) }; ui.seeds = null; commit();
    toast('Playoffs listos. Los cruces aparecen dentro de cada sede.');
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
  make() {
    const ids = [...document.querySelectorAll('[data-pick]:checked')].map((x) => x.dataset.pick);
    const r = L.makeGames(state, ids);
    current().games.push(...r.pairs.map((p) => ({ id: uid(), ...p, at: null, hs: null, as: null })));
    ui.pick = null; commit();
    toast(r.rest ? `Partidos listos. Descansa ${teamName(r.rest)}.` : 'Partidos listos.');
  },
  dropSession() {
    if (!confirm(`¿Eliminar ${current().venue} con sus partidos?`)) return;
    state.sessions = state.sessions.filter((s) => s.id !== ui.open); ui.open = null; commit();
  },
  dropTeam(v) {
    if (state.leagues.some((l) => l.playoffs && l.playoffs.seeds.includes(v))) return toast('Ese equipo está en los playoffs. Primero deshazlos o empieza otra temporada.');
    const n = state.sessions.reduce((k, s) => k + s.games.filter((g) => [g.home, g.away].includes(v)).length, 0);
    if (!confirm(`¿Eliminar ${teamName(v)}?${n ? ` También se borrarán sus partidos (${n}).` : ''}`)) return;
    state.teams = state.teams.filter((t) => t.id !== v);
    for (const s of state.sessions) s.games = s.games.filter((g) => g.home !== v && g.away !== v);
    commit();
  },
  dropRefAll(v) {
    if (!confirm(`¿Eliminar a ${refName(v)}? También se quitará de sus sedes, incluidas las pasadas.`)) return;
    state.refs = state.refs.filter((r) => r.id !== v);
    for (const s of state.sessions) for (const c of s.crews) { c.refs = c.refs.filter((x) => x !== v); if (c.scorer === v) c.scorer = null; }
    commit();
  },
  read,
  wipe() { setDraft(''); ui.parsed = null; render(); $('#draft').focus(); },
  apply() {
    const p = ui.parsed;
    state = L.applyImport(state, p, uid);
    if (p.sessions.length) { ui.mon = L.monday(p.sessions[0].date); ui.tab = 'semana'; } else ui.tab = p.teams.length ? 'equipos' : 'arbitros';
    setDraft(''); ui.parsed = null; commit(); toast('Guardado.');
  },
  prompt() { copy(PROMPT, 'Copiado. Pégalo en el chat de Meta AI.'); },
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
    a.download = `basket-reef-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  install() { installEvent.prompt(); installEvent = null; render(); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) ACTIONS[b.dataset.act](b.dataset.v);
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
  if (kind === 'game') {
    const home = v.home.trim(), away = v.away.trim(), s = current();
    if (!home || !away) return;
    if (L.same(home, away)) return toast('Un equipo no puede jugar contra sí mismo.');
    s.games.push({ id: uid(), home: addTeam(home, s.league), away: addTeam(away, s.league), at: null, hs: null, as: null });
  } else if (kind === 'teams') {
    const league = leagues().find((l) => L.same(l, v.league)) ?? v.league.trim();
    splitNames(v.names).forEach((n) => { if (!state.teams.some((t) => L.same(t.name, n) && t.league === league)) state.teams.push({ id: uid(), name: n, league }); });
  } else if (kind === 'refs') {
    splitNames(v.names).forEach((n) => { if (!state.refs.some((r) => L.same(r.name, n))) state.refs.push({ id: uid(), name: n, active: true, off: [] }); });
  } else {
    let k = 1;
    for (let i = 0; i < Math.min(100, +v.n); i++) {
      while (state.refs.some((r) => L.same(r.name, `Árbitro ${k}`))) k++;
      state.refs.push({ id: uid(), name: `Árbitro ${k}`, active: true, off: [] });
    }
  }
  if (kind === 'teams') { ui.league = leagues().find((l) => L.same(l, v.league)) ?? null; f.names.value = ''; } else f.reset();
  commit();
  (f.home || f.names || f.n).focus();
});

document.addEventListener('focusout', (e) => { if (e.target.matches('#view input')) { clearTimeout(later); later = setTimeout(render, 200, true); } });
document.addEventListener('input', (e) => { if (e.target.id === 'draft') setDraft(e.target.value); });
document.addEventListener('change', async (e) => {
  const t = e.target, d = t.dataset;
  if (d.s) {
    const s = current(), k = d.s;
    if (k === 'dur' || k === 'need') s[k] = Math.min(+t.max, Math.max(+t.min, Math.round(+t.value) || +t.min));
    else if (k === 'league') { s.league = t.value; ui.pick = null; }
    else if (t.value.trim()) s[k] = t.value.trim();
    t.value = s[k]; commit(true);
  } else if (d.addRef) { if (t.value) current().crews[d.addRef].refs.push(t.value); commit(); }
  else if (d.scorer) { current().crews[d.scorer].scorer = t.value || null; commit(); }
  else if (d.crewAt) {
    const s = current(), c = s.crews[d.crewAt];
    c.at = t.value ? L.toMin(t.value) : null; // vacío: se reparte en partes iguales
    if (c.at != null && c.at < L.toMin(s.start)) c.at += 1440;
    commit(true);
  } else if (t.id === 'useScorer') {
    const s = current(); s.scorer = t.checked;
    if (!s.scorer) s.crews.forEach((c) => { c.scorer = null; });
    commit();
  } else if (t.id === 'crewCount') {
    const s = current(), n = +t.value;
    if (s.crews.slice(n).some((c) => L.members(c).length) && !confirm('Se quitarán los árbitros de los grupos que sobran. ¿Continuar?')) { t.value = s.crews.length; return; }
    s.crews = Array.from({ length: n }, (_, i) => ({ ...(s.crews[i] || { refs: [], scorer: null }), at: null }));
    commit();
  }
  else if (d.game) {
    const s = current(), i = s.games.findIndex((g) => g.id === d.game);
    if (!t.value) { t.value = L.toHHMM(L.schedule(s)[i].start); return; }
    s.games[i].at = null; // si coincide con la hora corrida, no hace falta fijarla
    const at = L.toMin(t.value);
    if (L.schedule(s)[i].start !== at) s.games[i].at = at;
    commit(true);
  } else if (d.pick) { ui.pick = new Set([...document.querySelectorAll('[data-pick]:checked')].map((x) => x.dataset.pick)); render(); }
  else if (d.team || d.ref) {
    const x = (d.team ? state.teams : state.refs).find((y) => y.id === (d.team || d.ref));
    if (t.value.trim()) x.name = t.value.trim();
    t.value = x.name; commit(true);
  } else if (d.active) { state.refs.find((r) => r.id === d.active).active = t.checked; commit(); }
  else if (d.off) {
    const r = state.refs.find((x) => x.id === d.off), day = +t.value;
    r.off = r.off.filter((x) => x !== day).concat(t.checked ? day : []); commit();
  } else if (t.id === 'league') { ui.league = t.value.slice(1); ui.seeds = null; render(); }
  else if (d.league) {
    const l = editLeague(ui.league), k = d.league;
    l[k] = k === 'weeks' ? Math.min(52, Math.max(1, Math.round(+t.value) || 1)) : +t.value;
    t.value = l[k]; commit(true);
  } else if (d.score) {
    const [id, k] = d.score.split('|'), { g } = findGame(id);
    g[k] = t.value === '' ? null : Math.min(300, Math.max(0, Math.round(+t.value) || 0));
    delete g.df; // un marcador escrito a mano ya no es default
    t.value = g[k] ?? '';
    if (g.hs != null && g.hs === g.as) toast('En basket no hay empate: revisa el marcador. Así no cuenta en la tabla.');
    commit(true);
  } else if (t.id === 'df') {
    const { g } = findGame(ui.edit);
    L.setDefault(g, t.value); commit();
    toast(t.value ? `Queda 20-0. ${teamName(g[t.value])} no suma puntos.` : 'Default quitado. El partido queda sin marcador.');
  } else if (d.side) {
    const r = L.swapTeam(state, ui.edit, d.side, t.value);
    commit();
    toast(!r ? 'No se puede: esos equipos ya juegan entre sí en otro partido de la semana.' : r === true ? 'Equipo cambiado.' : `Intercambio hecho. El otro partido queda ${teamName(r.home)} vs ${teamName(r.away)}.`);
  } else if (t.id === 'swapWith') { if (t.value) { L.swapGames(state, ui.edit, t.value); ui.edit = null; commit(); toast('Encuentros intercambiados.'); } }
  else if (t.id === 'moveTo') {
    if (!t.value) return;
    const { s, g } = findGame(ui.edit), to = state.sessions.find((x) => x.id === t.value);
    s.games = s.games.filter((x) => x !== g); to.games.push({ ...g, at: null }); ui.edit = null; commit(); toast(`Partido movido a ${to.venue}.`);
  }
  else if (t.id === 'chat' && t.files[0]) { setDraft(await t.files[0].text()); t.value = ''; read(); }
  else if (t.id === 'restore' && t.files[0]) {
    let data = null;
    try { data = clean(JSON.parse(await t.files[0].text())); } catch { /* no es una copia */ }
    t.value = '';
    if (!data) return toast('Ese archivo no es una copia de Basket Reef.');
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
render();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  receiveShared().catch(() => toast('No se pudo abrir lo compartido. Copia el texto y pégalo aquí.'));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
