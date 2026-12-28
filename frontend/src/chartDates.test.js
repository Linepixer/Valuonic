import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateAxisProps, lastYearDays, toIsoDate, toLocalDate } from './chartDates.js';

test('the empty chart covers every day of the last year, up to today', () => {
  const days = lastYearDays(new Date(2026, 11, 27, 23, 30));
  assert.equal(days.length, 366);
  assert.equal(days[0], '2025-12-27');
  assert.equal(days.at(-1), '2026-12-27');
  assert.ok(days.every((day, i) => i === 0 || Math.round((toLocalDate(day) - toLocalDate(days[i - 1])) / 86400000) === 1));
});

test('the empty chart does not skip the leap day', () => {
  assert.deepEqual(lastYearDays(new Date(2028, 2, 1)).slice(-3), ['2028-02-28', '2028-02-29', '2028-03-01']);
});

const history = (from, count) => {
  const start = toLocalDate(from);
  return Array.from({ length: count }, (_, i) => ({
    date: toIsoDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)),
  }));
};

test('up to a year of history is labelled by day', () => {
  for (const data of [[], history('2026-10-20', 69), history('2025-12-27', 366)]) {
    const { ticks, tickFormatter } = dateAxisProps(data);
    assert.equal(ticks, undefined);
    assert.match(tickFormatter('2026-10-20'), /^20 oct/);
  }
});

test('a longer history never repeats a month', () => {
  const { ticks, tickFormatter } = dateAxisProps(history('2025-11-10', 413));
  const labels = ticks.map(tickFormatter);
  assert.equal(labels.length, 14);
  assert.equal(new Set(labels).size, 14);
  assert.deepEqual(ticks.slice(0, 2), ['2025-11-10', '2025-12-01']);
});
