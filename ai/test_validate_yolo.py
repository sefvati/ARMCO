"""Unit tests for YOLO validation guards and deployment metrics gate."""

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from ai.validate_yolo import validate_options, validate_metrics


class ValidateOptionsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.model = self.root / "best.pt"
        self.data = self.root / "dataset.yaml"
        self.model.write_bytes(b"checkpoint")
        self.data.write_text("names: [radiator]\n", encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_accepts_existing_inputs_and_valid_dimensions(self):
        validate_options(self.model, self.data, 640, 8)

    def test_rejects_missing_model(self):
        with self.assertRaises(SystemExit):
            validate_options(self.root / "missing.pt", self.data, 640, 8)

    def test_rejects_missing_dataset_yaml(self):
        with self.assertRaises(SystemExit):
            validate_options(self.model, self.root / "missing.yaml", 640, 8)

    def test_rejects_too_small_image_size(self):
        with self.assertRaises(SystemExit):
            validate_options(self.model, self.data, 16, 8)

    def test_rejects_non_positive_batch(self):
        with self.assertRaises(SystemExit):
            validate_options(self.model, self.data, 640, 0)

    def test_rejects_out_of_range_threshold(self):
        with self.assertRaises(SystemExit):
            validate_options(self.model, self.data, 640, 8, min_map50=1.1)


class ValidationMetricsTests(unittest.TestCase):
    def metrics(self, **overrides):
        values = {"mp": 0.9, "mr": 0.85, "map50": 0.82, "map": 0.61}
        values.update(overrides)
        return SimpleNamespace(**values)

    def test_accepts_metrics_above_gate(self):
        self.assertEqual(validate_metrics(self.metrics())["map50"], 0.82)

    def test_rejects_missing_metrics(self):
        with self.assertRaisesRegex(SystemExit, "no box metrics"):
            validate_metrics(None)

    def test_rejects_low_recall(self):
        with self.assertRaisesRegex(SystemExit, "Recall"):
            validate_metrics(self.metrics(mr=0.5))

    def test_rejects_low_map50(self):
        with self.assertRaisesRegex(SystemExit, "mAP@0.50"):
            validate_metrics(self.metrics(map50=0.4))

    def test_rejects_non_finite_metrics(self):
        with self.assertRaisesRegex(SystemExit, "Invalid validation metric"):
            validate_metrics(self.metrics(map50=float("nan")))


if __name__ == "__main__":
    unittest.main()
