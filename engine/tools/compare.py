"""
Compares the engine with homr on a folder of upright photos.

    python compare.py HOMR_FOLDER ENGINE_PROGRAM MODEL_FOLDER PHOTO_FOLDER

Run it with the Python of a homr installation. Both sides use the same model
files on the processor, so any difference comes from our code. homr itself uses
the graphics chip on a Mac; --baseline shows how much that alone changes.
"""

import argparse
import contextlib
import io
import json
import subprocess
import sys
import tempfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("homr", type=Path)
parser.add_argument("engine", type=Path)
parser.add_argument("models", type=Path)
parser.add_argument("photos", type=Path)
parser.add_argument("--baseline", action="store_true", help="compare homr on the graphics chip with homr on the processor")
args = parser.parse_args()
sys.path.insert(0, str(args.homr))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
from homr import color_adjust, main  # noqa: E402
from homr.autocrop import autocrop_with_offset  # noqa: E402
from homr.model import BarLine, Note  # noqa: E402
from homr.resize import resize_image  # noqa: E402
from homr.segmentation import inference_segnet  # noqa: E402

ort.set_default_logger_severity(3)
gpu = None


def use_processor():
    model = object.__new__(inference_segnet.Segnet)
    model.model = ort.InferenceSession(str(args.models / "segmentation.onnx"), providers=["CPUExecutionProvider"])
    model.fp16, model.use_gpu, model.device_id = True, False, 0
    model.io_binding = model.model.io_binding()
    inference_segnet._segnet_inference = model


def run_homr(photo: Path):
    config = main.ProcessingConfig(False, False, False, False, -1, False, False, False, False)
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        image = color_adjust.apply_clahe(resize_image(autocrop_with_offset(cv2.imread(str(photo)))[0]))
        found = inference_segnet.inference(image, False, 8, 320, 320)
        try:
            multi = main.detect_staffs_in_image(str(photo), config)[0]
        except main.NoStaffDetectedError:
            multi = []
    staff, symbols, stems, heads, clefs = found
    systems = [
        {
            "certain": bool(m.certain),
            "staves": [
                {
                    "grand": s.is_grandstaff,
                    "grid": [[p.x, *p.y] for p in s.grid],
                    "barLines": [list(b.center) for b in s.symbols if isinstance(b, BarLine)],
                    "notes": [[*n.center, n.position] for n in s.symbols if isinstance(n, Note)],
                }
                for s in m.staffs
            ],
        }
        for m in multi
    ]
    return image, stems + 2 * heads + 3 * clefs + 4 * staff + 5 * symbols, systems


def run_engine(photo: Path):
    with tempfile.TemporaryDirectory() as folder:
        files = [f"{folder}/image.png", f"{folder}/classes.png"]
        done = subprocess.run([args.engine.absolute(), args.models, photo, *files], capture_output=True, text=True, check=True)
        image, classes = (cv2.imread(f, cv2.IMREAD_GRAYSCALE) for f in files)
    result = json.loads(done.stdout)
    return image, classes, result["systems"], result["seconds"]


def pair_up(a, b, distance):
    """Number of points that both lists have, within a distance and with equal further values."""
    left = [list(p) for p in b]
    count = 0
    for p in a:
        match = next((q for q in left if abs(p[0] - q[0]) <= distance and abs(p[1] - q[1]) <= distance and p[2:] == q[2:]), None)
        if match:
            left.remove(match)
            count += 1
    return count


def compare(name, one, two, seconds=None):
    (image1, classes1, systems1), (image2, classes2, systems2) = one, two
    same_size = image1.shape == image2.shape
    # The engine blanks noisy areas in its image, homr does so in a copy.
    grey = np.abs(image1.astype(int) - image2)[image2 > 0].max(initial=0) if same_size else "size differs"
    pixels = 100 * np.mean(classes1 != classes2) if same_size else 100
    shape1, shape2 = ([[(s["grand"], m["certain"]) for s in m["staves"]] for m in x] for x in (systems1, systems2))
    text = f"{name}: grey differs by {grey}, {pixels:.3f}% of pixel classes differ, "
    ok = shape1 == shape2
    if ok:
        worst, places, total = 0.0, 0, 0
        notes, bars = [0, 0, 0], [0, 0, 0]
        for m1, m2 in zip(systems1, systems2):
            for s1, s2 in zip(m1["staves"], m2["staves"]):
                g1, g2 = ({p[0]: p[1:] for p in s["grid"]} for s in (s1, s2))
                shared = g1.keys() & g2.keys()
                places += len(shared)
                total += len(g1.keys() | g2.keys())
                worst = max([worst, *(np.abs(np.subtract(g1[x], g2[x])).max() for x in shared)])
                for counts, key in ((notes, "notes"), (bars, "barLines")):
                    counts[0] += pair_up(s1[key], s2[key], 1)
                    counts[1] += len(s1[key])
                    counts[2] += len(s2[key])
        text += f"systems equal ({len(shape1)}), {places}/{total} places along the staves shared, lines at most {worst:.2f} px apart, "
        text += f"notes {notes[0]} equal of {notes[1]} and {notes[2]}, bar lines {bars[0]} of {bars[1]} and {bars[2]}"
    else:
        text += f"SYSTEMS DIFFER: {[len(s) for s in shape1]} and {[len(s) for s in shape2]}"
    print(text + (f", engine {seconds:.1f} s" if seconds else ""), flush=True)
    return ok


photos = sorted(p for p in args.photos.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png") and "_teaser" not in p.name)
all_ok = True
for photo in photos:
    use_processor()
    reference = run_homr(photo)
    if args.baseline:
        gpu = gpu or inference_segnet.Segnet(True)
        inference_segnet._segnet_inference = gpu
        other = run_homr(photo)
        all_ok &= compare(photo.name, reference, other)
    else:
        *other, seconds = run_engine(photo)
        all_ok &= compare(photo.name, reference, other, seconds)
sys.exit(0 if all_ok else 1)
