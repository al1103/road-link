# RoadLink — Agent & Codex Operating Guide

This repository powers **RoadLink**, an offline-first Vietnam navigation, speed-limit/sign warning, and ESP32 BLE HUD companion app.

## 1. Architecture & Key Files
- **App & Navigation State**: `src/App.tsx`, `src/domain/navigation.ts`, `src/domain/location.ts`, `src/domain/geometry.ts`
- **Map & Camera (MapLibre GL)**: `src/components/MapView.tsx`, `src/maps-ui.css`, `src/map-usability.css`, `src/styles.css`, `src/road-symbols.css`, `src/road-data.css`
- **Location & Compass**: `src/hooks/useLocation.ts`
- **Routing & Offline OSM Data**: `src/services/api.ts`, `src/services/offlineRoadData.ts`, `src/domain/roadData.ts`
- **ESP32 BLE Protocol & UI**: `src/services/protocol.ts`, `src/services/bluetooth.ts`, `src/components/BluetoothPanel.tsx`
- **Offline Map Pack**: `public/data/vn-osm-20261120/manifest.json` and `tiles/*.json` (1,346 tiles)
- **Data & AI Vision Pipeline**: `scripts/crawl-vietnam-all-web.mjs`, `scripts/detect_from_captured.py`, `scripts/import-signs-to-road-pack.mjs`, `scripts/verify-offline-pack.mjs`

## 2. Non-Negotiable Invariants
1. **Strictly NO red-light / traffic-signal alerts or detection**: Never classify `traffic_signals` / `traffic light` (`cls_id == 9`) as speed signs or cameras.
2. **Speed/Enforcement Cameras (`speed_camera`) come ONLY from official CSGT/API sources**: Never infer or import cameras from Street View imagery.
3. **100% SHA-256 & Byte Integrity on Offline Pack**: Any change to `public/data/vn-osm-20261120/tiles/*.json` MUST update `manifest.json` and pass `node scripts/verify-offline-pack.mjs`.
4. **2D & 3D Rotation Parity**: Both 2D (`pitch=0`) and 3D (`pitch=55`) must rotate smoothly with phone heading during navigation without 180° flip-flop jitter.
5. **Turn-Restriction Routing**: Keep `P.123a` (no left), `P.123b` (no right), `P.124` (no U-turn), and `P.102` (no entry) distinct and respected per transport profile (`car` vs `bike`).

## 3. Standard Codex Full-Flow Workflow (UI Polish + Bug Hunt + Fix + Verify)
When asked to run a full UI improvement and bug-fix pass:
1. **Audit & Baseline**:
   - Run `git diff --check src/`, `node scripts/verify-offline-pack.mjs`, and `python3 -m py_compile scripts/detect_from_captured.py`.
   - If `node_modules` is installed, run `npm run test && npm run build`.
2. **UI & UX Improvement Pass**:
   - Inspect `src/components/`, `src/maps-ui.css`, `src/map-usability.css`, `src/styles.css` for responsive mobile/desktop layout, safe-area insets (`--safe-top`, `--safe-bottom`), contrast/legibility in sunlight, smooth transitions, and Vietnamese copy clarity.
   - Keep HUD overlays uncluttered during active navigation (`turn-banner`, `map-controls`, `bottom-panel`).
3. **Bug Hunt & Fix Pass**:
   - Check remaining Medium/Low issues (e.g., `useLocation` anchor drift, `MapView` 3D pitch/drag interaction, `App.tsx` localStorage validation, `offlineRoadData` error handling, `detect_from_captured.py` None guards).
   - Fix root causes cleanly without duplicating logic.
4. **Verification**:
   - Re-run `git diff --check src/`, `node scripts/verify-offline-pack.mjs`, `node --experimental-strip-types` domain checks, and `npm run check` (when dependencies are installed).
   - Summarize changed files, exact checks executed, and any skipped checks honestly.

