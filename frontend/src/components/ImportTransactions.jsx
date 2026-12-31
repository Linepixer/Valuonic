import { useState, useRef } from 'react';
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2 } from 'lucide-react';
import api from '../api';
import Reveal from './Reveal';
import { formatCents, formatQuantity } from '../amounts';
import { decodeCsv, parseTransactionsCsv } from '../transactionsImport';

const PROBLEMS_SHOWN = 5;

const formatDate = (dateString) => {
  const d = new Date(dateString);
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(d);
};

export default function ImportTransactions({ onImportSuccess, onCancel, onDataChanged, assets = [] }) {
  const [file, setFile] = useState(null);
  const [previewData, setPreviewData] = useState([]);
  const [problems, setProblems] = useState([]);
  const [showsAllProblems, setShowsAllProblems] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importedCount, setImportedCount] = useState(null);
  const fileInputRef = useRef(null);

  const readFile = async (selectedFile) => {
    if (!selectedFile) return;
    if (!/\.csv$/i.test(selectedFile.name)) {
      setProblems([{ text: 'Elegí un archivo CSV. Si lo tenés en Excel, guardalo con "Guardar como" y el tipo CSV.' }]);
      return;
    }
    try {
      const text = decodeCsv(await selectedFile.arrayBuffer());
      const result = parseTransactionsCsv(text, { tickers: assets.map(asset => asset.ticker.toUpperCase()) });
      setPreviewData(result.transactions);
      setProblems(result.problems);
      setShowsAllProblems(false);
      setFile(selectedFile);
    } catch (err) {
      console.error('Error reading the file:', err);
      setProblems([{ text: 'No se pudo leer el archivo.' }]);
    }
  };

  const handleFileChange = (e) => readFile(e.target.files[0]);

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    readFile(e.dataTransfer.files[0]);
  };

  const submitImport = async () => {
    setLoading(true);
    try {
      await api.post('/transactions/bulk', previewData);
      setImportedCount(previewData.length);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      console.error("Error bulk importing:", err);
      setProblems([{ text: err.response?.data?.detail || 'Error al importar las transacciones. Probá de nuevo.' }]);
      setLoading(false);
    }
  };

  const resetState = () => {
    setFile(null);
    setPreviewData([]);
    setProblems([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  if (importedCount !== null) {
    return (
      <Reveal key="imported" className="card" style={{ padding: '4rem 2rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', minHeight: '400px' }}>
        <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '1rem', borderRadius: '50%', marginBottom: '1.5rem' }}>
          <CheckCircle2 size={48} color="var(--profit)" />
        </div>
        <h2 style={{ marginBottom: '1rem', fontSize: '1.8rem', fontWeight: 600 }}>¡Importación exitosa!</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '2.5rem', fontSize: '1.1rem' }}>
          Se importaron correctamente {importedCount} transacciones a tu portafolio.
        </p>
        <button
          className="btn-primary"
          onClick={() => onImportSuccess(importedCount)}
          style={{ padding: '0.8rem 2rem', fontSize: '1rem' }}
        >
          Volver a transacciones
        </button>
      </Reveal>
    );
  }

  const wrongRows = problems.filter(problem => problem.row);
  const hiddenRows = showsAllProblems ? 0 : Math.max(0, wrongRows.length - PROBLEMS_SHOWN);
  const problemsBox = problems.length > 0 && (
    <div role="alert" style={{ padding: '1.25rem 1.5rem', background: 'var(--bg-main)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
        <AlertCircle size={20} color="var(--loss)" style={{ flexShrink: 0, marginTop: '0.1rem' }} />
        <div style={{ overflowWrap: 'anywhere' }}>
          <div className="font-semibold">
            {wrongRows.length === 0 ? problems[0].text : (wrongRows.length === 1 ? '1 fila con problemas' : `${wrongRows.length} filas con problemas`)}
          </div>
          {file && <div className="text-muted" style={{ fontSize: '0.9rem', marginTop: '0.2rem' }}>No se importó nada. Corregí el archivo y volvé a elegirlo.</div>}
        </div>
      </div>
      {wrongRows.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          {wrongRows.slice(0, wrongRows.length - hiddenRows).map(({ row, text }) => (
            <div key={row} className="import-problem"><span>Fila {row}</span><span>{text}</span></div>
          ))}
          {wrongRows.length > PROBLEMS_SHOWN && (
            <button className="btn-secondary" style={{ marginTop: '0.75rem' }} onClick={() => setShowsAllProblems(shows => !shows)}>
              {showsAllProblems ? 'Ver menos' : `Ver ${hiddenRows} más`}
            </button>
          )}
        </div>
      )}
    </div>
  );
  // Newest first on screen, but sent as they come in the file, so a row the API rejects can be found there.
  const preview = [...previewData].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return (
    <Reveal className="card">
      <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1.5rem' }}>
        <Upload size={24} color="var(--accent)" />
        Importar transacciones
      </h2>

      {!file ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {problemsBox}
          {/* Instructions */}
          <div style={{ background: 'var(--bg-main)', padding: '2rem', borderRadius: '12px', border: '1px solid var(--border)' }}>
            <div className="responsive-flex" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem' }}>
              <div>
                <h3 style={{ marginTop: 0, fontSize: '1.2rem', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  Especificaciones de formato
                </h3>
                <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.95rem', maxWidth: '800px', lineHeight: 1.5 }}>
                  El archivo a importar debe ser un CSV válido. La primera fila debe contener las cabeceras exactas de las columnas.
                </p>
              </div>
              <a
                href="/transactions_example.csv"
                download="transactions_example.csv"
                className="btn-secondary"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none', whiteSpace: 'nowrap' }}
              >
                <FileSpreadsheet size={18} />
                Descargar plantilla
              </a>
            </div>

            <div style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden', marginBottom: '1rem' }}>
              <div className="format-grid-header hide-on-mobile" style={{ display: 'grid', gridTemplateColumns: '150px 1fr 1fr', background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid var(--border)' }}>
                <div style={{ padding: '12px 20px', color: 'var(--text-muted)', fontWeight: 600 }}>Columna</div>
                <div style={{ padding: '12px 20px', color: 'var(--text-muted)', fontWeight: 600 }}>Descripción</div>
                <div style={{ padding: '12px 20px', color: 'var(--text-muted)', fontWeight: 600 }}>Formato</div>
              </div>
              <div className="format-grid-body">
                {[
                  {
                    name: "Fecha",
                    desc: "Fecha y hora a la que se realizó la transacción.",
                    format: "Formato requerido: DD/MM/YYYY HH:MM, en hora de Argentina",
                    badges: ["01/07/2026 14:30"]
                  },
                  {
                    name: "Activo",
                    desc: "Ticker del instrumento financiero.",
                    format: "Tickers actualmente registrados en el sistema:",
                    badges: assets.length > 0 ? assets.map(a => a.ticker) : ["SPY", "BTC", "USD"]
                  },
                  {
                    name: "Tipo",
                    desc: "Tipo de operación realizada.",
                    format: "Tipos de operación aceptados:",
                    badges: ["Compra", "Venta", "Intereses", "Fee de Red"]
                  },
                  {
                    name: "Cantidad",
                    desc: "Cantidad de unidades operadas.",
                    format: "Solo números. Punto (.) para los decimales, o coma si el archivo está separado por punto y coma.",
                    badges: ["10", "0.05", "150.5"]
                  },
                  {
                    name: "Precio unitario",
                    desc: "Precio por unidad del activo.",
                    format: "Solo números. Punto (.) para los decimales, o coma si el archivo está separado por punto y coma.",
                    badges: ["62000.50", "4500"]
                  },
                  {
                    name: "Divisa operada",
                    desc: "Moneda en la que se realizó la operación.",
                    format: "Divisas disponibles:",
                    badges: ["USD", "ARS"]
                  },
                  {
                    name: "Plataforma",
                    desc: "Entidad financiera, broker o exchange.",
                    format: "Texto libre para identificar la plataforma.",
                    badges: ["Binance", "BullMarket", "Balanz"]
                  }
                ].map((doc, idx, arr) => (
                  <div key={idx} className="format-grid-row" style={{ display: 'grid', gridTemplateColumns: '150px 1fr 1fr', borderBottom: idx === arr.length - 1 ? 'none' : '1px solid var(--border)' }}>
                    <div className="format-col-name" style={{ padding: '16px 20px', fontWeight: 600, color: 'var(--text-main)' }}>
                      {doc.name}
                    </div>
                    <div className="format-col-desc" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{doc.desc}</span>
                    </div>
                    <div className="format-col-format" style={{ padding: '16px 20px' }}>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '8px' }}><em>{doc.format}</em></div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {doc.badges.map((b, i) => (
                          <span key={i} style={{
                            background: 'rgba(255,255,255,0.08)',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '0.8rem',
                            color: 'var(--text-main)',
                            border: '1px solid rgba(255,255,255,0.1)'
                          }}>
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '1rem' }}>
              <div style={{ width: '16px', height: '16px', borderRadius: '50%', background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#000', fontWeight: 'bold', fontSize: '10px' }}>i</div>
              <span>La cotización histórica del dólar se asignará de forma automática según la fecha de cada operación.</span>
            </div>
          </div>

          {/* Upload Area */}
          <div
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            style={{
              border: '2px dashed var(--border)',
              borderRadius: '8px',
              padding: '4rem 2rem',
              textAlign: 'center',
              cursor: 'pointer',
              transition: 'border-color 0.2s',
              background: 'rgba(0,0,0,0.2)'
            }}
            onClick={() => fileInputRef.current.click()}
            onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent)'}
            onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}
          >
            <Upload size={48} color="var(--text-muted)" style={{ marginBottom: '1rem' }} />
            <h3 style={{ margin: '0 0 0.5rem 0' }}>Arrastra tu archivo CSV aquí</h3>
            <p style={{ color: 'var(--text-muted)', margin: 0 }}>O haz clic para seleccionar un archivo</p>
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: 'none' }}
              accept=".csv"
              onChange={handleFileChange}
            />
          </div>

        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          <div className="responsive-flex" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', background: 'rgba(255,255,255,0.03)', padding: '1rem 1.5rem', borderRadius: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <FileSpreadsheet color="var(--accent)" />
              <span className="font-semibold">{file.name}</span>
              {problems.length === 0 && <span className="badge" style={{ marginLeft: '10px' }}>{previewData.length} operaciones identificadas</span>}
            </div>
            <button className="btn-secondary" onClick={resetState}>Cambiar archivo</button>
          </div>

          {problemsBox}

          {problems.length === 0 && previewData.length > 0 && (
            <>
              <h3 style={{ marginBottom: '0.5rem' }}>Vista previa</h3>
              <div className="table-container" style={{ maxHeight: '400px', overflowY: 'auto', overflowX: 'auto' }}>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Fecha y hora</th>
                      <th>Activo</th>
                      <th>Tipo</th>
                      <th className="text-right">Cantidad</th>
                      <th className="text-right">Precio Un.</th>
                      <th>Moneda</th>
                      <th>Plataforma</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, idx) => (
                      <tr key={idx}>
                        <td data-label="Fecha y hora" className="text-muted">{formatDate(row.timestamp)}</td>
                        <td data-label="Activo" className="font-semibold">{row.ticker}</td>
                        <td data-label="Tipo" style={{ whiteSpace: 'nowrap' }}>{row.type}</td>
                        <td data-label="Cantidad" className="text-right">
                          {row.quantity === 0 ? '-' : formatQuantity(row.quantity)}
                        </td>
                        <td data-label="Precio Un." className="text-right">
                          {formatCents(row.quantity === 0 ? row.total_value : row.price_per_unit)}
                        </td>
                        <td data-label="Moneda">{row.operated_currency}</td>
                        <td data-label="Plataforma" className="text-muted">{row.platform || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                <button
                  className="btn-secondary"
                  onClick={onCancel}
                  style={{ flex: 1 }}
                  disabled={loading}
                >
                  Cancelar
                </button>
                <button
                  className="btn-primary"
                  onClick={submitImport}
                  style={{ flex: 2, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px' }}
                  disabled={loading}
                >
                  {loading ? 'Importando...' : (
                    <>
                      <CheckCircle2 size={20} />
                      Importar transacciones
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Reveal>
  );
}
