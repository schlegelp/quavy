/**
 * Writes out repeats: a piece marked "play bars 1-8 twice" becomes 16 bars.
 * The view then only ever moves forwards.
 */
import { readBar, staffOf } from './bar';
import { isEvenlyShort, playedLength } from './check';
import { showLyrics, versesIn, versesShown } from './lyrics';
import { halvesFor, parseScore, readFitted, shortBars } from './score';
import { barLengthIn, barlineOf, removeFromBarline, repeatsOf, restore, type State, stateAfter, stateAtStart, statesIn, wordsFor } from './signs';
import { suggestTempo } from './tempo';
import { all, child, children, make } from './xml';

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

/** Such as "1." and "2." above the last bars before a repeat sign and those after it. */
interface Ending {
    start: Element;
    from: number;
    /** The last bar. If its end is not marked, it goes up to its repeat sign, or else is one bar long. */
    to: number;
}

const isStart = (ending: Element) => ending.getAttribute('type') === 'start';

function findEndings(parts: Element[][]): Ending[] {
    const bars = parts[0].map((_, i) => parts.map(measures => measures[i]));
    const endingsIn = bars.map(bar => bar.flatMap(m => all(m, 'ending')));
    return endingsIn.flatMap((endings, from) => {
        const start = endings.find(isStart);
        if (!start) return [];
        const next = endingsIn.findIndex((e, i) => i > from && e.some(isStart));
        const within = bars.map((_, i) => i).slice(from, next < 0 ? undefined : next);
        const marked = within.find(i => endingsIn[i].some(e => !isStart(e)));
        return [{ start, from, to: marked ?? within.find(i => bars[i].some(m => repeatsOf(m, 'backward').length)) ?? from }];
    });
}

/** Reads the repeat signs of all parts together, because some may be written in one part only. */
function readBars(parts: Element[][]): BarInfo[] {
    const bars = parts[0].map((_, i) => parts.map(measures => measures[i]));
    const repeatsIn = (i: number, direction: 'forward' | 'backward') => bars[i].flatMap(m => repeatsOf(m, direction));
    const endings = findEndings(parts);
    let passes: number[] | null = null;
    let last = -1;
    const infos = bars.map((bar, i) => {
        const [back] = repeatsIn(i, 'backward');
        const ending = endings.find(e => e.from === i);
        if (ending) {
            const { start } = ending;
            const numbers = (start.getAttribute('number') ?? '1').split(/[\s,]+/).filter(Boolean).map(Number);
            // An ending without a number is always played.
            passes = numbers.length ? numbers : null;
            last = ending.to;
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

/**
 * Returns the bar numbers (counted from 0) in the order they are played.
 * Without repeats, this is the shortest way through: every passage once, with
 * its last ending. A D.C. or D.S. counts as a repeat only if it leads to no
 * Fine or Coda, because otherwise the piece would have no end.
 */
export function playingOrder(bars: BarInfo[], withRepeats = true): number[] {
    const jumps = withRepeats || bars.some(b => b.fine || b.coda);
    const order: number[] = [];
    let sectionStart = 0;
    let pass = 1;
    let jumped = false;
    /** The ending in which the current section began. Its numbers count for the section before. */
    let entered: number[] | null = null;
    let i = 0;
    const afterEnding = (index: number) => {
        let j = index;
        while (j < bars.length && bars[j].passes === bars[index].passes) j++;
        return j;
    };
    const anotherEndingFollows = (index: number) => bars[index].passes != null && bars[afterEnding(index)]?.passes != null;
    /** Its repeat sign can also tell that there is a later ending, which is then only not marked as one. */
    const isLastEnding = (index: number) => {
        const after = afterEnding(index);
        // After a jump, this is how the piece ends.
        if (jumped && bars.slice(index, after).some(b => b.fine || b.toCoda)) return true;
        return !anotherEndingFollows(index) && !(after < bars.length && bars[after - 1].backward > Math.max(...bars[index].passes!));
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
            const play = jumped || !withRepeats ? isLastEnding(i) : bar.passes === entered || bar.passes.includes(pass);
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
        if (withRepeats && !jumped && bar.backward) {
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
        if (jumps && !jumped && bar.jump) {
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

const jumps = ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];

function removeJumps(sound: Element) {
    for (const name of jumps) sound.removeAttribute(name);
}

const wordsIn = (direction: Element) => all(direction, 'words');

/** Puts all words of a direction into one element, because alphaTab only takes the last one. */
function joinWords(direction: Element, more = '') {
    const [first, ...others] = wordsIn(direction);
    first.textContent = [first, ...others].map(w => w.textContent).join('') + more;
    for (const word of others) {
        const type = word.parentElement!;
        word.remove();
        if (!type.children.length) type.remove();
    }
}

const isAfter = (a: Element, b: Element) => !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);

const isWrittenOut = (sound: Element) => jumps.some(name => sound.hasAttribute(name)) && !!wordsIn(sound.closest('direction') ?? sound).length;

/** Leaves only the words of a jump. */
function writeOutJump(sound: Element) {
    const direction = sound.closest('direction')!;
    removeJumps(sound);
    // It would be taken for the place to jump to.
    for (const sign of all(direction, 'coda')) {
        const type = sign.parentElement!;
        sign.remove();
        if (!type.children.length) type.remove();
    }
    joinWords(direction);
    // It mostly stands after the last note, where alphaTab would lose it.
    const notes = children(direction.parentElement!, 'note').filter(n => staffOf(n) === staffOf(direction));
    const last = notes.findLast(n => !child(n, 'chord'));
    if (!last || notes.some(n => isAfter(n, direction))) return;
    // There is only room for one text at each note.
    for (let el = last.previousElementSibling; el && !['note', 'backup', 'forward'].includes(el.tagName); el = el.previousElementSibling) {
        if (el.tagName !== 'direction' || !wordsIn(el).length || staffOf(el) !== staffOf(direction)) continue;
        joinWords(el, `   ${wordsIn(direction)[0].textContent}`);
        direction.remove();
        return;
    }
    last.before(direction);
}

/** Copies the jumps of the melody to the chords, for when only these are printed. */
function copyJumps(from: Element, to: Element) {
    for (const sound of all(from, 'sound').filter(isWrittenOut)) {
        const direction = sound.closest('direction')!;
        const copy = direction.cloneNode(true) as Element;
        child(copy, 'staff')?.remove();
        if (children(from, 'note').some(n => isAfter(direction, n))) to.append(copy);
        else (children(to, 'note')[0] ?? null)?.before(copy);
    }
}

function removeRepeatSigns(measure: Element) {
    for (const el of [...all(measure, 'repeat'), ...all(measure, 'ending')]) removeFromBarline(el);
    for (const sound of all(measure, 'sound')) removeJumps(sound);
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

interface Unfolded {
    xml: string;
    /** For every bar shown, the bar of the original score (counted from 0). */
    order: number[];
    /** For every bar of the original score, its number as it is usually printed. An upbeat has 0. */
    numbers: number[];
    /** Whether there are repeats that could be left out. */
    hasRepeats: boolean;
    /** Quarter notes per minute, if the score does not say how fast to play it. */
    tempo: number | null;
}

/** Whether all hands stop together before the end of the bar. "before" is what is in force before it. */
function isShort(bars: Element[][], bar: number, before: State, halves: (expected: number) => number[]): boolean {
    const expected = barLengthIn(stateAtStart(bars[0][bar], before));
    if (!expected) return false;
    const contents = readFitted(bars, bar, expected, halves(expected));
    return isEvenlyShort(contents.map((content, part) => ({ bar: content, staves: Math.max(1, ...all(bars[part][bar], 'staff').map(s => Number(s.textContent))) })), expected);
}

/** For every bar, its number as it is usually printed. An upbeat has 0. After bars were added or removed, those in the file are outdated. */
export function barNumbers(bars: Element[][], isOutdated = false): number[] {
    const written = bars[0].map(m => (isOutdated ? '' : (m.getAttribute('number') ?? '')));
    const isNumber = (text: string) => /^\d+$/.test(text);
    // Here it does not matter whether another bar completes it. Otherwise all numbers would change with that bar.
    const played = playedLength(bars.map(measures => readBar(measures[0])));
    const isUpbeat = bars[0].length > 1 && isShort(bars, 0, new Map(), expected => [expected - played]);
    if (!written.some(isNumber)) return written.map((_, i) => (isUpbeat ? i : i + 1));
    let last = 0;
    // Names such as "X1" are for an upbeat, or the second half of a divided bar.
    const numbers = written.map(text => (last = isNumber(text) ? Number(text) : last));
    // Scans count an upbeat as 1.
    return isUpbeat && numbers[0] === 1 ? numbers.map(n => Math.max(0, n - 1)) : numbers;
}

/** Bars that are short on purpose, such as an upbeat. Without a mark, alphaTab would fill them up with silence. */
function shortIn(bars: Element[][], states: State[]): Set<number> {
    const mayBe = shortBars(bars);
    return new Set(bars[0].flatMap((_, i) => (mayBe.has(i) && isShort(bars, i, states[i], () => halvesFor(i, mayBe)) ? [i] : [])));
}

/** For printing: the bars stay as they are written, with their repeat signs. "mark" is as below. "isChordsOnly" is for a piece to strum without its melody. */
export function forPaper(source: string, mark?: string, isChordsOnly = false): string {
    const { doc, parts, bars } = parseScore(source);
    const numbers = barNumbers(bars);
    const short = shortIn(bars, statesIn(bars[0]));
    // alphaTab draws an ending up to the end of the piece if its own end is missing, in each part.
    for (const { from, to } of findEndings(bars)) {
        for (const measures of bars) {
            const start = all(measures[from], 'ending').find(isStart);
            if (!start || measures.slice(from, to + 1).some(m => all(m, 'ending').some(e => !isStart(e)))) continue;
            const barline = barlineOf(measures[to], 'right');
            const stop = make(barline, 'ending');
            stop.setAttribute('number', start.getAttribute('number') ?? '');
            stop.setAttribute('type', 'stop');
            barline.insertBefore(stop, child(barline, 'repeat'));
        }
    }
    if (isChordsOnly) for (const [i, measure] of bars[0].entries()) copyJumps(bars[1][i], measure);
    for (const measures of bars) {
        const verses = versesIn(measures);
        for (const [i, measure] of measures.entries()) {
            // It would call an ending without a number the first one.
            for (const ending of all(measure, 'ending')) if (!ending.getAttribute('number')?.trim()) ending.remove();
            // It would write "D.C." instead of the words "D.C. al Fine".
            for (const sound of all(measure, 'sound').filter(isWrittenOut)) writeOutJump(sound);
            // The lines of the original page, which do not fit this one.
            for (const print of children(measure, 'print')) print.remove();
            showLyrics(measure, verses);
            measure.setAttribute('number', String(numbers[i]));
            if (short.has(i)) measure.setAttribute('implicit', 'yes');
        }
    }
    if (mark) bars[0][0].prepend(wordsFor(parts[0], mark));
    return new XMLSerializer().serializeToString(doc);
}

/** "mark" is the speed mark printed on the page, for scans. */
export function unfold(source: string, mark?: string, withRepeats = true): Unfolded {
    const { doc, parts, bars } = parseScore(source);
    const tempo = suggestTempo(bars, mark);
    const infos = readBars(bars);
    const order = playingOrder(infos, withRepeats);
    const hasRepeats = playingOrder(infos, true).length > playingOrder(infos, false).length;
    const numbers = barNumbers(bars);
    const states = bars.map(measures => {
        const before: State[] = [new Map()];
        for (const measure of measures) before.push(stateAfter(before.at(-1)!, measure));
        return before;
    });
    const short = shortIn(bars, states[0]);

    for (const [p, part] of parts.entries()) {
        const before = states[p];
        const verses = versesShown(bars[p], order);
        let current: State = new Map();
        let previous = -1;
        const result = order.map((index, shown) => {
            const original = bars[p][index];
            const copy = original.cloneNode(true) as Element;
            if (index !== previous + 1) restore(copy, before[index], current);
            for (const [key, el] of before[index]) current.set(key, el);
            current = stateAfter(current, original);
            removeRepeatSigns(copy);
            copy.setAttribute('number', String(numbers[index]));
            if (short.has(index)) copy.setAttribute('implicit', 'yes');
            showLyrics(copy, verses[shown]);
            previous = index;
            return copy;
        });
        part.replaceChildren(...result);
    }
    return { xml: new XMLSerializer().serializeToString(doc), order, numbers, hasRepeats, tempo };
}
