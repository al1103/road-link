import { describe, expect, it } from 'vitest';
import { mapSignToOsmTags } from '../../scripts/import-signs-to-road-pack.mjs';

describe('Street View sign import', () => {
  it.each(['traffic_signals', 'traffic light', 'speed_camera', 'surveillance', 'traffic_light_speed_60'])('excludes %s', label => {
    expect(mapSignToOsmTags(label, .9)).toBeNull();
  });
  it.each(['speed_limit_or_prohibition_sign', 'P.127', 'speed_limit', 'speed_limit_999'])('does not invent a speed from %s', label => {
    expect(mapSignToOsmTags(label, .9)).toBeNull();
  });
  it.each([NaN, 0, -.1, Infinity, 'invalid'])('rejects invalid confidence %s', confidence => {
    expect(mapSignToOsmTags('stop', confidence)).toBeNull();
  });
  it('uses the value inside P.127 brackets as the speed', () => {
    expect(mapSignToOsmTags('P.127[50]', .9)?.tags.maxspeed).toBe('50');
    expect(mapSignToOsmTags('speed_limit_80', .9)?.tags.maxspeed).toBe('80');
  });
});
