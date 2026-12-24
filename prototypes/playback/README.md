# Playback test page

A small web page to try the main idea of Clefcatch on a real phone: a piano score that fits a small screen and scrolls by itself. It is a throwaway prototype for milestone 0 of the [plan](../../PLAN.md), not the app.

## Run it

You need Node.js, and the phone must be on the same Wi-Fi as the computer.

```bash
npm install
npm run scores   # downloads four sample piano pieces
npm run phone    # prints a "Network" address to open on the phone
```

The phone will warn about the certificate, because the page uses one made on your computer. This is expected: choose to continue. A secure address is needed for smooth audio and for keeping the screen on.

`npm run dev` starts a development version, and `npm test` runs the tests. On iPhones, the silent switch may also mute the page.

## What to try

- **Landscape** gives the ribbon: one line that glides past a fixed marker.
- **Portrait** gives two to four lines. A line is replaced only after you have played it.
- Tap the score to play or pause. The controls hide while playing.
- "Open a file…" loads your own MusicXML file (`.mxl`, `.musicxml`).

Questions this should answer:

1. Can you play along comfortably, and in which layout?
2. Can you see far enough ahead in the ribbon?
3. Which note size and number of lines work on your phone?
4. Is the movement smooth, and does the sound stay clean?

## How it works

| File | Job |
|---|---|
| `src/unfold.ts` | Writes out repeats, endings, D.C. and D.S., so the view only moves forwards |
| `src/timeline.ts` | Links playing time to places in the drawn score |
| `src/main.ts` | Layouts, controls and player |
| `src/load.ts` | Reads plain and compressed MusicXML |

[alphaTab](https://github.com/CoderLine/alphaTab) draws the notes and makes the sound. Its own scrolling is switched off.

## Known gaps

- Bar numbers count the written-out bars, so they differ from the paper after a repeat.
- The ribbon does not keep the clef and key in view once they have scrolled past.
- There is no way to loop a section or start from a chosen bar yet.
