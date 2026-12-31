import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { transactionsToCsv } from './transactionsCsv.js';
import { decodeCsv, parseTransactionsCsv } from './transactionsImport.js';

const HEADER = 'Fecha,Activo,Tipo,Cantidad,Precio unitario,Divisa operada,Plataforma';
const ROW = '05/12/2026 14:30,SPY,Compra,10,1000,ARS,IOL';
const options = { tickers: ['SPY', 'KO', 'BTC'], today: '2026-12-30' };

const read = (...rows) => parseTransactionsCsv([HEADER, ...rows].join('\n'), options);
const readOne = (row) => {
  const { transactions, problems } = read(row);
  assert.deepEqual(problems, []);
  return transactions[0];
};
const problemOf = (row) => {
  const { transactions, problems } = read(row);
  assert.deepEqual([transactions.length, problems.length], [0, 1], row);
  assert.equal(problems[0].row, 2);
  return problems[0].text;
};

test('reads an operation', () => {
  assert.deepEqual(readOne(ROW), {
    timestamp: '2026-12-05T14:30:00', ticker: 'SPY', type: 'Compra', quantity: 10, price_per_unit: 1000, total_value: 10000,
    operated_currency: 'ARS', platform: 'IOL',
  });
  assert.equal(readOne(ROW.replace(' 14:30', '')).timestamp, '2026-12-05T12:00:00');
  assert.equal(readOne(ROW.replace('Compra', 'INTERÉS')).type, 'Intereses');
  assert.equal(readOne(ROW.replace('ARS', 'ars')).operated_currency, 'ARS');
  assert.equal(readOne(ROW.replace('IOL', '')).platform, null);
});

test('interest paid in cash carries its amount in the price', () => {
  const { quantity, price_per_unit, total_value } = readOne('05/12/2026 14:30,SPY,Intereses,0,35.5,USD,IOL');
  assert.deepEqual([quantity, price_per_unit, total_value], [0, 0, 35.5]);
});

test('a decimal comma is not taken for another column', () => {
  assert.match(problemOf('05/12/2026 14:30,SPY,Compra,10,5,1000,ARS,IOL'), /^Tiene columnas de más.*punto/);
});

test('a row with a missing column is not skipped in silence', () => {
  const { transactions, problems } = read(ROW, '05/12/2026 14:30,KO,Compra,10,1000,ARS', ROW);
  assert.deepEqual([transactions.length, problems.length], [0, 1]);
  assert.equal(problems[0].row, 3);
  assert.match(problems[0].text, /^Le faltan columnas: tiene 6 y van 7/);
});

test('reads what Excel saves in Spanish: semicolons, decimal comma, blank rows and its own encoding', () => {
  const text = '\uFEFF' + [HEADER.replaceAll(',', ';'), '5/12/2026 14:30;SPY;Compra;1.500;1.234,56;ARS;Banco Nación', ';;;;;;'].join('\r\n');
  const { transactions, problems } = parseTransactionsCsv(text, options);
  assert.deepEqual(problems, []);
  assert.deepEqual([transactions.length, transactions[0].quantity, transactions[0].price_per_unit], [1, 1500, 1234.56]);

  assert.equal(decodeCsv(new Uint8Array([0x4e, 0x61, 0x63, 0x69, 0xf3, 0x6e])), 'Nación');
  assert.equal(decodeCsv(new TextEncoder().encode('Nación')), 'Nación');
});

test('semicolons with a decimal point work too', () => {
  const { transactions } = parseTransactionsCsv([HEADER, ROW.replace('1000', '1000.5')].join('\n').replaceAll(',', ';'), options);
  assert.equal(transactions[0].price_per_unit, 1000.5);
});

test('every wrong value says which row and why', () => {
  const cases = [
    [ROW.replace('ARS', 'Pesos'), /^La moneda "Pesos" no existe/], [ROW.replace('Compra', 'Regalo'), /^El tipo "Regalo" no existe/],
    [ROW.replace('SPY', 'NOPE'), /^El activo "NOPE" no está soportado/], [ROW.replace(',10,', ',10abc,'), /"10abc" no es un número/],
    [ROW.replace(',10,', ',-10,'), /"-10" no es un número/], [ROW.replace(',10,', ',0,'), /^La cantidad tiene que ser mayor a 0/],
    [ROW.replace(',1000,', ',0,'), /^El precio unitario tiene que ser mayor a 0/], [ROW.replace(',10,', ',,'), /^Falta completar "Cantidad"/],
    [ROW.replace('/2026', '/0026'), /del año 2000/], [ROW.replace('/2026', '/2030'), /futura/], [ROW.replace('/2026', '/26'), /DD\/MM\/AAAA/],
    [ROW.replace('05/12', '31/02'), /no es válida/], [ROW.replace('14:30', '25:00'), /no es válida/],
    [ROW.replace(',10,', ',Infinity,'), /no es un número/], [ROW.replace(',10,', ',99999999999999999999,'), /demasiado grande/],
  ];
  for (const [row, expected] of cases) assert.match(problemOf(row), expected);
});

test('row numbers are the ones of the file, blank lines included', () => {
  assert.equal(read(ROW, '', ROW.replace('ARS', 'EUR')).problems[0].row, 4);
});

test('files that are not the template are rejected whole', () => {
  assert.match(parseTransactionsCsv('', options).problems[0].text, /Faltan estas columnas/);
  assert.match(parseTransactionsCsv('a,b\n1,2', options).problems[0].text, /Faltan estas columnas/);
  assert.match(read().problems[0].text, /ninguna operación/);
  assert.match(read(...Array(5001).fill(ROW)).problems[0].text, /5001 operaciones/);
});

test('the template and the demo file are valid', () => {
  for (const path of ['../public/transactions_example.csv', '../../samples/demo_transactions.csv']) {
    let text;
    try {
      text = readFileSync(new URL(path, import.meta.url), 'utf8');
    } catch {
      continue; // samples/ is not mounted in every environment
    }
    const { transactions, problems } = parseTransactionsCsv(text);
    assert.deepEqual(problems, [], path);
    assert.ok(transactions.length > 0);
  }
});

test('an exported file imports back unchanged', () => {
  const operations = [
    { type: 'Compra', quantity: '0.00000010', price_per_unit: '62000.50000000', total_value: '0.00620005', platform: 'Banco "Sur", Galicia; SA' },
    { type: 'Compra', quantity: '95.00000000', price_per_unit: '0.52631579', total_value: '50.00000000', platform: 'Fiwind' },
    { type: 'Intereses', quantity: '0', price_per_unit: '0', total_value: '3.5', platform: null },
  ].map(tx => ({ ...tx, ticker: 'BTC', operated_currency: 'USD', timestamp: new Date(2026, 11, 5, 9, 7).toISOString() }));

  const { transactions, problems } = parseTransactionsCsv(transactionsToCsv(operations), options);
  assert.deepEqual(problems, []);
  transactions.forEach((tx, i) => {
    for (const field of ['quantity', 'price_per_unit']) assert.equal(tx[field], Number(operations[i][field]));
    assert.ok(Math.abs(tx.total_value - Number(operations[i].total_value)) < 1e-6);
    assert.equal(tx.platform, operations[i].platform);
  });
});
