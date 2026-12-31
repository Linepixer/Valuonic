import { roundAmount } from './amounts.js';
import { CURRENCIES, MAX_IMPORT_ROWS, transactionProblems } from './transactionRules.js';

const HEADERS = ['Fecha', 'Activo', 'Tipo', 'Cantidad', 'Precio unitario', 'Divisa operada', 'Plataforma'];
const TYPES = { compra: 'Compra', venta: 'Venta', intereses: 'Intereses', interes: 'Intereses', 'fee de red': 'Fee de Red' };

// Excel saves "CSV" in the Windows encoding, where UTF-8 would break every accent.
export const decodeCsv = (bytes) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

const splitLine = (line, separator) => {
  const cells = [''];
  let isQuoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (isQuoted && char === '"' && line[i + 1] === '"') {
      cells[cells.length - 1] += '"';
      i++;
    } else if (char === '"' && (isQuoted || cells[cells.length - 1].trim() === '')) {
      isQuoted = !isQuoted;
    } else if (char === separator && !isQuoted) {
      cells.push('');
    } else {
      cells[cells.length - 1] += char;
    }
  }
  return cells.map(cell => cell.trim());
};

// Unlike parseFloat, which reads "10abc" as 10. The exponent is how Excel and JavaScript write very small amounts.
const readNumber = (text, hasDecimalComma) => {
  const isNumber = hasDecimalComma
    ? /^(\d+|\d{1,3}(\.\d{3})+)(,\d+)?(e[+-]?\d+)?$/i
    : /^(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?$/i;
  if (!isNumber.test(text)) return NaN;
  return Number(hasDecimalComma ? text.replaceAll('.', '').replace(',', '.') : text);
};

const readTime = (text) => {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(text);
  if (!parts) return null;
  const [, day, month, year, hours = '12', minutes = '00'] = parts;
  // No time zone on purpose: the API reads it in Argentina's time, the one brokers export in.
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hours.padStart(2, '0')}:${minutes}:00`;
};

const readRow = (cell, { hasDecimalComma, tickers, today }) => {
  const missing = ['Fecha', 'Activo', 'Tipo', 'Cantidad', 'Precio unitario', 'Divisa operada'].find(name => !cell[name]);
  if (missing) return { problem: `Falta completar "${missing}".` };

  const timestamp = readTime(cell.Fecha);
  if (!timestamp) return { problem: `La fecha "${cell.Fecha}" no tiene el formato DD/MM/AAAA HH:MM.` };

  const ticker = cell.Activo.toUpperCase();
  if (tickers.length > 0 && !tickers.includes(ticker)) return { problem: `El activo "${cell.Activo}" no está soportado.` };

  const type = TYPES[cell.Tipo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ')];
  if (!type) return { problem: `El tipo "${cell.Tipo}" no existe. Usá Compra, Venta, Intereses o Fee de Red.` };

  const currency = cell['Divisa operada'].toUpperCase();
  if (!CURRENCIES.includes(currency)) return { problem: `La moneda "${cell['Divisa operada']}" no existe. Usá ARS o USD.` };

  const [quantity, price] = ['Cantidad', 'Precio unitario'].map(name => readNumber(cell[name], hasDecimalComma));
  if (Number.isNaN(quantity)) return { problem: `La cantidad "${cell.Cantidad}" no es un número válido.` };
  if (Number.isNaN(price)) return { problem: `El precio "${cell['Precio unitario']}" no es un número válido.` };

  const isCashInterest = type === 'Intereses' && quantity === 0;
  const transaction = {
    timestamp,
    ticker,
    type,
    quantity,
    price_per_unit: isCashInterest ? 0 : price,
    total_value: isCashInterest ? price : roundAmount(quantity * price),
    operated_currency: currency,
    platform: cell.Plataforma || null,
  };
  const [problem] = Object.values(transactionProblems(transaction, today));
  return problem ? { problem } : { transaction };
};

/**
 * Reads the CSV of the template, separated by commas or, the way Excel saves it in Spanish, by semicolons and with a
 * decimal comma. Returns { transactions, problems }, each problem with its row unless it is about the whole file: with a
 * single one nothing should be imported, because half a history gives wrong gains.
 */
export const parseTransactionsCsv = (text, { tickers = [], today } = {}) => {
  const reject = (text) => ({ transactions: [], problems: [{ text }] });
  const [header, ...rest] = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);

  const separator = header.split(';').length > header.split(',').length ? ';' : ',';
  const names = splitLine(header, separator);
  const missing = HEADERS.filter(name => !names.includes(name));
  if (missing.length > 0) return reject(`Faltan estas columnas: ${missing.join(', ')}. Usá la plantilla para ver el formato.`);

  const rows = rest
    .map((line, index) => ({ number: index + 2, cells: splitLine(line, separator) }))
    .filter(({ cells }) => cells.some(cell => cell !== ''));
  if (rows.length === 0) return reject('El archivo no tiene ninguna operación.');
  if (rows.length > MAX_IMPORT_ROWS) return reject(`El archivo tiene ${rows.length} operaciones y se pueden importar hasta ${MAX_IMPORT_ROWS} por vez.`);

  const amounts = [names.indexOf('Cantidad'), names.indexOf('Precio unitario')];
  const hasDecimalComma = rows.some(({ cells }) => amounts.some(column => cells[column]?.includes(',')));

  const transactions = [];
  const problems = [];
  for (const { number, cells } of rows) {
    if (cells.length < names.length) {
      problems.push({ row: number, text: `Le faltan columnas: tiene ${cells.length} y van ${names.length}.` });
      continue;
    }
    if (cells.slice(names.length).some(cell => cell !== '')) {
      problems.push({ row: number, text: 'Tiene columnas de más. Si usaste coma para los decimales, cambiala por un punto.' });
      continue;
    }
    const cell = Object.fromEntries(names.map((name, column) => [name, cells[column]]));
    const { transaction, problem } = readRow(cell, { hasDecimalComma, tickers, today });
    if (problem) problems.push({ row: number, text: problem });
    else transactions.push(transaction);
  }
  return { transactions: problems.length > 0 ? [] : transactions, problems };
};
