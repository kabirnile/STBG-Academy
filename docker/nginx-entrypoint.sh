#!/usr/bin/env bash
set -euo pipefail

export BACKEND="${BACKEND:-backend:8000}"
export SOCKETIO="${SOCKETIO:-websocket:9000}"
export FRAPPE_SITE_NAME_HEADER="${FRAPPE_SITE_NAME_HEADER:-frontend}"
export CLIENT_MAX_BODY_SIZE="${CLIENT_MAX_BODY_SIZE:-50m}"
export PROXY_READ_TIMEOUT="${PROXY_READ_TIMEOUT:-120}"

envsubst '${BACKEND} ${SOCKETIO} ${FRAPPE_SITE_NAME_HEADER} ${CLIENT_MAX_BODY_SIZE} ${PROXY_READ_TIMEOUT}' \
    < /etc/nginx/templates/frappe.conf.template \
    > /tmp/nginx/frappe.conf

cat > /tmp/nginx/nginx.conf <<'EOF'
worker_processes auto;
pid /tmp/nginx/nginx.pid;
error_log /dev/stderr warn;

events {
    worker_connections 1024;
}

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;

    access_log /dev/stdout;
    sendfile on;
    tcp_nopush on;
    keepalive_timeout 65;

    client_body_temp_path /tmp/nginx/body;
    proxy_temp_path /tmp/nginx/proxy;
    fastcgi_temp_path /tmp/nginx/fastcgi;
    uwsgi_temp_path /tmp/nginx/uwsgi;
    scgi_temp_path /tmp/nginx/scgi;

    gzip on;
    gzip_http_version 1.1;
    gzip_comp_level 5;
    gzip_min_length 256;
    gzip_proxied any;
    gzip_vary on;
    gzip_types
        application/atom+xml
        application/javascript
        application/json
        application/rss+xml
        application/xml
        image/svg+xml
        text/css
        text/javascript
        text/plain
        text/xml;

    map $http_x_forwarded_proto $forwarded_proto {
        default $http_x_forwarded_proto;
        ""      $scheme;
    }

    include /tmp/nginx/frappe.conf;
}
EOF

exec nginx -c /tmp/nginx/nginx.conf -g 'daemon off;'
