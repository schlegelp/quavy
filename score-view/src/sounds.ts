/** The sounds of the instruments, and how loud they are. */
import * as alphaTab from '@coderline/alphatab';
import { $ } from './page';

const unpacked = new Map<string, Uint8Array>();

function bytesIn(id: string): Uint8Array {
    const known = unpacked.get(id);
    if (known) return known;
    const text = atob($(id).textContent!);
    const data = new Uint8Array(text.length);
    // More than a million bytes, so no function call for each one.
    for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
    unpacked.set(id, data);
    return data;
}

/** How hard notes are played if nothing else is printed. */
const FORTE = 95;

export interface Played {
    key: number;
    /** From 1 to 127. */
    velocity: number;
}

/** All that is played, by the numbers of the instruments in General MIDI. Also trills and other notes that are not printed. */
export function playedNotes(score: alphaTab.model.Score, settings: alphaTab.Settings): Map<number, Played[]> {
    const played = new Map<number, Played & { channel: number }>();
    const programs = new Map<number, Set<number>>();
    const nothing = () => {};
    const generator = new alphaTab.midi.MidiFileGenerator(score, settings, {
        addNote: (_track, _start, _length, key, velocity, channel) => void played.set((channel * 128 + key) * 128 + velocity, { key, velocity, channel }),
        addProgramChange: (_track, _tick, channel, program) => void programs.set(program, (programs.get(program) ?? new Set()).add(channel)),
        addTimeSignature: nothing, addRest: nothing, addControlChange: nothing, addTempo: nothing, addNoteBend: nothing, addBend: nothing, finishTrack: nothing, addTickShift: nothing, addMetronome: nothing
    });
    generator.generate();
    return new Map([...programs].map(([program, channels]) => [program, [...played.values()].filter(n => channels.has(n.channel))]));
}

/** The recordings in one of our files: for which notes each one is, and where it is described there. See make-sounds.py. */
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

/** Our own recordings, by the number of the instrument. All others are in a small file that comes with alphaTab. */
const files: Record<number, (isUkulele: boolean) => string> = {
    0: () => 'piano',
    // There is no ukulele among the usual instruments.
    24: isUkulele => (isUkulele ? 'ukulele' : 'nylon'),
    25: () => 'steel'
};

/** Loads what a score needs, before it is played. If its bars are played one by one, they may lack a marking that was printed earlier. Then they are played forte. */
export function makeSounds(api: alphaTab.AlphaTabApi) {
    const others = bytesIn('soundfont');
    /** The recordings that alphaTab has now, by the number of the instrument. */
    const loaded = new Map<number, { file: string; recordings: Set<number> }>();
    api.loadSoundFont(others, false);
    return (score: alphaTab.model.Score, isUkulele: boolean, isInBars = false) => {
        let isMissing = false;
        for (const [program, played] of playedNotes(score, api.settings)) {
            const file = files[program]?.(isUkulele);
            if (!file) continue;
            if (loaded.get(program)?.file !== file) loaded.set(program, { file, recordings: new Set() });
            const { recordings } = loaded.get(program)!;
            const all = isInBars ? [...played, ...played.map(n => ({ ...n, velocity: FORTE }))] : played;
            for (const i of recordingsFor(bytesIn(file), all)) {
                isMissing ||= !recordings.has(i);
                recordings.add(i);
            }
        }
        if (!isMissing) return;
        api.loadSoundFont(others, false);
        // alphaTab takes the last sound for an instrument, so the better ones come after it.
        for (const { file, recordings } of loaded.values()) if (recordings.size) api.loadSoundFont(withOnly(bytesIn(file), recordings), true);
    };
}

/**
 * How much to turn up some parts, so that their loudest notes sound like a forte. A piece that is
 * marked pp throughout could hardly be heard on a phone, and one with fff would be distorted.
 */
export function volumeFor(tracks: alphaTab.model.Track[]): number {
    const notes = tracks.flatMap(t => t.staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats.flatMap(beat => beat.notes)))));
    const loudest = Math.max(0, ...[...new Set(notes.map(n => n.dynamics))].map(forceOf));
    return loudest ? Math.min(3, FORTE / loudest) : 1;
}

/** How hard alphaTab plays a note with this marking, from 1 to 127. */
function forceOf(dynamics: alphaTab.model.DynamicValue): number {
    const { FFF, PPPP, PPPPP, PPPPPP, N, FFFF, FFFFF, FFFFFF } = alphaTab.model.DynamicValue;
    // In even steps, from 15 for ppp to 127 for fff.
    if (dynamics <= FFF) return 15 + 16 * dynamics;
    if ([PPPP, PPPPP, PPPPPP, N].includes(dynamics)) return 10;
    if ([FFFF, FFFFF, FFFFFF].includes(dynamics)) return 127;
    // Such as sf, which is about as loud.
    return FORTE;
}

/** Some phones report nonsense while they change to other headphones. */
const LONGEST_DELAY = 600;

/** How long the sound takes from the player to the ear, in milliseconds. alphaTab does not count this, and with wireless headphones it can be a quarter of a second. */
export function delayOf({ player }: alphaTab.AlphaTabApi): number {
    const context = (player?.output as unknown as { context?: AudioContext | null } | undefined)?.context;
    const seconds = context?.outputLatency || context?.baseLatency || 0;
    return Math.max(0, Math.min(LONGEST_DELAY, seconds * 1000));
}
