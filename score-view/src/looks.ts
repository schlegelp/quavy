/** The colours of the app and the score view. Both use this, so no browser-only features here. */

export interface Colours {
    /** Behind scores and lists. */
    paper: string;
    /** Bars at the edge of the screen. */
    panel: string;
    /** Buttons, fields and cards, which lie on top. */
    card: string;
    line: string;
    text: string;
    quiet: string;
    /** For signs that should not draw attention. */
    faint: string;
    /** For text and signs that should. */
    accent: string;
    /** Behind the most important button, and what stands on it. */
    fill: string;
    onFill: string;
    /** Behind something chosen, and what stands on it. */
    tint: string;
    onTint: string;
    danger: string;
    staffLine: string;
    barNumber: string;
}

export type Look = 'light' | 'sepia' | 'dark';
/** "auto" follows the phone. */
export type LookChoice = 'auto' | Look;

export const looks: Record<Look, Colours> = {
    light: {
        paper: '#fffdf8',
        panel: '#f6f1e6',
        card: '#ffffff',
        line: '#e2dac8',
        text: '#1c1c1e',
        quiet: '#6b6455',
        faint: '#a89f8c',
        accent: '#c2410c',
        fill: '#c2410c',
        onFill: '#ffffff',
        tint: '#f9d9c7',
        onTint: '#9f340a',
        danger: '#b91c1c',
        staffLine: '#a5a5a5',
        barNumber: '#c80000'
    },
    sepia: {
        paper: '#f3e6cb',
        panel: '#e9d8b6',
        card: '#fbf2de',
        line: '#d3bf96',
        text: '#3b2a17',
        quiet: '#6e5736',
        faint: '#a08a62',
        accent: '#9c3a0a',
        fill: '#a8430f',
        onFill: '#fff8ea',
        tint: '#eec49f',
        onTint: '#7a2c06',
        danger: '#a01818',
        staffLine: '#a8946c',
        barNumber: '#a3320a'
    },
    dark: {
        paper: '#161513',
        panel: '#24221f',
        card: '#35322d',
        line: '#46423b',
        text: '#ece6da',
        quiet: '#aea596',
        faint: '#7d7568',
        accent: '#f39a6b',
        fill: '#c9531f',
        onFill: '#ffffff',
        tint: '#5c3320',
        onTint: '#ffc7a6',
        danger: '#ff8f85',
        staffLine: '#7c766c',
        barNumber: '#f39a6b'
    }
};

/** For the style sheet of the score view: "--paper: #fffdf8; …" */
export const variablesOf = (look: Look) =>
    [`color-scheme: ${look === 'dark' ? 'dark' : 'light'}`, ...Object.entries(looks[look]).map(([name, colour]) => `--${name}: ${colour}`)].join('; ');
