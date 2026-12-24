# Engine

A C++ library that reads sheet music from a photo. It is a port of the parts of [homr](https://github.com/liebharc/homr) (AGPL-3.0) that the app needs, because Python is hard to ship on phones.

So far it does the first half of the job: from an upright photo to the staves, bar lines and note heads, grouped into systems. Reading the notes and writing MusicXML come next.

## Build

You need CMake 3.24 or newer and a C++20 compiler. Only Macs with an Apple chip are set up so far. The first build downloads and compiles OpenCV, which takes a few minutes.

```bash
cmake -S . -B build/out
cmake --build build/out -j 8 --target clefcatch-engine
```

The models are not in this repository. Install homr, run `homr --init`, and copy its files to `models/`:

| homr file | Name here |
|---|---|
| `homr/segmentation/segnet_308-…_fp16.onnx` | `segmentation.onnx` |
| `homr/staff_relations/staff_pieces_h1-….onnx` | `staff_pieces.onnx` |
| `homr/staff_relations/staff_relations_pdmx2-….onnx` | `staff_relations.onnx` |

They are licensed CC BY-SA 4.0 by the homr authors. This version follows homr commit `36cd065`.

## Use and compare

```bash
build/out/bin/clefcatch-engine models photo.jpg
```

prints the staves as JSON. To compare with homr on a folder of photos, run this with the Python of a homr installation:

```bash
python tools/compare.py HOMR_FOLDER build/out/bin/clefcatch-engine models PHOTO_FOLDER
```

## How it works

| File | Job |
|---|---|
| `src/prepare.cpp` | Crops to the paper, scales, evens out contrast |
| `src/segment.cpp` | Runs the model that labels each pixel (staff line, note head, clef and so on) |
| `src/shapes.cpp` | Turns pixels into tilted boxes and ellipses |
| `src/staves.cpp` | Finds and follows the staff lines, also on curled pages |
| `src/notes.cpp` | Note heads and bar lines |
| `src/systems.cpp` | Decides which staves belong together, with two small models |
