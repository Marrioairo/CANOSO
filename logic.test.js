const test = require('node:test');
const assert = require('node:assert');
const L = require('./logic.js');

const all = [0, 1, 2, 3, 4, 5, 6];
const base = () => ({
  people: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), off: [], max: 0 })),
  places: [{ id: 'x', name: 'X', need: 1 }, { id: 'y', name: 'Y', need: 1 }],
  shifts: [{ id: 'm', name: 'Mañana', start: '08:00', end: '14:00', days: all },
           { id: 't', name: 'Tarde', start: '14:00', end: '20:00', days: all }],
});

test('reparto completo, sin avisos y equilibrado', () => {
  const s = base(), w = L.autoFill(s, {});
  assert.deepEqual(L.warnings(s, w), []);
  const h = Object.values(L.personLoad(s, w)).map((l) => l.hours);
  assert.ok(Math.max(...h) - Math.min(...h) <= 6);
});
test('respeta días libres, máximo de horas y lo puesto a mano', () => {
  const s = base();
  s.people[0].off = [0]; s.people[1].max = 12;
  const manual = { '0|m|x': ['c'] };
  const w = L.autoFill(s, manual);
  assert.deepEqual(w['0|m|x'], ['c']);
  assert.deepEqual(manual, { '0|m|x': ['c'] });
  assert.ok(L.personLoad(s, w).b.hours <= 12);
  assert.ok(!L.warnings(s, w).some((x) => x.type === 'error'));
});
test('avisa de coincidencias, día libre y huecos', () => {
  const s = base(); s.people[0].off = [0];
  const t = L.warnings(s, { '0|m|x': ['a'], '0|m|y': ['a'] });
  assert.ok(t.some((x) => /coincide/.test(x.text)));
  assert.ok(t.some((x) => /tiene libre/.test(x.text)));
  assert.ok(t.some((x) => x.text === 'Lunes: faltan 2 personas.'));
});
test('turno nocturno choca con el de la mañana siguiente', () => {
  const s = base();
  s.shifts.push({ id: 'n', name: 'Noche', start: '22:00', end: '09:00', days: all });
  assert.equal(L.hours(s.shifts[2]), 11);
  assert.ok(L.warnings(s, { '0|n|x': ['a'], '1|m|x': ['a'] }).some((x) => /coincide/.test(x.text)));
});
test('un turno no aparece los días que no se trabaja; CSV seguro', () => {
  const s = base(); s.shifts[0].days = [0]; s.people[0].name = '=1+1';
  assert.equal(L.slots(s, {}).length, 2 + 14);
  assert.ok(L.csv(s, { '0|m|x': ['a'] }).includes(`"'=1+1"`));
});
