# Backup and restore runbook

The platform runs four PostgreSQL services in Docker Compose
(`infra/ui-kitt/docker-compose.yml`): `meddocs-db`, `ptmanage-db`,
`scheduler-db` (database `remedage_scheduler`), and `platform-db`. Backups are
logical `pg_dump` custom-format archives; they are portable across PostgreSQL
19 installs and can be inspected with `pg_restore -l`.

## Taking backups

From the repository root, with the Compose stack running:

```bash
node scripts/backup.mjs                 # writes backups/<service>-<timestamp>.dump
node scripts/backup.mjs /mnt/backups    # or an explicit output directory
```

The script dumps all four databases sequentially. Schedule it (cron, Task
Scheduler, or your orchestrator) at least daily; increase frequency before
high-risk changes. Copy dumps off the machine — a backup on the same disk as
the database is not a backup.

Never commit dumps: `**/*.dump` is git-ignored. Encrypt backups at rest if
they leave the trusted boundary; dumps contain patient data.

## Restoring a backup

Restore one service at a time:

```bash
node scripts/restore.mjs backups/ptmanage-db-2026-12-23T10-00-00-000Z.dump ptmanage-db
```

`pg_restore --clean --if-exists` drops and recreates objects inside the target
database. The script copies the dump into the container, restores it, and
removes the temporary file.

After restoring:

1. Re-run `node scripts/migrate.mjs` if the dump predates current Alembic
   heads.
2. Verify row counts for the restored service and spot-check that platform
   sessions still resolve (`GET /api/session` through the portal).
3. Restart the affected API if it caches connections.

## Restore drills

Quarterly, restore the latest dump into a scratch database (not the live one),
run the service's focused checks, then discard it. An untested backup is not a
backup.

## Failure handling

- If `docker compose exec` fails, confirm the stack is up
  (`docker compose --env-file infra/ui-kitt/.env -f infra/ui-kitt/docker-compose.yml ps`)
  and that container names match `scripts/backup.mjs`.
- If a restore fails mid-way, the target database may be partially restored;
  restore again from the same dump or from the previous good dump. Do not mix
  dumps from different points in time across services without a planned
  cutover — cross-service IDs (hospital IDs, patient IDs) must stay consistent.
