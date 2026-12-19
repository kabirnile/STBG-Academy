'use strict';

(function () {
  const form = document.getElementById('portal-form');
  const capsule = document.getElementById('url-capsule');
  const input = document.getElementById('domain-input');
  const btn = document.getElementById('proceed-btn');
  const statusSlot = document.getElementById('status-slot');
  const officialLink = document.getElementById('official-link');

  document.getElementById('btn-min').addEventListener('click', () => {
    window.stbgConnect.winMinimize();
  });
  document.getElementById('btn-max').addEventListener('click', () => {
    window.stbgConnect.winToggleMaximize();
  });
  document.getElementById('btn-close').addEventListener('click', () => {
    window.stbgConnect.winClose();
  });

  officialLink.addEventListener('click', async () => {
    const url = (await window.stbgConnect.getOfficialWebsite()) || 'https://stbgonline.com';
    window.stbgConnect.openExternal(url);
  });

  function sanitizeInput(raw) {
    let val = String(raw || '').trim();
    val = val.replace(/^(?:https?:\/\/)+/i, '');
    val = val.split(/[/?#]/)[0];
    val = val.replace(/\s+/g, '').replace(/\.+$/, '');
    return val;
  }

  function setStatus(message, kind) {
    statusSlot.textContent = message || '';
    statusSlot.classList.remove('is-error', 'is-verifying');
    capsule.classList.remove('is-error');
    if (kind === 'error') {
      statusSlot.classList.add('is-error');
      capsule.classList.add('is-error');
    } else if (kind === 'verifying') {
      statusSlot.classList.add('is-verifying');
    }
  }

  function setBusy(busy) {
    input.disabled = busy;
    btn.disabled = busy;
    btn.classList.toggle('is-loading', busy);
  }

  // Clean pasted full URLs gracefully (e.g. https://portal.stbgonline.com/lms -> portal.stbgonline.com)
  input.addEventListener('paste', (event) => {
    const text = (event.clipboardData || window.clipboardData).getData('text');
    if (!text) return;
    event.preventDefault();
    const cleaned = sanitizeInput(text);
    input.value = cleaned;
    setStatus('', null);
  });

  input.addEventListener('input', () => {
    if (/^https?:\/\//i.test(input.value)) {
      input.value = sanitizeInput(input.value);
    }
    if (statusSlot.classList.contains('is-error')) {
      setStatus('', null);
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const cleaned = sanitizeInput(input.value);
    input.value = cleaned;

    if (!cleaned) {
      setStatus('Please enter your STBG Academy portal domain.', 'error');
      input.focus();
      return;
    }

    setBusy(true);
    setStatus('Verifying STBG Academy portal...', 'verifying');

    try {
      const result = await window.stbgConnect.verifyAndConnect(cleaned);
      if (!result || !result.ok) {
        setStatus(
          (result && result.error) ||
            'Verification failed — this domain does not host an official STBG Academy portal.',
          'error'
        );
        setBusy(false);
        input.focus();
        input.select();
      }
      // On success, main process closes connect window and opens the verified portal
    } catch {
      setStatus(
        'Verification failed — this domain does not host an official STBG Academy portal.',
        'error'
      );
      setBusy(false);
      input.focus();
    }
  });

  // Always auto-focus the domain input cleanly on open
  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => input.focus(), 60);
  });
})();
