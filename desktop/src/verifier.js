'use strict';

const https = require('https');
const http = require('http');
const { URL } = require('url');
const config = require('./config');

const INVALID_MSG =
  'Verification failed — this domain does not host an official STBG Academy portal.';

function sanitizeDomainInput(raw) {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  if (!value) return '';

  // Strip leading protocol(s) if the user pasted a full URL
  value = value.replace(/^(?:https?:\/\/)+/i, '');
  // Strip any path, query, or hash suffix
  value = value.split(/[/?#]/)[0];
  // Remove whitespace and trailing dot
  value = value.replace(/\s+/g, '').replace(/\.+$/, '');
  return value.toLowerCase();
}

function parseTargetOrigin(rawInput) {
  const cleaned = sanitizeDomainInput(rawInput);
  if (!cleaned) {
    return { ok: false, error: 'Please enter your STBG Academy portal domain.' };
  }

  // Strictly disallow embedded credentials or weird characters
  if (cleaned.includes('@') || !/^[a-z0-9.-]+(?::\d{1,5})?$/.test(cleaned)) {
    return { ok: false, error: INVALID_MSG };
  }

  const hostOnly = cleaned.split(':')[0];
  const isLocalDev = hostOnly === 'localhost' || hostOnly === '127.0.0.1';

  // Strictly enforce HTTPS for all non-local hosts
  const protocol = isLocalDev && cleaned.includes(':') ? 'http:' : 'https:';

  let parsed;
  try {
    parsed = new URL(`${protocol}//${cleaned}`);
  } catch {
    return { ok: false, error: INVALID_MSG };
  }

  if (!isLocalDev) {
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: INVALID_MSG };
    }
    // Must look like a valid domain with a TLD (at least one dot, valid labels)
    const labels = parsed.hostname.split('.');
    if (
      labels.length < 2 ||
      labels.some((l) => !l || l.startsWith('-') || l.endsWith('-') || l.length > 63) ||
      !/^[a-z]{2,}$/.test(labels[labels.length - 1])
    ) {
      return { ok: false, error: INVALID_MSG };
    }
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { ok: false, error: INVALID_MSG };
    }
  }

  return { ok: true, origin: parsed.origin, host: parsed.host };
}

function requestUrl(urlString, timeoutMs, maxRedirects, allowedOrigin) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(urlString);
    } catch (err) {
      return reject(err);
    }

    if (target.origin !== allowedOrigin) {
      return reject(new Error('Cross-origin redirect rejected'));
    }

    const client = target.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        // NEVER disable TLS certificate verification
        rejectUnauthorized: true,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'STBG-Academy-Desktop/1.0',
          Accept: 'application/json, text/html;q=0.9, */*;q=0.5',
          'Cache-Control': 'no-cache',
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;

        if ([301, 302, 303, 307, 308].includes(status) && location) {
          res.resume();
          if (maxRedirects <= 0) {
            return reject(new Error('Too many redirects'));
          }
          let nextUrl;
          try {
            nextUrl = new URL(location, target);
          } catch {
            return reject(new Error('Invalid redirect URL'));
          }
          if (nextUrl.origin !== allowedOrigin) {
            return reject(new Error('Cross-origin redirect blocked'));
          }
          return resolve(requestUrl(nextUrl.href, timeoutMs, maxRedirects - 1, allowedOrigin));
        }

        const chunks = [];
        let total = 0;
        const MAX_BYTES = 1024 * 1024 * 2; // 2 MB cap
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total <= MAX_BYTES) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          resolve({
            status,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function verifyPortalDomain(rawInput) {
  const parsed = parseTargetOrigin(rawInput);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const { origin } = parsed;

  // Check 1: Cryptographic Brand Signature JSON (no redirects allowed)
  try {
    const verifyUrl = `${origin}${config.VERIFY_PATH}?t=${Date.now()}`;
    const res = await requestUrl(verifyUrl, config.VERIFY_TIMEOUT_MS, 0, origin);
    if (res.status !== 200) {
      return { ok: false, error: INVALID_MSG };
    }

    let payload;
    try {
      payload = JSON.parse(res.body);
    } catch {
      return { ok: false, error: INVALID_MSG };
    }

    const validSignature =
      payload &&
      payload.app === config.APP_ID &&
      payload.brand === config.BRAND_NAME &&
      payload.verify_token === config.VERIFY_TOKEN;

    if (!validSignature) {
      return { ok: false, error: INVALID_MSG };
    }
  } catch {
    return { ok: false, error: INVALID_MSG };
  }

  // Check 2: Live Rebranded Web App Check (same-origin redirects allowed up to 3)
  try {
    const lmsUrl = `${origin}${config.LMS_PATH}`;
    const res = await requestUrl(lmsUrl, config.VERIFY_TIMEOUT_MS, 3, origin);
    if (res.status !== 200) {
      return { ok: false, error: INVALID_MSG };
    }
    if (!res.body.toLowerCase().includes(config.BRAND_NAME.toLowerCase())) {
      return { ok: false, error: INVALID_MSG };
    }
  } catch {
    return { ok: false, error: INVALID_MSG };
  }

  return { ok: true, origin, portalUrl: `${origin}${config.LMS_PATH}` };
}

module.exports = {
  sanitizeDomainInput,
  parseTargetOrigin,
  verifyPortalDomain,
  INVALID_MSG,
};
