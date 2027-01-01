# Quavy

Quavy lets you take your sheet music everywhere you go. It turns photos and PDFs of printed music into a score that fits your phone's screen and moves along while you play. It is a free, open-source app for piano, guitar and ukulele.

| Your library | The player |
|:---:|:---:|
| <img src="site/img/home.webp" width="280" alt="Quavy's library: a search field, filters for piano and guitar, and six example pieces"> | <img src="site/img/piano.webp" width="280" alt="Quavy's player: the Minuet in G major, two bars to a line, with a play button and controls for the speed below"> |

## What it can do

1. **Scan your music.** Take photos of the pages or open a PDF. Quavy reads the notes, chord names and lyrics on the phone itself. Song sheets for guitar and ukulele with only words and chords work too.
2. **Check it against the photo.** No reader is perfect. Quavy marks notes it isn't sure of and shows each bar next to your photo, so mistakes are quick to fix.
3. **Play at your own speed.** The score scrolls at the tempo you choose, with sound, a metronome and a count-in if you like. You can repeat the bars you are working on.
4. **"Follow me".** Quavy listens to you play and moves the score along. It stops when you stop.
5. **"Wait for me".** For practising: the score moves on only when you play the right notes.
6. **Arrange it for your instrument.** Turn piano music into a version for guitar or ukulele, with notes, tablature or chords to strum.
7. **Make piano pieces easier.** Choose how far your hands can reach, how many notes they play at once and how busy the accompaniment is, or move the piece to a key with fewer sharps and flats. You can listen to the result first. It becomes a new piece, and the original stays as it is.
8. **Print it, or save it as a PDF.** Any piece in your library, also the easier versions and those for guitar and ukulele. For these two, you choose notes, tablature or both, or the chords alone if the piece has chords to strum.
9. **Keep your library in order.** Search, favourites and collections. You can share pieces with other people and import MusicXML files from other music apps.
10. **Your music stays on your phone,** unless you share a piece or turn on the backup. No account, no advertising, no tracking. The app goes online only to look for a new version, and only if you allow it.

Quavy is at an early stage. It reads printed music, not handwriting, and works best with piano music. If you play another instrument, [tell us which one](https://github.com/schlegelp/quavy/issues/1).

## Install it

See Quavy in action on **[its website](https://schlegelp.github.io/quavy/)**. To install it on an Android phone:

1. Download **[quavy.apk](https://github.com/schlegelp/quavy/releases/latest/download/quavy.apk)** (about 220 MB) on the phone.
2. Open the file. Android asks once whether your browser may install apps. Allow it.
3. Start Quavy and tap **+** to scan your first page, or try one of the six example pieces.

You need Android 7 or newer and a 64-bit ARM processor, which nearly all phones have. If you allow it, Quavy tells you when there is a new version. To update, install the newer file over the old one. Your library stays.

Much sheet music is protected by copyright. Please only scan and share music that you are allowed to copy.

<details>
<summary><b>Why is there no iPhone app to download?</b></summary>

<br>

Quavy is developed for both Android and iPhone. But Apple only lets developers with a paid account ($99 a year) offer an iPhone app to others, which is a lot for a free hobby project.

If you have an iPhone and a Mac, you can [build the app yourself](#build-the-iphone-app) with a free Apple account. An app installed this way runs for 7 days, then you have to install it again. So far, we have only tried it in Apple's simulator, not on a real iPhone.

</details>

<details>
<summary><b>How do I back up my library?</b></summary>

<br>

The phone's own backup leaves the library out, unless you turn that on in the app's settings:

- **iPhones** then back up the whole library, in iCloud or on a computer.
- **Android** backs up to Google, which accepts 25 MB for each app. If the library is larger, the scores go first, and only as many photos as there is room for. The same setting decides what Android copies when a new phone is set up directly from an old one. We have not tested that yet.

On either phone, "Save a copy" in the settings writes the whole library into one file. Android phones and iPhones can both add its pieces to their library.

</details>

---

# For developers

The app is written in TypeScript with React Native and Expo, and the part that reads music is a C++ library. The [plan](PLAN.md) describes the design, what is built, and what is still open.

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

The app needs the internet permission for one thing: if the user allows it, it asks GitHub once a day for the number of the newest version ([updates.ts](app/src/updates.ts)). It sends nothing about the user or the music. The pages that draw the score and the photos are not allowed to load or send anything. Photos stay on the phone unless you share them or turn on the backup. The microphone is used only while the score follows your playing, and the sound is not stored.

## Build the iPhone app

You need a Mac with an Apple chip, Xcode 26.4 or newer with the iOS platform, CMake, CocoaPods, and the recognition models as above. This builds the app for a simulator and starts it:

```bash
npm install
cd app
npx expo prebuild --platform ios
npx expo run:ios --configuration Release
```

The first build also compiles OpenCV and downloads ONNX Runtime (139 MB). No Apple account is needed for the simulator. If the Mac still uses Apple's small set of command-line tools, choose Xcode first: `sudo xcode-select -s /Applications/Xcode.app`.

To put it on your own iPhone, open `app/ios/Quavy.xcworkspace` in Xcode and sign in with your Apple account in Xcode's settings. Under "Signing & Capabilities", choose your team and a bundle identifier of your own instead of `app.quavy`. Set the build configuration of the scheme to "Release", connect the iPhone and press "Run". The app compiles for real iPhones, but we have not tried it on one yet.

Music files from other apps open in Quavy from the preview in the Files app or from the "Share" menu. iPhones pass on only the first if several are shared at once, but "Import a file" in the app takes several. When the user leaves the app, iPhones only let it read on for about half a minute. After that, reading waits until the app is opened again.

## Try it without scanning

You need Node.js on the computer, the free **Expo Go** app on the phone, and both on the same Wi-Fi.

```bash
npm install
npm start
```

Scan the QR code with Expo Go (Android) or the camera (iPhone). To run it in a desktop browser instead, press `w`; the browser version forgets everything when reloaded.

The app comes with [six example scores](app/assets/examples/). You can import your own MusicXML files (`.mxl` or `.musicxml`). Scanning needs the app's own build, because Expo Go can't contain the engine.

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
