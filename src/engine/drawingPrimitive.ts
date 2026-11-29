import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Candle, DrawingPaneId, DrawingRecord, ThemeMode, Timeframe } from '../../shared/types';
import {
  countBarsBetween,
  createChartCoordConverter,
  inferBarIntervalSeconds,
  interpolateLogicalToX,
  isDrawingVisibleInTimeframe,
  timeToLogical,
  type ChartCoordConverter,
} from './drawingCoords';
import { formatVerticalLineAxisTime } from './timeFormat';
import {
  clipLineToViewport,
  getDrawingHandles,
  getParallelChannelGeometry,
} from './drawingHitTest';
import {
  computeFibLevels,
  computePositionMetrics,
  formatDrawingPrice,
  formatDuration,
  formatPaneValue,
  type FibLevelConfig,
  type LineStyleType,
} from './drawingTypes';
import {
  calculateVolumeProfile,
  selectRangeCandles,
  type VolumeProfileResult,
} from './volumeProfile';

export interface DrawingOverlayState {
  paneId: DrawingPaneId;
  verticalHandlePane?: DrawingPaneId | null;
  drawings: DrawingRecord[];
  draftDrawing: DrawingRecord | null;
  selectedId: string | null;
  hoveredId: string | null;
  hoveredHandle: number | null;
  magnetPoint: { x: number; y: number } | null;
  candles: Candle[];
  timeframe: Timeframe;
  hideAll: boolean;
  lockAll: boolean;
  theme: ThemeMode;
  isUsd: boolean;
}

function hexToRgba(color: string, opacity: number): string {
  const alpha = Math.max(0, Math.min(1, opacity));
  const trimmed = color.trim();
  if (trimmed.startsWith('rgba(') || trimmed.startsWith('rgb(')) {
    const nums = trimmed.match(/[\d.]+/g);
    if (nums && nums.length >= 3) {
      return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${alpha})`;
    }
  }
  let hex = trimmed.replace('#', '');
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(41, 98, 255, ${alpha})`;
}

function applyStrokeStyle(
  ctx: CanvasRenderingContext2D,
  color: string,
  lineWidth: number,
  lineStyle: LineStyleType | string
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.5, lineWidth);
  if (lineStyle === 'dashed') {
    ctx.setLineDash([6, 4]);
  } else if (lineStyle === 'dotted') {
    ctx.setLineDash([2, 3]);
  } else {
    ctx.setLineDash([]);
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '0';
  if (qty >= 1000) return qty.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (qty >= 1) return qty.toFixed(2);
  return qty.toFixed(4);
}

class SimpleAxisView implements ISeriesPrimitiveAxisView {
  constructor(
    private readonly _coord: number,
    private readonly _text: string,
    private readonly _backColor: string,
    private readonly _textColor = '#ffffff'
  ) {}

  coordinate(): number {
    return this._coord;
  }
  text(): string {
    return this._text;
  }
  textColor(): string {
    return this._textColor;
  }
  backColor(): string {
    return this._backColor;
  }
  visible(): boolean {
    return true;
  }
  tickVisible(): boolean {
    return true;
  }
}

class DrawingsPaneRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly _primitive: DrawingOverlayPrimitive) {}

  draw(target: CanvasRenderingTarget2D): void {
    const chart = this._primitive.chart;
    const series = this._primitive.series;
    const state = this._primitive.state;
    if (!chart || !series || !state) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width <= 0 || height <= 0) return;

      const coords = createChartCoordConverter(
        chart,
        series,
        state.candles,
        state.timeframe,
        width,
        height
      );

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      if (!state.hideAll) {
        const ordered = [...state.drawings]
          .filter((d) => d.visible)
          .sort((a, b) => a.zIndex - b.zIndex || a.createdAt - b.createdAt);

        for (const drawing of ordered) {
          this.drawSingleDrawing(ctx, drawing, coords, state, false);
        }
      }

      if (state.draftDrawing) {
        this.drawSingleDrawing(ctx, state.draftDrawing, coords, state, true);
      }

      if (state.magnetPoint) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(state.magnetPoint.x, state.magnetPoint.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(41, 98, 255, 0.22)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(state.magnetPoint.x, state.magnetPoint.y, 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#2962ff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    });
  }

  private drawSingleDrawing(
    ctx: CanvasRenderingContext2D,
    drawing: DrawingRecord,
    coords: ChartCoordConverter,
    state: DrawingOverlayState,
    isDraft: boolean
  ): void {
    if (
      !isDraft &&
      !isDrawingVisibleInTimeframe(drawing, state.candles, coords.barIntervalSec, state.timeframe)
    ) {
      return;
    }
    const pts = drawing.points;
    const isSelected = drawing.id === state.selectedId;
    const isHovered = drawing.id === state.hoveredId;

    ctx.save();
    switch (drawing.toolType) {
      case 'trend_line': {
        if (pts.length < 2) break;
        const x0 = coords.timeToX(pts[0].time);
        const y0 = coords.priceToY(pts[0].price);
        const x1 = coords.timeToX(pts[1].time);
        const y1 = coords.priceToY(pts[1].price);
        if (x0 === null || y0 === null || x1 === null || y1 === null) break;

        const color = String(drawing.style.color ?? '#2962ff');
        const lw = Number(drawing.style.lineWidth ?? 2);
        const ls = String(drawing.style.lineStyle ?? 'solid');
        const clipped = clipLineToViewport(
          x0,
          y0,
          x1,
          y1,
          drawing.style.extendLeft === true,
          drawing.style.extendRight === true,
          coords.width,
          coords.height
        );
        applyStrokeStyle(ctx, color, lw, ls);
        ctx.beginPath();
        ctx.moveTo(clipped.x1, clipped.y1);
        ctx.lineTo(clipped.x2, clipped.y2);
        ctx.stroke();
        break;
      }

      case 'horizontal_line': {
        if (pts.length < 1) break;
        const y0 = coords.priceToY(pts[0].price);
        if (y0 === null) break;

        const color = String(drawing.style.color ?? '#2962ff');
        const lw = Number(drawing.style.lineWidth ?? 1.5);
        const ls = String(drawing.style.lineStyle ?? 'solid');
        const label = String(drawing.style.label ?? '').trim();

        applyStrokeStyle(ctx, color, lw, ls);
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.lineTo(coords.width, y0);
        ctx.stroke();

        if (label) {
          ctx.setLineDash([]);
          ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
          const textW = ctx.measureText(label).width;
          const padX = 7;
          const boxH = 18;
          const boxW = textW + padX * 2;
          const boxX = 14;
          const boxY = Math.max(4, y0 - boxH - 4);
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 3);
          ctx.fillStyle = hexToRgba(color, 0.9);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, boxX + padX, boxY + boxH / 2);
        }
        break;
      }

      case 'vertical_line': {
        if (pts.length < 1) break;
        const x0 = coords.timeToX(pts[0].time);
        if (x0 === null) break;

        const color = String(drawing.style.color ?? '#2962ff');
        const lw = Number(drawing.style.lineWidth ?? 1.5);
        const ls = String(drawing.style.lineStyle ?? 'dashed');
        applyStrokeStyle(ctx, color, lw, ls);
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0, coords.height);
        ctx.stroke();
        break;
      }

      case 'parallel_channel': {
        if (pts.length < 2) break;
        if (pts.length === 2) {
          const x0 = coords.timeToX(pts[0].time);
          const y0 = coords.priceToY(pts[0].price);
          const x1 = coords.timeToX(pts[1].time);
          const y1 = coords.priceToY(pts[1].price);
          if (x0 !== null && y0 !== null && x1 !== null && y1 !== null) {
            applyStrokeStyle(
              ctx,
              String(drawing.style.color ?? '#2962ff'),
              Number(drawing.style.lineWidth ?? 1.5),
              String(drawing.style.lineStyle ?? 'solid')
            );
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
          }
          break;
        }

        const geom = getParallelChannelGeometry(pts[0], pts[1], pts[2], coords);
        if (!geom) break;

        const color = String(drawing.style.color ?? '#2962ff');
        const lw = Number(drawing.style.lineWidth ?? 1.5);
        const ls = String(drawing.style.lineStyle ?? 'solid');
        const fillColor = String(drawing.style.fillColor ?? color);
        const fillOpacity = Number(drawing.style.fillOpacity ?? 0.14);
        const extendLeft = drawing.style.extendLeft === true;
        const extendRight = drawing.style.extendRight === true;
        const showMiddleLine = drawing.style.showMiddleLine !== false;

        const rail1 = clipLineToViewport(
          geom.s0.x,
          geom.s0.y,
          geom.s1.x,
          geom.s1.y,
          extendLeft,
          extendRight,
          coords.width,
          coords.height
        );
        const rail2 = clipLineToViewport(
          geom.o0.x,
          geom.o0.y,
          geom.o1.x,
          geom.o1.y,
          extendLeft,
          extendRight,
          coords.width,
          coords.height
        );

        ctx.beginPath();
        ctx.moveTo(rail1.x1, rail1.y1);
        ctx.lineTo(rail1.x2, rail1.y2);
        ctx.lineTo(rail2.x2, rail2.y2);
        ctx.lineTo(rail2.x1, rail2.y1);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(fillColor, fillOpacity);
        ctx.fill();

        applyStrokeStyle(ctx, color, lw, ls);
        ctx.beginPath();
        ctx.moveTo(rail1.x1, rail1.y1);
        ctx.lineTo(rail1.x2, rail1.y2);
        ctx.moveTo(rail2.x1, rail2.y1);
        ctx.lineTo(rail2.x2, rail2.y2);
        ctx.stroke();

        if (showMiddleLine) {
          const midRail = clipLineToViewport(
            geom.m0.x,
            geom.m0.y,
            geom.m1.x,
            geom.m1.y,
            extendLeft,
            extendRight,
            coords.width,
            coords.height
          );
          applyStrokeStyle(ctx, color, Math.max(1, lw * 0.8), 'dashed');
          ctx.beginPath();
          ctx.moveTo(midRail.x1, midRail.y1);
          ctx.lineTo(midRail.x2, midRail.y2);
          ctx.stroke();
        }
        break;
      }

      case 'fib_retracement': {
        if (pts.length < 2) break;
        const x0 = coords.timeToX(pts[0].time);
        const y0 = coords.priceToY(pts[0].price);
        const x1 = coords.timeToX(pts[1].time);
        const y1 = coords.priceToY(pts[1].price);
        if (x0 === null || y0 === null || x1 === null || y1 === null) break;

        const lw = Number(drawing.style.lineWidth ?? 1);
        const extendRight = drawing.style.extendRight === true;
        const showLabels = drawing.style.showLabels !== false;
        const fillOpacity = Number(drawing.style.fillOpacity ?? 0.1);
        const levelsCfg = Array.isArray(drawing.style.levels)
          ? (drawing.style.levels as FibLevelConfig[])
          : [];

        const leftX = Math.min(x0, x1);
        const rightX = extendRight ? coords.width : Math.max(x0, x1);

        // Diagonal anchor line
        applyStrokeStyle(ctx, '#787b86', 1, 'dashed');
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        const enabledLevels = computeFibLevels(pts[0], pts[1], levelsCfg)
          .filter((lvl) => lvl.enabled)
          .map((lvl) => ({ ...lvl, y: coords.priceToY(lvl.price) }))
          .filter((lvl): lvl is typeof lvl & { y: number } => lvl.y !== null)
          .sort((a, b) => a.y - b.y);

        // Translucent bands between adjacent enabled levels
        for (let i = 0; i < enabledLevels.length - 1; i++) {
          const topLvl = enabledLevels[i];
          const botLvl = enabledLevels[i + 1];
          const bandH = botLvl.y - topLvl.y;
          if (bandH > 0 && rightX > leftX) {
            ctx.fillStyle = hexToRgba(botLvl.color, fillOpacity);
            ctx.fillRect(leftX, topLvl.y, rightX - leftX, bandH);
          }
        }

        // Level lines and labels
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textBaseline = 'bottom';
        for (const lvl of enabledLevels) {
          applyStrokeStyle(ctx, lvl.color, lw, 'solid');
          ctx.beginPath();
          ctx.moveTo(leftX, lvl.y);
          ctx.lineTo(rightX, lvl.y);
          ctx.stroke();

          if (showLabels) {
            ctx.fillStyle = lvl.color;
            const text = `${lvl.level} (${formatPaneValue(lvl.price, state.paneId, state.isUsd)})`;
            const labelX = Math.max(4, leftX + 4);
            ctx.fillText(text, labelX, lvl.y - 2);
          }
        }
        break;
      }

      case 'rectangle': {
        if (pts.length < 2) break;
        const x0 = coords.timeToX(pts[0].time);
        const y0 = coords.priceToY(pts[0].price);
        const x1 = coords.timeToX(pts[1].time);
        const y1 = coords.priceToY(pts[1].price);
        if (x0 === null || y0 === null || x1 === null || y1 === null) break;

        const color = String(drawing.style.color ?? '#2962ff');
        const lw = Number(drawing.style.lineWidth ?? 1.5);
        const ls = String(drawing.style.lineStyle ?? 'solid');
        const fillColor = String(drawing.style.fillColor ?? color);
        const fillOpacity = Number(drawing.style.fillOpacity ?? 0.18);
        const extendLeft = drawing.style.extendLeft === true;
        const extendRight = drawing.style.extendRight === true;

        const left = extendLeft ? 0 : Math.min(x0, x1);
        const right = extendRight ? coords.width : Math.max(x0, x1);
        const top = Math.min(y0, y1);
        const bottom = Math.max(y0, y1);
        const w = right - left;
        const h = bottom - top;

        ctx.fillStyle = hexToRgba(fillColor, fillOpacity);
        ctx.fillRect(left, top, w, h);

        applyStrokeStyle(ctx, color, lw, ls);
        ctx.strokeRect(left, top, w, h);
        break;
      }

      case 'measure': {
        if (pts.length < 2) break;
        const x0 = coords.timeToX(pts[0].time);
        const y0 = coords.priceToY(pts[0].price);
        const x1 = coords.timeToX(pts[1].time);
        const y1 = coords.priceToY(pts[1].price);
        if (x0 === null || y0 === null || x1 === null || y1 === null) break;

        const isUp = pts[1].price >= pts[0].price;
        const accent = isUp
          ? String(drawing.style.upColor ?? '#2962ff')
          : String(drawing.style.downColor ?? '#f23645');
        const fillOpacity = Number(drawing.style.fillOpacity ?? 0.16);

        const left = Math.min(x0, x1);
        const right = Math.max(x0, x1);
        const top = Math.min(y0, y1);
        const bottom = Math.max(y0, y1);
        const w = right - left;
        const h = bottom - top;

        ctx.fillStyle = hexToRgba(accent, fillOpacity);
        ctx.fillRect(left, top, w, h);
        applyStrokeStyle(ctx, accent, 1, 'solid');
        ctx.strokeRect(left, top, w, h);

        // Cross arrows
        const midX = (left + right) / 2;
        const midY = (top + bottom) / 2;
        ctx.beginPath();
        ctx.moveTo(left, midY);
        ctx.lineTo(right, midY);
        ctx.moveTo(midX, top);
        ctx.lineTo(midX, bottom);
        ctx.stroke();

        // Metrics pill
        const diff = pts[1].price - pts[0].price;
        const pct = pts[0].price !== 0 ? (diff / pts[0].price) * 100 : 0;
        const bars = countBarsBetween(
          pts[0].time,
          pts[1].time,
          state.candles,
          coords.barIntervalSec
        );
        const dur = formatDuration(Math.abs(pts[1].time - pts[0].time));
        const sign = diff >= 0 ? '+' : '-';
        const line1 = `${sign}${formatPaneValue(Math.abs(diff), state.paneId, state.isUsd)} (${diff >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
        const line2 = `${bars} bars, ${dur}`;

        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, sans-serif';
        const w2 = ctx.measureText(line2).width;
        const badgeW = Math.max(w1, w2) + 18;
        const badgeH = 38;
        const badgeX = Math.max(4, Math.min(coords.width - badgeW - 4, midX - badgeW / 2));
        const badgeY =
          isUp
            ? Math.max(4, top - badgeH - 6)
            : Math.min(coords.height - badgeH - 4, bottom + 6);

        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 4);
        ctx.fillStyle = accent;
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(line1, badgeX + badgeW / 2, badgeY + 12);
        ctx.font = '500 11px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(line2, badgeX + badgeW / 2, badgeY + 27);
        ctx.textAlign = 'left';
        break;
      }

      case 'text': {
        if (pts.length < 1) break;
        const x0 = coords.timeToX(pts[0].time);
        const y0 = coords.priceToY(pts[0].price);
        if (x0 === null || y0 === null) break;

        const text = String(drawing.style.text ?? 'Note');
        const lines = text.split('\n');
        const fontSize = Math.max(10, Number(drawing.style.fontSize ?? 13));
        const bold = drawing.style.bold === true;
        const color = String(drawing.style.color ?? (state.theme === 'light' ? '#131722' : '#d1d4dc'));
        const bgColor = String(
          drawing.style.backgroundColor ??
            (state.theme === 'light' ? 'rgba(248, 249, 253, 0.92)' : 'rgba(30, 34, 45, 0.88)')
        );
        const borderColor = String(
          drawing.style.borderColor ?? (state.theme === 'light' ? '#c9cdd8' : '#363a45')
        );

        ctx.font = `${bold ? '600 ' : ''}${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
        let maxW = 28;
        for (const l of lines) {
          maxW = Math.max(maxW, ctx.measureText(l).width);
        }
        const lineH = fontSize * 1.35;
        const boxW = maxW + 16;
        const boxH = lines.length * lineH + 10;

        drawRoundedRect(ctx, x0, y0, boxW, boxH, 4);
        ctx.fillStyle = bgColor;
        ctx.fill();
        ctx.setLineDash([]);
        ctx.strokeStyle = isSelected ? '#2962ff' : borderColor;
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        lines.forEach((line, idx) => {
          ctx.fillText(line, x0 + 8, y0 + 5 + idx * lineH);
        });
        break;
      }

      case 'long_position':
      case 'short_position': {
        if (pts.length < 3) break;
        const isLong = drawing.toolType === 'long_position';
        const xEntry = coords.timeToX(pts[0].time);
        const yEntry = coords.priceToY(pts[0].price);
        const xEnd = coords.timeToX(pts[1].time);
        const yTarget = coords.priceToY(pts[1].price);
        const yStop = coords.priceToY(pts[2].price);
        if (
          xEntry === null ||
          yEntry === null ||
          xEnd === null ||
          yTarget === null ||
          yStop === null
        ) {
          break;
        }

        const left = Math.min(xEntry, xEnd);
        const right = Math.max(xEntry, xEnd, left + 24);
        const w = right - left;

        const profitColor = String(drawing.style.profitColor ?? '#089981');
        const stopColor = String(drawing.style.stopColor ?? '#f23645');
        const lineColor = String(drawing.style.lineColor ?? '#787b86');
        const fillOpacity = Number(drawing.style.fillOpacity ?? 0.22);

        // Profit zone
        const pTop = Math.min(yEntry, yTarget);
        const pH = Math.abs(yTarget - yEntry);
        ctx.fillStyle = hexToRgba(profitColor, fillOpacity);
        ctx.fillRect(left, pTop, w, pH);

        // Stop zone
        const sTop = Math.min(yEntry, yStop);
        const sH = Math.abs(yStop - yEntry);
        ctx.fillStyle = hexToRgba(stopColor, fillOpacity);
        ctx.fillRect(left, sTop, w, sH);

        // Borders
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = profitColor;
        ctx.beginPath();
        ctx.moveTo(left, yTarget);
        ctx.lineTo(right, yTarget);
        ctx.stroke();

        ctx.strokeStyle = stopColor;
        ctx.beginPath();
        ctx.moveTo(left, yStop);
        ctx.lineTo(right, yStop);
        ctx.stroke();

        ctx.strokeStyle = lineColor;
        ctx.beginPath();
        ctx.moveTo(left, yEntry);
        ctx.lineTo(right, yEntry);
        ctx.stroke();

        // Metrics badges
        const accountSize = Number(drawing.style.accountSize ?? 10000);
        const riskPercent = Number(drawing.style.riskPercent ?? 1);
        const m = computePositionMetrics(
          isLong ? 'long' : 'short',
          pts[0].price,
          pts[1].price,
          pts[2].price,
          accountSize,
          riskPercent
        );

        const midX = (left + right) / 2;
        const targetText = `Target: ${formatPaneValue(m.target, state.paneId, state.isUsd)} (+${m.rewardPercentMove.toFixed(2)}%) · +$${m.estimatedProfit.toFixed(2)}`;
        const entryText = `R:R ${m.rrRatio.toFixed(2)} · Qty: ${formatQty(m.qty)} · Risk ${riskPercent}% ($${m.riskAmount.toFixed(0)})`;
        const stopText = `Stop: ${formatPaneValue(m.stop, state.paneId, state.isUsd)} (-${m.riskPercentMove.toFixed(2)}%) · -$${m.estimatedLoss.toFixed(2)}`;

        this.drawPositionBadge(ctx, targetText, midX, isLong ? yTarget - 22 : yTarget + 4, profitColor, coords.width);
        this.drawPositionBadge(ctx, entryText, midX, yEntry - 10, '#363a45', coords.width);
        this.drawPositionBadge(ctx, stopText, midX, isLong ? yStop + 4 : yStop - 22, stopColor, coords.width);
        break;
      }

      case 'frvp':
      case 'avp': {
        const isFrvp = drawing.toolType === 'frvp';
        if ((isFrvp && pts.length < 2) || (!isFrvp && pts.length < 1)) break;

        const profile = this._primitive.getVolumeProfile(drawing, state.candles);
        const x0 = coords.timeToX(pts[0].time);
        const x1 = isFrvp
          ? coords.timeToX(pts[1].time)
          : profile
            ? coords.timeToX(profile.endTime)
            : coords.width;
        if (x0 === null || x1 === null) break;

        const xLeft = Math.min(x0, x1);
        const xRight = Math.max(x0, x1);

        if (!profile) {
          applyStrokeStyle(ctx, '#2962ff', 1, 'dashed');
          ctx.beginPath();
          ctx.moveTo(x0, 0);
          ctx.lineTo(x0, coords.height);
          if (isFrvp) {
            ctx.moveTo(x1, 0);
            ctx.lineTo(x1, coords.height);
          }
          ctx.stroke();
          break;
        }

        const rawTop = coords.priceToY(profile.maxPrice);
        const rawBot = coords.priceToY(profile.minPrice);
        if (rawTop === null || rawBot === null) break;
        const yTop = Math.min(rawTop, rawBot);
        const yBot = Math.max(rawTop, rawBot);
        const boxH = Math.max(4, yBot - yTop);

        const showRangeBox = drawing.style.showRangeBox !== false;
        if (isFrvp && showRangeBox) {
          ctx.fillStyle =
            state.theme === 'light'
              ? 'rgba(41, 98, 255, 0.04)'
              : 'rgba(41, 98, 255, 0.05)';
          ctx.fillRect(xLeft, yTop, Math.max(1, xRight - xLeft), boxH);
          applyStrokeStyle(
            ctx,
            isSelected || isHovered ? 'rgba(41, 98, 255, 0.7)' : 'rgba(120, 123, 134, 0.45)',
            1,
            'dashed'
          );
          ctx.strokeRect(xLeft, yTop, Math.max(1, xRight - xLeft), boxH);
        } else if (!isFrvp) {
          // AVP vertical anchor line + badge
          applyStrokeStyle(
            ctx,
            isSelected || isHovered ? '#2962ff' : 'rgba(41, 98, 255, 0.75)',
            1.5,
            'dashed'
          );
          ctx.beginPath();
          ctx.moveTo(x0, yTop);
          ctx.lineTo(x0, yBot);
          ctx.stroke();

          ctx.setLineDash([]);
          drawRoundedRect(ctx, x0 - 15, Math.max(2, yTop - 18), 30, 15, 3);
          ctx.fillStyle = '#2962ff';
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('AVP', x0, Math.max(2, yTop - 18) + 7.5);
          ctx.textAlign = 'left';
        }

        // Histogram bars
        const rangeW = Math.max(40, xRight - xLeft);
        const widthPct = Math.max(10, Math.min(100, Number(drawing.style.widthPercent ?? 30)));
        const histMaxW = Math.max(24, Math.min(rangeW * (widthPct / 100), coords.width * 0.45));
        const placement = drawing.style.placement === 'right' ? 'right' : 'left';
        const upColor = String(drawing.style.upColor ?? '#2962ff');
        const downColor = String(drawing.style.downColor ?? '#f5c542');
        const vaOpacity = Number(drawing.style.vaOpacity ?? 0.72);
        const nonVaOpacity = Number(drawing.style.nonVaOpacity ?? 0.24);

        if (profile.maxRowVolume > 0) {
          for (const row of profile.rows) {
            if (row.totalVolume <= 0) continue;
            const ryTop = coords.priceToY(row.priceHigh);
            const ryBot = coords.priceToY(row.priceLow);
            if (ryTop === null || ryBot === null) continue;
            const barTop = Math.min(ryTop, ryBot);
            const barH = Math.max(1, Math.abs(ryBot - ryTop) - 1);
            const totalW = (row.totalVolume / profile.maxRowVolume) * histMaxW;
            const upW = totalW * (row.upVolume / row.totalVolume);
            const downW = totalW - upW;
            const alpha = row.inValueArea ? vaOpacity : nonVaOpacity;

            if (placement === 'right') {
              if (downW > 0.2) {
                ctx.fillStyle = hexToRgba(downColor, alpha);
                ctx.fillRect(xRight - downW, barTop, downW, barH);
              }
              if (upW > 0.2) {
                ctx.fillStyle = hexToRgba(upColor, alpha);
                ctx.fillRect(xRight - totalW, barTop, upW, barH);
              }
            } else {
              if (upW > 0.2) {
                ctx.fillStyle = hexToRgba(upColor, alpha);
                ctx.fillRect(xLeft, barTop, upW, barH);
              }
              if (downW > 0.2) {
                ctx.fillStyle = hexToRgba(downColor, alpha);
                ctx.fillRect(xLeft + upW, barTop, downW, barH);
              }
            }
          }
        }

        // Value Area lines (VAH / VAL)
        const showVaLines = drawing.style.showValueAreaLines !== false;
        const extendVaRight = drawing.style.extendVaRight === true;
        const vaRightX = extendVaRight ? coords.width : xRight;
        if (showVaLines) {
          const vahColor = String(drawing.style.vahColor ?? '#2962ff');
          const valColor = String(drawing.style.valColor ?? '#2962ff');
          const yVah = coords.priceToY(profile.vahPrice);
          const yVal = coords.priceToY(profile.valPrice);

          if (yVah !== null) {
            applyStrokeStyle(ctx, vahColor, 1, 'dashed');
            ctx.beginPath();
            ctx.moveTo(xLeft, yVah);
            ctx.lineTo(vaRightX, yVah);
            ctx.stroke();
            if (isSelected || isHovered) {
              ctx.fillStyle = vahColor;
              ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.textBaseline = 'bottom';
              ctx.fillText('VAH', Math.max(xLeft + 4, vaRightX - 28), yVah - 2);
            }
          }
          if (yVal !== null) {
            applyStrokeStyle(ctx, valColor, 1, 'dashed');
            ctx.beginPath();
            ctx.moveTo(xLeft, yVal);
            ctx.lineTo(vaRightX, yVal);
            ctx.stroke();
            if (isSelected || isHovered) {
              ctx.fillStyle = valColor;
              ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.textBaseline = 'top';
              ctx.fillText('VAL', Math.max(xLeft + 4, vaRightX - 26), yVal + 2);
            }
          }
        }

        // POC line
        const showPoc = drawing.style.showPoc !== false;
        const extendPocRight = drawing.style.extendPocRight === true;
        const pocRightX = extendPocRight ? coords.width : xRight;
        if (showPoc) {
          const pocColor = String(drawing.style.pocColor ?? '#f23645');
          const pocWidth = Number(drawing.style.pocWidth ?? 2);
          const yPoc = coords.priceToY(profile.pocPrice);
          if (yPoc !== null) {
            applyStrokeStyle(ctx, pocColor, pocWidth, 'solid');
            ctx.beginPath();
            ctx.moveTo(xLeft, yPoc);
            ctx.lineTo(pocRightX, yPoc);
            ctx.stroke();
            if (isSelected || isHovered) {
              ctx.fillStyle = pocColor;
              ctx.font = '700 10px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.textBaseline = 'bottom';
              ctx.fillText('POC', Math.max(xLeft + 4, pocRightX - 28), yPoc - 3);
            }
          }
        }

        // Developing POC step-line
        if (drawing.style.showDevelopingPoc === true && profile.developingPoc.length > 1) {
          const devColor = String(drawing.style.developingPocColor ?? '#ff9800');
          applyStrokeStyle(ctx, devColor, 1.5, 'solid');
          ctx.beginPath();
          let started = false;
          let prevY = 0;
          for (const pt of profile.developingPoc) {
            const px = coords.timeToX(pt.time);
            const py = coords.priceToY(pt.price);
            if (px === null || py === null) continue;
            if (!started) {
              ctx.moveTo(px, py);
              started = true;
            } else {
              ctx.lineTo(px, prevY);
              ctx.lineTo(px, py);
            }
            prevY = py;
          }
          if (started) {
            ctx.stroke();
          }
        }
        break;
      }
    }

    // Draw control handles when selected, hovered, or drafting
    const showVerticalHandle =
      drawing.toolType !== 'vertical_line' ||
      isHovered ||
      isDraft ||
      (isSelected &&
        (state.verticalHandlePane
          ? state.paneId === state.verticalHandlePane
          : state.paneId === 'main'));
    if ((isSelected || isHovered || isDraft) && showVerticalHandle) {
      const handles = getDrawingHandles(drawing, coords);
      const isLocked = drawing.locked || state.lockAll;
      ctx.setLineDash([]);
      for (const h of handles) {
        const activeHandle = isSelected && state.hoveredHandle === h.index;
        const radius = activeHandle ? 5.5 : 4.5;
        ctx.beginPath();
        ctx.arc(h.x, h.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = state.theme === 'light' ? '#ffffff' : '#131722';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isLocked ? '#787b86' : '#2962ff';
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawPositionBadge(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerX: number,
    y: number,
    bgColor: string,
    viewportWidth: number
  ): void {
    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
    const tw = ctx.measureText(text).width;
    const bw = tw + 12;
    const bh = 18;
    const bx = Math.max(4, Math.min(viewportWidth - bw - 4, centerX - bw / 2));

    drawRoundedRect(ctx, bx, y, bw, bh, 3);
    ctx.fillStyle = hexToRgba(bgColor, 0.92);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 6, y + bh / 2);
  }
}

class DrawingsPaneView implements IPrimitivePaneView {
  private readonly _renderer: DrawingsPaneRenderer;

  constructor(primitive: DrawingOverlayPrimitive) {
    this._renderer = new DrawingsPaneRenderer(primitive);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this._renderer;
  }
}

export class DrawingOverlayPrimitive implements ISeriesPrimitive<Time> {
  chart: IChartApi | null = null;
  series: ISeriesApi<SeriesType> | null = null;
  state: DrawingOverlayState | null = null;

  private _requestUpdate: (() => void) | null = null;
  private readonly _paneView: DrawingsPaneView;
  private _priceAxisViews: readonly ISeriesPrimitiveAxisView[] = [];
  private _timeAxisViews: readonly ISeriesPrimitiveAxisView[] = [];
  private readonly _vpCache = new Map<string, { key: string; result: VolumeProfileResult | null }>();

  constructor() {
    this._paneView = new DrawingsPaneView(this);
  }

  getVolumeProfile(drawing: DrawingRecord, candles: Candle[]): VolumeProfileResult | null {
    const isFrvp = drawing.toolType === 'frvp';
    if ((isFrvp && drawing.points.length < 2) || (!isFrvp && drawing.points.length < 1)) {
      return null;
    }

    const t0 = drawing.points[0].time;
    const t1 = isFrvp ? drawing.points[1].time : undefined;
    const rowSize = Number(drawing.style.rowSize ?? 24);
    const vaPct = Number(drawing.style.valueAreaPercent ?? 70);
    const devPoc = drawing.style.showDevelopingPoc === true;
    const lastCandle = candles[candles.length - 1];

    const key = `${t0}|${t1 ?? 'live'}|${rowSize}|${vaPct}|${devPoc}|${candles.length}|${
      lastCandle?.time ?? 0
    }|${lastCandle?.high ?? 0}|${lastCandle?.low ?? 0}|${lastCandle?.close ?? 0}|${
      lastCandle?.volume ?? 0
    }`;

    const cached = this._vpCache.get(drawing.id);
    if (cached && cached.key === key) {
      return cached.result;
    }

    const rangeCandles = selectRangeCandles(candles, t0, t1);
    const result = calculateVolumeProfile(rangeCandles, {
      rowSize,
      valueAreaPercent: vaPct,
      computeDevelopingPoc: devPoc,
    });
    this._vpCache.set(drawing.id, { key, result });
    return result;
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series;
    this._requestUpdate = param.requestUpdate;
    this.updateAllViews();
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this._requestUpdate = null;
  }

  setState(next: DrawingOverlayState): void {
    this.state = next;
    this.updateAllViews();
    this._requestUpdate?.();
  }

  updateAllViews(): void {
    const state = this.state;
    const chart = this.chart;
    const series = this.series;

    if (!state || !chart || !series || state.hideAll) {
      if (this._priceAxisViews.length > 0) this._priceAxisViews = [];
      if (this._timeAxisViews.length > 0) this._timeAxisViews = [];
      return;
    }

    const nextPriceViews: ISeriesPrimitiveAxisView[] = [];
    const nextTimeViews: ISeriesPrimitiveAxisView[] = [];

    const candidates = state.draftDrawing
      ? [...state.drawings, state.draftDrawing]
      : state.drawings;

    const barIntervalSec = inferBarIntervalSeconds(state.candles, state.timeframe);
    const timeScale = chart.timeScale();

    for (const d of candidates) {
      if (!d.visible) continue;
      if (
        d !== state.draftDrawing &&
        !isDrawingVisibleInTimeframe(d, state.candles, barIntervalSec, state.timeframe)
      ) {
        continue;
      }

      if (d.toolType === 'horizontal_line' && d.points.length >= 1) {
        const y = series.priceToCoordinate(d.points[0].price);
        if (y !== null && Number.isFinite(y)) {
          nextPriceViews.push(
            new SimpleAxisView(
              Number(y),
              formatPaneValue(d.points[0].price, state.paneId, state.isUsd),
              String(d.style.color ?? '#2962ff')
            )
          );
        }
      }

      if (
        (d.toolType === 'long_position' || d.toolType === 'short_position') &&
        d.points.length >= 3 &&
        (d.id === state.selectedId || d === state.draftDrawing)
      ) {
        const yEntry = series.priceToCoordinate(d.points[0].price);
        const yTarget = series.priceToCoordinate(d.points[1].price);
        const yStop = series.priceToCoordinate(d.points[2].price);
        if (yTarget !== null && Number.isFinite(yTarget)) {
          nextPriceViews.push(
            new SimpleAxisView(
              Number(yTarget),
              formatPaneValue(d.points[1].price, state.paneId, state.isUsd),
              String(d.style.profitColor ?? '#089981')
            )
          );
        }
        if (yEntry !== null && Number.isFinite(yEntry)) {
          nextPriceViews.push(
            new SimpleAxisView(
              Number(yEntry),
              formatPaneValue(d.points[0].price, state.paneId, state.isUsd),
              '#4c525e'
            )
          );
        }
        if (yStop !== null && Number.isFinite(yStop)) {
          nextPriceViews.push(
            new SimpleAxisView(
              Number(yStop),
              formatPaneValue(d.points[2].price, state.paneId, state.isUsd),
              String(d.style.stopColor ?? '#f23645')
            )
          );
        }
      }

      if (d.toolType === 'vertical_line' && d.points.length >= 1 && state.paneId === 'main') {
        const logical = timeToLogical(d.points[0].time, state.candles, barIntervalSec);
        const x = logical !== null ? interpolateLogicalToX(timeScale, logical) : null;
        if (x !== null && Number.isFinite(x)) {
          nextTimeViews.push(
            new SimpleAxisView(
              Number(x),
              formatVerticalLineAxisTime(d.points[0].time, state.timeframe),
              String(d.style.color ?? '#2962ff')
            )
          );
        }
      }

      if (d.toolType === 'frvp' || d.toolType === 'avp') {
        const isSelOrDraft = d.id === state.selectedId || d === state.draftDrawing;
        const extPoc = d.style.extendPocRight === true;
        const extVa = d.style.extendVaRight === true;
        if (isSelOrDraft || extPoc || extVa) {
          const profile = this.getVolumeProfile(d, state.candles);
          if (profile) {
            if (d.style.showPoc !== false && (isSelOrDraft || extPoc)) {
              const yPoc = series.priceToCoordinate(profile.pocPrice);
              if (yPoc !== null && Number.isFinite(yPoc)) {
                nextPriceViews.push(
                  new SimpleAxisView(
                    Number(yPoc),
                    formatDrawingPrice(profile.pocPrice, state.isUsd),
                    String(d.style.pocColor ?? '#f23645')
                  )
                );
              }
            }
            if (d.style.showValueAreaLines !== false && (isSelOrDraft || extVa)) {
              const yVah = series.priceToCoordinate(profile.vahPrice);
              const yVal = series.priceToCoordinate(profile.valPrice);
              if (yVah !== null && Number.isFinite(yVah)) {
                nextPriceViews.push(
                  new SimpleAxisView(
                    Number(yVah),
                    formatDrawingPrice(profile.vahPrice, state.isUsd),
                    String(d.style.vahColor ?? '#2962ff')
                  )
                );
              }
              if (yVal !== null && Number.isFinite(yVal)) {
                nextPriceViews.push(
                  new SimpleAxisView(
                    Number(yVal),
                    formatDrawingPrice(profile.valPrice, state.isUsd),
                    String(d.style.valColor ?? '#2962ff')
                  )
                );
              }
            }
          }
        }
      }
    }

    this._priceAxisViews = nextPriceViews;
    this._timeAxisViews = nextTimeViews;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._paneView];
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._priceAxisViews;
  }

  timeAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._timeAxisViews;
  }
}
