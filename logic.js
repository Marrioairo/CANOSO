// Reglas del horario, sin nada de interfaz (se prueban con: node --test)
(function (root) {
  const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const key = (day, shiftId, placeId) => `${day}|${shiftId}|${placeId}`;
  const minutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

  // Un turno que termina antes o a la misma hora que empieza acaba al día siguiente.
  function span(day, shift) {
    const start = day * 1440 + minutes(shift.start);
    let end = day * 1440 + minutes(shift.end);
    if (end <= start) end += 1440;
    return { start, end };
  }
  const hours = (shift) => { const s = span(0, shift); return (s.end - s.start) / 60; };

  // Todos los puestos de la semana: día + turno + lugar.
  function slots(state, week) {
    const out = [];
    for (let day = 0; day < 7; day++)
      for (const shift of state.shifts) if (shift.days.includes(day))
        for (const place of state.places) {
          const k = key(day, shift.id, place.id);
          out.push({ day, shift, place, key: k, people: week[k] || [] });
        }
    return out;
  }

  function personLoad(state, week) {
    const load = {};
    for (const p of state.people) load[p.id] = { hours: 0, items: [], places: {} };
    for (const s of slots(state, week)) for (const id of s.people) {
      const l = load[id];
      if (!l) continue;
      l.hours += hours(s.shift);
      l.items.push({ ...span(s.day, s.shift), slot: s });
      l.places[s.place.id] = (l.places[s.place.id] || 0) + 1;
    }
    return load;
  }

  const overlaps = (a, b) => a.start < b.end && b.start < a.end;

  // Motivo por el que alguien no debería ir a un puesto, o null si puede.
  function blocker(person, slot, load) {
    if (slot.people.includes(person.id)) return 'ya está aquí';
    if (person.off.includes(slot.day)) return 'día libre';
    const sp = span(slot.day, slot.shift);
    if (load[person.id].items.some((i) => overlaps(i, sp))) return 'ocupado/a';
    if (person.max && load[person.id].hours + hours(slot.shift) > person.max) return 'máximo de horas';
    return null;
  }

  // Llena los huecos sin tocar lo ya asignado: primero quien lleva menos horas
  // y, a igualdad, quien ha estado menos veces en ese lugar.
  function autoFill(state, week) {
    const next = {};
    for (const k in week) next[k] = [...week[k]];
    const load = personLoad(state, next);
    for (const slot of slots(state, next)) {
      while (slot.people.length < slot.place.need) {
        const free = state.people.filter((p) => !blocker(p, slot, load));
        if (!free.length) break;
        const times = (p) => load[p.id].places[slot.place.id] || 0;
        free.sort((a, b) => load[a.id].hours - load[b.id].hours || times(a) - times(b));
        const id = free[0].id;
        slot.people = next[slot.key] = [...slot.people, id];
        load[id].hours += hours(slot.shift);
        load[id].items.push({ ...span(slot.day, slot.shift), slot });
        load[id].places[slot.place.id] = times(free[0]) + 1;
      }
    }
    return next;
  }

  function warnings(state, week) {
    const out = [];
    const load = personLoad(state, week);
    for (const p of state.people) {
      const { items, hours: h } = load[p.id];
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++)
        if (overlaps(items[i], items[j])) {
          const a = items[i].slot, b = items[j].slot;
          out.push({ type: 'error', keys: [a.key, b.key], person: p.id,
            text: `${p.name} coincide en ${a.place.name} (${DAYS[a.day]}, ${a.shift.name}) y ${b.place.name} (${DAYS[b.day]}, ${b.shift.name}).` });
        }
      for (const i of items) if (p.off.includes(i.slot.day))
        out.push({ type: 'error', keys: [i.slot.key], person: p.id,
          text: `${p.name} tiene libre el ${DAYS[i.slot.day].toLowerCase()} y está en ${i.slot.place.name}.` });
      if (p.max && h > p.max)
        out.push({ type: 'error', keys: [], person: p.id, text: `${p.name} suma ${h} h y su máximo es ${p.max} h.` });
    }
    const missing = Array(7).fill(0);
    for (const s of slots(state, week)) missing[s.day] += Math.max(0, s.place.need - s.people.length);
    missing.forEach((n, d) => {
      if (n) out.push({ type: 'gap', keys: [], text: `${DAYS[d]}: ${n === 1 ? 'falta 1 persona' : `faltan ${n} personas`}.` });
    });
    return out;
  }

  function csv(state, week) {
    const name = Object.fromEntries(state.people.map((p) => [p.id, p.name]));
    // El apóstrofo evita que Excel interprete un nombre como fórmula.
    const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = [['Día', 'Turno', 'Inicio', 'Fin', 'Lugar', 'Personas', 'Faltan']];
    for (const s of slots(state, week))
      rows.push([DAYS[s.day], s.shift.name, s.shift.start, s.shift.end, s.place.name,
        s.people.map((id) => name[id]).join(', '), Math.max(0, s.place.need - s.people.length)]);
    return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }

  const api = { DAYS, key, hours, slots, personLoad, blocker, autoFill, warnings, csv };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(globalThis);
