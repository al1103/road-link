import { describe, expect, it } from 'vitest';
import { advanceCamera } from '../../src/domain/mapCamera';
import { canNavigateFrom, shortestAngleDelta, travelCourse } from '../../src/domain/location';
import { placeList, roadFilterPreferences, stringList } from '../../src/domain/preferences';
import { isUserRoadEdit, parseSignImport } from '../../src/domain/userRoadEdits';
import { buildRoadQuery, parseRoadData, UNKNOWN_LIMIT } from '../../src/domain/roadData';
import { RoadAlertEngine } from '../../src/domain/roadAlerts';
import { fix, route } from '../fixtures';

describe('camera motion', () => {
  it('eases pitch while preserving heading in both directions', () => {
    let state = { bearing: 85, pitch: 0, direction: 1 };
    state = advanceCamera(state, 85, true, 1 / 60);
    expect(state.pitch).toBeGreaterThan(0);
    expect(state.pitch).toBeLessThan(55);
    for (let i = 0; i < 60; i++) state = advanceCamera(state, 85, true, 1 / 60);
    expect(state.pitch).toBe(55);
    expect(state.bearing).toBe(85);
    for (let i = 0; i < 60; i++) state = advanceCamera(state, 85, false, 1 / 60);
    expect(state.pitch).toBe(0);
    expect(state.bearing).toBe(85);
  });
  it.each([false, true])('follows compass reversals without changing turn direction (3D=%s)', mode3D => {
    let state = { bearing: 0, pitch: mode3D ? 55 : 0, direction: 1 };
    for (let i = 0; i < 60; i++) {
      const next = advanceCamera(state, i % 2 ? 179 : 181, mode3D, 1 / 60);
      if (i < 30) expect(shortestAngleDelta(state.bearing, next.bearing)).toBeGreaterThanOrEqual(0);
      expect(Math.abs(shortestAngleDelta(state.bearing, next.bearing))).toBeLessThanOrEqual(4.01);
      state = next;
    }
    expect(Math.abs(shortestAngleDelta(state.bearing, 180))).toBeLessThanOrEqual(1.01);
  });
  it('takes the short path across north', () => {
    const state = advanceCamera({ bearing: 359, pitch: 0, direction: 1 }, 1, false, 1 / 60);
    expect(state.bearing).toBe(1);
  });
});

describe('GPS course and freshness', () => {
  it('accumulates small movements until they exceed 10 m uncertainty', () => {
    const start = fix();
    let anchor = start;
    for (const meters of [4, 8]) {
      const movement = travelCourse(anchor, fix({ lat: start.lat + meters / 111195, timestamp: start.timestamp + meters * 1000 }));
      expect(movement.course).toBeNull();
      expect(movement.anchor).toBe(start);
      anchor = movement.anchor!;
    }
    const movement = travelCourse(anchor, fix({ lat: start.lat + 12 / 111195, timestamp: start.timestamp + 12000 }));
    expect(movement.course).toBeCloseTo(0);
  });
  it('does not derive heading from an old or imprecise anchor', () => {
    expect(travelCourse(fix({ accuracy: 80 }), fix({ lat: 21.001 })).course).toBeNull();
    expect(travelCourse(fix(), fix({ lat: 21.001, timestamp: 113000 })).course).toBeNull();
    expect(travelCourse(fix(), fix({ accuracy: 80 })).anchor).toBeNull();
  });
  it('rejects stale, future and invalid navigation fixes', () => {
    expect(canNavigateFrom(fix(), 115001)).toBe(false);
    expect(canNavigateFrom(fix(), 94000)).toBe(false);
    expect(canNavigateFrom(fix({ lat: NaN }), 100000)).toBe(false);
    expect(canNavigateFrom(fix(), 110000)).toBe(true);
  });
});

describe('untrusted saved data', () => {
  it('drops malformed places and validates nullable filter settings', () => {
    const place = route().destination;
    expect(placeList([null, { id: 'broken', name: 'Thiếu tọa độ' }, { ...place, lat: Infinity }, place])).toEqual([place]);
    expect(stringList(null)).toEqual([]);
    expect(roadFilterPreferences(null)).toEqual({ speed: true, cameras: true, signs: true, signals: true });
  });
  it('rejects invalid coordinates, unknown kinds and malformed road edits', () => {
    const edit = { id: 'a', kind: 'addition', featureKind: 'stop', label: 'STOP', createdAt: 1, lat: 21, lng: 105 };
    expect(isUserRoadEdit(edit)).toBe(true);
    for (const invalid of [{ lat: NaN }, { lng: 181 }, { featureKind: 'toString' }, { note: {} }, { speedKmh: Infinity }]) {
      expect(isUserRoadEdit({ ...edit, ...invalid })).toBe(false);
    }
    expect(parseSignImport('[{"lat":null,"lng":105,"kind":"stop"},{"lat":21,"lng":105,"kind":"toString"}]')).toEqual([]);
  });
});

it('keeps traffic signals out of camera/speed alerts even with conflicting source tags', () => {
  const r = route();
  const data = parseRoadData({ elements: [{ type: 'node', id: 1, lat: 21.0005, lon: 105.0005, tags: { highway: 'traffic_signals', man_made: 'surveillance', 'surveillance:zone': 'traffic', traffic_sign: 'maxspeed', maxspeed: '60' } }] }, r, buildRoadQuery(r, 0));
  expect(data.features.map(f => f.kind)).toEqual(['signals']);
  const current = fix({ timestamp: Date.now(), accuracy: 5 });
  expect(new RoadAlertEngine().update(r, data, current, { along: 0, remaining: 94, etaSeconds: 30, step: r.steps[0], nextTurn: 40, offRoute: false, distanceFromRoute: 0, arrived: false }, UNKNOWN_LIMIT)).toBeNull();
});
