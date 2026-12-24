// Reglas de la app, sin interfaz (se prueban con: node --test)
(function (root) {
  const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const pad = (n) => String(n).padStart(2, '0');

  // ---------- Fechas y horas ----------
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
  const weekday = (s) => toDate(s).getDay();
  const monday = (s) => addDays(s, -((weekday(s) + 6) % 7));
  const longDate = (s) => { const d = toDate(s); return `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`; };
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const toHHMM = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  const clock = (m) => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${pad(m % 60)} ${h < 12 ? 'am' : 'pm'}`; };

  // Misma longitud que el original, para poder cortar uno con posiciones del otro.
  const plain = (s) => s.normalize('NFC').replace(/[À-ÿ]/g, (c) => c.normalize('NFD')[0]).toLowerCase();
  const same = (a, b) => plain(a).trim().replace(/\s+/g, ' ') === plain(b).trim().replace(/\s+/g, ' ');

  // ---------- Partidos ----------
  // Van seguidos desde la hora de inicio; "at" fija una hora distinta para uno.
  function schedule(s) {
    let t = toMin(s.start);
    return s.games.map((g) => {
      const start = g.at == null ? t : g.at;
      t = start + s.dur;
      return { ...g, start, end: t };
    });
  }
  function span(s) {
    const g = schedule(s), a = toMin(s.start);
    if (!g.length) return { start: a, end: a + s.dur };
    return { start: Math.min(...g.map((x) => x.start)), end: Math.max(...g.map((x) => x.end)) };
  }
  // Grupos de árbitros que se turnan en una sede. Sin hora propia ("at"), los
  // partidos se reparten en partes iguales: 12 partidos de 9 a 9 = 9 a 3 y 3 a 9.
  function crews(s) {
    const g = schedule(s), all = span(s), n = s.crews.length, starts = [];
    s.crews.forEach((c, i) => {
      const k = Math.round(i * g.length / n);
      const t = i === 0 ? all.start : c.at ?? (k < g.length ? g[k].start : g.length ? all.end : all.start);
      starts.push(Math.max(t, i ? starts[i - 1] : t));
    });
    return s.crews.map((c, i) => {
      const start = starts[i], end = i + 1 < n ? starts[i + 1] : Math.max(start, all.end);
      return { ...c, start, end, games: g.filter((x) => x.start >= start && (i + 1 === n || x.start < end)).length };
    });
  }
  const members = (c) => c.scorer ? [...c.refs, c.scorer] : c.refs;
  const hours = (c) => `${clock(c.start)} a ${clock(c.end)}`;
  const overlaps = (a, b) => a.start < b.end && b.start < a.end;
  const inWeek = (state, mon) => state.sessions
    .filter((s) => s.date >= mon && s.date <= addDays(mon, 6))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.venue.localeCompare(b.venue));

  function shuffle(list, rnd) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Empareja equipos al azar repitiendo rivales lo menos posible. Si son impares, uno descansa.
  function makeGames(state, teamIds, rnd = Math.random) {
    const met = {}, played = {};
    for (const s of state.sessions) for (const g of s.games) {
      const k = [g.home, g.away].sort().join('|');
      met[k] = (met[k] || 0) + 1;
      for (const t of [g.home, g.away]) played[t] = (played[t] || 0) + 1;
    }
    const cost = (a, b) => (met[a < b ? `${a}|${b}` : `${b}|${a}`] || 0) ** 2;
    let best = null;
    for (let n = 0; n < 40 && !(best && !best.cost); n++) {
      const order = shuffle(teamIds, rnd);
      let rest = null;
      if (order.length % 2) { // descansa quien más ha jugado
        rest = order.reduce((a, b) => (played[b] || 0) > (played[a] || 0) ? b : a);
        order.splice(order.indexOf(rest), 1);
      }
      const p = [];
      for (let i = 0; i < order.length; i += 2) p.push([order[i], order[i + 1]]);
      for (let better = true; better;) { // cruza parejas mientras haya menos repetidos
        better = false;
        for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
          const [a, b] = p[i], [c, d] = p[j], now = cost(a, b) + cost(c, d);
          if (cost(a, c) + cost(b, d) < now) { p[i] = [a, c]; p[j] = [b, d]; better = true; }
          else if (cost(a, d) + cost(b, c) < now) { p[i] = [a, d]; p[j] = [b, c]; better = true; }
        }
      }
      const total = p.reduce((x, [a, b]) => x + cost(a, b), 0);
      if (!best || total < best.cost) best = { cost: total, pairs: p.map(([home, away]) => ({ home, away })), rest };
    }
    return best;
  }

  // ---------- Intercambios ----------
  const played = (g) => g.hs != null && g.as != null && g.hs !== g.as;
  // Pone a otro equipo en un partido. Si ese equipo ya jugaba esa semana, los dos cambian de lugar.
  // Devuelve el partido con el que se cruzó, true si solo se reemplazó, o null si no se puede.
  function swapTeam(state, gameId, side, team) {
    const home = state.sessions.find((s) => s.games.some((g) => g.id === gameId));
    const g = home.games.find((x) => x.id === gameId), old = g[side], rival = side === 'home' ? 'away' : 'home';
    if (g.po || played(g)) return null;
    if (g[rival] === team) { g[rival] = old; g[side] = team; return true; }
    const other = inWeek(state, monday(home.date)).sort((a, b) => (b.date === home.date) - (a.date === home.date))
      .flatMap((s) => s.games).find((x) => x !== g && !x.po && !played(x) && (x.home === team || x.away === team));
    if (other) {
      if (other.home === old || other.away === old) return null; // quedaría contra sí mismo
      other[other.home === team ? 'home' : 'away'] = old;
    }
    g[side] = team;
    return other || true;
  }
  // Dos encuentros cambian de sede y hora entre sí.
  function swapGames(state, idA, idB) {
    const spot = (id) => { for (const s of state.sessions) { const i = s.games.findIndex((g) => g.id === id); if (i >= 0) return [s.games, i]; } };
    const [la, a] = spot(idA), [lb, b] = spot(idB), ga = la[a], gb = lb[b];
    la[a] = { ...gb, at: ga.at }; lb[b] = { ...ga, at: gb.at };
  }

  // ---------- Liga: tabla y playoffs ----------
  const leagueOf = (state, name) => (state.leagues || []).find((l) => l.name === name);
  function leagueGames(state, name) {
    const mine = new Set(state.teams.filter((t) => t.league === name).map((t) => t.id)), from = (leagueOf(state, name) || {}).from || '';
    return state.sessions.filter((s) => s.date >= from).flatMap((s) => s.games.filter((g) => mine.has(g.home) && mine.has(g.away)).map((g) => ({ ...g, date: s.date })));
  }
  function tally(ids, games) {
    const t = Object.fromEntries(ids.map((id) => [id, { id, pj: 0, g: 0, p: 0, pf: 0, pc: 0, pts: 0 }]));
    for (const x of games) for (const [me, him, a, b, absent] of [[x.home, x.away, x.hs, x.as, x.df === 'home'], [x.away, x.home, x.as, x.hs, x.df === 'away']]) {
      if (!t[me] || !t[him]) continue;
      const r = t[me];
      r.pj++; r.pf += a; r.pc += b;
      if (a > b) { r.g++; r.pts += 2; } else { r.p++; if (!absent) r.pts++; }
    }
    return t;
  }
  // Desempate FIBA: entre los empatados cuentan sus resultados, su diferencia y sus
  // puntos a favor; luego la diferencia y los puntos generales. En cuanto un criterio
  // separa a alguien, se vuelve a empezar con los que siguen empatados.
  function untie(rows, games, names) {
    if (rows.length < 2) return rows;
    const mini = tally(rows.map((r) => r.id), games);
    const rules = [(r) => mini[r.id].g - mini[r.id].p, (r) => mini[r.id].pf - mini[r.id].pc, (r) => mini[r.id].pf, (r) => r.pf - r.pc, (r) => r.pf];
    for (const rule of rules) {
      const values = [...new Set(rows.map(rule))].sort((a, b) => b - a);
      if (values.length > 1) return values.flatMap((v) => untie(rows.filter((r) => rule(r) === v), games, names));
    }
    return [...rows].sort((a, b) => names[a.id].localeCompare(names[b.id]));
  }
  // Puntos FIBA: 2 por ganar, 1 por perder y 0 por perder por default (20-0).
  function standings(state, name) {
    const games = leagueGames(state, name).filter((g) => !g.po && played(g));
    const teams = state.teams.filter((t) => t.league === name);
    const names = Object.fromEntries(teams.map((t) => [t.id, t.name]));
    const rows = Object.values(tally(teams.map((t) => t.id), games));
    return [...new Set(rows.map((r) => r.pts))].sort((a, b) => b - a).flatMap((p) => untie(rows.filter((r) => r.pts === p), games, names));
  }
  // Marca qué lado perdió por default ('home' o 'away'), o lo quita con ''.
  function setDefault(g, side) {
    delete g.df;
    if (side) { g.df = side; g.hs = side === 'home' ? 0 : 20; g.as = side === 'away' ? 0 : 20; } else g.hs = g.as = null;
  }
  const weeksPlayed = (state, name) => new Set(leagueGames(state, name).filter((g) => !g.po && played(g)).map((g) => monday(g.date))).size;

  // Llave fija por posición. Con 12, los 4 primeros pasan directo y 5-12 juegan el play-in.
  const ROUNDS = { pi: 'Play-in', qf: 'Cuartos de final', sf: 'Semifinales', f: 'Final' };
  function bracket(state, name) {
    const po = (leagueOf(state, name) || {}).playoffs;
    if (!po) return null;
    const games = leagueGames(state, name).filter((g) => g.po), seed = (n) => po.seeds[n - 1], rounds = [];
    const add = (id, pairs) => {
      const ties = pairs.map(([a, b], i) => {
        const key = id + i;
        const all = a && b ? games.filter((g) => g.po === key && [g.home, g.away].includes(a) && [g.home, g.away].includes(b)) : [];
        const wins = (t) => all.filter((g) => played(g) && (g.hs > g.as ? g.home : g.away) === t).length;
        const wa = wins(a), wb = wins(b), need = Math.ceil(po.best / 2);
        return { key, a, b, games: all, wa, wb, winner: a && b ? wa >= need ? a : wb >= need ? b : null : null };
      });
      rounds.push({ id, name: ROUNDS[id], ties });
      return ties.map((t) => t.winner);
    };
    let w;
    if (po.cut === 4) w = add('sf', [[seed(1), seed(4)], [seed(2), seed(3)]]);
    else {
      let rival = [seed(8), seed(5), seed(7), seed(6)];
      if (po.cut === 12) rival = add('pi', [[seed(8), seed(9)], [seed(5), seed(12)], [seed(7), seed(10)], [seed(6), seed(11)]]);
      const q = add('qf', [[seed(1), rival[0]], [seed(4), rival[1]], [seed(2), rival[2]], [seed(3), rival[3]]]);
      w = add('sf', [[q[0], q[1]], [q[2], q[3]]]);
    }
    const [champion] = add('f', [[w[0], w[1]]]);
    return { rounds, champion, seeds: po.seeds, best: po.best };
  }
  // Cruces ya definidos que todavía necesitan un partido programado.
  function pendingTies(state, name) {
    const b = bracket(state, name);
    return b ? b.rounds.flatMap((r) => r.ties.filter((t) => t.a && t.b && !t.winner && t.games.every(played)).map((t) => ({ ...t, round: r.name }))) : [];
  }

  // ---------- Árbitros ----------
  // Motivo por el que alguien no debería ir a un grupo (crew = posición), o null si puede.
  function blocker(state, ref, session, crew) {
    if (!ref.active) return 'no disponible';
    if (ref.off.includes(weekday(session.date))) return 'día libre';
    for (const s of state.sessions) if (s.date === session.date) {
      const c = crews(s).find((x, i) => !(s === session && i === crew) && members(x).includes(ref.id));
      if (c) return `ya va a ${s.venue}, ${hours(c)}`;
    }
    return null;
  }
  function refLoad(state, sessions) {
    const load = Object.fromEntries(state.refs.map((r) => [r.id, 0]));
    for (const s of sessions) for (const c of crews(s)) for (const id of members(c)) if (id in load) load[id] += Math.max(1, c.games);
    return load;
  }
  // Completa cada grupo sin tocar lo ya asignado. Un grupo por persona y día;
  // primero quien lleva menos partidos en la semana y, a igualdad, en total.
  function assignRefs(state, mon, only) { // only: id de una sola sede
    const next = { ...state, sessions: state.sessions.map((s) => ({ ...s, crews: s.crews.map((c) => ({ ...c, refs: [...c.refs] })) })) };
    const week = inWeek(next, mon);
    const load = refLoad(next, week), total = refLoad(next, next.sessions);
    const jobs = week.filter((s) => !only || s.id === only).flatMap((s) => crews(s).map((c, i) => ({ s, i, crew: s.crews[i], n: Math.max(1, c.games) })));
    jobs.sort((a, b) => a.s.date.localeCompare(b.s.date) || b.n - a.n);
    const pick = ({ s, i, crew, n }) => {
      const free = next.refs.filter((r) => !members(crew).includes(r.id) && !blocker(next, r, s, i));
      if (!free.length) return null;
      free.sort((a, b) => load[a.id] - load[b.id] || total[a.id] - total[b.id]);
      const id = free[0].id;
      load[id] += n; total[id] += n;
      return id;
    };
    for (const j of jobs) {
      while (j.crew.refs.length < j.s.need) { const id = pick(j); if (!id) break; j.crew.refs.push(id); }
      if (j.s.scorer && !j.crew.scorer) j.crew.scorer = pick(j);
    }
    return next;
  }
  // Personas que faltan en una sede, contando a quien anota.
  const missing = (s) => s.crews.reduce((n, c) => n + Math.max(0, s.need - c.refs.length) + (s.scorer && !c.scorer ? 1 : 0), 0);

  // ---------- Avisos ----------
  function warnings(state, mon, today = '') {
    const out = [], week = inWeek(state, mon);
    const ref = Object.fromEntries(state.refs.map((r) => [r.id, r]));
    const team = Object.fromEntries(state.teams.map((t) => [t.id, t.name]));
    const add = (type, ids, text) => out.push({ type, ids, text });
    for (const s of week) {
      const day = DAYS[weekday(s.date)].toLowerCase(), many = s.crews.length > 1;
      crews(s).forEach((c, i) => {
        const where = `${s.venue}, ${day}${many ? `, grupo ${i + 1}` : ''}`, miss = s.need - c.refs.length;
        if (miss > 0) add('gap', [s.id], `${where}: ${miss === 1 ? 'falta 1 árbitro' : `faltan ${miss} árbitros`}.`);
        if (s.scorer && !c.scorer) add('gap', [s.id], `${where}: falta quien anote.`);
        if (s.games.length && !c.games) add('gap', [s.id], `${where}: no le toca ningún partido.`);
        for (const id of members(c)) {
          if (ref[id].off.includes(weekday(s.date))) add('error', [s.id], `${ref[id].name} tiene libre ese día y está en ${s.venue}.`);
          else if (!ref[id].active && s.date >= today) add('error', [s.id], `${ref[id].name} no está disponible y está en ${s.venue}.`);
        }
      });
      if (!s.games.length) add('gap', [s.id], `${s.venue} todavía no tiene partidos.`);
      const g = schedule(s);
      for (let i = 1; i < g.length; i++) if (g[i].start < g[i - 1].end)
        add('error', [s.id], `En ${s.venue}, el partido de las ${clock(g[i].start)} empieza antes de que acabe el anterior.`);
    }
    const posts = week.flatMap((s) => crews(s).map((c) => ({ s, c })));
    for (let i = 0; i < posts.length; i++) for (let j = i + 1; j < posts.length; j++) {
      const a = posts[i], b = posts[j];
      if (a.s === b.s || a.s.date !== b.s.date || !overlaps(a.c, b.c)) continue;
      for (const id of members(a.c)) if (members(b.c).includes(id))
        add('error', [a.s.id, b.s.id], `${ref[id].name} está en ${a.s.venue} y en ${b.s.venue} a la misma hora.`);
    }
    const byTeam = Object.fromEntries(state.teams.map((t) => [t.id, t.league])), ties = {};
    for (const s of week) for (const g of s.games) if (g.po) {
      const l = byTeam[g.home];
      if (s.date < ((leagueOf(state, l) || {}).from || '')) continue; // temporada pasada
      if (!(l in ties)) { const b = bracket(state, l); ties[l] = b ? b.rounds.flatMap((r) => r.ties) : []; }
      const t = ties[l].find((x) => x.key === g.po);
      if (!t || !t.games.some((x) => x.id === g.id)) add('error', [s.id], `${team[g.home]} vs ${team[g.away]} ya no corresponde a los playoffs: cambió un resultado anterior.`);
    }
    const seen = {};
    for (const s of week) for (const g of schedule(s)) for (const t of [g.home, g.away]) {
      const k = `${s.date}|${t}`;
      for (const o of seen[k] || []) if (overlaps(o.g, g))
        add('error', [...new Set([o.s.id, s.id])], `${team[t]} tiene dos partidos a la misma hora (${clock(g.start)}).`);
      (seen[k] = seen[k] || []).push({ s, g });
    }
    return out;
  }

  // ---------- Texto para compartir ----------
  function sessionText(state, s) {
    const team = Object.fromEntries(state.teams.map((t) => [t.id, t.name]));
    const ref = Object.fromEntries(state.refs.map((r) => [r.id, r.name]));
    return [`*Sede: ${s.venue}*`, `Fecha: ${longDate(s.date)}`, s.league && `Liga: ${s.league}`,
      ...crews(s).flatMap((c) => [`Árbitros${s.crews.length > 1 ? ` ${hours(c)}` : ''}: ${c.refs.map((id) => ref[id]).join(', ') || 'por definir'}`,
        c.scorer && `Anota: ${ref[c.scorer]}`]),
      ...schedule(s).map((g) => `${clock(g.start)} ${team[g.home]} vs ${team[g.away]}`)].filter(Boolean).join('\n');
  }

  function tableText(state, name) {
    const team = Object.fromEntries(state.teams.map((t) => [t.id, t.name]));
    return [`*Tabla${name ? ` ${name}` : ''}*`, ...standings(state, name).map((r, i) => `${i + 1}. ${team[r.id]}: ${r.pts} pts (${r.g} G, ${r.p} P)`)].join('\n');
  }
  function bracketText(state, name) {
    const team = Object.fromEntries(state.teams.map((t) => [t.id, t.name])), b = bracket(state, name);
    const line = (t) => {
      const last = b.best === 1 && t.games.find(played), at = (id) => last.home === id ? last.hs : last.as;
      const score = last ? ` (${at(t.a)}-${at(t.b)})` : t.wa + t.wb ? ` (${t.wa}-${t.wb})` : '';
      return `${team[t.a] || 'Por definir'} vs ${team[t.b] || 'Por definir'}${score}${t.winner ? `, pasa ${team[t.winner]}` : ''}`;
    };
    return [`*Playoffs${name ? ` ${name}` : ''}*`, ...b.rounds.flatMap((r) => ['', `*${r.name}*`, ...r.ties.map(line)]), b.champion && `\nCampeón: ${team[b.champion]}`].filter((x) => x != null).join('\n');
  }

  // ---------- Leer texto (WhatsApp, Meta AI o dictado) ----------
  const WORDS = { una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
  const T = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(a\\.?\\s?m\\b\\.?|p\\.?\\s?m\\b\\.?|de la manana|de la tarde|de la noche|h(?:rs?|oras)?\\b\\.?)?';

  function minutesOf(h, m, suf) {
    let n = +h; const min = +(m || 0);
    if (n > 23 || min > 59) return null;
    const pm = suf && /^p|tarde|noche/.test(suf), am = suf && /^a|manana/.test(suf);
    if (pm && n < 12) n += 12;
    else if (am && n === 12) n = 0;
    else if (!suf && n >= 1 && n <= 6 && h[0] !== '0') n += 12; // "a las 4" es de la tarde
    return n * 60 + min;
  }
  function parseTime(text) {
    const p = plain(text).replace(/\b(una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/g, (w) => WORDS[w])
      .replace(/(\d{1,2}) y media/, '$1:30').replace(/^(?:a )?las? /, '').trim();
    const m = p.match(new RegExp(`^${T}\\s*$`));
    return m ? minutesOf(m[1], m[2], m[3]) : null;
  }
  function parseDate(text, today) {
    const p = plain(text).replace(/[.,]+$/, '').trim();
    const valid = (y, m, d) => { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? iso(x) : null; };
    const noYear = (m, d) => {
      const y = toDate(today).getFullYear(), r = valid(y, m, d);
      return r && r < addDays(today, -60) ? valid(y + 1, m, d) : r;
    };
    if (p === 'hoy') return today;
    if (p === 'manana') return addDays(today, 1);
    const wd = '(?:(?:el|este|proximo) )*(?:(?:domingo|lunes|martes|miercoles|jueves|viernes|sabado),? ?)?(?:el )?';
    let m = p.match(new RegExp(`^${wd}(\\d{4})-(\\d{1,2})-(\\d{1,2})$`));
    if (m) return valid(+m[1], m[2] - 1, +m[3]);
    m = p.match(new RegExp(`^${wd}(\\d{1,2})[/.-](\\d{1,2})(?:[/.-](\\d{2}|\\d{4}))?$`));
    if (m) return m[3] ? valid(m[3].length === 2 ? 2000 + +m[3] : +m[3], m[2] - 1, +m[1]) : noYear(m[2] - 1, +m[1]);
    m = p.match(new RegExp(`^${wd}(\\d{1,2})(?: de)? ([a-z]{3,10})(?:(?: del?)? (\\d{4}))?$`));
    if (m) {
      const month = m[2] === 'setiembre' ? 8 : MONTHS.findIndex((x) => x === m[2] || x.slice(0, 3) === m[2]);
      if (month >= 0) return m[3] ? valid(+m[3], month, +m[1]) : noYear(month, +m[1]);
    }
    m = p.match(/^(?:(?:el|este|proximo) )*(domingo|lunes|martes|miercoles|jueves|viernes|sabado)(?: (\d{1,2}))?$/);
    if (m) {
      const day = DAYS.findIndex((x) => plain(x) === m[1]);
      for (let i = 0; i < 62; i++) {
        const d = addDays(today, i);
        if (m[2] ? toDate(d).getDate() === +m[2] : weekday(d) === day) return d;
      }
    }
    return null;
  }

  const KEYS = 'sede|fecha|dia|liga|categoria|torneo|inicio|hora de inicio|hora|empieza|duracion|arbitros?|(?:tripleta|terna)(?:\\s+\\d{1,2}(?!\\d|[:.]\\d|\\s*(?:-|–|a)\\s*\\d))?|grupo\\s+\\d{1,2}|anotadora?|anota|mesa|equipos?|lugar|cancha|gimnasio';
  const VS = /\s+(?:vs?\.?|versus|contra)\s+/i;

  function lines(text) {
    const out = [];
    for (let raw of text.normalize('NFC').split(/\r?\n/)) {
      raw = raw.replace(/[\u200e\u200f\u202a-\u202e\ufeff*_]/g, '').replace(/[\u202f\u00a0]/g, ' ')
        // "[22/12/26, 9:41:02] Ana: " o "22/12/2026, 9:41 p. m. - Ana: "
        .replace(/^\[?\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?\s?m\.?)?\]?\s*(?:-\s*)?[^:]{1,60}:\s/i, '')
        .replace(/\s+coma\s+/gi, ', ').trim();
      // Dictado en una sola frase: "sede Norte fecha domingo inicio 9 partido Toros contra Leones"
      const marks = [...plain(raw).matchAll(/(^|\s)(sede|fecha|liga|inicio|duracion|arbitros|tripleta|anotadora?|anota|equipos|partido)(?=\s|:)/g)];
      if (marks.length >= 3) {
        const at = marks.map((m) => m.index + m[1].length);
        if (at[0] > 0) out.push(raw.slice(0, at[0]));
        at.forEach((a, i) => out.push(raw.slice(a, at[i + 1])));
      } else out.push(raw);
    }
    return out.map((l) => l.replace(/^\s*(?:[-•·▪]\s*|\d{1,2}[.)]\s+)/, '').replace(/[,;.\s]+$/, '').trim()).filter(Boolean);
  }

  function parseGame(line) {
    let s = line.replace(/^partido\s*\d*\s*[:.\-–]?\s*/i, ''), at = null, end = null;
    const p = plain(s);
    const range = p.match(new RegExp(`^(?:de )?${T}\\s*(?:-|–|a)\\s*${T}\\s*[:|\\-–]?\\s*`));
    const one = p.match(new RegExp(`^(?:a las? )?${T}\\s*[:|\\-–]?\\s*`));
    const tail = p.match(new RegExp(`[\\s,(\\-–]+(?:a las? )?${T}\\)?$`));
    if (range) {
      end = minutesOf(range[4], range[5], range[6]);
      at = minutesOf(range[1], range[2], range[3] || (range[6] && +range[1] <= +range[4] && +range[1] !== 12 && +range[4] !== 12 ? range[6] : ''));
      s = s.slice(range[0].length);
    } else if (one && (one[2] || one[3] || /^a las? /.test(p))) { at = minutesOf(one[1], one[2], one[3]); s = s.slice(one[0].length); }
    else if (tail && (tail[2] || tail[3] || /a las? \d/.test(tail[0]))) { at = minutesOf(tail[1], tail[2], tail[3]); s = s.slice(0, tail.index); }
    const t = s.split(VS).map((x) => x.trim());
    // "Toros 65 vs 58 Leones": solo es marcador si vienen los dos números
    let hs = null, as = null;
    if (t.length === 2) {
      const a = t[0].match(/^(.*\D)\s+(\d{1,3})$/), b = t[1].match(/^(\d{1,3})\s+(.*\D.*)$/);
      if (a && b) { t[0] = a[1].trim(); hs = +a[2]; as = +b[1]; t[1] = b[2].trim(); }
    }
    if (t.length !== 2 || t.some((x) => !x || x.length > 40) || same(t[0], t[1])) return null;
    return { home: t[0], away: t[1], at, end, ...(hs == null ? {} : { hs, as }) };
  }
  function names(rest, kind) {
    const parts = rest.split(/[,;/]/);
    if (kind === 'refs' || parts.length > 1) parts.push(...parts.pop().split(/\s+y\s+/i));
    return parts.map((x) => x.trim()).filter((x) => x && x.length <= 40);
  }

  function parseText(text, today) {
    const res = { sessions: [], teams: [], refs: [], unknown: [] };
    let cur = null, date = null, league = '', list = null, expect = null;
    const open = (venue) => { cur = { venue, date, league, start: null, dur: null, need: 3, scorer: false, crews: [{ at: null, refs: [], scorer: null }], teams: [], games: [] }; res.sessions.push(cur); };
    const setDate = (d) => {
      date = d;
      if (cur && !cur.games.length && !cur.teams.length) cur.date = d;
      else if (cur && cur.date !== d) open(cur.venue); // otra fecha en la misma sede
    };
    const addNames = (kind, rest) => {
      for (const n of names(rest, kind)) {
        if (kind === 'refs') { if (plain(n) === 'por definir') continue; res.refs.push(n); if (cur) cur.crews.at(-1).refs.push(n); }
        else { res.teams.push({ name: n, league }); if (cur) cur.teams.push(n); }
      }
    };
    // "Árbitros 9 a 3: ..." o "Tripleta 2: ..." abre otro grupo si el actual ya tiene gente.
    const startCrew = (rest, single) => {
      const m = plain(rest).match(new RegExp(`^\\(?(?:de )?(?:las? )?${T}\\s*(?:-|–|a)\\s*(?:las? )?${T}\\)?\\s*[:,\\-–]?\\s*`));
      if (cur) {
        const last = cur.crews.at(-1);
        if (!single && (last.refs.length || last.scorer || (m && last.at != null))) cur.crews.push({ at: null, refs: [], scorer: null });
        if (m) cur.crews.at(-1).at = minutesOf(m[1], m[2], m[3]);
      }
      return m ? rest.slice(m[0].length) : rest;
    };
    const handle = (key, rest, line) => {
      if (key === 'venue') open(rest);
      else if (key === 'date') { const d = parseDate(rest, today); if (d) setDate(d); else res.unknown.push(line); }
      else if (key === 'league') {
        league = rest;
        if (cur && !cur.games.length && !cur.teams.length) cur.league = rest;
      } else if (key === 'start') {
        const t = parseTime(rest);
        if (t == null) res.unknown.push(line);
        else { if (!cur) open('Sede sin nombre'); cur.start = t; }
      } else if (key === 'dur') {
        const n = parseInt(rest, 10), min = /hora/.test(plain(rest)) ? (n || 1) * 60 : n;
        if (min >= 10 && min <= 240 && cur) cur.dur = min; else res.unknown.push(line);
      } else if (key === 'scorer') {
        const [n] = names(rest, 'refs');
        if (!n) return;
        res.refs.push(n);
        if (cur) { cur.scorer = true; cur.crews.at(-1).scorer = n; }
      } else if (/^\d+$/.test(rest)) {
        if (key === 'refs' && cur && +rest >= 1 && +rest <= 20) cur.need = +rest; else res.unknown.push(line);
      } else { list = key; addNames(key, rest); }
    };
    for (const line of lines(text)) {
      const p = plain(line);
      if (VS.test(line)) {
        const g = parseGame(line);
        if (g) { if (!cur) open('Sede sin nombre'); cur.games.push(g); } else res.unknown.push(line);
        list = expect = null; continue;
      }
      const k = p.match(new RegExp(`^(${KEYS})(?=$|[\\s:])\\s*[:\\-–]?\\s*`));
      if (k) {
        list = expect = null;
        const w = k[1], colon = /[:\-–]\s*$/.test(k[0]);
        const key = /^(sede|lugar|cancha|gimnasio)$/.test(w) ? 'venue' : /^(fecha|dia)$/.test(w) ? 'date' : /^(liga|categoria|torneo)$/.test(w) ? 'league'
          : w === 'duracion' ? 'dur' : /^(arb|trip|terna|grupo)/.test(w) ? 'refs' : /^(anota|mesa)/.test(w) ? 'scorer' : /^equ/.test(w) ? 'teams' : 'start';
        // "Gimnasio Municipal" es el nombre completo de la sede
        let rest = /^(cancha|gimnasio)$/.test(w) && !colon ? line : line.slice(k[0].length).trim();
        if (key === 'refs' && !/^\d+$/.test(rest)) rest = startCrew(rest, w === 'arbitro');
        if (rest) handle(key, rest, line);
        else if (key === 'refs' || key === 'teams') list = key;
        else expect = key;
        continue;
      }
      if (expect) { const e = expect; expect = null; handle(e, line, line); continue; }
      const d = parseDate(line, today);
      if (d) { list = null; setDate(d); continue; }
      const t = parseTime(line);
      if (t != null && cur && !cur.games.length && !/^\d+$/.test(p)) { cur.start = t; list = null; continue; }
      if (list) { addNames(list, line); continue; }
      res.unknown.push(line);
    }
    const sunday = addDays(today, (7 - weekday(today)) % 7);
    for (const s of res.sessions) {
      s.guessed = !s.date;
      s.date = s.date || sunday;
      if (!s.games.length) // solo vino la lista de equipos: se enfrentan en el orden dado
        for (let i = 0; i + 1 < s.teams.length; i += 2) s.games.push({ home: s.teams[i], away: s.teams[i + 1], at: null, end: null });
      s.rest = s.teams.length % 2 && s.games.length === (s.teams.length - 1) / 2 ? s.teams[s.teams.length - 1] : null;
      let prev = null, gap = null;
      for (const g of s.games) {
        if (g.at == null) { prev = null; continue; }
        if (prev != null && g.at < prev && g.at < 720) g.at += 720; // 12:00, luego "1:00"
        if (g.end != null && g.end <= g.at) g.end += 720;
        if (prev != null && g.at > prev) gap = gap == null ? g.at - prev : Math.min(gap, g.at - prev);
        prev = g.at;
      }
      const ranged = s.games.find((g) => g.end != null);
      const dur = s.dur || (ranged ? ranged.end - ranged.at : gap) || 60;
      s.dur = dur >= 10 && dur <= 240 ? dur : 60;
      const first = (s.games.length ? s.games[0].at : null) ?? s.start ?? s.crews[0].at;
      s.start = toHHMM(first ?? 540);
      let next = toMin(s.start);
      for (const g of s.games) {
        const at = g.at ?? next;
        if (at === next) g.at = null;
        delete g.end;
        next = at + s.dur;
      }
      s.crews[0].at = null; // el primer grupo entra con el primer partido
      let from = toMin(s.start);
      for (const c of s.crews) if (c.at != null) { if (c.at < from) c.at += 720; from = c.at; }
      const auto = crews({ ...s, crews: s.crews.map((c) => ({ ...c, at: null })) });
      s.crews.forEach((c, i) => { if (c.at === auto[i].start) c.at = null; });
    }
    return res;
  }

  // Texto que trae un enlace "#importar=...": "~" separa líneas y "+" son espacios.
  function linkText(hash) {
    const m = /^#importar=(.+)/s.exec(hash);
    if (!m) return null;
    const raw = m[1].replace(/\+/g, ' ');
    let text = raw;
    try { text = decodeURIComponent(raw); } catch { /* venía sin codificar */ }
    return text.replace(/~/g, '\n').slice(0, 20000);
  }

  // Suma lo leído a los datos; no duplica equipos, árbitros, sedes ni partidos.
  function applyImport(state, parsed, uid) {
    const next = structuredClone(state);
    const refId = (name) => {
      let r = next.refs.find((x) => same(x.name, name));
      if (!r) next.refs.push(r = { id: uid(), name, active: true, off: [] });
      return r.id;
    };
    const teamId = (name, league) => {
      let t = next.teams.find((x) => same(x.name, name) && (!league || same(x.league, league)));
      if (!t) {
        const known = next.teams.find((x) => same(x.league, league || ''));
        next.teams.push(t = { id: uid(), name, league: known ? known.league : league || '' });
      }
      return t.id;
    };
    parsed.refs.forEach(refId);
    parsed.teams.forEach((t) => teamId(t.name, t.league));
    for (const p of parsed.sessions) {
      let s = next.sessions.find((x) => x.date === p.date && same(x.venue, p.venue));
      const fresh = !s;
      if (fresh) next.sessions.push(s = { id: uid(), venue: p.venue, date: p.date, league: p.league, start: p.start, dur: p.dur, need: p.need, scorer: false, crews: [], games: [] });
      p.crews.forEach((c, i) => {
        const here = () => s.crews.flatMap(members);
        const refs = c.refs.map(refId).filter((id, k, a) => a.indexOf(id) === k && (fresh || !here().includes(id)));
        const who = c.scorer ? refId(c.scorer) : null;
        if (!s.crews[i]) {
          if (!fresh && !refs.length && !who) return;
          s.crews.push({ at: c.at, refs: [], scorer: null });
        }
        const crew = s.crews[Math.min(i, s.crews.length - 1)];
        crew.refs.push(...refs.filter((id) => id !== who));
        if (who && !crew.scorer && !here().includes(who)) { crew.scorer = who; s.scorer = true; }
        s.need = Math.max(s.need, crew.refs.length);
      });
      let t = toMin(p.start);
      for (const g of p.games) {
        const start = g.at ?? t; t = start + p.dur;
        const home = teamId(g.home, p.league), away = teamId(g.away, p.league);
        const old = s.games.find((x) => [x.home, x.away].includes(home) && [x.home, x.away].includes(away));
        if (old) { // ya estaba: solo se le pone el marcador
          if (g.hs != null) { delete old.df; [old.hs, old.as] = old.home === home ? [g.hs, g.as] : [g.as, g.hs]; }
          continue;
        }
        s.games.push({ id: uid(), home, away, at: fresh ? g.at : start, ...(g.hs == null ? {} : { hs: g.hs, as: g.as }) });
      }
    }
    return next;
  }

  const api = { linkText, setDefault, played, swapTeam, swapGames, leagueOf, leagueGames, standings, weeksPlayed, bracket, pendingTies, tableText, bracketText, crews, members, hours, missing, DAYS, iso, toDate, addDays, weekday, monday, longDate, toMin, toHHMM, clock, same, schedule, span, inWeek, makeGames, blocker, refLoad, assignRefs, warnings, sessionText, parseTime, parseDate, parseText, applyImport };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(globalThis);
