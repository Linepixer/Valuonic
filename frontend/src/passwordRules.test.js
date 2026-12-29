import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMMON_WORDS, MAX_BYTES, MIN_LENGTH, isAccepted, ratePassword } from './passwordRules.js';

const hintFor = (password, person) => ratePassword(password, person).hint;

test('a short password is pending, not wrong, and tells what is missing', () => {
  assert.deepEqual(ratePassword(''), { level: 0, status: 'pending', hint: 'Al menos 8 caracteres' });
  assert.equal(hintFor('hola'), 'Faltan 4 caracteres');
  assert.equal(hintFor('abcdefg'), 'Falta 1 carácter');
  assert.equal(isAccepted(ratePassword('hola')), false);
});

test('length is all it takes: no capitals, numbers or symbols are required', () => {
  assert.equal(hintFor('gato rojo'), 'Sirve. Más larga sería mejor');
  assert.equal(hintFor('gato rojo x2'), 'Buena');
  assert.equal(hintFor('asado con amigos'), 'Muy buena');
  assert.ok(['gato rojo', 'asado con amigos', 'ñandúes 🐦🐦'].every(password => isAccepted(ratePassword(password))));
});

test('the obvious ones are rejected, however they are decorated', () => {
  const obvious = ['12345678', '87654321', 'aaaaaaaa', '        ', '12312312', 'qwertyui', 'abcdefgh', 'Password1',
    'Contraseña123', 'Hola123!', 'boca2024', '#Valuonic#', '1q2w3e4r', '11223344', 'mariposa'];
  for (const password of obvious) assert.equal(hintFor(password), 'Es muy común, probá con otra', password);
});

test('it cannot be little more than the name or the email', () => {
  const person = { name: 'Ana Pérez', email: 'anap.contable@example.com' };
  for (const password of ['perez1990', 'PÉREZ_22', 'contable1', 'anap.contable', 'anap.contable@example.com',
    'Anap.Contable@example.com1', 'contable@example']) {
    assert.equal(hintFor(password, person), 'Se parece a tu nombre o tu email, probá con otra', password);
  }
  assert.ok(isAccepted(ratePassword('asado con perez', person)));
  assert.ok(isAccepted(ratePassword('perez1990')));
});

test('the limit is in bytes, like the server: an ñ takes two', () => {
  const long = 'Es demasiado larga, probá con una más corta';
  assert.ok(isAccepted(ratePassword('abcd efgh '.repeat(7) + 'xy')));
  assert.equal(hintFor('abcd efgh '.repeat(7) + 'xyz'), long);
  assert.equal(hintFor('ñandú '.repeat(10)), long);
});

test('the browser and the server have the same rules', () => {
  const server = readFileSync(new URL('../../backend/app/core/passwords.py', import.meta.url), 'utf8');
  const words = server.match(/COMMON_WORDS = frozenset\("""([\s\S]*?)"""/)[1].trim().split(/\s+/);
  assert.deepEqual(new Set(words), COMMON_WORDS);
  assert.match(server, new RegExp(`^MIN_LENGTH = ${MIN_LENGTH}$`, 'm'));
  assert.match(server, new RegExp(`^MAX_BYTES = ${MAX_BYTES}$`, 'm'));
});
