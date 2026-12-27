// Same set as STABLECOINS in backend/app/services/portfolio_service.py: one unit is worth one dollar.
export const DOLLAR_PEGGED = new Set(['USD', 'USDT', 'USDC', 'DAI']);

const PACE_MONTHS = 12;

const typeOf = (tx) => (tx.type || '').trim().toLowerCase();

/** Unit price and total of a transaction in the given currency, at the exchange rate of the day it happened. */
export const transactionValues = (tx, currency) => {
  const quantity = Number(tx.quantity) || 0;
  let price = Number(tx.price_per_unit) || 0;
  // Old cash interest rows carry the amount in the unit price, with quantity and total at 0.
  let total = Number(tx.total_value) || (quantity === 0 ? price : 0);

  const operated = tx.operated_currency || 'USD';
  if (!currency || operated === currency) return { price, total };

  // 1,100 dollars bought with pesos are 1,100 dollars, whatever the rate paid for them.
  if (currency === 'USD' && quantity > 0 && DOLLAR_PEGGED.has(tx.ticker)) return { price: 1, total: quantity };

  const rate = Number(tx.exchange_rate) || 1;
  const factor = currency === 'USD' ? 1 / rate : rate;
  return { price: price * factor, total: total * factor };
};

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/** Buys minus sales of every calendar month from the first one to today, oldest first; idle months are 0. */
export const monthlyNetInvestment = (transactions, currency, today = new Date()) => {
  const operations = transactions.filter(tx => ['compra', 'venta'].includes(typeOf(tx)));
  if (operations.length === 0) return [];

  const amounts = {};
  operations.forEach(tx => {
    const key = monthKey(new Date(tx.timestamp));
    const { total } = transactionValues(tx, currency);
    amounts[key] = (amounts[key] || 0) + (typeOf(tx) === 'compra' ? total : -total);
  });

  const keys = Object.keys(amounts).sort();
  const last = [keys[keys.length - 1], monthKey(today)].sort()[1];
  const [year, month] = keys[0].split('-').map(Number);
  const months = [];
  for (let date = new Date(year, month - 1, 1); monthKey(date) <= last; date = new Date(date.getFullYear(), date.getMonth() + 1, 1)) {
    const key = monthKey(date);
    months.push({
      key,
      label: date.toLocaleDateString('es-AR', { month: 'short', year: 'numeric' }),
      amount: amounts[key] || 0,
    });
  }
  return months;
};

/**
 * Average of the last 12 complete months, idle ones included. The month in progress is left out because it would
 * drag the average down until it ends, unless it is all there is.
 */
export const investmentPace = (months, today = new Date()) => {
  const current = monthKey(today);
  const complete = months.filter(m => m.key < current).slice(-PACE_MONTHS);
  const counted = complete.length > 0 ? complete : months.filter(m => m.key === current);
  if (counted.length === 0) return { average: 0, months: 0 };
  const net = counted.reduce((sum, m) => sum + m.amount, 0);
  return { average: Math.max(0, net / counted.length), months: complete.length };
};

/**
 * Weight of each asset in the portfolio, in percent, by ticker. It depends on the currency: each kind of asset converts
 * at its own dollar, so crypto weighs a little more in pesos.
 */
export const portfolioShares = (assets, isArs) => {
  const valueOf = (asset) => (isArs ? asset.total_value_ars : asset.total_value_usd);
  const total = assets.reduce((sum, asset) => sum + valueOf(asset), 0);
  return Object.fromEntries(assets.map(asset => [asset.ticker, total > 0 ? (valueOf(asset) / total) * 100 : 0]));
};
