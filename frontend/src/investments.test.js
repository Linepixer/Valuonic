import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investmentPace, monthlyNetInvestment, portfolioShares, transactionValues } from './investments.js';

const TODAY = new Date(2026, 11, 26);

const tx = (month, total, extra = {}) => ({
  timestamp: `${month}-15T15:00:00Z`, type: 'Compra', ticker: 'SPY', operated_currency: 'USD',
  quantity: '1', price_per_unit: String(total), total_value: String(total), exchange_rate: '1000', ...extra,
});

const pace = (transactions) => investmentPace(monthlyNetInvestment(transactions, 'USD', TODAY), TODAY);

test('idle months count in the average', () => {
  // 1200 in a single month out of the last 12 complete ones, which are Dec 2025 to Nov 2026.
  assert.deepEqual(pace([tx('2025-01', 5000), tx('2026-03', 1200)]), { average: 100, months: 12 });
});

test('the month in progress and anything older than 12 months stay out', () => {
  assert.deepEqual(pace([tx('2025-11', 9000), tx('2025-12', 1200), tx('2026-12', 9000)]), { average: 100, months: 12 });
});

test('a short history is averaged over its own months', () => {
  assert.deepEqual(pace([tx('2026-09', 300)]), { average: 100, months: 3 });
});

test('with nothing but the current month, that month is the pace', () => {
  assert.deepEqual(pace([tx('2026-12', 300)]), { average: 300, months: 0 });
});

test('sales subtract and the pace never goes below zero', () => {
  assert.equal(pace([tx('2026-10', 500), tx('2026-11', 300, { type: 'Venta' })]).average, 100);
  assert.equal(pace([tx('2026-11', 300, { type: 'Venta' })]).average, 0);
});

test('no operations, no pace', () => {
  assert.deepEqual(pace([]), { average: 0, months: 0 });
  assert.deepEqual(pace([tx('2026-11', 10, { type: 'Intereses' })]), { average: 0, months: 0 });
});

test('every calendar month is listed, with zeros', () => {
  const months = monthlyNetInvestment([tx('2026-08', 100), tx('2026-11', 50)], 'USD', TODAY);
  assert.deepEqual(months.map(m => [m.key, m.amount]), [['2026-08', 100], ['2026-09', 0], ['2026-10', 0], ['2026-11', 50], ['2026-12', 0]]);
});

test('dollars bought with pesos count as those dollars', () => {
  const usd = tx('2026-07', 1678600, { ticker: 'USD', operated_currency: 'ARS', quantity: '1100', price_per_unit: '1526', exchange_rate: '1505' });
  assert.deepEqual(transactionValues(usd, 'USD'), { price: 1, total: 1100 });
  assert.deepEqual(transactionValues(usd, 'ARS'), { price: 1526, total: 1678600 });
});

test('other assets convert at the rate of their day', () => {
  const spy = tx('2026-07', 20000, { operated_currency: 'ARS', quantity: '2', price_per_unit: '10000' });
  assert.deepEqual(transactionValues(spy, 'USD'), { price: 10, total: 20 });
  assert.deepEqual(transactionValues(tx('2026-07', 5), 'ARS'), { price: 5000, total: 5000 });
});

test('old cash interest keeps its amount in the unit price', () => {
  const interest = tx('2026-07', 0, { type: 'Intereses', quantity: '0', price_per_unit: '0.33' });
  assert.equal(transactionValues(interest, 'USD').total, 0.33);
});

test('portfolio shares follow the currency on screen', () => {
  // The same USD 100 each, but crypto converts to pesos at a higher dollar.
  const assets = [
    { ticker: 'SPY', total_value_usd: 100, total_value_ars: 150000 },
    { ticker: 'BTC', total_value_usd: 100, total_value_ars: 250000 },
  ];
  assert.deepEqual(portfolioShares(assets, false), { SPY: 50, BTC: 50 });
  assert.deepEqual(portfolioShares(assets, true), { SPY: 37.5, BTC: 62.5 });
});

test('an empty or worthless portfolio has no shares', () => {
  assert.deepEqual(portfolioShares([], true), {});
  assert.deepEqual(portfolioShares([{ ticker: 'SPY', total_value_usd: 0, total_value_ars: 0 }], true), { SPY: 0 });
});
