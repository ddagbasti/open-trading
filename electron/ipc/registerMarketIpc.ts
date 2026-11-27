import { ipcMain, type BrowserWindow } from 'electron';
import type { MarketType, Timeframe } from '../../shared/types';
import type { MarketDataService } from '../services/marketData/marketDataService';

export function registerMarketIpc(
  marketService: MarketDataService,
  getMainWindow: () => BrowserWindow | null
): void {
  ipcMain.handle('market:get-cached-candles', (_e, symbol: string, timeframe: Timeframe) =>
    marketService.getCachedCandles(symbol, timeframe)
  );

  ipcMain.handle(
    'market:fetch-candles',
    (_e, symbol: string, timeframe: Timeframe, marketType?: MarketType) =>
      marketService.fetchCandles(symbol, timeframe, marketType)
  );

  ipcMain.handle('market:search-symbols', (_e, query: string) =>
    marketService.searchSymbols(query)
  );

  ipcMain.handle(
    'market:get-quotes',
    (_e, items: Array<{ symbol: string; marketType?: MarketType }>) =>
      marketService.getQuotes(items)
  );

  ipcMain.handle(
    'market:subscribe-live',
    (_e, symbol: string, timeframe: Timeframe, marketType?: MarketType) => {
      marketService.subscribeLive(symbol, timeframe, marketType, (update) => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('market:live-candle', update);
        }
      });
    }
  );

  ipcMain.handle('market:unsubscribe-live', () => {
    marketService.unsubscribeLive();
  });
}
