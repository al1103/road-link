import type { Place } from './types';

export function isPlace(value: unknown): value is Place {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return typeof p.id === 'string' && typeof p.name === 'string' && typeof p.detail === 'string'
    && typeof p.lat === 'number' && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90
    && typeof p.lng === 'number' && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
}

export function placeList(value: unknown): Place[] {
  return Array.isArray(value) ? value.filter(isPlace) : [];
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function roadFilterPreferences(value: unknown) {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { speed: v.speed !== false, cameras: v.cameras !== false, signs: v.signs !== false, signals: v.signals !== false };
}
