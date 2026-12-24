# clefcatch

An open-source app for Android and iOS that turns photos of sheet music into scores you can play from on a small screen. It is at an early stage: the player and library work, scanning is not built yet. See the [plan](PLAN.md).

## Run it on a phone

You need Node.js on the computer, the free **Expo Go** app on the phone, and both on the same Wi-Fi.

```bash
npm install
npm start
```

Scan the QR code with Expo Go (Android) or the camera (iPhone). To run it in a desktop browser instead, press `w`; the browser version forgets everything when reloaded.

The app comes with [four example scores](app/assets/examples/). You can import your own MusicXML files (`.mxl` or `.musicxml`).

## Folders

| Folder | Content |
|---|---|
| [app](app/) | The app: library, details, sharing (React Native, Expo) |
| [score-view](score-view/) | The page that draws, scrolls and plays a score. It is packed into one file inside the app, so it works offline |
| [engine](engine/) | C++ library that turns a photo into a MusicXML score. It runs on a Mac so far; the app does not use it yet |
| [prototypes](prototypes/) | Early experiments, not part of the app |

`npm test` runs the tests and `npm run check` checks the types. After changing `score-view`, run `npm run build -w score-view` and reload the app.

## Licence

[AGPL-3.0](LICENSE). Scores are drawn and played by [alphaTab](https://github.com/CoderLine/alphaTab) (MPL-2.0), with the Bravura music font (OFL) and the Sonivox sounds (Apache 2.0).
