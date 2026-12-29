// The same rules as backend/app/core/passwords.py, which has the final say. Here they only warn while typing.
export const MIN_LENGTH = 8;
export const MAX_BYTES = 72;

export const COMMON_WORDS = new Set(`
  password contrasena clave secreto admin administrador usuario user login welcome letmein
  qwerty qwer asdf asdfgh zxcvbnm abc abcd 1q2w3e4r 1qaz2wsx 11223344
  hola holamundo teamo tequiero iloveyou amor familia dios jesus princesa mariposa estrella
  argentina buenosaires boca bocajuniors river riverplate racing independiente sanlorenzo
  messi maradona futbol football superman batman pokemon dragon monkey sunshine
  valuonic inversiones inversion acciones bitcoin cripto dolar dolares plata dinero
`.trim().split(/\s+/));

const SEQUENCES = ['01234567890123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']
  .flatMap(sequence => [sequence, [...sequence].reverse().join('')]);

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

const isCommon = (password) => {
  const text = plain(password);
  const word = text.replace(/^[^a-z]+|[^a-z]+$/g, '');
  return new Set(text).size <= 3
    || COMMON_WORDS.has(text)
    || COMMON_WORDS.has(word)
    || SEQUENCES.some(sequence => sequence.includes(text));
};

const isPersonal = (password, email, name) => {
  const text = plain(password);
  const address = plain(email);
  const mailbox = address.split('@')[0];
  return address.includes(text) || [address, mailbox, ...`${mailbox} ${plain(name)}`.split(/[^a-z0-9]+/)]
    .some(word => word.length >= 4 && text.includes(word) && text.length - word.length < 5);
};

// `level` is how many of the four bars are filled. Until it's long enough there is nothing wrong yet, only pending.
export const ratePassword = (password, { email, name } = {}) => {
  const length = [...password].length;
  const missing = MIN_LENGTH - length;
  if (length === 0) return { level: 0, status: 'pending', hint: `Al menos ${MIN_LENGTH} caracteres` };
  if (missing > 0) {
    return { level: 1, status: 'pending', hint: missing === 1 ? 'Falta 1 carácter' : `Faltan ${missing} caracteres` };
  }
  const reject = (hint) => ({ level: 1, status: 'rejected', hint });
  if (new TextEncoder().encode(password).length > MAX_BYTES) return reject('Es demasiado larga, probá con una más corta');
  if (isCommon(password)) return reject('Es muy común, probá con otra');
  if (isPersonal(password, email ?? '', name ?? '')) return reject('Se parece a tu nombre o tu email, probá con otra');
  if (length < 11) return { level: 2, status: 'fair', hint: 'Sirve. Más larga sería mejor' };
  return { level: length < 14 ? 3 : 4, status: 'good', hint: length < 14 ? 'Buena' : 'Muy buena' };
};

export const isAccepted = ({ status }) => status === 'fair' || status === 'good';
