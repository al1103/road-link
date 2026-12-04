import type { Fix, Maneuver, Route } from '../src/domain/types';

export const fix = (overrides: Partial<Fix> = {}): Fix => ({ lat: 21.0005, lng: 105.0005, accuracy: 10, timestamp: 100000, speed: 2, heading: 0, headingAvailable: false, ...overrides });
export const route = (id = 'route', maneuver: Maneuver = 'left', latitude = 21.0005): Route => ({
  id, coordinates: [{ lat: latitude, lng: 105.0001 }, { lat: latitude, lng: 105.001 }], distance: 94, duration: 30,
  destination: { id: 'dest', name: 'Điểm đến', detail: '', lat: latitude, lng: 105.001 },
  steps: [{ index: 0, maneuver, at: { lat: latitude, lng: 105.0005 }, road: 'Đường thử', instruction: 'Rẽ', distance: 94, duration: 30, offset: 0 }]
});
