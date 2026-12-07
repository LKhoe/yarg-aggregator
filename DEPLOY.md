# Deployment

YARG Aggregator runs on a Raspberry Pi 4 with umbrelOS 2. It is deployed **from the Mac**
through a Docker context named `umbrel`: `docker compose` runs on the Mac, but the
image is built and the container runs on the Pi. Nothing is cloned on the Pi.

```
┌──────────── this repo ───────────────┐     ┌──────────── local-infra ─────────────┐
│  yarg-aggregator (Next.js)  :3000    │     │                                     │
│      ├── localinfra_postgres ────────┼────►│  localinfra-postgres  db/role "yarg"│
│      ├── localinfra_redis ───────────┼────►│  localinfra-redis     user  "yarg"  │
│      └── localinfra_tunnel           │     │                       (keys yarg:*) │
└──────────│───────────────────────────┘     │  localinfra-backup → external drive │
           ▼                                 └─────────────────────────────────────┘
  localinfra-tunnel (Cloudflare) → http://yarg-aggregator:3000
  Host port: 127.0.0.1:3000 on the Pi only (not reachable from the LAN)
```

- **Postgres and Redis** come from [local-infra](https://github.com/LKhoe/local-infra) (start
  it first). This repo has no data volumes; the database is backed up nightly by local-infra.
- **Public access** goes through local-infra's Cloudflare tunnel (`localinfra-tunnel`), which is
  on `localinfra_tunnel`; the container joins that network, so the tunnel reaches it as
  `http://yarg-aggregator:3000`.
- **Container hardening**: `cap_drop: ALL`, `no-new-privileges`, read-only root filesystem with
  tmpfs for `/tmp` and `/app/.next/cache`, host port bound to loopback.
- **Migrations** run automatically on every container start (`docker-entrypoint.sh`:
  wait for Postgres → `scripts/migrate.mjs` → `scripts/apply-sql.mjs` → start Next.js).

## Prerequisites (on the Mac)

- Docker CLI (Docker Desktop) and the `umbrel` context, with SSH key login to the Pi.
  Setup steps are in the local-infra README, section 1.
- local-infra running on the Pi: `DOCKER_CONTEXT=umbrel docker ps --filter name=localinfra`
  shows `localinfra-postgres` and `localinfra-redis` as healthy.

## First deploy

The easiest way is local-infra's bootstrap. It provisions the `yarg` database role and
Redis user, writes their credentials into this repo's `.env`, then builds and starts
the app:

```bash
cp .env.example .env      # then fill in the app settings below (leave the DB/Redis lines)
../local-infra/scripts/bootstrap-pi.sh
```

By hand, the same thing:

```bash
DOCKER_CONTEXT=umbrel ../local-infra/scripts/new-project.sh yarg   # paste its output into .env
DOCKER_CONTEXT=umbrel ./deploy.sh   # builds on the Mac, loads the image into the Pi (about a minute)
```

`bootstrap-pi.sh` does the same. `DEPLOY_BUILD=remote ./deploy.sh` builds on the Pi instead (3–5 minutes).

## Configuration (`.env`)

Compose reads `.env` **on the Mac**. It is git-ignored; `.env.example` lists every key.

| Variable | Required | Notes |
|----------|----------|-------|
| `DATABASE_URL` | ✅ | from `new-project.sh`: `postgresql://yarg:<pw>@localinfra-postgres:5432/yarg` |
| `POSTGRES_HOST`, `POSTGRES_PORT` | ✅ | `localinfra-postgres`, `5432` (the entrypoint waits for it) |
| `REDIS_HOST`, `REDIS_PORT` | ✅ | `localinfra-redis`, `6379` |
| `REDIS_USERNAME`, `REDIS_PASSWORD` | ✅ | from `new-project.sh` (Redis ACL user `yarg`) |
| `REDIS_KEY_PREFIX` | ✅ | `yarg:`; the ACL only allows keys/channels `yarg:*` |
| `BETTER_AUTH_SECRET` | ✅ | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | ✅ | public URL, e.g. `https://yarg.example.com` |
| `NEXT_PUBLIC_APP_URL` | ✅ | same as `BETTER_AUTH_URL`. Baked in at **build** time: rebuild after changing it |
| `PORT` | | host port on the Pi, bound to `127.0.0.1` only (default `3000`) |
| `GOOGLE_*`, `SPOTIFY_*`, `APPLE_*` | | OAuth sign-in; the callback URLs must use the public URL |
| `LASTFM_API_KEY`, `LASTFM_API_SECRET` | | Last.fm sign-in and import (disabled when empty) |
| `YOUTUBE_API_KEY`, `SOUNDCLOUD_CLIENT_ID` | | optional features |
| `LLM_BASE_URL`, `LLM_API_KEY` | | admin agent, through local-infra's LLM gateway: `../local-infra/scripts/provision-app.sh yarg . --no-postgres --no-redis --llm` |
| `METRICS_URL`, `METRICS_API_KEY` | | anonymous usage metrics (`/api/metrics`), shown in Container Health → Metrics: `../local-infra/scripts/provision-app.sh yarg . --no-postgres --no-redis --metrics` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | | gameplay videos/photos (`/admin/gameplay`), local-infra's Garage bucket `yarg`: `../local-infra/scripts/provision-app.sh yarg . --no-postgres --no-redis --s3`. Without them the section works but uploads answer 503 |

After the first sign-in on a fresh database, that account is the admin. Fill the library
from **Admin → Providers**.

## Redeploy after changes

```bash
./deploy.sh              # build here (linux/arm64), load it into the Pi, restart, wait until healthy
./deploy.sh --release    # bump the patch version, commit and push first
./deploy.sh --rollback   # restart the image that was live before the last deploy
```

`deploy.sh` is the same file in every app (copied from `local-infra/templates/app/deploy.sh`,
see `local-infra/DEPLOYING-APPS.md`); it reads everything app-specific from `docker-compose.yml`.
Only the app container is rebuilt and restarted; local-infra keeps running. Check it:

```bash
DOCKER_CONTEXT=umbrel docker compose ps                  # STATUS should say (healthy)
DOCKER_CONTEXT=umbrel docker compose logs -f yarg-aggregator
DOCKER_CONTEXT=umbrel docker compose exec yarg-aggregator wget -qO- http://127.0.0.1:3000/api/health   # {"status":"ok"}
# (the host port is loopback-only, so there is no http://umbrel.local:3000; use the public URL from outside)
```

## Common commands

All from the repo folder on the Mac:

```bash
DOCKER_CONTEXT=umbrel docker compose restart yarg-aggregator
DOCKER_CONTEXT=umbrel docker compose down                 # removes the app container only; data stays in local-infra
DOCKER_CONTEXT=umbrel docker compose logs --tail 100 yarg-aggregator
DOCKER_CONTEXT=umbrel docker compose exec yarg-aggregator sh
```

### Database

The database is `yarg` in `localinfra-postgres`. Nightly backups are handled by
local-infra (its README, section 5).

```bash
# shell
DOCKER_CONTEXT=umbrel docker exec -it localinfra-postgres psql -U postgres -d yarg
# ad-hoc dump to the Mac
DOCKER_CONTEXT=umbrel docker exec localinfra-postgres pg_dump -U postgres -Fc yarg > yarg.dump
# restore (replaces contents)
DOCKER_CONTEXT=umbrel docker exec -i localinfra-postgres pg_restore -U postgres -d yarg --clean --if-exists --no-owner --role=yarg < yarg.dump
```

## Troubleshooting

- **Container not healthy**: `DOCKER_CONTEXT=umbrel docker compose logs yarg-aggregator`.
  The entrypoint prints each step (database wait, migrations, SQL setup).
- **`Database connection failed after 30 attempts`**: local-infra isn't running, or the
  container isn't on `localinfra_postgres`: `DOCKER_CONTEXT=umbrel docker ps --filter name=localinfra`.
- **Redis `NOPERM` errors**: `REDIS_KEY_PREFIX` must be `yarg:` and match the ACL user.
- **Sign-in redirects to the wrong host**: `BETTER_AUTH_URL` / `NEXT_PUBLIC_APP_URL` must be
  the public URL; rebuild after changing `NEXT_PUBLIC_APP_URL`.
- **Out of memory**: the container is limited to 512 MB (`deploy.resources.limits.memory`
  in `docker-compose.yml`).
