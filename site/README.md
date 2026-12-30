# The website

One page in plain HTML, CSS and JavaScript, with no build step. It loads nothing from other servers. To look at it, run this in this folder and open http://localhost:8000:

```bash
python3 -m http.server
```

[The workflow](../.github/workflows/website.yml) puts it on GitHub Pages at https://schlegelp.github.io/quavy/ whenever this folder changes on `main`. The download button expects a file named `quavy.apk` in the latest GitHub release.

**Pictures.** All screens are from the app itself. `strip.webp` and `april.webp` are scores in ribbon layout, and `main.js` knows where their notes are. `photo.webp` is a computer-made picture of a page. `read.webp` and `correct.webp` show what the engine read from it. The ring on the photo (`.ring` in `style.css`) marks the same note as `correct.webp`. `piano.webp`, `guitar.webp` and `ukulele.webp` are one piece, arranged in the app. `original.webp` and `simplified.webp` show the same bars on the screen "Make it easier", once with everything as written. The [main README](../README.md) shows `home.webp` and `piano.webp`, too.

**Other instruments.** The link "Ask for yours" leads to issue 1 of the repository.

The icon is a copy of [the app's](../app/assets/icon/icon.svg). Its shape is also in `index.html`, where it can change colours.

**Fonts.** [Gabarito](https://github.com/naipefoundry/gabarito) and [Instrument Sans](https://github.com/Instrument/instrument-sans), both under the SIL Open Font License. The licences are next to the files.
