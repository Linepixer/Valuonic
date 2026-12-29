# Valuonic

Track your investments in Argentine pesos and US dollars at the same time. Valuonic builds your whole portfolio from your transactions: CEDEARs and ETFs, crypto and dollars, all in one place.

**Live app:** [valuonic.linepixer.com](https://valuonic.linepixer.com) (the interface is in Spanish)

## Features

- **Two currencies at once:** every value shown in both ARS and USD.
- **Live prices:** CEDEARs and ETFs from IOL, crypto from Bitso. The MEP dollar comes from SPY on IOL, the crypto one from Bitso and the blue from DolarHoy.
- **Gains by period:** last week, month, year or all time, excluding the money you put in.
- **Metrics:** annualized return (XIRR), monthly investment pace, interest earned and a growth projection.
- **Also included:** CSV import, email or Google sign-in, and an admin panel.

**Stack:** FastAPI and PostgreSQL on the backend, React and Vite on the frontend, all running in Docker.

---

## Quick start

If you already have Git and Docker running, these commands give you a working app with sample data:

```bash
git clone https://github.com/Linepixer/Valuonic.git
cd Valuonic
cp .env.example .env
docker compose up -d --build
docker compose exec api python -m app.seed_demo
```

Then open [http://localhost:3000](http://localhost:3000) and sign in with `demo@example.com` / `valuonic-demo`.

The rest of this guide explains each step and the daily workflow.

---

## Local development

### Requirements

| Tool | Notes |
|---|---|
| [Git](https://git-scm.com/downloads) | Any recent version. |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | On Windows and macOS. On Linux, Docker Engine with the Compose plugin works too. It must be running before you start. |

That's all. You don't need Python, Node.js or PostgreSQL installed: everything runs inside Docker. It works on Windows, macOS and Linux, on both Intel and Apple Silicon.

### Setup, step by step

**1. Clone the repository**

```bash
git clone https://github.com/Linepixer/Valuonic.git
cd Valuonic
```

**2. Create your local configuration**

```bash
cp .env.example .env
```

The defaults work as they are, with no editing needed. This command works in macOS, Linux, Git Bash and PowerShell. In the Windows Command Prompt (`cmd`), use `copy .env.example .env` instead.

**3. Build and start the app**

```bash
docker compose up -d --build
```

The first run takes a few minutes while the images are built. It starts three containers:

- `db`: PostgreSQL, reachable only from inside Docker.
- `api`: the FastAPI backend, on port 8000. It applies database migrations every time it starts.
- `web`: the frontend, on port 3000.

**4. Load the demo data** (recommended)

```bash
docker compose exec api python -m app.seed_demo
```

This does three things:

- creates a demo user;
- loads the sample transactions from [`samples/demo_transactions.csv`](samples/demo_transactions.csv);
- downloads price history, splits and CEDEAR ratios from the production instance.

When it finishes, it prints the login details. It is safe to run again: nothing gets duplicated.

**5. Open the app**

Go to [http://localhost:3000](http://localhost:3000) and sign in:

| Email | Password |
|---|---|
| `demo@example.com` | `valuonic-demo` |

This account exists only in your local database, and it is also the local admin, so the admin panel works out of the box. `seed_demo` refuses to run unless the configuration is for local development.

| Service | URL |
|---|---|
| App | http://localhost:3000 |
| API | http://localhost:8000 |
| Interactive API docs | http://localhost:8000/docs |

### Creating your own account

1. Sign up from the app.
2. With the default configuration no email is sent. The verification link is printed in the API logs instead:

   ```bash
   docker compose logs api
   ```

3. Find the line that starts with `Verification Link:` and open that URL in your browser.

**Admin access.** The demo account is already an admin. To make your own account one too, add its email to `ADMIN_EMAILS` in `.env` (comma-separated), then recreate the API so it picks up the change:

```bash
docker compose up -d --force-recreate api
```

### Everyday commands

The code is built into the images, so **after changing any code, rebuild with `docker compose up -d --build`**. Your data is kept.

| To… | Run |
|---|---|
| Apply your code changes | `docker compose up -d --build` |
| Follow the logs | `docker compose logs -f api` (or `web`, `db`) |
| Update market data (prices, splits) | `docker compose exec api python -m app.sync_prices` |
| Open a database shell | `docker compose exec db psql -U valuonic -d valuonic` |
| Run the backend tests | `docker compose run --rm --no-deps -v "$PWD/tests:/app/tests:ro" api python -m unittest discover -s tests` |
| Run the backup tests | `docker build -t valuonic-backup backup && docker run --rm -v "$PWD/backup:/app:ro" --entrypoint python3 valuonic-backup -m unittest` |
| Stop everything (data is kept) | `docker compose down` |
| Start from scratch (**deletes your local database**) | `docker compose down -v` |

### Database migrations

Migrations run automatically every time the API starts. To create a new one after changing a model:

```bash
docker compose exec api alembic revision --autogenerate -m "describe the change"
docker compose cp api:/app/alembic/versions/. backend/alembic/versions/
```

The first command generates the migration inside the container. The second copies it into `backend/alembic/versions/` so you can review it and commit it.

### Frontend lint and tests (optional)

This step needs Node.js 20.19+ or 22.12+ installed on your machine:

```bash
cd frontend
npm ci
npm run lint
npm test
```

### Market data

- **Current prices** are fetched live from IOL, Bitso and DolarHoy, so the app needs an internet connection.
- **Price history** is downloaded by `seed_demo` and `sync_prices` from the production instance's public endpoint, `/api/public/market-data`. Both commands only add the days you are missing. The dollar rate of an imported operation comes from these prices: the MEP from SPY, the crypto dollar from BTC and the blue from USD.
- **Splits and CEDEAR ratio changes** come with it, so your holdings match production. Events you already have are kept, and each CEDEAR's current ratio is copied.
- **While the containers are running,** the API also records one price per asset every day at 18:00 Buenos Aires time, after BYMA closes. `APP_TIMEZONE` in `.env` sets that time zone, which is also the one the portfolio uses to decide which day an operation belongs to.

If the charts look empty or out of date, run `docker compose exec api python -m app.sync_prices`. To download the history from a different Valuonic instance, change `MARKET_DATA_SOURCE_URL` in `.env`.

#### Importing a CEDEAR's history from IOL

For a newly supported CEDEAR, export its daily quotes from IOL's "Cotización histórica" page with **Exportar a excel**, once for the peso ticker (`NVDA`) and once for the dollar one (`NVDAD`), with the same date range. Then copy both files into the API container and run the import:

```bash
docker compose cp NVDA_Cotizaciones_Historicas.xls api:/tmp/
docker compose cp NVDAD_Cotizaciones_Historicas.xls api:/tmp/
docker compose exec api python -m app.import_iol_history NVDA /tmp/NVDA_Cotizaciones_Historicas.xls /tmp/NVDAD_Cotizaciones_Historicas.xls
```

It only reports what it would import, warning about sharp jumps such as a split, and refuses to go on if the files don't match or a day's implied dollar is out of line. Add `--apply` to save it. Days that already have a price are skipped. On the server, run the same commands with `-f docker-compose.prod.yml`; development databases then get the history through `sync_prices`.

If the out-of-line day is a real but unrepresentative close, for example a thin CEDEAR that spiked in pesos on 20/10/2023, the eve of the 2023 election, leave it out with `--omitir`. The date goes exactly as the error prints it, and the flag can be repeated. That day stays without a price, so the charts carry the previous day's price over it:

```bash
docker compose exec api python -m app.import_iol_history DIA /tmp/DIA_Cotizaciones_Historicas.xls /tmp/DIAD_Cotizaciones_Historicas.xls --omitir 20/10/2023
```

### Configuration

Every variable is documented in [`.env.example`](.env.example). For local development you don't need to change any of them.

| Variable | Local default | What it does |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `valuonic` | Database credentials, used only inside Docker. |
| `SECRET_KEY` | A development-only placeholder | Signs the session tokens. |
| `FRONTEND_URL` | `http://localhost:3000` | Used in email links. It also decides whether the session cookie requires HTTPS. |
| `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_HOST`, `SMTP_PORT` | Empty | Sends verification and password-reset emails. When empty, the links are printed in the API logs. |
| `ADMIN_EMAILS` | `demo@example.com` | Comma-separated emails with access to the admin panel. On a real deployment the API refuses to start with the demo account in it. |
| `GOOGLE_CLIENT_ID` | Empty | Enables Google sign-in. When empty, only email sign-in works. |
| `MARKET_DATA_SOURCE_URL` | Valuonic production | Where `seed_demo` and `sync_prices` download history from. |
| `CORS_ORIGINS` | Not set | Only needed if you move the app off port 3000 (see Troubleshooting). |

### Troubleshooting

**`Cannot connect to the Docker daemon` or `docker: command not found`**
Docker is not installed or not running. Open Docker Desktop and wait until it reports that the engine is running.

**`port is already allocated` (3000 or 8000)**
Another program is using that port. Close it, or change the number on the left of the `ports` mapping in `docker-compose.yml`. If you move the app, for example to `3001:80`, also add these two lines to `.env`:

```
FRONTEND_URL=http://localhost:3001
CORS_ORIGINS=http://localhost:3001
```

If you move the API, also update `VITE_API_URL` in `docker-compose.yml`. Then run `docker compose up -d --build --force-recreate`.

**My code changes don't show up**
The images contain a copy of your code. Run `docker compose up -d --build` after every change.

**The verification link is not in the logs**
`SMTP_USER` and `SMTP_PASSWORD` must be empty in `.env`. If they have values, the API tries to send a real email instead of printing the link.

**The Google button shows an error**
Set `GOOGLE_CLIENT_ID` in `.env` and add `http://localhost:3000` as an authorized JavaScript origin in Google Cloud. Then run `docker compose up -d --build --force-recreate`.

**The charts are empty or stop at an old date**
The price history is missing or outdated. Run `docker compose exec api python -m app.sync_prices`.

**`seed_demo` prints "seed_demo es solo para desarrollo local"**
This is the safety check. `FRONTEND_URL` in `.env` must point to `http://localhost:...` for the demo user to be created.

**Windows line endings**
There is nothing to configure. `.gitattributes` makes Git use LF line endings on every operating system.

### Project structure

| Path | Contents |
|---|---|
| `backend/` | FastAPI app (`app/`) and database migrations (`alembic/`). |
| `frontend/` | React + Vite app, served by nginx in Docker. |
| `backup/` | Nightly database backups, used only in production. |
| `samples/` | Demo transactions used by `seed_demo`, in the same format as the CSV import. |
| `docker-compose.yml` | Local development stack. |
| `docker-compose.prod.yml` | Production stack, using prebuilt images. |
| `.github/workflows/` | Runs the tests, builds the Docker images and publishes them to GitHub Container Registry. |

---

## Production

On every push to `main`, GitHub Actions runs the tests, builds the images and publishes them to GitHub Container Registry. On the server, `docker-compose.prod.yml` runs those images, and Watchtower updates them automatically.

If a test fails, nothing is published and the server keeps the version it has. Besides the unit tests and the lint, it checks that the three images build, that the API starts on an empty database after running every migration, and that no model is missing its migration. It doesn't cover migrations that only fail with existing data, so try those on a copy of the database first.

- Start from `.env.example` and change every value marked `[PROD]`. For `SECRET_KEY`, use `openssl rand -hex 32`; on Windows it is available in Git Bash.
- **After editing the server's `.env`, recreate the API.** Watchtower recreates containers with the settings they already had and does not re-read the file.

  ```bash
  docker compose -f docker-compose.prod.yml up -d --force-recreate api
  ```

- The stack also needs a `backup.env` file. [Backups](#backups) explains how to create it, or how to go without backups.

### Backups

The `backup` container saves a copy of the whole database every night at 3:00, Buenos Aires time. Copies are encrypted and stored in two places: a folder on the server and a [Cloudflare R2](https://developers.cloudflare.com/r2/) bucket. It is only part of `docker-compose.prod.yml`, so nothing is backed up in local development.

It keeps 3 daily, 3 weekly and 3 monthly copies. Sunday's copy is also saved as the weekly one, and the one from the 1st as the monthly one. If one of those nights fails, the next copy takes its place. Old copies are deleted after the new one has been uploaded and checked. Keep in mind that a deleted account stays in the older copies for up to three months.

If a backup fails, it is tried again twice, half an hour apart. If it still doesn't work, everyone in `ADMIN_EMAILS` gets an email with the reason. They also get a short summary every Monday, so if a Monday goes by without one, check the container. Emails use the SMTP settings in `.env`.

If you don't want backups, delete the `backup` service from `docker-compose.prod.yml`. With the service there, the stack won't start without a `backup.env` file.

#### Setting up backups

1. Activate R2 in your Cloudflare account and create a private bucket just for this. Cloudflare asks for a payment method, but the first 10 GB are free and a small database takes less than 1 MB per copy. R2 has no spending limit, so the container stops uploading if the bucket would go over 1 GB or 20 files. You can also create a budget alert in Cloudflare's billing page.

2. In the R2 page, go to **Manage API Tokens** and create a token with the **Object Read & Write** permission, only for that bucket. The keys are shown once, so save them before closing the page.

3. On the server, copy `backup.env.example` as `backup.env`, in the same folder as `docker-compose.prod.yml`, and fill it in:

   | Variable | Value |
   |---|---|
   | `R2_BUCKET` | Name of the bucket. |
   | `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com`. It is in the R2 page, as "S3 API". |
   | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | The keys of the token. |
   | `BACKUP_ENCRYPTION_KEY` | Password for the copies. Generate one with `openssl rand -hex 20`. |

   They are not in `.env` because the API container loads that file, and it doesn't need access to the backups.

4. In `.env`, set `BACKUP_DIR` to the folder for the copies on the server, on a different disk if you have one. The default is `./backups`.

5. Start the stack, make a first copy and send the summary email to check that both work:

   ```bash
   docker compose -f docker-compose.prod.yml up -d
   docker exec valuonic-backup backup now
   docker exec valuonic-backup backup report
   ```

Save `.env` and `backup.env` somewhere outside the server, such as a password manager. They are not included in the copies, and a copy can't be opened without its `BACKUP_ENCRYPTION_KEY`.

If you change `backup.env` later, recreate the container so it reads the new values:

```bash
docker compose -f docker-compose.prod.yml up -d --force-recreate backup
```

#### Backup commands

Run them on the server. The output is in Spanish, like the app.

| Command | What it does |
|---|---|
| `docker exec valuonic-backup backup list` | Lists the copies in R2 and on the server. |
| `docker exec valuonic-backup backup now` | Makes a copy now. If there is already one from today, it is replaced. |
| `docker exec valuonic-backup backup report` | Sends the Monday summary now. |
| `docker exec valuonic-backup backup restore latest` | Tests the latest copy. It doesn't change your data. |
| `docker exec valuonic-backup backup restore latest --apply` | Replaces your data with the latest copy. |
| `docker logs valuonic-backup` | Shows what happened on previous nights, with the full error messages. It starts over when the container is updated. |

`restore` also accepts a date instead of `latest`, for example `restore 2027-03-12`. It uses the copy on the server if there is one, and R2 otherwise. Add `--from r2` to always download it from R2.

#### Restoring a backup

Test the copy first, without `--apply`. It is loaded into a temporary database, which is deleted at the end, and you get the number of rows of each table next to the current ones:

```
$ docker exec valuonic-backup backup restore 2027-03-12
[14/03/2027 10:20:31] Usando la copia del 12/03/2027 (Disco del servidor, 0,6 MB)

Tabla                    Copia   Base actual
alembic_version              1             1
asset_prices             20075         20111
assets                      18            18
corporate_events             4             4
transactions                18            21
user_sessions                2             3
users                        1             1

[14/03/2027 10:20:33] La copia sirve. Fue solo una prueba: la base actual no se tocó. Para usarla de verdad, agregá --apply
```

If it looks right, run it again with `--apply` and restart the API:

```bash
docker exec valuonic-backup backup restore 2027-03-12 --apply
docker compose -f docker-compose.prod.yml restart api
```

The app goes back to how it was that night. Anything added later won't be there, and accounts deleted after that date will be back, so delete them again. The replaced database is not deleted. It is renamed to `valuonic_before_<date>_<time>`, and the command prints the exact name. When you no longer need it, delete it with:

```bash
docker exec valuonic-db dropdb -U <POSTGRES_USER> valuonic_before_20270314_102512
```

To recover on a new server, copy your `.env` and `backup.env` there, start the stack and run the same two commands with `latest`. The copy will come from R2.

The copies are normal PostgreSQL dumps encrypted with GPG, so you can also open them without this container. GPG will ask for the `BACKUP_ENCRYPTION_KEY`:

```bash
gpg --output valuonic.dump --decrypt valuonic-2027-03-12.dump.gpg
pg_restore --no-owner --dbname=<empty database> valuonic.dump
```

#### Backup errors

| Message | What to check |
|---|---|
| `falta completar R2_...` | That variable is empty in `backup.env`. |
| `SignatureDoesNotMatch`, `AccessDenied` | The R2 keys, the bucket name and the permission of the token. |
| `No se subió nada, para no arriesgar un cobro` | The bucket reached the 1 GB or 20 files limit. See what is taking up space. |
| `La base no tiene ningún usuario` | The database is empty. The copy is not saved, so it doesn't replace a good one. |
| `No se pudo descifrar` | The copy is damaged or was made with a different `BACKUP_ENCRYPTION_KEY`. Try another date or `--from r2`. |

The time, the number of copies and the limits are at the top of [`backup/backup.py`](backup/backup.py).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Commits follow [Conventional Commits](https://www.conventionalcommits.org/).

## License

[MIT](LICENSE)
