import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CURRENCIES, FIRST_DAY, MAX_AMOUNT, MAX_IMPORT_ROWS, MAX_PLATFORM_LENGTH, TRANSACTION_TYPES, amountText, looksLikeThousands,
  parseAmount, transactionProblem,
} from './transactionRules.js';

const TODAY = '2026-12-30';

const problem = (extra = {}) => transactionProblem({
  timestamp: '2026-12-05T09:07', type: 'Compra', quantity: 10, price_per_unit: 1000, total_value: 10000,
  operated_currency: 'ARS', exchange_rate: 1500, platform: 'IOL', ...extra,
}, TODAY);

test('a number is understood with a decimal comma or point, with or without thousands', () => {
  for (const text of ['1234,56', '1234.56', '1.234,56', '1,234.56', ' 1.234,56 ']) assert.equal(parseAmount(text), 1234.56, text);
  assert.equal(parseAmount('1.234.567'), 1234567);
  assert.equal(parseAmount('1.234.567,8'), 1234567.8);
  assert.equal(parseAmount('0,00000001'), 0.00000001);
  assert.equal(parseAmount(',5'), 0.5);
  assert.equal(parseAmount('5,'), 5);
  for (const text of ['', ' ', ',', '.', '12.34,5', '1.2.3', '1,2.3,4', '1.23.456']) assert.ok(Number.isNaN(parseAmount(text)), text);
});

test('a lone point is decimal, but the ones that may be thousands are told apart', () => {
  assert.equal(parseAmount('1.500'), 1.5);
  for (const text of ['1.500', '15.000', '150.000']) assert.ok(looksLikeThousands(text), text);
  for (const text of ['0.500', '1.50', '1500', '1,500', '1.5000', '1234.500', '1.234.567']) assert.ok(!looksLikeThousands(text), text);
});

test('the numbers the form works out can be read back', () => {
  for (const value of [1000, 50 / 95, 0.00000001, 22.5, 1650.35]) {
    assert.ok(Math.abs(parseAmount(amountText(value)) - value) < 1e-8, String(value));
    assert.ok(!looksLikeThousands(amountText(value)));
  }
  assert.equal(amountText(1e-7), '0,0000001');
});

test('a good operation has no problem', () => {
  assert.equal(problem(), null);
  assert.equal(problem({ exchange_rate: undefined, platform: null }), null);
  assert.equal(problem({ quantity: 95, price_per_unit: 0.52631579, total_value: 50 }), null);
  assert.equal(problem({ quantity: 3, price_per_unit: 33.33, total_value: 100 }), null);
  assert.equal(problem({ type: 'Intereses', quantity: 0, price_per_unit: 0, total_value: 35.5 }), null);
});

test('the date is real, not before 2000 and not in the future', () => {
  for (const timestamp of [`${FIRST_DAY}T00:00`, `${TODAY}T23:59`, '2024-02-29T10:00']) assert.equal(problem({ timestamp }), null, timestamp);
  for (const timestamp of ['0026-01-01T10:00', '1999-12-31T23:59']) assert.match(problem({ timestamp }), /del año 2000/, timestamp);
  assert.match(problem({ timestamp: '2026-12-31T00:00' }), /futura/);
  for (const timestamp of ['', '202612-01-01T10:00', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-01T24:00', '2025-02-29T10:00']) {
    assert.match(problem({ timestamp }), /no es válida/, timestamp);
  }
});

test('every number has to be positive, and the total has to add up', () => {
  assert.equal(problem({ quantity: 0 }), 'La cantidad tiene que ser mayor a 0.');
  assert.equal(problem({ quantity: 0.000000001 }), 'La cantidad tiene que ser mayor a 0.');
  assert.equal(problem({ price_per_unit: -5 }), 'El precio unitario tiene que ser mayor a 0.');
  assert.equal(problem({ quantity: NaN }), 'La cantidad no es un número válido.');
  assert.equal(problem({ quantity: MAX_AMOUNT * 10 }), 'La cantidad es demasiado grande.');
  assert.equal(problem({ exchange_rate: 0 }), 'La cotización del dólar tiene que ser mayor a 0.');
  assert.equal(problem({ type: 'Intereses', quantity: 0, total_value: 0 }), 'El monto tiene que ser mayor a 0.');
  assert.equal(problem({ total_value: 5 }), 'El valor total no coincide con la cantidad por el precio unitario.');
});

test('the type, the currency and the platform are checked too', () => {
  assert.match(problem({ type: 'Regalo' }), /El tipo/);
  assert.match(problem({ operated_currency: 'EUR' }), /La moneda/);
  assert.match(problem({ platform: 'x'.repeat(MAX_PLATFORM_LENGTH + 1) }), /hasta 100 caracteres/);
});

test('the rules are the same as the ones in the API', () => {
  const schema = readFileSync(new URL('../../backend/app/schemas/transaction.py', import.meta.url), 'utf8');
  const listOf = (name) => schema.match(new RegExp(`^${name} = \\((.*)\\)$`, 'm'))[1].match(/"[^"]+"/g).map(JSON.parse);
  assert.deepEqual(new Set(listOf('TRANSACTION_TYPES')), new Set(TRANSACTION_TYPES));
  assert.deepEqual(new Set(listOf('CURRENCIES')), new Set(CURRENCIES));
  const [year, month, day] = FIRST_DAY.split('-').map(Number);
  assert.match(schema, new RegExp(`^FIRST_DAY = date\\(${year}, ${month}, ${day}\\)$`, 'm'));
  assert.equal(Number(schema.match(/^MAX_AMOUNT = ([\d_]+)$/m)[1].replaceAll('_', '')), MAX_AMOUNT);
  assert.match(schema, new RegExp(`^MAX_PLATFORM_LENGTH = ${MAX_PLATFORM_LENGTH}$`, 'm'));
  const api = readFileSync(new URL('../../backend/app/api/transactions.py', import.meta.url), 'utf8');
  assert.match(api, new RegExp(`^MAX_BULK_TRANSACTIONS = ${MAX_IMPORT_ROWS}$`, 'm'));
});
