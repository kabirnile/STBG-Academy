# =============================================================================
# STBG Academy — Production Multi-Stage Dockerfile (Frappe v16 + Rebranded LMS)
# =============================================================================
FROM frappe/build:version-16 AS builder

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    libxml2-dev \
    libxslt1-dev \
    libcairo2-dev \
    libpango1.0-dev \
    libffi-dev \
    && rm -rf /var/lib/apt/lists/*

USER frappe
WORKDIR /home/frappe

# Initialize Frappe v16 bench without pre-building assets yet
RUN bench init \
    --skip-redis-config-generation \
    --skip-assets \
    --frappe-branch=version-16 \
    --python="$(command -v python3)" \
    frappe-bench

WORKDIR /home/frappe/frappe-bench

# Install frappe/payments (required by lms for Razorpay / Stripe / paid courses)
RUN bench get-app --branch=version-16 --skip-assets https://github.com/frappe/payments.git \
    || bench get-app --branch=version-15 --skip-assets https://github.com/frappe/payments.git \
    || bench get-app --skip-assets https://github.com/frappe/payments.git

# Copy our rebranded STBG Academy LMS from ./web directly into apps/lms
COPY --chown=frappe:frappe ./web /home/frappe/frappe-bench/apps/lms

# Register apps cleanly
RUN printf "frappe\npayments\nlms\n" > /home/frappe/frappe-bench/sites/apps.txt

# Install Python dependencies for payments and rebranded lms into bench venv
RUN /home/frappe/frappe-bench/env/bin/pip install --no-cache-dir \
    -e /home/frappe/frappe-bench/apps/payments \
    -e /home/frappe/frappe-bench/apps/lms

# Install frontend JS deps and ensure @framework/ui links cleanly to apps/frappe/ui
RUN cd /home/frappe/frappe-bench/apps/lms/frontend \
    && yarn install --network-timeout 300000

# Build all production frontend bundles (frappe, payments, and STBG Academy lms)
RUN bench build --production

# Snapshot compiled static assets (including stbg-verify.json & brand images)
# so init-site.sh refreshes sites/assets on every image rebuild without wiping uploads
RUN mkdir -p /home/frappe/frappe-bench/sites/assets/lms/images \
    && cp -f /home/frappe/frappe-bench/apps/lms/lms/public/stbg-verify.json /home/frappe/frappe-bench/sites/assets/lms/stbg-verify.json \
    && cp -rf /home/frappe/frappe-bench/apps/lms/lms/public/images/. /home/frappe/frappe-bench/sites/assets/lms/images/ \
    && cp -rL /home/frappe/frappe-bench/sites/assets /home/frappe/frappe-bench/assets-dist


# =============================================================================
# Runtime Stage (Slim Production Image)
# =============================================================================
FROM frappe/base:version-16 AS runtime

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    libcairo2 \
    libxml2 \
    libxslt1.1 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    nginx \
    gettext-base \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /etc/nginx/sites-enabled/default /etc/nginx/conf.d/default.conf

COPY --from=builder --chown=frappe:frappe /home/frappe/frappe-bench /home/frappe/frappe-bench
COPY --chown=frappe:frappe ./docker/init-site.sh /usr/local/bin/stbg-init-site.sh
COPY --chown=frappe:frappe ./docker/nginx-entrypoint.sh /usr/local/bin/stbg-nginx-entrypoint.sh
COPY --chown=frappe:frappe ./docker/nginx-template.conf /etc/nginx/templates/frappe.conf.template

RUN sed -i 's/\r$//' /usr/local/bin/stbg-init-site.sh /usr/local/bin/stbg-nginx-entrypoint.sh /etc/nginx/templates/frappe.conf.template \
    && chmod +x /usr/local/bin/stbg-init-site.sh /usr/local/bin/stbg-nginx-entrypoint.sh \
    && mkdir -p /var/lib/nginx/body /var/log/nginx /etc/nginx/conf.d /tmp/nginx \
    && chown -R frappe:frappe /var/lib/nginx /var/log/nginx /etc/nginx/conf.d /tmp/nginx

USER frappe
WORKDIR /home/frappe/frappe-bench

ENV PYTHONUNBUFFERED=1
ENV BENCH_DEVELOPER=0
