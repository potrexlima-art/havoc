const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');

// Enable GPU hardware acceleration for smooth CAD canvas & 300 DPI rendering
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

const WINDOW_TITLE = 'Havoc — Engenharia & Topografia de Redes (CEMIG ND-3.1 / ND-3.2)';
let mainWindow = null;

// Local Wi-Fi LAN HTTP Sync server state
let syncServer = null;
let hostRoomCode = '';
let hostPayloadJson = '{}';
const photoSignals = [];
let deltaSeq = 0;
let deltaLog = [];

function getHavocProjectsDir() {
  const dir = path.join(app.getPath('userData'), 'HavocProjects');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getSyncPhotoDir() {
  const dir = path.join(getHavocProjectsDir(), 'sync_photos');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function resolveLanIpv4() {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return '127.0.0.1';
}

function resolveAppIconPath() {
  const candidates = [
    path.join(__dirname, '..', 'dist', 'havoc-icon.svg'),
    path.join(__dirname, '..', 'public', 'havoc-icon.svg'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('havoc-menu-action', action);
  }
}

function buildAppMenu() {
  const template = [
    {
      label: 'Arquivo',
      submenu: [
        {
          label: 'Novo Projeto / Serviço',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('NEW_PROJECT'),
        },
        {
          label: 'Abrir Pacote (.havoc)...',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuAction('OPEN_HAVOC'),
        },
        { type: 'separator' },
        {
          label: 'Exportar .DXF (AutoCAD)',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => sendMenuAction('EXPORT_DXF'),
        },
        {
          label: 'Exportar Relatório .PDF',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => sendMenuAction('EXPORT_PDF'),
        },
        { type: 'separator' },
        {
          label: 'Abrir Pasta de Projetos (HavocProjects)',
          click: () => {
            void shell.openPath(getHavocProjectsDir());
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar Tudo' },
      ],
    },
    {
      label: 'Exibir',
      submenu: [
        {
          label: 'Tela Cheia',
          accelerator: 'F11',
          click: () => {
            if (mainWindow) {
              mainWindow.setFullScreen(!mainWindow.isFullScreen());
            }
          },
        },
        { role: 'resetZoom', label: 'Zoom 100%' },
        { role: 'zoomIn', label: 'Aumentar Zoom' },
        { role: 'zoomOut', label: 'Diminuir Zoom' },
        { type: 'separator' },
        { role: 'reload', label: 'Recarregar' },
        { role: 'toggleDevTools', label: 'Ferramentas de Desenvolvedor' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1366,
    minHeight: 768,
    show: false,
    title: WINDOW_TITLE,
    backgroundColor: '#0b1120',
    icon: resolveAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.on('page-title-updated', (ev) => {
    ev.preventDefault();
    if (mainWindow) mainWindow.setTitle(WINDOW_TITLE);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://localhost:5173' : '');
  if (devUrl && !app.isPackaged) {
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function stopSyncServerInternal() {
  if (syncServer) {
    try {
      syncServer.close();
    } catch {
      // ignore close errors
    }
    syncServer = null;
  }
}

function registerIpcHandlers() {
  ipcMain.handle('havoc:save-file', async (_event, opts) => {
    const {
      filename = 'Havoc_Export.txt',
      content = '',
      isBase64 = false,
      dialogTitle = 'Salvar Arquivo',
      filters,
      revealInFolder = false,
    } = opts || {};

    const defaultPath = path.join(app.getPath('documents'), filename);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: dialogTitle,
      defaultPath,
      filters: Array.isArray(filters) && filters.length > 0 ? filters : undefined,
    });

    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }

    const buffer = isBase64
      ? Buffer.from(content, 'base64')
      : Buffer.from(content, 'utf8');
    fs.writeFileSync(res.filePath, buffer);

    if (revealInFolder) {
      shell.showItemInFolder(res.filePath);
    }

    return {
      canceled: false,
      filePath: res.filePath,
    };
  });

  ipcMain.handle('havoc:open-file', async (_event, opts) => {
    const {
      dialogTitle = 'Abrir Arquivo',
      filters,
      readAsBase64 = false,
    } = opts || {};

    const res = await dialog.showOpenDialog(mainWindow, {
      title: dialogTitle,
      properties: ['openFile'],
      filters: Array.isArray(filters) && filters.length > 0 ? filters : undefined,
    });

    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = res.filePaths[0];
    const data = fs.readFileSync(filePath);
    return {
      canceled: false,
      filePath,
      name: path.basename(filePath),
      content: readAsBase64 ? data.toString('base64') : data.toString('utf8'),
      isBase64: Boolean(readAsBase64),
    };
  });

  ipcMain.handle('havoc:show-in-folder', async (_event, filePath) => {
    if (filePath && typeof filePath === 'string') {
      shell.showItemInFolder(filePath);
    }
  });

  ipcMain.handle('havoc:storage-dir', async () => {
    return getHavocProjectsDir();
  });

  ipcMain.handle('havoc:storage-write', async (_event, opts) => {
    const { relativePath, content, isBase64 = false } = opts || {};
    if (!relativePath) throw new Error('relativePath obrigatório');
    const safeRel = String(relativePath).replace(/^[/\\]+/, '');
    const fullPath = path.join(getHavocProjectsDir(), safeRel);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    const buf = isBase64
      ? Buffer.from(content, 'base64')
      : Buffer.from(content, 'utf8');
    fs.writeFileSync(fullPath, buf);
    return { uri: fullPath };
  });

  ipcMain.handle('havoc:storage-read', async (_event, opts) => {
    const { relativePath, readAsBase64 = false } = opts || {};
    if (!relativePath) return null;
    const safeRel = String(relativePath).replace(/^[/\\]+/, '');
    const fullPath = path.join(getHavocProjectsDir(), safeRel);
    if (!fs.existsSync(fullPath)) return null;
    const buf = fs.readFileSync(fullPath);
    return readAsBase64 ? buf.toString('base64') : buf.toString('utf8');
  });

  ipcMain.handle('havoc:storage-exists', async (_event, opts) => {
    const { relativePath } = opts || {};
    if (!relativePath) return false;
    const safeRel = String(relativePath).replace(/^[/\\]+/, '');
    const fullPath = path.join(getHavocProjectsDir(), safeRel);
    return fs.existsSync(fullPath);
  });

  ipcMain.handle('havoc:sync-get-local-ip', async () => {
    return { ip: resolveLanIpv4() };
  });

  ipcMain.handle('havoc:sync-start-host', async (_event, opts) => {
    const port = Number(opts?.port || 8765);
    hostRoomCode = String(opts?.roomCode || '123456');
    hostPayloadJson = String(opts?.payloadJson || '{}');
    deltaSeq = 0;
    deltaLog = [];
    stopSyncServerInternal();

    await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        const urlObj = new URL(req.url || '/', 'http://localhost');
        const codeParam = urlObj.searchParams.get('code') || '';

        if (urlObj.pathname === '/ping') {
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, roomCode: hostRoomCode }));
          return;
        }

        if (hostRoomCode && codeParam !== hostRoomCode) {
          res.statusCode = 403;
          res.end(JSON.stringify({ error: 'Código da sala inválido' }));
          return;
        }

        if (urlObj.pathname === '/package' && req.method === 'GET') {
          res.statusCode = 200;
          res.end(hostPayloadJson);
          return;
        }

        const collectBody = (cb) => {
          const chunks = [];
          req.on('data', (c) => {
            if (c) chunks.push(c);
          });
          req.on('end', () => cb(Buffer.concat(chunks).toString('utf8')));
        };

        if (urlObj.pathname === '/delta') {
          if (req.method === 'POST') {
            collectBody((body) => {
              try {
                const parsed = JSON.parse(body);
                const seq = ++deltaSeq;
                const entry = { ...parsed, seq };
                deltaLog.push(entry);
                if (deltaLog.length > 500) {
                  deltaLog = deltaLog.slice(-500);
                }
                if (mainWindow && !mainWindow.isDestroyed()) {
                  mainWindow.webContents.send('havoc-sync-delta', {
                    json: JSON.stringify(entry),
                  });
                }
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true, seq }));
              } catch {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Delta JSON inválido' }));
              }
            });
            return;
          }
          if (req.method === 'GET') {
            const since = Number(urlObj.searchParams.get('since') || '0');
            const pending = deltaLog.filter((d) => Number(d.seq || 0) > since);
            res.statusCode = 200;
            res.end(JSON.stringify({ latestSeq: deltaSeq, deltas: pending }));
            return;
          }
        }

        if (urlObj.pathname === '/push' && req.method === 'POST') {
          collectBody((body) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('havoc-sync-payload', { json: body });
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true }));
          });
          return;
        }

        if (urlObj.pathname === '/photo-signal') {
          if (req.method === 'POST') {
            collectBody((body) => {
              try {
                const sig = JSON.parse(body);
                if (sig && sig.photoId && !photoSignals.some((s) => s.photoId === sig.photoId)) {
                  photoSignals.push(sig);
                }
                if (mainWindow && !mainWindow.isDestroyed()) {
                  mainWindow.webContents.send('havoc-photo-signal', { signal: body });
                }
              } catch {
                // ignore malformed signal
              }
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true }));
            });
            return;
          }
          if (req.method === 'GET') {
            res.statusCode = 200;
            res.end(JSON.stringify({ signals: photoSignals }));
            return;
          }
        }

        if (urlObj.pathname === '/photo') {
          const photoId = urlObj.searchParams.get('photoId') || '';
          if (!photoId) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'photoId ausente' }));
            return;
          }
          const safeId = photoId.replace(/[^a-zA-Z0-9._-]/g, '_');
          const photoFile = path.join(getSyncPhotoDir(), `${safeId}.json`);
          if (req.method === 'POST') {
            collectBody((body) => {
              fs.writeFileSync(photoFile, body, 'utf8');
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('havoc-photo-signal', { photoId });
              }
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true }));
            });
            return;
          }
          if (req.method === 'GET') {
            if (fs.existsSync(photoFile)) {
              res.statusCode = 200;
              res.end(fs.readFileSync(photoFile, 'utf8'));
            } else {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Foto não encontrada' }));
            }
            return;
          }
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'Not found' }));
      });

      srv.once('error', (err) => reject(err));
      srv.listen(port, '0.0.0.0', () => {
        syncServer = srv;
        resolve();
      });
    });

    return {
      ip: resolveLanIpv4(),
      port,
      roomCode: hostRoomCode,
    };
  });

  ipcMain.handle('havoc:sync-update-host', async (_event, opts) => {
    if (opts && typeof opts.payloadJson === 'string') {
      hostPayloadJson = opts.payloadJson;
    }
  });

  ipcMain.handle('havoc:sync-publish-delta', async (_event, opts) => {
    if (opts && typeof opts.deltaJson === 'string') {
      try {
        const parsed = JSON.parse(opts.deltaJson);
        const seq = ++deltaSeq;
        const entry = { ...parsed, seq };
        deltaLog.push(entry);
        if (deltaLog.length > 500) {
          deltaLog = deltaLog.slice(-500);
        }
        return { seq };
      } catch {
        return { seq: deltaSeq };
      }
    }
    return { seq: deltaSeq };
  });

  ipcMain.handle('havoc:sync-stop-host', async () => {
    stopSyncServerInternal();
  });
}

app.whenReady().then(() => {
  buildAppMenu();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopSyncServerInternal();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
