import { describe, expect, it } from 'vitest';
import { DRAWING_TOOLS, TIMEFRAMES } from '../shared/types';

describe('Phase 1 shared constants', () => {
  it('defines the required TradingDD timeframes in order', () => {
    expect(TIMEFRAMES).toEqual(['15m', '1h', '2h', '4h', '1D', '1W', '1M']);
  });

  it('defines cursor plus all 12 required drawing tools', () => {
    const ids = DRAWING_TOOLS.map((tool) => tool.id);
    expect(ids).toHaveLength(13);
    expect(ids).toContain('cursor');
    expect(ids).toContain('frvp');
    expect(ids).toContain('avp');
    expect(ids).toContain('trend_line');
    expect(ids).toContain('horizontal_line');
    expect(ids).toContain('vertical_line');
    expect(ids).toContain('parallel_channel');
    expect(ids).toContain('fib_retracement');
    expect(ids).toContain('rectangle');
    expect(ids).toContain('long_position');
    expect(ids).toContain('short_position');
    expect(ids).toContain('measure');
    expect(ids).toContain('text');
  });
});
