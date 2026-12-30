import { plainNumber } from './transactionRules.js';

const HEADERS = ['Fecha', 'Activo', 'Tipo', 'Cantidad', 'Precio unitario', 'Divisa operada', 'Plataforma'];

const pad = (value) => String(value).padStart(2, '0');

const quoted = (text) => (/[",;\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

// Same columns and formats the import reads, so an exported file imports back unchanged. That is why amounts stay in the
// currency of each operation, whatever currency the screen is showing.
export const transactionsToCsv = (transactions) => {
  const rows = transactions.map(tx => {
    // Local time, the one the import reads.
    const date = new Date(tx.timestamp);
    const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    const quantity = Number(tx.quantity) || 0;
    const isCashInterest = tx.type.toLowerCase() === 'intereses' && quantity === 0;
    const price = isCashInterest
      ? (Number(tx.total_value) || Number(tx.price_per_unit) || 0)
      : (Number(tx.price_per_unit) || 0);

    return [
      `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`,
      tx.ticker, tx.type, plainNumber(quantity), plainNumber(price), tx.operated_currency || 'USD', quoted(tx.platform || ''),
    ].join(',');
  });

  return [HEADERS.join(','), ...rows].join('\n') + '\n';
};
