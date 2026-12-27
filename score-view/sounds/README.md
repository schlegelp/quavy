# Piano

`piano.sf3` is a smaller version of the [YDP Grand Piano](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) (release 2016-08-04):

- Recorded on a Yamaha Disklavier Pro by Dr. Mikhail Krishtal and his team at Zenph Studios, for the sound library of One Laptop per Child
- Made into a SoundFont by roberto@zenvoid.org for the FreePats project
- Licensed under [Creative Commons Attribution 3.0](LICENSE)

Changes: three of the five loudness levels, shorter notes without the highest frequencies, all notes about equally loud, and packed as Ogg Vorbis. [make-piano.py](make-piano.py) makes it from the original.

The recordings are unpacked before a piece can be played, which takes time and memory. The player only loads those that a piece needs (see [sounds.ts](../src/sounds.ts)). It relies on the way `make-piano.py` writes the file: each recording has five values, first its keys and then its loudness.
