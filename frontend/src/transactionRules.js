import { roundAmount } from './amounts.js';

// The API applies the same rules (backend/app/schemas/transaction.py) and has the last word; a test compares both.
export const TRANSACTION_TYPES = ['Compra', 'Intereses', 'Venta', 'Fee de Red'];
export const CURRENCIES = ['ARS', 'USD'];
export const FIRST_DAY = '2000-01-01';
export const MAX_AMOUNT = 999999999999999;
export const MAX_PLATFORM_LENGTH = 100;
export const MAX_IMPORT_ROWS = 5000;

const pad = (value) => String(value).padStart(2, '0');

export const localDay = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const isRealTime = (timestamp) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(timestamp);
  if (!parts) return false;
  const [year, month, day, hours, minutes] = parts.slice(1).map(Number);
  // Date accepts February 30th and moves it to March.
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCMonth() + 1 === month && date.getUTCDate() === day && hours < 24 && minutes < 60;
};

const timeProblem = (timestamp, today) => {
  if (!isRealTime(timestamp)) return 'La fecha o la hora no es válida.';
  const day = timestamp.slice(0, 10);
  if (day < FIRST_DAY) return `La fecha tiene que ser del año ${FIRST_DAY.slice(0, 4)} en adelante.`;
  if (day > today) return 'La fecha no puede ser futura.';
  return null;
};

const amountProblem = (name, value) => {
  if (!Number.isFinite(value)) return `${name} no es un número válido.`;
  if (roundAmount(value) <= 0) return `${name} tiene que ser mayor a 0.`;
  if (value > MAX_AMOUNT) return `${name} es demasiado grande.`;
  return null;
};

/** What is wrong with each field of an operation, in words for the user. `timestamp` is local: "2026-12-30T14:30". */
export const transactionProblems = (tx, today = localDay()) => {
  // Interest paid in cash has no units: the total is all there is.
  const isCashInterest = tx.type === 'Intereses' && tx.quantity === 0;
  const problems = {
    timestamp: timeProblem(tx.timestamp, today),
    type: TRANSACTION_TYPES.includes(tx.type) ? null : 'El tipo tiene que ser Compra, Venta, Intereses o Fee de Red.',
    operated_currency: CURRENCIES.includes(tx.operated_currency) ? null : 'La moneda tiene que ser ARS o USD.',
    quantity: isCashInterest ? null : amountProblem('La cantidad', tx.quantity),
    price_per_unit: isCashInterest ? null : amountProblem('El precio unitario', tx.price_per_unit),
    total_value: amountProblem(isCashInterest ? 'El monto' : 'El valor total', tx.total_value),
    exchange_rate: tx.exchange_rate == null ? null : amountProblem('La cotización del dólar', tx.exchange_rate),
    platform: (tx.platform || '').length > MAX_PLATFORM_LENGTH ? `La plataforma puede tener hasta ${MAX_PLATFORM_LENGTH} caracteres.` : null,
  };
  const difference = Math.abs(tx.quantity * tx.price_per_unit - tx.total_value);
  if (!isCashInterest && difference > Math.max(0.01, tx.total_value * 0.01)) {
    problems.total_value ??= 'El valor total no coincide con la cantidad por el precio unitario.';
  }
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem));
};
