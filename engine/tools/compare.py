"""
Compares the engine with homr on a folder of upright photos.

    python compare.py HOMR_FOLDER ENGINE_PROGRAM MODEL_FOLDER PHOTO_FOLDER

Run it with the Python of a homr installation. Both sides use the same model
files on the processor, so any difference comes from our code. homr itself uses
the graphics chip on a Mac; --baseline shows how much that alone changes.
"""

import argparse
import contextlib
import difflib
import io
import os
import re
import json
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

os.environ["ORT_DISABLE_TELEMETRY"] = "1"  # ONNX Runtime reports usage to Microsoft otherwise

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
from homr import color_adjust, main, staff_parsing  # noqa: E402
from homr.autocrop import autocrop_with_offset  # noqa: E402
from homr.model import BarLine, Note  # noqa: E402
from homr.resize import resize_image  # noqa: E402
from homr.segmentation import inference_segnet  # noqa: E402

ort.set_default_logger_severity(3)

# The engine looks at one tile of the page at a time to save memory, homr at
# eight. That alone changes the rounding and a few pixels, so use one here too.
homr_inference = inference_segnet.inference
inference_segnet.inference = lambda image, use_gpu_inference, batch_size, step_size, win_size: homr_inference(
    image, use_gpu_inference, 1, step_size, win_size
)
gpu = None


def use_processor():
    model = object.__new__(inference_segnet.Segnet)
    model.model = ort.InferenceSession(str(args.models / "segmentation.onnx"), providers=["CPUExecutionProvider"])
    model.fp16, model.use_gpu, model.device_id = True, False, 0
    model.io_binding = model.model.io_binding()
    inference_segnet._segnet_inference = model


class Page:
    """What one side found on a page, step by step."""

    def __init__(self, image, classes, systems, staff_images, symbols, score):
        self.image, self.classes, self.systems = image, classes, systems
        self.staff_images, self.symbols, self.score = staff_images, symbols, score


def run_homr(photo: Path) -> Page:
    config = main.ProcessingConfig(False, False, False, False, -1, False, False, False, False)
    recorded = []
    original = staff_parsing.parse_staff_image
    prepare = staff_parsing.prepare_staff_image
    pictures = []

    def prepare_and_record(*a, **k):
        result = prepare(*a, **k)
        pictures.append(result[0])
        return result

    def parse_and_record(debug, index, staff, *a, **k):
        result = original(debug, index, staff, *a, **k)
        recorded.append((staff.min_y, pictures[-1], [str(s) for s in result]))
        return result

    staff_parsing.prepare_staff_image, staff_parsing.parse_staff_image = prepare_and_record, parse_and_record
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            image = color_adjust.apply_clahe(resize_image(autocrop_with_offset(cv2.imread(str(photo)))[0]))
            staff, symbols, stems, heads, clefs = inference_segnet.inference(image, False, 1, 320, 320)
            multi, score = [], None
            with contextlib.suppress(main.NoStaffDetectedError):
                multi, page, debug, _, _, to_photo = main.detect_staffs_in_image(str(photo), config)
                transformer = main.Config()
                transformer.use_gpu_inference = False
                parts = main.parse_staffs(debug, main.repair_systems(debug, multi), page, transformer, page_to_input_image=to_photo)
                score = main.generate_xml(main.XmlGeneratorArguments(), parts, "")
    finally:
        staff_parsing.prepare_staff_image, staff_parsing.parse_staff_image = prepare, original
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
    recorded.sort(key=lambda r: r[0])  # homr reads part by part, the engine from top to bottom
    lines = [line for r in recorded for line in [*r[2], "newline"]]
    return Page(image, stems + 2 * heads + 3 * clefs + 4 * staff + 5 * symbols, systems, [r[1] for r in recorded], lines, score)


def run_engine(photo: Path) -> tuple[Page, float]:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)
        done = subprocess.run(
            [args.engine.absolute(), args.models, photo, path / "score.musicxml", folder], capture_output=True, text=True, check=False
        )
        if not done.stdout:
            raise RuntimeError(done.stderr)
        result = json.loads(done.stdout)
        if not result["systems"]:
            return Page(None, None, [], [], [], None), result["seconds"]
        if done.returncode:
            raise RuntimeError(done.stderr)
        read = lambda name: cv2.imread(str(path / name), cv2.IMREAD_GRAYSCALE)  # noqa: E731
        count = len(list(path.glob("staff*.png")))
        score = ET.parse(path / "score.musicxml", ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))).getroot()
        page = Page(
            read("image.png"), read("classes.png"), result["systems"], [read(f"staff{i}.png") for i in range(count)],
            (path / "symbols.txt").read_text().splitlines(), score,
        )
        return page, float(done.stderr.split()[-2])


def split_positions(score):
    """The bars without their comments, and the positions on the photo from those comments."""
    texts = [ET.tostring(m, encoding="unicode").strip() for m in score.iter("measure")]
    positions = [[int(n) for n in re.findall(r"-?\d+", p)] for t in texts for p in re.findall(r"<!-- imgpos:(.*?)-->", t)]
    return [re.sub(r"<!--.*?-->", "", t) for t in texts], positions


def compare_reading(one: Page, two: Page) -> tuple[bool, str]:
    if len(one.staff_images) != len(two.staff_images):
        return False, f"STAVES READ: {len(one.staff_images)} and {len(two.staff_images)}"
    worst = max((int(np.abs(a.astype(int) - b).max()) for a, b in zip(one.staff_images, two.staff_images)), default=0)
    differing = sum(1 for tag, *_ in difflib.SequenceMatcher(None, one.symbols, two.symbols, autojunk=False).get_opcodes() if tag != "equal")
    (bars1, positions1), (bars2, positions2) = split_positions(one.score), split_positions(two.score)
    heads = [ET.tostring(s.find("part-list")).strip() for s in (one.score, two.score)]
    equal = sum(a == b for a, b in zip(bars1, bars2))
    text = f"staff pictures differ by at most {worst}, {len(one.symbols)} symbols read with {differing} differences, "
    # Positions come from the model's inner values, which vary a little with the version of ONNX Runtime.
    moved = np.abs(np.subtract(positions1, positions2)).max(initial=0) if len(positions1) == len(positions2) else np.inf
    text += f"MusicXML bars {equal} equal of {len(bars1)} and {len(bars2)}, note positions at most {moved} px apart"
    ok = moved <= 20 and differing == 0 and equal == len(bars1) == len(bars2) and heads[0] == heads[1]
    return ok, text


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


def compare(name, one: Page, two: Page, seconds=None):
    if not one.systems and not two.systems:
        print(f"{name}: no staves found by either", flush=True)
        return True
    same_size = two.image is not None and one.image.shape == two.image.shape
    # The engine blanks noisy areas in its image, homr does so in a copy.
    grey = np.abs(one.image.astype(int) - two.image)[two.image > 0].max(initial=0) if same_size else "size differs"
    pixels = 100 * np.mean(one.classes != two.classes) if same_size else 100
    shape1, shape2 = ([[(s["grand"], m["certain"]) for s in m["staves"]] for m in x.systems] for x in (one, two))
    text = f"{name}: grey differs by {grey}, {pixels:.3f}% of pixel classes differ, "
    ok = shape1 == shape2
    if ok:
        worst, places, total = 0.0, 0, 0
        notes, bars = [0, 0, 0], [0, 0, 0]
        for m1, m2 in zip(one.systems, two.systems):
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
        text += f"notes {notes[0]} equal of {notes[1]} and {notes[2]}, bar lines {bars[0]} of {bars[1]} and {bars[2]}, "
        ok, reading = compare_reading(one, two)
        text += reading
    else:
        text += f"SYSTEMS DIFFER: {[len(s) for s in shape1]} and {[len(s) for s in shape2]}"
    print(("same       " if ok else "DIFFERENT  ") + text + (f", engine {seconds:.1f} s" if seconds else ""), flush=True)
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
        other, seconds = run_engine(photo)
        all_ok &= compare(photo.name, reference, other, seconds)
sys.exit(0 if all_ok else 1)
