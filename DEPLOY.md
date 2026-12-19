# STBG Academy — One-Command Production Deployment

Deploy the rebranded **STBG Academy** platform (Frappe v16 + STBG Academy LMS + Payments + MariaDB + Redis + Nginx) on any Linux server with Docker installed.

## 1. Clone and Configure

```bash
git clone https://github.com/kabirnile/STBG-Academy.git
cd STBG-Academy
cp .env.example .env
# Edit .env to set strong ADMIN_PASSWORD, DB_ROOT_PASSWORD, and SITE_URL (e.g. https://lms.stbgonline.com)
```

*(Even without copying `.env`, defaults in `docker-compose.yml` allow immediate testing.)*

## 2. Launch the Entire Platform

```bash
docker compose up -d --build
```

*(Also compatible with legacy `docker-compose up -d --build`.)*

First startup builds the production image, initializes MariaDB, creates the site, installs `payments` and `lms`, applies **STBG Academy** branding and 30-day persistent login sessions, and starts all services. Track initialization with:

```bash
docker compose logs -f create-site
```

## 3. Reverse Proxy & HTTPS

Point your HTTPS reverse proxy (Cloudflare Tunnel, Caddy, Nginx Proxy Manager, or system Nginx) to `http://127.0.0.1:8080` (or your chosen `HTTP_PORT`) and forward:
- `Host`
- `X-Forwarded-For`
- `X-Forwarded-Proto: https`
- WebSocket headers (`Upgrade` / `Connection`) for `/socket.io`

Because `FRAPPE_SITE_NAME_HEADER` defaults to `${SITE_NAME:-frontend}`, any domain pointed at port `8080` serves the portal immediately with zero host-header 404s.

## 4. Verify & Connect Desktop App

1. Open `https://your-domain/lms` — confirm **STBG Academy** loads with the STBG logo.
2. Open `https://your-domain/assets/lms/stbg-verify.json` — confirm HTTP `200` with `"app": "stbg-academy-lms"`, `"brand": "STBG Academy"`, and the matching `verify_token`.
3. Launch the **STBG Academy** Windows desktop app, type `your-domain` (without `https://`), and click **Proceed**.

## 5. Updating Without Losing Data

```bash
git pull origin main
docker compose up -d --build
```

Persistent volumes (`db-data`, `sites`, `logs`) preserve all courses, learners, enrollments, certificates, and uploaded files across rebuilds. `init-site.sh` automatically runs `bench migrate` and refreshes compiled static assets on every upgrade.
