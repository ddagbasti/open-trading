import { app, BrowserWindow, ipcMain, Menu, screen } from 'electron';
import path from 'node:path';
import type { AppInfo } from '../shared/types';
import { TradingDatabase } from './db/database';
import { registerDbIpc } from './ipc/registerDbIpc';
import { registerMarketIpc } from './ipc/registerMarketIpc';
import { MarketDataService } from './services/marketData/marketDataService';
import {
  captureWindowBounds,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  resolveRestoredWindowBounds,
} from './windowState';

let mainWindow: BrowserWindow | null = null;
let tradingDb: TradingDatabase | null = null;
let marketService: MarketDataService | null = null;

const isSmokeTest = process.env.TRADINGDD_SMOKE_TEST === '1';

const gotLock = isSmokeTest ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
}

function resolveDbPath(): string {
  if (process.env.TRADINGDD_DB_PATH) {
    return path.resolve(process.env.TRADINGDD_DB_PATH);
  }
  const projectRoot = path.resolve(__dirname, '../..');
  return path.join(projectRoot, 'data', 'tradingdd.db');
}

function registerAppIpcHandlers(): void {
  ipcMain.handle('app:get-info', (): AppInfo => {
    return {
      name: app.getName() || 'TradingDD',
      version: app.getVersion() || '0.1.0',
      electronVersion: process.versions.electron ?? '',
      nodeVersion: process.versions.node ?? '',
      platform: process.platform,
    };
  });
}

async function runSmokeTest(win: BrowserWindow): Promise<void> {
  try {
    const result = await win.webContents.executeJavaScript(`
      (async () => {
        const deadline = Date.now() + 2500;
        let root = document.getElementById('root');
        while (Date.now() < deadline) {
          const hasCanvas = Boolean(document.querySelector('.chart-canvas-host canvas'));
          const hasRoot = Boolean(root && root.innerHTML && root.innerHTML.trim().length > 0);
          if (hasRoot && hasCanvas) break;
          await new Promise((r) => setTimeout(r, 80));
          root = document.getElementById('root');
        }
        const hasContent = Boolean(root && root.innerHTML && root.innerHTML.trim().length > 0);
        const hasApi = Boolean(window.tradingAPI && typeof window.tradingAPI.getAppInfo === 'function');
        const appInfo = hasApi ? await window.tradingAPI.getAppInfo() : null;
        const dbStatus = hasApi ? await window.tradingAPI.db.getStatus() : null;
        const watchlist = hasApi ? await window.tradingAPI.watchlist.getAll() : null;
        const indicators = hasApi ? await window.tradingAPI.indicators.list() : null;
        const appState = hasApi ? await window.tradingAPI.appState.getAll() : null;
        const hasMarketApi = Boolean(
          hasApi &&
          window.tradingAPI.market &&
          typeof window.tradingAPI.market.fetchCandles === 'function' &&
          typeof window.tradingAPI.market.getQuotes === 'function' &&
          typeof window.tradingAPI.market.searchSymbols === 'function'
        );
        const hasChartCanvas = Boolean(document.querySelector('.chart-canvas-host canvas'));
        const theme = document.documentElement.dataset.theme || null;
        const sidebarVisible = Boolean(document.querySelector('.right-sidebar'));
        const scaleButtons = Array.from(document.querySelectorAll('.scale-btn'));
        const logBtn = scaleButtons.find((btn) => btn.textContent?.trim() === 'Log');
        const autoBtn = scaleButtons.find((btn) => btn.textContent?.trim() === 'Auto');
        const logActive = Boolean(logBtn && logBtn.classList.contains('is-active'));
        const autoActive = Boolean(autoBtn && autoBtn.classList.contains('is-active'));
        return {
          hasContent,
          hasApi,
          hasMarketApi,
          hasChartCanvas,
          appInfo,
          dbStatus,
          watchlist,
          indicators,
          appState,
          theme,
          sidebarVisible,
          logActive,
          autoActive,
        };
      })()
    `);

    const hasSeededXu100 = Boolean(
      result?.watchlist?.items?.some((item: { symbol: string }) => item.symbol === 'XU100.IS')
    );
    const hasSeededIndicators = Array.isArray(result?.indicators) && result.indicators.length >= 6;
    const hasDbFile = Boolean(result?.dbStatus?.dbPath && result.dbStatus.sizeBytes > 0);

    if (
      result?.hasContent &&
      result?.hasApi &&
      result?.hasMarketApi &&
      result?.hasChartCanvas &&
      result?.appInfo?.electronVersion &&
      hasSeededXu100 &&
      hasSeededIndicators &&
      hasDbFile
    ) {
      console.log(
        'SMOKE_TEST_OK',
        JSON.stringify({
          appInfo: result.appInfo,
          dbSizeBytes: result.dbStatus.sizeBytes,
          watchlistCount: result.watchlist.items.length,
          indicatorCount: result.indicators.length,
          windowBounds: win.getNormalBounds(),
          isMaximized: win.isMaximized(),
          theme: result.theme,
          sidebarVisible: result.sidebarVisible,
          activeSymbol: result.appState?.activeSymbol,
          activeTimeframe: result.appState?.activeTimeframe,
          chartType: result.appState?.chartType,
          logActive: result.logActive,
          autoActive: result.autoActive,
        })
      );
      tradingDb?.close();
      app.exit(0);
    } else {
      console.error('SMOKE_TEST_FAILED', JSON.stringify(result));
      tradingDb?.close();
      app.exit(1);
    }
  } catch (err) {
    console.error('SMOKE_TEST_ERROR', err);
    tradingDb?.close();
    app.exit(1);
  }
}

function createWindow(): void {
  Menu.setApplicationMenu(null);

  const savedBounds = tradingDb?.getAppState('windowBounds');
  const savedTheme = tradingDb?.getAppState<string>('theme');
  const workAreas = screen.getAllDisplays().map((d) => d.workArea);
  const restored = resolveRestoredWindowBounds(savedBounds, workAreas);

  mainWindow = new BrowserWindow({
    width: restored.width,
    height: restored.height,
    ...(restored.x !== undefined && restored.y !== undefined
      ? { x: restored.x, y: restored.y }
      : {}),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    backgroundColor: savedTheme === 'light' ? '#ffffff' : '#131722',
    title: 'TradingDD',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  let boundsSaveTimer: NodeJS.Timeout | null = null;

  const persistWindowBoundsNow = (flushToDisk = false) => {
    if (isSmokeTest || !mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) {
      return;
    }
    if (!tradingDb) {
      return;
    }
    tradingDb.setAppState('windowBounds', captureWindowBounds(mainWindow));
    if (flushToDisk) {
      tradingDb.flushSync();
    }
  };

  const scheduleBoundsSave = () => {
    if (isSmokeTest) {
      return;
    }
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
    }
    boundsSaveTimer = setTimeout(() => {
      boundsSaveTimer = null;
      persistWindowBoundsNow(false);
    }, 250);
  };

  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('maximize', () => persistWindowBoundsNow(false));
  mainWindow.on('unmaximize', () => persistWindowBoundsNow(false));

  mainWindow.on('close', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    persistWindowBoundsNow(true);
  });

  mainWindow.once('ready-to-show', () => {
    if (!isSmokeTest) {
      if (restored.isMaximized) {
        mainWindow?.maximize();
      }
      mainWindow?.show();
    }
  });

  mainWindow.on('closed', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    mainWindow = null;
  });

  if (isSmokeTest) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        if (mainWindow) {
          void runSmokeTest(mainWindow);
        }
      }, 300);
    });
    mainWindow.webContents.once('did-fail-load', (_e, code, desc) => {
      console.error('SMOKE_TEST_LOAD_FAILED', code, desc);
      tradingDb?.close();
      app.exit(1);
    });
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

if (gotLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    marketService?.dispose();
    tradingDb?.close();
  });

  app.whenReady().then(async () => {
    const db = new TradingDatabase(resolveDbPath());
    await db.init();
    tradingDb = db;

    const mService = new MarketDataService(db);
    marketService = mService;

    registerAppIpcHandlers();
    registerDbIpc(db, () => mainWindow);
    registerMarketIpc(mService, () => mainWindow);
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
