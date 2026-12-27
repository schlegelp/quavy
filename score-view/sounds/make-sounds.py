#!/usr/bin/env python3
"""Makes the sounds of the app from those of the FreePats project (see README.md). Needs ffmpeg.

    python3 make-sounds.py piano YDP-GrandPiano-20160804.sf2

The originals have more and longer recordings than a phone needs: they are
unpacked before a piece can be played. This keeps some of them, ends each note
once it has faded away, and leaves out the highest frequencies.
"""
import array
import math
import os
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

# For which notes each recording is used, by how hard they were played: in the original, and here.
# "quieter" is in decibels. It leaves room for evening out the notes, and makes the instruments about equally loud.
INSTRUMENTS = {
    'piano': {'program': 0, 'layers': {(0, 73): (0, 80), (88, 96): (81, 104), (108, 127): (105, 127)}, 'quieter': 5},
    'nylon': {'program': 24, 'quieter': 2.5},
    'steel': {'program': 25, 'quieter': 8},
    # Takes the place of the nylon guitar, because there is no ukulele among the usual instruments. The recordings left out are for tapping on the wood.
    'ukulele': {'program': 24, 'quieter': -3, 'step': 1, 'without': ['body-tap', 'chuck']},
}
STEP = 3  # semitones between recordings, unless there are few
FORTE = 95  # how hard notes are played if nothing else is printed
RATE = 32000
LONGEST = 6  # seconds
FADED = 42  # decibels below the loudest moment

KEYS, VELOCITIES, PAN, RELEASE, INSTRUMENT, FINE_TUNE, SAMPLE = 43, 44, 17, 38, 41, 52, 53


def read(path, wanted, without=()):
    """The zones of each layer: the keys, the place from left to right, and the recording."""
    data = open(path, 'rb').read()
    chunks = {}

    def walk(at, end):
        while at + 8 <= end:
            name, size = data[at:at + 4], struct.unpack('<I', data[at + 4:at + 8])[0]
            if name == b'LIST':
                walk(at + 12, at + 8 + size)
            else:
                chunks[name] = data[at + 8:at + 8 + size]
            at += 8 + size + size % 2

    walk(12, len(data))

    def records(name, layout):
        return list(struct.iter_unpack(layout, chunks[name]))

    presets, instruments = records(b'phdr', '<20s3H3I'), records(b'inst', '<20sH')
    preset_bags, instrument_bags = records(b'pbag', '<2H'), records(b'ibag', '<2H')
    preset_values, instrument_values = records(b'pgen', '<H2s'), records(b'igen', '<H2s')
    samples = records(b'shdr', '<20s5IBb2H')

    def zones(bags, values, first, last):
        return [dict(values[bags[i][0]:bags[i + 1][0]]) for i in range(first, last)]

    layers = {}
    for zone in zones(preset_bags, preset_values, presets[0][3], presets[1][3]):
        layer = tuple(zone.get(VELOCITIES, (0, 127)))
        if wanted and layer not in wanted:
            continue
        number = struct.unpack('<H', zone[INSTRUMENT])[0]
        notes = layers[wanted[layer] if wanted else (0, 127)] = []
        common = {}
        for part in zones(instrument_bags, instrument_values, instruments[number][1], instruments[number + 1][1]):
            if SAMPLE not in part:
                common = part
                continue
            part = {**common, **part}
            name, start, end, _, _, rate, key, correction, _, _ = samples[struct.unpack('<H', part[SAMPLE])[0]]
            softest, hardest = part.get(VELOCITIES, (0, 127))
            if name.split(b'\0')[0].decode() in without or not softest <= FORTE <= hardest and not wanted:
                continue
            tune = struct.unpack('<h', part.get(FINE_TUNE, bytes(2)))[0]
            sound = array.array('h', chunks[b'smpl'][start * 2:end * 2])
            notes.append({'pan': part.get(PAN, bytes(2)), 'release': part[RELEASE], 'sound': sound, 'rate': rate, 'key': key, 'correction': correction + tune})
    return layers


def thin_out(notes, step):
    """Keeps a recording every few semitones, and uses each for all notes around it."""
    kept = []
    for note in sorted(notes, key=lambda n: n['key']):
        if not kept or note['key'] - kept[-1]['key'] >= step or note['key'] - kept[-1]['key'] > 1 and note is notes[-1]:
            kept.append(note)
    borders = [0] + [(a['key'] + b['key']) // 2 + 1 for a, b in zip(kept, kept[1:])] + [128]
    for note, first, end in zip(kept, borders, borders[1:]):
        note['keys'] = bytes([first, end - 1])
    return kept


def decibels(sound):
    return 10 * math.log10(sum(v * v for v in sound) / len(sound) + 1e-9)


def shorten(note):
    sound, rate = note['sound'], note['rate']
    step = rate // 20
    levels = [decibels(sound[i:i + step]) for i in range(0, len(sound) - step, step)]
    last = max(i for i, level in enumerate(levels) if level >= max(levels) - FADED)
    length = min(len(sound), int(min(LONGEST, max(1.2, (last + 1) / 20 + 0.3)) * rate))
    fade = int(min(1.5, 0.35 * length / rate) * rate)
    note['sound'] = sound = sound[:length]
    for i in range(fade):
        sound[length - fade + i] = int(sound[length - fade + i] * (1 - i / fade) ** 2)


def balance(layers, quieter):
    """Some notes were recorded louder than their neighbours. The synthesizer makes soft notes quieter by itself, so the layers get the same level too."""
    for notes in layers.values():
        for note in notes:
            note['level'] = decibels(note['sound'][:note['rate'] * 7 // 10])
    count = len(next(iter(layers.values())))
    middle = [sum(notes[i]['level'] for notes in layers.values()) / len(layers) for i in range(count)]
    # A smooth line through all notes: high ones are naturally quieter.
    wanted = []
    for i in range(count):
        near = [(j, math.exp(-((i - j) / 3) ** 2)) for j in range(count)]
        w, x, y = sum(k for _, k in near), sum(j * k for j, k in near), sum(middle[j] * k for j, k in near)
        xx, xy = sum(j * j * k for j, k in near), sum(j * middle[j] * k for j, k in near)
        slope = (w * xy - x * y) / (w * xx - x * x)
        wanted.append((y - slope * x) / w + slope * i)
    for notes in layers.values():
        for note, level in zip(notes, wanted):
            loudest = max(max(note['sound']), -min(note['sound']))
            change = min(10 ** ((level - quieter - note['level']) / 20), 32767 / loudest)
            note['sound'] = array.array('h', (round(v * change) for v in note['sound']))


def pack(note):
    command = f"ffmpeg -v error -f s16le -ar {note['rate']} -ac 1 -i - -ar {RATE} -c:a libvorbis -q:a 4 -map_metadata -1 -fflags +bitexact -f ogg -"
    note['packed'] = subprocess.run(command.split(), input=note['sound'].tobytes(), capture_output=True, check=True).stdout


def write(path, name, program, layers):
    def chunk(name, body):
        return name + struct.pack('<I', len(body)) + body

    def collection(name, *parts):
        return chunk(b'LIST', name + b''.join(parts))

    sounds, samples, bags, values, count = b'', b'', b'', b'', 0
    for layer, notes in layers.items():
        for note in notes:
            bags += struct.pack('<2H', len(values) // 4, 0)
            values += struct.pack('<H2s', KEYS, note['keys']) + struct.pack('<H2B', VELOCITIES, *layer) + struct.pack('<H2s', PAN, note['pan'])
            values += struct.pack('<H2s', RELEASE, note['release']) + struct.pack('<2H', SAMPLE, count)
            start = len(sounds)
            sounds += note['packed']
            # 17: mono, and packed as Ogg Vorbis.
            samples += struct.pack('<20s5IBb2H', b'%d-%d' % (note['key'], layer[1]), start, len(sounds), 0, 0, RATE, note['key'], note['correction'], 0, 17)
            count += 1
    # alphaTab does not skip the byte that would follow after an odd length.
    sounds += b'\0' * (len(sounds) % 2)
    bags += struct.pack('<2H', len(values) // 4, 0)
    body = b'sfbk' + collection(b'INFO', chunk(b'ifil', struct.pack('<2H', 3, 0)), chunk(b'isng', b'EMU8000\0'), chunk(b'INAM', name + b'\0' * (2 - len(name) % 2)))
    body += collection(b'sdta', chunk(b'smpl', sounds))
    body += collection(
        b'pdta',
        chunk(b'phdr', struct.pack('<20s3H3I', name, program, 0, 0, 0, 0, 0) + struct.pack('<20s3H3I', b'EOP', 0, 0, 1, 0, 0, 0)),
        chunk(b'pbag', struct.pack('<4H', 0, 0, 1, 0)),
        chunk(b'pmod', bytes(10)),
        chunk(b'pgen', struct.pack('<2H', INSTRUMENT, 0) + bytes(4)),
        chunk(b'inst', struct.pack('<20sH', name, 0) + struct.pack('<20sH', b'EOI', count)),
        chunk(b'ibag', bags),
        chunk(b'imod', bytes(10)),
        chunk(b'igen', values + bytes(4)),
        chunk(b'shdr', samples + struct.pack('<20s5IBb2H', b'EOS', *[0] * 9)),
    )
    open(path, 'wb').write(chunk(b'RIFF', body))


if __name__ == '__main__':
    name, source = sys.argv[1:]
    settings = INSTRUMENTS[name]
    layers = {layer: thin_out(notes, settings.get('step', STEP)) for layer, notes in read(source, settings.get('layers'), settings.get('without', ())).items()}
    notes = [note for layer in layers.values() for note in layer]
    for note in notes:
        shorten(note)
    balance(layers, settings['quieter'])
    with ThreadPoolExecutor(8) as threads:
        list(threads.map(pack, notes))
    write(os.path.join(os.path.dirname(os.path.abspath(__file__)), f'{name}.sf3'), name.encode(), settings['program'], layers)
    print(f"{name}: {len(notes)} recordings, {sum(len(n['sound']) / n['rate'] for n in notes):.0f} seconds")
