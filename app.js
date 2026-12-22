const { DAYS, key, hours, slots, personLoad, blocker, autoFill, warnings, csv } = Logic;
const $ = (s) => document.querySelector(s);
const STORE = 'organizador-horarios-v1';
const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const example = () => ({
  demo: true, weeks: {},
  people: ['Ana', 'Bruno', 'Carla', 'Diego', 'Elena', 'Fabián', 'Gabriela', 'Hugo'].map((name, i) => ({ id: uid(), name, off: [i % 7], max: 48 })),
  places: [['Entrada', 1], ['Mostrador', 2], ['Almacén', 1]].map(([name, need]) => ({ id: uid(), name, need })),
  shifts: [['Mañana', '08:00', '14:00'], ['Tarde', '14:00', '20:00']].map(([name, start, end]) => ({ id: uid(), name, start, end, days: [0, 1, 2, 3, 4, 5] })),
});
const empty = () => ({ demo: false, weeks: {}, people: [], places: [], shifts: [] });

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && s.weeks && [s.people, s.places, s.shifts].every(Array.isArray)) return s;
  } catch { /* datos ilegibles o almacenamiento bloqueado */ }
  return example();
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); $('#saveError').hidden = true; }
  catch { $('#saveError').hidden = false; }
}

let state = load();
let highlighted = null;
let monday = startOfWeek(new Date());
let selDay = (new Date().getDay() + 6) % 7;

function startOfWeek(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); }
function dateOf(day) { return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day); }
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const week = () => state.weeks[iso(monday)] || {};
function setWeek(w) { state.weeks[iso(monday)] = w; save(); renderSchedule(); }

function renderSchedule() {
  $('#demo').hidden = !state.demo;
  const fmt = (d, o) => d.toLocaleDateString('es', o);
  $('#weekLabel').textContent = `${fmt(monday, { day: 'numeric', month: 'short' })} – ${fmt(dateOf(6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  $('#dayPicker').innerHTML = LETTERS.map((l, d) => `<button data-pick="${d}" aria-label="${DAYS[d]}" aria-pressed="${d === selDay}">${l}</button>`).join('');

  const w = week(), loads = personLoad(state, w), warns = warnings(state, w);
  const bySlot = Object.fromEntries(slots(state, w).map((s) => [s.key, s]));
  const names = Object.fromEntries(state.people.map((p) => [p.id, p.name]));
  const bad = new Set(warns.flatMap((x) => x.keys.map((k) => `${k}#${x.person}`)));
  const cls = (d, extra = '') => `data-day class="${d === selDay ? 'sel ' : ''}${extra}"`;
  const ready = state.people.length && state.places.length && state.shifts.length;

  if (!ready) $('#grid').innerHTML = '<p style="padding:24px;margin:0">Para armar el horario, agrega al menos una persona, un lugar y un turno en las secciones de arriba.</p>';
  else {
    const now = iso(new Date());
    let h = '<table><thead><tr><th>Lugar</th>' + DAYS.map((n, d) => `<th scope="col" ${cls(d, iso(dateOf(d)) === now ? 'now' : '')}>${n}<span>${fmt(dateOf(d), { day: 'numeric', month: 'short' })}</span></th>`).join('') + '</tr></thead><tbody>';
    for (const sh of state.shifts) {
      h += `<tr class="shift"><th colspan="8">${esc(sh.name)}<span>${sh.start} a ${sh.end}</span></th></tr>`;
      for (const pl of state.places) {
        h += `<tr><th scope="row">${esc(pl.name)}<small>${pl.need} ${pl.need === 1 ? 'persona' : 'personas'}</small></th>`;
        for (let d = 0; d < 7; d++) {
          const s = bySlot[key(d, sh.id, pl.id)];
          if (!s) { h += `<td ${cls(d, 'off')} aria-label="No se trabaja"></td>`; continue; }
          const miss = pl.need - s.people.length;
          h += `<td ${cls(d, miss > 0 ? 'gap' : '')}>` + s.people.map((id) =>
            `<div class="chip ${bad.has(`${s.key}#${id}`) ? 'bad' : ''} ${id === highlighted ? 'mark' : ''}"><span>${esc(names[id])}</span><button data-remove="${id}" data-slot="${s.key}" aria-label="Quitar a ${esc(names[id])}">×</button></div>`).join('');
          h += `<select data-add="${s.key}" aria-label="Asignar en ${esc(pl.name)}, ${DAYS[d]}, ${esc(sh.name)}"><option value="">${miss > 0 ? `+ Falta${miss > 1 ? 'n' : ''} ${miss}` : '+ Agregar'}</option>`;
          for (const p of state.people) if (!s.people.includes(p.id)) {
            const why = blocker(p, s, loads);
            h += `<option value="${p.id}">${esc(p.name)}${why ? ` (${why})` : ''}</option>`;
          }
          h += '</select></td>';
        }
        h += '</tr>';
      }
    }
    $('#grid').innerHTML = h + '</tbody></table>';
  }
  $('#warnings').innerHTML = !ready ? '<li>Todavía no hay horario.</li>' : warns.map((x) => `<li class="${x.type}">${esc(x.text)}</li>`).join('') || '<li>Todo cubierto y sin conflictos.</li>';
  $('#load').innerHTML = state.people.map((p) => `<li><button data-mark="${p.id}" aria-pressed="${p.id === highlighted}"><span>${esc(p.name)}</span><span>${+loads[p.id].hours.toFixed(1)}${p.max ? ` / ${p.max}` : ''} h</span></button></li>`).join('');
}

const dayBoxes = (field, picked, legend) => `<fieldset><legend>${legend}</legend>${LETTERS.map((l, d) => `<label><input type="checkbox" data-field="${field}" value="${d}" aria-label="${DAYS[d]}" ${picked.includes(d) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>`;
const nameBox = (x) => `<label class="name">Nombre<input data-field="name" maxlength="60" value="${esc(x.name)}"></label>`;
const FORMS = {
  personas: { list: 'people', title: 'Personas', hint: 'Marca los días libres. Deja el máximo en 0 si no hay límite de horas.', add: 'Agregar persona',
    make: () => ({ name: 'Persona nueva', off: [], max: 0 }),
    row: (p) => nameBox(p) + dayBoxes('off', p.off, 'Días libres') + `<label>Máx. h/semana<input type="number" min="0" max="168" data-field="max" value="${p.max}"></label>` },
  lugares: { list: 'places', title: 'Lugares', hint: 'Indica cuánta gente hace falta en cada turno.', add: 'Agregar lugar',
    make: () => ({ name: 'Lugar nuevo', need: 1 }),
    row: (p) => nameBox(p) + `<label>Personas<input type="number" min="1" max="99" data-field="need" value="${p.need}"></label>` },
  turnos: { list: 'shifts', title: 'Turnos', hint: 'Marca los días en que se trabaja cada turno. Si termina antes de la hora de inicio, se cuenta hasta el día siguiente.', add: 'Agregar turno',
    make: () => ({ name: 'Turno nuevo', start: '08:00', end: '14:00', days: [0, 1, 2, 3, 4] }),
    row: (s) => nameBox(s) + `<label>Inicio<input type="time" data-field="start" value="${s.start}"></label><label>Fin<input type="time" data-field="end" value="${s.end}"></label>` + dayBoxes('days', s.days, 'Días de trabajo') },
};
function renderForm(tab) {
  const f = FORMS[tab];
  $(`#${tab}`).innerHTML = `<div class="form"><h2>${f.title}</h2><p class="hint">${f.hint}</p>${state[f.list].map((x) => `<div class="row" data-id="${x.id}">${f.row(x)}<button data-delete>Eliminar</button></div>`).join('')}<button class="primary" data-new>${f.add}</button></div>`;
}

for (const tab in FORMS) {
  const f = FORMS[tab], el = $(`#${tab}`);
  el.addEventListener('change', (e) => {
    const t = e.target, field = t.dataset.field;
    const item = state[f.list].find((x) => x.id === t.closest('[data-id]').dataset.id);
    if (t.type === 'checkbox') {
      const d = +t.value;
      item[field] = t.checked ? [...item[field], d].sort() : item[field].filter((x) => x !== d);
    } else if (t.type === 'number') {
      item[field] = Math.min(+t.max, Math.max(+t.min, Math.round(+t.value) || 0));
      t.value = item[field];
    } else if (t.value.trim()) item[field] = t.value.trim();
    else t.value = item[field]; // no se admite vacío
    state.demo = false; save(); renderSchedule();
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) {
      state[f.list].push({ id: uid(), ...f.make() });
      state.demo = false; save(); renderForm(tab); renderSchedule();
      [...el.querySelectorAll('.name input')].pop().select();
    } else if (e.target.closest('[data-delete]')) {
      const id = e.target.closest('[data-id]').dataset.id;
      const item = state[f.list].find((x) => x.id === id);
      if (!confirm(`¿Eliminar "${item.name}"? También se quitará de todas las semanas.`)) return;
      state[f.list] = state[f.list].filter((x) => x.id !== id);
      for (const w of Object.values(state.weeks)) for (const k in w) {
        if (tab === 'personas') w[k] = w[k].filter((x) => x !== id);
        else if (k.split('|').includes(id)) delete w[k];
      }
      if (highlighted === id) highlighted = null;
      state.demo = false; save(); renderForm(tab); renderSchedule();
    }
  });
}

function show(tab) {
  document.querySelectorAll('main > section').forEach((s) => { s.hidden = s.id !== tab; });
  document.querySelectorAll('[data-tab]').forEach((b) => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}
$('nav').addEventListener('click', (e) => { if (e.target.dataset.tab) show(e.target.dataset.tab); });

$('#grid').addEventListener('change', (e) => {
  const k = e.target.dataset.add;
  if (!k || !e.target.value) return;
  setWeek({ ...week(), [k]: [...(week()[k] || []), e.target.value] });
  $(`[data-add="${k}"]`).focus();
});
$('#grid').addEventListener('click', (e) => {
  const { remove, slot } = e.target.dataset;
  if (!remove) return;
  setWeek({ ...week(), [slot]: week()[slot].filter((x) => x !== remove) });
  $(`[data-add="${slot}"]`).focus();
});
$('#load').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mark]');
  if (!b) return;
  highlighted = highlighted === b.dataset.mark ? null : b.dataset.mark;
  renderSchedule(); $(`[data-mark="${b.dataset.mark}"]`).focus();
});
$('#dayPicker').addEventListener('click', (e) => {
  if (!e.target.dataset.pick) return;
  selDay = +e.target.dataset.pick; renderSchedule(); $(`[data-pick="${selDay}"]`).focus();
});
const move = (n) => { monday = dateOf(n); renderSchedule(); };
$('#prev').onclick = () => move(-7);
$('#next').onclick = () => move(7);
$('#today').onclick = () => { monday = startOfWeek(new Date()); renderSchedule(); };
$('#auto').onclick = () => setWeek(autoFill(state, week()));
$('#clear').onclick = () => { if (confirm('¿Vaciar todas las asignaciones de esta semana?')) setWeek({}); };
$('#print').onclick = () => print();
$('#csv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv(state, week())], { type: 'text/csv;charset=utf-8' }));
  a.download = `horario-${iso(monday)}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#reset').onclick = () => {
  if (!confirm('¿Borrar los datos de ejemplo y empezar desde cero?')) return;
  state = empty(); highlighted = null; save(); Object.keys(FORMS).forEach(renderForm); renderSchedule(); show('personas');
};

Object.keys(FORMS).forEach(renderForm);
renderSchedule();
show('horario');
