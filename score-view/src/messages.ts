/** What the app and the score view say to each other. */
import type { Look, LookChoice } from './looks';

/** Instruments with strings to press, which have a tablature. */
export type StringInstrument = 'guitar' | 'ukulele';
export type Instrument = 'piano' | StringInstrument;
export const hasStrings = (instrument: Instrument): instrument is StringInstrument => instrument !== 'piano';

export type Strings = 'nylon' | 'steel';

export type Hand = 'right' | 'left';

export interface PlaySettings {
    /** Quarter notes per minute, or null as long as the user has not chosen one. */
    tempo: number | null;
    /** "lines" stay where they are until they have been played, "scroll" moves them up all the time. */
    layout: 'auto' | 'ribbon' | 'lines' | 'scroll';
    /** Only for instruments with strings. Missing in settings from before there were any. */
    staves?: 'both' | 'notes' | 'tablature';
    /** The sound of guitar and ukulele, or missing as long as the user has not chosen one. */
    strings?: Strings;
    /** False if only the chords are heard in a piece to strum. */
    melody?: boolean;
    /** False if the words of a song are hidden. */
    lyrics?: boolean;
    /** Whether to play repeats, or missing as long as the user has not chosen for this piece. */
    repeats?: boolean;
    /** True if the score waits for the right notes instead of keeping up with the player. */
    waits?: boolean;
    /** Which staff the player practises while the score waits: the upper one for the right hand, or the lower one. Missing for both. */
    hand?: Hand;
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

/** "simple" has the melody and single bass notes, "full" as many notes as one hand can hold, "strum" chords for the instrument next to the melody. */
export type Version = 'simple' | 'full' | 'strum';

/** Named as in MusicXML. */
export type Kind = 'major' | 'minor' | 'dominant' | 'minor-seventh' | 'major-seventh' | 'suspended-fourth' | 'diminished';

export interface Chord {
    /** In semitones above C. */
    root: number;
    kind: Kind;
}

/** A chord, from one place in a bar until the next one. */
export interface Placed {
    /** Counted from 0. */
    bar: number;
    /** From the start of the bar, in the units of QUARTER. */
    at: number;
    /** Null where nothing is strummed. */
    chord: Chord | null;
}

export type Pattern = 'chord' | 'beat' | 'even' | 'folk';

/** The name of a field in our files that have chords to strum. It says how they were made. */
export const STRUMMING = 'quavy-strumming';
/** From when the app was called Clefcatch. */
export const OLD_STRUMMING = 'clefcatch-strumming';

export interface Strumming {
    pattern: Pattern;
    chords: Placed[];
}

export interface Key {
    /** How far the piece moves from the original. */
    semitones: number;
    /** Such as "G major". */
    name: string;
    /** How many sharps it has. Below 0, how many flats. */
    fifths: number;
}

export interface Arrangement {
    xml: string;
    /** The original key, and another one if that is much easier to play. */
    keys: Key[];
    /** The key of this arrangement. */
    semitones: number;
    /** The speed of the original, if its file does not say it. */
    tempo: number | null;
    /** What the user has changed in chords to strum, in the original key. It has to come back with the next "arrange". */
    strumming?: Strumming;
}

/** How to make a piano piece easier. */
export interface Easing {
    /** How far a hand reaches, in semitones. Null for as far as written. */
    reach: number | null;
    /** How many notes a hand plays at once, or null for as many as written. */
    notes: number | null;
    /** How often the accompaniment has notes: as written, once a beat, or only on the main beats. */
    rhythm: 'all' | 'beat' | 'main';
    /** How far the piece moves to another key. */
    semitones: number;
}

export interface Eased {
    xml: string;
    /** The speed of the original, if its file does not say it. */
    tempo: number | null;
    /** Easier keys, the easiest first, and at the end the original. */
    keys: Key[];
    /** How many bars are easier now apart from the key, and how many there are. */
    changed: number;
    bars: number;
}

/** The size of the small pictures for the library. "above" is how far a staff is from the top, and "space" how far its lines are apart. Raise "drawing" after a change of how they look, so that the app has them drawn again. */
export const THUMBNAIL = { drawing: 1, width: 154, height: 52, above: 16, space: 5 };

/** What shows the place in the music: a line, notes that light up, or a ball that bounces from note to note. */
export const markers = ['line', 'notes', 'ball'] as const;
export type Marker = (typeof markers)[number];

/** What the user has chosen, and what this means now. */
export interface LookState {
    marker: Marker;
    chosen: LookChoice;
    shown: Look;
}

export type ToView =
    /** "playsRepeats" is what the user wants for pieces without a choice of their own. "at" is the bar to start from, as shown (with repeats written out). "mark" is the speed mark printed on the page, for scans. "title" and "composer" stand above the first bar. */
    | { type: 'open'; xml: string; title?: string; composer?: string; mark?: string; settings: PlaySettings; playsRepeats: boolean; at?: number; favourite?: boolean; instrument: Instrument; look: LookState }
    /** Arranges a piece for another instrument and shows the result, with fewer controls. "from" is what the piece is for now. "semitones" is null for the easiest key. */
    | { type: 'arrange'; xml: string; mark?: string; from: Instrument; instrument: StringInstrument; version: Version; semitones: number | null; strumming?: Strumming; settings: PlaySettings; playsRepeats: boolean; look: LookState }
    /** Makes a piano piece easier and shows the result, with fewer controls. */
    | { type: 'ease'; xml: string; mark?: string; easing: Easing; settings: PlaySettings; playsRepeats: boolean; look: LookState }
    /** Asks for the piece as pages to print, with the staves and the lyrics in "settings". In a piece to strum, "melody" says whether the melody is there too. Nothing changes on the screen. */
    | { type: 'print'; xml: string; mark?: string; title: string; composer: string; instrument: Instrument; settings: PlaySettings }
    /** Asks for a small picture of how a piece begins, for the library. This can be any piece, and nothing changes on the screen. */
    | { type: 'thumbnail'; id: string; xml: string; instrument: Instrument }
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
    /** The user wants another marker, for all pieces. The app saves it and answers with "look". */
    | { type: 'marker'; marker: Marker }
    /** The user wants other colours, in the whole app. The app saves it and answers. */
    | { type: 'look'; look: LookChoice }
    /** The user wants to correct a bar. "bar" counts in the file, "shown" with repeats written out. */
    | { type: 'correct'; bar: number; shown: number }
    /** The score after a correction, or after a change of its chords. */
    | { type: 'changed'; xml: string }
    /** The answer to "arrange". It comes again when the user changes chords. "asked" is what was asked for, because the user may have chosen something else meanwhile. */
    | ({ type: 'arranged'; asked: { version: Version; semitones: number | null } } & Arrangement)
    /** The answer to "ease". */
    | ({ type: 'eased'; asked: Easing } & Eased)
    /** The answer to "print": a page of HTML, which the phone divides into sheets. */
    | { type: 'printable'; html: string }
    /** The answer to "thumbnail": a data URL, in black on nothing. Empty if there are no notes, and null if it did not work. */
    | { type: 'thumbnail'; id: string; picture: string | null }
    /** Why a piece could not be arranged, made easier or printed. */
    | { type: 'failed'; problem: string }
    /** The user opened or closed the buttons for changing chords, which need a lot of room. */
    | { type: 'chording'; isOpen: boolean }
    /** The user moved to another bar while correcting. */
    | { type: 'bar'; bar: number }
    /** Asks for a photo, counted from 1. */
    | { type: 'photo'; page: number };
