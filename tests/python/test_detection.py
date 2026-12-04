import importlib.util
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import cv2
import numpy as np

spec = importlib.util.spec_from_file_location("detection", Path(__file__).parents[2] / "scripts/detect_from_captured.py")
detection = importlib.util.module_from_spec(spec)
spec.loader.exec_module(detection)


def feature(kind="stop", lng=105, lat=21):
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lng, lat]}, "properties": {"type": kind}}


class DetectionTests(unittest.TestCase):
    def test_invalid_image_is_ignored(self):
        for image in (None, np.empty((0, 0, 3), dtype=np.uint8), np.zeros((20, 20), dtype=np.uint8)):
            self.assertEqual(detection.detect_traffic_signs_and_cameras(image), [])

    def test_partially_overlapping_signal_box_excludes_red_contour(self):
        image = np.full((400, 600, 3), 255, dtype=np.uint8)
        cv2.circle(image, (80, 100), 22, (0, 0, 255), -1)
        cv2.circle(image, (80, 100), 16, (255, 255, 255), -1)
        cv2.putText(image, "5", (71, 109), cv2.FONT_HERSHEY_SIMPLEX, .7, (0, 0, 0), 2)
        self.assertTrue(detection.detect_traffic_signs_and_cameras(image))
        self.assertEqual(detection.detect_traffic_signs_and_cameras(image, traffic_light_boxes=[[100, 75, 120, 125]]), [])

    def test_cameras_are_never_inferred_from_images(self):
        self.assertEqual(detection.detect_overhead_cameras(np.zeros((400, 600, 3), dtype=np.uint8), SimpleNamespace(boxes=[]), {}), [])

    def test_batch_deduplication_preserves_different_signs_at_same_pole(self):
        merged = detection.merge_sign_features([], [feature(), feature(lng=105.00001), feature("give_way")])
        self.assertEqual([f["properties"]["type"] for f in merged], ["stop", "give_way"])

    def test_merge_excludes_malformed_and_disallowed_old_features(self):
        self.assertEqual(detection.merge_sign_features([None, {}, feature("speed_camera"), feature("traffic_signals"), feature(lng=float("nan"))], [feature()]), [feature()])

    def test_unreadable_frame_skips_model_and_none_boxes_are_supported(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bad = root / "broken.png"
            bad.write_bytes(b"not an image")
            valid = root / "valid.png"
            cv2.imwrite(str(valid), np.full((400, 600, 3), 255, dtype=np.uint8))
            manifest = root / "frames.json"
            manifest.write_text(json.dumps([None, {}, {"imagePath": str(bad), "lat": 21, "lng": 105}, {"imagePath": str(valid), "lat": 21, "lng": 105}]))
            model = SimpleNamespace(names={}, predict=Mock(return_value=[SimpleNamespace(boxes=None)]))
            with patch.dict("sys.modules", {"ultralytics": SimpleNamespace(YOLO=Mock(return_value=model))}):
                self.assertEqual(detection.process_manifest(str(manifest), output_dir=tmp), [])
            model.predict.assert_called_once_with(source=str(valid), conf=.15, verbose=False)
            self.assertEqual(json.loads((root / "detected_traffic_signs.geojson").read_text())["features"], [])

    def test_yolo_class_9_never_becomes_a_sign(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            image = root / "signal.png"
            cv2.imwrite(str(image), np.full((400, 600, 3), 255, dtype=np.uint8))
            manifest = root / "frames.json"
            manifest.write_text(json.dumps([{"imagePath": str(image), "lat": 21, "lng": 105}]))
            box = SimpleNamespace(cls=np.array([9]), conf=np.array([.9]), xyxy=np.array([[50, 50, 100, 100]]))
            model = SimpleNamespace(names={9: "speed sign"}, predict=Mock(return_value=[SimpleNamespace(boxes=[box])]))
            with patch.dict("sys.modules", {"ultralytics": SimpleNamespace(YOLO=Mock(return_value=model))}):
                self.assertEqual(detection.process_manifest(str(manifest), output_dir=tmp), [])


if __name__ == "__main__":
    unittest.main()
