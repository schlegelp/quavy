/**
 * Writes out repeats: a piece marked "play bars 1-8 twice" becomes 16 bars.
 * The view then only ever moves forwards.
 */

const child = (el: Element, name: string) => [...el.children].find(c => c.tagName === name) ?? null;
const all = (el: Element, name: string) => [...el.getElementsByTagName(name)];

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

function readBars(measures: Element[]): BarInfo[] {
    let passes: number[] | null = null;
    return measures.map(measure => {
        const repeats = all(measure, 'repeat');
        const back = repeats.find(r => r.getAttribute('direction') === 'backward');
        const endings = all(measure, 'ending');
        const start = endings.find(e => e.getAttribute('type') === 'start');
        if (start) passes = (start.getAttribute('number') ?? '1').split(/[\s,]+/).filter(Boolean).map(Number);
        const sounds = all(measure, 'sound');
        const has = (name: string) => sounds.some(s => s.hasAttribute(name));
        const info: BarInfo = {
            forward: repeats.some(r => r.getAttribute('direction') === 'forward'),
            backward: back ? Number(back.getAttribute('times') ?? 2) : 0,
            passes,
            segno: has('segno'),
            coda: has('coda'),
            toCoda: has('tocoda'),
            fine: has('fine'),
            jump: has('dacapo') ? 'capo' : has('dalsegno') ? 'segno' : null
        };
        if (endings.some(e => e.getAttribute('type') !== 'start')) passes = null;
        return info;
    });
}

/** Returns the bar numbers (counted from 0) in the order they are played. */
export function playingOrder(bars: BarInfo[]): number[] {
    const order: number[] = [];
    let sectionStart = 0;
    let pass = 1;
    let jumped = false;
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
        }
        if (bar.passes) {
            // After D.C. or D.S., repeats are skipped and the last ending is played.
            const play = jumped ? !anotherEndingFollows(i) : bar.passes.includes(pass);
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
        if (bar.passes && bars[i + 1]?.passes == null) {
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

/** What is in force at some point: clefs, key, time signature, units and tempo. */
export type State = Map<string, Element>;

const stateOrder = ['divisions', 'key', 'time', 'staves', 'clef'];

export function updateState(state: State, measure: Element) {
    for (const el of all(measure, 'attributes').flatMap(a => [...a.children])) {
        if (stateOrder.includes(el.tagName)) state.set(`${el.tagName}#${el.getAttribute('number') ?? ''}`, el);
    }
    for (const sound of all(measure, 'sound')) {
        if (sound.hasAttribute('tempo')) state.set('tempo', sound);
    }
}

const xml = (el: Element) => new XMLSerializer().serializeToString(el);

/** After a jump, repeats the clef, key and so on wherever they differ from the bar before. */
export function restore(measure: Element, wanted: State, current: State) {
    const doc = measure.ownerDocument;
    const changed = [...wanted].filter(([key, el]) => {
        const now = current.get(key);
        if (key === 'tempo') return now?.getAttribute('tempo') !== el.getAttribute('tempo');
        return !now || xml(now) !== xml(el);
    });
    const tempo = changed.find(([key]) => key === 'tempo');
    if (tempo) {
        const sound = doc.createElementNS(null, 'sound');
        sound.setAttribute('tempo', tempo[1].getAttribute('tempo')!);
        measure.prepend(sound);
    }
    const signs = changed.filter(([key]) => key !== 'tempo').map(([, el]) => el.cloneNode(true) as Element);
    if (signs.length) {
        signs.sort((a, b) => stateOrder.indexOf(a.tagName) - stateOrder.indexOf(b.tagName));
        const attributes = doc.createElementNS(null, 'attributes');
        attributes.append(...signs);
        measure.prepend(attributes);
    }
}

function removeRepeatSigns(measure: Element) {
    for (const el of [...all(measure, 'repeat'), ...all(measure, 'ending')]) {
        const barline = el.parentElement!;
        el.remove();
        // The bar line was drawn as a repeat sign, so go back to a normal one.
        child(barline, 'bar-style')?.remove();
        if (!barline.children.length) barline.remove();
    }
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
}

export function unfold(source: string): Unfolded {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const root = doc.documentElement;
    if (doc.getElementsByTagName('parsererror').length) throw new Error('This file is not valid XML.');
    if (root.tagName !== 'score-partwise') throw new Error('This is not a MusicXML score (score-partwise).');

    const parts = [...root.children].filter(c => c.tagName === 'part');
    const measuresOf = (part: Element) => [...part.children].filter(c => c.tagName === 'measure');
    if (!parts.length || !measuresOf(parts[0]).length) throw new Error('This score has no bars.');
    // Repeat signs may be written in one part only, usually the first.
    const order = playingOrder(readBars(measuresOf(parts[0])));

    for (const part of parts) {
        const measures = measuresOf(part);
        const before: State[] = [];
        const running: State = new Map();
        for (const measure of measures) {
            before.push(new Map(running));
            updateState(running, measure);
        }
        const current: State = new Map();
        const result: Element[] = [];
        let previous = -1;
        for (const index of order) {
            const original = measures[index];
            if (!original) continue;
            const copy = original.cloneNode(true) as Element;
            if (index !== previous + 1) restore(copy, before[index], current);
            for (const [key, el] of before[index]) current.set(key, el);
            updateState(current, original);
            removeRepeatSigns(copy);
            copy.setAttribute('number', String(result.length + 1));
            result.push(copy);
            previous = index;
        }
        for (const measure of measures) measure.remove();
        part.append(...result);
    }
    return { xml: new XMLSerializer().serializeToString(doc), order };
}
