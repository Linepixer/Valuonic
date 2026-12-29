"""
What a new password has to meet. Signing in doesn't check it, so nobody loses access to an account that already exists.

frontend/src/passwordRules.js has the same rules, to warn while typing. This side has the final say.
"""
import re
import unicodedata

MIN_LENGTH = 8
# bcrypt raises an error above this instead of ignoring the rest.
MAX_BYTES = 72

# The first ones anybody would try. Numbers and symbols around the word don't help: "hola" also covers "Hola123!".
COMMON_WORDS = frozenset("""
    password contrasena clave secreto admin administrador usuario user login welcome letmein
    qwerty qwer asdf asdfgh zxcvbnm abc abcd 1q2w3e4r 1qaz2wsx 11223344
    hola holamundo teamo tequiero iloveyou amor familia dios jesus princesa mariposa estrella
    argentina buenosaires boca bocajuniors river riverplate racing independiente sanlorenzo
    messi maradona futbol football superman batman pokemon dragon monkey sunshine
    valuonic inversiones inversion acciones bitcoin cripto dolar dolares plata dinero
""".split())

SEQUENCES = ("01234567890123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm")


def password_problem(password: str, email: str | None = None, name: str | None = None) -> str | None:
    """Why this password can't be used, ready to show to the user. None if it's fine."""
    if len(password) < MIN_LENGTH:
        return f"La contraseña tiene que tener al menos {MIN_LENGTH} caracteres."
    if len(password.encode("utf-8")) > MAX_BYTES:
        return "Esa contraseña es demasiado larga. Probá con una más corta."
    if is_common(password):
        return "Esa contraseña es muy común. Probá con otra."
    if is_personal(password, email, name):
        return "Esa contraseña se parece a tu nombre o tu email. Probá con otra."
    return None


def is_common(password: str) -> bool:
    text = _plain(password)
    word = re.sub(r"^[^a-z]+|[^a-z]+$", "", text)
    return (
        len(set(text)) <= 3
        or text in COMMON_WORDS
        or word in COMMON_WORDS
        or any(text in sequence or text in sequence[::-1] for sequence in SEQUENCES)
    )


def is_personal(password: str, email: str | None, name: str | None) -> bool:
    text, address = _plain(password), _plain(email or "")
    mailbox = address.split("@")[0]
    own_words = [address, mailbox, *re.split(r"[^a-z0-9]+", f"{mailbox} {_plain(name or '')}")]
    return text in address or any(
        len(word) >= 4 and word in text and len(text) - len(word) < 5 for word in own_words
    )


def _plain(text: str) -> str:
    """Lowercase and without accents."""
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if not unicodedata.combining(c))
