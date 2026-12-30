"""Finds people in a frame. The only file that knows which detector is used.

    yolo11m.pt                        Ultralytics YOLO (AGPL-3.0: a closed product needs their licence)
    ustc-community/dfine-large-obj2coco-e25   a Hugging Face model or a local folder (D-FINE, RT-DETR: Apache-2.0)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

PERSON_NAMES = {"person", "pedestrian", "fullbody", "full_body", "full body", "people"}


def person_ids(names, override: list[int] | None = None) -> list[int]:
    if override:
        return override
    names = names if isinstance(names, dict) else dict(enumerate(names))
    ids = [int(i) for i, n in names.items() if str(n).lower() in PERSON_NAMES]
    if not ids:
        sys.exit(f"No person class found in the model. Classes: {names}. Pass --classes with the right id.")
    return ids


class Detector:
    """detector(frame) -> array (N, 5): x1, y1, x2, y2, confidence, in pixels of the frame."""

    def __init__(self, model: str, device: str | None = None, imgsz: int | None = None, conf: float | None = None,
                 classes: list[int] | None = None, agnostic: bool = False):
        self.name, self.agnostic = str(model), agnostic
        self.yolo = Path(self.name).suffix in (".pt", ".onnx", ".engine")
        # Defaults from the comparison in vision/README.md. The two families score confidence differently.
        self.imgsz = imgsz or (1280 if self.yolo else 960)
        self.conf = conf if conf is not None else (0.25 if self.yolo else 0.55)
        if self.yolo:
            try:
                from ultralytics import YOLO
            except ImportError:
                sys.exit("Install the detector first:  pip install ultralytics")
            self.device, self.model = device, YOLO(self.name)
            self.names = self.model.names
        else:
            try:
                import torch
                from transformers import AutoImageProcessor, AutoModelForObjectDetection
            except ImportError:
                sys.exit("Install the detector first:  pip install torch transformers")
            self.torch = torch
            self.device = f"cuda:{device}" if str(device).isdigit() else device or ("cuda:0" if torch.cuda.is_available() else "cpu")
            self.proc = AutoImageProcessor.from_pretrained(self.name)
            self.model = AutoModelForObjectDetection.from_pretrained(self.name).to(self.device).eval()
            self.names = self.model.config.id2label
        self.classes = person_ids(self.names, classes)

    def __call__(self, frame: np.ndarray) -> np.ndarray:
        if self.yolo:
            b = self.model.predict(frame, classes=self.classes, conf=self.conf, imgsz=self.imgsz, verbose=False,
                                   device=self.device, agnostic_nms=self.agnostic)[0].boxes
            return np.c_[b.xyxy.cpu().numpy(), b.conf.cpu().numpy()]
        h, w = frame.shape[:2]
        size = {"height": round(self.imgsz * min(1, h / w) / 32) * 32, "width": self.imgsz}
        x = self.proc(images=frame[:, :, ::-1].copy(), size=size, return_tensors="pt").to(self.device)
        with self.torch.inference_mode(), self.torch.autocast(self.device.split(":")[0], enabled=self.device != "cpu"):
            out = self.model(**x)
        r = self.proc.post_process_object_detection(out, target_sizes=[(h, w)], threshold=self.conf)[0]
        keep = np.isin(r["labels"].cpu().numpy(), self.classes)
        return np.c_[r["boxes"].float().cpu().numpy(), r["scores"].float().cpu().numpy()][keep]
