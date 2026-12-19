#!/usr/bin/env bash
set -euo pipefail

cd /home/frappe/frappe-bench

SITE_NAME="${SITE_NAME:-frontend}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-ChangeMeSTBG2026!}"
DB_ROOT_PASSWORD="${DB_ROOT_PASSWORD:-ChangeMeDB2026!}"
DB_HOST="${DB_HOST:-db}"
DB_PORT="${DB_PORT:-3306}"
REDIS_CACHE="${REDIS_CACHE:-redis://redis-cache:6379}"
REDIS_QUEUE="${REDIS_QUEUE:-redis://redis-queue:6379}"
SITE_URL="${SITE_URL:-}"

echo "[STBG Academy] Waiting for MariaDB (${DB_HOST}:${DB_PORT}) and Redis..."
/home/frappe/frappe-bench/env/bin/python - <<'PY'
import os, socket, time, urllib.parse

checks = [
    ("MariaDB", os.environ.get("DB_HOST", "db"), int(os.environ.get("DB_PORT", "3306"))),
]
for env_name, fallback in (("REDIS_CACHE", "redis://redis-cache:6379"), ("REDIS_QUEUE", "redis://redis-queue:6379")):
    u = urllib.parse.urlparse(os.environ.get(env_name, fallback))
    checks.append((env_name, u.hostname or "redis", u.port or 6379))

for label, host, port in checks:
    for attempt in range(1, 91):
        try:
            with socket.create_connection((host, port), timeout=2):
                print(f"[STBG Academy] {label} ready at {host}:{port}")
                break
        except OSError:
            if attempt == 90:
                raise SystemExit(f"[STBG Academy] Timed out waiting for {label} at {host}:{port}")
            time.sleep(2)
PY

# Always refresh compiled assets & verification manifest into the persistent sites volume
echo "[STBG Academy] Syncing compiled assets and stbg-verify.json..."
mkdir -p sites/assets logs
cp -rfT /home/frappe/frappe-bench/assets-dist /home/frappe/frappe-bench/sites/assets
mkdir -p /home/frappe/frappe-bench/sites/assets/lms/images
cp -f /home/frappe/frappe-bench/apps/lms/lms/public/stbg-verify.json /home/frappe/frappe-bench/sites/assets/lms/stbg-verify.json
cp -rf /home/frappe/frappe-bench/apps/lms/lms/public/images/. /home/frappe/frappe-bench/sites/assets/lms/images/
printf "frappe\npayments\nlms\n" > /home/frappe/frappe-bench/sites/apps.txt

# Write common_site_config.json idempotently
/home/frappe/frappe-bench/env/bin/python - <<'PY'
import json, os
path = "/home/frappe/frappe-bench/sites/common_site_config.json"
cfg = {}
if os.path.exists(path):
    with open(path, "r", encoding="utf-8") as f:
        cfg = json.load(f)
cfg.update({
    "db_host": os.environ.get("DB_HOST", "db"),
    "db_port": int(os.environ.get("DB_PORT", "3306")),
    "redis_cache": os.environ.get("REDIS_CACHE", "redis://redis-cache:6379"),
    "redis_queue": os.environ.get("REDIS_QUEUE", "redis://redis-queue:6379"),
    "redis_socketio": os.environ.get("REDIS_QUEUE", "redis://redis-queue:6379"),
    "socketio_port": 9000,
    "webserver_port": 8000,
    "default_site": os.environ.get("SITE_NAME", "frontend"),
})
with open(path, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2)
PY

if [ ! -f "sites/${SITE_NAME}/site_config.json" ]; then
    echo "[STBG Academy] Creating new site: ${SITE_NAME}"
    bench new-site "${SITE_NAME}" \
        --mariadb-user-host-login-scope='%' \
        --admin-password="${ADMIN_PASSWORD}" \
        --db-root-password="${DB_ROOT_PASSWORD}" \
        --set-default

    echo "[STBG Academy] Installing payments and lms..."
    bench --site "${SITE_NAME}" install-app payments
    bench --site "${SITE_NAME}" install-app lms

    echo "[STBG Academy] Applying STBG Academy branding and session defaults..."
    SITE_NAME="${SITE_NAME}" SITE_URL="${SITE_URL}" /home/frappe/frappe-bench/env/bin/python - <<'PY'
import os, frappe

site = os.environ["SITE_NAME"]
site_url = os.environ.get("SITE_URL", "").strip().rstrip("/")

frappe.init(site=site, sites_path="/home/frappe/frappe-bench/sites")
frappe.connect()
try:
    ws = frappe.get_single("Website Settings")
    ws.app_name = "STBG Academy"
    ws.title_prefix = "STBG Academy"
    ws.app_logo = "/assets/lms/images/stbg-academy-logo.png"
    ws.favicon = "/assets/lms/images/favicon.ico"
    ws.brand_html = "STBG Academy"
    ws.copyright = "STBG Academy"
    ws.footer_powered = ""
    ws.hide_footer_signup = 0
    ws.home_page = "lms"
    ws.save(ignore_permissions=True)

    ss = frappe.get_single("System Settings")
    ss.session_expiry = "720:00"
    ss.allow_login_using_user_name = 1
    ss.save(ignore_permissions=True)

    frappe.db.commit()
    print("[STBG Academy] Branding and 30-day session persistence configured.")
finally:
    frappe.destroy()
PY

    if [ -n "${SITE_URL}" ]; then
        echo "[STBG Academy] Setting host_name to ${SITE_URL}"
        bench --site "${SITE_NAME}" set-config host_name "${SITE_URL}"
    fi

    bench --site "${SITE_NAME}" clear-cache
    date -u +"%Y-%m-%dT%H:%M:%SZ" > "sites/${SITE_NAME}/.stbg-site-ready"
else
    echo "[STBG Academy] Existing site detected (${SITE_NAME}); running safe migration..."
    bench --site "${SITE_NAME}" migrate
    if [ -n "${SITE_URL}" ]; then
        bench --site "${SITE_NAME}" set-config host_name "${SITE_URL}"
    fi
    bench --site "${SITE_NAME}" clear-cache
fi

echo "[STBG Academy] Initialization complete."
