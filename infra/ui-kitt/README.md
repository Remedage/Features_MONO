# Local databases

This Compose stack starts separate PostgreSQL databases for MedDocs, PtManage,
Scheduler, and the platform registry. All database/API ports bind to loopback.
The Scheduler test database is separate from the development database.

Authentication is handled by [Auth0](https://auth0.com/) — there is no local
identity provider container. See `apps/platform_api/README.md` for OIDC setup.

## Start the local stack

1. Copy `.env.example` to `.env` and set unique local passwords for the
   PostgreSQL services.
2. From the repository root, start the stack:

   ```bash
   docker compose --env-file infra/ui-kitt/.env -f infra/ui-kitt/docker-compose.yml up -d
   ```

3. Create the service `.env` files from their `.env.example` files. Set each
   service's database URL, `PLATFORM_API_URL`, and distinct `PLATFORM_SERVICE_KEY`.
   The platform API's `PLATFORM_SERVICE_KEYS` JSON map must contain the exact
   matching keys. PtManage also needs `SCHEDULER_SERVICE_KEY` to match the
   Scheduler key. Set `MEDDOCS_API_URL` for PtManage and `PTMANAGE_API_URL` for
   Scheduler. Set the Auth0 application credentials (`AUTH0_DOMAIN`,
   `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`) in the platform API environment.
4. Apply schema migrations explicitly:

   ```bash
   node scripts/migrate.mjs
   ```

5. Launch the apps with `node scripts/dev.mjs`. It chooses loopback ports and
   configures exact local frontend origins. The initial local install assumes
   fresh service databases. Do not migrate a database with records that need to
   be retained.

The Scheduler test suite must use `remedage_scheduler_test`, never
`remedage_scheduler`. Initialization SQL only runs when its database volume is
first created. Preserve volumes when stopping the stack; deleting them erases
local database contents.
