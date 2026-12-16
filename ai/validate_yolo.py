#!/usr/bin/env python3
"""Evaluate a trained radiator detector on the dataset validation split."""

from __future__ import annotations

import argparse
from pathlib import Path


def validate_options(model_path: Path, data_path: Path, imgsz: int, batch: int, min_map50: float = 0.70, min_recall: float = 0.80) -> None:
    """Fail early on invalid paths and inference dimensions."""
    if not model_path.is_file():
        raise SystemExit(f"Model checkpoint not found: {model_path}")
    if not data_path.is_file():
        raise SystemExit(f"Dataset YAML not found: {data_path}")
    if imgsz < 32:
        raise SystemExit("imgsz must be at least 32.")
    if batch < 1:
        raise SystemExit("batch must be at least 1.")
    if not 0 <= min_map50 <= 1 or not 0 <= min_recall <= 1:
        raise SystemExit("min_map50 and min_recall must be between 0 and 1.")


def validate_metrics(box, min_map50: float = 0.70, min_recall: float = 0.80) -> dict[str, float]:
    """Require finite detector metrics before an ONNX model can be published."""
    import math
    if box is None:
        raise SystemExit("Validation produced no box metrics; refusing model publication.")
    values = {"precision": float(box.mp), "recall": float(box.mr), "map50": float(box.map50), "map": float(box.map)}
    for name, value in values.items():
        if not math.isfinite(value) or not 0 <= value <= 1:
            raise SystemExit("Invalid validation metric {}={!r}; refusing model publication.".format(name, value))
    failures = []
    if values["map50"] < min_map50:
        failures.append("mAP@0.50 {:.4f} < required {:.4f}".format(values["map50"], min_map50))
    if values["recall"] < min_recall:
        failures.append("Recall {:.4f} < required {:.4f}".format(values["recall"], min_recall))
    if failures:
        raise SystemExit("Validation gate failed; model will not be exported or published: " + "; ".join(failures))
    return values


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path, help="Trained best.pt checkpoint.")
    parser.add_argument("--data", type=Path, default=Path("ai/dataset.yaml"))
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="")
    parser.add_argument("--split", choices=("val", "test"), default="val")
    parser.add_argument("--min-map50", type=float, default=0.70)
    parser.add_argument("--min-recall", type=float, default=0.80)
    args = parser.parse_args()

    model_path = args.model.expanduser().resolve()
    data_path = args.data.expanduser().resolve()
    validate_options(model_path, data_path, args.imgsz, args.batch, args.min_map50, args.min_recall)

    try:
        from ultralytics import YOLO
    except ImportError as exc:
        raise SystemExit("Install dependencies with: pip install -r ai/requirements-train.txt") from exc

    model = YOLO(str(model_path))
    options = {
        "data": str(data_path),
        "imgsz": args.imgsz,
        "batch": args.batch,
        "split": args.split,
        "plots": True,
        "verbose": True,
    }
    if args.device:
        options["device"] = args.device
    metrics = model.val(**options)

    values = validate_metrics(getattr(metrics, "box", None), args.min_map50, args.min_recall)
    print("\nRadiator detector validation metrics")
    print("Precision:       {:.4f}".format(values["precision"]))
    print("Recall:          {:.4f}".format(values["recall"]))
    print("mAP@0.50:        {:.4f}".format(values["map50"]))
    print("mAP@0.50:0.95:   {:.4f}".format(values["map"]))
    print("\nValidation gate passed. Independent, correctly annotated validation data is still required.")


if __name__ == "__main__":
    main()
