"""
Nightly encrypted copies of the database, kept on the server's disk and in Cloudflare R2.

    backup                  wait, and take a copy every night at 03:00
    backup now              take one right away
    backup list             show the copies kept in each place
    backup report           email the weekly summary right away
    backup restore DAY      rehearse a restore in a separate database; --apply makes it the live one

DAY is a date such as 2026-12-28, or "latest".
"""
import argparse
import json
import os
import re
import smtplib
import ssl
import subprocess
import sys
import tempfile
import time
import traceback
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path
from typing import NamedTuple, Optional
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

TIMEZONE = ZoneInfo(os.getenv("APP_TIMEZONE") or "America/Argentina/Buenos_Aires")
RUN_HOUR = 3
ATTEMPTS = 3
RETRY_SECONDS = 30 * 60
MAIL_RETRY_SECONDS = 15 * 60
MAIL_ATTEMPTS = 60
COMMAND_TIMEOUT_SECONDS = 15 * 60

KEEP_PER_TIER = 3
# R2 has no spending cap, so nothing is uploaded unless the bucket stays far below the free 10 GB.
MAX_BUCKET_BYTES = 1_000_000_000
MAX_BUCKET_FILES = 20

BACKUP_DIR = Path("/backups")
HISTORY_FILE = BACKUP_DIR / "history.txt"

TIERS = {"daily": ("diaria", "diarias"), "weekly": ("semanal", "semanales"), "monthly": ("mensual", "mensuales")}
COPY_PATH = re.compile(r"(daily|weekly|monthly)/valuonic-(\d{4}-\d{2}-\d{2})\.dump\.gpg")


class BackupError(Exception):
    """A failure whose message is meant for the operator."""


class Copy(NamedTuple):
    day: date
    tier: str
    size: int

    @property
    def path(self) -> str:
        return copy_path(self.tier, self.day)


def now() -> datetime:
    return datetime.now(TIMEZONE)


def log(message: str) -> None:
    print(f"[{now():%d/%m/%Y %H:%M:%S}] {message}", flush=True)


def megabytes(size: int) -> str:
    return f"{size / 1_000_000:.1f} MB".replace(".", ",")


# --- Which copies to keep ---

def copy_path(tier: str, day: date) -> str:
    return f"{tier}/valuonic-{day}.dump.gpg"


def find_copies(files: list[dict]) -> list[Copy]:
    """Oldest first. Files that aren't named like ours are left out, so they are never deleted."""
    matches = [(COPY_PATH.fullmatch(file["Path"]), file["Size"]) for file in files]
    return sorted(Copy(date.fromisoformat(match[2]), match[1], size) for match, size in matches if match)


def period_start(tier: str, day: date) -> date:
    if tier == "weekly":
        return day - timedelta(days=(day.weekday() + 1) % 7)  # Sunday
    return day.replace(day=1) if tier == "monthly" else day


def due_tiers(copies: list[Copy], day: date) -> list[str]:
    """
    Every copy is a daily one. The first of each week and of each month is also kept as weekly and monthly: normally
    that's Sunday and the 1st, but if one of those nights fails, the next one takes its place.
    """
    covered = {(copy.tier, period_start(copy.tier, copy.day)) for copy in copies}
    return [tier for tier in TIERS if tier == "daily" or (tier, period_start(tier, day)) not in covered]


def outdated(copies: list[Copy]) -> list[Copy]:
    """By count and not by age: if backups stop for a month, the last good copies are still there."""
    return [copy for tier in TIERS for copy in [c for c in copies if c.tier == tier][:-KEEP_PER_TIER]]


# --- External tools ---

def run(*command, stdin: Optional[str] = None, env: Optional[dict] = None) -> str:
    try:
        result = subprocess.run(
            [str(part) for part in command],
            input=stdin,
            env={**os.environ, **(env or {})},
            capture_output=True,
            text=True,
            timeout=COMMAND_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        raise BackupError(f"{command[0]} no terminó en {COMMAND_TIMEOUT_SECONDS // 60} minutos")
    if result.returncode != 0:
        details = result.stderr.strip() or f"código de salida {result.returncode}"
        log(f"{command[0]}: {details}")
        raise BackupError(cause(details))
    return result.stdout


def cause(details: str) -> str:
    """The tail of the last line, which is what says what went wrong. The log keeps the rest."""
    wrappers = r"[\d/]+ [\d:]+ [A-Z]+ *: |error: |last error was: |Failed to \w+: |request send failed, \w+ \"[^\"]*\": |api error "
    return re.sub(f"^.*(?:{wrappers})", "", details.splitlines()[-1]).rstrip(".")


@contextmanager
def explaining(failure: str):
    try:
        yield
    except BackupError as error:
        raise BackupError(f"{failure} ({error})") from error


def postgres(*command) -> str:
    return run(*command, env={
        "PGHOST": os.getenv("PGHOST") or "db",
        "PGUSER": os.getenv("POSTGRES_USER", ""),
        "PGPASSWORD": os.getenv("POSTGRES_PASSWORD", ""),
        "PGDATABASE": os.getenv("POSTGRES_DB", ""),
        "PGCONNECT_TIMEOUT": "10",
    })


def sql(query: str, database: str = "postgres") -> str:
    return postgres("psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-d", database, "-c", query).strip()


def gpg(*arguments) -> None:
    key = os.getenv("BACKUP_ENCRYPTION_KEY", "")
    if len(key) < 20:
        raise BackupError("BACKUP_ENCRYPTION_KEY falta en backup.env o es muy corta")
    with tempfile.TemporaryDirectory() as home:
        run("gpg", "--homedir", home, "--batch", "--yes", "--no-autostart", "--pinentry-mode", "loopback",
            "--passphrase-fd", "0", *arguments, stdin=key)


def r2_endpoint() -> str:
    """Only the host: the dashboard also offers the address with the bucket at the end."""
    endpoint = os.getenv("R2_ENDPOINT", "").strip()
    parts = urlsplit(endpoint if "://" in endpoint else f"https://{endpoint}")
    return f"{parts.scheme}://{parts.netloc}"


def rclone(*arguments) -> str:
    return run("rclone", "--retries=2", "--low-level-retries=3", "--contimeout=20s", "--timeout=2m", *arguments, env={
        "RCLONE_CONFIG": "",
        "RCLONE_CONFIG_R2_TYPE": "s3",
        "RCLONE_CONFIG_R2_PROVIDER": "Cloudflare",
        "RCLONE_CONFIG_R2_ENDPOINT": r2_endpoint(),
        "RCLONE_CONFIG_R2_ACCESS_KEY_ID": os.getenv("R2_ACCESS_KEY_ID", ""),
        "RCLONE_CONFIG_R2_SECRET_ACCESS_KEY": os.getenv("R2_SECRET_ACCESS_KEY", ""),
        # The token only reaches the objects, and by default rclone would first try to create the bucket.
        "RCLONE_CONFIG_R2_NO_CHECK_BUCKET": "true",
    })


# --- Where the copies are kept ---

class Store:
    def __init__(self, name: str, root: str, settings: tuple = (), capped: bool = False):
        self.name = name
        self.root = root
        self.settings = settings
        self.capped = capped

    def files(self) -> list[dict]:
        missing = [setting for setting in self.settings if not os.getenv(setting)]
        if missing:
            raise BackupError(f"falta completar {', '.join(missing)} en backup.env")
        return json.loads(rclone("lsjson", "--recursive", "--files-only", "--fast-list", "--no-modtime",
                                 "--no-mimetype", self.root))

    def copies(self) -> list[Copy]:
        return find_copies(self.files())

    def upload(self, source: Path, path: str) -> None:
        rclone("copyto", source, f"{self.root}/{path}")

    def download(self, path: str, target: Path) -> None:
        rclone("copyto", f"{self.root}/{path}", target)

    def digest(self, path: str) -> str:
        return sha256(f"{self.root}/{path}")

    def delete(self, path: str) -> None:
        rclone("deletefile", f"{self.root}/{path}")

    def save(self, source: Path, day: date) -> None:
        with explaining("No se guardó la copia porque no se pudo ver qué hay ahí"):
            files = self.files()
        tiers = due_tiers(find_copies(files), day)
        if self.capped:
            check_cap(files, source.stat().st_size, len(tiers))

        expected = sha256(source)
        for tier in tiers:
            path = copy_path(tier, day)
            with explaining("No se pudo guardar la copia"):
                self.upload(source, path)
                if self.digest(path) != expected:
                    raise BackupError("llegó distinta de la original")

        # Only now that the new copy is known to be whole.
        with explaining("La copia se guardó, pero no se pudieron borrar las viejas"):
            for copy in outdated(self.copies()):
                self.delete(copy.path)


def sha256(path) -> str:
    """Reads the file back in full: a remote checksum would only repeat what the upload declared."""
    return rclone("hashsum", "sha256", "--download", path).split()[0]


def check_cap(files: list[dict], size: int, uploads: int) -> None:
    count = len(files) + uploads
    total = sum(file["Size"] for file in files) + size * uploads
    if total > MAX_BUCKET_BYTES or count > MAX_BUCKET_FILES:
        raise BackupError(
            f"No se subió nada, para no arriesgar un cobro: quedarían {count} archivos y {megabytes(total)}, "
            f"y el tope es de {MAX_BUCKET_FILES} archivos y {megabytes(MAX_BUCKET_BYTES)}"
        )


STORES = {
    "r2": Store(
        "Cloudflare R2",
        f"r2:{os.getenv('R2_BUCKET') or 'valuonic-backups'}",
        settings=("R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"),
        capped=True,
    ),
    "local": Store("Disco del servidor", str(BACKUP_DIR)),
}


# --- Taking a copy ---

def take_copy(folder: Path) -> Path:
    dump, encrypted, decrypted = folder / "valuonic.dump", folder / "valuonic.dump.gpg", folder / "decrypted.dump"

    with explaining("No se pudo sacar la copia de la base"):
        postgres("pg_dump", "--format=custom", "--no-owner", "--no-privileges", f"--file={dump}")
    with explaining("La copia salió dañada"):
        postgres("pg_restore", "--file=/dev/null", dump)
    # A database that lost its volume starts over empty, and three nights of that would push out the good copies.
    users = postgres("pg_restore", "--data-only", "--table=users", "--file=-", dump)
    if not re.search(r"^COPY public\.users .* FROM stdin;\n(?!\\\.)", users, re.MULTILINE):
        raise BackupError("La base no tiene ningún usuario. No se guardó la copia, para no pisar las buenas")

    with explaining("No se pudo cifrar la copia"):
        # Without an explicit count gpg asks its agent for one, and there is no agent here.
        gpg("--symmetric", "--cipher-algo", "AES256", "--s2k-count", "65011712", "--output", encrypted, dump)
        gpg("--output", decrypted, "--decrypt", encrypted)
        if sha256(decrypted) != sha256(dump):
            raise BackupError("al descifrarla no quedó igual")
    return encrypted


def back_up(day: date) -> dict[str, Optional[str]]:
    """What happened in each place: None if the copy is there, or what went wrong."""
    outcome: dict[str, Optional[str]] = {}
    with tempfile.TemporaryDirectory() as folder:
        try:
            copy = take_copy(Path(folder))
        except Exception as error:
            return {"Base de datos": describe(error)}
        for store in STORES.values():
            try:
                store.save(copy, day)
                outcome[store.name] = None
            except Exception as error:
                outcome[store.name] = describe(error)
    if not any(outcome.values()):
        try:
            record_success(day)
        except OSError as error:
            log(f"No se pudo anotar la noche en {HISTORY_FILE}: {error}")
    return outcome


def describe(error: Exception) -> str:
    if isinstance(error, BackupError):
        return str(error)
    # Not one of the failures planned for, so the log needs to say where it came from.
    traceback.print_exc()
    return f"Error inesperado ({type(error).__name__}: {error})"


def outcome_lines(outcome: dict[str, Optional[str]]) -> list[str]:
    return [f"✗ {place}: {error}." if error else f"✓ {place}: copia guardada." for place, error in outcome.items()]


# --- Emails ---

def successful_days() -> set[date]:
    try:
        # Picked out of the text because a power cut can leave the last line half written.
        dates = re.findall(rb"^\d{4}-\d{2}-\d{2}$", HISTORY_FILE.read_bytes(), re.MULTILINE)
    except FileNotFoundError:
        return set()
    return {date.fromisoformat(day.decode()) for day in dates}


def record_success(day: date) -> None:
    latest = sorted(successful_days() | {day})[-30:]
    HISTORY_FILE.write_text("".join(f"{day}\n" for day in latest))


def week_tally(days: set[date], today: date) -> tuple[int, int]:
    """Nights with a copy out of the last seven, or since the first one if that was less than a week ago."""
    week = [today - timedelta(days=n) for n in range(7)]
    expected = [day for day in week if days and day >= min(days)]
    return sum(day in days for day in expected), len(expected)


def summarize(copies: list[Copy]) -> str:
    if not copies:
        return "todavía no hay ninguna copia."
    amounts = []
    for tier, (singular, plural) in TIERS.items():
        amount = sum(copy.tier == tier for copy in copies)
        amounts.append(f"{amount} {singular if amount == 1 else plural}")
    latest = copies[-1]
    return (f"{amounts[0]}, {amounts[1]} y {amounts[2]}. "
            f"La última es del {latest.day:%d/%m/%Y} y pesa {megabytes(latest.size)}.")


def kept_lines() -> list[str]:
    lines = []
    for store in STORES.values():
        try:
            lines.append(f"- {store.name}: {summarize(store.copies())}")
        except Exception:
            lines.append(f"- {store.name}: no se pudo mirar.")
    return lines


def failure_email(day: date, outcome: dict[str, Optional[str]]) -> tuple[str, str]:
    return f"Valuonic - Falló el backup del {day:%d/%m/%Y}", "\n".join([
        f"El backup de esta noche no salió bien, después de {ATTEMPTS} intentos:",
        "",
        *outcome_lines(outcome),
        "",
        "Lo que hay guardado ahora:",
        "",
        *kept_lines(),
        "",
        f"Las copias anteriores no se tocaron. Mañana a las {RUN_HOUR}:00 se vuelve a intentar solo.",
        "Para ver el detalle, en el servidor: docker logs valuonic-backup",
    ])


def weekly_email(today: date) -> tuple[str, str]:
    made, expected = week_tally(successful_days(), today)
    verdict = "Todo bien" if made == expected > 0 else "Ojo, faltaron noches"
    return f"Valuonic - Backups de la semana: {made} de {expected}", "\n".join([
        f"{verdict}: esta semana se completaron {made} de {expected} backups.",
        "",
        *kept_lines(),
        "",
        "Este mail llega todos los lunes. Si un lunes no llega, los backups dejaron de andar y hay que revisarlos.",
    ])


def send_email(subject: str, body: str) -> None:
    user, password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
    recipients = [email.strip() for email in os.getenv("ADMIN_EMAILS", "").split(",") if email.strip()]
    if not (user and password and recipients):
        log(f"Sin SMTP_USER, SMTP_PASSWORD o ADMIN_EMAILS no se manda el mail. Decía:\n{subject}\n\n{body}")
        return

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = f"Valuonic <{user}>"
    message["To"] = ", ".join(recipients)
    message.set_content(body)
    host, port = os.getenv("SMTP_HOST") or "smtp.zoho.com", int(os.getenv("SMTP_PORT") or 465)
    with smtplib.SMTP_SSL(host, port, timeout=30, context=ssl.create_default_context()) as server:
        server.login(user, password)
        server.send_message(message)
    log(f"Mail enviado a {len(recipients)} superusuario(s): {subject}")


def notify(subject: str, body: str) -> None:
    """Insists for most of the day: the outage that broke the backup usually takes the email down with it."""
    for _ in range(MAIL_ATTEMPTS):
        try:
            return send_email(subject, body)
        except (smtplib.SMTPResponseException, smtplib.SMTPRecipientsRefused) as error:
            # The server answered and said no. Insisting won't change that, and could get the mailbox blocked.
            return log(f"El servidor de correo rechazó el mail: {error}")
        except OSError as error:
            log(f"No se pudo mandar el mail, se reintenta en {MAIL_RETRY_SECONDS // 60} minutos: {error}")
            time.sleep(MAIL_RETRY_SECONDS)


# --- Restoring ---

def find_copy(day: str, place: Optional[str]) -> tuple[Store, Copy]:
    found = []
    # The local copy first: it's the same file, without the download.
    for key in [place] if place else ["local", "r2"]:
        try:
            found += [(STORES[key], copy) for copy in STORES[key].copies()]
        except BackupError as error:
            log(f"{STORES[key].name}: no se pudo mirar ({error})")
    if not found:
        raise BackupError("No se encontró ninguna copia")
    wanted = str(max(copy.day for _, copy in found)) if day == "latest" else day
    for store, copy in found:
        if str(copy.day) == wanted:
            return store, copy
    available = ", ".join(sorted({str(copy.day) for _, copy in found}))
    raise BackupError(f"No hay ninguna copia del {wanted}. Las que hay: {available}")


def row_counts(database: str) -> dict[str, int]:
    tables = sql("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1", database).split()
    return {table: int(sql(f'SELECT count(*) FROM "{table}"', database)) for table in tables}


def restore(day: str, place: Optional[str], apply: bool) -> None:
    live = os.environ["POSTGRES_DB"]
    rehearsal = f"{live}_restore"
    store, copy = find_copy(day, place)
    log(f"Usando la copia del {copy.day:%d/%m/%Y} ({store.name}, {megabytes(copy.size)})")

    with tempfile.TemporaryDirectory() as folder:
        encrypted, dump = Path(folder) / "copy.gpg", Path(folder) / "copy.dump"
        with explaining("No se pudo traer la copia"):
            store.download(copy.path, encrypted)
        with explaining("No se pudo descifrar: la copia está dañada o se hizo con otra BACKUP_ENCRYPTION_KEY"):
            gpg("--output", dump, "--decrypt", encrypted)

        sql(f'DROP DATABASE IF EXISTS "{rehearsal}"')
        sql(f'CREATE DATABASE "{rehearsal}"')
        try:
            with explaining("La copia no se pudo cargar"):
                postgres("pg_restore", "--no-owner", "--no-privileges", "--exit-on-error", f"--dbname={rehearsal}", dump)
            restored, current = row_counts(rehearsal), row_counts(live)
            print(f"\n{'Tabla':<20}{'Copia':>10}{'Base actual':>14}")
            for table in sorted(restored | current):
                print(f"{table:<20}{restored.get(table, '-'):>10}{current.get(table, '-'):>14}")
            print()
            if apply:
                swap_in(rehearsal, live)
            else:
                log("La copia sirve. Fue solo una prueba: la base actual no se tocó. Para usarla de verdad, "
                    "agregá --apply")
        finally:
            sql(f'DROP DATABASE IF EXISTS "{rehearsal}"')


def swap_in(restored: str, live: str) -> None:
    previous = f"{live}_before_{now():%Y%m%d_%H%M%S}"
    with explaining("No se pudo cambiar la base. Pará la API (docker compose stop api) y probá de nuevo"):
        # Sent together they are one transaction: either both renames happen or neither does.
        sql(f"""
            SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{live}' AND pid <> pg_backend_pid();
            ALTER DATABASE "{live}" RENAME TO "{previous}";
            ALTER DATABASE "{restored}" RENAME TO "{live}";
        """)
    log(f"Listo, la copia es ahora la base en uso. La anterior quedó guardada como {previous}")
    log("Falta reiniciar la API: docker compose restart api")


# --- Commands ---

def next_run(moment: datetime) -> datetime:
    run_at = moment.replace(hour=RUN_HOUR, minute=0, second=0, microsecond=0)
    return run_at if run_at > moment else run_at + timedelta(days=1)


def nightly() -> None:
    today = now().date()
    for attempt in range(1, ATTEMPTS + 1):
        outcome = back_up(today)
        for line in outcome_lines(outcome):
            log(line)
        failed = any(outcome.values())
        if not failed:
            break
        if attempt < ATTEMPTS:
            log(f"Se reintenta en {RETRY_SECONDS // 60} minutos")
            time.sleep(RETRY_SECONDS)

    if failed:
        notify(*failure_email(today, outcome))
    elif today.weekday() == 0:
        notify(*weekly_email(today))


def schedule() -> None:
    while True:
        run_at = next_run(now())
        log(f"Próximo backup: {run_at:%d/%m/%Y %H:%M}")
        # In short naps, so a clock change or a suspended server doesn't shift the hour.
        while now() < run_at:
            time.sleep(30)
        nightly()


def show_copies(store: Store) -> None:
    try:
        copies = store.copies()
    except BackupError as error:
        print(f"{store.name}: no se pudo mirar ({error})")
        return
    print(f"{store.name}: {summarize(copies)}")
    for copy in copies:
        print(f"  {copy.day}  {TIERS[copy.tier][0]:<8}  {megabytes(copy.size)}")


def main() -> int:
    parser = argparse.ArgumentParser(prog="backup", description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    commands = parser.add_subparsers(dest="command", metavar="")
    for name in ("schedule", "now", "list", "report"):
        commands.add_parser(name)
    restoring = commands.add_parser("restore")
    restoring.add_argument("day")
    restoring.add_argument("--from", dest="place", choices=list(STORES))
    restoring.add_argument("--apply", action="store_true")
    arguments = parser.parse_args()

    try:
        if arguments.command == "now":
            outcome = back_up(now().date())
            print("\n".join(outcome_lines(outcome)))
            return 1 if any(outcome.values()) else 0
        if arguments.command == "list":
            for store in STORES.values():
                show_copies(store)
        elif arguments.command == "report":
            send_email(*weekly_email(now().date()))
        elif arguments.command == "restore":
            restore(arguments.day, arguments.place, arguments.apply)
        else:
            schedule()
    except (BackupError, OSError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        # How `docker stop` ends this container.
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
