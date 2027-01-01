# Engine

A C++ library that reads sheet music from a photo. It is a port of the parts of [homr](https://github.com/liebharc/homr) (AGPL-3.0) that the app needs, because Python is hard to ship on phones.

It goes all the way from one or more photos to a MusicXML score. It can tell when a photo lies on its side, but not when it is upside down. On pages without staves, it reads the words of a song and the chords above them. It also reads the names of chords above the music, the lyrics below it, and the text above the first staff, from which [the app](../app/src/heading.ts) picks the title and the composer.

## Build

You need CMake 3.24 or newer and a C++20 compiler. Macs with an Apple chip, 64-bit ARM Android phones and iPhones are set up. The phone builds run as part of the app, for [Android](../README.md#build-the-android-app) and [iPhones](../README.md#build-the-iphone-app). The first build downloads and compiles OpenCV, which takes a few minutes.

```bash
cmake -S . -B build/out
cmake --build build/out -j 8 --target quavy-engine
```

The models are not in this repository. Install homr, run `homr --init`, and copy its files to `models/`:

| homr file | Name here |
|---|---|
| `homr/segmentation/segnet_308-…_fp16.onnx` | `segmentation.onnx` |
| `homr/staff_relations/staff_pieces_h1-….onnx` | `staff_pieces.onnx` |
| `homr/staff_relations/staff_relations_pdmx2-….onnx` | `staff_relations.onnx` |
| `homr/transformer/encoder_pytorch_model_617-….onnx` | `reading_encoder.onnx` |
| `homr/transformer/decoder_pytorch_model_617-….onnx` | `reading_decoder.onnx` |
| `homr/number_recognition/numbers_v1.onnx` | `numbers.onnx` |

Two more models read text. They come from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) in the form that [RapidOCR](https://github.com/RapidAI/RapidOCR) offers, both under Apache 2.0:

```bash
url=https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6
curl -L -o models/text_finder.onnx $url/det/PP-OCRv6_det_tiny.onnx
curl -L -o models/text_reader.onnx $url/rec/PP-OCRv6_rec_small.onnx
shasum -a 256 models/text_*.onnx
# f42c0fbd294d95eac1a550e131b277dac97462c8025fa4b6c3cec1b7894bd3d5  models/text_finder.onnx
# 6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884  models/text_reader.onnx
```

The homr models are licensed CC BY-SA 4.0 by the homr authors. This version follows homr commit `36cd065`.

## Use and compare

```bash
build/out/bin/quavy-engine --clean models photo.jpg score.musicxml
```

`--clean` removes print that shows through from the back of the page. Leave it out for clean scans. `--heading` prints the text above the first staff. `--strings` is for guitar and ukulele: it skips tablature, and chord diagrams that were taken for staves. Other chord diagrams are always skipped. `--no-text` leaves out the names of chords and the lyrics, which homr does not read. For a piece with several pages, add `--next page2.jpg` for each further page. To compare every step with homr on a folder of photos, run this with the Python of a homr installation:

```bash
python tools/compare.py HOMR_FOLDER build/out/bin/quavy-engine models PHOTO_FOLDER
```

Real pages rarely contain hidden staves, long rests or triplets without a 3. The stress test covers those with thousands of randomly altered inputs. It starts from trace folders, which the program writes when given a fourth argument:

```bash
cmake --build build/out --target quavy-replay
build/out/bin/quavy-engine models photo.jpg score.musicxml traces/photo
python tools/stress.py HOMR_FOLDER build/out/bin/quavy-replay models traces
```

Four differences from homr are on purpose. The engine looks at one tile of the page at a time instead of eight, which saves memory but can change a few pixels through rounding; `compare.py` sets homr to one tile as well. Grace notes with an unusual length don't stop the program. A rest over several bars always counts as a full bar when bar lengths are estimated. And a bar in which nothing is printed, not even a rest, gets one, while homr drops it.

## Privacy

The ready-made packages of ONNX Runtime report usage to Microsoft from version 1.29 on. We therefore stay on 1.28.0, which doesn't contain that code. Before updating, build a package with `--no_telemetry`. As a second safeguard, `startOnnxRuntime()` in `src/model.h` switches reporting off, so always create the environment through that function.

homr itself uses a newer version. The two can differ by rounding, which now and then tips a symbol the model was unsure about. With the same version on both sides, the results are identical.

## How it works

| File | Job |
|---|---|
| `src/prepare.cpp` | Crops to the paper, scales, evens out contrast |
| `src/segment.cpp` | Runs the model that labels each pixel (staff line, note head, clef and so on) |
| `src/shapes.cpp` | Turns pixels into tilted boxes and ellipses |
| `src/staves.cpp` | Finds and follows the staff lines, also on curled pages |
| `src/notes.cpp` | Tells note stems and bar lines apart |
| `src/systems.cpp` | Decides which staves belong together, with two small models |
| `src/repair.cpp` | Corrects systems that don't match the rest of the page |
| `src/flatten.cpp` | Cuts out each staff and straightens it |
| `src/read.cpp` | Runs the model that reads the symbols on a staff |
| `src/numbers.cpp` | Reads time signatures and the numbers of long rests |
| `src/blank_bars.cpp` | Writes a rest into bars in which nothing is printed |
| `src/symbols.cpp`, `src/vocabulary.cpp`, `src/triplets.cpp` | The symbols, and fixes for typical mistakes of the model |
| `src/parts.cpp` | Puts the staves together into parts |
| `src/layout.cpp`, `src/complete.cpp`, `src/musicxml.cpp` | Bars, voices, ties, accidentals and beams, and the MusicXML file |
| `src/text.cpp` | Finds and reads lines of text |
| `src/strip.cpp` | Cuts out and straightens the area above or below a staff |
| `src/heading.cpp` | Reads the text above the first staff |
| `src/chord_names.cpp`, `src/place_chords.cpp` | Reads the names of chords, and finds the beat for each |
| `src/lyrics.cpp`, `src/place_lyrics.cpp` | Reads the words below the staves, and finds the note for each syllable |
| `src/chord_sheet.cpp` | Reads pages that have only words and chords |
| `src/tablature.cpp` | Leaves out tablature, for guitar and ukulele, and chord diagrams |
| `src/engine.cpp` | Runs all the steps |
