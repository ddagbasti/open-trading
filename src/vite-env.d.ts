/// <reference types="vite/client" />
import type { TradingAPI } from '../shared/types';

declare global {
  interface Window {
    tradingAPI?: TradingAPI;
  }
}
