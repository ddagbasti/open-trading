import type { ReactNode } from 'react';
import type { DrawingToolId } from '../../../shared/types';

interface DrawingToolIconProps {
  tool: DrawingToolId;
  size?: number;
}

const NODE_FILL = 'var(--tv-bg-panel)';

const TOOL_SVG_MAP: Record<DrawingToolId, () => ReactNode> = {
  cursor: () => (
    <>
      <line x1="14" y1="4" x2="14" y2="11" />
      <line x1="14" y1="17" x2="14" y2="24" />
      <line x1="4" y1="14" x2="11" y2="14" />
      <line x1="17" y1="14" x2="24" y2="14" />
      <circle cx="14" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),

  trend_line: () => (
    <>
      <line x1="6.5" y1="21.5" x2="21.5" y2="6.5" />
      <circle cx="6.5" cy="21.5" r="2.2" fill={NODE_FILL} />
      <circle cx="21.5" cy="6.5" r="2.2" fill={NODE_FILL} />
    </>
  ),

  horizontal_line: () => (
    <>
      <line x1="3.5" y1="14" x2="24.5" y2="14" />
      <circle cx="14" cy="14" r="2.3" fill={NODE_FILL} />
    </>
  ),

  vertical_line: () => (
    <>
      <line x1="14" y1="3.5" x2="14" y2="24.5" />
      <circle cx="14" cy="14" r="2.3" fill={NODE_FILL} />
    </>
  ),

  parallel_channel: () => (
    <>
      <line x1="5" y1="18" x2="19" y2="6" />
      <line x1="9" y1="22" x2="23" y2="10" />
      <line x1="7" y1="20" x2="21" y2="8" strokeDasharray="2 2" strokeOpacity="0.6" />
      <circle cx="7" cy="16.3" r="1.8" fill={NODE_FILL} />
      <circle cx="17" cy="7.7" r="1.8" fill={NODE_FILL} />
      <circle cx="16" cy="16" r="1.8" fill={NODE_FILL} />
    </>
  ),

  fib_retracement: () => (
    <>
      <line x1="4" y1="6.5" x2="24" y2="6.5" />
      <line x1="4" y1="11.5" x2="24" y2="11.5" strokeOpacity="0.7" />
      <line x1="4" y1="16.5" x2="24" y2="16.5" strokeOpacity="0.7" />
      <line x1="4" y1="21.5" x2="24" y2="21.5" />
      <line x1="7" y1="6.5" x2="21" y2="21.5" strokeDasharray="2 2" strokeOpacity="0.55" />
      <circle cx="7" cy="6.5" r="2" fill={NODE_FILL} />
      <circle cx="21" cy="21.5" r="2" fill={NODE_FILL} />
    </>
  ),

  frvp: () => (
    <>
      <line x1="5.5" y1="4.5" x2="5.5" y2="23.5" />
      <line x1="22.5" y1="4.5" x2="22.5" y2="23.5" />
      <rect x="6" y="6" width="5.5" height="2.4" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="6" y="9.5" width="9.5" height="2.4" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="6" y="13" width="14.5" height="2.4" fill="#f23645" fillOpacity="0.85" stroke="none" />
      <rect x="6" y="16.5" width="10.5" height="2.4" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="6" y="20" width="6.5" height="2.4" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <line x1="5.5" y1="14.2" x2="22.5" y2="14.2" stroke="#f23645" strokeWidth="1.5" />
    </>
  ),

  avp: () => (
    <>
      <line x1="6" y1="5" x2="6" y2="23" />
      <circle cx="6" cy="14" r="2" fill={NODE_FILL} />
      <rect x="7" y="6.5" width="5" height="2.2" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="7" y="9.8" width="9.5" height="2.2" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="7" y="13.1" width="13.5" height="2.2" fill="#2962ff" fillOpacity="0.85" stroke="none" />
      <rect x="7" y="16.4" width="8.5" height="2.2" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <rect x="7" y="19.7" width="4.5" height="2.2" fill="currentColor" fillOpacity="0.45" stroke="none" />
      <line x1="6" y1="14.2" x2="24" y2="14.2" stroke="#2962ff" strokeWidth="1.4" />
      <polyline points="21.5,12 24,14.2 21.5,16.4" stroke="#2962ff" strokeWidth="1.4" />
    </>
  ),

  rectangle: () => (
    <>
      <rect x="6" y="7.5" width="16" height="13" fill="currentColor" fillOpacity="0.12" />
      <circle cx="6" cy="7.5" r="2" fill={NODE_FILL} />
      <circle cx="22" cy="20.5" r="2" fill={NODE_FILL} />
    </>
  ),

  long_position: () => (
    <>
      <rect x="6" y="5.5" width="16" height="8.5" fill="#089981" fillOpacity="0.28" stroke="#089981" strokeWidth="1.2" />
      <rect x="6" y="14" width="16" height="8.5" fill="#f23645" fillOpacity="0.28" stroke="#f23645" strokeWidth="1.2" />
      <line x1="5" y1="14" x2="23" y2="14" strokeWidth="1.5" />
      <circle cx="6" cy="14" r="2" fill={NODE_FILL} />
    </>
  ),

  short_position: () => (
    <>
      <rect x="6" y="5.5" width="16" height="8.5" fill="#f23645" fillOpacity="0.28" stroke="#f23645" strokeWidth="1.2" />
      <rect x="6" y="14" width="16" height="8.5" fill="#089981" fillOpacity="0.28" stroke="#089981" strokeWidth="1.2" />
      <line x1="5" y1="14" x2="23" y2="14" strokeWidth="1.5" />
      <circle cx="6" cy="14" r="2" fill={NODE_FILL} />
    </>
  ),

  measure: () => (
    <>
      <g transform="rotate(-45 14 14)">
        <rect x="4" y="10.5" width="20" height="7" rx="0.8" />
        <line x1="8" y1="10.5" x2="8" y2="13.5" />
        <line x1="12" y1="10.5" x2="12" y2="14.5" />
        <line x1="16" y1="10.5" x2="16" y2="13.5" />
        <line x1="20" y1="10.5" x2="20" y2="14.5" />
      </g>
    </>
  ),

  text: () => (
    <>
      <line x1="7" y1="6.5" x2="21" y2="6.5" strokeWidth="1.8" />
      <line x1="7" y1="6.5" x2="7" y2="9" strokeWidth="1.6" />
      <line x1="21" y1="6.5" x2="21" y2="9" strokeWidth="1.6" />
      <line x1="14" y1="6.5" x2="14" y2="21.5" strokeWidth="1.8" />
      <line x1="10.5" y1="21.5" x2="17.5" y2="21.5" strokeWidth="1.6" />
    </>
  ),
};

export function DrawingToolIcon({ tool, size = 22 }: DrawingToolIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {TOOL_SVG_MAP[tool]()}
    </svg>
  );
}
