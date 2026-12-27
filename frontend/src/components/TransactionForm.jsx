import { useState, useEffect } from 'react';
import api from '../api';
import { toLocalDate } from '../chartDates';
import { DOLLAR_PEGGED } from '../investments';

// Bought with the MEP dollar, unlike crypto and banknotes; the rate itself comes from the API.
const CEDEARS = ['SPY', 'QQQ', 'GLD', 'DIA', 'NVDA', 'KO', 'MELI', 'AAPL', 'AMD', 'MSFT', 'META', 'TSLA', 'GOOGL', 'AMZN'];

export default function TransactionForm({ onTransactionAdded }) {
  const [timestamp, setTimestamp] = useState('');
  const [ticker, setTicker] = useState('');
  const [type, setType] = useState('Compra');
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalValue, setTotalValue] = useState('');
  const [operatedCurrency, setOperatedCurrency] = useState('ARS');
  const [exchangeRate, setExchangeRate] = useState('');
  const [loadingRate, setLoadingRate] = useState(false);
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
    setLoadingRate(false);
    // Typing a year by hand goes through 0002, 0020 and 0202 before 2025.
    if (!ticker || !operationDay || operationDay < '2000') return;

    let cancelled = false;
    setLoadingRate(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/transactions/exchange-rate', { params: { ticker, day: operationDay } });
        // Whatever was typed meanwhile wins over the suggestion.
        if (!cancelled && res.data.rate) setExchangeRate(prev => prev === '' ? String(res.data.rate) : prev);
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
  const OPERATIONS = ['Compra', 'Intereses', 'Venta', 'Fee de Red'];

  const isIntereses = type === 'Intereses';
  const isFeeDeRed = type === 'Fee de Red';
  // A CEDEAR pays its dividends in cash and the holding stays the same; crypto and dollars pay interest in more units
  // of themselves, which have to be recorded as a quantity or the balance never grows.
  const isCashInterest = isIntereses && CEDEARS.includes(ticker);
  const isUnitInterest = isIntereses && !isCashInterest;
  // Fees and interest can be worth less than a cent.
  const keepsFineDecimals = isFeeDeRed || isUnitInterest;

  const getExchangeRateLabel = () => {
    if (!ticker) return 'Cotización del Dólar';
    let name = 'Blue';
    if (['BTC', 'XRP', 'USDT'].includes(ticker)) name = 'Cripto';
    else if (CEDEARS.includes(ticker)) name = 'Bolsa';
    const day = operationDay ? ` · ${toLocalDate(operationDay).toLocaleDateString('es-AR')}` : '';
    return `Cotización del Dólar ${name}${day}`;
  };

  const getAssetType = (t) => {
    if (['BTC', 'XRP', 'USDT'].includes(t)) return 'Crypto';
    if (['USD'].includes(t)) return 'Fiat';
    return 'Stock';
  };

  const formatFiat = (val) => {
    const rounded = Math.round((val + Number.EPSILON) * 100) / 100;
    // Preserve sub-cent precision for tiny amounts so total_value never collapses to 0
    if (isUnitInterest || (rounded === 0 && val > 0)) {
      return val.toFixed(8).replace(/\.?0+$/, '');
    }
    return rounded.toString();
  };

  // Automatically compute missing values (Quantity, Unit Price, or Total)
  const handleQuantityChange = (e) => {
    let val = e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.');
    if ((val.match(/\./g) || []).length > 1) return;
    setQuantity(val);

    const q = parseFloat(val);
    const u = parseFloat(unitPrice);
    const t = parseFloat(totalValue);

    if (!isNaN(q) && unitPrice !== '') {
      if (!isNaN(u)) setTotalValue(formatFiat(q * u));
    } else if (!isNaN(q) && totalValue !== '') {
      if (!isNaN(t) && q !== 0) setUnitPrice(formatFiat(t / q));
    }
  };

  const handleUnitPriceChange = (e) => {
    let val = e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.');
    if ((val.match(/\./g) || []).length > 1) return;
    if (val.includes('.')) {
      const parts = val.split('.');
      const maxDecimals = keepsFineDecimals ? 6 : 2;
      if (parts[1].length > maxDecimals) val = parts[0] + '.' + parts[1].slice(0, maxDecimals);
    }
    setUnitPrice(val);

    const u = parseFloat(val);
    const q = parseFloat(quantity);
    if (!isNaN(u) && quantity !== '') {
      if (!isNaN(q)) setTotalValue(formatFiat(q * u));
    }
  };

  // One unit of a dollar-pegged asset is worth one dollar, so only its quantity is left to fill in.
  const prefillInterest = (nextTicker, nextCurrency) => {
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

  const handleTotalValueChange = (e) => {
    let val = e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.');
    if ((val.match(/\./g) || []).length > 1) return;
    if (val.includes('.')) {
      const parts = val.split('.');
      const maxDecimals = keepsFineDecimals ? 8 : 2;
      if (parts[1].length > maxDecimals) val = parts[0] + '.' + parts[1].slice(0, maxDecimals);
    }
    setTotalValue(val);

    if (isCashInterest) return;

    const t = parseFloat(val);
    const q = parseFloat(quantity);
    if (!isNaN(t) && quantity !== '') {
      if (!isNaN(q) && q !== 0) setUnitPrice(formatFiat(t / q));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const parsedTotal = parseFloat(totalValue);
    if (isNaN(parsedTotal) || parsedTotal <= 0) {
      setError(isCashInterest ? 'Ingresá un monto recibido mayor a 0.' : 'El valor total debe ser mayor a 0.');
      setLoading(false);
      return;
    }

    if (!isCashInterest) {
      const parsedQty = parseFloat(quantity);
      const parsedUnit = parseFloat(unitPrice);
      if (isNaN(parsedQty) || parsedQty <= 0 || isNaN(parsedUnit) || parsedUnit < 0) {
        setError('Ingresá una cantidad y precio unitario válidos.');
        setLoading(false);
        return;
      }
    }

    let isoTimestamp = null;
    if (timestamp) {
      isoTimestamp = new Date(timestamp).toISOString();
    }

    try {
      await api.post('/transactions/', {
        timestamp: isoTimestamp,
        ticker,
        asset_type: getAssetType(ticker),
        type,
        quantity: isCashInterest ? 0 : parseFloat(quantity),
        price_per_unit: isCashInterest ? 0 : parseFloat(unitPrice),
        total_value: parsedTotal,
        operated_currency: operatedCurrency,
        exchange_rate: exchangeRate ? parseFloat(exchangeRate) : null,
        platform: platform || null,
        notes: null
      });
      onTransactionAdded();
    } catch (err) {
      setError(err.response?.data?.detail || 'Error al guardar la transacción');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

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
      {error && <div className="badge badge-loss" style={{ marginBottom: '1rem', display: 'block', padding: '0.5rem' }}>{error}</div>}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>

        <div style={{ gridColumn: '1 / -1' }}>
          <label className="summary-label">Fecha y Hora <span className="text-loss">*</span></label>
          <input
            type="datetime-local"
            value={timestamp}
            onChange={e => setTimestamp(e.target.value)}
            style={inputStyle}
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
            {OPERATIONS.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        </div>

        {!isCashInterest && (
          <>
            <div>
              <label className="summary-label">Cantidad <span className="text-loss">*</span></label>
              <input
                type="text"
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
                value={unitPrice}
                onChange={handleUnitPriceChange}
                style={inputStyle}
                required
                placeholder={keepsFineDecimals ? 'Cotización por unidad' : 'Monto operado por unidad'}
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
            value={totalValue}
            onChange={handleTotalValueChange}
            style={inputStyle}
            required
            placeholder={isCashInterest ? 'Monto cobrado (ej: 35.50)' : (isFeeDeRed ? 'Costo equivalente del fee' : (isIntereses ? 'Valor de lo recibido' : 'Monto total operado'))}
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
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
        </div>

        <div style={{ gridColumn: '1 / -1' }}>
          <label className="summary-label">{getExchangeRateLabel()} <span className="text-loss">*</span></label>
          <input
            type="number"
            step="0.01"
            value={exchangeRate}
            onChange={e => {
              let val = e.target.value;
              if (val.includes('.')) {
                const parts = val.split('.');
                if (parts[1].length > 2) val = parts[0] + '.' + parts[1].slice(0, 2);
              }
              setExchangeRate(val);
            }}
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
            placeholder="Broker, exchange o entidad en donde se realizó la transacción"
            required
          />
        </div>

        <div style={{ gridColumn: '1 / -1', marginTop: '1rem' }}>
          <button type="submit" disabled={loading} style={{ width: '100%', padding: '1rem', background: 'var(--accent)', color: 'var(--accent-text)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
            {loading ? 'Guardando...' : 'Guardar Transacción'}
          </button>
        </div>
      </form>
    </div>
  );
}
