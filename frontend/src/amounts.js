const STORED_DECIMALS = 8;

export const roundAmount = (value) => Number(value.toFixed(STORED_DECIMALS));

/** 0.0000001 and not 1e-7, without the zeros that don't count. */
export const plainNumber = (value) => value.toFixed(STORED_DECIMALS).replace(/\.?0+$/, '');

/** Number typed in a field. Both "," and "." are the decimal separator and there are no thousands: NaN if there are two. */
export const parseAmount = (text) => {
  const typed = text.trim();
  return /^(\d+[.,]?\d*|[.,]\d+)$/.test(typed) ? Number(typed.replace(',', '.')) : NaN;
};

// Cents are shown whole or not at all: 215 and 22,50, never 22,5. Less than a cent keeps its decimals, or it would read 0.
const centsFormat = (value) => {
  if (value !== 0 && Math.abs(value) < 0.005) return { maximumFractionDigits: STORED_DECIMALS };
  const digits = Math.round(Math.abs(value) * 100) % 100 === 0 ? 0 : 2;
  return { minimumFractionDigits: digits, maximumFractionDigits: digits };
};

export const formatCents = (value) => value.toLocaleString('es-AR', centsFormat(value));

export const formatMoney = (value, currency) => value
  .toLocaleString('es-AR', { style: 'currency', currency, ...centsFormat(value) }).replace('US$', 'USD');

/** Units, unlike money, keep every decimal: 0,00001 BTC is not 0. */
export const formatQuantity = (value) => value.toLocaleString('es-AR', { maximumFractionDigits: STORED_DECIMALS });

/** Amount the form writes in a field by itself. */
export const amountText = (value) => value.toLocaleString('es-AR', { ...centsFormat(value), useGrouping: false });
