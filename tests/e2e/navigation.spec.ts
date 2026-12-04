import { expect, test, type Page } from '@playwright/test';

async function prepare(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('roadlink.voice', 'false');
    localStorage.setItem('roadlink.roadData', 'false');
    localStorage.setItem('roadlink.mode3D', 'false');
    localStorage.setItem('roadlink.savedPlaces', 'null');
    localStorage.setItem('roadlink.roadFilters', 'null');
    const callbacks = new Map<number, (position: unknown) => void>();
    let id = 0;
    const position = (overrides = {}) => ({ timestamp: Date.now(), coords: { latitude: 10.77975, longitude: 106.699, accuracy: 5, speed: 0, heading: null, altitude: null, altitudeAccuracy: null, ...overrides } });
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition(callback: (p: unknown) => void) { callback(position()); },
      watchPosition(callback: (p: unknown) => void) { callbacks.set(++id, callback); callback(position()); return id; },
      clearWatch(watchId: number) { callbacks.delete(watchId); }
    } });
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = descriptor => descriptor.name === 'geolocation' ? Promise.resolve({ state: 'granted' } as PermissionStatus) : query(descriptor);
    window.addEventListener('test-gps', event => { for (const callback of callbacks.values()) callback(position((event as CustomEvent).detail)); });
  });
  await page.route('https://tiles.openfreemap.org/styles/positron', request => request.fulfill({ json: {
    version: 8, sources: { openmaptiles: { type: 'vector', tiles: [] } },
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e7efeb' } }]
  } }));
  await page.route('**/route/v1/driving/**', request => request.fulfill({ json: {
    code: 'Ok', routes: [{ distance: 860, duration: 180, geometry: { type: 'LineString', coordinates: [[106.699, 10.77975], [106.699, 10.776], [106.6983, 10.7721]] },
      legs: [{ steps: [
        { distance: 420, duration: 90, name: 'Đường thử nghiệm', maneuver: { type: 'depart', location: [106.699, 10.77975] } },
        { distance: 440, duration: 90, name: 'Đường ven sông', maneuver: { type: 'turn', modifier: 'right', location: [106.699, 10.776] } },
        { distance: 0, duration: 0, name: '', maneuver: { type: 'arrive', location: [106.6983, 10.7721] } }
      ] }]
    }]
  } }));
  await page.route('**/api/interpreter**', request => request.fulfill({ json: { elements: [] } }));
  await page.route('**/api/overpass-fr**', request => request.fulfill({ json: { elements: [] } }));
  await page.goto('/');
  await expect(page.locator('.map-canvas')).toHaveAttribute('data-map-ready', 'true');
}

async function navigate(page: Page) {
  await page.getByRole('textbox', { name: 'Tìm địa điểm', exact: true }).fill('10.7721,106.6983');
  await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await page.locator('.place-result').filter({ hasText: 'Tọa độ đã nhập' }).click();
  await page.getByRole('button', { name: 'Chỉ đường', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await expect(page.locator('.turn-banner')).toBeVisible();
}

async function heading(page: Page, degrees: number) {
  await page.evaluate(degrees => {
    const event = new Event('deviceorientation');
    Object.defineProperty(event, 'webkitCompassHeading', { value: degrees });
    window.dispatchEvent(event);
  }, degrees);
}

test('safe areas, compact panels and collapsed keyboard access', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await prepare(page);
  await page.evaluate(() => document.documentElement.style.cssText += ';--safe-top:24px;--safe-bottom:20px;--safe-left:24px;--safe-right:18px');
  const controls = await page.locator('.map-controls').boundingBox();
  const panel = await page.locator('.bottom-panel').boundingBox();
  const top = await page.locator('.topbar').boundingBox();
  expect(top!.x).toBeGreaterThanOrEqual(24);
  expect(top!.y).toBeGreaterThanOrEqual(24);
  expect(controls!.y).toBeGreaterThan(0);
  expect(controls!.x + controls!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 18);
  if (testInfo.project.name === 'mobile') expect(controls!.y + controls!.height).toBeLessThan(panel!.y);
  else expect(panel!.width).toBeLessThan(450);
  await page.getByRole('button', { name: 'Thu gọn bảng dưới' }).click();
  await expect(page.locator('#map-panel-content')).toHaveAttribute('inert', '');
  await page.getByRole('button', { name: 'Mở rộng bảng dưới' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#map-panel-content')).not.toHaveAttribute('inert');
  expect(errors).toEqual([]);
});

test('2D/3D rotate with the phone and compass browsing survives GPS updates', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await prepare(page);
  await navigate(page);
  const map = page.locator('.map-canvas');
  await expect.poll(async () => Number(await map.getAttribute('data-map-pitch'))).toBeCloseTo(55, 0);
  await page.screenshot({ path: testInfo.outputPath('navigation.png') });
  await heading(page, 90);
  await expect.poll(async () => Number(await map.getAttribute('data-map-bearing'))).toBeCloseTo(90, 0);
  await page.getByRole('button', { name: 'Chuyển bản đồ 2D' }).click();
  await expect.poll(async () => Number(await map.getAttribute('data-map-pitch'))).toBeCloseTo(0, 0);
  await heading(page, 180);
  await expect.poll(async () => Math.abs(Number(await map.getAttribute('data-map-bearing')))).toBeCloseTo(180, 0);
  await page.getByRole('button', { name: 'Chuyển bản đồ 3D' }).click();
  await expect.poll(async () => Number(await map.getAttribute('data-map-pitch'))).toBeCloseTo(55, 0);
  await expect.poll(async () => Math.abs(Number(await map.getAttribute('data-map-bearing')))).toBeCloseTo(180, 0);
  await page.getByRole('button', { name: 'Đưa hướng Bắc về phía trên' }).click();
  await expect.poll(async () => Number(await map.getAttribute('data-map-bearing'))).toBeCloseTo(0, 0);
  await heading(page, 270);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-gps', { detail: { speed: 0 } })));
  await expect(page.getByText('Tiếp tục bám vị trí', { exact: true })).toBeVisible();
  if (testInfo.project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 640 });
    const controls = await page.locator('.map-controls').boundingBox();
    expect(controls!.x).toBeGreaterThanOrEqual(0);
    expect(controls!.x + controls!.width).toBeLessThanOrEqual(320);
  }
  await expect.poll(async () => Number(await map.getAttribute('data-map-bearing'))).toBeCloseTo(0, 0);
  await page.getByRole('button', { name: 'Về vị trí của tôi' }).click();
  await expect(page.getByText('Tiếp tục bám vị trí', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('GPS course expires and stale speed is not displayed as live', async ({ page }) => {
  await page.clock.install();
  await prepare(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-gps', { detail: { speed: 4, heading: 90 } })));
  await expect(page.locator('.position-marker')).toHaveAttribute('aria-label', 'Hướng di chuyển 90 độ');
  await page.clock.setSystemTime(new Date(Date.now() + 9000));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('test-gps', { detail: { speed: 0, heading: null } })));
  await expect(page.locator('.position-marker')).toHaveAttribute('aria-label', 'Chưa xác định hướng di chuyển');
  await navigate(page);
  await page.clock.setSystemTime(new Date(Date.now() + 30000));
  await expect(page.locator('.speed-badge strong')).toHaveText('—');
  await expect(page.locator('.phone-status')).toHaveText('GPS cũ');
});

test('editing to a short query discards an older asynchronous search', async ({ page }) => {
  await prepare(page);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('https://nominatim.openstreetmap.org/search**', async request => {
    await waiting;
    await request.fulfill({ json: [{ place_id: 1, name: 'Kết quả cũ', display_name: 'Kết quả cũ, Hà Nội', lat: '21', lon: '105' }] }).catch(() => undefined);
  });
  const input = page.getByRole('textbox', { name: 'Tìm địa điểm', exact: true });
  await input.fill('Hà Nội');
  await page.waitForRequest('https://nominatim.openstreetmap.org/search**');
  await input.fill('H');
  release();
  await expect(page.getByText('Đang tìm địa điểm…')).toHaveCount(0);
  await expect(page.getByText('Kết quả cũ', { exact: true })).toHaveCount(0);
});
