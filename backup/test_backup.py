import os
import smtplib
import tempfile
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import backup
from backup import BackupError, Store


class MemoryStore(Store):
    """A destination in memory: everything but the rclone calls is the real code."""

    def __init__(self, name="Nube", capped=False):
        super().__init__(name, "mem:", capped=capped)
        self.sizes = {}
        self.down = False
        self.damages_uploads = False

    def files(self):
        if self.down:
            raise BackupError("sin conexión")
        return [{"Path": path, "Size": size} for path, size in self.sizes.items()]

    def upload(self, source, path):
        self.sizes[path] = source.stat().st_size

    def digest(self, path):
        return "otro" if self.damages_uploads else "igual"

    def delete(self, path):
        del self.sizes[path]

    def days(self, tier):
        return [copy.day for copy in self.copies() if copy.tier == tier]


class BackupTestCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "copy.gpg"
        self.source.write_bytes(b"x" * 600)
        for target, value in {
            "sha256": lambda path: "igual",
            "log": lambda message: None,
            "HISTORY_FILE": Path(folder.name) / "history.txt",
        }.items():
            patcher = patch.object(backup, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)


class RotationTests(BackupTestCase):
    def test_more_than_a_year_of_nights(self):
        store = MemoryStore(capped=True)
        today = date(2026, 12, 29)
        for _ in range(400):
            store.save(self.source, today)
            self.assertLessEqual(len(store.sizes), 9)
            today += timedelta(days=1)

        # The last night was Tuesday 2028-02-01.
        self.assertEqual(store.days("daily"), [date(2028, 1, 30), date(2028, 1, 31), date(2028, 2, 1)])
        self.assertEqual(store.days("weekly"), [date(2028, 1, 16), date(2028, 1, 23), date(2028, 1, 30)])
        self.assertEqual(store.days("monthly"), [date(2027, 12, 1), date(2028, 1, 1), date(2028, 2, 1)])

    def test_the_first_night_already_counts_for_the_week_and_the_month(self):
        store = MemoryStore()
        store.save(self.source, date(2026, 12, 29))
        self.assertEqual([copy.tier for copy in store.copies()], ["daily", "monthly", "weekly"])

    def test_a_missed_sunday_or_first_is_covered_by_the_next_night(self):
        store = MemoryStore()
        for day in (date(2027, 1, 29), date(2027, 1, 30), date(2027, 2, 2), date(2027, 2, 3)):
            store.save(self.source, day)
        # Neither Sunday 31 nor Monday 1 had a backup.
        self.assertEqual(store.days("weekly"), [date(2027, 1, 29), date(2027, 2, 2)])
        self.assertEqual(store.days("monthly"), [date(2027, 1, 29), date(2027, 2, 2)])

    def test_repeating_a_day_replaces_its_copy(self):
        store = MemoryStore()
        for _ in range(5):
            store.save(self.source, date(2026, 12, 29))
        self.assertEqual(len(store.sizes), 3)

    def test_copies_do_not_expire_while_backups_are_stopped(self):
        store = MemoryStore()
        for offset in range(120):
            store.save(self.source, date(2027, 1, 1) + timedelta(days=offset))
        before = set(store.sizes)
        store.save(self.source, date(2027, 9, 15))
        self.assertEqual(len(store.sizes), 9)
        self.assertEqual(len(before - set(store.sizes)), 3)

    def test_other_files_are_neither_counted_nor_deleted(self):
        store = MemoryStore()
        store.sizes = {"history.txt": 10, "daily/foto.jpg": 10, "daily/valuonic-2020-01-01.dump.gpg.bak": 10}
        for offset in range(10):
            store.save(self.source, date(2027, 3, 1) + timedelta(days=offset))
        self.assertLessEqual({"history.txt", "daily/foto.jpg", "daily/valuonic-2020-01-01.dump.gpg.bak"}, set(store.sizes))
        self.assertEqual(len(store.days("daily")), 3)

    def test_a_damaged_upload_is_an_error_and_deletes_nothing(self):
        store = MemoryStore()
        for offset in range(3):
            store.save(self.source, date(2027, 3, 1) + timedelta(days=offset))
        store.damages_uploads = True
        with self.assertRaisesRegex(BackupError, "distinta de la original"):
            store.save(self.source, date(2027, 3, 4))
        self.assertIn(date(2027, 3, 1), store.days("daily"))


class SpendingCapTests(BackupTestCase):
    def assert_nothing_uploaded(self, store, message):
        before = dict(store.sizes)
        with self.assertRaisesRegex(BackupError, message):
            store.save(self.source, date(2027, 3, 4))
        self.assertEqual(store.sizes, before)

    def test_a_bucket_near_one_gigabyte_gets_nothing(self):
        store = MemoryStore(capped=True)
        store.sizes = {"cualquier-cosa.zip": backup.MAX_BUCKET_BYTES - 1000}
        self.assert_nothing_uploaded(store, "no arriesgar un cobro")

    def test_a_bucket_with_too_many_files_gets_nothing(self):
        store = MemoryStore(capped=True)
        store.sizes = {f"archivo-{n}": 1 for n in range(18)}
        self.assert_nothing_uploaded(store, "no arriesgar un cobro")

    def test_a_bucket_that_cannot_be_listed_gets_nothing(self):
        store = MemoryStore(capped=True)
        store.down = True
        with self.assertRaisesRegex(BackupError, "sin conexión"):
            store.save(self.source, date(2027, 3, 4))
        self.assertEqual(store.sizes, {})


class NightTests(BackupTestCase):
    def setUp(self):
        super().setUp()
        self.cloud, self.disk = MemoryStore("Cloudflare R2", capped=True), MemoryStore("Disco del servidor")
        self.take_copy = MagicMock(return_value=self.source)
        self.emails, self.naps = [], []
        self.today = datetime(2027, 3, 2, 3, 0, tzinfo=backup.TIMEZONE)  # Tuesday
        for target, value in {
            "STORES": {"r2": self.cloud, "local": self.disk},
            "take_copy": self.take_copy,
            "now": lambda: self.today,
            "notify": lambda subject, body: self.emails.append((subject, body)),
        }.items():
            patcher = patch.object(backup, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.object(backup.time, "sleep", self.naps.append)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_a_good_night_says_nothing(self):
        backup.nightly()
        self.assertEqual((self.emails, self.naps), ([], []))
        self.assertEqual(backup.successful_days(), {date(2027, 3, 2)})

    def test_without_r2_the_disk_still_gets_its_copy_and_the_email_says_so(self):
        self.cloud.down = True
        backup.nightly()
        self.assertEqual(self.disk.days("daily"), [date(2027, 3, 2)])
        self.assertEqual(self.take_copy.call_count, 3)
        self.assertEqual(self.naps, [1800, 1800])
        (subject, body), = self.emails
        self.assertEqual(subject, "Valuonic - Falló el backup del 02/03/2027")
        self.assertIn("✗ Cloudflare R2: No se guardó la copia", body)
        self.assertIn("✓ Disco del servidor: copia guardada.", body)
        self.assertEqual(backup.successful_days(), set())

    def test_without_the_disk_r2_still_gets_its_copy(self):
        self.disk.down = True
        backup.nightly()
        self.assertEqual(self.cloud.days("daily"), [date(2027, 3, 2)])
        self.assertIn("✓ Cloudflare R2: copia guardada.", self.emails[0][1])

    def test_a_retry_that_works_does_not_send_an_email(self):
        self.take_copy.side_effect = [BackupError("la base no responde"), self.source]
        backup.nightly()
        self.assertEqual((self.emails, self.naps), ([], [1800]))

    def test_a_bad_dump_touches_no_copy(self):
        backup.nightly()
        before = dict(self.cloud.sizes)
        self.today += timedelta(days=1)
        self.take_copy.side_effect = BackupError("La base no tiene ningún usuario")
        backup.nightly()
        self.assertEqual(self.cloud.sizes, before)
        self.assertIn("✗ Base de datos: La base no tiene ningún usuario.", self.emails[0][1])

    def test_an_unexpected_error_is_reported_too(self):
        self.take_copy.side_effect = OSError("No space left on device")
        with patch.object(backup.traceback, "print_exc"):
            backup.nightly()
        self.assertIn("No space left on device", self.emails[0][1])

    def test_mondays_bring_the_summary(self):
        for _ in range(7):
            backup.nightly()
            self.today += timedelta(days=1)
        (subject, body), = self.emails
        self.assertEqual(subject, "Valuonic - Backups de la semana: 7 de 7")
        self.assertIn("Todo bien: esta semana se completaron 7 de 7 backups.", body)
        self.assertIn("Cloudflare R2: 3 diarias, 2 semanales y 1 mensual. La última es del 08/03/2027", body)

    def test_the_summary_tells_when_nights_are_missing(self):
        backup.nightly()
        self.today = datetime(2027, 3, 8, 3, 0, tzinfo=backup.TIMEZONE)
        backup.nightly()
        self.assertIn("Ojo, faltaron noches: esta semana se completaron 2 de 7 backups.", self.emails[0][1])

    def test_the_summary_is_not_good_news_before_the_first_copy(self):
        self.assertIn("Ojo, faltaron noches", backup.weekly_email(date(2027, 3, 2))[1])

    def test_a_half_written_history_does_not_stop_the_backups(self):
        backup.HISTORY_FILE.write_bytes(b"2027-03-01\n2027-0\x00\x00\x00")
        backup.nightly()
        self.assertEqual(self.emails, [])
        self.assertEqual(backup.successful_days(), {date(2027, 3, 1), date(2027, 3, 2)})

    def test_a_failed_monday_only_sends_the_failure(self):
        self.today = datetime(2027, 3, 8, 3, 0, tzinfo=backup.TIMEZONE)
        self.cloud.down = True
        backup.nightly()
        self.assertEqual([subject for subject, _ in self.emails], ["Valuonic - Falló el backup del 08/03/2027"])


class ScheduleTests(BackupTestCase):
    def test_it_runs_once_a_night_at_three_and_never_on_start(self):
        clock = [datetime(2027, 3, 2, 14, 20, tzinfo=backup.TIMEZONE)]
        runs = []

        def sleep(seconds):
            clock[0] += timedelta(seconds=seconds)
            if clock[0].day == 6:
                raise KeyboardInterrupt

        with patch.object(backup, "now", lambda: clock[0]), patch.object(backup.time, "sleep", sleep), \
                patch.object(backup, "nightly", lambda: runs.append(clock[0])):
            with self.assertRaises(KeyboardInterrupt):
                backup.schedule()
        self.assertEqual([run.strftime("%d %H:%M") for run in runs], ["03 03:00", "04 03:00", "05 03:00"])

    def test_the_hour_is_argentine(self):
        self.assertEqual(backup.next_run(backup.now()).utcoffset(), timedelta(hours=-3))


class EmailTests(BackupTestCase):
    settings = {"SMTP_USER": "valuonic@example.com", "SMTP_PASSWORD": "secreta", "ADMIN_EMAILS": "a@example.com, b@example.com,"}

    def test_it_goes_from_the_usual_mailbox_to_every_admin(self):
        with patch.dict(os.environ, self.settings), patch.object(backup.smtplib, "SMTP_SSL") as smtp:
            backup.send_email("Asunto", "Texto con ñ")
        message = smtp.return_value.__enter__.return_value.send_message.call_args[0][0]
        self.assertEqual(message["From"], "Valuonic <valuonic@example.com>")
        self.assertEqual(message["To"], "a@example.com, b@example.com")
        self.assertEqual(message.get_content(), "Texto con ñ\n")

    def test_an_outage_is_retried_until_the_email_gets_out(self):
        with patch.object(backup, "send_email", side_effect=[OSError("sin red"), OSError("sin red"), None]) as send, \
                patch.object(backup.time, "sleep") as sleep:
            backup.notify("Asunto", "Texto")
        self.assertEqual((send.call_count, sleep.call_count), (3, 2))

    def test_a_rejected_login_is_not_retried(self):
        rejected = smtplib.SMTPAuthenticationError(535, b"Authentication Failed")
        with patch.object(backup, "send_email", side_effect=rejected) as send, patch.object(backup.time, "sleep") as sleep:
            backup.notify("Asunto", "Texto")
        self.assertEqual((send.call_count, sleep.call_count), (1, 0))


class SettingsTests(BackupTestCase):
    def test_the_endpoint_works_however_it_was_copied(self):
        for value in ("https://abc.r2.cloudflarestorage.com", "https://abc.r2.cloudflarestorage.com/valuonic-backups",
                      " https://abc.r2.cloudflarestorage.com/ ", "abc.r2.cloudflarestorage.com"):
            with patch.dict(os.environ, {"R2_ENDPOINT": value}):
                self.assertEqual(backup.r2_endpoint(), "https://abc.r2.cloudflarestorage.com")

    def test_errors_are_reduced_to_their_cause(self):
        for details, expected in {
            '2026/12/29 00:23:53 NOTICE: Failed to lsjson: error in ListJSON: operation error S3: ListObjectsV2, '
            'https response error StatusCode: 0, request send failed, Get "https://abc.r2.cloudflarestorage.com/x?a=b": '
            'dial tcp: lookup abc.r2.cloudflarestorage.com: no such host':
                "dial tcp: lookup abc.r2.cloudflarestorage.com: no such host",
            "2026/12/29 00:21:45 ERROR : x\n2026/12/29 00:21:45 NOTICE: Failed to copyto: operation error S3: PutObject, "
            "https response error StatusCode: 403, api error AccessDenied: Access Denied.":
                "AccessDenied: Access Denied",
            'pg_dump: error: connection to server at "db", port 5432 failed: FATAL:  the database system is starting up':
                'connection to server at "db", port 5432 failed: FATAL:  the database system is starting up',
            "gpg: AES256.CFB encrypted data\ngpg: decryption failed: Bad session key":
                "gpg: decryption failed: Bad session key",
        }.items():
            self.assertEqual(backup.cause(details), expected)

    def test_missing_settings_are_named(self):
        store = Store("Cloudflare R2", "r2:x", settings=("R2_ENDPOINT", "R2_ACCESS_KEY_ID"))
        with patch.dict(os.environ, {"R2_ENDPOINT": "x"}, clear=True):
            with self.assertRaisesRegex(BackupError, "falta completar R2_ACCESS_KEY_ID en backup.env"):
                store.files()

    def test_it_never_encrypts_without_a_proper_key(self):
        for key in ("", "corta"):
            with patch.dict(os.environ, {"BACKUP_ENCRYPTION_KEY": key}), patch.object(backup, "run") as run:
                with self.assertRaisesRegex(BackupError, "BACKUP_ENCRYPTION_KEY"):
                    backup.gpg("--symmetric", "x")
                run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
