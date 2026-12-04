import os
import json
import math
import argparse
import cv2
import numpy as np

def detect_traffic_signs_and_cameras(img_cv, vehicle_boxes=None, traffic_light_boxes=None):
    """Phát hiện biển báo, loại trừ đèn tín hiệu và không suy luận camera:
    1. Biển báo giao thông (QCVN 41:2019):
       - P.127: Biển giới hạn tốc độ (Viền đỏ, nền trắng, số đen)
       - P.130 / P.131: Biển cấm dừng và đỗ xe (Viền đỏ, nền xanh dương, vạch chéo đỏ)
       - P.102: Biển cấm đi ngược chiều (Nền tròn đỏ, vạch ngang trắng)
       - P.122: Biển STOP / Dừng lại (Bát giác đỏ)
    """
    if img_cv is None or img_cv.size == 0 or img_cv.ndim != 3 or img_cv.shape[2] != 3:
        return []
    h_img, w_img = img_cv.shape[:2]
    candidates = []

    # --- A. PHÁT HIỆN BIỂN BÁO HÌNH TRÒN / BÁT GIÁC VIỀN ĐỎ ---
    hsv = cv2.cvtColor(img_cv, cv2.COLOR_BGR2HSV)
    mask1 = cv2.inRange(hsv, np.array([0, 70, 50]), np.array([12, 255, 255]))
    mask2 = cv2.inRange(hsv, np.array([160, 70, 50]), np.array([180, 255, 255]))
    mask_red = mask1 | mask2

    contours, _ = cv2.findContours(mask_red, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    for c in contours:
        area = cv2.contourArea(c)
        if area < 150: # Cho phép bắt các biển ở cự ly xa
            continue
        peri = cv2.arcLength(c, True)
        if peri == 0:
            continue
        circularity = 4 * np.pi * area / (peri * peri)
        x, y, w, h = cv2.boundingRect(c)
        ratio = w / float(h)
        if not (0.70 <= ratio <= 1.40 and circularity >= 0.40):
            continue

        cx, cy = x + w / 2.0, y + h / 2.0

        # Lọc bỏ vật thể nằm lọt trong thân xe cộ hoặc giao với hộp đèn tín hiệu giao thông
        inside_vehicle = False
        if vehicle_boxes:
            for vb in vehicle_boxes:
                if vb[0] <= cx <= vb[2] and vb[1] <= cy <= vb[3] and cy > 0.45 * h_img:
                    inside_vehicle = True
                    break
        if inside_vehicle:
            continue

        if traffic_light_boxes:
            in_light = False
            for tb in traffic_light_boxes:
                pad_x = max(8.0, 0.25 * (tb[2] - tb[0]))
                pad_y = max(8.0, 0.25 * (tb[3] - tb[1]))
                if x < tb[2] + pad_x and x + w > tb[0] - pad_x and y < tb[3] + pad_y and y + h > tb[1] - pad_y:
                    in_light = True
                    break
            if in_light:
                continue

        # Lọc vị trí: Phải ở tầm lề đường (cy <= 0.62*H) hoặc treo cao (cy >= 0.08*H)
        if cy > 0.62 * h_img or cy < 0.08 * h_img:
            continue
        if (0.38 * w_img <= cx <= 0.62 * w_img) and (cy >= 0.38 * h_img):
            continue

        # Phân loại màu sắc lòng biển
        patch = img_cv[y:y+h, x:x+w]
        if patch.size == 0:
            continue

        b, g, r = patch[:, :, 0], patch[:, :, 1], patch[:, :, 2]
        total_px = float(patch.shape[0] * patch.shape[1])
        patch_hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)

        # 1. Nền xanh dương (P.130/P.131 cấm dừng đỗ)
        blue_cnt = np.sum((b > 75) & (r < 65))
        blue_ratio = blue_cnt / total_px

        # 2. Nền trắng phản quang (P.127 tốc độ hoặc biển cấm chung)
        white_cnt = np.sum((patch_hsv[:, :, 1] < 75) & (patch_hsv[:, :, 2] > 120))
        white_ratio = white_cnt / total_px

        # 3. Nét đen chữ số / biểu tượng
        dark_cnt = np.sum(patch_hsv[:, :, 2] < 85)
        dark_ratio = dark_cnt / total_px

        delta_v = int(np.max(patch_hsv[:, :, 2])) - int(np.min(patch_hsv[:, :, 2]))

        sign_type = None
        conf = 0.60
        if blue_ratio >= 0.15:
            sign_type = "no_stopping_or_parking"
            conf = min(0.95, round(0.55 + blue_ratio * 0.5, 2))
        elif white_ratio >= 0.08 and (dark_ratio >= 0.08 or delta_v >= 100):
            sign_type = "speed_limit_or_prohibition_sign"
            conf = min(0.95, round(circularity * 0.85, 2))
        elif delta_v >= 120 and circularity >= 0.65:
            sign_type = "prohibition_sign"
            conf = 0.55

        if sign_type:
            candidates.append({
                "type": sign_type,
                "conf": conf,
                "bbox": [x, y, x + w, y + h]
            })

    return candidates


def detect_overhead_cameras(img_cv, yolo_results, model_names):
    """Compatibility entry point: cameras must come from official CSGT/API sources."""
    return []


def calculate_sign_gps(cam_lat, cam_lng, heading, bbox, img_w, fov=75.0, distance_meters=6.0):
    x1, y1, x2, y2 = bbox
    center_x = (x1 + x2) / 2.0
    
    angle_offset = ((center_x - (img_w / 2.0)) / (img_w / 2.0)) * (fov / 2.0)
    bearing = (heading + angle_offset) % 360.0
    
    R = 6378137.0
    bearing_rad = math.radians(bearing)
    lat_rad = math.radians(cam_lat)
    lng_rad = math.radians(cam_lng)
    
    sign_lat_rad = math.asin(
        math.sin(lat_rad) * math.cos(distance_meters / R) +
        math.cos(lat_rad) * math.sin(distance_meters / R) * math.cos(bearing_rad)
    )
    sign_lng_rad = lng_rad + math.atan2(
        math.sin(bearing_rad) * math.sin(distance_meters / R) * math.cos(lat_rad),
        math.cos(distance_meters / R) - math.sin(lat_rad) * math.sin(sign_lat_rad)
    )
    
    return math.degrees(sign_lat_rad), math.degrees(sign_lng_rad), bearing


def valid_sign_feature(feature):
    if not isinstance(feature, dict) or not isinstance(feature.get("geometry"), dict) or not isinstance(feature.get("properties"), dict):
        return False
    geometry = feature["geometry"]
    point = geometry.get("coordinates")
    kind = feature["properties"].get("type", "")
    if not isinstance(kind, str) or not kind or any(word in kind.lower() for word in ("camera", "surveillance", "light", "signal", "đèn")):
        return False
    return (geometry.get("type") == "Point" and isinstance(point, list) and len(point) == 2
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in point)
            and abs(point[0]) <= 180 and abs(point[1]) <= 90)


def merge_sign_features(existing, incoming):
    merged = [feature for feature in existing if valid_sign_feature(feature)]
    for feature in incoming:
        if not valid_sign_feature(feature):
            continue
        lng, lat = feature["geometry"]["coordinates"]
        duplicate = False
        for accepted in merged:
            if accepted["properties"]["type"] != feature["properties"]["type"]:
                continue
            old_lng, old_lat = accepted["geometry"]["coordinates"]
            dlat, dlng = math.radians(lat - old_lat), math.radians(lng - old_lng)
            a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat)) * math.cos(math.radians(old_lat)) * math.sin(dlng / 2) ** 2
            meters = 6371000 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1 - a)))
            if meters < 15:
                duplicate = True
                break
        if not duplicate:
            merged.append(feature)
    return merged


def process_manifest(manifest_path, model_path="yolov8n.pt", output_dir="exports/web_streetview"):
    if not os.path.exists(manifest_path):
        print(f"[!] Không tìm thấy manifest: {manifest_path}")
        return []
        
    with open(manifest_path, "r", encoding="utf-8") as f:
        frames = json.load(f)
        
    if not isinstance(frames, list):
        raise ValueError("Manifest ảnh phải là một danh sách frame.")

    from ultralytics import YOLO
    print(f"[*] Đang tải mô hình YOLO ({model_path})...")
    model = YOLO(model_path)
    
    detected_signs = []
    
    for frame in frames:
        if not isinstance(frame, dict):
            continue
        img_path = frame.get("imagePath")
        if not isinstance(img_path, str) or not os.path.isfile(img_path):
            continue
        cam_lat, cam_lng = frame.get("lat"), frame.get("lng")
        heading, fov = frame.get("heading", 0), frame.get("fov", 75.0)
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
                   for v in (cam_lat, cam_lng, heading, fov)):
            continue
        if abs(cam_lat) > 90 or abs(cam_lng) > 180 or not 0 < fov < 180:
            continue
        img_cv = cv2.imread(img_path)
        if img_cv is None or img_cv.size == 0:
            print(f"[!] Bỏ qua ảnh không đọc được: {img_path}")
            continue
        img_h, img_w = img_cv.shape[:2]

        # 1. Chạy YOLO trước để trích xuất hộp giới hạn của các phương tiện (xe bus, ô tô, xe tải, xe máy)
        # và hộp đèn tín hiệu cần loại trừ khỏi các biển báo.
        results = model.predict(source=img_path, conf=0.15, verbose=False)
        vehicle_boxes = []
        traffic_light_boxes = []
        for res in (() if results is None else results):
            boxes = getattr(res, "boxes", None)
            if boxes is None:
                continue
            for box in boxes:
                cls_id = int(box.cls[0].item())
                conf = float(box.conf[0].item())
                label = model.names.get(cls_id, "") if isinstance(model.names, dict) else model.names[cls_id] if 0 <= cls_id < len(model.names) else ""
                bbox = box.xyxy[0].tolist()
                if len(bbox) != 4 or not all(math.isfinite(v) for v in bbox) or not math.isfinite(conf):
                    continue
                bbox = [max(0, min(img_w, bbox[0])), max(0, min(img_h, bbox[1])),
                        max(0, min(img_w, bbox[2])), max(0, min(img_h, bbox[3]))]
                if bbox[0] >= bbox[2] or bbox[1] >= bbox[3]:
                    continue

                # Ghi nhận các phương tiện giao thông để lọc bỏ vòng đỏ nằm trên thân xe
                if label in ["car", "bus", "truck", "motorcycle", "train"]:
                    vehicle_boxes.append(bbox)
                    continue

                # Loại bỏ hoàn toàn đèn tín hiệu giao thông / đèn đỏ và lưu bbox để chặn lọt qua OpenCV
                if cls_id == 9 or "light" in label.lower() or "traffic_signal" in label.lower():
                    traffic_light_boxes.append(bbox)
                    continue
                if "camera" in label.lower() or "surveillance" in label.lower():
                    continue

                # Nhận diện biển báo giao thông hoặc stop sign (Class 11)
                is_sign = ("sign" in label.lower()) or (cls_id == 11)
                if not is_sign:
                    continue

                bx_center = (bbox[0] + bbox[2]) / 2.0
                by_center = (bbox[1] + bbox[3]) / 2.0

                # Lọc vị trí lề đường cho biển YOLO: không nằm sát đất và không nằm giữa tim đường ở tầm thấp
                if by_center > 0.62 * img_h:
                    continue
                if (0.38 * img_w <= bx_center <= 0.62 * img_w) and (by_center >= 0.38 * img_h):
                    continue

                # Phân loại chuyên sâu biển báo Việt Nam:
                final_label = label
                x1, y1, x2, y2 = [int(v) for v in bbox]
                patch = img_cv[max(0, y1):min(img_h, y2), max(0, x1):min(img_w, x2)]
                if patch.size > 20:
                    b, r = patch[:, :, 0], patch[:, :, 2]
                    blue_cnt = np.sum((b > 75) & (r < 65))
                    blue_ratio = blue_cnt / float(patch.shape[0] * patch.shape[1])
                    if blue_ratio >= 0.15:
                        final_label = "no_stopping_or_parking"
                    elif cls_id == 11 or "stop" in label.lower():
                        final_label = "stop"

                sign_lat, sign_lng, bearing = calculate_sign_gps(
                    cam_lat, cam_lng, heading, bbox, img_w, fov=fov
                )

                sign_record = {
                    "type": final_label,
                    "confidence": round(conf, 3),
                    "latitude": sign_lat,
                    "longitude": sign_lng,
                    "bearing": round(bearing, 1),
                    "camera_latitude": cam_lat,
                    "camera_longitude": cam_lng,
                    "source_image": os.path.basename(img_path),
                    "google_maps_url": frame.get("url")
                }
                detected_signs.append(sign_record)
                print(f"  [+] Tìm thấy '{final_label}' ({conf:.2f}) -> Tọa độ biển báo: {sign_lat:.6f}, {sign_lng:.6f}")

        # 2. Phát hiện biển báo giao thông (P.127, P.130/P.131 cấm dừng đỗ, P.102 cấm đi ngược chiều, STOP)
        sign_candidates = detect_traffic_signs_and_cameras(img_cv, vehicle_boxes=vehicle_boxes, traffic_light_boxes=traffic_light_boxes)
        for cand in sign_candidates:
            bbox = cand["bbox"]
            sign_lat, sign_lng, bearing = calculate_sign_gps(
                cam_lat, cam_lng, heading, bbox, img_w, fov=fov
            )
            sign_record = {
                "type": cand["type"],
                "confidence": cand["conf"],
                "latitude": sign_lat,
                "longitude": sign_lng,
                "bearing": round(bearing, 1),
                "camera_latitude": cam_lat,
                "camera_longitude": cam_lng,
                "source_image": os.path.basename(img_path),
                "google_maps_url": frame.get("url")
            }
            detected_signs.append(sign_record)
            print(f"  [+] Tìm thấy biển báo '{cand['type']}' ({cand['conf']:.2f}) -> Tọa độ: {sign_lat:.6f}, {sign_lng:.6f}")

        # 3. Camera Phạt Nguội: Không lấy từ ảnh Street View (do ảnh cũ chưa cập nhật).
        # Toàn bộ dữ liệu Camera phạt nguội chỉ lấy từ nguồn API chính thức của CSGT / Bộ Công An.

    if output_dir:
        os.makedirs(output_dir, exist_ok=True)
    geojson_path = os.path.join(output_dir, "detected_traffic_signs.geojson")
    existing_features = []
    if os.path.exists(geojson_path):
        try:
            with open(geojson_path, "r", encoding="utf-8") as f:
                old_data = json.load(f)
                existing_features = old_data.get("features", []) if isinstance(old_data, dict) else []
                if not isinstance(existing_features, list):
                    existing_features = []
                existing_features = [feature for feature in existing_features if valid_sign_feature(feature)]
        except Exception:
            existing_features = []

    new_features = [
        {
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [s["longitude"], s["latitude"]]
            },
            "properties": {
                "type": s["type"],
                "confidence": s["confidence"],
                "bearing": s["bearing"],
                "source_image": s["source_image"],
                "google_maps_url": s["google_maps_url"]
            }
        }
        for s in detected_signs
    ]

    # Compare against all accepted signs, including this batch. Different sign types may share a pole.
    merged_features = merge_sign_features(existing_features, new_features)

    geojson = {
        "type": "FeatureCollection",
        "features": merged_features
    }
    
    with open(geojson_path, "w", encoding="utf-8") as f:
        json.dump(geojson, f, indent=2, ensure_ascii=False)
        
    print(f"\n[+] Đã hoàn thành nhận diện đợt này! Tìm thấy mới {len(detected_signs)} biển báo. Tổng tích lũy: {len(merged_features)} biển.")
    print(f"[+] Dữ liệu GeoJSON tọa độ biển báo đã lưu tại: {geojson_path}")
    return detected_signs


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", type=str, default="exports/web_streetview/captured_frames.json")
    parser.add_argument("--model", type=str, default="yolov8n.pt")
    parser.add_argument("--out", type=str, default="exports/web_streetview")
    args = parser.parse_args()

    process_manifest(args.manifest, model_path=args.model, output_dir=args.out)
