import unittest

from ai.model_qa.check_training_readiness import check_readiness


def report(train_positive=12, val_positive=5, train_boxes=42, val_boxes=12, images=20, ready=True):
    return {
        "ready_for_training": ready,
        "splits": [
            {"split": "train", "positive_images": train_positive, "boxes": train_boxes},
            {"split": "val", "positive_images": val_positive, "boxes": val_boxes},
        ],
        "totals": {"images": images},
    }


class TrainingReadinessTests(unittest.TestCase):
    def test_accepts_dataset_above_all_thresholds(self):
        self.assertEqual(check_readiness(report()), [])

    def test_rejects_small_validation_split(self):
        errors = check_readiness(report(val_positive=2, val_boxes=2, images=11))
        self.assertTrue(any("validation positive images" in item for item in errors))
        self.assertTrue(any("validation bounding boxes" in item for item in errors))
        self.assertTrue(any("total images" in item for item in errors))

    def test_rejects_too_few_training_positives(self):
        errors = check_readiness(report(train_positive=7))
        self.assertTrue(any("train positive images" in item for item in errors))

    def test_rejects_failed_integrity_audit(self):
        errors = check_readiness(report(ready=False))
        self.assertIn("Dataset integrity audit did not pass.", errors)

    def test_rejects_negative_thresholds(self):
        with self.assertRaises(ValueError):
            check_readiness(report(), min_val_positive=-1)


if __name__ == "__main__":
    unittest.main()
