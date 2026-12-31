import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amountText, formatCents, formatMoney, formatQuantity, parseAmount, plainNumber } from './amounts.js';

// Intl separates the currency with a space that doesn't break.
const money = (...args) => formatMoney(...args).replace(/\s/g, ' ');

test('the point and the comma are both the decimal separator', () => {
  for (const text of ['1234,56', '1234.56', ' 1234,56 ']) assert.equal(parseAmount(text), 1234.56, text);
  assert.equal(parseAmount('1.500'), 1.5);
  assert.equal(parseAmount('1,500'), 1.5);
  assert.equal(parseAmount(',5'), 0.5);
  assert.equal(parseAmount('5,'), 5);
  assert.equal(parseAmount('0,00000001'), 0.00000001);
});

test('there are no thousands: two separators are not a number', () => {
  for (const text of ['1.234,56', '1,234.56', '1.234.567', '1,,5', '', ' ', ',', '.', '-5', '1e5', 'diez']) {
    assert.ok(Number.isNaN(parseAmount(text)), text);
  }
});

test('cents are shown whole or not at all', () => {
  const cases = [[215, '215'], [215.02, '215,02'], [215.2, '215,20'], [21500, '21.500'], [1650.35, '1.650,35'], [0, '0'], [0.5, '0,50'],
    [2.3456, '2,35'], [1.999, '2'], [-22.5, '-22,50']];
  for (const [value, expected] of cases) assert.equal(formatCents(value), expected);
  assert.equal(money(215000, 'ARS'), '$ 215.000');
  assert.equal(money(22.5, 'USD'), 'USD 22,50');
});

test('less than a cent does not turn into 0', () => {
  assert.equal(formatCents(0.0000001), '0,0000001');
  assert.equal(money(0.0031, 'USD'), 'USD 0,0031');
});

test('units keep their decimals', () => {
  assert.equal(formatQuantity(0.00001), '0,00001');
  assert.equal(formatQuantity(1234.5), '1.234,5');
});

test('what the form writes by itself follows the same rule and can be read back', () => {
  for (const [value, expected] of [[215000, '215000'], [22.5, '22,50'], [1650.35, '1650,35'], [50 / 95, '0,53'], [1e-7, '0,0000001']]) {
    assert.equal(amountText(value), expected);
    assert.ok(Math.abs(parseAmount(expected) - value) < 0.005);
  }
});

test('the exported numbers are never in scientific notation', () => {
  assert.equal(plainNumber(1e-7), '0.0000001');
  assert.equal(plainNumber(1000), '1000');
});
