import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustForSplits, visibleSplits } from './splits.js';

const point = (date, usd) => ({ date, price_usd: usd, price_ars: usd * 1000 });
const HISTORY = [point('2026-05-27', 39), point('2026-05-28', 39), point('2026-05-29', 13), point('2026-06-01', 13)];
const SPLIT = { date: '2026-05-29', type: 'split', ratio: 3 };

test('prices before the split are divided by its ratio, from that day on they are not', () => {
  assert.deepEqual(adjustForSplits(HISTORY, [SPLIT]).map(p => p.price_usd), [13, 13, 13, 13]);
  assert.deepEqual(adjustForSplits(HISTORY, [SPLIT]).map(p => p.price_ars), [13000, 13000, 13000, 13000]);
});

test('several splits add up', () => {
  const later = { date: '2026-06-01', type: 'stock_split', ratio: 2 };
  assert.deepEqual(adjustForSplits(HISTORY, [SPLIT, later]).map(p => p.price_usd), [6.5, 6.5, 6.5, 13]);
});

test('without splits the history stays as it is', () => {
  assert.deepEqual(adjustForSplits(HISTORY, []), HISTORY);
  assert.deepEqual(adjustForSplits(HISTORY), HISTORY);
});

test('a split is marked only when the prices before it are on screen', () => {
  assert.deepEqual(visibleSplits(HISTORY, [SPLIT]), [SPLIT]);
  assert.deepEqual(visibleSplits(HISTORY.slice(2), [SPLIT]), []);
  assert.deepEqual(visibleSplits(HISTORY.slice(0, 2), [SPLIT]), []);
});

test('a split on a day without a price is marked on the next one', () => {
  assert.equal(visibleSplits(HISTORY, [{ ...SPLIT, date: '2026-05-30' }])[0].date, '2026-06-01');
});
