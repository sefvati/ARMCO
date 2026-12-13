#!/usr/bin/env python3
"""Reject technically valid but undersized radiator datasets before training."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def check_readiness(
    report: dict,
    min_train_positive: int = 10,
    min_val_positive: int = 4,
    min_train_boxes: int = 30,
    min_val_boxes: int = 8,
    min_total_images: int = 16,
) -> list[str]:
    """Return readiness failures using counts from audit_dataset.py."""
    thresholds = (
        min_train_positive, min_val_positive, min_train_boxes,
        min_val_boxes, min_total_images,
    )
    if any(type(value) is not int or value < 0 for value in thresholds):
        raise ValueError("Readiness thresholds must be non-negative integers.")
    if not isinstance(report, dict):
        return ["Dataset audit report must be a JSON object."]

    errors: list[str] = []
    if report.get("ready_for_training") is not True:
        errors.append("Dataset integrity audit did not pass.")

    raw_splits = report.get("splits")
    if not isinstance(raw_splits, list):
        raw_splits = []
        errors.append("Dataset audit report has no valid split list.")
    splits = {
        item.get("split"): item
        for item in raw_splits
        if isinstance(item, dict) and isinstance(item.get("split"), str)
    }
    train = splits.get("train", {})
    val = splits.get("val", {})
    totals = report.get("totals")
    if not isinstance(totals, dict):
        totals = {}
        errors.append("Dataset audit report has no valid totals object.")

    checks = (
        ("train positive images", train.get("positive_images", 0), min_train_positive),
        ("validation positive images", val.get("positive_images", 0), min_val_positive),
        ("train bounding boxes", train.get("boxes", 0), min_train_boxes),
        ("validation bounding boxes", val.get("boxes", 0), min_val_boxes),
        ("total images", totals.get("images", 0), min_total_images),
    )
    for label, actual, minimum in checks:
        if not isinstance(actual, int) or actual < minimum:
            errors.append(f"{label}: found {actual!r}; minimum required is {minimum}.")
    return errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audit_report", type=Path)
    parser.add_argument("--min-train-positive", type=int, default=10)
    parser.add_argument("--min-val-positive", type=int, default=4)
    parser.add_argument("--min-train-boxes", type=int, default=30)
    parser.add_argument("--min-val-boxes", type=int, default=8)
    parser.add_argument("--min-total-images", type=int, default=16)
    args = parser.parse_args()

    try:
        report = json.loads(args.audit_report.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Could not read dataset audit report: {exc}") from exc
    if not isinstance(report, dict):
        raise SystemExit("Dataset audit report must be a JSON object.")

    try:
        errors = check_readiness(
            report,
            args.min_train_positive,
            args.min_val_positive,
            args.min_train_boxes,
            args.min_val_boxes,
            args.min_total_images,
        )
    except ValueError as exc:
        parser.error(str(exc))

    if errors:
        print("Dataset is not ready for model training:")
        for error in errors:
            print(f"- {error}")
        print("Correct annotations and add independent images; training was not started.")
        raise SystemExit(1)

    print("Dataset passed integrity and minimum-size readiness checks.")


if __name__ == "__main__":
    main()
