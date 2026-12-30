/** Clefs, keys, time signatures and other things that stay in force until they change. */
import { QUARTER, readBar } from './bar';
import { all, child, children, make, textOf } from './xml';

/** What is in force at some point: clefs, key, time signature, units and tempo. "key#" and "time#" are those of the first staff. */
export type State = Map<string, Element>;

const stateOrder = ['divisions', 'key', 'time', 'staves', 'clef'];

/** What is in force after a bar, given what was in force before it. */
export function stateAfter(before: State, measure: Element): State {
    const state = new Map(before);
    for (const el of all(measure, 'attributes').flatMap(a => [...a.children])) {
        if (!stateOrder.includes(el.tagName)) continue;
        const { tagName } = el;
        const number = el.getAttribute('number') ?? '';
        if (tagName === 'clef') state.set(`clef#${number || 1}`, el);
        else {
            // Without a number, a key or time is for all staves.
            if (!number) for (const other of [...state.keys()]) if (other.startsWith(`${tagName}#`)) state.delete(other);
            state.set(`${tagName}#${number === '1' ? '' : number}`, el);
        }
    }
    for (const sound of all(measure, 'sound')) {
        if (sound.hasAttribute('tempo')) state.set('tempo', sound);
    }
    return state;
}

const xml = (el: Element) => new XMLSerializer().serializeToString(el);

/** After a jump, repeats the clef, key and so on wherever they differ from the bar before. */
export function restore(measure: Element, wanted: State, current: State) {
    const changed = [...wanted].filter(([key, el]) => {
        const now = current.get(key);
        if (key === 'tempo') return now?.getAttribute('tempo') !== el.getAttribute('tempo');
        return !now || xml(now) !== xml(el);
    });
    const tempo = changed.find(([key]) => key === 'tempo');
    const first = [...measure.getElementsByTagName('*')].find(el => el.tagName === 'note' || (el.tagName === 'sound' && el.hasAttribute('tempo')));
    // A bar that begins with its own tempo doesn't need the one from before.
    if (tempo && first?.tagName !== 'sound') {
        // alphaTab only follows a tempo inside a direction, and a direction needs some content.
        const direction = make(measure, 'direction');
        const type = make(direction, 'direction-type');
        type.append(make(type, 'words'));
        const sound = make(direction, 'sound');
        sound.setAttribute('tempo', tempo[1].getAttribute('tempo')!);
        direction.append(type, sound);
        measure.prepend(direction);
    }
    const signs = changed.filter(([key]) => key !== 'tempo').map(([, el]) => el.cloneNode(true) as Element);
    if (signs.length) {
        signs.sort((a, b) => stateOrder.indexOf(a.tagName) - stateOrder.indexOf(b.tagName));
        const attributes = make(measure, 'attributes');
        attributes.append(...signs);
        measure.prepend(attributes);
    }
}

// ---------------------------------------------------------- Start of a bar

const attributesAtStart = (measure: Element) =>
    readBar(measure).extras.flatMap(({ at, node }) => (at === 0 && (node as Element).tagName === 'attributes' ? [node as Element] : []));

/** The signs written at the start of a bar. With "before", also what is still in force there. */
export function stateAtStart(measure: Element, before: State = new Map()): State {
    const holder = make(measure, 'measure');
    holder.append(...attributesAtStart(measure).map(a => a.cloneNode(true)));
    return stateAfter(before, holder);
}

/** What is in force at the start of each bar. */
export function statesIn(measures: Element[]): State[] {
    let state: State = new Map();
    return measures.map(measure => {
        const now = stateAtStart(measure, state);
        state = stateAfter(state, measure);
        return now;
    });
}

/** Writes a clef, key or time signature at the start of a bar, unless it is already in force there. */
export function writeSign(measure: Element, sign: Element, before: State | null) {
    const name = sign.tagName;
    const isSameKind = (el: Element) => el.tagName === name && (name !== 'clef' || clefStaff(el) === clefStaff(sign));
    for (const attributes of attributesAtStart(measure)) {
        for (const el of [...attributes.children]) if (isSameKind(el)) el.remove();
        if (!attributes.children.length) attributes.remove();
    }
    const content = (el: Element) => [...el.children].map(c => c.textContent).join();
    const inForce = before && (name === 'clef' ? clefIn(before, clefStaff(sign)) : before.get(`${name}#`));
    if (inForce && content(inForce) === content(sign)) return;
    let attributes = attributesAtStart(measure)[0];
    if (!attributes) {
        attributes = make(measure, 'attributes');
        const first = [...measure.children].find(c => c.tagName !== 'print' && !(c.tagName === 'barline' && c.getAttribute('location') === 'left'));
        measure.insertBefore(attributes, first ?? null);
    }
    const order = ['footnote', 'level', 'divisions', 'key', 'time', 'staves', 'part-symbol', 'instruments', 'clef'];
    const rank = order.indexOf(name);
    const next = [...attributes.children].find(c => {
        const other = order.indexOf(c.tagName);
        return other < 0 || other > rank || (name === 'clef' && other === rank && clefStaff(c) > clefStaff(sign));
    });
    attributes.insertBefore(sign, next ?? null);
}

// --------------------------------------------------------- Time signatures

/** Beats can be written as a sum, such as 3+2. */
const sumOf = (text: string) => text.split('+').reduce((sum, n) => sum + Number(n), 0);

export function readTime(state: State): { beats: number; beatType: number } {
    const time = state.get('time#');
    return { beats: (time && sumOf(textOf(time, 'beats'))) || 4, beatType: (time && Number(textOf(time, 'beat-type'))) || 4 };
}

/** How long a beat is, and how many a bar has: two in 6/8. */
export function beatsOf({ beats, beatType }: { beats: number; beatType: number }): { beat: number; count: number } {
    const inBeat = beatType >= 8 && beats % 3 === 0 ? 3 : 1;
    return { beat: ((QUARTER * 4) / beatType) * inBeat, count: beats / inBeat };
}

/** How far beams reach, for beamAgain(). */
export function beamBeatIn(state: State): number {
    const { beats, beatType } = readTime(state);
    return beatType === 8 && beats % 3 === 0 ? QUARTER * 1.5 : QUARTER;
}

/** The length of a bar, or null for music without a fixed one. */
export function barLengthIn(state: State): number | null {
    const time = state.get('time#');
    if (!time) return QUARTER * 4;
    return child(time, 'senza-misura') ? null : lengthOfTime(time);
}

export function lengthOfTime(time: Element): number {
    const types = children(time, 'beat-type').map(t => Number(t.textContent));
    const beats = children(time, 'beats').map(b => sumOf(b.textContent ?? ''));
    return beats.reduce((sum, n, i) => sum + (n * QUARTER * 4) / (types[i] || 4), 0);
}

export function fifthsIn(state: State): number {
    const key = state.get('key#');
    return (key && Number(textOf(key, 'fifths'))) || 0;
}

/** How far the notes of an instrument sound from where they are written. */
export const semitonesIn = (transpose: Element) => (Number(textOf(transpose, 'chromatic')) || 0) + (Number(textOf(transpose, 'octave-change')) || 0) * 12;

// ------------------------------------------------------------------- Clefs

export type Clef = 'treble' | 'bass' | 'other';
export const clefs = { treble: ['G', '2'], bass: ['F', '4'] } as const;

/** With "octaves" at -1, it has a small 8 below, which tells that the notes sound an octave lower than on a piano. */
export function trebleClef(parent: Element, octaves = 0): Element {
    const clef = make(parent, 'clef');
    clef.append(make(clef, 'sign', 'G'), make(clef, 'line', '2'));
    if (octaves) clef.append(make(clef, 'clef-octave-change', String(octaves)));
    return clef;
}

export const clefStaff = (clef: Element) => Number(clef.getAttribute('number')) || 1;

export const isPercussion = (clef: Element) => textOf(clef, 'sign') === 'percussion';

/** Whether a part is for drums alone. */
export function isForDrums(part: Element[]): boolean {
    const clefs = part.flatMap(m => all(m, 'clef'));
    return clefs.length > 0 && clefs.every(isPercussion);
}

export const clefIn = (state: State, staff: number) => state.get(`clef#${staff}`);

export function clefName(clef: Element | undefined): Clef {
    if (!clef) return 'treble';
    const found = (['treble', 'bass'] as const).find(n => clefs[n][0] === textOf(clef, 'sign') && clefs[n][1] === (textOf(clef, 'line') || clefs[n][1]));
    return found && !Number(textOf(clef, 'clef-octave-change')) ? found : 'other';
}

/** The sign of a clef and the line that it stands on, counted from the lowest one. */
export function clefPlace(clef: Element | undefined): { sign: string; line: number } {
    const sign = (clef && textOf(clef, 'sign')) || 'G';
    return { sign, line: (clef && Number(textOf(clef, 'line'))) || { F: 4, C: 3 }[sign] || 2 };
}

/** The pitch of the lowest line, counted as in lineOf(). */
export function bottomLine(clef: Element | undefined): number {
    const { sign, line } = clefPlace(clef);
    const octaves = clef ? Number(textOf(clef, 'clef-octave-change')) || 0 : 0;
    return ({ F: 24, C: 28 }[sign] ?? 32) - (line - 1) * 2 + octaves * 7;
}

/** The clefs written in a bar, in the order of time. */
export function clefsIn(measure: Element): { at: number; clef: Element }[] {
    if (!all(measure, 'clef').length) return [];
    return readBar(measure)
        .extras.flatMap(({ at, node }) => (node.nodeType === 1 ? children(node as Element, 'clef').map(clef => ({ at, clef })) : []))
        .sort((a, b) => a.at - b.at);
}

export const clefTimes = (measure: Element, staff: number) => clefsIn(measure).filter(c => clefStaff(c.clef) === staff).map(c => c.at);

// ------------------------------------------------------------ Repeat signs

/** How many times a bar has been played by then, with this one. "order" has the bars in the order they are played. */
export const timeOf = (order: number[], at: number) => order.slice(0, at + 1).filter(bar => bar === order[at]).length;

export const repeatsOf = (measure: Element, direction: 'forward' | 'backward') => all(measure, 'repeat').filter(r => r.getAttribute('direction') === direction);

/** The bar line on one side of a bar. It is added if there is none. */
export function barlineOf(measure: Element, side: 'left' | 'right'): Element {
    const found = children(measure, 'barline').find(b => (b.getAttribute('location') ?? 'right') === side);
    if (found) return found;
    const line = make(measure, 'barline');
    line.setAttribute('location', side);
    if (side === 'right') measure.append(line);
    else measure.insertBefore(line, [...measure.children].find(c => c.tagName !== 'print') ?? null);
    return line;
}

/** Turns a bar line into a repeat sign. */
export function addRepeat(barline: Element, repeat: Element) {
    for (const old of [...children(barline, 'repeat'), ...children(barline, 'bar-style')]) old.remove();
    barline.prepend(make(barline, 'bar-style', repeat.getAttribute('direction') === 'forward' ? 'heavy-light' : 'light-heavy'));
    barline.append(repeat);
}

/** Removes a repeat sign or ending, and the rest of its bar line if nothing else is on it. */
export function removeFromBarline(el: Element) {
    const barline = el.parentElement!;
    el.remove();
    // The bar line was drawn as a repeat sign, so go back to a normal one.
    child(barline, 'bar-style')?.remove();
    if (!barline.children.length) barline.remove();
}

// ------------------------------------------------------------ Octave lines

/** Follows "8va" lines through a bar. "running" holds the directions that began them. Returns stops of lines that it doesn't know. */
export function followOctaves(measure: Element, running: Map<string, Element>): Element[] {
    const unknown: Element[] = [];
    for (const shift of all(measure, 'octave-shift')) {
        const direction = shift.closest('direction');
        if (!direction) continue;
        const key = `${textOf(direction, 'staff')}/${shift.getAttribute('number') ?? ''}`;
        if (shift.getAttribute('type') !== 'stop') running.set(key, direction);
        else if (!running.delete(key)) unknown.push(direction);
    }
    return unknown;
}

/** Words above the staff, such as a speed mark. */
export function wordsFor(parent: Element, mark: string): Element {
    const direction = make(parent, 'direction');
    direction.setAttribute('placement', 'above');
    const type = make(direction, 'direction-type');
    type.append(make(type, 'words', mark));
    direction.append(type);
    return direction;
}
