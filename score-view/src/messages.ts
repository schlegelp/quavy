/** What the app and the score view say to each other. */
import type { Look, LookChoice } from './looks';

/** Instruments with strings to press, which have a tablature. */
export type StringInstrument = 'guitar' | 'ukulele';
export type Instrument = 'piano' | StringInstrument;
export const hasStrings = (instrument: Instrument): instrument is StringInstrument => instrument !== 'piano';

export interface PlaySettings {
    /** Quarter notes per minute, or null as long as the user has not chosen one. */
    tempo: number | null;
    layout: 'auto' | 'ribbon' | 'lines';
    /** Only for instruments with strings. Missing in settings from before there were any. */
    staves?: 'both' | 'notes' | 'tablature';
    /** Note size for each layout; 1 is alphaTab's normal size. */
    zoom: { ribbon: number; lines: number };
    sound: boolean;
    metronome: boolean;
    countIn: boolean;
}

export const defaultSettings: PlaySettings = {
    tempo: null,
    layout: 'auto',
    zoom: { ribbon: 1, lines: 0.8 },
    sound: true,
    metronome: false,
    countIn: true
};

/** "simple" has the melody and single bass notes, "full" as many notes as one hand can hold. */
export type Version = 'simple' | 'full';

export interface Key {
    /** How far the piece moves from the original. */
    semitones: number;
    /** Such as "G major". */
    name: string;
}

export interface Arrangement {
    xml: string;
    /** The original key, and another one if that is much easier to play. */
    keys: Key[];
    /** The key of this arrangement. */
    semitones: number;
    /** The speed of the original, if its file does not say it. */
    tempo: number | null;
}

/** What the user has chosen, and what this means now. */
export interface LookState {
    chosen: LookChoice;
    shown: Look;
}

export type ToView =
    /** "at" is the bar to start from, as shown (with repeats written out). "mark" is the speed mark printed on the page, for scans. */
    | { type: 'open'; xml: string; mark?: string; settings: PlaySettings; at?: number; favourite?: boolean; instrument: Instrument; look: LookState }
    /** Arranges a piece for another instrument and shows the result, with fewer controls. "semitones" is null for the easiest key. */
    | { type: 'arrange'; xml: string; mark?: string; instrument: StringInstrument; version: Version; semitones: number | null; settings: PlaySettings; look: LookState }
    /** The answer to a tap on the star: whether the piece is a favourite now. */
    | { type: 'favourite'; favourite: boolean }
    /** Shows one bar at a time next to its photo. "turns" has one entry per photo; see the engine's Photo. */
    | { type: 'correct'; xml: string; bar: number; turns: (number | null)[]; mark?: string; tempo: number | null; look: LookState }
    /** The answer to "look". It also comes when the phone changes between day and night. */
    | { type: 'look'; look: LookState }
    /** The answer to "photo": the picture as a data URL, or null if it is missing. */
    | { type: 'photo'; page: number; data: string | null };

export type FromView =
    | { type: 'ready' }
    | { type: 'close' }
    /** The user changed something, so the app should remember it. */
    | { type: 'settings'; settings: PlaySettings }
    /** The user tapped the star. The app saves it and answers. */
    | { type: 'favourite'; favourite: boolean }
    /** The user wants other colours, in the whole app. The app saves it and answers. */
    | { type: 'look'; look: LookChoice }
    /** The user wants to correct a bar. "bar" counts in the file, "shown" with repeats written out. */
    | { type: 'correct'; bar: number; shown: number }
    /** The score after a correction. */
    | { type: 'changed'; xml: string }
    /** The answer to "arrange". "asked" is what was asked for, because the user may have chosen something else meanwhile. */
    | ({ type: 'arranged'; asked: { version: Version; semitones: number | null } } & Arrangement)
    /** Why a piece could not be arranged. */
    | { type: 'failed'; problem: string }
    /** The user moved to another bar while correcting. */
    | { type: 'bar'; bar: number }
    /** Asks for a photo, counted from 1. */
    | { type: 'photo'; page: number };
