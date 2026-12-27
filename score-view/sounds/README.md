# Sounds

Smaller versions of instruments from the [FreePats project](https://freepats.zenvoid.org), most of them put together by roberto@zenvoid.org:

| File | Original | Recorded by | Licence |
|---|---|---|---|
| `piano.sf3` | [YDP Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html), 2016-08-04: a Yamaha Disklavier Pro | Dr. Mikhail Krishtal and his team at Zenph Studios, for One Laptop per Child | [CC BY 3.0](licences/piano.txt) |
| `nylon.sf3` | [Spanish classical guitar](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html), 2019-06-18 | Roberto | [CC0](licences/nylon-and-ukulele.txt) |
| `steel.sf3` | [FSS Steel-String Acoustic Guitar](https://freepats.zenvoid.org/Guitar/steel-acoustic-guitar.html), 2020-05-21 | Gary Campion, FlameStudios | [GPL 3 or later, with an exception for music](licences/steel.txt) |
| `ukulele.sf3` | [Ukulele](https://freepats.zenvoid.org/GuitarFamily/ukulele.html), 2026-08-11: a Flight Fireball tenor | Mateusz Dąbrowski | [CC0](licences/nylon-and-ukulele.txt) |

Changes: fewer recordings, which end once the note has faded away, without the highest frequencies, all about equally loud, and packed as Ogg Vorbis. [make-sounds.py](make-sounds.py) makes the files from the originals (the SF2 versions in the best quality).

The recordings are unpacked before a piece can be played, which takes time and memory. The player only loads those that a piece needs (see [sounds.ts](../src/sounds.ts)). It relies on the way `make-sounds.py` writes the files: each recording has five values, first its keys and then its loudness.
