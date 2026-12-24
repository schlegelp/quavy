"""Prepares phone photos of sheet music for homr.

1. Turns sideways photos upright. This assumes the top of the page points to
   the right, as it did in our first photos. The app will need real detection.
2. Evens out the lighting and turns faint marks white. This removes print that
   shows through from the back of the page, which homr can mistake for staves.

Usage: python prepare.py INPUT_FOLDER OUTPUT_FOLDER [WHITE]

WHITE (default 0.92) is the brightness, compared with the paper around it,
above which a mark becomes white. Lower values remove more, but can also
remove thin staff lines.

Needs opencv-python-headless and numpy. Do not commit photos of music that is
under copyright.
"""

import sys
from pathlib import Path

import cv2
import numpy as np

BLACK = 0.25  # marks darker than this, compared with the paper, become black


def prepare(photo: np.ndarray, white: float) -> np.ndarray:
    if photo.shape[1] > photo.shape[0]:
        photo = cv2.rotate(photo, cv2.ROTATE_90_COUNTERCLOCKWISE)
    # Estimate the paper's brightness around each point, ignoring the ink.
    small = cv2.resize(photo, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    paper = cv2.medianBlur(cv2.dilate(small, np.ones((9, 9), np.uint8)), 51)
    paper = cv2.resize(paper, photo.shape[::-1]).astype(np.float32)
    relative = photo / np.maximum(paper, 1)
    return (np.clip((relative - BLACK) / (white - BLACK), 0, 1) * 255).astype(np.uint8)


def main() -> None:
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    white = float(sys.argv[3]) if len(sys.argv) == 4 else 0.92
    target.mkdir(parents=True, exist_ok=True)
    for path in sorted(source.iterdir()):
        if path.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            continue
        photo = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        if photo is None:
            print("Could not read", path.name)
            continue
        cv2.imwrite(str(target / f"{path.stem}.jpg"), prepare(photo, white), [cv2.IMWRITE_JPEG_QUALITY, 95])
        print("Prepared", path.name)


if __name__ == "__main__":
    main()
