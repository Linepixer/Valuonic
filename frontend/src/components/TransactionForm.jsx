import { useState, useEffect } from 'react';
import api from '../api';
import { amountText, formatMoney, formatQuantity, parseAmount, roundAmount } from '../amounts';
import { toLocalDate } from '../chartDates';
import { DOLLAR_PEGGED } from '../investments';
import { CURRENCIES, FIRST_DAY, MAX_PLATFORM_LENGTH, TRANSACTION_TYPES, localDay, transactionProblems } from '../transactionRules';

// Bought with the MEP dollar, unlike crypto and banknotes; the rate itself comes from the API.
const CEDEARS = ['SPY', 'QQQ', 'GLD', 'DIA', 'NVDA', 'KO', 'MELI', 'AAPL', 'AMD', 'MSFT', 'META', 'TSLA', 'GOOGL', 'AMZN'];

const FIELDS = ['timestamp', 'ticker', 'quantity', 'price_per_unit', 'total_value', 'exchange_rate', 'platform'];

const onlyAmount = (text) => text.replace(/[^0-9.,]/g, '');

function Field({ name, label, problem, isWide, children }) {
  return (
    <div className={problem ? 'form-field invalid' : 'form-field'} style={isWide ? { gridColumn: '1 / -1' } : undefined}>
      <label className="summary-label" htmlFor={`tx-${name}`}>{label} <span className="text-loss">*</span></label>
      {children}
      <p className="field-problem" id={`tx-${name}-problem`} aria-live="polite">{problem}</p>
    </div>
  );
}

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
  const [loadingRate, setLoadingRate] = useState(false);
  const [platform, setPlatform] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // A field is only marked after leaving it or trying to save, not while it is being filled in.
  const [leftFields, setLeftFields] = useState([]);
  const [hasTriedToSave, setHasTriedToSave] = useState(false);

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
    if (!ticker || !operationDay || operationDay < FIRST_DAY) return;

    let cancelled = false;
    setLoadingRate(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/transactions/exchange-rate', { params: { ticker, day: operationDay } });
        // Whatever was typed meanwhile wins over the suggestion.
        if (!cancelled && res.data.rate) setExchangeRate(prev => prev === '' ? amountText(res.data.rate) : prev);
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
    setTotalValue(isPegged ? follow(parseAmount(quantity)) : '');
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

  const typedQuantity = parseAmount(quantity);
  const typedPrice = parseAmount(unitPrice);
  const typedTotal = parseAmount(totalValue);
  const operation = {
    timestamp,
    type,
    quantity: isCashInterest ? 0 : typedQuantity,
    // The field shows the one that follows in cents; what is saved is the exact number.
    price_per_unit: isCashInterest ? 0 : roundAmount(isTotalTyped ? typedTotal / typedQuantity : typedPrice),
    total_value: roundAmount(isCashInterest || isTotalTyped ? typedTotal : typedQuantity * typedPrice),
    operated_currency: operatedCurrency,
    exchange_rate: parseAmount(exchangeRate),
    platform: platform.trim(),
  };

  const getProblems = () => {
    const problems = transactionProblems(operation);
    if (!timestamp) problems.timestamp = 'Completá la fecha y la hora.';
    if (!ticker) problems.ticker = 'Elegí un activo.';
    if (!operation.platform) problems.platform = 'Completá la plataforma.';

    const amounts = [['exchange_rate', 'la cotización', exchangeRate], ['total_value', isCashInterest ? 'el monto' : 'el total', totalValue]];
    if (!isCashInterest) amounts.push(['quantity', 'la cantidad', quantity], ['price_per_unit', 'el precio', unitPrice]);
    for (const [field, name, text] of amounts) {
      if (text === '') problems[field] = `Completá ${name}.`;
      else if (Number.isNaN(parseAmount(text))) problems[field] = 'Usá un solo punto o coma, para los decimales.';
    }

    // It fills itself in once there is an asset.
    if (!ticker) delete problems.exchange_rate;
    // The one that follows is only wrong because of the others.
    const [typed, following] = isTotalTyped ? ['total_value', 'price_per_unit'] : ['price_per_unit', 'total_value'];
    if (!isCashInterest && (problems.quantity || problems[typed])) delete problems[following];
    return problems;
  };

  const problems = getProblems();
  const problemOf = (field) => (hasTriedToSave || leftFields.includes(field) ? problems[field] : undefined);

  const fieldProps = (field) => ({
    id: `tx-${field}`,
    onBlur: (e) => { if (e.target.value !== '') setLeftFields(prev => (prev.includes(field) ? prev : [...prev, field])); },
    'aria-invalid': Boolean(problemOf(field)),
    'aria-describedby': `tx-${field}-problem`,
    style: inputStyle,
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const firstWrong = FIELDS.find(field => problems[field]);
    if (firstWrong) {
      setHasTriedToSave(true);
      document.getElementById(`tx-${firstWrong}`).focus();
      return;
    }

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

  const hasSummary = ticker && !problems.quantity && !problems.price_per_unit && !problems.total_value;
  const summaryDetails = [
    !isCashInterest && `${formatMoney(operation.price_per_unit, operatedCurrency)} por unidad`,
    !problems.exchange_rate && `dólar a ${formatMoney(operation.exchange_rate, 'ARS')}`,
  ].filter(Boolean).join(' · ');

  const inputStyle = {
    padding: '0.75rem',
    background: 'var(--bg-main)',
    border: '1px solid var(--border)',
    color: 'var(--text-main)',
    borderRadius: '4px',
    width: '100%',
    marginTop: '0.5rem'
  };

  return (
    <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'start', gap: '1rem' }}>
      <Field name="timestamp" label="Fecha y Hora" problem={problemOf('timestamp')} isWide>
        <input
          {...fieldProps('timestamp')}
          type="datetime-local"
          value={timestamp}
          onChange={e => setTimestamp(e.target.value)}
          min={`${FIRST_DAY}T00:00`}
          max={`${localDay()}T23:59`}
        />
      </Field>

      <Field name="ticker" label="Activo" problem={problemOf('ticker')}>
        <select
          {...fieldProps('ticker')}
          value={ticker}
          onChange={handleTickerChange}
          style={{ ...inputStyle, color: ticker === '' ? 'var(--text-muted)' : 'var(--text-main)' }}
        >
          <option value="" disabled hidden>Ticker de la transacción</option>
          {TICKERS.map(t => <option key={t} value={t} style={{ color: 'var(--text-main)' }}>{t}</option>)}
        </select>
      </Field>

      <Field name="type" label="Tipo de Operación">
        <select id="tx-type" value={type} onChange={handleTypeChange} style={inputStyle}>
          {TRANSACTION_TYPES.map(op => <option key={op} value={op}>{op}</option>)}
        </select>
      </Field>

      {!isCashInterest && (
        <>
          <Field name="quantity" label="Cantidad" problem={problemOf('quantity')}>
            <input
              {...fieldProps('quantity')}
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={handleQuantityChange}
              placeholder={isFeeDeRed ? 'Cantidad descontada' : (isIntereses ? 'Unidades recibidas' : 'Unidades operadas')}
            />
          </Field>

          <Field name="price_per_unit" label="Precio Unitario" problem={problemOf('price_per_unit')}>
            <input
              {...fieldProps('price_per_unit')}
              type="text"
              inputMode="decimal"
              value={unitPrice}
              onChange={handleUnitPriceChange}
              placeholder={isFeeDeRed || isUnitInterest ? 'Cotización por unidad' : 'Monto operado por unidad'}
            />
          </Field>
        </>
      )}

      <Field name="total_value" label={isCashInterest ? 'Monto Recibido' : 'Valor Total'} problem={problemOf('total_value')}>
        <input
          {...fieldProps('total_value')}
          type="text"
          inputMode="decimal"
          value={totalValue}
          onChange={handleTotalValueChange}
          placeholder={isCashInterest ? 'Monto cobrado (ej: 35,50)' : (isFeeDeRed ? 'Costo equivalente del fee' : (isIntereses ? 'Valor de lo recibido' : 'Monto total operado'))}
        />
      </Field>

      <Field name="currency" label={isCashInterest ? 'Moneda Recibida' : (isIntereses ? 'Moneda del Precio' : 'Moneda Operada')}>
        <select id="tx-currency" value={operatedCurrency} onChange={handleCurrencyChange} style={inputStyle}>
          {CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
        </select>
      </Field>

      <Field name="exchange_rate" label={getExchangeRateLabel()} problem={loadingRate ? undefined : problemOf('exchange_rate')} isWide>
        <input
          {...fieldProps('exchange_rate')}
          type="text"
          inputMode="decimal"
          value={exchangeRate}
          onChange={e => setExchangeRate(onlyAmount(e.target.value))}
          placeholder={loadingRate ? 'Buscando la cotización...' : 'Precio del dólar al momento de la operación'}
        />
      </Field>

      <Field name="platform" label="Plataforma" problem={problemOf('platform')} isWide>
        <input
          {...fieldProps('platform')}
          type="text"
          value={platform}
          onChange={e => setPlatform(e.target.value)}
          maxLength={MAX_PLATFORM_LENGTH}
          placeholder="Broker, exchange o entidad en donde se realizó la transacción"
        />
      </Field>

      <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
        {hasSummary && (
          <div className="transaction-summary">
            <div>
              <div className="font-semibold">{type} de {!isCashInterest && formatQuantity(operation.quantity)} {ticker}</div>
              <div className="text-muted">{summaryDetails}</div>
            </div>
            <div className="transaction-summary-total">{formatMoney(operation.total_value, operatedCurrency)}</div>
          </div>
        )}
        {error && <p className="transaction-error" role="alert">{error}</p>}
        <button type="submit" disabled={loading} style={{ width: '100%', padding: '1rem', background: 'var(--accent)', color: 'var(--accent-text)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
          {loading ? 'Guardando...' : 'Guardar Transacción'}
        </button>
      </div>
    </form>
  );
}
