import { dialog, ipcMain, type BrowserWindow } from 'electron';
import type {
  BackupResult,
  Candle,
  DrawableToolId,
  DrawingRecord,
  DrawingTemplateRecord,
  IndicatorSettingRecord,
  MarketType,
  Timeframe,
} from '../../shared/types';
import type { TradingDatabase } from '../db/database';

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function registerDbIpc(
  db: TradingDatabase,
  getMainWindow: () => BrowserWindow | null
): void {
  // DB status & backup
  ipcMain.handle('db:get-status', () => db.getStatus());

  ipcMain.handle('db:export-backup', async (): Promise<BackupResult> => {
    try {
      const win = getMainWindow();
      const options = {
        title: 'Export TradingDD SQLite Backup',
        defaultPath: `tradingdd-backup-${getTodayDateString()}.db`,
        filters: [{ name: 'SQLite Database', extensions: ['db'] }],
      };
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);

      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true };
      }

      db.exportToFile(result.filePath);
      return { ok: true, filePath: result.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('db:import-backup', async (): Promise<BackupResult> => {
    try {
      const win = getMainWindow();
      const options = {
        title: 'Import TradingDD SQLite Backup',
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'SQLite Database', extensions: ['db'] }],
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }

      const filePath = result.filePaths[0];
      db.importFromFile(filePath);
      return { ok: true, filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Drawings
  ipcMain.handle('drawings:list-by-symbol', (_e, symbol: string) =>
    db.listDrawingsBySymbol(symbol)
  );
  ipcMain.handle('drawings:upsert', (_e, drawing: DrawingRecord) => db.upsertDrawing(drawing));
  ipcMain.handle(
    'drawings:bulk-replace-by-symbol',
    (_e, symbol: string, drawings: DrawingRecord[]) =>
      db.bulkReplaceDrawingsBySymbol(symbol, drawings)
  );
  ipcMain.handle('drawings:delete', (_e, id: string) => db.deleteDrawing(id));
  ipcMain.handle('drawings:delete-by-symbol', (_e, symbol: string) =>
    db.deleteDrawingsBySymbol(symbol)
  );

  // Drawing defaults
  ipcMain.handle('drawing-defaults:list', () => db.listDrawingDefaults());
  ipcMain.handle(
    'drawing-defaults:set',
    (_e, toolType: DrawableToolId, style: Record<string, unknown>) =>
      db.setDrawingDefault(toolType, style)
  );

  // Templates
  ipcMain.handle('templates:list', (_e, toolType?: DrawableToolId) =>
    db.listTemplates(toolType)
  );
  ipcMain.handle('templates:save', (_e, template: DrawingTemplateRecord) =>
    db.saveTemplate(template)
  );
  ipcMain.handle('templates:delete', (_e, id: string) => db.deleteTemplate(id));

  // Watchlist
  ipcMain.handle('watchlist:get-all', () => db.getWatchlist());
  ipcMain.handle('watchlist:create-group', (_e, name: string) => db.createWatchlistGroup(name));
  ipcMain.handle('watchlist:rename-group', (_e, id: string, name: string) =>
    db.renameWatchlistGroup(id, name)
  );
  ipcMain.handle('watchlist:delete-group', (_e, id: string) => db.deleteWatchlistGroup(id));
  ipcMain.handle(
    'watchlist:add-item',
    (
      _e,
      input: {
        groupId: string;
        symbol: string;
        displayName: string;
        marketType: MarketType;
      }
    ) => db.addWatchlistItem(input)
  );
  ipcMain.handle('watchlist:remove-item', (_e, id: string) => db.removeWatchlistItem(id));
  ipcMain.handle(
    'watchlist:reorder-items',
    (_e, updates: Array<{ id: string; groupId: string; sortOrder: number }>) =>
      db.reorderWatchlistItems(updates)
  );

  // Indicators
  ipcMain.handle('indicators:list', () => db.listIndicators());
  ipcMain.handle('indicators:upsert', (_e, indicator: IndicatorSettingRecord) =>
    db.upsertIndicator(indicator)
  );
  ipcMain.handle('indicators:delete', (_e, id: string) => db.deleteIndicator(id));

  // Candles cache
  ipcMain.handle('candles-cache:get', (_e, symbol: string, timeframe: Timeframe) =>
    db.getCachedCandles(symbol, timeframe)
  );
  ipcMain.handle(
    'candles-cache:upsert-many',
    (_e, symbol: string, timeframe: Timeframe, candles: Candle[]) =>
      db.upsertCachedCandles(symbol, timeframe, candles)
  );
  ipcMain.handle('candles-cache:clear', (_e, symbol?: string, timeframe?: Timeframe) =>
    db.clearCandlesCache(symbol, timeframe)
  );

  // App state
  ipcMain.handle('app-state:get-all', () => db.getAllAppState());
  ipcMain.handle('app-state:get', (_e, key: string) => db.getAppState(key));
  ipcMain.handle('app-state:set', (_e, key: string, value: unknown) =>
    db.setAppState(key, value)
  );
}
