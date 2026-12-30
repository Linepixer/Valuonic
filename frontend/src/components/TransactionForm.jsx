import { useState, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import api from '../api';
import { toLocalDate } from '../chartDates';
import { DOLLAR_PEGGED } from '../investments';
import {
  CURRENCIES, FIRST_DAY, MAX_PLATFORM_LENGTH, TRANSACTION_TYPES, amountText, localDay, looksLikeThousands, parseAmount,
  transactionProblem,
} from '../transactionRules';

// Bought with the MEP dollar, unlike crypto and banknotes; the rate itself comes from the API.
const CEDEARS = ['SPY', 'QQQ', 'GLD', 'DIA', 'NVDA', 'KO', 'MELI', 'AAPL', 'AMD', 'MSFT', 'META', 'TSLA', 'GOOGL', 'AMZN'];

// The dollars of a same day differ by far less than this; beyond it, there is probably a digit or a separator wrong.
const UNUSUAL_RATE_FACTOR = 1.5;

const formatNumber = (value) => value.toLocaleString('es-AR', { maximumFractionDigits: 8 });

const formatMoney = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency, maximumFractionDigits: 8 })
  .format(value).replace('US$', 'USD');

const onlyAmount = (text) => text.replace(/[^0-9.,]/g, '');

export default function TransactionForm({ onTransactionAdded }) {
  const [timestamp, setTimestamp] = useState('');
  const [ticker, setTicker] = useState('');
  const [type, setType] = useState('Compra');
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalValue, setTotalValue] = useState('');
  // The price and the total depend on each other: the last one typed stays, and the other follows it.
  const [isTotalTyped, setIsTotalTyped] = useState(false);
  const [operatedCurrency, setOperatedCurrency] = useState('ARS');
  const [exchangeRate, setExchangeRate] = useState('');
  const [suggestedRate, setSuggestedRate] = useState(null);
  const [loadingRate, setLoadingRate] = useState(false);
  const [available, setAvailable] = useState(null);
  const [platform, setPlatform] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    setTimestamp(now.toISOString().slice(0, 16));
  }, []);

  const operationDay = timestamp.slice(0, 10);

  // Suggests the dollar of that asset and day. The field is emptied first so the operation can't be saved with the
  // rate of the previous date while the new one arrives.
  useEffect(() => {
    setExchangeRate('');
    setSuggestedRate(null);
    setLoadingRate(false);
    // Typing a year by hand goes through 0002, 0020 and 0202 before 2025.
    if (!ticker || !operationDay || operationDay < FIRST_DAY) return;

    let cancelled = false;
    setLoadingRate(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/transactions/exchange-rate', { params: { ticker, day: operationDay } });
        // Whatever was typed meanwhile wins over the suggestion.
        if (!cancelled && res.data.rate) {
          setSuggestedRate(res.data.rate);
          setExchangeRate(prev => prev === '' ? amountText(res.data.rate) : prev);
        }
      } catch (err) {
        console.error('Error fetching the exchange rate:', err);
      } finally {
        if (!cancelled) setLoadingRate(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ticker, operationDay]);

  const TICKERS = ['USD', ...CEDEARS, 'BTC', 'XRP', 'USDT'];

  const isIntereses = type === 'Intereses';
  const isFeeDeRed = type === 'Fee de Red';
  // A CEDEAR pays its dividends in cash and the holding stays the same; crypto and dollars pay interest in more units
  // of themselves, which have to be recorded as a quantity or the balance never grows.
  const isCashInterest = isIntereses && CEDEARS.includes(ticker);
  const isUnitInterest = isIntereses && !isCashInterest;
  const takesUnitsOut = type === 'Venta' || isFeeDeRed;

  // Selling more than there was is allowed, since the purchase may be loaded later, but not without saying it.
  useEffect(() => {
    setAvailable(null);
    if (!takesUnitsOut || !ticker || !operationDay || operationDay < FIRST_DAY || operationDay > localDay()) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/transactions/available', { params: { ticker, at: new Date(timestamp).toISOString() } });
        if (!cancelled) setAvailable(res.data.quantity);
      } catch (err) {
        console.error('Error fetching the available quantity:', err);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [takesUnitsOut, ticker, timestamp, operationDay]);

  const getExchangeRateLabel = () => {
    if (!ticker) return 'Cotización del Dólar';
    let name = 'Blue';
    if (['BTC', 'XRP', 'USDT'].includes(ticker)) name = 'Cripto';
    else if (CEDEARS.includes(ticker)) name = 'Bolsa';
    const day = operationDay ? ` · ${toLocalDate(operationDay).toLocaleDateString('es-AR')}` : '';
    return `Cotización del Dólar ${name}${day}`;
  };

  const follow = (value) => (Number.isFinite(value) ? amountText(value) : '');

  const handleQuantityChange = (e) => {
    const text = onlyAmount(e.target.value);
    setQuantity(text);
    if (isTotalTyped) setUnitPrice(follow(parseAmount(totalValue) / parseAmount(text)));
    else if (unitPrice !== '') setTotalValue(follow(parseAmount(text) * parseAmount(unitPrice)));
  };

  const handleUnitPriceChange = (e) => {
    const text = onlyAmount(e.target.value);
    setUnitPrice(text);
    setIsTotalTyped(false);
    if (quantity !== '') setTotalValue(follow(parseAmount(quantity) * parseAmount(text)));
  };

  const handleTotalValueChange = (e) => {
    const text = onlyAmount(e.target.value);
    setTotalValue(text);
    setIsTotalTyped(text !== '');
    if (!isCashInterest && quantity !== '') setUnitPrice(follow(parseAmount(text) / parseAmount(quantity)));
  };

  // One unit of a dollar-pegged asset is worth one dollar, so only its quantity is left to fill in.
  const prefillInterest = (nextTicker, nextCurrency) => {
    setIsTotalTyped(false);
    if (CEDEARS.includes(nextTicker)) {
      setQuantity('');
      setUnitPrice('');
      // The total of a half-filled purchase must not end up as the dividend received.
      if (!isCashInterest) setTotalValue('');
      return;
    }
    const isPegged = DOLLAR_PEGGED.has(nextTicker) && nextCurrency === 'USD';
    setUnitPrice(isPegged ? '1' : '');
    setTotalValue(isPegged ? quantity : '');
  };

  const handleTickerChange = (e) => {
    const nextTicker = e.target.value;
    setTicker(nextTicker);
    if (isIntereses) prefillInterest(nextTicker, operatedCurrency);
  };

  const handleCurrencyChange = (e) => {
    const nextCurrency = e.target.value;
    setOperatedCurrency(nextCurrency);
    if (isUnitInterest && DOLLAR_PEGGED.has(ticker)) prefillInterest(ticker, nextCurrency);
  };

  const handleTypeChange = (e) => {
    const nextType = e.target.value;
    setType(nextType);
    setError('');
    if (nextType === 'Intereses') {
      setOperatedCurrency('USD');
      prefillInterest(ticker, 'USD');
    }
  };

  const operation = {
    timestamp,
    type,
    quantity: isCashInterest ? 0 : parseAmount(quantity),
    price_per_unit: isCashInterest ? 0 : parseAmount(unitPrice),
    total_value: parseAmount(totalValue),
    operated_currency: operatedCurrency,
    exchange_rate: parseAmount(exchangeRate),
    platform: platform.trim(),
  };

  // The form reads "1.500" as one and a half: showing what it understood is what catches it.
  const getSummary = () => {
    const { quantity: units, price_per_unit: price, total_value: total, exchange_rate: rate } = operation;
    if (!ticker || !(total > 0) || (!isCashInterest && !(units > 0 && price > 0))) return null;
    const what = isCashInterest
      ? `${type} de ${ticker}: ${formatMoney(total, operatedCurrency)}`
      : `${type} de ${formatNumber(units)} ${ticker} a ${formatMoney(price, operatedCurrency)} = ${formatMoney(total, operatedCurrency)}`;
    return rate > 0 ? `${what} · Dólar a ${formatMoney(rate, 'ARS')}` : what;
  };

  const getWarnings = () => {
    const warnings = [quantity, unitPrice, totalValue, exchangeRate].filter(looksLikeThousands).map(text =>
      `"${text}" se toma como ${formatNumber(parseAmount(text))}. Si eran miles, escribilo sin el punto: ${text.replace('.', '')}.`);
    if (takesUnitsOut && available !== null && operation.quantity > available) {
      warnings.push(`${available > 0 ? `A esa fecha tenías ${formatNumber(available)}` : 'A esa fecha no tenías'} ${ticker} disponibles. Si te falta cargar una compra, podés guardarla igual.`);
    }
    const rate = operation.exchange_rate;
    if (suggestedRate && rate > 0 && (rate > suggestedRate * UNUSUAL_RATE_FACTOR || rate < suggestedRate / UNUSUAL_RATE_FACTOR)) {
      warnings.push(`La cotización es muy distinta a la de ese día, ${formatMoney(suggestedRate, 'ARS')}.`);
    }
    return [...new Set(warnings)];
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = transactionProblem(operation) || (!operation.platform && 'Completá la plataforma.');
    setError(problem || '');
    if (problem) return;

    setLoading(true);
    try {
      await api.post('/transactions/', { ...operation, ticker, timestamp: new Date(timestamp).toISOString() });
      onTransactionAdded();
    } catch (err) {
      setError(err.response?.data?.detail || 'Error al guardar la transacción');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const summary = getSummary();
  const warnings = getWarnings();

  const inputStyle = {
    padding: '0.75rem',
    background: 'var(--bg-main)',
    border: '1px solid var(--border)',
    color: 'var(--text-main)',
    borderRadius: '4px',
    width: '100%',
    marginTop: '0.5rem'
  };

  const selectTickerStyle = {
    ...inputStyle,
    color: ticker === '' ? 'var(--text-muted)' : 'var(--text-main)'
  };

  return (
    <div>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>

        <div style={{ gridColumn: '1 / -1' }}>
          <label className="summary-label">Fecha y Hora <span className="text-loss">*</span></label>
          <input
            type="datetime-local"
            value={timestamp}
            onChange={e => setTimestamp(e.target.value)}
            style={inputStyle}
            min={`${FIRST_DAY}T00:00`}
            max={`${localDay()}T23:59`}
            required
          />
        </div>

        <div>
          <label className="summary-label">Activo <span className="text-loss">*</span></label>
          <select value={ticker} onChange={handleTickerChange} style={selectTickerStyle} required>
            <option value="" disabled hidden>Ticker de la transacción</option>
            {TICKERS.map(t => <option key={t} value={t} style={{ color: 'var(--text-main)' }}>{t}</option>)}
          </select>
        </div>

        <div>
          <label className="summary-label">Tipo de Operación <span className="text-loss">*</span></label>
          <select value={type} onChange={handleTypeChange} style={inputStyle} required>
            {TRANSACTION_TYPES.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>

        {!isCashInterest && (
          <>
            <div>
              <label className="summary-label">Cantidad <span className="text-loss">*</span></label>
              <input
                type="text"
                inputMode="decimal"
                value={quantity}
                onChange={handleQuantityChange}
                style={inputStyle}
                required
                placeholder={isFeeDeRed ? 'Cantidad descontada' : (isIntereses ? 'Unidades recibidas' : 'Unidades operadas')}
              />
            </div>

            <div>
              <label className="summary-label">Precio Unitario <span className="text-loss">*</span></label>
              <input
                type="text"
                inputMode="decimal"
                value={unitPrice}
                onChange={handleUnitPriceChange}
                style={inputStyle}
                required
                placeholder={isFeeDeRed || isUnitInterest ? 'Cotización por unidad' : 'Monto operado por unidad'}
              />
            </div>
          </>
        )}

        <div>
          <label className="summary-label">
            {isCashInterest ? 'Monto Recibido' : 'Valor Total'} <span className="text-loss">*</span>
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={totalValue}
            onChange={handleTotalValueChange}
            style={inputStyle}
            required
            placeholder={isCashInterest ? 'Monto cobrado (ej: 35,50)' : (isFeeDeRed ? 'Costo equivalente del fee' : (isIntereses ? 'Valor de lo recibido' : 'Monto total operado'))}
          />
        </div>

        <div>
          <label className="summary-label">
            {isCashInterest ? 'Moneda Recibida' : (isIntereses ? 'Moneda del Precio' : 'Moneda Operada')} <span className="text-loss">*</span>
          </label>
          <select
            value={operatedCurrency}
            onChange={handleCurrencyChange}
            style={inputStyle}
            required
          >
            {CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
          </select>
        </div>

        <div style={{ gridColumn: '1 / -1' }}>
          <label className="summary-label">{getExchangeRateLabel()} <span className="text-loss">*</span></label>
          <input
            type="text"
            inputMode="decimal"
            value={exchangeRate}
            onChange={e => setExchangeRate(onlyAmount(e.target.value))}
            style={inputStyle}
            required
            placeholder={loadingRate ? 'Buscando la cotización...' : 'Precio del dólar al momento de la operación'}
          />
        </div>

        <div style={{ gridColumn: '1 / -1' }}>
          <label className="summary-label">Plataforma <span className="text-loss">*</span></label>
          <input
            type="text"
            value={platform}
            onChange={e => setPlatform(e.target.value)}
            style={inputStyle}
            maxLength={MAX_PLATFORM_LENGTH}
            placeholder="Broker, exchange o entidad en donde se realizó la transacción"
            required
          />
        </div>

        <div style={{ gridColumn: '1 / -1', marginTop: '1rem' }}>
          {summary && <p className="transaction-summary">{summary}</p>}
          {warnings.map(warning => (
            <p key={warning} className="transaction-warning"><AlertTriangle size={16} /> <span>{warning}</span></p>
          ))}
          {error && <p className="transaction-error" role="alert">{error}</p>}
          <button type="submit" disabled={loading} style={{ width: '100%', padding: '1rem', background: 'var(--accent)', color: 'var(--accent-text)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
            {loading ? 'Guardando...' : 'Guardar Transacción'}
          </button>
        </div>
      </form>
    </div>
  );
}
