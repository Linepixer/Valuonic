import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useGoogleLogin } from '@react-oauth/google';
import api from '../api';
import es from '../locales/es.json';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useToast } from '../context/useToast';
import AppVersion from './AppVersion';
import './Auth.css';
import Logo from './Logo';
import PasswordMeter from './PasswordMeter';
import { isAccepted, ratePassword } from '../passwordRules';

export default function Auth({ onLogin }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [isLogin, setIsLogin] = useState(() => {
    return location.pathname !== '/signup';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { showToast } = useToast();
  const [emptyFields, setEmptyFields] = useState([]);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);

  const [name, setName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);

  const t = es.auth;

  const passwordRating = ratePassword(password, { email, name });

  useEffect(() => {
    const isSignup = location.pathname === '/signup';
    if (location.pathname !== '/login' && !isSignup) {
      const search = location.search;
      navigate('/login' + search, { replace: true });
      setIsLogin(true);
    } else {
      setIsLogin(!isSignup);
    }
  }, [location.pathname, location.search, navigate]);

  const toggleMode = (loginMode) => {
    setIsLogin(loginMode);
    setEmptyFields([]);
    setTermsAccepted(false);
    const newPath = loginMode ? '/login' : '/signup';
    if (location.pathname !== newPath) {
      navigate(newPath);
    }
  };

  const googleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      setIsLoading(true);
      
      try {
        // The sign-up screen doesn't show the choice.
        await api.post('/google', { token: tokenResponse.access_token, remember: !isLogin || staySignedIn });
        showToast('¡Bienvenido a Valuonic!', 'success');
        onLogin();
        navigate('/');
      } catch {
        showToast('Error al iniciar sesión con Google', 'error');
      } finally {
        setIsLoading(false);
      }
    },
    onError: () => {
      showToast('Login con Google cancelado o fallido', 'error');
    }
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setNeedsVerification(false);

    if (isLogin) {
      const currentEmpty = [];
      if (!email.trim()) currentEmpty.push('email');
      if (!password.trim()) currentEmpty.push('password');

      if (currentEmpty.length > 0) {
        setEmptyFields(currentEmpty);
        showToast('Completá los campos requeridos para continuar', 'error');
        return;
      }
    } else {
      const currentEmpty = [];
      if (!name.trim()) currentEmpty.push('name');
      if (!email.trim()) currentEmpty.push('email');
      if (!password.trim()) currentEmpty.push('password');
      if (!confirmPassword.trim()) currentEmpty.push('confirmPassword');
      if (!termsAccepted) currentEmpty.push('termsAccepted');
      
      if (currentEmpty.length > 0) {
        setEmptyFields(currentEmpty);
        if (!termsAccepted && currentEmpty.length === 1) {
          showToast('Tenés que aceptar los Términos de servicio', 'error');
        } else {
          showToast('Completá los campos requeridos para continuar', 'error');
        }
        return;
      }

      if (!isAccepted(passwordRating)) {
        setEmptyFields(['password']);
        showToast(`Contraseña: ${passwordRating.hint.toLowerCase()}`, 'error');
        return;
      }

      if (password !== confirmPassword) {
        showToast(t.passwordMismatch, 'error');
        return;
      }
    }

    setIsLoading(true);

    try {
      if (isLogin) {
        const formData = new URLSearchParams();
        formData.append('username', email);
        formData.append('password', password);
        formData.append('remember', staySignedIn);

        await api.post('/login', formData, {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });

        onLogin();
      } else {
        await api.post('/users/', { email, password, name: name || null });
        setIsLogin(true);
        showToast(t.registerSuccess, 'success');
      }
    } catch (err) {
      if (err.response?.status === 403 && err.response?.data?.detail === 'not_verified') {
        showToast(t.notVerified, 'error');
        setNeedsVerification(true);
      } else {
        showToast(err.response?.data?.detail || t.defaultError, 'error');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setIsResending(true);
    try {
      await api.post('/resend-verification', { email });
      showToast(t.emailSent, 'success');
      setNeedsVerification(false);
    } catch (err) {
      showToast(err.response?.data?.detail || t.defaultError, 'error');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="auth-layout">
      {/* Top Header Grid Line */}
      <header className="auth-header">
        <div className="auth-logo" onClick={() => navigate('/')}>
          <Logo style={{ height: '32px' }} />
        </div>
      </header>

      {/* Middle Content */}
      <main className="auth-main">
        {/* Glow effect strictly inside main content */}
        <div className="auth-ambient-glow"></div>

        {/* Left Panel */}
        <div className="auth-left">
          <div className="auth-visual-content">
            <h1 className="auth-visual-title">Invertí con <span>claridad</span></h1>
            <p className="auth-visual-desc">Controlá tus inversiones con una aplicación para el mercado argentino.</p>

            <ul className="auth-features-list">
              <li>
                <div className="feature-icon"></div>
                <div className="feature-text">
                  <h3>Plataforma 100% bimonetaria</h3>
                  <p>Controlá tus inversiones en pesos y dólares sin que la inflación argentina te distorsione tus ganancias.</p>
                </div>
              </li>
              <li>
                <div className="feature-icon"></div>
                <div className="feature-text">
                  <h3>Cotización en tiempo real y valuación total de tu portafolio</h3>
                  <p>Combiná CEDEARs, Criptos, Dólares y mirá el valor total de tus activos de forma centralizada y a la cotización del momento.</p>
                </div>
              </li>
              <li>
                <div className="feature-icon"></div>
                <div className="feature-text">
                  <h3>Evolución histórica de tu patrimonio</h3>
                  <p>Medí la evolución de tu patrimonio con el paso del tiempo y consultá la cotización de tus activos en el pasado.</p>
                </div>
              </li>
              <li>
                <div className="feature-icon"></div>
                <div className="feature-text">
                  <h3>Compará el rendimiento anualizado de tus inversiones frente a la inflación</h3>
                  <p>Revisá si le ganaste a la inflación del dólar con el cálculo preciso de tu rendimiento anualizado.</p>
                </div>
              </li>
            </ul>
          </div>
        </div>

        {/* Right Panel */}
        <div className="auth-right">
          <div className="auth-form-container" key={isLogin ? 'login' : 'signup'}>
            <h2 className="auth-title">{isLogin ? "Ingresá a tu cuenta" : "Creá tu cuenta"}</h2>
            <p className="auth-subtitle">{isLogin ? "Ingresá tus credenciales para continuar." : "Ingresá tus datos para registrarte."}</p>

            <button className="btn-google" type="button" onClick={() => googleLogin()}>
              <img src="https://www.svgrepo.com/show/475656/google-color.svg" alt="Google" />
              Continuar con Google
            </button>

            <div className="auth-divider">o continuá con email</div>

            {needsVerification && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={isResending}
                className="btn-auth-submit"
                style={{ background: 'transparent', border: '1px solid var(--accent)', color: 'var(--accent)', marginBottom: '1.5rem' }}
              >
                {isResending ? <Loader2 className="animate-spin" size={20} /> : t.resendEmail}
              </button>
            )}

            <form onSubmit={handleSubmit} noValidate>
              {!isLogin && (
                <div className="auth-input-group">
                  <label className="auth-label">NOMBRE COMPLETO</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    autoComplete="name"
                    placeholder="¿Cómo te llamás?"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (emptyFields.includes('name')) setEmptyFields(prev => prev.filter(f => f !== 'name'));
                    }}
                    className={`auth-input ${emptyFields.includes('name') ? 'input-error' : ''}`}
                  />
                </div>
              )}

              <div className="auth-input-group">
                <label className="auth-label">EMAIL</label>
                <input
                  type="email"
                  required
                  placeholder={isLogin ? "Escribí tu email" : "¿Cuál es tu email?"}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emptyFields.includes('email')) setEmptyFields(prev => prev.filter(f => f !== 'email'));
                  }}
                  className={`auth-input ${emptyFields.includes('email') ? 'input-error' : ''}`}
                  autoFocus={isLogin && window.innerWidth > 768}
                />
              </div>

              <div className="auth-input-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label className="auth-label" style={{ marginBottom: 0 }}>CONTRASEÑA</label>
                  {isLogin && (
                    <button
                      type="button"
                      onClick={() => navigate('/forgot-password')}
                      className="auth-forgot-link"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  )}
                </div>
                <div className="password-input-wrapper">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    aria-describedby={isLogin ? undefined : 'signup-password-hint'}
                    placeholder={isLogin ? "Escribí tu contraseña" : "Escribí una contraseña"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (emptyFields.includes('password')) setEmptyFields(prev => prev.filter(f => f !== 'password'));
                    }}
                    className={`auth-input ${emptyFields.includes('password') ? 'input-error' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="auth-password-toggle"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {!isLogin && <PasswordMeter id="signup-password-hint" rating={passwordRating} />}
              </div>

              {isLogin && (
                <div className="auth-remember-me">
                  <label className="checkbox-container">
                    <input
                      type="checkbox"
                      checked={staySignedIn}
                      onChange={(e) => setStaySignedIn(e.target.checked)}
                    />
                    <span className="checkmark">
                      {staySignedIn && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>}
                    </span>
                    Mantener la sesión abierta
                  </label>
                </div>
              )}

              {!isLogin && (
                <>
                  <div className="auth-input-group">
                    <label className="auth-label">CONFIRMAR CONTRASEÑA</label>
                    <div className="password-input-wrapper">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        placeholder="Volvé a escribir tu contraseña"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (emptyFields.includes('confirmPassword')) setEmptyFields(prev => prev.filter(f => f !== 'confirmPassword'));
                        }}
                        className={`auth-input ${emptyFields.includes('confirmPassword') ? 'input-error' : ''}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="auth-password-toggle"
                      >
                        {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  <div className="auth-remember-me" style={{ marginTop: '0.5rem' }}>
                    <label className="checkbox-container">
                      <input 
                        type="checkbox" 
                        required 
                        checked={termsAccepted}
                        onChange={(e) => {
                          setTermsAccepted(e.target.checked);
                          if (emptyFields.includes('termsAccepted')) setEmptyFields(prev => prev.filter(f => f !== 'termsAccepted'));
                        }}
                      />
                      <span className={`checkmark ${emptyFields.includes('termsAccepted') ? 'input-error' : ''}`}>
                        {termsAccepted && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>}
                      </span>
                      <span>Acepto los <Link to="/terms" target="_blank" style={{ color: '#10B981', textDecoration: 'none' }}>Términos de servicio</Link> y la <Link to="/privacy" target="_blank" style={{ color: '#10B981', textDecoration: 'none' }}>Política de privacidad</Link></span>
                    </label>
                  </div>
                </>
              )}

              <button type="submit" disabled={isLoading} className="btn-auth-submit">
                {isLoading ? <Loader2 className="animate-spin" size={20} /> : (isLogin ? "Ingresar" : "Crear cuenta")}
              </button>
            </form>

            <p className="auth-switch">
              {isLogin ? "¿No tenés cuenta? " : "¿Ya tenés cuenta? "}
              <span onClick={() => toggleMode(!isLogin)}>
                {isLogin ? "Registrate" : "Ingresá"}
              </span>
            </p>
          </div>
        </div>
      </main>

      {/* Bottom Footer Grid Line */}
      <footer className="auth-footer">
        <div className="auth-footer-left-text">
          Valuonic &copy; 2026 &mdash; Proyecto de código abierto para seguimiento de inversiones personales.
        </div>
        <div className="auth-footer-right-text">
          <Link to="/terms" target="_blank" style={{ color: 'inherit', textDecoration: 'none', marginRight: '1rem' }}>Términos de Servicio</Link>
          <Link to="/privacy" target="_blank" style={{ color: 'inherit', textDecoration: 'none', marginRight: '1rem' }}>Política de Privacidad</Link>
          <span className="footer-contact">Contacto: <a href="mailto:diazmatias@linepixer.com" style={{ color: 'inherit', textDecoration: 'none' }}>diazmatias@linepixer.com</a></span>
          <AppVersion />
        </div>
      </footer>
    </div>
  );
}
