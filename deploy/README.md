# Deploying to a Raspberry Pi

Production stack: nginx serves the built SPA and proxies `/api` to the backend.
Only nginx publishes a port; MySQL, Redis and the app containers stay on the
internal Docker network.

```
                    Internet / LAN
                          │
                          ▼
              ┌───────────────────────┐
              │  nginx            :80 │  ← the only published port
              │    /      → frontend  │
              │    /api/* → backend   │
              └───────────┬───────────┘
                          │ compose network (not reachable from outside)
        ┌─────────────┬───┴────────┬──────────────┐
     frontend      backend       mysql         redis
     (static)     (:5000)       (:3306)       (:6379)
```

Because the SPA and the API share one origin, the browser never makes a
cross-origin request — **CORS is not involved in production at all**.

---

## Requirements

**Use 64-bit Raspberry Pi OS.** The `mysql:8.0` image has no 32-bit build, so
`docker compose up` fails on 32-bit Raspbian with "no matching manifest". Check
with:

```bash
uname -m      # must be aarch64, not armv7l
```

If it says `armv7l`, reflash with the 64-bit image — there is no workaround
short of swapping MySQL for MariaDB.

Everything else is multi-arch (`node:20-alpine`, `nginx:1.27-alpine`,
`redis:7-alpine`, `mysql:8.0`), so no emulation is needed.

Install Docker:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER    # log out and back in for this to apply
```

---

## First deploy

**1. Get the code onto the Pi**

```bash
git clone <your-repo-url> Praxis
cd Praxis
```

**2. Create the production env file**

```bash
cp .env.prod.example .env.prod
```

Fill in real values. Generate strong secrets rather than inventing them:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

At minimum, set:

| Variable | Notes |
|---|---|
| `MYSQL_ROOT_PASSWORD` | Admin password for MySQL |
| `MYSQL_PASSWORD` | Password for the app's `quizuser` |
| `JWT_ACCESS_SECRET` | Random 32-byte hex |
| `JWT_REFRESH_SECRET` | Random 32-byte hex, **different** from the access one |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | Admin login, created on first boot |
| `OPENROUTER_API_KEY` | For AI quiz generation |

`.env.prod` is gitignored. Never commit it.

**3. Build and start**

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

The first build takes a while on a Pi — expect 10–20 minutes, most of it
compiling native modules (`bcrypt`, `mysql2`) for ARM.

**4. Watch it come up**

```bash
docker compose -f docker-compose.prod.yml ps
```

Wait for all five services to report `healthy`. `mysql` is the slow one — it
initialises the data directory on first boot.

**5. Open it**

```
http://<pi-ip>/
```

Use `http://<pi-ip>:8080/` instead if you set `HTTP_PORT=8080` (see
[Port 80 already taken?](#port-80-already-taken)).

Log in with the `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` you set.

---

## Day-to-day

```bash
# Logs (follow)
docker compose -f docker-compose.prod.yml logs -f
docker compose -f docker-compose.prod.yml logs -f backend

# Restart
docker compose -f docker-compose.prod.yml restart backend

# Stop (keeps data)
docker compose -f docker-compose.prod.yml down

# Stop and DELETE ALL DATA (mysql + redis volumes)
docker compose -f docker-compose.prod.yml down -v
```

### Updating after a code change

**1. On your machine — push the code**

```bash
git checkout dev
git add -A
git commit -m "feat: ..."
git push origin dev
```

Open a PR into `main`. The Pi deploys `main`, so the change is not live until it
is merged.

**2. On the Pi — pull, rebuild, restart**

```bash
cd ~/Praxis
git pull origin main
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

`--build` is what picks up a code change. Plain `up -d` reuses the image already
on disk, so the new code never reaches the container.

**Which command do you actually need?**

| What changed | Command |
|---|---|
| Application code (`frontend/src`, `backend/src`) | `up -d --build` |
| `Dockerfile`, `Dockerfile.prod` | `up -d --build` |
| `.env.prod` | `up -d` |
| `docker-compose.prod.yml` | `up -d` |
| Nothing, just restart a service | `restart <service>` |

Compose recreates only the containers whose configuration or image changed; the
rest keep running untouched.

**Always pass `-f` and `--env-file`.** The defaults are `docker-compose.yml` and
`.env`, which are the *development* settings. A bare `docker compose up -d` on
the Pi starts the wrong stack.

**3. Verify**

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
curl -s http://localhost:8080/api/health
```

All five services must read `healthy`, and `/api/health` must report
`"status":"ok"`.

**Permissions seed themselves.** The backend container starts with
`npm run seed:system && node src/server.js`, so a new permission slug added in
`domain/constants/permissions.js` is written to the database on the next
recreate. No manual step.

**Database schema does not.** `sequelize.sync({ alter: false })` runs at boot
and **does not** migrate existing tables. Adding a column to a model means
`ALTER TABLE` by hand on the Pi, or `down -v` and re-seeding (which wipes data).

---

### When the containers get messy

If `ps` shows names you do not recognise — `praxis_mysql` next to
`praxis-mysql-1`, or a hash prefix such as `477f3e8ba4c7_praxis_backend` — those
are containers left over from an older compose file. `up` will not remove them,
and they can block startup with errors like:

```
dependency failed to start: container praxis-backend-1 has no healthcheck configured
```

Clear them and start again:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod down --remove-orphans
docker ps -a --format '{{.Names}}' | grep -i praxis      # should print nothing
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

If anything survives, remove it by name: `docker rm -f <name>`.

`down` keeps the volumes, so the database survives. Only `down -v` deletes data.

**The five names you should see:**

| Service | Container |
|---|---|
| mysql | `praxis-mysql-1` |
| redis | `praxis-redis-1` |
| backend | `praxis-backend-1` |
| frontend | `praxis-frontend-1` |
| nginx | `praxis_nginx` |

nginx is the only service with an explicit `container_name`, which is why it is
the only one with an underscore. Any other underscore name (`praxis_mysql`,
`praxis_backend`, ...) is a leftover.

### Rolling back

```bash
cd ~/Praxis
git log --oneline -5
git checkout <previous-commit>
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Return to the branch afterwards with `git checkout main`.

---

## Port 80 already taken?

**Check first — this is the most common first-deploy failure:**

```bash
sudo ss -tlnp | grep ':80 '
```

If something is already listening, the `nginx` container cannot bind the port
and **exits immediately**. It will be missing from `docker ps` (use `ps -a` to
see the corpse), and whatever was already on port 80 keeps answering — which
looks confusingly like your deploy "worked" but shows the wrong page.

Two different culprits, two different fixes:

**1. nginx installed via apt** (shows as `Server: nginx` in a `curl -sI`)

Raspberry Pi OS does not ship nginx by default, but it is easy to have
installed it earlier and forgotten. It runs as a systemd service:

```bash
systemctl status nginx --no-pager | head -5
sudo systemctl stop nginx
sudo systemctl disable nginx
```

**2. Pi-hole** (shows as `pihole-FTL` in `ss -tlnp`)

If you enabled Pi-hole's web admin, its web server holds port 80. `ss` reports
the owner as `pihole-FTL` rather than `lighttpd`, because FTL binds the socket
for it — so do not be misled into thinking it is something else.

Pi-hole is also the **DNS server for your whole network**, so:

- **Do not uninstall or disable Pi-hole** to free port 80. That breaks DNS for
  every device on the network without fixing anything.
- Move this stack to another port instead:

```bash
# .env.prod
HTTP_PORT=8080
```

Then reach the app on `http://<pi-ip>:8080/`. Nothing else needs changing —
nginx is the only service that publishes a port.

> Confirming which case you are in:
> ```bash
> sudo ss -tlnp | grep ':80 '
> systemctl is-active nginx    # "inactive" means it is not nginx
> ```

**3. An orphaned container from an earlier deploy**

Container names changed when the project was renamed, so a stack deployed
before that can leave a container holding port 80 that no current compose file
knows about. Compose calls these *orphans*: it will not remove them on its own,
and the port conflict looks identical to the two cases above.

`docker ps -a` is what reveals this — the orphan is usually `Created` or
`Restarting`, not `Up`:

```bash
docker ps -a --filter "name=nginx"
```

Clear them before bringing the stack up:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod down --remove-orphans
```

`--remove-orphans` is the part that matters; a plain `down` leaves them alone.
Run it after any change to `container_name` in a compose file.

---

## Troubleshooting

**The nginx container is missing from `docker ps`**

Use `ps -a` to see exited containers, then read the reason:

```bash
docker compose -f docker-compose.prod.yml ps -a
docker compose -f docker-compose.prod.yml logs nginx --tail=30
```

`bind: address already in use` means port 80 is taken — see the section above.
No log output at all usually means `depends_on` is still waiting: nginx is not
created until both `backend` and `frontend` report healthy, which takes about
90 seconds on a Pi's first boot.

**MySQL crash-loops immediately**

Read the log — it names the cause:

```bash
docker compose -f docker-compose.prod.yml logs mysql --tail=30
```

The most common one is `MYSQL_USER="root"`, which the entrypoint rejects
outright. The compose file pins `MYSQL_USER: quizuser` for this reason.

**API calls return 502 from nginx**

The backend is not healthy yet, or it crashed. Check:

```bash
docker compose -f docker-compose.prod.yml logs backend --tail=50
curl http://localhost/api/health
```

`/api/health` reports each dependency separately:

```json
{"status":"ok","checks":{"database":{"ok":true},"cache":{"ok":false}}}
```

A failing `cache` (Redis) does **not** make the endpoint return 503 — Redis is
only a permission cache and the app falls back to the database.

**Refreshing a page gives 404**

The SPA fallback in the frontend image should handle this. If it does not, the
frontend container is serving with a broken config:

```bash
docker compose -f docker-compose.prod.yml exec frontend cat /etc/nginx/conf.d/default.conf
```

**File uploads over ~5MB are rejected**

Uploads are capped at 6MB in `deploy/nginx.conf` (to sit just above the
backend's own 5MB multer limit). If you raise one, raise the other.

**AI generation times out**

`deploy/nginx.conf` allows 120s for `/api/`, because a reasoning model can spend
20s+ before answering. If timeouts persist, switch `OPENROUTER_MODEL` to a
non-reasoning model such as `deepseek/deepseek-chat`.

---

## Files involved

| File | Role |
|---|---|
| `docker-compose.prod.yml` | The production stack |
| `deploy/nginx.conf` | Reverse proxy: static SPA + `/api` |
| `backend/Dockerfile.prod` | Backend image (non-root, production deps only) |
| `frontend/Dockerfile.prod` | Multi-stage: Vite build → nginx serve |
| `.env.prod.example` | Template for the gitignored `.env.prod` |
