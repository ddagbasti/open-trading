# Open Trading (TradingDD)

A TradingView-inspired standalone desktop technical analysis application built with Electron, React, TypeScript, Lightweight Charts v5, and local SQLite persistence.

All drawings, templates, indicator configurations, watchlists, session state, and cached market candles are stored locally in `data/tradingdd.db` with zero external cloud dependency.

---

## Features

### Charting & Scales
- **Engine:** TradingView Lightweight Charts v5 with custom `ISeriesPrimitive` 2D Canvas overlays.
- **Chart Types:** Instant switching between **Candles** and **Line** charts.
- **Themes:** TradingView-style **Dark** (default) and **Light** palettes.
- **Price Scales & Loader:** Per-symbol persistent **Logarithmic (`Log`)** scale and **Auto** scale toggles, plus a soft translucent reload indicator during symbol/timeframe transitions.
- **Timeframes:** `15m`, `1h`, `2h`, `4h`, `1D`, `1W`, `1M`.
  - Intraday axes and crosshair tooltips display **TRT (`UTC+3`)** timestamps.
  - Higher timeframes normalize exchange calendar dates into canonical **Monday (`1W`)** and **1st-of-month (`1M`)** bars.

### Market Data & Offline Cache
- **Crypto:** Binance public REST + WebSocket live kline streaming (with automatic Yahoo `<BASE>-USD` fallback if Binance REST is unreachable).
- **Equities, BIST (`*.IS`), & Commodities (`GC=F`, `XAUUSD=X`):** Yahoo Finance historical & periodic live polling, with deterministic local `2h` / `4h` resampling from `1h` candles.
- **USD-Converted TRY Charts (`<SYMBOL>/USDTRY`):** View BIST instruments in USD (e.g., `THYAO.IS/USDTRY`, `XU100.IS/USDTRY`) using time-aligned `TRY=X` FX candles and quotes, with completely isolated per-symbol drawings.
- **Offline Cache-First Workflow:** Previously opened charts load immediately from local SQLite `candles_cache` and stay viewable and editable offline.

### 12 Drawing Tools
1. **Fixed Range Volume Profile (FRVP):** Configurable row size, 70% Value Area (`VAH` / `VAL`), `POC`, Up/Down volume contrast, `Extend POC / VA Right`, and `Developing POC`.
2. **Anchored Volume Profile (AVP):** Dynamic volume profile from an anchor bar through the latest candle, updating live as new ticks arrive.
3. **Trend Line:** `Extend Left` / `Extend Right` support.
4. **Horizontal Line:** Price axis badge + custom on-line `Label` (e.g., *Weekly Resistance*).
5. **Vertical Line:** Time axis pill marker.
6. **Parallel Channel:** Draggable parallel rails, `Extend Left` / `Extend Right`, `Middle Line`, and 4 handles allowing dual-rail channel height adjustment.
7. **Fibonacci Retracement:** Standard and extension levels (`0` to `2.618`), individually toggleable with custom colors.
8. **Rectangle:** Border and translucent fill controls for support/resistance zones and order blocks.
9. **Measure / Ruler:** Price delta, percentage move, bar count, and elapsed duration badge.
10. **Text / Note:** Persistent on-chart annotations with inline editor (`Enter`, `Save` button, or click-outside commit).
11. **Long Position (R:R):** Draggable Entry / Target / Stop-Loss with R:R ratio, `%` move, and `Account Size + Risk %` position sizing (`Qty` & estimated PnL).
12. **Short Position (R:R):** Short-side R:R, `Qty`, and PnL calculations.

### Drawing Workflow & Workspace
- **Custom SVG Drawing Icons:** TradingView-style vector tool icons in the Left Toolbar and Floating Favorites Bar.
- **OHLC Magnet Mode:** Snaps drawing anchors directly to candle Open/High/Low/Close prices.
- **Floating Favorites Toolbar:** Star any tool to pin it to a draggable floating bar whose position persists in SQLite.
- **Templates & Default Persistence:** Style changes automatically become the tool's default for new drawings; save/apply/delete named **Templates** from the Settings modal or right-click menu.
- **Shortcuts & Cloning:** `Ctrl+Z` (Undo), `Ctrl+Y` / `Ctrl+Shift+Z` (Redo), `Ctrl+C` / `Ctrl+V` (scale-aware cascading clone for all 12 tools preserving exact angle and height in both Linear and Log scales), `Esc` (Cancel / Deselect), `Delete` (Delete selected drawing).
- **Cross-Timeframe Volume Profiles:** `FRVP` and `AVP` automatically hide when their anchor falls older than the loaded candles of a timeframe (or when `FRVP` spans `< 1 bar`).
- **Right Sidebar:**
  - **Watchlist:** Grouped symbols (`BIST`, `Crypto`, `US`, `Commodities`), live/periodic `Last` & `Chg %`, symbol search, and drag-and-drop reordering across groups.
  - **Object Tree:** Layer list for active symbol drawings with one-click select, lock, hide, and delete controls.

### Indicators
- **Multi-EMA:** Pre-configured **EMA 20 / 50 / 80 / 200** (add, remove, or customize periods, colors, and line widths).
- **RSI:** Dedicated lower pane with **RSI (14)**, `70`/`30` reference bands, and **RSI-based MA** (`SMA` or `EMA`).
- **Volume:** Translucent overlay histogram on the main price pane.

### Session Restore & SQLite Backups
- **Full Session Restore:** Restores window size/position/maximized state, active symbol, timeframe, chart type, theme, per-symbol `Log` scale, `Auto` scale, Magnet state, and sidebar state.
- **One-Click Backup:** Export or import the full `.db` SQLite database directly from the Top Bar.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Shell** | Electron 35 |
| **Frontend** | React 19 + TypeScript + Vite |
| **Charting Engine** | TradingView Lightweight Charts v5 + Custom Canvas Primitives |
| **Local Database** | SQLite via `sql.js` (WASM) with atomic disk persistence |
| **Testing** | Vitest |

---

## Getting Started

### Prerequisites
- **Node.js 20+** and `npm`

### Install & Build
```bash
npm install
npm run build
```

### Fast Launch (No Rebuild Wait)
Once `dist/` is built, start the desktop app in ~1–2 seconds using:
```bash
npm start
```
On Windows, you can also double-click `TradingDD.bat` to launch directly from the compiled `dist/` bundle.

### Development Mode
Runs Vite HMR alongside the Electron main process:
```bash
npm run dev
```

---

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server and Electron in development mode |
| `npm run build` | Build production renderer (`dist/renderer`) and Electron (`dist/electron`) |
| `npm start` | Launch Electron directly from the compiled `dist/` output |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run the Vitest unit and integration test suite |

---

## Project Structure

```text
electron/
  db/                 # SQLite schema, migrations, seeding, atomic persistence
  ipc/                # Typed Electron IPC handlers (DB & market data)
  services/marketData/# Binance, Yahoo Finance, 2h/4h/1W/1M resampling, USDTRY conversion
  main.ts             # BrowserWindow lifecycle, session bounds restore, smoke test
  preload.ts          # Context-isolated window.tradingAPI bridge
  windowState.ts      # Display-aware window bounds validation & capture
shared/               # Shared TypeScript types and symbol utilities
src/
  components/         # TopBar, LeftToolbar, ChartArea, RightSidebar, Modals, SVG icons
  engine/             # Drawing primitives, hit-testing, coords, Volume Profile, indicators
  styles/             # Dark/Light theme CSS tokens and layout styles
tests/                # Vitest test suite
TradingDD.bat         # Windows quick launcher
```

---

## Local Persistence & Backups

Runtime user data is stored locally in `data/tradingdd.db` (excluded from Git via `.gitignore`). Use the **Backup** button in the top toolbar to export a `.db` snapshot or restore from an existing backup file.
