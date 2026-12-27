/** The sounds of the instruments, and how loud they are. */
import * as alphaTab from '@coderline/alphatab';
import { $ } from './page';

function bytesIn(id: string): Uint8Array {
    const text = atob($(id).textContent!);
    const data = new Uint8Array(text.length);
    // More than a million bytes, so no function call for each one.
    for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
    return data;
}

export interface Played {
    key: number;
    /** From 1 to 127. */
    velocity: number;
}

/** The first sound of General MIDI. */
const PIANO = 0;

/** All that is played on the piano, also trills and other notes that are not printed. */
export function pianoNotes(score: alphaTab.model.Score, settings: alphaTab.Settings): Played[] {
    const played = new Map<number, Played & { channel: number }>();
    const pianos = new Set<number>();
    const nothing = () => {};
    const generator = new alphaTab.midi.MidiFileGenerator(score, settings, {
        addNote: (_track, _start, _length, key, velocity, channel) => void played.set((channel * 128 + key) * 128 + velocity, { key, velocity, channel }),
        addProgramChange: (_track, _tick, channel, program) => void (program === PIANO && pianos.add(channel)),
        addTimeSignature: nothing, addRest: nothing, addControlChange: nothing, addTempo: nothing, addNoteBend: nothing, addBend: nothing, finishTrack: nothing, addTickShift: nothing, addMetronome: nothing
    });
    generator.generate();
    return [...played.values()].filter(n => pianos.has(n.channel));
}

/** The recordings in piano.sf3: for which notes each one is, and where it is described in the file. See make-piano.py. */
function recordingsIn(file: Uint8Array) {
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const places = new Map<string, number>();
    const name = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
    for (let at = 12; at < file.length; ) {
        places.set(name(at), at + 8);
        // Lists contain further parts.
        at += name(at) === 'LIST' ? 12 : 8 + view.getUint32(at + 4, true);
    }
    const [values, samples] = [places.get('igen')!, places.get('shdr')!];
    const count = view.getUint32(samples - 4, true) / 46 - 1;
    return Array.from({ length: count }, (_, i) => {
        // Each has five values of four bytes. The first two are the keys and the velocities.
        const [, , lowKey, highKey, , , soft, loud] = file.subarray(values + i * 20);
        return { header: samples + i * 46, has: ({ key, velocity }: Played) => key >= lowKey && key <= highKey && velocity >= soft && velocity <= loud };
    });
}

/** The numbers of the recordings that these notes need. */
export const recordingsFor = (file: Uint8Array, played: Played[]) => recordingsIn(file).flatMap((r, i) => (played.some(r.has) ? [i] : []));

/** The same file, but all recordings that are not needed point to one that is. alphaTab unpacks each only once, and this is most of its work. */
export function withOnly(file: Uint8Array, needed: Set<number>): Uint8Array {
    const recordings = recordingsIn(file);
    const copy = file.slice();
    const [one] = needed;
    // After the name, which has 20 bytes: where the recording begins and ends.
    const place = file.subarray(recordings[one].header + 20, recordings[one].header + 28);
    for (const [i, { header }] of recordings.entries()) if (!needed.has(i)) copy.set(place, header + 20);
    return copy;
}

/** Loads what a score needs, before it is shown. */
export function makeSounds(api: alphaTab.AlphaTabApi) {
    const others = bytesIn('soundfont');
    const piano = bytesIn('piano');
    const loaded = new Set<number>();
    api.loadSoundFont(others, false);
    return (score: alphaTab.model.Score) => {
        const missing = recordingsFor(piano, pianoNotes(score, api.settings)).filter(i => !loaded.has(i));
        if (!missing.length) return;
        for (const i of missing) loaded.add(i);
        api.loadSoundFont(others, false);
        // alphaTab takes the last sound for an instrument, so the better piano comes second.
        api.loadSoundFont(withOnly(piano, loaded), true);
    };
}

/**
 * How much to turn up some parts, so that their loudest notes sound like a forte. A piece that is
 * marked pp throughout could hardly be heard on a phone, and one with fff would be distorted.
 */
export function volumeFor(tracks: alphaTab.model.Track[]): number {
    const { F, FFF } = alphaTab.model.DynamicValue;
    const notes = tracks.flatMap(t => t.staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats.flatMap(beat => beat.notes)))));
    // The rare ones after FFF, such as sf or pppp, have an order of their own.
    const loudest = Math.max(-1, ...new Set(notes.map(n => (n.dynamics > FFF ? F : n.dynamics))));
    // alphaTab plays them in even steps, from 15 for ppp to 127 for fff.
    const force = (dynamics: number) => 15 + 16 * dynamics;
    return loudest < 0 ? 1 : Math.min(3, force(F) / force(loudest));
}
