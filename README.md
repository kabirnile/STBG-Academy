# STBG Academy

Official **STBG Academy** Learning Portal — Web Platform (rebranded Frappe LMS `v16.7.0`), one-command Docker deployment, and bespoke Windows desktop client.

- Official Website: [https://stbgonline.com](https://stbgonline.com)
- Verification Endpoint: `/assets/lms/stbg-verify.json` (source: [`web/lms/public/stbg-verify.json`](web/lms/public/stbg-verify.json), mirrored in [`desktop/src/config.js`](desktop/src/config.js))

## Repository Structure

| Path | Description |
| --- | --- |
| `web/` | Surgically rebranded `frappe/lms` (`v16.7.0`) keeping internal Frappe/DocType identifiers intact for upgrade safety |
| `Dockerfile`, `docker-compose.yml`, `docker/` | One-command production deployment stack (Frappe v16, `payments`, STBG Academy LMS, MariaDB 10.11, Redis 7, Nginx) |
| `desktop/` | Pure JS/HTML/CSS Electron desktop client with offline bundled typography, strict portal verification, persistent login, and Windows `.exe` / `.appx` packaging |
| `assets/` | Master STBG logo asset (`stbg-logo-master.png`) |
| `DEPLOY.md` | Full server deployment, HTTPS reverse proxy, and upgrade guide |

## Quick Server Deploy

```bash
git clone https://github.com/kabirnile/STBG-Academy.git
cd STBG-Academy
cp .env.example .env && docker compose up -d --build
```

## Local Windows Desktop Builds

Compiled installers are generated locally inside `E:\STBG Academy\desktop\dist\` (git-ignored):
- NSIS Installer (`STBG-Academy-Setup-1.0.0-x64.exe`)
- Microsoft Store Package (`.appx` / `.msixbundle` — see `desktop/STORE_PUBLISH_NOTES.txt`)
