# Quavy plan

*Draft, 24 December 2026*

Quavy is an open-source app for Android and iOS. You photograph your sheet music, the app turns it into digital notation, and you can play from it anywhere, with a score that fits a small screen and scrolls by itself.

**The name.** Until 25 December 2026 the app was called Clefcatch. Quavy is a play on "quaver", an eighth note. The app ID changed from `app.clefcatch` to `app.quavy` on the same day. Phones take that for another app, so the library moves over in a file: "Save a copy" and "Add pieces from a copy" in the settings. The app still reads the old marker in pieces with chords to strum.

## Scope of version 1

| Included | Left for later |
|---|---|
| Android and iOS | Tablet-specific layouts, web version |
| Piano music, both hands | Other instruments, ensembles |
| Scan from camera, photos or PDF, with printed chord names and lyrics | Handwritten music |
| Recognition on the phone, offline | Cloud recognition |
| Check and correct the result | Full notation editor |
| Library with search, favourites, collections and setlists | Sync between devices |
| Scrolling at a set tempo, with optional sound, or following a piano, guitar or ukulele by microphone, or waiting for the right notes; dragging the score to another place, also with the controls folded away | Following other instruments |
| Sharing files through the phone's share menu | Accounts, groups, public library |

The app needs no account and no server.

**Piano comes first:** printed music on two joined staves, with the left and right hands shown and played together. I found no support for lyrics or chord symbols in homr's code. Our engine reads both with other models. The original photo is always kept, so nothing is lost for good.

**Room for other instruments:** the library, player and engine must accept any number of instruments and staves from the start, even though we only test piano. This avoids a rewrite later.

## How it works for the user

1. **Scan.** The app finds the page edges, turns the photo upright, flattens it, removes print showing through from the back, and warns about blur or poor light. Several pages make one piece.
2. **Recognise.** This runs in the background with visible progress. The photo is in the library and usable straight away.
3. **Check.** The photo and the notation are shown together. Bars whose note lengths don't add up are marked.
4. **Play.** Pick a tempo, get a count-in, and the score scrolls.
5. **Share.** Send the piece as a standard MusicXML file that other music apps can open.

## Main decisions

### Recognition: build on homr

[homr](https://github.com/liebharc/homr) handles phone photos and leads the other tools in its own published benchmark. [Andromr](https://github.com/aicelen/Andromr) shows that it can run on a phone, at about 30 seconds per page by its own estimate.

Expect mistakes. homr's benchmark reports error scores of about 13–14% on two sets of printed scores (0% is perfect). That figure also counts details such as slurs, but it means the correction screen is a core feature.

homr is written in Python, which is hard to ship well on iOS. We will move the parts we need into a **C++ library**, the "engine":

- homr's main dependencies, OpenCV (image processing) and ONNX Runtime (runs the models), both have C++ versions for Android and iOS.
- homr's application code is about 10,500 lines of Python. We need only part of it: finding the staves, flattening them, running the models and writing MusicXML.
- The engine also builds as a desktop command-line tool. Automated tests can then compare its output with the original homr on the same images.
- It does not depend on the app framework, so it survives if we ever change that.

The model files are about 140 MB compressed at full precision. Smaller, lower-precision versions exist and need testing for accuracy.

### App: React Native with TypeScript

The score display libraries are strongest in JavaScript, so TypeScript lets the app and score view share one language. React Native, with the Expo toolkit, covers both platforms, and the C++ engine plugs in as a native module. Flutter would also work, but the score view would still be JavaScript, adding a language.

### Score display: alphaTab, with Verovio as the fallback

| | [alphaTab](https://github.com/CoderLine/alphaTab) | [Verovio](https://github.com/rism-digital/verovio) |
|---|---|---|
| Read homr's sample file (28 bars, 346 notes) | Yes | Yes, with warnings about slurs |
| Single-line layout | Yes | Yes |
| Built-in sound, cursor, looping, metronome, count-in | Yes | No, gives timing data only |
| Licence | MPL-2.0 | LGPL-3.0 |

alphaTab saves us building a player. It runs inside a web view in the app. Milestone 0 must confirm that piano music looks good and that scrolling is smooth on real phones.

### Storage: plain files

Each piece is a folder with the original photos, a MusicXML file and a small details file (title, composer, collections, playback settings). The app reads all the details files when it starts and searches them in memory. An earlier draft added a SQLite database for search, but a personal library is too small to need one. It can be added later without changing the folders. MusicXML is the master copy: corrections change it, and the display is redrawn from it. This is necessary because alphaTab cannot save MusicXML.

## Playback mode

Three layouts, all redrawn to fit the screen. "Auto" uses Scroll when the phone is upright and Ribbon when it is sideways:

- **Scroll (portrait):** the lines stay below each other and move up at the pace of the music, so the eye never has to go back to the top. Each line begins below the one before and is at the top when it ends.
- **Ribbon (landscape):** one endless line moves past a fixed marker about a third of the way across, so you can see what comes next.
- **Lines:** two to four lines, depending on the screen and note size. A line is replaced only after you have played it, so nothing moves under your eyes.

Behaviour in all of them:

- Scrolling follows the audio clock, so sight and sound stay together.
- Repeats are written out in playing order, so the view never jumps back. They can also be skipped, for one piece or as the default for all: then each passage comes once, with its last ending. A D.C. or D.S. that leads to a Fine or Coda is still followed. The bars have their printed numbers, with "2nd time" in a repeat.
- **Sounds:** alphaTab's synthesizer plays recordings. Piano, nylon guitar, steel guitar and ukulele are recordings of real instruments ([where they come from](score-view/sounds/README.md)); clicks and all others are from the small file that comes with alphaTab. Unpacking recordings takes most of the time, so only those that a piece needs are loaded.
- **Volume:** goes by the loudest marking of a piece, so that one marked *pp* throughout can be heard on a phone, and a loud one is not distorted.
- Controls: tempo, note size, count-in, metronome, sound on or off, looping a section. A tap pauses. The screen stays on.
- homr does not read tempo markings, so the user sets the tempo once and the app remembers it.

**Photo mode** is the backup when recognition is poor. homr records roughly where each note sits on the photo, so the app can scroll the original image too, as long as the rhythm was read reasonably well.

**Following live playing** was planned for after version 1, but a first version for piano, guitar and ukulele is built. See [below](#following-the-player-status-on-27-december-2026). Bluetooth page-turn pedals are a simpler hands-free option for noisy places.

## Sharing

- **One piece:** a compressed MusicXML file (`.mxl`), readable by MuseScore and similar apps.
- **A setlist:** a zip file with the pieces and their order.
- **Receiving:** opening either file offers to add it to the library.
- **Next to each other:** by holding two phones together. See the [draft plan](#sharing-from-phone-to-phone-draft-plan).

Photos are left out unless the user adds them. Much sheet music is under copyright, so the app shows a short reminder before the first scan and before the first share. Because files go directly between people, the project hosts no music.

## Licences: settle before writing much code

- **The whole project uses AGPL-3.0**, the same licence as homr. One licence for everything is simpler, and code can move freely between the app and the engine. homr must be credited.
- **What homr allows** (since 5 December 2026): closed-source apps may include homr's code if that part stays under the AGPL, its source is published and the app says "Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0". All eight other contributors agreed ([#246](https://github.com/liebharc/homr/pull/246)). Our engine is based only on files that this permission covers, not on homr's training code, and on a version from after the change.
- **Android, as a download from GitHub:** no conflict known. We publish the source and show the credits.
- **App stores:** not fully settled. Neither store claims copyright on the app, but both have terms that limit what users may do with their copy, and the licences forbid adding such limits. Whether this is a real conflict is an open question.
  - **Google Play:** its [terms for users](https://play.google.com/about/play-terms/index.html) (section 4) allow "personal, non-commercial use only", and forbid passing on or changing apps "except as expressly authorized". The AGPL may count as such an authorization, but the terms don't say so. Google's own copy protection can be turned off, and we would do that. The risk seems low: [Andromr](https://github.com/aicelen/Andromr), by one of homr's main authors, is there with homr inside and uses the AGPL as a whole.
  - **Apple's App Store:** its terms have similar limits, and the Free Software Foundation [said in 2010](https://www.fsf.org/blogs/licensing/more-about-the-app-store-gpl-enforcement) that they break the GPL and AGPL. Apple also applies its own copy protection to apps.
  - **homr's code:** the homr permission doesn't mention app stores, and homr's part stays under the AGPL. homr's owner [said on 28 December 2026](https://github.com/liebharc/homr/issues/272) that they won't ask the contributors for another licence statement for now, but that they are personally fine with apps in app stores that credit homr and its models and share the source code. This was a reply to another app, and doesn't speak for the other contributors.
  - **homr's models:** CC BY-SA 4.0 forbids copy protection that limits what others may do with the files. The [Creative Commons FAQ](https://creativecommons.org/faq/) says that sharing on a site that protects all files needs "express permission from the licensor". The piano sounds (CC BY 3.0) have a similar rule.
  - **Steel guitar sounds:** they are under GPL 3, so they raise the same question as homr's code, and homr's answer does not cover them.
- **Decision:** Google Play is a possible later step with a small risk, and doesn't have to wait for homr. No App Store release: there is no paid Apple account, and the conflict is stronger there. Don't ask homr again, and don't write emails about licences; homr asks for that.
- **Before a release on Google Play:** (also leave out the search for updates and the internet permission there, because Google Play updates apps itself)
  1. Ask the authors of the steel guitar sounds, or replace them.
  2. Say in the store listing that the app is under the AGPL, that this includes the copy from the store, and where the source code is. The "About" screen says so already.
  3. Turn off Google's copy protection ("automatic protection").
  4. Add a store permission for our own code. Do this before accepting outside contributions, even without a store release.
- **Credits:** the app has a screen for them ("About", at the top of the library). It names homr and its models in the words that homr asks for, and has the licence texts of all libraries, on each phone those of its own version.
- **alphaTab** wants its small "♪ alphaTab.net" note to stay visible in the score. [Credits elsewhere don't replace it](https://alphatab.net/docs/attribution), so don't hide, cover or crop it.
- **Source:** public on GitHub since the first release (0.1.0, 28 December 2026). The "About" screen links to it. Each release needs the source it was built from. The iPhone version contains other libraries, so it needs its own list of licences.
- **Training data:** homr says it is an open question whether the terms of the training data carry over to the models. Part of the starting point was trained on ImageNet, which is for non-commercial research. The risk is smaller for a free app than for a paid one, but not zero.

This is a reading of the published terms, not legal advice.

## Milestones

Each milestone ends with a test that decides whether to go on.

| | Work | Done when |
|---|---|---|
| **0. Prove the risky parts** | Run homr on 30 of our own phone photos of piano music. Show results in alphaTab and Verovio on real phones. Run the models on one Android phone and one iPhone. Ask homr about the App Store. | We know the accuracy, speed and memory use, and have picked the display library |
| **1. Player** | App skeleton, library, MusicXML import, ribbon and lines playback, sharing | Someone can play a whole imported piece from a phone without touching it |
| **2. Engine** | C++ version of homr, desktop tool, comparison tests | Output matches homr on the test images, within an agreed margin |
| **3. Scan** | Camera, turning upright, page flattening, removing show-through, PDF import, background recognition | A printed page goes from photo to playing, offline, on both platforms |
| **4. Correct** | Photo and notation together, bar checks, edits to pitch, length, accidentals, clef, key and time | A typical page can be fixed faster than typing it in |
| **5. Release** | Setlists, photo mode, accessibility, credits, store listings | Public beta on both platforms |

A test page for the two playback layouts is in [prototypes/playback](prototypes/playback/). Its code has moved into [score-view](score-view/), where all further work happens.

### Milestone 1: status on 24 December 2026

| Part | State |
|---|---|
| Import of `.mxl`, `.musicxml` and `.xml` files | Built |
| Library with search, renaming and deleting | Built |
| Home page with three tabs: library with recently played pieces, favourites, collections | Built. Collections replace the earlier tags. Their pieces can be put in any order, as for a setlist. Not yet: going from one piece to the next in the player |
| Six example scores for new users, four for piano and two for guitar, free of copyright | Built |
| Ribbon and lines playback, sound, tempo and note size remembered for each piece | Built |
| Jumping to a bar, repeating a section | Built |
| Sharing a piece as `.mxl` | Built |
| Opening a file directly from another app, such as a chat | Built, on Android and iPhones |
| Test on real phones | Started on a Pixel: importing works. Playing, the share menu and restarting work on a virtual Pixel |

The screens and player were also tested in Chrome and WebKit (the engine behind Safari) at phone sizes. Nothing has been tested on an iPhone.

### Milestone 2: status on 24 December 2026

The [engine](engine/) works on a Mac, from an upright photo to a finished MusicXML score.

- **Same results as homr.** On 31 images, every step was identical when both used the same settings: the ten photos after preparation, the same ten only turned upright, three sideways originals, and eight public-domain scans of songs. In a stress test with about 2,800 randomly altered inputs, there was no difference either. So milestone 2's test is passed on the Mac.
- **Removing show-through** is now part of the engine. With it, 173 of the 175 bars in our ten photos have the same notes as with the Python script. The other two were already misread or uncertain before.
- **Speed and memory:** about 6 seconds and 0.7 GB for a dense page on an M3 Max, using the processor only. Phones will be slower. Memory was 1.4 GB at first and may still be too high for older phones.
- **Privacy:** the ready-made ONNX Runtime reports usage to Microsoft by default. We use version 1.28.0, the last one without this code. It rounds slightly differently from the version homr uses, which changed a few uncertain symbols on 2 of 33 test images.
- **Titles** are read in a different way than in homr, see milestone 3.

### Milestone 3: status on 24 December 2026

| Part | State |
|---|---|
| Android app with the engine inside | Built. Works on a real Pixel |
| Camera and choosing existing photos | Built. Photos in other formats, such as HEIC, are converted |
| Turning photos upright | Built. Right on all 30 test photos. It assumes the usual direction, so an upside-down photo has to be turned by hand |
| Several pages become one piece | Built. Right on all 6 two-page songs tested |
| Removing show-through | Built, always on |
| Keeping the photos with the piece | Built. They are not shown yet |
| Finding the page edges, flattening the whole page, blur and light warnings | Not yet |
| Cropping away the table around a page | Not active in the app. The engine finds the paper by its colour, but show-through is removed first, which turns the photo grey. All test results so far are without cropping. Doing it first may help and needs a test |
| Reading in the background | Built. The piece is in the library at once, and its title, composer and collections can be edited while it is read. Changing between piano and guitar or ukulele starts the reading again at once. Several scans wait in line. Reading goes on when the user leaves the app or the screen turns off, with a notification that shows the progress. If Android ends the app anyway, reading starts again next time |
| Reading while photographing | Built for Android (29 December 2026). Each page is read as soon as it is there, also behind the camera, and the engine remembers it until the app is closed. "Read the music" then only has to join the pages. The scan screen shows at once if a page was hard to read or has no notes, so that it can be photographed again. Not on phones with less than about 6 GB of memory, because Android could close the app behind the camera. iPhones still read everything at the end |
| Reading the title and composer | Built. Only fills in what the user has left empty. Not for pieces that were scanned before, and only for Latin script |
| Seeing the photos of a scan again | Built. The top of the first photo is shown above the title and composer in the details. A tap opens all photos, with zoom |
| Speed that fits the piece | Built. In this order: what the user chose, the tempo in the file, the mark printed on the page ("Andante", "= 80"), and otherwise a calm speed that depends on the time signature and how dense the notes are. The text model does not see which note a number counts, so this comes from the time signature. On 57 test pages it picked out all 35 marks that had been read, but missed the number of one, which was printed a little apart |
| Library in the phone's own backup | Built, off until the user turns it on. Google takes 25 MB per app, so a larger library goes there with only some of its photos |
| Looks: light, sepia, dark, or as the phone is | Built, for the whole app with the sheet music. Chosen in the settings or in the player |
| Whole-bar rests in short bars | Built (27 December 2026). At the start and end of a piece, and next to repeat signs, such a rest is as long as what the other parts play, if two of these bars add up to a full one, such as an upbeat and the last bar. Before, the player added silence there, and the correction screen marked the bar as wrong. A short bar without its other half is still marked, because a note may be missing |
| Bars printed blank, without a rest | Read as a rest (27 December 2026). Before, they got lost, and the staff ran ahead of the others from there on. In a song with such a bar, 99.6% of the notes read are now right, up from 82% |
| PDF import | Built (26 December 2026), on Android and iPhones. The phone draws the pages, at least 3000 pixels long and 1500 wide, and the engine reads them like photos. Pages more than 8 times as long as wide are refused, because they take too much memory. Of a PDF with more than 8 pages, the user chooses which ones, at most 20. PDFs with a password are refused. In 9 free piano pieces from [Mutopia](https://www.mutopiaproject.org), compared with their MIDI files, 98 to 100% of the notes were found, and at least 98% of the notes read were right. Not tested with real scans of old prints yet |
| iPhone | Begun. The app with scanning runs in Apple's simulator (26 December 2026). The engine gave exactly the same scores there as on the Mac for 18 test pages. Saving the library as one file, and adding one, works as on Android, with the same kind of file. Files from other apps can be opened too, one at a time. Not yet: a test on a real iPhone |

On a real Pixel, two pages took 56 seconds and 518 MB of memory, so about half a minute per page. On a virtual Pixel, a two-page song gave the same 32 bars as on the Mac.

**Twenty new photos** (three books, evening light, curled pages) tested the settings on material they were not chosen on:

- 17 of 20 pages have the right staves and bars with show-through removed, about 12 without.
- The three failures: a short closing section printed next to another line of music, a cello staff above the piano, and a page photographed at an angle.
- In 412 of 434 bars the note lengths add up. Half of the 22 flagged bars were read correctly: beams there cross between the hands.
- Wrong pitches were not counted.

**Titles and composers** were tested on 57 pages. The rules that pick them were adjusted to these pages, so new pages will do a little worse. "Right" means every letter:

| Pages | Title | Composer |
|---|---|---|
| Our photos, 16 first pages | 16 right | 12 of 14 right, 2 with one wrong or missing letter; 2 pages don't name one |
| Our photos, 14 later pages | all left empty, as they should be | all left empty |
| 16 modern pages from Mutopia | 15 right, 1 without its "º" | 16 right |
| 11 pages printed around 1870 | 7 right, 2 with a wrong letter, 2 empty | 8 right, 2 with wrong letters, 1 empty |

Titles printed along a curve are the main gap. The same two models read chord names, see [below](#printed-chord-names-status-on-26-december-2026). They read [lyrics](#lyrics-status-on-26-december-2026) too.

### Guitar and ukulele: status on 25 December 2026

homr reads notes on a single staff, but no tablature (it was removed from its training data on purpose, see [#228](https://github.com/liebharc/homr/pull/228)) and no chord symbols. The steps, in this order:

| Step | State |
|---|---|
| Instrument for each piece, with its octave and sound. Imported files set it by themselves | Built. The lists show an icon for it. The scan screen asks for it with large buttons before the first photo, because the setting was easy to miss. For a guitar, the user can choose nylon or steel strings |
| Tablature worked out from the notes, shown below them or alone | Built. Positions printed in an imported file are kept |
| Arranging piano music for guitar or ukulele, and guitar music for ukulele, as a new piece | First version built: melody and bass, as full as one hand can hold, or chords to strum, in the original or an easier key. See [below](#arranging-piano-music-for-guitar-and-ukulele-status-on-25-december-2026) |
| Pages with notes and tablature, or with chord diagrams | Built: the engine skips both, so that they no longer add wrong notes. Tested on 60 clean or drawn pages, some altered to look like photos, and on nine photos of ukulele books (1 January 2027): all 72 bars were found, and no tablature or diagram was taken for notes |
| Pages with only words and chord names | Built, see [below](#pages-with-only-words-and-chords-status-on-1-january-2027) |
| Fingering numbers beside the notes, which are read as flats | Not yet |
| Chord names above the staff | Built, see [below](#printed-chord-names-status-on-26-december-2026) |
| Pages with tablature only | Not yet, and the app says so. See the [draft plan](#pages-with-only-tablature-draft-plan) |
| Correcting a scan with strings and frets | Not yet. Notes can be corrected as for piano |

Ten first pages of classical guitar music by different composers (Mutopia, clean files, no photos) were compared with their MIDI files. On nine of them, 99.7 to 100% of the notes have the right pitch, although one of these can only be compared by hand because its MIDI file plays the repeats. The tenth has many fingering numbers: 80% right. The rhythm is right for 96 to 100% of the notes on seven of them, and less on the others. No photos of guitar music have been tested, only some from ukulele books, and "Follow me" has been tested with a guitar only on recordings.

### Arranging piano music for guitar and ukulele: status on 25 December 2026

"Arrange for guitar" and "Arrange for ukulele" in the menu of a piano piece open a screen with a preview that can be played. The result is kept as a new piece, and the original stays as it is.

- **Which notes:** the melody always stays. The bass comes next, moved up by octaves where the instrument has no such low notes. A low left hand moves up bar by bar, so that broken chords keep their shape, but never above the melody of the bar. Other notes fill the space only if one hand can hold them together with the long notes.
- **Simple version:** the melody, and bass notes in place of chords and broken chords.
- **Key and octave:** chosen by how many notes stay, how high up the neck they lie, how often the hand jumps, and how many open strings there are. Another key is suggested only if the original is not already a good one for the instrument, and only if it is clearly easier.
- **Ukulele:** it has only four strings and nothing below middle C, so the bass becomes a second voice close to the melody. Only the first 12 frets are used, because small ukuleles have no more. The fourth string is tuned high (G4), as is usual.
- **Tests:** on 168 arrangements for each instrument of examples, scans and test pages, every note can be played, and all bars keep their length except in one badly read scan. No guitarist has judged the results yet.
- **Not yet:** the speed of the piece does not count. The strings are chosen by the app and cannot be changed.

**Guitar music for ukulele** (26 December 2026): "Arrange for ukulele" is now also in the menu of guitar pieces, with the same three versions.

- **Pitch:** the notes are taken as they sound, an octave lower than printed. A second staff with the same music as tablature is left out.
- **Broken chords:** on a guitar they often share one voice with the melody. A bar counts as broken chords if at least half of its notes, together with the bars before and after, are next to one that is at least three semitones higher. In tunes this was seldom more than 40%. The other notes then stay below the melody. If a note has no place on the ukulele, the nearest note of the bar that has one is played instead, so that the picking goes on.
- **Bass:** each note moves up only as far as it has to. Notes above a long bass matter more than holding it.
- **Key:** another key is always tried, because the strings of a ukulele are like the upper four of a guitar, but higher. In 13 test pieces, notes above the seventh fret went down from 17% to 6%.
- **Chords to strum:** a guitar piece of this kind keeps its chords and its melody, and gets the finger diagrams for ukulele. The other versions are not offered for it.
- **Tests:** of 13 pieces (two examples and eleven scanned pages), the full version keeps 98% of the notes, all of them can be played, and all bars keep their length. The 420 arrangements of 70 files made without this are exactly as before. No ukulele player has judged the results yet.


### Making piano music easier: status on 29 December 2026

"Make it easier" in the menu of a piano piece opens a screen with a preview that can be played. The result is a new piece, and the original stays as it is.

- **Reach:** seventh, octave, ninth or as written. Notes that are too far from the melody (right hand) or from the bass (left hand) move by an octave, or are left out if they would only double another note or sound muddy.
- **Notes at once in each hand:** 2, 3, 4 or as written. The melody and the bass stay. Then notes count more if no other one has their name, and the third more than the fifth.
- **Accompaniment:** as written, once a beat, or only on the main beats. Broken chords become chords. The melody keeps its rhythm, also when the left hand has it below chords after the beat, but between the beats it has no chords.
- **Key:** up to two keys with fewer sharps and flats, the easiest first. What counts is the key signature, how many notes are on black keys, and how far the piece moves. The key changes first, so that reach and number of notes fit what is played. Singers and chord names move too, and printed fingerings go, because the fingers fall on other keys.
- **Tests:** all 48 combinations on four examples, and three combinations on 29 local scores and scans. No chord is wider or has more notes than chosen, and all bars keep their length. No pianist has judged the results yet.
- **Not covered:** fast runs in the melody, jumps of the left hand, notes held in one hand while it plays others far away (as in the original, this needs the pedal), and music with several equal voices, such as fugues.
- **Later:** only for chosen bars.

### Printed chord names: status on 26 December 2026

The engine reads names such as "Bbm", "D/F#" and "N.C." above the music, finds the beat for each, and writes them into the score as standard chord symbols. The player shows them, and "Chords to strum" uses them.

- **How:** the strip above each line of music is straightened, enlarged and read with the two models that also read the title. The finder misses single letters at their normal size, so the strip is read at two larger sizes. This needs no new model.
- **Finding the beat:** from the note below the name. Between two notes, such as over a long one, the time is worked out from the distance and moved to the nearest beat.
- **What is left out:** letters that mark sections, barre marks for the guitar such as "C5", words in lyrics and headings, and anything read with little certainty, such as pencil marks. Telling a section letter from a real A or B chord is partly a guess. German names, in which H is B and B is B flat, are translated if there is clearly an H.
- **How often this is right:** on ten photographed pages with 117 names, 115 were found, and all of those were read correctly. The two others are on a page with a coda beside the last bars, where part of the staff was not recognised. In 97% of the beats the right chord is in force, and all 32 changes within a bar are on the right beat. The sizes and limits were chosen with these pages, so other books may do worse. On 20 pages without chords, no name was added.
- **Dots in chord diagrams** (1 January 2027) were sometimes read as very high notes. The diagrams are now painted over in the copy of the page that the note model gets. They are small drawings off the staves with at least six closed cells, which nothing else in music has. All diagrams on nine photos were found, two bars got better, and nothing changed on pages without diagrams.
- **Above chord diagrams** (1 January 2027): the names stand higher there, so the strip above the music is now 13 spaces of the staff high instead of 8. On nine photos from ukulele books, 89 of 90 names are found instead of 36. Nothing changed on the 28 earlier pages with music.
- **Other kinds of names:** the ten pages have mostly simple ones. 69 kinds of names, printed in five fonts, were understood in 98% of the cases, but this was clean print and not a photo. The sign "ø" is not known to the model.
- **Cost:** about 3 seconds per page on a virtual Pixel, and less if there are no names. No more memory than before.
- **Correcting:** "Chords" on the correction screen, or a tap on a name. A tap on a note goes back to the notes. A name can be changed, removed, added, or moved to another beat, next to the photo. This also works for pieces without any names, so older scans can get theirs by hand.
- **Not yet:** adding names to older scans automatically (they have to be read again), and names between two staves.

### Lyrics: status on 26 December 2026

The engine reads the words printed below a staff, in several verses, and the player shows them below the notes. They also appear in arrangements for guitar and ukulele, and next to chords to strum.

- **Reading:** the space below each staff is straightened and read with the two text models that the app already has. Pages with words are read a second time at another size, which finds a few more short ones. On nine photographed pages, about 640 syllables were found, and 2 short ones were missed.
- **Finding the note:** by the place of each syllable, while all syllables of a line keep their order. A few places of notes are read wrong, and are then taken from the notes around them. No wrong match was found when looking at all lines. Words that are called out over a rest go to the rest.
- **Hyphens:** from the text, or from the short dash in the picture, which can be far away from both syllables.
- **Verses:** from the lines that stand below each other. When repeats are written out in the player, each time shows its own verse. Bars that are played once show all verses.
- **What is left out:** playing instructions, stains, noteheads, and scans with fewer than eight syllables. On ten pages without lyrics, none were added.
- **Other languages:** drawn text in German, French, Spanish, Italian and Polish was read correctly, with all accents. No photo of such a page was tested.
- **Cost:** about 2.5 seconds for a page with lyrics on a virtual Pixel, and no more memory than before.
- **Limits of the test:** nine pages from five songs, all in English and with the text between the hands. It was judged by eye, and the rules were made with these pages. A separate staff for the voice was not tested.
- **Correcting:** "Lyrics" on the correction screen, or a tap on a word. As in other notation programs, a space or a hyphen goes on to the next note, also into the next bar. Words can be moved by one note together with those after them, as far as the first note without a word in this bar or the next. Words further on stay, because their places come from the photo. New verses can be added, and words can be typed into pieces that have none.
- **Not yet:** lyrics below the lowest staff of a choir.

### Chords to strum: status on 25 December 2026

The third version of an arrangement has two parts: chords to strum, with their names, finger diagrams and arrows for the strokes, and below them the melody for a voice or another instrument.

- **Finding the chords:** names in an imported file are used if there are any. Otherwise they are worked out from the notes, beat by beat: which of 84 chords fits best, with a cost for each change so that they don't change too often. Seven kinds are known: major, minor, 7, m7, maj7, sus4 and dim.
- **How often this is right:** compared with the chord names printed on ten scanned pages of songs. On the four used for tuning, 95% of the beats are right. On the other six, which were looked at only once, 92%, and 75 of 80 bars begin with the right chord. Most mistakes are in one riff without a clear chord. Only the root counted, and whether the chord is major, minor or diminished. With 7, maj7 and sus4, no difference to a major chord was made. Classical pieces have no printed chords to compare with, and strumming suits them less.
- **How to hold them:** a table of the usual shapes. Some can move up the neck as barre chords, and the easiest one is taken. Tests check that each has only notes of its chord.
- **Patterns:** once per chord, every beat, a light one, and a folk pattern (a waltz in 3/4). They adapt to the time signature. A new chord always gets a stroke down.
- **Changing chords:** a tap on a chord opens buttons for its root and kind, for any beat, both in the preview and in the saved piece. The pattern can be changed there too.
- **Sound:** steel strings for the chords and a piano for the melody, about equally loud, so that they can be told apart. The melody can be switched off, and nylon strings can be chosen.
- **In the file:** plain MusicXML with chord names, diagrams and strokes, so that other programs can read it. A field with the name of the pattern tells Quavy how to write the strummed part again after a change.
- **Printed names:** if the page has chord names, those are used instead of a guess from the notes.
- **Not yet:** lyrics, patterns of one's own, a capo, and other shapes for a chord. No guitarist has judged the results yet.

### Pages with only words and chords: status on 1 January 2027

Songbooks for guitar and ukulele often print only the words, with chord names and sometimes short bar lines above them. The engine reads such pages when it finds no staves, and the result is a piece with chords to strum and the words below them. Strumming patterns, changing chords, "Follow me" and printing work as for other strummed pieces.

- **How** ([chord_sheet.cpp](engine/src/chord_sheet.cpp)): the two text models that the app already has read the page at three sizes. The tilt of the words shows how the page bends. After straightening, each chord and each bar line goes to the line of words below it. This needs no new model.
- **Guitar and ukulele:** only the names of the chords are read, not the diagrams, so both work the same. The diagrams in the player are our own, and may show another way to hold a chord than the book. With "Piano" as the instrument, the app says that there are only words and chords.
- **How often this is right:** on four photos from one ukulele book, all 142 printed bars were found with the right chords. Guitar was tested with twelve drawn pages of three old songs in four layouts (with and without bar lines and diagrams, and with names in square brackets), altered to look like photos: 311 of 312 chords, 261 of 262 bars and 99% of the words. The rules were made with these pages, so other books will do worse. No photo of a guitar book was tested.
- **Time signature:** the page does not tell it, so it is 4/4 until the user changes "Beats in a bar" in the player's settings.
- **When words are sung:** not printed either. They are spread between the chords and bar lines, by their places on the page.
- **Without bar lines**, each chord gets a bar.
- **Words before the first bar line of a row** belong to the end of the bar before, unless that was closed by a bar line. Then they get a bar of their own, which is right for some songs and one too many for others.
- **Not yet:** correcting the words, adding and removing bars, repeat signs, pages with two columns, and a capo.

### Pages with only tablature: draft plan

Status on 25 December 2026: a draft with first tests. Nothing of this is in the app yet.

**Goal.** Photograph a page that has only tablature, and get a piece that can be shown, played and corrected like any other. This covers printed tablature with six lines (guitar) or four (ukulele).

**What makes it different.** Tablature says which string and fret to play, so the pitch follows directly from the tuning. The rhythm is the hard part. Some pages print it as stems and beams below the staff, and many leave it out.

**Why we need our own reader.** homr cannot read tablature. [guitar-tab-omr](https://huggingface.co/kk9293/guitar-tab-omr) can, but it expects one clean, cropped line of music, is 194 MB large and has an unclear licence. We found no free collection of labelled tablature photos to train with. Tablature is also simpler than notes: straight lines with numbers on them. Classic image processing and the text model that is already in the app may therefore be enough, and the app would not grow.

**First tests.** A prototype read six drawn pages (120 bars, six fonts, four for guitar and two for ukulele), once clean and once altered to look like photos:

| | Clean | Like a photo |
|---|---|---|
| Numbers with the right string and fret | 97% (89–100% per page) | 87% (76–100%) |
| Bars with the right rhythm, using the printed stems and beams | 88% | 60% |
| Bars with the right rhythm, using only the spacing | 91% | 66% |

- These figures are too good for real pages. One program drew all of them, with very regular spacing and only simple rhythms in 4/4, and the prototype was developed on the same pages. **No real photo has been tested.**
- Most wrong bars on the altered pages come from missed numbers and false bar lines. Finding these more reliably comes before better rules for rhythm.
- Stems alone are not enough: on these pages, half and quarter notes look the same. The reader has to combine stems, spacing and the rule that each bar must add up.

**How it would work**

1. **Find the staves.** Look for groups of four or six evenly spaced lines, straighten them, and find the bar lines. This needs none of the large models. The prototype takes about 2 seconds per page on a Mac.
2. **Read the numbers.** Remove the lines, cut out what is left on each string, and read it with the text model, limited to digits and "x" for a muted string.
3. **Work out the rhythm.** Collect the stems, flags, beams, dots and rests, then choose the note lengths that fill the bar and fit the spacing best. If the page prints no rhythm, only the spacing is left. The app then says that the rhythm is a guess.
4. **Write the score** as MusicXML with string, fret and pitch, so that library, player and sharing work as they do now.

**Changes elsewhere**

- **Engine:** gets the name of the instrument instead of today's yes or no for strings. It marks each staff as notes, tablature or chord diagram instead of deleting some of them. The rules for telling them apart exist already and were tested on 65 pages.
- **Tuning:** a new choice in the details, with standard, dropped D, a half step lower, and capo. Changing it keeps the frets and changes the pitches. Today the pitch decides and the fret follows, so the score has to record which of the two leads.
- **Correction screen:** choose a string, type a fret, change the length. Without this, a wrong number can only be corrected by its pitch.

**Steps**

| Step | Result | Go on if |
|---|---|---|
| 1. Collect about ten photos of real tablature pages, some with and some without printed rhythm. Write down the right numbers for a few of them | A fair test | |
| 2. Improve the prototype on half of the photos and test it on the other half | Real figures for numbers, bar lines and rhythm | At least 95% of the numbers are right. Otherwise, train a small model on drawn numbers first |
| 3. Build steps 1, 2 and 4 of the reader into the engine, with rhythm from spacing | First version in the app: right frets, rough rhythm | |
| 4. Correct strings and frets | Mistakes can be fixed on the phone | |
| 5. Rhythm from stems, flags, beams and rests | Better playback | Most bars with printed rhythm need no correction |
| 6. Tuning and capo | Right pitches for other tunings | |

Step 4 comes before step 5 because even a good reader makes mistakes, and because it also helps with pages that print no rhythm.

**Later:** hammer-ons, pull-offs, slides and bends; strumming patterns; using the tablature on pages with both to check the notes; bass and banjo.

**Not planned:** handwritten tablature, old lute tablature with letters, and tablature typed as plain text with dashes. The last kind is better imported as text than photographed.

**Main risks**

- Photos of real books may be much harder than the drawn pages: thin grey lines, small numbers, curved pages, and text close to the staff.
- Without printed rhythm, playback can only be approximate. The player needs to work well with a rough rhythm.

### Sharing from phone to phone: draft plan

Status on 25 December 2026: step 1 is done. The app can open received pieces on Android, and sharing works between two real Android phones. The other phone was picked from the list, because one of the two has no NFC, so tapping is still untested. The other steps are a draft.

**Goal.** Two people sit next to each other, and one gives the other a piece, without an account, a server or a cable. The piece arrives with its title, composer, instrument and speed, and is ready to play.

**Main idea.** Phones can now do the tapping themselves, so we don't build our own. The app already hands a piece to the phone's share menu. What was missing is the other half: Quavy could not open a piece that arrives.

**What phones offer today**

| From → to | How | Needs |
|---|---|---|
| Android → Android | [Tap to Share](https://support.google.com/android/answer/17161144): tap Share, then hold the tops of the phones together | Pixel 6 or newer, or [a few recent phones](https://blog.google/products-and-platforms/platforms/android/android-drop-december-2026) from Xiaomi, Oppo and Motorola. Samsung is announced |
| Android → Android, other phones | Quick Share: choose the other phone from a list | Most phones with Google's services |
| iPhone → iPhone | [AirDrop](https://support.apple.com/en-us/102538): open the file, then hold the phones together, or choose the person from a list | iOS 17 for holding them together, and the other person in your contacts |
| Android ↔ iPhone | [Quick Share with AirDrop](https://support.google.com/android/answer/9286773), chosen from a list. [Tapping does not work](https://www.makeuseof.com/android-brings-back-tap-to-share/) | Pixel 8a or newer to send, Pixel 9 or newer (not 9a) to receive, or certain other phones. The iPhone must be set to receive from "Everyone for 10 minutes" |

The receiver has to accept. None of the pages says that tapping needs the internet, or that an app has to be changed for it. None promises that it works with every kind of file either, so step 1 tests this first.

**Why not our own tapping**

- **Contactless chip (NFC).** An Android app can act as a contactless card that another phone reads. An iPhone app can only do so [in the European Economic Area](https://developer.apple.com/support/hce-transactions-in-apps/), with Apple's approval and for a registered organisation. Sending from an iPhone would therefore not work for most people.
- **Local Wi-Fi.** It would send music over a network. The app goes online only to look for updates, if the user allows it, and never with anything from the library.
- **Bluetooth.** Possible between both systems, but it means another permission and a lot of code for each system, to rebuild what the phones already do.

**First tests**

- **Receiving on Android 16 (virtual phone).** Android does not know music files and labels `.mxl` and `.musicxml` as "unknown type". Quavy therefore registers for unknown files. It is then offered under "Open with" when a music file is tapped in Downloads, and in the Share menu of other apps. The price is that it is also offered for other unknown files, and then says that they are not a score.
- **Size.** Pieces are tiny. The six examples have 2 to 14 KB, and a typical scanned page about 3 KB. This makes QR codes possible, see step 5.
- **Not tested:** real tapping, which needs two phones with NFC, and anything on an iPhone.

**How it would work for the user**

1. **Give.** Tap Share in the menu of a piece, or later in the player, then hold the phones together or choose the other phone. A short hint explains this the first time, next to the copyright reminder.
2. **Accept.** The other person accepts the file and taps it. On Android it is in Downloads, in the folder "Quick Share".
3. **Add.** Quavy opens and shows title, composer and instrument, with the buttons "Add to library" and "Cancel". If the same piece is already there, it offers to open that one, or to keep both.

Someone without Quavy can still open the file in MuseScore and similar apps.

**What is sent**

- Still one `.mxl` file. It is a zip file, so it can hold a small extra file with Quavy's own details. Other apps should ignore it, which we test with MuseScore.
- **Sent:** title, composer and instrument as the user sees them, the chosen speed, the speed mark read from the page, and an identifier to recognise the same piece. Today, a changed title or composer is kept only in the library and not written into the score, so the receiver can get the old one.
- **Not sent:** favourite, collections, when it was last played, and the photos. Photos could become an option, but they are large, and copyright matters even more for them.
- Files from others are checked before they are added. A limit on the unpacked size exists already. New is that only known details with sensible values are accepted.

**Steps**

| Step | Result | Go on if |
|---|---|---|
| 1. Open a received file on Android, from Downloads and through "Share" in other apps. Then try tapping with two real phones | Tapping works from one library to the other | The file arrives and opens. If tapping refuses music files, use the list in Quick Share |
| 2. Send the details along, and show the "Add to library" screen | The piece arrives complete, and not twice | |
| 3. Share button in the player, with the hint | Easy to find | |
| 4. Share a whole collection as one file, with the pieces in their order | A teacher can hand over a whole programme | |
| 5. QR codes, for pairs of phones that the table leaves out | Works between any two phones with a camera | Only if step 1 shows that people need it |
| 6. The same on iPhone. Opening received files and the share menu work in the simulator, which has no AirDrop | iPhone to iPhone, and iPhone to Android | |

**QR codes (step 5).** One phone shows a series of codes, and the other films them with Quavy until it has them all. This needs no connection at all. In a first test on drawn codes, altered to look like photos, codes with 400 to 700 bytes were read in 6 to 8 of 10 single pictures, and those with 1,000 bytes or more never. At 600 bytes each, a typical page needs 6 codes and the longest example 21. With several codes a second, that should take a few seconds, but this is an estimate and not a measurement. The app would need a live camera view, which it does not have yet.

**Main risks**

- Tap to Share is new, and only on some phones. It is an extra: the list in Quick Share and AirDrop does the same with one more tap.
- After accepting, the receiver still has to find and tap the file. We cannot remove this step on Android, only explain it.
- F-Droid users without Google's services have no Quick Share. For them, QR codes or another sharing app are the way.

### Milestone 4: status on 24 December 2026

The first version of the correction screen is built. It shows one bar at a time: the photo on top, the notes below. Tapping a note in either place selects it. If a bar is wider than the screen, a fade and an arrow show on which side it goes on. If a bar doesn't add up, times in which a voice has nothing are shown as grey rests, which can be deleted or filled.

| Part | State |
|---|---|
| Pitch, sharps and flats, length, dots, triplets, rests, ties | Built |
| Adding and deleting notes, chords and bars | Built |
| Names of chords | Built: letter, kind, bass and beat |
| Lyrics | Built: typing, removing and moving words, in several verses |
| Clef and key | Built. Changing one also corrects the notes that follow from it |
| Time signature and repeat signs | Built |
| Marking bars that don't add up | Built. The user can confirm that a bar is right |
| Marking notes that the engine was not sure of | Built (27 December 2026): dashed on the photo and in the notes, and their bars count as "to check" |
| Warning about photos that were hard to read | Built (27 December 2026): in the library and the details, and "Take again" for a single page |
| Undo, listening to a bar, going back to the first version | Built |
| Adding a second voice, moving notes to the other hand, slurs, dynamics | Not yet |
| Joining or splitting wrongly read lines of music | Not yet. Such pages are better photographed again |

- **The bar check** flags 4 of the 434 bars from the twenty new photos, and all four are real mistakes. The simpler check used before flagged 22. It finds wrong lengths only, not wrong pitches.
- **Uncertain notes.** The reading model gives a probability for everything it reads. Notes below 0.9 were wrong in 40–45% of cases. On good photos only 0.3% of the notes are marked, on poor ones 14%. The marks find about half of the mistakes, and nearly all bars with the right lengths but something else wrong. Notes that were left out have no probability, and some mistakes are made with full confidence. Clefs, keys and time signatures are not marked. Older scans get marks when they are read again.
- **Photos that were hard to read.** A page gets a warning if at least 5% of its notes (and at least 8) are uncertain, or half of them. Pages without any notes get a quieter hint, because most are covers. A piece that can be played stays until its new photos have been read. The ten real photos had up to 3.2%, poor test photos 5.6–55%. Sideways pages give only a few notes, mostly uncertain.
- **Sideways photos.** The first check for them wrongly turned 8 of 30 upright test photos, mostly blurred ones, because faint staff lines got lost while thick stems stayed. It now follows long thin lines that may bend a little, and only turns a photo if at least twice as many of them go down as across. It only looks at the paper, because wood has long thin lines too. No upright page of music was turned among the 30 real photos, 120 test photos (90 of them made only for this test) and 114 other pages. Turned sideways, two of these pages were missed: a blurred one with little on it, and an old scan with broken staff lines. Close-ups, pages on wood and photos held up to 10° askew work too. Covers mostly stay as they are. Since 1 January 2027 there must also be at least three such lines, because the fold of a book is often the only one on a page without staves. **Still wrong:** a page that fills only a third of a photo of a strongly striped table, and staff lines that can hardly be seen.
- **Idea for later:** after one photo is replaced, all pages are read again. Keeping the result of each page would save about half a minute for every good one.
- **Endings and jumps.** First and second endings are often missed: on nine photos from ukulele books, none was found. Jumps such as "D.S. al Coda" and the signs for them are not read at all, so the player goes straight on. The text models read the words of both.
- **Idea for later:** offer the model's second choice for an uncertain note with one tap. It was right for about 40% of the mistakes.
- **Testing:** 81 automatic tests, and random button presses on nine scores in two browser engines. On a virtual Pixel, correcting, saving and going back were tried by hand.
- **Still open:** this milestone is done when a typical page can be fixed faster than typing it in. That needs a trial by a real user.

For test images that we may keep in the repository, [scan-bench](https://github.com/fermata-music/scan-bench) looks suitable: public-domain scans with checked transcriptions.

### Following the player: status on 27 December 2026

"Follow me" in the player listens through the microphone and moves the score along with the playing. The sound is neither stored nor sent anywhere.

**What it is for.** The player is expected to go through the piece in order. The score should stay roughly centred: it waits when they pause, and mistakes or noises in the room must not move it to another place. A first version found new places faster, but was too nervous in real use.

**How it works.** The app knows which notes to expect. For every place in the piece and thirteen tempos it keeps a probability (a hidden Markov model). About 30 times per second it compares the new sound with what each place should sound like, and pays most attention to the start of notes. Three things keep it calm:

- A knock has a bit of every pitch, but a note has narrow peaks. Sounds without peaks hardly count.
- The marker goes on only after a sound that is like one of the next notes, and it glides instead of leaping. If it is up to four beats ahead, it waits there for up to three seconds instead of twitching back.
- It never leaps ahead, except over a repeat that is left out. If the player is further on, it hurries there at up to three times the tempo. It leaps back, by up to eight bars, only after that place has fitted far better for three seconds.

**Piano: how well it works.** Tested on new recordings that were made after most of the tuning: 18 pieces with simulated players, and real recordings ([Vienna 4x22](https://repo.mdw.ac.at/projects/IWK/the_vienna_4x22_piano_corpus/index.html)) with noises added. The noises are talking, knocks, coughs, paper, chairs and ringing.

| | 25 December | Now |
|---|---|---|
| Within four quarter notes of the right place | 96% | 96% |
| Within one quarter note | 90% | 88% |
| Sudden moves ahead in ten minutes | 1.5 | 0.1 |
| Sudden moves to a wrong place in ten minutes | 1.2 | 0.5 |
| Any visible move back in ten minutes | 16.4 | 4.5 |
| Back in place after going back some bars | 3.2 seconds | 4.6 seconds |
| Back in place after leaving out a repeat | 3.0 seconds | 3.1 seconds |

The first version of all had 17.7 wrong leaps in ten minutes. "Sudden" is what a player sees: more than two quarter notes within half a second, beyond twice the tempo.

- Real recordings without noises: within one quarter note for 99% of the time, as before.
- **Weak points:** talking or ringing during a long pause can still move the marker on by some notes. One hand alone is right for about 80% of the time.

**Guitar and ukulele, picked notes.** The same method works, tested with recorded guitar notes and on 30 real recordings of melodies ([GuitarSet](https://zenodo.org/records/3371780)): within one quarter note for 98 to 99% of the time.

**Chords to strum** have a follower of their own ([chord-follower.ts](score-view/src/chord-follower.ts)). Hardly anyone strums exactly the pattern shown, and many sing along. So it compares the mix of all notes, whatever their octave, with the chord of each place, and expects strums on a steady beat. When the next strum is long overdue, it waits. It starts only on a sound like the first chord, or after several strums. Where the piece itself has bars without a chord, it goes on at the same tempo and waits for the next strum after them.

| Within one quarter note, on songs and a guitarist not used for tuning | First method | Now |
|---|---|---|
| Real strumming, with only the chords known (10 recordings) | 23% | 78% |
| Simulated guitar with an artificial singing voice | 32% | 82% |
| Simulated ukulele with an artificial singing voice | 50% | 71% |
| Simulated, other patterns than shown | 69–99% | 93–99% |

The strumming follower has the same calm marker since 27 December: sudden moves to a wrong place fell from 1.9 to 0.3 in ten minutes, and it is within one quarter note as often as before.

**Waiting for the right notes** is for practising, and is chosen in the player's settings ("When I play: Wait for me") or with a long press on "Follow me". The marker stands at the next notes until they are played. Wrong notes don't move it, and no note can be left out. It can wait for one hand only. "Skip" passes over a note, dragging the score goes to any beat, and a loop starts again by itself. If a piano accompanies a singer, only the piano counts, as far as the file tells them apart. Grace notes and the ends of ties are not waited for. It is not offered for chords to strum.

How it works ([waiter.ts](score-view/src/waiter.ts)): it takes the sound that is new, and works out which keys could have made it. A key counts if it stands out from its neighbours, and a step is done when all of its keys were struck within 1.5 seconds. So chords can be broken, and the tempo does not matter. It reacts after about 0.1 seconds.

Tested with recorded piano notes in five rooms, and a simulated player who watches the marker and makes mistakes. The ranges are for three groups of pieces and rooms. Two groups were not used for most of the tuning, but the last fixes were checked on all three.

| What is played | Result |
|---|---|
| The right notes | Not recognised in 0.4–2.4% of cases, so they have to be played again |
| The right notes | The marker goes one step too far in 0.8–2.6% of cases, mostly when a note is repeated or an octave follows |
| A wrong note a semitone or a whole tone away | Accepted in 4–12% of cases |
| A wrong note an octave away | Accepted in 30–40% of cases, because the two sound so alike |
| The next note, leaving one out | Accepted in 2–8% of cases |
| A chord with one note missing | Accepted in 14–22% of cases; only about 30 were tried |

- Recordings of real pianists at concert speed: 2–5% of the steps are missed, and 13% in a fast waltz with chords of four and five notes. Guitar notes: 2%.
- The same note can be repeated about three times in a second. If it is faster, some strokes are lost. The same goes for steps up by an octave at more than five notes in a second.
- Talking next to the instrument moves the marker on by one to nine notes in a minute.
- We tried a sign for wrong notes, but it also came after one of ten to fifteen right notes. So there is none: the marker just stays.

**No other settings.** Strumming is recognised from the piece. We tested a mode that never goes back (worse for everyone, because it stays lost after a slip) and one that goes back faster (1.4 seconds faster, but three to four times as many wrong leaps). Neither is worth a choice for the user.

**Still open:** waiting for notes with a real phone and piano, a real phone next to a real guitar, real singing, noises while strumming, and anything on an iPhone.

### Milestone 0: first recognition results

Tested on 24 December 2026 with homr 1.0.0 on a Mac, using ten phone photos of printed piano arrangements (175 bars, about 3,150 notes). All are clean modern prints from one phone, so harder material may do worse.

| Preparation of the photo | Pages with the right staves and bars |
|---|---|
| None (nine of ten photos were stored sideways) | 0 of 10 |
| Turned upright | 6 of 10 |
| Turned upright, faint marks removed | 10 of 10 |

- **Sideways photos fail completely.** Phones often store a photo sideways when held flat over a page, so the app must find the right way up by itself.
- **Print showing through from the back of the page** was read as extra staves. Turning faint marks white fixed this, but the setting is delicate: slightly weaker or stronger settings each broke at least one page. It was also chosen using these same photos, so it needs testing on new ones.
- **Notes:** after preparation, a comparison by eye found about 15 wrong or missing notes, plus some missing ties. They were all in bars where the page curls towards the spine. Flattening the page is therefore the next thing to try.
- **Bar-length check:** checking each hand separately caught two of the damaged bars, but it also flagged two correct bars where notes cross between the staves. It cannot find wrong pitches.
- **Still open:** older or denser prints.

The preparation script is in [prototypes/recognition](prototypes/recognition/).

The player comes before scanning because it is useful by itself with existing MusicXML files, and it tests the main idea early. Milestones 1 and 2 are independent and can run side by side.

## After version 1

In rough order of priority:

1. **Better recognition** (secondary goal). Milestone 0 gives us a list of the most common mistakes. We then work from cheap to expensive:
   - better photos: cropping, lighting and blur warnings;
   - rule-based fixes, such as bars whose note lengths don't add up;
   - more training data and retraining. homr names data quality as the most important factor. Corrections that users choose to donate could help, but only for music that is free of copyright.

   Improvements go back to homr where possible, so that we don't maintain a separate version of its models.
2. **F-Droid.** See below.
3. **More instruments:** guitar and ukulele have begun, see [above](#guitar-and-ukulele-status-on-25-december-2026). Then other single-staff instruments, then ensembles with a choice of which parts to show. Transposing instruments such as clarinet need separate handling of written and sounding pitch.
4. **Lyrics.** Built, see [above](#lyrics-status-on-26-december-2026). Not tested yet with a separate staff for the voice, or with a photo in another language.
5. **Following other instruments** by microphone. The first version is for piano.

### Printing: status on 30 December 2026

"Print or save as PDF" in the menu of a piece opens Android's own print window, where the user chooses a printer or a PDF, and the size of the paper.

- **Layout:** alphaTab draws the score for the width of A4 ([print.ts](score-view/src/print.ts)). Each line is a picture that must not be cut and becomes as wide as the paper. The browser part of Android divides them into pages and numbers these. Repeats stay as signs. alphaTab's note is on the first line.
- **Guitar and ukulele:** the user first chooses notes, tablature or both, or for a piece to strum, whether the melody is there too.
- **Scans:** if there are uncertain notes, the app offers a look at them first.
- **Tested:** in the emulator, up to a saved PDF. In a browser on a computer with A4, A5 and Letter. Not yet with a real printer.
- **Not covered:** iPhones, which have no such entry in the menu, and a choice of note size.

### Ideas from 30 December 2026

Not decided yet, apart from the score previews, which are built. The speed trainer and hearing one hand are good next steps, because the practice coach would build on them.

**Big**

- **Practice coach.** "Wait for me" already hears which notes are played. Quavy could remember the bars where the player hesitates or slips, tint them in the score, and offer to practise the hardest ones: as a loop, or in an easier version. The hard part is telling a real slip from a note that the microphone misheard.
- **Another key.** Move a song to suit a voice. An easier key for piano pieces is built, as part of "Make it easier".
- **Fingering for piano,** above all in easier versions. Hard to do well, and a pianist has to judge it.
- **Setlists:** pieces in the order of a lesson or a performance, one straight after the other.
- **Pages with tablature only.** See the [draft plan](#pages-with-only-tablature-draft-plan).

**Small conveniences**

- **Speed trainer:** a loop gets a little faster each time, for example from 60% to 100%.
- **Hear one hand** while playing the other.
- **Make only chosen bars easier.**
- **Bookmarks and notes** on a bar.
- **Pedals** (Bluetooth) that move the score on, or start and pause it.
- **Open PDFs from other apps** through Android's "Share" menu.

**Beauty**

- **Score previews:** built on 30 December 2026. Cards under "Recently played" show how a piece begins: the melody for piano, tablature for guitar and ukulele, and the first chords of a piece to strum. The drawing is our own ([thumbnail.ts](score-view/src/thumbnail.ts)), because alphaTab's needs its note next to it. The normal list has none, where they would be too small and too busy.
- **Notes light up** as they sound, or a **ball** bounces from note to note: both built on 30 December 2026 as a choice in the player ("Marker": line, notes or ball, for all pieces). The ball lands on each beat, and on notes in between if a hop takes at least an eighth of a second. All markers wait for the delay of the phone's sound, which the browser reports. alphaTab leaves it out, so that they were ahead of what one hears, above all with wireless headphones.
- **A quiet ending:** after the last bar, how long the user has played, and "Again" or "Next piece".
- **Practice calendar:** the days with music, kept on the phone, without streaks or reminders.

### What F-Droid would take

F-Droid accepts only open-source components, which rules out Google's document scanner. Our own scanner is a modest job, because OpenCV is already in the engine:

- find the page as the largest four-sided shape, then straighten it;
- let the user drag the corners when that fails.

homr also flattens each staff itself, so the page doesn't have to be perfectly flat. The larger unknown is packaging: every library in the app must meet F-Droid's rules, and we have not checked this yet.

To keep the option open, version 1 puts the scanner behind a small interface so it can be swapped, and avoids other closed-source libraries.

## Main risks

| Risk | Response |
|---|---|
| Too many recognition errors | Measure in milestone 0; correction screen; photo mode; send improvements back to homr |
| Licence conflict with app stores | Offer the Android app on GitHub, which needs no store; follow the steps under "Licences" before a store release |
| The C++ version falls behind homr | Follow tagged homr releases only; use the comparison tests to update |
| Slow or memory-hungry on older phones | Lower-precision models, background processing, a stated minimum phone |
| Scrolling stutters in the web view | Test in milestone 0; Verovio can also be built as native code |

## Proposed repository layout

```
app/        React Native app (TypeScript)
engine/     C++ recognition library and desktop tool
score-view/ web page that shows and plays the score
prototypes/ throwaway experiments
testdata/   public domain photos with correct MusicXML
docs/       design notes and contributor guide
```
