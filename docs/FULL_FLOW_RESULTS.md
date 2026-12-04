# RoadLink — Kết quả full flow 04/12/2026

Đã đọc `AGENTS.md`, kiểm tra nền, cải tiến UI/UX bản đồ và sửa các lỗi có thể tái hiện bằng kiểm thử. Không chỉnh sửa tile hay manifest của gói offline.

## File đã sửa/thêm trong lượt này

| File | Kết quả |
| --- | --- |
| `src/App.tsx` | Hủy tìm kiếm cũ ngay khi sửa từ khóa; tái sử dụng bộ kiểm tra địa điểm khi nhập favorites; giữ chế độ xem thủ công khi chọn la bàn/chặng; hiển thị tốc độ chưa xác định khi GPS cũ; bỏ nút giọng nói trùng; panel thu gọn không nhận focus vào nội dung ẩn; tính khoảng kéo theo safe-area. |
| `src/components/MapView.tsx` | Dùng một animation cho pitch và bearing, giữ hướng khi đổi 2D/3D, nhường thao tác nghiêng cho người dùng; không fit lại tuyến trong lúc dẫn đường; đồng bộ góc cuối animation; bỏ course hết hạn; recenter đồng bộ trạng thái hướng. |
| `src/domain/mapCamera.ts` (mới) | Bộ nội suy pitch 0°/55° và hướng với hysteresis khi quay ngược 180°. |
| `src/map-usability.css` | Safe-area bốn phía, nút 44px, chỉ dẫn xanh đậm/chữ trắng, controls ngang trên mobile, panel 400px trên desktop, giới hạn chiều cao panel; đặt biển tốc độ cạnh tốc độ hiện tại; hỗ trợ reduced motion cho panel/controls. |
| `src/hooks/useLocation.ts`, `src/domain/location.ts` | Tích lũy dịch chuyển nhỏ đến khi vượt sai số GPS; không reset anchor mỗi 4m; loại course sau 8 giây; bỏ anchor kém chính xác. |
| `src/domain/userRoadEdits.ts` | Kiểm tra tọa độ hữu hạn, thời gian, loại biển và dữ liệu tùy chọn; loại khóa prototype và tọa độ trống/null khi import. |
| `src/domain/roadData.ts` | `traffic_signals` được ưu tiên nhận dạng là đèn tín hiệu dù có tag surveillance/maxspeed xung đột; không tạo cảnh báo camera/tốc độ từ đối tượng đó. |
| `src/services/offlineRoadData.ts` | Cache/in-flight theo SHA-256 và metadata thay vì chỉ tọa độ tile; kiểm tra metadata trước cache; xử lý manifest/null sai cấu trúc; timeout có thể retry và tương thích WebKit không có `AbortSignal.timeout`. Giữ bản sửa `targetId` có sẵn. |
| `scripts/detect_from_captured.py` | Bỏ ảnh lỗi và frame thiếu metadata, xử lý `results/boxes=None`, chặn contour giao với hộp đèn tín hiệu; vô hiệu hóa suy luận camera từ ảnh; chống trùng ngay trong cùng batch và giữ các loại biển khác nhau cùng cột; lọc GeoJSON cũ sai cấu trúc/camera/đèn. |
| `scripts/import-signs-to-road-pack.mjs` | Kiểm tra confidence/tọa độ; loại camera và đèn; không tự gán 60 km/h cho biển không đọc được số; đọc số trong `P.127[50]` thành 50 thay vì 127. Không chạy import vào pack thật. |
| `package.json` | `test:live` dùng smoke script có sẵn, thay cấu hình Vitest live bị thiếu. |
| `vitest.config.ts` | Nhận cả test TypeScript và JavaScript của importer. |
| `tests/fixtures.ts`, `tests/unit/navigation.test.ts`, `tests/unit/offlineRoadData.test.ts`, `tests/unit/signImport.test.mjs` (mới) | 37 kiểm thử camera/GPS, dữ liệu lưu, SHA/byte/cache/retry, phân loại đèn và import biển; P.123a/P.123b/P.124/P.102 riêng biệt, P.103 theo profile car/bike và suppression. |
| `tests/e2e/navigation.spec.ts` (mới) | 8 kiểm thử Chromium trên mobile/desktop: safe-area, panel/focus, xoay 2D/3D, la bàn/recenter, course hết hạn, tốc độ GPS cũ và race tìm kiếm. |
| `tests/python/test_detection.py` (mới) | 7 kiểm thử ảnh tổng hợp, ảnh hỏng, class 9, boxes=None và hợp nhất GeoJSON. |
| `.gitignore` | Bỏ qua bytecode Python phát sinh khi kiểm tra. |
| `docs/OFFLINE_PACK_REPORT.json` | Được verifier cập nhật thời gian xác minh. |
| `docs/FULL_FLOW_RESULTS.md` (mới) | Báo cáo này. |

## Kiểm tra đã chạy

| Lệnh | Kết quả cuối |
| --- | --- |
| `node scripts/verify-offline-pack.mjs` | PASS: 1.346 tile, 57.338.228 byte, SHA-256 đầy đủ; 45.059 speed ways, 82.602 point objects. |
| `python3 -m py_compile scripts/detect_from_captured.py` | PASS. |
| `python3 -m unittest discover -s tests/python -v` | PASS: 7/7. |
| `git diff --check src/` và `git diff --check` | PASS. |
| `npm test` | PASS: 37/37 trong 3 file. |
| `npm run build` | PASS: TypeScript và Vite production build. |
| `npm run test:live` | PASS: OSRM (1.111,9m / 5 bước), Nominatim (1 kết quả), OpenFreeMap style. |
| `npm run test:e2e` | PASS: 8/8. |
| `npm run check` | PASS: unit → build → live smoke → E2E, exit 0. |

Domain check trực tiếp bằng Node cũng PASS:

```sh
node --experimental-strip-types --input-type=module -e 'import { placeList, roadFilterPreferences } from "./src/domain/preferences.ts"; import assert from "node:assert/strict"; assert.deepEqual(placeList(null), []); assert.equal(roadFilterPreferences(null).speed, true); console.log("PASS direct TypeScript preference checks")'
```

Ban đầu `npm test` thất bại vì repo chưa có `tests/unit`; đã bổ sung kiểm thử hành vi. Build nền thành công. Lượt E2E đầu phát hiện trạng thái góc cuối animation chưa được publish vì throttle; đã sửa và xác minh lại.

## Phạm vi và giới hạn xác minh

- Chrome thực tế đã hiển thị basemap OpenFreeMap trên 390×844, 320×640 và 1440×1000; đã xem ảnh mobile/desktop và kiểm tra console. 320px không tràn ngang, controls nằm trên panel sau khi layout ổn định.
- E2E dùng GPS, route và basemap fixture để kiểm tra hành vi ổn định, chạy MapLibre thật; API công khai được kiểm tra riêng qua live smoke. Ảnh navigation fixture nằm trong `test-results/`.
- Python dùng ảnh tổng hợp và model mock; chưa đo chất lượng mô hình YOLO trên tập ảnh thực địa. Chưa thử cảm biến/GPS/BLE trên iPhone hay ESP32 thật và chưa đo khả năng đọc dưới ánh nắng thực tế.
- Vite còn cảnh báo bundle JS lớn hơn 500kB, giống baseline; không làm build thất bại.
- Đã giữ các thay đổi có sẵn trước lượt này: `docs/CODEX_FULL_FLOW.md`, `index.html`, `src/domain/preferences.ts` và các phần sửa preferences/`targetId` trong App/offline service. Không commit hoặc push.
- Trong lúc làm xuất hiện thêm thay đổi xóa footer attribution trong `App.tsx`; lượt này không thực hiện thay đổi đó và giữ nguyên phần chỉnh sửa song song.
