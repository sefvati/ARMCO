import unittest

from ai.model_qa.audit_instance_dataset import audit_coco_instance, audit_split_leakage


def sample_dataset(file_name="line/frame-001.jpg"):
    return {
        "images": [{"id": 1, "file_name": file_name, "width": 100, "height": 80}],
        "categories": [{"id": 1, "name": "part"}],
        "annotations": [{
            "id": 1, "image_id": 1, "category_id": 1,
            "segmentation": [[10, 10, 40, 10, 40, 50, 10, 50]],
            "bbox": [10, 10, 30, 40], "area": 1200, "iscrowd": 0,
            "visibility": 0.65, "occlusion_level": "partial",
        }],
    }


class InstanceDatasetAuditTests(unittest.TestCase):
    def test_accepts_valid_visible_partial_instance(self):
        self.assertEqual(audit_coco_instance(sample_dataset()), [])

    def test_rejects_empty_or_invalid_polygon(self):
        data = sample_dataset()
        data["annotations"][0]["segmentation"] = [[1, 2, 3, 4]]
        self.assertTrue(any("at least 3 x/y points" in x for x in audit_coco_instance(data)))

    def test_rejects_annotation_referencing_missing_image(self):
        data = sample_dataset()
        data["annotations"][0]["image_id"] = 99
        self.assertTrue(any("unknown image_id" in x for x in audit_coco_instance(data)))

    def test_rejects_crowd_annotation(self):
        data = sample_dataset()
        data["annotations"][0]["iscrowd"] = 1
        self.assertTrue(any("individual instance" in x for x in audit_coco_instance(data)))

    def test_rejects_polygon_outside_image(self):
        data = sample_dataset()
        data["annotations"][0]["segmentation"] = [[10, 10, 140, 10, 40, 50]]
        self.assertTrue(any("outside image bounds" in x for x in audit_coco_instance(data)))

    def test_rejects_invalid_visibility_and_occlusion_level(self):
        data = sample_dataset()
        data["annotations"][0]["visibility"] = 1.4
        data["annotations"][0]["occlusion_level"] = "invisible"
        errors = audit_coco_instance(data)
        self.assertTrue(any("visibility" in x for x in errors))
        self.assertTrue(any("occlusion_level" in x for x in errors))

    def test_rejects_duplicate_ids(self):
        data = sample_dataset()
        data["images"].append(dict(data["images"][0]))
        data["annotations"].append(dict(data["annotations"][0]))
        errors = audit_coco_instance(data)
        self.assertTrue(any("duplicate image id" in x for x in errors))
        self.assertTrue(any("duplicate annotation id" in x for x in errors))

    def test_detects_same_image_in_train_and_validation(self):
        errors = audit_split_leakage(sample_dataset(), sample_dataset())
        self.assertEqual(len(errors), 1)
        self.assertIn("leakage", errors[0])


if __name__ == "__main__":
    unittest.main()
