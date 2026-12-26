/** Names of chords as they are printed above the music, such as "Am7" or "D/F#". */
import type { Extra } from './bar';
import { child, children, make, textOf } from './xml';

export interface Tone {
    step: string;
    /** 1 for sharp, -1 for flat. */
    alter: number;
}

export interface ChordName {
    root: Tone;
    /** Named as in MusicXML. "none" where nothing is to be played. */
    kind: string;
    /** What is printed after the root, such as "m7", with any notes that are added to the chord or changed in it. */
    text: string;
    bass: Tone | null;
}

export const noChord: ChordName = { root: { step: 'C', alter: 0 }, kind: 'none', text: 'N.C.', bass: null };

/** What can be printed after the root, with the kind in MusicXML. The most common ones come first. */
export const nameKinds: [text: string, kind: string][] = [
    ['', 'major'], ['m', 'minor'], ['7', 'dominant'], ['m7', 'minor-seventh'], ['maj7', 'major-seventh'], ['sus4', 'suspended-fourth'], ['dim', 'diminished'],
    ['6', 'major-sixth'], ['m6', 'minor-sixth'], ['9', 'dominant-ninth'], ['m9', 'minor-ninth'], ['maj9', 'major-ninth'], ['sus2', 'suspended-second'], ['7sus4', 'suspended-fourth'], ['add9', 'major'],
    ['m7b5', 'half-diminished'], ['dim7', 'diminished-seventh'], ['aug', 'augmented'], ['aug7', 'augmented-seventh'], ['7b9', 'dominant'], ['7#9', 'dominant'], ['5', 'power'], ['m(maj7)', 'major-minor'],
    ['11', 'dominant-11th'], ['m11', 'minor-11th'], ['maj11', 'major-11th'], ['13', 'dominant-13th'], ['m13', 'minor-13th'], ['maj13', 'major-13th']
];

/** What is usually printed for a kind, or null if that is unknown. */
export const usualText = (kind: string) => nameKinds.find(k => k[1] === kind)?.[0] ?? null;

export const toneText = ({ step, alter }: Tone) => step + (alter < 0 ? 'b' : '#').repeat(Math.abs(alter));
export const nameText = ({ root, kind, text, bass }: ChordName) => (kind === 'none' ? noChord.text : `${toneText(root)}${text}${bass ? `/${toneText(bass)}` : ''}`);

export const isName = ({ node }: Extra) => (node as Element).tagName === 'harmony';
/** From the start of the bar. */
export const timeOfName = ({ at, node }: Extra) => Math.max(0, at + (Number(textOf(node as Element, 'offset')) || 0));

function readTone(harmony: Element, name: 'root' | 'bass'): Tone | null {
    const el = child(harmony, name);
    const step = el && textOf(el, `${name}-step`);
    return step ? { step, alter: Number(textOf(el, `${name}-alter`)) || 0 } : null;
}

/** Such as "add9" or "b5". Files can have these apart from the kind. */
const degreeText = (degree: Element) => {
    const type = textOf(degree, 'degree-type');
    const alter = { '-1': 'b', '1': '#' }[textOf(degree, 'degree-alter')] ?? '';
    return `${type === 'subtract' ? 'no' : type === 'add' && !alter ? 'add' : ''}${alter}${textOf(degree, 'degree-value')}`;
};

/** Null if it has no root, as in an analysis with Roman numerals. */
export function readName(harmony: Element): ChordName | null {
    const kind = textOf(harmony, 'kind');
    if (kind === 'none') return noChord;
    const root = readTone(harmony, 'root');
    if (!root) return null;
    return { root, kind, text: (child(harmony, 'kind')?.getAttribute('text') ?? usualText(kind) ?? '') + children(harmony, 'degree').map(degreeText).join(''), bass: readTone(harmony, 'bass') };
}

/** Writes a name in place of an old one, if there is any. */
export function writeName(parent: Element, { root, kind, text, bass }: ChordName, old?: Element): Element {
    const harmony = make(parent, 'harmony');
    const add = (name: 'root' | 'bass', { step, alter }: Tone) => {
        const el = make(harmony, name);
        el.append(make(el, `${name}-step`, step));
        if (alter) el.append(make(el, `${name}-alter`, String(alter)));
        harmony.append(el);
    };
    add('root', root);
    const before = old && readName(old);
    // Then its parts may say more than the text.
    const isSameKind = before?.kind === kind && before.text === text && kind !== 'none';
    const kindEl = isSameKind ? child(old!, 'kind')! : make(harmony, 'kind', kind);
    if (!isSameKind) kindEl.setAttribute('text', text);
    harmony.append(kindEl);
    if (bass) add('bass', bass);
    if (isSameKind) harmony.append(...children(old!, 'degree'));
    if (old) harmony.append(...children(old, 'staff'));
    return harmony;
}
