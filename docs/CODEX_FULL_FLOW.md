# Codex CLI — Full Luồng Cải Tiến UI, Tìm Bug & Tự Động Fix

## 1. Cách Chạy Nhanh Với OpenAI Codex CLI

Mở terminal tại thư mục dự án:
```bash
cd "/Users/tuanpa/Downloads/AI 2028 NEW/road-link"
```

### Chạy 1 lệnh tự động toàn bộ luồng (Full Auto):
```bash
codex exec --approve-for-me "Đọc AGENTS.md trước. Thực hiện full luồng: (1) Cải tiến UI/UX bản đồ dẫn đường (mobile safe-area, độ tương phản ngoài trời, mượt mà chuyển 2D/3D, panel gọn gàng); (2) Rà soát và fix các bug còn lại mức Medium/Low trong src/ và scripts/; (3) Chạy verify-offline-pack.mjs, py_compile, git diff --check và npm test/build (nếu có node_modules); (4) Báo cáo rõ các file đã sửa và kết quả test."
```

### Hoặc chạy theo từng giai đoạn tương tác (`codex`):
1. **Cải tiến UI/UX**:
   > *"Đọc AGENTS.md. Cải tiến UI/UX cho chế độ dẫn đường 2D/3D trên mobile & desktop (`MapView.tsx`, `PlaceAndRouteCards.tsx`, `maps-ui.css`, `map-usability.css`), đảm bảo không che khuất bản đồ, mượt mà và dễ nhìn ngoài trời."*
2. **Tìm Bug & Fix tự động**:
   > *"Đọc AGENTS.md. Rà soát toàn bộ `src/` và `scripts/` tìm race condition, edge case GPS/la bàn, lỗi routing, lỗi null/NaN; viết fix sạch sẽ và chạy verify đầy đủ."*

---

## 2. Danh Sách Bug High Đã Được Fix Sẵn Trước Khi Chạy Codex
- `src/services/offlineRoadData.ts`: Fix `routeScanRequests` mất offset `+0.01`; tách riêng `P.123a`/`P.123b`/`P.124`/`P.102`, tôn trọng `suppress` của người dùng, không chặn xe máy trên `P.103`.
- `src/services/api.ts`: Fix regex `P.123A?`/`P.123B?` đảo lộn trái/phải, bổ sung `VN:102`, kiểm tra `P.102` dọc toàn tuyến.
- `src/hooks/useLocation.ts`: Fix khóa vĩnh viễn quyền la bàn iOS khi gọi ngoài user gesture; đồng bộ ngưỡng tốc độ `3.5` m/s.
- `src/components/MapView.tsx`: Không gọi `fitBounds` thu nhỏ bản đồ khi đang reroute giữa lúc dẫn đường; `Recenter` giữ đúng `center` và `bearing`.
- `src/App.tsx`: Reset `pendingGPS`, `searchTarget`, `routeError` khi quay lại/hủy từ preview.
- `scripts/detect_from_captured.py`: Chặn triệt để contour đỏ OpenCV giao với hộp đèn tín hiệu giao thông từ YOLO.

