import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refuseUntil, activeRefusals, isRefused, addRefusal, removeRefusal } from '../www/js/refuse.js';

const at = s => new Date(s).getTime();

test('an hour, a month and a year from now', () => {
  const now = at('2026-12-06T14:30:00');
  assert.equal(refuseUntil('hour', now), at('2026-12-06T15:30:00'));
  assert.equal(refuseUntil('month', now), at('2027-01-06T14:30:00'));
  assert.equal(refuseUntil('year', now), at('2027-12-06T14:30:00'));
});

test('a month from the 31st stops at the end of a shorter month', () => {
  assert.equal(refuseUntil('month', at('2027-01-31T09:00:00')), at('2027-02-28T09:00:00'));
  assert.equal(refuseUntil('year', at('2028-02-29T09:00:00')), at('2029-02-28T09:00:00'));
});

test('an unknown period throws', () => {
  assert.throws(() => refuseUntil('week', 0));
});

test('refusals expire, and refusing again replaces the old one', () => {
  const now = at('2026-12-06T14:30:00');
  let list = addRefusal([], 'fpA', 'Sam QXZ', 'hour', now);
  list = addRefusal(list, 'fpB', 'Lee ABC', 'year', now);
  assert.equal(isRefused(list, 'fpA', now), true);
  assert.equal(isRefused(list, 'fpC', now), false);
  assert.equal(isRefused(list, 'fpA', at('2026-12-06T15:31:00')), false);
  assert.deepEqual(activeRefusals(list, at('2026-12-06T15:31:00')).map(r => r.fp), ['fpB']);
  list = addRefusal(list, 'fpA', 'Sam QXZ', 'month', now);
  assert.equal(list.filter(r => r.fp === 'fpA').length, 1);
  assert.equal(list.find(r => r.fp === 'fpA').until, at('2027-01-06T14:30:00'));
});

test('undo removes only that person', () => {
  const now = 0;
  const list = removeRefusal(addRefusal(addRefusal([], 'a', 'A', 'hour', now), 'b', 'B', 'hour', now), 'a');
  assert.deepEqual(list.map(r => r.fp), ['b']);
});

test('a damaged saved list reads as empty', () => {
  assert.deepEqual(activeRefusals(null, 0), []);
  assert.deepEqual(activeRefusals([{fp:5}, 'x', {fp:'a', until:'soon'}], 0), []);
});
