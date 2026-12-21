"""Strict COCO polygon-instance dataset audit for ARMCO.

This validator checks annotation integrity only; it does not assess label quality
or prove that a model can recognize unseen object categories.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any


def _positive_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def audit_coco_instance(data: dict[str, Any], source: str = "dataset") -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return [f"{source}: root must be a JSON object"]

    images = data.get("images")
    categories = data.get("categories")
    annotations = data.get("annotations")
    if not isinstance(images, list) or not isinstance(categories, list) or not isinstance(annotations, list):
        return [f"{source}: images, categories, and annotations must all be arrays"]

    image_by_id: dict[int, dict[str, Any]] = {}
    for index, image in enumerate(images):
        if not isinstance(image, dict):
            errors.append(f"{source}: images[{index}] must be an object")
            continue
        image_id = image.get("id")
        if not isinstance(image_id, int) or isinstance(image_id, bool):
            errors.append(f"{source}: images[{index}].id must be an integer")
            continue
        if image_id in image_by_id:
            errors.append(f"{source}: duplicate image id {image_id}")
            continue
        image_by_id[image_id] = image
        if not isinstance(image.get("file_name"), str) or not image["file_name"].strip():
            errors.append(f"{source}: image {image_id} has no file_name")
        if not _positive_number(image.get("width")) or not _positive_number(image.get("height")):
            errors.append(f"{source}: image {image_id} needs positive width and height")

    category_ids: set[int] = set()
    for index, category in enumerate(categories):
        if not isinstance(category, dict):
            errors.append(f"{source}: categories[{index}] must be an object")
            continue
        category_id, name = category.get("id"), category.get("name")
        if not isinstance(category_id, int) or isinstance(category_id, bool):
            errors.append(f"{source}: categories[{index}].id must be an integer")
            continue
        if category_id in category_ids:
            errors.append(f"{source}: duplicate category id {category_id}")
        category_ids.add(category_id)
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{source}: category {category_id} has no name")

    annotation_ids: set[int] = set()
    for index, annotation in enumerate(annotations):
        prefix = f"{source}: annotations[{index}]"
        if not isinstance(annotation, dict):
            errors.append(f"{prefix} must be an object")
            continue
        annotation_id = annotation.get("id")
        if not isinstance(annotation_id, int) or isinstance(annotation_id, bool):
            errors.append(f"{prefix}.id must be an integer")
        elif annotation_id in annotation_ids:
            errors.append(f"{source}: duplicate annotation id {annotation_id}")
        else:
            annotation_ids.add(annotation_id)

        image_id = annotation.get("image_id")
        image = image_by_id.get(image_id) if isinstance(image_id, int) else None
        if image is None:
            errors.append(f"{prefix} references unknown image_id {image_id}")
        category_id = annotation.get("category_id")
        if not isinstance(category_id, int) or isinstance(category_id, bool) or category_id not in category_ids:
            errors.append(f"{prefix} references unknown or invalid category_id {category_id}")

        if annotation.get("iscrowd", 0) != 0:
            errors.append(f"{prefix} must be an individual instance (iscrowd=0)")
        segmentation = annotation.get("segmentation")
        if not isinstance(segmentation, list) or not segmentation:
            errors.append(f"{prefix} needs polygon segmentation; RLE/empty masks are not accepted by this validator")
        else:
            for polygon_index, polygon in enumerate(segmentation):
                if not isinstance(polygon, list) or len(polygon) < 6 or len(polygon) % 2:
                    errors.append(f"{prefix}.segmentation[{polygon_index}] must contain at least 3 x/y points")
                    continue
                coordinates = polygon
                if not all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
                           for value in coordinates):
                    errors.append(f"{prefix}.segmentation[{polygon_index}] contains non-finite coordinates")
                    continue
                xs, ys = coordinates[0::2], coordinates[1::2]
                if image and _positive_number(image.get("width")) and _positive_number(image.get("height")):
                    if min(xs) < 0 or min(ys) < 0 or max(xs) > image["width"] or max(ys) > image["height"]:
                        errors.append(f"{prefix}.segmentation[{polygon_index}] lies outside image bounds")

        bbox = annotation.get("bbox")
        if not isinstance(bbox, list) or len(bbox) != 4 or not all(_positive_number(v) for v in bbox[2:]):
            errors.append(f"{prefix}.bbox must be [x, y, positive_width, positive_height]")
        elif not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in bbox[:2]):
            errors.append(f"{prefix}.bbox x/y must be finite numbers")
        elif image and _positive_number(image.get("width")) and _positive_number(image.get("height")):
            x, y, width, height = bbox
            if x < 0 or y < 0 or x + width > image["width"] or y + height > image["height"]:
                errors.append(f"{prefix}.bbox lies outside image bounds")

        if not _positive_number(annotation.get("area")):
            errors.append(f"{prefix}.area must be positive")
        visibility = annotation.get("visibility")
        if visibility is not None and (
            not isinstance(visibility, (int, float)) or isinstance(visibility, bool)
            or not math.isfinite(visibility) or not 0 < visibility <= 1
        ):
            errors.append(f"{prefix}.visibility must be in (0, 1]")
        occlusion = annotation.get("occlusion_level")
        if occlusion is not None and (not isinstance(occlusion, str) or occlusion not in {"none", "partial", "heavy"}):
            errors.append(f"{prefix}.occlusion_level must be none, partial, or heavy")

    if not images:
        errors.append(f"{source}: no images found")
    if not categories:
        errors.append(f"{source}: no categories found")
    if not annotations:
        errors.append(f"{source}: no instance annotations found")
    return errors


def audit_split_leakage(train: dict[str, Any], validation: dict[str, Any]) -> list[str]:
    train_names = {
        image.get("file_name") for image in train.get("images", [])
        if isinstance(image, dict) and isinstance(image.get("file_name"), str)
    }
    validation_names = {
        image.get("file_name") for image in validation.get("images", [])
        if isinstance(image, dict) and isinstance(image.get("file_name"), str)
    }
    overlap = sorted(train_names & validation_names)
    return [f"train/validation leakage: {name}" for name in overlap]


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit ARMCO COCO instance-segmentation annotations.")
    parser.add_argument("--train", required=True, type=Path, help="COCO instances_train.json")
    parser.add_argument("--val", required=True, type=Path, help="COCO instances_val.json")
    args = parser.parse_args()
    errors: list[str] = []
    try:
        train, validation = load_json(args.train), load_json(args.val)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"Dataset read error: {exc}")
        return 2
    errors.extend(audit_coco_instance(train, str(args.train)))
    errors.extend(audit_coco_instance(validation, str(args.val)))
    errors.extend(audit_split_leakage(train, validation))
    if errors:
        print("\n".join(f"ERROR: {error}" for error in errors))
        print(f"Instance dataset audit failed with {len(errors)} issue(s).")
        return 1
    print(f"Instance dataset audit passed: train={len(train['annotations'])} instances, "
          f"val={len(validation['annotations'])} instances, "
          f"classes={len(train['categories'])}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
