/**
 * Writes out repeats: a piece marked "play bars 1-8 twice" becomes 16 bars.
 * The view then only ever moves forwards.
 */
import { readBar } from './bar';
import { isEvenlyShort } from './check';
import { mayBeShort, parseScore } from './score';
import { barLengthIn, removeFromBarline, repeatsOf, restore, type State, stateAfter, stateAtStart } from './signs';
import { suggestTempo } from './tempo';
import { all, child } from './xml';

interface BarInfo {
    forward: boolean;
    /** Total number of times to play the section ending here, or 0. */
    backward: number;
    /** Passes on which this bar is played, or null if always. */
    passes: number[] | null;
    segno: boolean;
    coda: boolean;
    toCoda: boolean;
    fine: boolean;
    jump: 'capo' | 'segno' | null;
}

/** Reads the repeat signs of all parts together, because some may be written in one part only. */
function readBars(parts: Element[][]): BarInfo[] {
    const bars = parts[0].map((_, i) => parts.map(measures => measures[i]));
    const endingsIn = bars.map(bar => bar.flatMap(m => all(m, 'ending')));
    const repeatsIn = (i: number, direction: 'forward' | 'backward') => bars[i].flatMap(m => repeatsOf(m, direction));
    const isStart = (e: Element) => e.getAttribute('type') === 'start';
    /** The last bar of an ending. If its end is not marked, it goes up to its repeat sign, or else is one bar long. */
    const endOf = (from: number) => {
        const next = endingsIn.findIndex((e, i) => i > from && e.some(isStart));
        const within = bars.map((_, i) => i).slice(from, next < 0 ? undefined : next);
        return within.find(i => endingsIn[i].some(e => !isStart(e))) ?? within.find(i => repeatsIn(i, 'backward').length) ?? from;
    };
    let passes: number[] | null = null;
    let last = -1;
    const infos = bars.map((bar, i) => {
        const [back] = repeatsIn(i, 'backward');
        const start = endingsIn[i].find(isStart);
        if (start) {
            const numbers = (start.getAttribute('number') ?? '1').split(/[\s,]+/).filter(Boolean).map(Number);
            // An ending without a number is always played.
            passes = numbers.length ? numbers : null;
            last = endOf(i);
        }
        const sounds = bar.flatMap(m => all(m, 'sound'));
        const has = (name: string) => sounds.some(s => s.hasAttribute(name));
        const info: BarInfo = {
            forward: repeatsIn(i, 'forward').length > 0,
            backward: back ? Number(back.getAttribute('times') ?? 2) : 0,
            passes,
            segno: has('segno'),
            coda: has('coda'),
            toCoda: has('tocoda'),
            fine: has('fine'),
            jump: has('dacapo') ? 'capo' : has('dalsegno') ? 'segno' : null
        };
        if (i >= last) passes = null;
        return info;
    });
    // If another ending follows directly, there must have been a repeat, even if its sign is missing.
    for (const [i, { passes }] of infos.entries()) {
        const next = infos[i + 1]?.passes;
        if (passes && next && next !== passes && !infos.some(b => b.passes === passes && (b.backward || b.jump))) infos[i].backward = 2;
    }
    return infos;
}

/** Returns the bar numbers (counted from 0) in the order they are played. */
export function playingOrder(bars: BarInfo[]): number[] {
    const order: number[] = [];
    let sectionStart = 0;
    let pass = 1;
    let jumped = false;
    /** The ending in which the current section began. Its numbers count for the section before. */
    let entered: number[] | null = null;
    let i = 0;
    const anotherEndingFollows = (index: number) => {
        let j = index;
        while (j < bars.length && bars[j].passes === bars[index].passes) j++;
        return bars[index].passes != null && bars[j]?.passes != null;
    };
    // The limit only guards against broken files that would loop forever.
    while (i < bars.length && order.length < bars.length * 20) {
        const bar = bars[i];
        if (bar.forward && sectionStart !== i) {
            sectionStart = i;
            pass = 1;
            entered = bar.passes;
        }
        if (bar.passes) {
            // After D.C. or D.S., repeats are skipped and the last ending is played.
            const play = jumped ? !anotherEndingFollows(i) : bar.passes === entered || bar.passes.includes(pass);
            if (!play) {
                i++;
                continue;
            }
        }
        order.push(i);
        if (jumped && bar.fine) break;
        if (jumped && bar.toCoda) {
            const coda = bars.findIndex((b, j) => j > i && b.coda);
            if (coda >= 0) {
                i = coda;
                continue;
            }
        }
        if (!jumped && bar.backward) {
            // Endings such as "1, 2." can call for more passes than the repeat sign does.
            const lastPass = Math.max(0, ...(bar.passes ?? []));
            const total = Math.max(bar.backward, anotherEndingFollows(i) ? lastPass + 1 : lastPass);
            if (pass < total) {
                pass++;
                i = sectionStart;
                continue;
            }
            sectionStart = i + 1;
            pass = 1;
        }
        if (bar.passes && bar.passes !== entered && bars[i + 1]?.passes == null) {
            // The last ending is over, so a later repeat starts from here.
            sectionStart = i + 1;
            pass = 1;
        }
        if (!jumped && bar.jump) {
            const target = bar.jump === 'capo' ? 0 : bars.findIndex(b => b.segno);
            if (target >= 0) {
                jumped = true;
                i = target;
                continue;
            }
        }
        i++;
    }
    return order;
}

function removeRepeatSigns(measure: Element) {
    for (const el of [...all(measure, 'repeat'), ...all(measure, 'ending')]) removeFromBarline(el);
    for (const sound of all(measure, 'sound')) {
        for (const name of ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine']) sound.removeAttribute(name);
    }
    for (const name of ['segno', 'coda']) {
        for (const el of all(measure, name)) {
            const type = el.parentElement!;
            el.remove();
            if (type.tagName === 'direction-type' && !type.children.length) {
                const direction = type.parentElement!;
                type.remove();
                if (!child(direction, 'direction-type')) direction.remove();
            }
        }
    }
}

export interface Unfolded {
    xml: string;
    /** For every bar shown, the bar of the original score (counted from 0). */
    order: number[];
    /** Quarter notes per minute, if the score does not say how fast to play it. */
    tempo: number | null;
}

/** Upbeats and bars divided by a repeat sign. Without a mark, alphaTab would fill them up with silence. */
function shortBars(bars: Element[][], states: State[][]): Set<number> {
    const found = new Set<number>();
    for (let i = 0; i < bars[0].length; i++) {
        if (!mayBeShort(bars, i)) continue;
        const expected = barLengthIn(new Map([...states[0][i], ...stateAtStart(bars[0][i])]));
        const parts = bars.map(measures => ({ bar: readBar(measures[i]), staves: Math.max(1, ...all(measures[i], 'staff').map(s => Number(s.textContent))) }));
        if (expected && isEvenlyShort(parts, expected)) found.add(i);
    }
    return found;
}

/** "mark" is the speed mark printed on the page, for scans. */
export function unfold(source: string, mark?: string): Unfolded {
    const { doc, parts, bars } = parseScore(source);
    const tempo = suggestTempo(bars, mark);
    const order = playingOrder(readBars(bars));
    const states = bars.map(measures => {
        const before: State[] = [new Map()];
        for (const measure of measures) before.push(stateAfter(before.at(-1)!, measure));
        return before;
    });
    const short = shortBars(bars, states);

    for (const [p, part] of parts.entries()) {
        const before = states[p];
        let current: State = new Map();
        let previous = -1;
        const result = order.map((index, i) => {
            const original = bars[p][index];
            const copy = original.cloneNode(true) as Element;
            if (index !== previous + 1) restore(copy, before[index], current);
            for (const [key, el] of before[index]) current.set(key, el);
            current = stateAfter(current, original);
            removeRepeatSigns(copy);
            copy.setAttribute('number', String(i + 1));
            if (short.has(index)) copy.setAttribute('implicit', 'yes');
            previous = index;
            return copy;
        });
        part.replaceChildren(...result);
    }
    return { xml: new XMLSerializer().serializeToString(doc), order, tempo };
}
