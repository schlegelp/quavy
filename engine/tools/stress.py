"""
Looks for differences between the engine and homr on made-up input.

    python stress.py HOMR_FOLDER REPLAY_PROGRAM MODEL_FOLDER TRACE_FOLDER [--cases 500] [--seed 1]

Real pages rarely contain hidden staves, long rests or unmarked triplets. This
takes the symbols read from a real page (a trace folder of clefcatch-engine),
alters them at random, and compares the MusicXML of both programs.
"""

import argparse
import contextlib
import io
import os
import random
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

os.environ["ORT_DISABLE_TELEMETRY"] = "1"  # ONNX Runtime reports usage to Microsoft otherwise

parser = argparse.ArgumentParser()
parser.add_argument("homr", type=Path)
parser.add_argument("replay", type=Path)
parser.add_argument("models", type=Path)
parser.add_argument("traces", type=Path)
parser.add_argument("--cases", type=int, default=500)
parser.add_argument("--seed", type=int, default=1)
args = parser.parse_args()
sys.path.insert(0, str(args.homr))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
from homr import main, number_recognition, staff_parsing  # noqa: E402
from homr.bounding_boxes import RotatedBoundingBox  # noqa: E402
from homr.model import BarLine, MultiStaff, Staff, StaffPoint  # noqa: E402
from homr.system_repair import repair_systems  # noqa: E402
from homr.transformer.vocabulary import EncodedSymbol, Vocabulary, is_upper_or_has_no_position  # noqa: E402

ort.set_default_logger_severity(3)
rng = random.Random(args.seed)
words = Vocabulary()
pages = [p.read_text().split("newline\n") for p in sorted(args.traces.glob("**/symbols.txt"))]
real_staves = [s.splitlines() for page in pages for s in page if s.strip()]
pictures = sorted(args.traces.glob("**/staff*.png"))
usual_notes = [f"{kind}_{n}{dot}" for kind in ("note", "rest") for n in (1, 2, 4, 8, 16, 32, 6, 12, 24, 20) for dot in ("", ".")]
# homr writes a grace note of length 0 as a double whole note, the engine as a whole note. Neither makes sense.
odd_notes = [r for r in words.rhythm if r.startswith(("note", "rest")) and "_0G" not in r]
signs = [r for r in words.rhythm if not r.startswith(("note", "rest", "PAD", "BOS", "EOS", "chord"))]


def random_symbol(position: str) -> str:
    kind = rng.random()
    if kind < 0.15:
        rhythm = rng.choice(signs)
        has_place = rhythm.startswith(("clef", "dynamic", "octaveShift"))
        return f"{rhythm} . . {'_' if has_place else '.'} . {position if has_place else '.'}"
    rhythm = rng.choice(usual_notes) if kind < 0.93 else rng.choice(odd_notes)
    if kind < 0.18 and position == "upper":
        return f"rest_{rng.randint(2, 14)}m _ _ _ _ upper"
    if rhythm.startswith("rest"):
        return f"{rhythm} _ _ _ _ {position}"
    pitch = rng.choice("CDEFGAB") + str(rng.randint(2, 6))
    return f"{rhythm} {pitch} {rng.choice(list(words.lift)[1:])} {rng.choice(list(words.articulation)[1:])} {rng.choice(list(words.slur)[1:])} {position}"


def altered_staff(is_grand: bool) -> list[str]:
    lines = list(rng.choice(real_staves))
    start = rng.randrange(max(1, len(lines) - 20)) if rng.random() < 0.3 else 0
    lines = lines[start : start + rng.randint(5, 80)]
    if rng.random() < 0.15:  # unmarked triplets: note values become plain
        lines = [line.replace("_12 ", "_8 ").replace("_24 ", "_16 ") for line in lines]
    result = []
    for line in lines:
        what = rng.random()
        position = line.split()[5]
        if what < 0.03:
            continue
        if what < 0.06:
            result.append(random_symbol(position if position != "." else "upper"))
        elif what < 0.09:
            parts = line.split()
            if parts[0].startswith(("note", "rest")):
                parts[0] = parts[0].split("_")[0] + "_" + rng.choice(usual_notes).split("_")[1]
                line = " ".join(parts)
        elif what < 0.11:
            result.append(line)
        elif what < 0.12:
            result.append("chord . . . . .")
        result.append(line)
    if not is_grand:
        result = [r for r in result if not r.split()[5].startswith("lower")] or ["note_4 C4 _ _ _ upper"]
    return result


def to_symbol(line: str) -> EncodedSymbol:
    rhythm, pitch, lift, articulation, slur, position, *place = line.split()
    return EncodedSymbol(rhythm, pitch, lift, articulation, slur, position, np.array([float(p) for p in place], np.float32) if place else None)


def make_staff(grand, start, end, top, unit, gap, bars=()):
    lines = [top + i * unit for i in range(5)] + ([top + 4 * unit + gap + i * unit for i in range(5)] if grand else [])
    staff = Staff([StaffPoint(x, list(lines), 0) for x in range(start, end + 1, 10)])
    staff.is_grandstaff = bool(grand)
    for x in bars:
        staff.add_symbol(BarLine(RotatedBoundingBox(((x, top), (2, 40), 0), np.array([])), (x, top)))
    return staff


def staves_case():
    """A page of random systems. Most follow one layout, some differ or were grouped wrongly."""
    layout = rng.choice([[1], [1], [0], [0, 1], [0, 1], [0, 0], [0, 0, 1], [1, 0], [0, 0, 0, 0], [1, 1]])
    text, rows, symbols, top = ["case staves"], [], {}, 100.0
    for _ in range(rng.randint(1, 6)):
        staves = [s for s in layout if len(layout) == 1 or rng.random() > 0.08] or layout
        if rng.random() < 0.1:
            staves = [part for s in staves for part in ([0, 0] if s else [0])]
        groups, group = [], []
        for s in staves:
            group.append(s)
            if rng.random() < 0.08:
                groups.append(group)
                group = []
        groups += [group] if group else []
        for g in groups:
            certain = rng.random() < 0.3 and len(g) > 1
            text.append(f"system {int(certain)}")
            row = []
            for grand in g:
                start, end, unit, gap = rng.choice([50, 50, 60, 150]), rng.choice([1800, 1800, 1700, 900]), rng.choice([9.0, 10.0]), rng.choice([60.0, 70.0, 90.0])
                text.append(f"staff {grand} {start} {end} {top} {unit} {gap} 0")
                symbols[top] = altered_staff(bool(grand))
                text += symbols[top]
                row.append(make_staff(grand, start, end, top, unit, gap))
                top += 4 * unit + (gap + 4 * unit if grand else 0) + rng.choice([60.0, 80.0, 100.0, 150.0])
            rows.append(MultiStaff(row, [], certain))
    return "\n".join([*text, "end"]) + "\n", (rows, symbols)


def staves_with_homr(case):
    rows, symbols = case
    debug = type("Debug", (), {"debug": False, "write_bounding_boxes_alternating_colors": lambda *_: None})()
    rows = repair_systems(debug, rows)
    layout = "layout" + "".join(" |" + "".join(f" {int(s.is_grandstaff)}:{s.min_y:g}" for s in r.staffs) for r in rows)

    def read(_debug, _index, staff, *_):
        lines = symbols[max(t for t in symbols if t <= staff.min_y)]
        found = [to_symbol(line) for line in lines]
        return found if staff.is_grandstaff else [s for s in found if is_upper_or_has_no_position(s.position)]

    staff_parsing.parse_staff_image = read
    root = main.generate_xml(main.XmlGeneratorArguments(), staff_parsing.parse_staffs(debug, rows, None, main.default_config), "")
    return [layout, *shape(root)]


def shape(root):
    return [ET.tostring(root.find("part-list")).decode()] + [ET.tostring(m).decode().strip() for m in root.iter("measure")]


def numbers_case():
    """Random rests and time signatures over the picture of a real staff."""
    path = rng.choice(pictures)
    unit, top = rng.uniform(8, 16), rng.uniform(60, 120)
    bars = sorted(rng.uniform(100, 1200) for _ in range(rng.randint(0, 6)))
    lines = []
    for _ in range(rng.randint(2, 7)):
        place = lambda: f"{rng.uniform(20, 1250):.3f} {rng.uniform(50, 200):.3f}"  # noqa: E731
        if rng.random() < 0.3:
            lines.append(f"timeSignature/{rng.choice([2, 4, 8])} . . . . . {place()}")
        for _ in range(rng.choice([1, 1, 1, 2, 3])):
            rest = rng.choice(["rest_2m", "rest_2m", "rest_1", "rest_2", "rest_4", "rest_0"])
            lines.append(f"{rest} _ _ _ _ upper {place()}" if rng.random() < 0.8 else f"note_4 C4 _ _ _ upper {place()}")
        lines.append(rng.choice(["barline", "barline", "barline", "repeatEnd"]) + " . . . . .")
    text = ["case numbers", f"image {path}", f"staff 0 0 1270 {top} {unit} 0 {len(bars)} " + " ".join(map(str, bars)), *lines, "end"]
    return "\n".join(text) + "\n", (path, make_staff(0, 0, 1270, top, unit, 0, bars), lines)


def numbers_with_homr(case):
    path, staff, lines = case
    found = number_recognition.read_numbers(cv2.imread(str(path), cv2.IMREAD_GRAYSCALE), [to_symbol(line) for line in lines], staff)
    return [str(s) for s in found]


def main_loop():
    engine = subprocess.Popen([args.replay.absolute(), args.models], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    counts, seen = Counter(), Counter()
    for number in range(args.cases):
        is_staves = rng.random() < 0.8 or not pictures
        text, case = staves_case() if is_staves else numbers_case()
        engine.stdin.write(text)
        engine.stdin.flush()
        answer = []
        while (line := engine.stdout.readline()) and not line.endswith("end\n"):
            answer.append(line.rstrip("\n"))
        if not line:
            print("The engine stopped at this case:\n" + text)
            sys.exit(1)
        if is_staves:
            answer = [answer[0], *(shape(ET.fromstring("\n".join(answer[2:]))) if len(answer) > 2 else [])]
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                expected = staves_with_homr(case) if is_staves else numbers_with_homr(case)
        except (KeyError, ValueError, IndexError, ZeroDivisionError) as error:
            counts[f"homr stopped ({type(error).__name__})"] += 1
            continue
        kind = "staves" if is_staves else "numbers"
        joined = " ".join(expected)
        for what in ("multiple-rest", "measureRest", 'print-object="no"', "tuplet", "<tie", "ending", "octave-shift", "backward hook", "grace", "<dynamics", "fermata"):
            seen[what] += what in joined
        seen["number read"] += not is_staves and any(re.match(r"rest_\d+m|timeSignature\d", e) for e in expected)
        if answer == expected:
            counts[f"{kind} same"] += 1
            continue
        counts[f"{kind} DIFFERENT"] += 1
        if counts[f"{kind} DIFFERENT"] <= 2:
            place = next((i for i, (a, b) in enumerate(zip(expected, answer)) if a != b), min(len(expected), len(answer)))
            print(f"case {number}, {len(expected)} and {len(answer)} parts, first difference at {place}")
            print("  homr:  ", expected[place][:1500] if place < len(expected) else "-")
            print("  engine:", answer[place][:1500] if place < len(answer) else "-")
            Path(f"stress-{kind}.txt").write_text(text)
    print(dict(counts))
    print("cases that contain:", dict(seen))
    sys.exit(any("DIFFERENT" in k for k in counts))


main_loop()
