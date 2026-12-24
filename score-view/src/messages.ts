/** What the app and the score view say to each other. */

export interface PlaySettings {
    /** Quarter notes per minute, or null to use the tempo in the file. */
    tempo: number | null;
    layout: 'auto' | 'ribbon' | 'lines';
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

export type ToView = { type: 'open'; xml: string; settings: PlaySettings };

export type FromView =
    | { type: 'ready' }
    | { type: 'close' }
    | { type: 'playing'; on: boolean }
    /** The user changed something, so the app should remember it. */
    | { type: 'settings'; settings: PlaySettings };
