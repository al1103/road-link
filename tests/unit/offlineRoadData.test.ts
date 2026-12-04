import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { route } from '../fixtures';

function tileFor(elements: unknown[], key = '210_1050') {
  const body = JSON.stringify({ elements });
  return { body, tile: { path: `tiles/${key}.json`, bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex'), elements: elements.length } };
}
beforeEach(() => vi.resetModules());
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('verified tile loading', () => {
  it('loads a new digest for the same coordinate instead of reusing the old tile', async () => {
    const old = tileFor([{ id: 1 }]), updated = tileFor([{ id: 2 }]);
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(old.body)).mockResolvedValueOnce(new Response(updated.body));
    vi.stubGlobal('fetch', fetcher);
    const { loadTile } = await import('../../src/services/offlineRoadData');
    expect(await loadTile('210_1050', old.tile)).toEqual([{ id: 1 }]);
    expect(await loadTile('210_1050', updated.tile)).toEqual([{ id: 2 }]);
    await expect(loadTile('210_1050', { ...updated.tile, path: '../bad.json' })).rejects.toThrow('Chỉ mục');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('deduplicates concurrent loads of the same verified content', async () => {
    const fixture = tileFor([{ id: 1 }]);
    const fetcher = vi.fn().mockResolvedValue(new Response(fixture.body));
    vi.stubGlobal('fetch', fetcher);
    const { loadTile } = await import('../../src/services/offlineRoadData');
    const [a, b] = await Promise.all([loadTile('210_1050', fixture.tile), loadTile('210_1050', fixture.tile)]);
    expect(a).toEqual([{ id: 1 }]); expect(b).toBe(a);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects wrong bytes and SHA-256, then allows a successful retry', async () => {
    const fixture = tileFor([{ id: 1 }]);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(fixture.body)));
    const { loadTile } = await import('../../src/services/offlineRoadData');
    await expect(loadTile('210_1050', { ...fixture.tile, bytes: fixture.tile.bytes + 1 })).rejects.toThrow('chưa tải đủ');
    await expect(loadTile('210_1050', { ...fixture.tile, sha256: '0'.repeat(64) })).rejects.toThrow('toàn vẹn');
    expect(await loadTile('210_1050', fixture.tile)).toEqual([{ id: 1 }]);
  });
  it('rejects a null manifest and retries on the next request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('null')).mockResolvedValueOnce(Response.json({ schema: 1, country: 'VN', version: 'test', tiles: {} })));
    const { loadRoadManifest } = await import('../../src/services/offlineRoadData');
    await expect(loadRoadManifest()).rejects.toThrow('không hợp lệ');
    expect((await loadRoadManifest()).version).toBe('test');
  });
  it('times out a stalled download and allows retry without AbortSignal.timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce((_url, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })).mockResolvedValueOnce(Response.json({ schema: 1, country: 'VN', version: 'retry', tiles: {} })));
    const { loadRoadManifest } = await import('../../src/services/offlineRoadData');
    const rejected = expect(loadRoadManifest()).rejects.toThrow('phản hồi chậm');
    await vi.advanceTimersByTimeAsync(20000);
    await rejected;
    expect((await loadRoadManifest()).version).toBe('retry');
  });
});

describe('turn restriction ranking', () => {
  async function rank(sign: string, first = route('left', 'left'), second = route('right', 'right'), profile: 'car' | 'bike' = 'car', suppress = false) {
    const fixture = tileFor([{ type: 'node', id: 1, lat: 21.0005, lon: 105.0005, tags: { traffic_sign: sign } }]);
    const manifest = { schema: 1, country: 'VN', version: 'test', tiles: { '210_1050': fixture.tile } };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => url.includes('manifest') ? Response.json(manifest) : new Response(fixture.body)));
    const { rankRoutesByRestrictions } = await import('../../src/services/offlineRoadData');
    return (await rankRoutesByRestrictions([first, second], suppress ? [{ id: 'hide', kind: 'suppress', targetId: 'node/1', label: 'Ẩn', createdAt: 1 }] : [], undefined, profile)).map(r => r.id);
  }
  it('P.123a penalizes only left turns', async () => expect(await rank('P.123a')).toEqual(['right', 'left']));
  it('P.123b penalizes only right turns', async () => expect(await rank('P.123b')).toEqual(['left', 'right']));
  it('P.124 penalizes a U-turn without penalizing a left turn', async () => expect(await rank('P.124', route('uturn', 'uturn'), route('left', 'left'))).toEqual(['left', 'uturn']));
  it('P.102 penalizes entry anywhere along a route', async () => expect(await rank('P.102', route('blocked'), route('clear', 'left', 21.002))).toEqual(['clear', 'blocked']));
  it.each(['car', 'bike'] as const)('P.103 respects the %s profile', async profile => expect(await rank('P.103', route('near'), route('far', 'left', 21.002), profile)).toEqual(profile === 'car' ? ['far', 'near'] : ['near', 'far']));
  it('respects a suppressed source feature', async () => expect(await rank('P.123a', undefined, undefined, 'car', true)).toEqual(['left', 'right']));
});
