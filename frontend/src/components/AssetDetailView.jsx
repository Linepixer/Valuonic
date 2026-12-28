import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, RefreshCw, AlertTriangle } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, ReferenceLine, Tooltip, ResponsiveContainer, useChartWidth } from 'recharts';
import { dateAxisProps, formatTooltipDate, toIsoDate } from '../chartDates';
import api from '../api';
import { adjustForSplits, visibleSplits } from '../splits';
import { getAssetIcon } from './AssetIcon';
import Reveal from './Reveal';

const SPLIT_LABEL_WIDTH = 180;

// Recharts passes `viewBox`. The text goes to the right of the line, where the price has just dropped and there is
// room, unless it would run out of the chart.
function SplitLabel({ viewBox, split, ticker }) {
  const chartWidth = useChartWidth() ?? 0;
  const fitsRight = viewBox.x + SPLIT_LABEL_WIDTH <= chartWidth;
  const text = {
    x: viewBox.x + (fitsRight ? 10 : -10),
    textAnchor: fitsRight ? 'start' : 'end',
    // The outline keeps it readable when the curve passes behind.
    stroke: 'var(--bg-card)', strokeWidth: 4, paintOrder: 'stroke',
  };
  const format = (value) => value.toLocaleString('es-AR', { maximumFractionDigits: 4 });
  // Written the way BYMA publishes them: 60:1 is 60 CEDEARs per share.
  const title = split.type === 'stock_split' ? `Split ${format(split.ratio)}:1` : `Cambio de ratio a ${format(split.new_ratio)}:1`;
  return (
    <g>
      <text {...text} y={viewBox.y + 14} fill="var(--text-main)" fontSize={13} fontWeight={600}>{title}</text>
      <text {...text} y={viewBox.y + 32} fill="var(--text-muted)" fontSize={12}>1 {ticker} pasó a ser {format(split.ratio)}</text>
    </g>
  );
}

export default function AssetDetailView({ asset, currency, onBack }) {
  const [data, setData] = useState([]);
  const [splits, setSplits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [timeRange, setTimeRange] = useState('1M');

  const filteredData = useMemo(() => {
    if (!data || data.length === 0) return [];
    if (timeRange === 'MAX') return data;

    const now = new Date();
    let cutoffDate = new Date();

    switch (timeRange) {
      case '1S': cutoffDate.setDate(now.getDate() - 7); break;
      case '1M': cutoffDate.setMonth(now.getMonth() - 1); break;
      case '3M': cutoffDate.setMonth(now.getMonth() - 3); break;
      case '6M': cutoffDate.setMonth(now.getMonth() - 6); break;
      case '1A': cutoffDate.setFullYear(now.getFullYear() - 1); break;
      default: break;
    }

    const cutoffStr = toIsoDate(cutoffDate);
    const filtered = data.filter(d => d.date >= cutoffStr);

    if (filtered.length < 2) return data.slice(-2);
    return filtered;
  }, [data, timeRange]);
  const dateAxis = useMemo(() => dateAxisProps(filteredData), [filteredData]);

  useEffect(() => {
    const fetchHistory = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get(`/assets/${asset.ticker}/history`);
        setData(res.data.history || []);
        setSplits(res.data.splits || []);
      } catch (err) {
        console.error("Error fetching asset history:", err);
        setError('No se pudo cargar el historial de precios.');
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [asset.ticker]);

  const isArs = currency === 'ARS';
  const dataKey = isArs ? 'price_ars' : 'price_usd';

  const formatCurrency = (value) => {
    // An unknown ticker in the URL has no price to show.
    if (!Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: currency,
      minimumFractionDigits: isArs ? 0 : 2,
      maximumFractionDigits: isArs ? 0 : 2,
    }).format(value).replace('US$', 'USD');
  };

  let color = 'var(--accent)';
  if (filteredData.length > 1) {
    // Measured in today's units: a split lowers the curve, but it is not a loss.
    const comparable = adjustForSplits(filteredData, splits);
    const firstValue = comparable[0][dataKey];
    const lastValue = comparable[comparable.length - 1][dataKey];
    color = lastValue >= firstValue ? 'var(--profit)' : 'var(--loss)';
  }

  const currentPrice = isArs ? asset.current_price_ars : asset.current_price_usd;

  return (
    <div style={{ paddingBottom: '2rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '2rem' }}>
        <button
          onClick={onBack}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            background: 'transparent', border: 'none',
            color: 'var(--text-muted)', cursor: 'pointer',
            fontSize: '1rem'
          }}
        >
          <ArrowLeft size={20} /> Volver
        </button>
      </div>

      <Reveal key={currency} className="card detail-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: '0 0 0.5rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '2rem' }}>
              <span style={{ display: 'flex', marginRight: '0.35rem' }}>{getAssetIcon(asset.ticker, 44)}</span>
              {asset.ticker} <span className="text-muted" style={{ fontSize: '1.25rem', fontWeight: 'normal' }}>{asset.name}</span>
            </h2>
            <div className="summary-label">Precio Actual ({currency})</div>
            <div className="summary-value" style={{ margin: 0, fontSize: '2.5rem' }}>
              {formatCurrency(currentPrice)}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
          <h3 style={{ margin: 0, color: 'var(--text-muted)', fontWeight: 500 }}>Historial de precios</h3>
          {!loading && !error && data.length > 0 && (
            <div style={{ display: 'flex', gap: '0.25rem', background: 'rgba(255,255,255,0.05)', padding: '0.25rem', borderRadius: '8px', flexWrap: 'wrap' }}>
              {['1S', '1M', '3M', '6M', '1A', 'MAX'].map(range => (
                <button
                  key={range}
                  onClick={() => setTimeRange(range)}
                  style={{
                    background: timeRange === range ? 'rgba(255,255,255,0.1)' : 'transparent',
                    border: 'none',
                    color: timeRange === range ? 'var(--text-main)' : 'var(--text-muted)',
                    padding: '0.25rem 0.75rem',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    fontWeight: timeRange === range ? 'bold' : 'normal',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  {range}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <div className="text-muted flex-row" style={{ justifyContent: 'center', height: '400px' }}>
            <RefreshCw className="animate-spin" /> Cargando gráfico...
          </div>
        ) : error ? (
          <div className="text-loss flex-row" style={{ justifyContent: 'center', height: '400px' }}>
            <AlertTriangle /> {error}
          </div>
        ) : data.length === 0 ? (
          <div className="text-muted" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px', border: '1px dashed var(--border)', borderRadius: 'var(--radius-lg)' }}>
            No hay datos históricos registrados para este activo.
          </div>
        ) : (
          <div style={{ width: '100%', height: 450 }}>
            <ResponsiveContainer>
              <AreaChart key={`${timeRange}-${dataKey}`} data={filteredData} margin={{ top: 20, right: 0, left: 10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorAsset" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                  dy={10}
                  minTickGap={40}
                  {...dateAxis}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--text-muted)', fontSize: 11, dx: 10, dy: -10, textAnchor: 'start' }}
                  tickFormatter={(value) => {
                    if (value >= 1000000) return `$${(value / 1000000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
                    if (value >= 1000) return `$${(value / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k`;
                    return `$${value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                  }}
                  width={1}
                  domain={['auto', 'auto']}
                  mirror={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    color: 'var(--text-main)',
                    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.5)'
                  }}
                  itemStyle={{ color: 'var(--text-main)', fontWeight: 'bold' }}
                  formatter={(value) => [formatCurrency(value), 'Precio']}
                  labelStyle={{ color: 'var(--text-muted)', marginBottom: '5px' }}
                  labelFormatter={formatTooltipDate}
                />
                  <Area
                    type="monotone"
                    dataKey={dataKey}
                    stroke={color}
                    fillOpacity={1}
                    fill="url(#colorAsset)"
                    strokeWidth={3}
                    animationBegin={200}
                    animationDuration={1500}
                    activeDot={{ r: 6, fill: color, stroke: 'var(--bg-main)', strokeWidth: 2 }}
                  />
                  {visibleSplits(filteredData, splits).map(split => (
                    <ReferenceLine
                      key={split.date}
                      x={split.date}
                      stroke="var(--text-muted)"
                      strokeDasharray="6 4"
                      strokeWidth={1.5}
                      label={<SplitLabel split={split} ticker={asset.ticker} />}
                    />
                  ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Reveal>
    </div>
  );
}
