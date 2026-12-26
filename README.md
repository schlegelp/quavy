# Quavy

An open-source app for Android and iOS that turns photos of sheet music into scores you can play from on a small screen. It is at an early stage: the player, the library and scanning work on Android. It is made for piano first; guitar and ukulele have begun. The player can also listen to a piano and follow along. Mistakes in a scan can be corrected next to the photo. The iPhone version is new, and has only run in Apple's simulator so far. See the [plan](PLAN.md).

## Try it without scanning

You need Node.js on the computer, the free **Expo Go** app on the phone, and both on the same Wi-Fi.

```bash
npm install
npm start
```

Scan the QR code with Expo Go (Android) or the camera (iPhone). To run it in a desktop browser instead, press `w`; the browser version forgets everything when reloaded.

The app comes with [six example scores](app/assets/examples/). You can import your own MusicXML files (`.mxl` or `.musicxml`). Scanning needs the app's own build, because Expo Go can't contain the engine.

## Build the Android app

You need:

- JDK 17
- the Android SDK with `platforms;android-37.0`, `build-tools;37.0.0`, `ndk;27.1.12297006` and `cmake;3.30.5`, and `ANDROID_HOME` pointing to it
- the recognition models in `engine/models` (see [engine](engine/README.md#build))

```bash
npm install
cd app
npx expo prebuild --platform android --no-install
cd android
NODE_ENV=production ./gradlew :app:assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

The first build also compiles OpenCV, which takes several minutes. The app is about 220 MB, mostly models, and runs on phones with a 64-bit ARM processor. It is signed with a test key, which is fine for your own phone but not for a store.

The app has no internet permission, so photos can't leave the phone unless you share them. For the same reason it takes no part in Android's own backup, so the library doesn't move to a new phone by itself. "Save a copy" in the settings does that. The microphone is used only while the score follows your playing, and the sound is not stored.

## Build the iPhone app

You need a Mac with an Apple chip, Xcode 26.4 or newer with the iOS platform, CMake, CocoaPods, and the recognition models as above. This builds the app for a simulator and starts it:

```bash
npm install
cd app
npx expo prebuild --platform ios
npx expo run:ios --configuration Release
```

The first build also compiles OpenCV and downloads ONNX Runtime (139 MB). No Apple account is needed for the simulator. If the Mac still uses Apple's small set of command-line tools, choose Xcode first: `sudo xcode-select -s /Applications/Xcode.app`.

Still missing on iPhones: opening music files from other apps. When the user leaves the app, iPhones only let it read on for about half a minute. After that, reading waits until the app is opened again.

As on Android, the library takes no part in the phone's own backup, neither in iCloud nor on a computer. "Save a copy" in the settings writes all of it into one file, which either kind of phone can add to its library.

## Folders

| Folder | Content |
|---|---|
| [app](app/) | The app: library, details, sharing (React Native, Expo) |
| [score-view](score-view/) | The page that draws, scrolls, plays and corrects a score. It is packed into one file inside the app, so it works offline |
| [engine](engine/) | C++ library that turns a photo into a MusicXML score. It runs on Macs, Android and iPhones |
| [app/modules/quavy-engine](app/modules/quavy-engine/) | Connects the engine to the app |
| [prototypes](prototypes/) | Early experiments, not part of the app |

`npm test` runs the tests and `npm run check` checks the types. After changing `score-view`, run `npm run build -w score-view` and reload the app. After adding or updating a library, make a release build and run `npm run licences -w app`, which [collects the licences](app/licences/README.md) for the "About" screen.

## Licence

[AGPL-3.0](LICENSE). Scores are drawn and played by [alphaTab](https://github.com/CoderLine/alphaTab) (MPL-2.0), with the Bravura music font (OFL) and the Sonivox sounds (Apache 2.0). The engine is a port of [homr](https://github.com/liebharc/homr) (AGPL-3.0) and uses its models (CC BY-SA 4.0). Titles are read with models from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache 2.0), following [RapidOCR](https://github.com/RapidAI/RapidOCR) (Apache 2.0). It also uses [OpenCV](https://opencv.org) (Apache 2.0) and [ONNX Runtime](https://onnxruntime.ai) (MIT).
