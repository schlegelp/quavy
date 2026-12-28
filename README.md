# Quavy

An open-source app for Android and iOS that turns photos and PDFs of sheet music into scores you can play from on a small screen. It is at an early stage: the player, the library and scanning work on Android. It is made for piano first; guitar and ukulele have begun. The player can also listen to a piano and follow along, or wait for the right notes while you practise. Mistakes in a scan can be corrected next to the photo. The iPhone version is new, and has only run in Apple's simulator so far. See the [plan](PLAN.md).

## Install it on Android

Download [quavy.apk](https://github.com/schlegelp/quavy/releases/latest/download/quavy.apk) on the phone and open it. Android asks once whether your browser may install apps. It needs Android 7 or newer and a 64-bit ARM processor. To update, install the newer file over the old one.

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

The first build also compiles OpenCV, which takes several minutes. The app is about 220 MB, mostly models, and runs on phones with a 64-bit ARM processor. Without further settings, it is signed with React Native's test key. That key is public, so use it only for your own phone.

**Signing.** To sign the app with your own key, let the variable `QUAVY_SIGNING` point to a file with these lines, next to the key itself (a PKCS12 file). Keep both out of the repository, and keep a copy in a safe place: Android accepts an update only if it has the same key as the installed app.

```
storeFile=quavy.p12
storePassword=…
keyAlias=quavy
```

The official app has a certificate with this SHA-256 digest, which `apksigner verify --print-certs` shows:

```
41381f9b66b4d0db7ec4a1c52fd0859bb4df7e08841ed76d04ef6446f2a930e4
```

The app has no internet permission, so photos can't leave the phone unless you share them or turn on the [backup](#backups). The microphone is used only while the score follows your playing, and the sound is not stored.

## Build the iPhone app

You need a Mac with an Apple chip, Xcode 26.4 or newer with the iOS platform, CMake, CocoaPods, and the recognition models as above. This builds the app for a simulator and starts it:

```bash
npm install
cd app
npx expo prebuild --platform ios
npx expo run:ios --configuration Release
```

The first build also compiles OpenCV and downloads ONNX Runtime (139 MB). No Apple account is needed for the simulator. If the Mac still uses Apple's small set of command-line tools, choose Xcode first: `sudo xcode-select -s /Applications/Xcode.app`.

Music files from other apps open in Quavy from the preview in the Files app or from the "Share" menu. iPhones pass on only the first if several are shared at once, but "Import a file" in the app takes several. When the user leaves the app, iPhones only let it read on for about half a minute. After that, reading waits until the app is opened again.

## Backups

The phone's own backup leaves the library out, unless you turn that on in the app's settings:

- **iPhones** then back up the whole library, in iCloud or on a computer.
- **Android** backs up to Google, which accepts 25 MB for each app. If the library is larger, the scores go first, and only as many photos as there is room for. The same setting decides what Android copies when a new phone is set up directly from an old one. We have not tested that yet.

On either phone, "Save a copy" in the settings writes the whole library into one file. Android phones and iPhones can both add its pieces to their library.

## Folders

| Folder | Content |
|---|---|
| [app](app/) | The app: library, details, sharing (React Native, Expo) |
| [score-view](score-view/) | The page that draws, scrolls, plays and corrects a score. It is packed into one file inside the app, so it works offline |
| [engine](engine/) | C++ library that turns a photo into a MusicXML score. It runs on Macs, Android and iPhones |
| [app/modules/quavy-engine](app/modules/quavy-engine/) | Connects the engine to the app |
| [site](site/) | The website |
| [prototypes](prototypes/) | Early experiments, not part of the app |

`npm test` runs the tests and `npm run check` checks the types. After changing `score-view`, run `npm run build -w score-view` and reload the app. After adding or updating a library, make a release build for Android, prepare the one for iPhones as above, and run `npm run licences -w app`, which [collects the licences](app/licences/README.md) for the "About" screen.

## Licence

[AGPL-3.0](LICENSE). Scores are drawn and played by [alphaTab](https://github.com/CoderLine/alphaTab) (MPL-2.0), with the Bravura music font (OFL), piano, guitars and ukulele from the [FreePats project](score-view/sounds/README.md) (CC BY 3.0, GPL 3 and CC0) and the Sonivox sounds (Apache 2.0). The engine is a port of [homr](https://github.com/liebharc/homr) (AGPL-3.0) and uses its models (CC BY-SA 4.0). Titles are read with models from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache 2.0), following [RapidOCR](https://github.com/RapidAI/RapidOCR) (Apache 2.0). It also uses [OpenCV](https://opencv.org) (Apache 2.0) and [ONNX Runtime](https://onnxruntime.ai) (MIT).
