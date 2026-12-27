import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transactionsToCsv } from './transactionsCsv.js';

const HEADER = 'Fecha,Activo,Tipo,Cantidad,Precio unitario,Divisa operada,Plataforma';

const tx = (extra = {}) => ({
  timestamp: new Date(2026, 11, 5, 9, 7).toISOString(), ticker: 'BTC', type: 'Compra', quantity: '0.00100000',
  price_per_unit: '50000.00', total_value: '50.00', operated_currency: 'USD', platform: 'Fiwind', ...extra,
});

test('writes only the given transactions, in the given order', () => {
  const csv = transactionsToCsv([tx({ ticker: 'XRP' }), tx()]);
  assert.equal(csv, `${HEADER}\n05/12/2026 09:07,XRP,Compra,0.001,50000,USD,Fiwind\n05/12/2026 09:07,BTC,Compra,0.001,50000,USD,Fiwind\n`);
});

test('a cash interest keeps its amount in the price column, where the import reads it', () => {
  const csv = transactionsToCsv([tx({ ticker: 'SPY', type: 'Intereses', quantity: '0', price_per_unit: '0', total_value: '3.5', platform: null })]);
  assert.equal(csv, `${HEADER}\n05/12/2026 09:07,SPY,Intereses,0,3.5,USD,\n`);
});
