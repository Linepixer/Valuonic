import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { TrendingUp, Calendar, ArrowRight, HelpCircle } from 'lucide-react';
import api from '../api';
import { investmentPace, monthlyNetInvestment } from '../investments';

export default function MonthlyInvestmentWidget({ currency }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/transactions/');
      setData(monthlyNetInvestment(res.data, currency));
    } catch (err) {
      console.error("Error fetching transactions for widget", err);
    } finally {
      setLoading(false);
    }
  }, [currency]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const formatCurrency = (val) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(val).replace('US$', 'USD');
  };

  // Últimos 6 meses para la vista resumida (ordenados descendente para la tablita, de más nuevo a más viejo)
  const recentData = [...data].reverse().slice(0, 6);

  if (loading) {
    return (
      <div className="card" style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}>
        <div className="text-muted">Cargando histórico...</div>
      </div>
    );
  }

  const isEmpty = data.length === 0;
  const { average, months: paceMonths } = investmentPace(data);

  // Stats para el modal
  const totalAmount = Math.max(0, data.reduce((acc, curr) => acc + curr.amount, 0));
  const maxAmount = Math.max(...data.map(d => Math.max(0, d.amount)), 1);
  const positiveMonths = data.filter(d => d.amount > 0);
  const bestMonth = positiveMonths.length > 0
    ? positiveMonths.reduce((max, curr) => curr.amount > max.amount ? curr : max, positiveMonths[0])
    : { label: '-', amount: 0 };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
          <TrendingUp size={16} color="var(--text-muted)" />
          <h3 style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Ritmo de Inversión</h3>
          <div className="tooltip-container">
            <HelpCircle size={14} color="var(--text-muted)" style={{ cursor: 'help' }} />
            <div className="tooltip-content" style={{ bottom: '150%', left: '0', transform: 'translateX(-20%)', width: '250px' }}>
              Capital fresco que sumás por mes a tu portafolio, en promedio. Toma tus últimos 12 meses completos, incluidos los meses en los que no invertiste.
            </div>
          </div>
        </div>

        <div style={{ paddingBottom: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="text-muted" style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Promedio mensual{paceMonths > 1 ? ` · últimos ${paceMonths} meses` : ''}
          </div>
          <div className="font-semibold" style={{ fontSize: '1.25rem', color: 'var(--text-main)' }}>
            {formatCurrency(average)}
          </div>
        </div>

        <div style={{ marginTop: '0.25rem' }}>
          <div className="text-muted" style={{ fontSize: '0.75rem', marginBottom: '0.5rem' }}>Últimos 6 meses</div>
          {isEmpty ? (
            <div className="text-muted" style={{ fontSize: '0.8rem', textAlign: 'center', padding: '1rem 0' }}>
              Aún no hay compras registradas. Comenzá a invertir para medir tu ritmo.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              {recentData.map(item => (
                <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0', borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Calendar size={12} className="text-muted" />
                    <span style={{ fontSize: '0.85rem', textTransform: 'capitalize' }}>{item.label}</span>
                  </div>
                  <span className="font-semibold" style={{ fontSize: '0.85rem' }}>{formatCurrency(item.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!isEmpty && (
          <button 
            onClick={() => setIsModalOpen(true)}
            style={{ 
              marginTop: '0.5rem', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'flex-start', 
              gap: '0.5rem',
              padding: '0.5rem 0', 
              background: 'transparent', 
              border: 'none', 
              color: 'var(--text-muted)',
              cursor: 'pointer',
              transition: 'all 0.2s',
              fontSize: '0.8rem'
            }}
            onMouseOver={(e) => e.currentTarget.style.color = 'var(--text-main)'}
            onMouseOut={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
          >
            Ver todo el histórico <ArrowRight size={16} />
          </button>
        )}
      </div>

      {isModalOpen && !isEmpty && createPortal(
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setIsModalOpen(false); }}>
          <div className="modal-content" style={{ maxWidth: '600px', padding: '1.5rem', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '1.4rem' }}>
                <TrendingUp size={24} color="var(--accent)" /> Histórico de Aportes
              </h2>
              <button onClick={() => setIsModalOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}>&times;</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem' }}>
              <div style={{ background: 'var(--bg-main)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <div className="text-muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Invertido Histórico</div>
                <div className="font-semibold" style={{ fontSize: '1.4rem', color: 'var(--text-main)', marginTop: '0.3rem' }}>{formatCurrency(totalAmount)}</div>
              </div>
              <div style={{ background: 'var(--bg-main)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <div className="text-muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Mes Récord ({bestMonth.label})</div>
                <div className="font-semibold text-profit" style={{ fontSize: '1.4rem', marginTop: '0.3rem' }}>{formatCurrency(bestMonth.amount)}</div>
              </div>
            </div>
            
            <div style={{ maxHeight: '55vh', overflowY: 'auto', paddingRight: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {[...data].reverse().map(item => (
                <div key={item.key} style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 1rem', borderRadius: '6px', background: 'var(--bg-hover)' }}>
                  <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${Math.max(0, (item.amount / maxAmount) * 100)}%`, background: 'var(--accent)', opacity: 0.1, borderRadius: '6px', zIndex: 0 }}></div>
                  <span style={{ fontSize: '0.95rem', textTransform: 'capitalize', zIndex: 1 }}>{item.label}</span>
                  <span className="font-semibold" style={{ fontSize: '1.05rem', zIndex: 1 }}>{formatCurrency(item.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
