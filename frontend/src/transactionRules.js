// The API applies the same rules (backend/app/schemas/transaction.py) and has the last word; a test compares both.
export const TRANSACTION_TYPES = ['Compra', 'Intereses', 'Venta', 'Fee de Red'];
export const CURRENCIES = ['ARS', 'USD'];
export const FIRST_DAY = '2000-01-01';
export const MAX_AMOUNT = 999999999999999;
export const MAX_PLATFORM_LENGTH = 100;
export const MAX_IMPORT_ROWS = 5000;
const STORED_DECIMALS = 8;

const pad = (value) => String(value).padStart(2, '0');

export const localDay = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const roundAmount = (value) => Number(value.toFixed(STORED_DECIMALS));

/** 0.0000001 and not 1e-7, without the zeros that don't count. */
export const plainNumber = (value) => value.toFixed(STORED_DECIMALS).replace(/\.?0+$/, '');

/** How the form writes the numbers it works out itself: with a decimal comma, so they can't be mistaken for thousands. */
export const amountText = (value) => plainNumber(value).replace('.', ',');

/**
 * Number typed by hand, in either convention: "1.234,56", "1,234.56", "1234,56" and "1234.56" are all the same.
 * A lone separator is the decimal one, so "1.500" is one and a half; see looksLikeThousands. NaN if it isn't a number.
 */
export const parseAmount = (text) => {
  const typed = text.trim();
  if (!/\d/.test(typed)) return NaN;

  const last = Math.max(typed.lastIndexOf('.'), typed.lastIndexOf(','));
  const separator = typed[last];
  const isDecimal = last !== -1 && typed.indexOf(separator) === last;
  const whole = isDecimal ? typed.slice(0, last) : typed;
  const decimals = isDecimal ? typed.slice(last + 1) : '';

  if (!/^(\d*|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/.test(whole) || !/^\d*$/.test(decimals)) return NaN;
  return Number(`${whole.replace(/[.,]/g, '') || 0}.${decimals || 0}`);
};

/** "1.500" may well be fifteen hundred: worth asking. "0.500" and "1.50" can't be. */
export const looksLikeThousands = (text) => /^[1-9]\d{0,2}\.\d{3}$/.test(text.trim());

const isRealTime = (timestamp) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(timestamp);
  if (!parts) return false;
  const [year, month, day, hours, minutes] = parts.slice(1).map(Number);
  // Date accepts February 30th and moves it to March.
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCMonth() + 1 === month && date.getUTCDate() === day && hours < 24 && minutes < 60;
};

const amountProblem = (name, value) => {
  if (!Number.isFinite(value)) return `${name} no es un número válido.`;
  if (roundAmount(value) <= 0) return `${name} tiene que ser mayor a 0.`;
  if (value > MAX_AMOUNT) return `${name} es demasiado grande.`;
  return null;
};

/** What is wrong with an operation, in words for the user, or null. `timestamp` is local: "2026-12-30T14:30". */
export const transactionProblem = (tx, today = localDay()) => {
  if (!isRealTime(tx.timestamp)) return 'La fecha o la hora no es válida.';
  const day = tx.timestamp.slice(0, 10);
  if (day < FIRST_DAY) return `La fecha tiene que ser del año ${FIRST_DAY.slice(0, 4)} en adelante.`;
  if (day > today) return 'La fecha no puede ser futura.';
  if (!TRANSACTION_TYPES.includes(tx.type)) return 'El tipo tiene que ser Compra, Venta, Intereses o Fee de Red.';
  if (!CURRENCIES.includes(tx.operated_currency)) return 'La moneda tiene que ser ARS o USD.';

  // Interest paid in cash has no units: the total is all there is.
  const isCashInterest = tx.type === 'Intereses' && tx.quantity === 0;
  const problem = (!isCashInterest && (amountProblem('La cantidad', tx.quantity) || amountProblem('El precio unitario', tx.price_per_unit)))
    || amountProblem(isCashInterest ? 'El monto' : 'El valor total', tx.total_value)
    || (tx.exchange_rate != null && amountProblem('La cotización del dólar', tx.exchange_rate));
  if (problem) return problem;

  const difference = Math.abs(tx.quantity * tx.price_per_unit - tx.total_value);
  if (!isCashInterest && difference > Math.max(0.01, tx.total_value * 0.01)) {
    return 'El valor total no coincide con la cantidad por el precio unitario.';
  }
  if ((tx.platform || '').length > MAX_PLATFORM_LENGTH) return `La plataforma puede tener hasta ${MAX_PLATFORM_LENGTH} caracteres.`;
  return null;
};
