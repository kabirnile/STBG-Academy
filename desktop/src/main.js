'use strict';

const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog,
  Menu,
  Tray,
  Notification,
  session,
  nativeImage,
} = require('electron');

const config = require('./config');
const { verifyPortalDomain } = require('./verifier');

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let connectWindow = null;
let portalWindow = null;
let tray = null;
let isQuitting = false;
let currentVerifiedOrigin = null;

const OAUTH_ALLOWED_HOSTS = new Set([
  'accounts.google.com',
  'github.com',
  'api.github.com',
  'oauth2.googleapis.com',
]);

function getPortalConfigPath() {
  return path.join(app.getPath('userData'), 'portal-config.json');
}

function readSavedPortalConfig() {
  try {
    const file = getPortalConfigPath();
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data.verifiedOrigin === 'string' && /^https?:\/\//i.test(data.verifiedOrigin)) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

function savePortalConfig(origin) {
  const file = getPortalConfigPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        verifiedOrigin: origin,
        verifiedAt: new Date().toISOString(),
        brand: config.BRAND_NAME,
      },
      null,
      2
    ),
    'utf8'
  );
}

function clearSavedPortalConfig() {
  try {
    const file = getPortalConfigPath();
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore cleanup failure
  }
}

function getAppIconPath() {
  const ico = path.join(__dirname, '..', 'build', 'icon.ico');
  if (fs.existsSync(ico)) return ico;
  return path.join(__dirname, '..', 'build', 'icon.png');
}

function getTrayIcon() {
  const trayPath = path.join(__dirname, '..', 'build', 'tray-icon.png');
  if (fs.existsSync(trayPath)) {
    return nativeImage.createFromPath(trayPath);
  }
  return nativeImage.createFromPath(getAppIconPath()).resize({ width: 16, height: 16 });
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSameOriginOrOAuth(rawUrl, verifiedOrigin) {
  try {
    const u = new URL(rawUrl);
    if (u.origin === verifiedOrigin) return 'same';
    if (u.protocol === 'https:' && OAUTH_ALLOWED_HOSTS.has(u.hostname.toLowerCase())) {
      return 'oauth';
    }
    return 'external';
  } catch {
    return 'external';
  }
}

function configurePersistentSession() {
  const ses = session.fromPartition(config.SESSION_PARTITION);

  // Native Windows download manager with save dialog + completion toast
  ses.removeAllListeners('will-download');
  ses.on('will-download', (_event, item) => {
    const defaultName = item.getFilename() || 'download';
    const targetWin = portalWindow && !portalWindow.isDestroyed() ? portalWindow : undefined;
    const chosen = dialog.showSaveDialogSync(targetWin, {
      title: `Save from ${config.BRAND_NAME}`,
      defaultPath: path.join(app.getPath('downloads'), defaultName),
    });

    if (!chosen) {
      item.cancel();
      return;
    }

    item.setSavePath(chosen);
    item.once('done', (_e, state) => {
      if (state === 'completed' && Notification.isSupported()) {
        const note = new Notification({
          title: `${config.BRAND_NAME} — Download Complete`,
          body: path.basename(chosen),
          icon: getAppIconPath(),
        });
        note.on('click', () => {
          shell.showItemInFolder(chosen);
        });
        note.show();
      }
    });
  });

  return ses;
}

async function hardReloadPortal() {
  if (!portalWindow || portalWindow.isDestroyed()) return;
  const ses = session.fromPartition(config.SESSION_PARTITION);
  // Clears HTTP disk cache ONLY — preserves login cookies and session storage!
  await ses.clearCache();
  if (currentVerifiedOrigin) {
    const currentUrl = portalWindow.webContents.getURL();
    if (currentUrl && currentUrl.startsWith(currentVerifiedOrigin)) {
      portalWindow.webContents.reloadIgnoringCache();
    } else {
      portalWindow.loadURL(`${currentVerifiedOrigin}${config.LMS_PATH}`);
    }
  }
}

function openSwitchDomainFlow() {
  clearSavedPortalConfig();
  currentVerifiedOrigin = null;
  if (portalWindow && !portalWindow.isDestroyed()) {
    portalWindow.destroy();
    portalWindow = null;
  }
  createConnectWindow();
}

function showActiveWindow() {
  const win =
    (portalWindow && !portalWindow.isDestroyed() && portalWindow) ||
    (connectWindow && !connectWindow.isDestroyed() && connectWindow);
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } else if (currentVerifiedOrigin) {
    createPortalWindow(currentVerifiedOrigin);
  } else {
    createConnectWindow();
  }
}

function createTray() {
  if (tray) return;
  tray = new Tray(getTrayIcon());
  tray.setToolTip(config.BRAND_NAME);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: `Open ${config.BRAND_NAME}`,
      click: () => showActiveWindow(),
    },
    { type: 'separator' },
    {
      label: 'Reload (Ctrl+R)',
      click: () => {
        if (portalWindow && !portalWindow.isDestroyed()) {
          portalWindow.webContents.reload();
        }
      },
    },
    {
      label: 'Hard Refresh (Ctrl+Shift+R)',
      click: () => {
        hardReloadPortal();
      },
    },
    {
      label: 'Change Portal Domain (Ctrl+Shift+D)',
      click: () => {
        openSwitchDomainFlow();
      },
    },
    { type: 'separator' },
    {
      label: 'Visit stbgonline.com',
      click: () => shell.openExternal(config.OFFICIAL_WEBSITE),
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => showActiveWindow());
}

function attachShortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrlOrCmd = input.control || input.meta;
    if (!ctrlOrCmd) return;

    const key = (input.key || '').toLowerCase();
    if (key === 'r' && input.shift) {
      event.preventDefault();
      hardReloadPortal();
    } else if (key === 'r' && !input.shift) {
      event.preventDefault();
      if (win === portalWindow && !win.isDestroyed()) {
        if (win.webContents.getURL().startsWith('file://') && currentVerifiedOrigin) {
          win.loadURL(`${currentVerifiedOrigin}${config.LMS_PATH}`);
        } else {
          win.webContents.reload();
        }
      }
    } else if (key === 'd' && input.shift) {
      event.preventDefault();
      openSwitchDomainFlow();
    }
  });
}

function createConnectWindow() {
  if (connectWindow && !connectWindow.isDestroyed()) {
    connectWindow.show();
    connectWindow.focus();
    return;
  }

  connectWindow = new BrowserWindow({
    width: 920,
    height: 620,
    minWidth: 720,
    minHeight: 520,
    center: true,
    show: false,
    frame: false,
    backgroundColor: config.THEME_BG,
    title: config.BRAND_NAME,
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  connectWindow.setMenuBarVisibility(false);
  connectWindow.loadFile(path.join(__dirname, 'connect.html'));

  connectWindow.once('ready-to-show', () => {
    if (connectWindow && !connectWindow.isDestroyed()) {
      connectWindow.show();
      connectWindow.focus();
    }
  });

  connectWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  connectWindow.on('closed', () => {
    connectWindow = null;
  });
}

function createPortalWindow(verifiedOrigin) {
  currentVerifiedOrigin = verifiedOrigin;
  const ses = configurePersistentSession();

  if (portalWindow && !portalWindow.isDestroyed()) {
    portalWindow.loadURL(`${verifiedOrigin}${config.LMS_PATH}`);
    portalWindow.show();
    portalWindow.focus();
    return;
  }

  portalWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    center: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: config.THEME_BG,
    title: config.BRAND_NAME,
    icon: getAppIconPath(),
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'offline-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  portalWindow.setMenuBarVisibility(false);
  attachShortcuts(portalWindow);

  // Maintain brand title cleanly
  portalWindow.on('page-title-updated', (event, title) => {
    if (!title || /frappe/i.test(title)) {
      event.preventDefault();
      portalWindow.setTitle(config.BRAND_NAME);
    }
  });

  // Allow same-origin & OAuth popups in persistent session; open all else externally
  portalWindow.webContents.setWindowOpenHandler(({ url }) => {
    const kind = isSameOriginOrOAuth(url, verifiedOrigin);
    if (kind === 'same') {
      portalWindow.loadURL(url);
      return { action: 'deny' };
    }
    if (kind === 'oauth') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 560,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#FFFFFF',
          title: `Sign in — ${config.BRAND_NAME}`,
          icon: getAppIconPath(),
          webPreferences: {
            session: ses,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  portalWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    const kind = isSameOriginOrOAuth(url, verifiedOrigin);
    if (kind === 'external') {
      event.preventDefault();
      if (isAllowedExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  });

  // Sleek dark offline/reconnecting overlay when server is temporarily unreachable
  portalWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    // Ignore aborted loads (e.g. redirects)
    if (errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    if (portalWindow && !portalWindow.isDestroyed()) {
      portalWindow.loadFile(path.join(__dirname, 'offline.html'), {
        query: { origin: verifiedOrigin },
      });
    }
  });

  portalWindow.once('ready-to-show', () => {
    if (portalWindow && !portalWindow.isDestroyed()) {
      portalWindow.show();
      portalWindow.focus();
    }
  });

  portalWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      // Minimize cleanly to tray? Keep standard close quits cleanly on single-window feel;
      // actually keep tray active while window hides only when user clicks X so background sync stays alive.
      event.preventDefault();
      portalWindow.hide();
    }
  });

  portalWindow.on('closed', () => {
    portalWindow = null;
  });

  portalWindow.loadURL(`${verifiedOrigin}${config.LMS_PATH}`);
}

// Strict IPC sender checks
function isLocalFileSender(event) {
  try {
    const senderUrl = event.senderFrame && event.senderFrame.url;
    return typeof senderUrl === 'string' && senderUrl.startsWith('file://');
  } catch {
    return false;
  }
}

ipcMain.handle('stbg:get-website', (event) => {
  if (!isLocalFileSender(event)) return '';
  return config.OFFICIAL_WEBSITE;
});

ipcMain.handle('stbg:open-external', async (event, url) => {
  if (!isLocalFileSender(event)) return false;
  if (typeof url === 'string' && isAllowedExternalUrl(url)) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('stbg:verify-and-connect', async (event, rawDomain) => {
  if (!isLocalFileSender(event)) {
    return { ok: false, error: 'Unauthorized request.' };
  }

  const result = await verifyPortalDomain(rawDomain);
  if (!result.ok) {
    return result;
  }

  savePortalConfig(result.origin);
  createPortalWindow(result.origin);
  if (connectWindow && !connectWindow.isDestroyed()) {
    connectWindow.close();
  }
  return { ok: true, origin: result.origin };
});

ipcMain.handle('stbg:offline-retry', async (event) => {
  if (!isLocalFileSender(event)) return false;
  if (portalWindow && !portalWindow.isDestroyed() && currentVerifiedOrigin) {
    portalWindow.loadURL(`${currentVerifiedOrigin}${config.LMS_PATH}`);
    return true;
  }
  return false;
});

ipcMain.handle('stbg:switch-domain', async (event) => {
  if (!isLocalFileSender(event)) return false;
  openSwitchDomainFlow();
  return true;
});

ipcMain.on('stbg:win-minimize', (event) => {
  if (!isLocalFileSender(event)) return;
  if (connectWindow && !connectWindow.isDestroyed()) connectWindow.minimize();
});

ipcMain.on('stbg:win-toggle-maximize', (event) => {
  if (!isLocalFileSender(event)) return;
  if (connectWindow && !connectWindow.isDestroyed()) {
    if (connectWindow.isMaximized()) connectWindow.unmaximize();
    else connectWindow.maximize();
  }
});

ipcMain.on('stbg:win-close', (event) => {
  if (!isLocalFileSender(event)) return;
  isQuitting = true;
  app.quit();
});

app.on('second-instance', () => {
  showActiveWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});

app.whenReady().then(() => {
  app.setAppUserModelId('com.stbgacademy.desktop');
  Menu.setApplicationMenu(null);
  createTray();

  const saved = readSavedPortalConfig();
  if (saved && saved.verifiedOrigin) {
    createPortalWindow(saved.verifiedOrigin);
  } else {
    createConnectWindow();
  }
});
