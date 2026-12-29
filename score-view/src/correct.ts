/**
 * The corrections a user can make to a score. A bar is never changed in place:
 * each step replaces it with a changed copy, so undoing means going back to
 * the bars from before.
 */
import {
    alterOf, type Bar, barLength, beamAgain, closeUp, type Event, firstStaff, hasTie, insert, isBarRest, isRest, keyAlter, type Length, lengthOf, lineOf,
    midiOf, put, QUARTER, readBar, readLength, remove, removeNotation, restLength, setLength, setPitch, silence, staffOf, type Voice, writeBar, handOver
} from './bar';
import { findProblem, isSuspicious } from './check';
import { connect, setWord, showLyrics, versesIn, type Word, wordsOf } from './lyrics';
import { halvesFor, mayBeShort, parseScore, readFitted, shortBars, writeScore } from './score';
import {
    addRepeat, barLengthIn, barlineOf, bottomLine, type Clef, clefIn, clefName, clefs, clefStaff, clefTimes, fifthsIn, followOctaves, lengthOfTime, readTime,
    removeFromBarline, repeatsOf, restore, type State, stateAfter, stateAtStart, writeSign, beamBeatIn
} from './signs';
import { PLACE, UNCERTAIN } from './musicxml';
import { suggestTempo } from './tempo';
import { beatOf } from './chords';
import { type ChordName, isName, nameText, readName, timeOfName, writeName } from './names';
import { barNumbers } from './unfold';
import { all, child, children, make, textOf } from './xml';

/** Points at a note within a bar. */
export interface Place {
    part: number;
    voice: number;
    event: number;
    note: number;
}

export interface NoteInfo extends Place {
    staff: number;
    /** From the start of the bar; QUARTER per quarter note. */
    start: number;
    /** Null for rests. */
    midi: number | null;
    isGrace: boolean;
    /** A rest in the middle of its bar. */
    isBarRest: boolean;
    photo: PhotoPoint | null;
    /** The engine was not sure of it, and the user has not looked at it yet. */
    isUncertain: boolean;
}

/** A time in which a voice has nothing, not even a rest. */
export interface Gap extends NoteInfo {
    /** The rest that would fill it best. */
    length: Length;
}

export interface PhotoPoint {
    page: number;
    x: number;
    y: number;
}

interface Signs {
    fifths: number;
    beats: number;
    beatType: number;
    /** By part, then staff. */
    clefs: Clef[][];
    repeatStart: boolean;
    repeatEnd: boolean;
}

export interface StaffPlace {
    part: number;
    /** Counted from 1. */
    staff: number;
}

/** A place in the slots of a bar. */
export interface SlotPlace {
    bar: number;
    index: number;
}

/** A note that can have words, or a rest. */
export interface Slot extends Place {
    staff: number;
    start: number;
    /** The name of its highest note, or null for a rest. */
    step: string | null;
    /** By verse. */
    words: Map<number, Word>;
}

type Bars = Element[][];

const CHECKED = ' checked: ';
const uncertainMark = (note: Element) => [...note.childNodes].find(n => n.nodeType === 8 && n.nodeValue === UNCERTAIN);
/** The user has changed this note or says that it is right, so nothing about it is uncertain any more. */
const settle = (note: Element) => uncertainMark(note)?.remove();

/**
 * Clefs within a bar belong to the note after them. Call this before the notes
 * of a voice move, and what it returns afterwards. A clef stays where it is if
 * another voice on its staff has a note there too.
 */
function holdClefs(content: Bar, voice: Voice): () => void {
    // Those of two staves can be written together, but only one of them moves.
    content.extras = content.extras.flatMap(extra => {
        const el = extra.node as Element;
        const [, ...others] = extra.at > 0 && el.nodeType === 1 ? children(el, 'clef') : [];
        return [extra, ...others.map(clef => {
            const own = make(el, 'attributes');
            own.append(clef);
            return { at: extra.at, node: own };
        })];
    });
    const held = content.extras.flatMap(extra => {
        const [clef] = extra.at > 0 && extra.node.nodeType === 1 ? children(extra.node as Element, 'clef') : [];
        if (!clef) return [];
        const startsHere = (v: Voice) => v.events.some(e => e.start === extra.at && e.notes.some(n => staffOf(n) === clefStaff(clef)));
        // It is for the next bar.
        const isEnd = extra.at === barLength(content);
        if (!isEnd && (!startsHere(voice) || content.voices.some(v => v !== voice && startsHere(v)))) return [];
        return [{ extra, isEnd, after: voice.events.filter(e => e.start >= extra.at) }];
    });
    return () => {
        for (const { extra, isEnd, after } of held) extra.at = isEnd ? barLength(content) : (after.find(e => voice.events.includes(e))?.start ?? lengthOf(voice.events));
    };
}

export class Correction {
    /** The bars of each part. */
    private bars: Bars;
    private past: Bars[] = [];
    private future: Bars[] = [];
    private readonly doc: Document;
    private readonly partElements: Element[];
    /** What is in force before each bar. Filled as far as needed; see stateBefore(). */
    private readonly states: State[][];
    private readonly staves: number[];
    private readonly countAtStart: number;
    /** The bars copied in the current step, which may be changed. Null between steps. */
    private opened: Set<Element> | null = null;

    constructor(source: string) {
        const { doc, parts, bars } = parseScore(source, true);
        this.doc = doc;
        this.partElements = parts;
        this.bars = bars;
        this.countAtStart = bars[0].length;
        this.staves = bars.map(measures => Math.max(1, ...measures.flatMap(m => all(m, 'staves')).map(e => Number(e.textContent))));
        this.states = bars.map(() => [new Map()]);
        // An empty staff gets a rest, so that there is something to select and change.
        bars.forEach((measures, part) => {
            const names = voiceNames(measures);
            measures.forEach((m, bar) => this.fillEmptyStaves(m, part, bar, names));
        });
    }

    /** Quarter notes per minute, if the score does not say how fast to play it. */
    suggestedTempo = (mark?: string) => suggestTempo(this.bars, mark);
    /** The numbers of the bars as they are usually printed. */
    numbers = () => barNumbers(this.bars, this.count !== this.countAtStart);

    get count() {
        return this.bars[0].length;
    }
    get canUndo() {
        return this.past.length > 0;
    }
    get canRedo() {
        return this.future.length > 0;
    }

    undo() {
        this.travel(this.past, this.future);
    }
    redo() {
        this.travel(this.future, this.past);
    }
    private travel(from: Bars[], to: Bars[]) {
        const bars = from.pop();
        if (!bars) return;
        to.push(this.bars);
        this.bars = bars;
        this.forgetStates();
    }

    /** Runs one correction. If it returns false or null, or fails, nothing is kept. */
    private step<T>(action: () => T): T {
        const before = this.bars;
        this.bars = before.map(b => [...b]);
        this.opened = new Set();
        let isKept = false;
        try {
            const result = action();
            isKept = result !== false && result !== null;
            return result;
        } finally {
            this.opened = null;
            this.forgetStates();
            if (isKept) {
                this.past.push(before);
                if (this.past.length > 200) this.past.shift();
                this.future = [];
            } else this.bars = before;
        }
    }

    /** Gives a bar that may be changed: a copy, so that undoing can go back to the old one. */
    private open(part: number, bar: number): Element {
        if (!this.opened) throw new Error('Bars can only be changed within a step.');
        const measure = this.bars[part][bar];
        // The caller may change a clef or key, which counts for the bars after this one.
        this.states[part].length = Math.min(this.states[part].length, bar + 1);
        if (this.opened.has(measure)) return measure;
        const copy = measure.cloneNode(true) as Element;
        this.opened.add(copy);
        this.bars[part][bar] = copy;
        return copy;
    }

    private forgetStates() {
        for (const known of this.states) known.length = 1;
    }

    private rewrite<T>(part: number, bar: number, action: (content: Bar) => T): T {
        const measure = this.open(part, bar);
        const content = readBar(measure);
        const result = action(content);
        writeBar(measure, content);
        return result;
    }

    // ------------------------------------------------------------ Whole score

    /** The corrected score as MusicXML. */
    toXml(): string {
        const isRenumbered = this.count !== this.countAtStart || this.bars.some(b => b.some(m => !m.hasAttribute('number')));
        this.partElements.forEach((part, i) => {
            const measures = this.bars[i].map((measure, bar) => {
                if (!isRenumbered) return measure;
                // A copy, because undoing can bring back the bars with their old numbers.
                const copy = measure.cloneNode(true) as Element;
                copy.setAttribute('number', String(bar + 1));
                return copy;
            });
            part.replaceChildren(...measures.flatMap(measure => ['\n', measure]), '\n');
        });
        return writeScore(this.doc);
    }

    /** A small score with only this bar, drawn with the right clefs and key. */
    barXml(bar: number): string {
        const { verses } = this;
        const root = this.doc.documentElement.cloneNode(false) as Element;
        for (const el of children(this.doc.documentElement, 'part-list')) root.append(el.cloneNode(true));
        this.partElements.forEach((original, part) => {
            const copy = original.cloneNode(false) as Element;
            const measure = this.bars[part][bar].cloneNode(true) as Element;
            measure.setAttribute('number', '1');
            const own = stateAtStart(measure);
            const wanted = new Map([...this.stateBefore(part, bar)].filter(([key]) => !own.has(key)));
            if (!own.has('divisions#')) wanted.set('divisions#', make(measure, 'divisions', String(QUARTER)));
            this.continueOctaves(part, bar, measure);
            // Ties to bars that are not shown would be drawn into nothing.
            const content = readBar(measure);
            for (const place of this.notes(bar).filter(n => n.part === part)) {
                for (const type of ['start', 'stop'] as const) {
                    if (this.tiedTo(bar, place, type)?.bar !== bar) removeTie(noteIn(content, place)!.note, type);
                }
            }
            restore(measure, wanted, new Map());
            // Each verse has its own line, also where others have no words.
            showLyrics(measure, Array.from({ length: verses }, (_, i) => i + 1));
            copy.append(measure);
            root.append(copy);
        });
        return new XMLSerializer().serializeToString(root);
    }

    /** An "8va" line that began in an earlier bar still changes how this bar is written. */
    private continueOctaves(part: number, bar: number, measure: Element) {
        const running = new Map<string, Element>();
        for (const earlier of this.bars[part].slice(0, bar)) followOctaves(earlier, running);
        for (const direction of running.values()) measure.prepend(direction.cloneNode(true));
    }

    private stateBefore(part: number, bar: number): State {
        const known = this.states[part];
        while (known.length <= bar) known.push(stateAfter(known.at(-1)!, this.bars[part][known.length - 1]));
        return known[bar];
    }

    /** Clefs, key and time at the start of a bar. */
    private stateIn(part: number, bar: number): State {
        return stateAtStart(this.bars[part][bar], this.stateBefore(part, bar));
    }

    private fillEmptyStaves(measure: Element, part: number, bar: number, names = voiceNames(this.bars[part])) {
        const used = new Set(children(measure, 'note').map(staffOf));
        const missing = Array.from({ length: this.staves[part] }, (_, i) => i + 1).filter(s => !used.has(s));
        if (!missing.length) return;
        const content = readBar(measure);
        const length = barLength(content) || barLengthIn(this.stateIn(part, bar)) || QUARTER * 4;
        for (const staff of missing) {
            // A voice that is not yet used in this bar: preferably one that this staff has elsewhere.
            const isFree = (name: string) => !content.voices.some(v => v.name === name);
            let next = (staff - 1) * 4 + 1;
            while (!isFree(String(next))) next++;
            const name = names.find(n => n.staff === staff && isFree(n.name))?.name ?? String(next);
            content.voices.push({ name, events: [barRest(measure, staff, name, length, this.staves[part] > 1)] });
        }
        content.voices.sort((a, b) => firstStaff(a) - firstStaff(b));
        writeBar(measure, content);
    }

    // --------------------------------------------------------------- Looking

    notes(bar: number): NoteInfo[] {
        return this.bars.flatMap((measures, part) =>
            readBar(measures[bar]).voices.flatMap((v, voice) =>
                v.events.flatMap((e, event) =>
                    e.notes.map((el, note) => ({
                        part, voice, event, note, staff: staffOf(el), start: e.start, midi: midiOf(el), isGrace: e.isGrace, isBarRest: isBarRest(el), photo: photoPoint(el),
                        isUncertain: !!uncertainMark(el)
                    }))
                )
            )
        );
    }

    /** Gaps that can explain why a bar doesn't add up. Others are right, for example before a second voice begins. */
    gaps(bar: number): Gap[] {
        const found = this.bars.flatMap((measures, part) => {
            const content = readBar(measures[bar]);
            const expected = barLengthIn(this.stateIn(part, bar));
            return content.voices.flatMap((v, voice) =>
                v.events.flatMap((e, event) => {
                    const beside = besideGap(v, event);
                    // Shorter ones come from rounding.
                    if (!beside || !expected || e.length < QUARTER / 16 || !isSuspicious(content, v, e, staffOf(beside), expected)) return [];
                    const nothing = { midi: null, isGrace: false, isBarRest: false, photo: null, isUncertain: false };
                    return [{ part, voice, event, note: 0, staff: staffOf(beside), start: e.start, length: restLength(e.length), ...nothing }];
                })
            );
        });
        const problem = found.length && this.problem(bar);
        return problem && !this.isChecked(bar, problem) ? found : [];
    }

    /** What the buttons need to know about the selected note or gap. */
    describe(bar: number, place: Place): (Length & { isRest: boolean; isGap: boolean; alter: number; isTied: boolean; isGrace: boolean }) | null {
        const found = this.find(bar, place);
        if (!found) return null;
        const { event, note, isGap } = found;
        return { ...readLength(event), isGap, isRest: isRest(note), alter: alterOf(note), isTied: hasTie(note, 'start'), isGrace: event.isGrace };
    }

    /** In a gap, this is a rest that is not in the score yet. */
    private find(bar: number, place: Place): { event: Event; note: Element; isGap: boolean } | null {
        const measure = this.bars[place.part]?.[bar];
        if (!measure) return null;
        const content = readBar(measure);
        const isGap = fillGap(content, place);
        const found = noteIn(content, place);
        return found && { ...found, isGap };
    }

    private elementAt(bar: number, place: Place): Element | null {
        return this.find(bar, place)?.note ?? null;
    }

    startsNewLine(bar: number): boolean {
        if (bar === 0 || bar >= this.count) return true;
        // A part that is missing on a page of the scan has no line breaks there, so look at all parts.
        const prints = this.bars.flatMap(measures => all(measures[bar], 'print'));
        return prints.some(p => p.getAttribute('new-system') === 'yes' || p.getAttribute('new-page') === 'yes');
    }

    signs(bar: number): Signs {
        const states = this.bars.map((_, part) => this.stateIn(part, bar));
        return {
            fifths: fifthsIn(states[0]),
            ...readTime(states[0]),
            clefs: states.map((state, part) => Array.from({ length: this.staves[part] }, (_, i) => clefName(clefIn(state, i + 1)))),
            repeatStart: repeatsOf(this.bars[0][bar], 'forward').length > 0,
            repeatEnd: repeatsOf(this.bars[0][bar], 'backward').length > 0
        };
    }

    /** Bars whose notes don't add up, or that the engine was not sure of, with a short description of what is wrong. */
    problems(): Map<number, string> {
        const found = new Map<number, string>();
        const short = shortBars(this.bars);
        for (let bar = 0; bar < this.count; bar++) {
            const problem = this.problem(bar, short);
            const uncertain = this.uncertainIn(bar).length;
            if (problem && !this.isChecked(bar, problem)) found.set(bar, problem);
            else if (uncertain) found.set(bar, `Not sure about ${uncertain === 1 ? 'the dashed note' : `the ${uncertain} dashed notes`}`);
        }
        return found;
    }

    private problem(bar: number, short = shortBars(this.bars)): string {
        const state = this.stateIn(0, bar);
        const expected = barLengthIn(state);
        if (!expected) return '';
        const parts = readFitted(this.bars, bar, expected, halvesFor(bar, short)).map((content, part) => ({ bar: content, staves: this.staves[part] }));
        return findProblem(parts, expected, (QUARTER * 4) / readTime(state).beatType, mayBeShort(this.bars, bar));
    }

    /** Whether the user said that this is right. */
    private isChecked = (bar: number, problem: string) => this.checkedMarks(bar).some(mark => mark.nodeValue === CHECKED + problem);

    private checkedMarks(bar: number): ChildNode[] {
        return [...this.bars[0][bar].childNodes].filter(n => n.nodeType === 8 && n.nodeValue!.startsWith(CHECKED));
    }

    private uncertainIn = (bar: number) => this.bars.flatMap(measures => children(measures[bar], 'note').filter(uncertainMark));

    /** The user looked at a flagged bar and says that it is right. It is flagged again if its lengths change to something else that is wrong. */
    markChecked(bar: number): boolean {
        return this.step(() => {
            const problem = this.problem(bar);
            if (!problem && !this.uncertainIn(bar).length) return false;
            for (const part of this.bars.keys()) this.open(part, bar);
            this.uncertainIn(bar).forEach(settle);
            if (problem) {
                for (const mark of this.checkedMarks(bar)) mark.remove();
                this.bars[0][bar].append(this.doc.createComment(CHECKED + problem));
            }
            return true;
        });
    }

    // --------------------------------------------------------- Changing notes

    /** Changes the event at a place, then beams its voice again. Returns null if nothing is there. */
    private changeEvent<T>(bar: number, place: Place, action: (event: Event, voice: Voice, content: Bar) => T): T | null {
        const beat = this.beamBeat(place.part, bar);
        return this.rewrite(place.part, bar, content => {
            fillGap(content, place);
            const voice = content.voices[place.voice];
            const event = voice?.events[place.event];
            if (!event?.notes[place.note]) return null;
            const moveClefs = holdClefs(content, voice);
            const result = action(event, voice, content);
            closeUp(voice);
            moveClefs();
            beamAgain(voice, beat);
            return result;
        });
    }

    private beamBeat(part: number, bar: number): number {
        return beamBeatIn(this.stateIn(part, bar));
    }

    /** Moves a note by lines and spaces; +1 is one step up. It gets the sharp or flat that applies there. */
    movePitch(bar: number, place: Place, by: number): boolean {
        return this.step(() => {
            const line = this.lineAt(bar, place);
            if (line === null || line + by < 0 || line + by > 69) return false;
            const to = line + by;
            this.setPitchAt(bar, place, to, this.alterInForce(bar, place, to));
            settle(this.elementAt(bar, place)!);
            return true;
        });
    }

    /** Sets a sharp (1), flat (-1) or natural (0). As in print, it counts until the end of the bar. */
    setAlter(bar: number, place: Place, alter: number): boolean {
        return this.step(() => {
            const found = this.find(bar, place);
            const line = found && lineOf(found.note);
            if (!found || line === null) return false;
            const old = alterOf(found.note);
            const staff = staffOf(found.note);
            if (old === alter) return false;
            // Later notes on the line follow, up to one with its own sign or one that already differed.
            const followers = this.notes(bar)
                .filter(n => n.part === place.part && n.staff === staff && n.start > found.event.start && this.lineAt(bar, n) === line)
                .sort((a, b) => a.start - b.start);
            const end = followers.findIndex(n => {
                const el = this.elementAt(bar, n)!;
                return !!child(el, 'accidental') || alterOf(el) !== old;
            });
            for (const note of [place, ...followers.slice(0, end < 0 ? undefined : end)]) this.setPitchAt(bar, note, line, alter);
            settle(this.elementAt(bar, place)!);
            return true;
        });
    }

    private lineAt(bar: number, place: Place): number | null {
        const note = this.elementAt(bar, place);
        return note && lineOf(note);
    }

    private fifths(part: number, bar: number): number {
        return fifthsIn(this.stateIn(part, bar));
    }

    /** The sharp or flat that a note without its own sign would have here. */
    private alterInForce(bar: number, place: Place, line: number): number {
        const { event: here, note } = this.find(bar, place)!;
        let alter = keyAlter(line, this.fifths(place.part, bar));
        for (const { el, event } of notesInOrder(readBar(this.bars[place.part][bar]), staffOf(note))) {
            if (event.start >= here.start) break;
            if (lineOf(el) === line && !hasTie(el, 'stop')) alter = alterOf(el);
        }
        return alter;
    }

    /** Sets a pitch, also in the notes tied to this one. */
    private setPitchAt(bar: number, place: Place, line: number, alter: number) {
        const chain = [{ bar, place }];
        for (const direction of ['stop', 'start'] as const) {
            let at = this.tiedTo(bar, place, direction);
            while (at && chain.length < 100) {
                chain.push(at);
                at = this.tiedTo(at.bar, at.place, direction);
            }
        }
        for (const link of chain) {
            this.open(link.place.part, link.bar);
            const note = this.elementAt(link.bar, link.place)!;
            setPitch(note, line, alter);
            remove(note, 'accidental', 'stem');
            // Where the old note was played on a guitar.
            for (const el of [...all(note, 'string'), ...all(note, 'fret')]) el.remove();
            this.writeAccidentals(link.place.part, link.bar);
        }
    }

    /** Adds the printed sharps, flats and naturals that are needed, and drops wrong ones. */
    private writeAccidentals(part: number, bar: number) {
        const fifths = this.fifths(part, bar);
        const content = readBar(this.open(part, bar));
        for (let staff = 1; staff <= this.staves[part]; staff++) {
            const inForce = new Map<number, number>();
            for (const { el } of notesInOrder(content, staff)) {
                const line = lineOf(el);
                if (line === null || hasTie(el, 'stop')) continue;
                const alter = alterOf(el);
                const shown = child(el, 'accidental')?.textContent;
                const name = accidentalNames[alter + 2];
                if (alter !== (inForce.get(line) ?? keyAlter(line, fifths))) {
                    if (shown !== name && name) put(el, 'accidental', name);
                } else if (shown && shown !== name) remove(el, 'accidental');
                inForce.set(line, alter);
            }
        }
    }

    /** The note at the other end of a tie: "start" looks forwards, "stop" backwards. */
    private tiedTo(bar: number, place: Place, type: 'start' | 'stop'): { bar: number; place: Place } | null {
        const note = this.elementAt(bar, place);
        if (!note || !hasTie(note, type)) return null;
        const other = this.neighbour(bar, place, type === 'start' ? 1 : -1);
        const line = lineOf(note);
        if (!other) return null;
        for (const [i, el] of other.event.notes.entries()) {
            const back = type === 'start' ? 'stop' : 'start';
            if (lineOf(el) === line && hasTie(el, back)) return { bar: other.bar, place: { ...other.place, note: i } };
        }
        return null;
    }

    /** The next or previous event of the same voice, also across a bar line. */
    private neighbour(bar: number, place: Place, by: 1 | -1): { bar: number; place: Place; event: Event } | null {
        const voices = readBar(this.bars[place.part][bar]).voices;
        const { name, events } = voices[place.voice];
        for (let i = place.event + by; i >= 0 && i < events.length; i += by) {
            if (events[i].isGrace) continue;
            return events[i].notes.length ? { bar, place: { ...place, event: i }, event: events[i] } : null;
        }
        const next = this.bars[place.part][bar + by];
        if (!next) return null;
        const others = readBar(next).voices;
        const voice = others.findIndex(v => v.name === name);
        const found = others[voice]?.events.filter(e => !e.isGrace).at(by === 1 ? 0 : -1);
        return found?.notes.length ? { bar: bar + by, place: { ...place, voice, event: others[voice].events.indexOf(found) }, event: found } : null;
    }

    changeLength(bar: number, place: Place, change: Partial<Length>): boolean {
        return this.step(
            () =>
                this.changeEvent(bar, place, event => {
                    const now = readLength(event);
                    if (event.isGrace && change.kind) {
                        // Small notes are easily confused with normal ones. Choosing a length makes them normal.
                        for (const note of event.notes) remove(note, 'grace', 'stem');
                        event.isGrace = false;
                    }
                    // Choosing a new note value starts without dots.
                    setLength(event, { ...now, ...(change.kind && change.kind !== now.kind ? { dots: 0 } : {}), ...change });
                    event.notes.forEach(settle);
                    return true;
                }) ?? false
        );
    }

    /** Turns a chord or note into a rest of the same length, or a rest into a note. A gap gets a rest. */
    toggleRest(bar: number, place: Place): Place | null {
        return this.step(() => {
            const found = this.find(bar, place);
            if (!found) return null;
            const { note, isGap } = found;
            if (isGap) return this.writeRests(bar, place);
            if (isRest(note)) return this.makeNote(bar, place);
            for (const { at } of this.chordAt(bar, place)) this.untie(bar, at);
            this.changeEvent(bar, place, event => {
                const [first] = event.notes;
                event.notes = [first];
                remove(first, 'chord', 'pitch', 'unpitched', 'accidental', 'stem', 'notehead', 'notations', 'lyric');
                insert(first, make(first, 'rest'));
                settle(first);
            });
            this.writeAccidentals(place.part, bar);
            return { ...place, note: 0 };
        });
    }

    /** Only within step(). Fills a gap with rests of the same length, so that the notes after it stay where they are. */
    private writeRests(bar: number, place: Place): Place {
        this.rewrite(place.part, bar, content => {
            const { events } = content.voices[place.voice];
            const { start, length } = events[place.event];
            if (restLength(length).isExact) return void fillGap(content, place);
            const beside = besideGap(content.voices[place.voice], place.event)!;
            const rests = silence(start, start + length, beside);
            for (const rest of rests.flatMap(e => e.notes)) belongWith(rest, beside);
            events.splice(place.event, 1, ...rests);
        });
        return place;
    }

    /** Only within step(). The new note has the pitch of the note before, or sits on the middle line. */
    private makeNote(bar: number, place: Place): Place | null {
        const { event: here, note, isGap } = this.find(bar, place)!;
        if (isGap) this.writeRests(bar, place);
        const staff = staffOf(note);
        const before = this.notes(bar)
            .filter(n => n.part === place.part && n.staff === staff && n.midi !== null && n.start < here.start)
            .sort((a, b) => b.start - a.start)[0];
        const clef = clefIn(this.stateIn(place.part, bar), staff);
        const line = (before && this.lineAt(bar, before)) ?? bottomLine(clef) + 4;
        const alter = this.alterInForce(bar, place, line);
        this.changeEvent(bar, place, event => {
            setLength(event, readLength(event));
            setPitch(event.notes[0], line, alter);
            settle(event.notes[0]);
        });
        this.writeAccidentals(place.part, bar);
        return place;
    }

    /** Adds a note to a chord, a third above its highest note. */
    addToChord(bar: number, place: Place): Place | null {
        return this.step(() => {
            const note = this.elementAt(bar, place);
            if (!note) return null;
            if (isRest(note)) return this.makeNote(bar, place);
            const chord = this.chordAt(bar, place);
            const line = Math.max(...chord.map(({ el }) => lineOf(el)!)) + 2;
            if (line > 69) return null;
            const alter = this.alterInForce(bar, place, line);
            this.changeEvent(bar, place, event => {
                const copy = bare(event.notes[0]);
                insert(copy, make(copy, 'chord'));
                setPitch(copy, line, alter);
                event.notes.push(copy);
            });
            this.writeAccidentals(place.part, bar);
            return { ...place, note: chord.length };
        });
    }

    /** Adds a note after this one, with the same pitch and length. */
    addAfter(bar: number, place: Place): Place | null {
        return this.step(() => {
            const done = this.changeEvent(bar, place, (event, voice) => {
                const copy = bare(event.notes[place.note]);
                const added: Event = { ...event, notes: [copy] };
                if (isBarRest(copy) || !textOf(copy, 'type')) setLength(added, readLength(event));
                voice.events.splice(place.event + 1, 0, added);
                return true;
            });
            if (!done) return null;
            this.untieForward(bar, place);
            this.writeAccidentals(place.part, bar);
            return { ...place, event: place.event + 1, note: 0 };
        });
    }

    /** A new note in between breaks the ties of the whole chord. */
    private untieForward(bar: number, place: Place) {
        for (const { el, at } of this.chordAt(bar, place)) {
            if (!hasTie(el, 'start')) continue;
            // The other end now comes one event later.
            const next = this.neighbour(bar, { ...at, event: at.event + 1 }, 1);
            const i = next?.event.notes.findIndex(n => lineOf(n) === lineOf(el)) ?? -1;
            if (next && i >= 0) this.dropTie(next.bar, { ...next.place, note: i }, 'stop');
            this.dropTie(bar, at, 'start');
        }
    }

    private chordAt(bar: number, place: Place) {
        return this.find(bar, place)!.event.notes.map((el, note) => ({ el, at: { ...place, note } }));
    }

    /** Removes a note. If it stood alone, the notes after it move forwards. */
    deleteNote(bar: number, place: Place): Place | null {
        return this.step(() => {
            const note = this.elementAt(bar, place);
            if (!note) return null;
            const staff = staffOf(note);
            this.untie(bar, place);
            const isVoiceLeft = this.changeEvent(bar, place, (event, voice, content) => {
                if (event.notes.length > 1) {
                    const [gone] = event.notes.splice(place.note, 1);
                    const first = event.notes[0];
                    remove(first, 'chord');
                    if (place.note === 0) handOver(gone, first);
                } else voice.events.splice(place.event, 1);
                const isEmpty = !voice.events.some(e => e.notes.length);
                if (isEmpty) content.voices.splice(place.voice, 1);
                return !isEmpty;
            });
            this.fillEmptyStaves(this.open(place.part, bar), place.part, bar);
            this.writeAccidentals(place.part, bar);
            // Select a note nearby.
            const rest = this.notes(bar).filter(n => n.part === place.part);
            const same = isVoiceLeft ? rest.filter(n => n.voice === place.voice) : [];
            return (
                same.find(n => n.event === place.event && n.note === Math.min(place.note, same.filter(s => s.event === n.event).length - 1)) ??
                same.at(-1) ??
                rest.find(n => n.staff === staff) ??
                rest[0]
            );
        });
    }

    /** Ties a note to the next one, or removes the tie. False if the next note is not on the same line. */
    toggleTie(bar: number, place: Place): boolean {
        return this.step(() => {
            const note = this.elementAt(bar, place);
            if (!note || isRest(note)) return false;
            if (hasTie(note, 'start')) {
                const other = this.tiedTo(bar, place, 'start');
                if (other) this.dropTie(other.bar, other.place, 'stop');
                this.dropTie(bar, place, 'start');
                return true;
            }
            const next = this.neighbour(bar, place, 1);
            const i = next?.event.notes.findIndex(n => lineOf(n) === lineOf(note)) ?? -1;
            if (!next || i < 0) return false;
            const to = { ...next.place, note: i };
            this.addTie(bar, place, 'start');
            this.addTie(next.bar, to, 'stop');
            // Gives the other note the same sharp or flat, but without printing it again.
            this.setPitchAt(bar, place, lineOf(note)!, alterOf(note));
            return true;
        });
    }

    private addTie(bar: number, place: Place, type: 'start' | 'stop') {
        this.open(place.part, bar);
        const note = this.elementAt(bar, place)!;
        const tie = make(note, 'tie');
        tie.setAttribute('type', type);
        insert(note, tie);
        let notations = child(note, 'notations');
        if (!notations) insert(note, (notations = make(note, 'notations')));
        const tied = make(note, 'tied');
        tied.setAttribute('type', type);
        notations.prepend(tied);
    }

    private dropTie(bar: number, place: Place, type: 'start' | 'stop') {
        this.open(place.part, bar);
        removeTie(this.elementAt(bar, place)!, type);
        // A tied note shows no sharp or flat, so now it may need one.
        if (type === 'stop') this.writeAccidentals(place.part, bar);
    }

    /** Removes the ties on both sides of a note, at both of their ends. */
    private untie(bar: number, place: Place) {
        for (const type of ['start', 'stop'] as const) {
            const other = this.tiedTo(bar, place, type);
            if (other) this.dropTie(other.bar, other.place, type === 'start' ? 'stop' : 'start');
            this.dropTie(bar, place, type);
        }
    }

    // --------------------------------------------------------- Names of chords

    /** The names in a bar, in the order of time. In some files, several parts have the same ones. */
    names(bar: number): { part: number; at: number; name: ChordName }[] {
        return this.bars
            .flatMap((measures, part) =>
                readBar(measures[bar])
                    .extras.filter(isName)
                    .flatMap(extra => {
                        const name = readName(extra.node as Element);
                        return name ? [{ part, at: timeOfName(extra), name }] : [];
                    })
            )
            .sort((a, b) => a.at - b.at || a.part - b.part);
    }

    /** Where a name can stand: on each beat, and wherever there is one already. */
    nameTimes(bar: number): number[] {
        const { beat, length } = this.beatsIn(bar);
        const beats = Array.from({ length: Math.max(1, Math.ceil(length / beat)) }, (_, i) => i * beat);
        return [...new Set([...beats, ...this.names(bar).map(n => n.at)])].sort((a, b) => a - b);
    }

    beatsIn(bar: number): { beat: number; length: number } {
        const state = this.stateIn(0, bar);
        const expected = barLengthIn(state);
        const contents = readFitted(this.bars, bar, expected, halvesFor(bar, shortBars(this.bars)));
        return { beat: beatOf(readTime(state)), length: Math.max(...contents.map(barLength)) || expected || QUARTER * 4 };
    }

    /** Writes a name, or removes the one that stands there. */
    setName(bar: number, at: number, name: ChordName | null): boolean {
        return this.step(() => {
            const here = this.names(bar).filter(n => n.at === at);
            if (!here.length && !name) return false;
            if (here.length && name && here.every(n => n.name.kind === name.kind && nameText(n.name) === nameText(name))) return false;
            for (const part of here.length ? new Set(here.map(n => n.part)) : [this.partForNames(bar)]) {
                this.rewrite(part, bar, content => {
                    const old = content.extras.filter(e => isName(e) && timeOfName(e) === at);
                    content.extras = content.extras.filter(e => !old.includes(e));
                    if (name) content.extras.push({ at, node: writeName(this.bars[part][bar], name, old[0]?.node as Element | undefined) });
                });
            }
            return true;
        });
    }

    /** Moves a name by half a beat, or by a third in times such as 6/8. It jumps over others. Returns its new time, or null if there is no room. */
    moveName(bar: number, at: number, by: 1 | -1): number | null {
        return this.step(() => {
            const names = this.names(bar);
            const { beat, length } = this.beatsIn(bar);
            const size = beat / (Number.isInteger(Math.log2(beat / QUARTER)) ? 2 : 3);
            // A name can wait behind the end of a bar that is too short for now.
            let to = by < 0 ? Math.min(at, Math.ceil(length / size) * size) : at;
            do to = (by > 0 ? Math.floor(to / size) + 1 : Math.ceil(to / size) - 1) * size;
            while (names.some(n => n.at === to));
            if (to < 0 || to >= length || !names.some(n => n.at === at)) return null;
            for (const part of new Set(names.filter(n => n.at === at).map(n => n.part))) {
                this.rewrite(part, bar, content => {
                    for (const extra of content.extras) {
                        if (!isName(extra) || timeOfName(extra) !== at) continue;
                        child(extra.node as Element, 'offset')?.remove();
                        extra.at = to;
                    }
                });
            }
            return to;
        });
    }

    /** The part that has names in this bar or line, or else the first one with notes. A scan has them above the top staff of the line. */
    private partForNames(bar: number): number {
        const [own] = this.names(bar);
        if (own) return own.part;
        const line = this.barsInLine(bar);
        const named = line.flatMap(b => this.names(b).map(n => n.part));
        const played = line.flatMap(b => this.notes(b).flatMap(n => (n.midi === null ? [] : [n.part])));
        const parts = named.length ? named : played;
        return parts.length ? Math.min(...parts) : 0;
    }

    // ----------------------------------------------------------------- Lyrics

    /** The staff that has words in this bar or line, or anywhere, or else the first one with notes. */
    staffForWords(bar: number): StaffPlace {
        const line = this.barsInLine(bar);
        for (const b of [bar, ...line, ...this.bars[0].keys()]) {
            for (const [part, measures] of this.bars.entries()) {
                if (!measures[b].getElementsByTagName('lyric').length) continue;
                const note = children(measures[b], 'note').find(n => child(n, 'lyric'));
                if (note) return { part, staff: staffOf(note) };
            }
        }
        const played = line.flatMap(b => this.notes(b)).filter(n => n.midi !== null);
        return played.sort((a, b) => a.part - b.part || a.staff - b.staff)[0] ?? { part: 0, staff: 1 };
    }

    /** The bars that are printed in the same line as this one. */
    barsInLine(bar: number): number[] {
        let first = bar;
        while (first > 0 && !this.startsNewLine(first)) first--;
        let end = bar + 1;
        while (end < this.count && !this.startsNewLine(end)) end++;
        return Array.from({ length: end - first }, (_, i) => first + i);
    }

    /** Where words can stand in a bar, in the order of time. A note that is only held on has none of its own. */
    slots(bar: number, { part, staff }: StaffPlace): Slot[] {
        const found = new Map<number, Slot>();
        const { voices } = readBar(this.bars[part][bar]);
        for (const [voice, { events }] of voices.entries()) {
            for (const [event, { start, isGrace, notes }] of events.entries()) {
                if (isGrace || !notes.length || staffOf(notes[0]) !== staff) continue;
                const note = Math.max(0, notes.findIndex(n => child(n, 'lyric')));
                const words = wordsOf(notes[note]);
                const isHeld = notes.every(n => hasTie(n, 'stop'));
                if (isHeld && !words.size) continue;
                const step = isRest(notes[0]) ? null : textOf(child(notes.at(-1)!, 'pitch') ?? notes[0], 'step');
                const other = found.get(start);
                // The upper voice sings, unless only the other one has words or notes.
                const weight = (words: Map<number, Word>, step: string | null) => (words.size ? 2 : 0) + (step ? 1 : 0);
                if (other && weight(other.words, other.step) >= weight(words, step)) continue;
                found.set(start, { part, voice, event, note, staff, start, step, words });
            }
        }
        return [...found.values()].sort((a, b) => a.start - b.start);
    }

    /** The highest number of a verse that has words. */
    get verses(): number {
        return versesIn(this.bars.flat()).at(-1) ?? 0;
    }

    /** The next note, also in the bars after this one. Rests count only if they have a word of this verse. Null after the last one. */
    nextSlot({ bar, index }: SlotPlace, staff: StaffPlace, verse: number | null): SlotPlace | null {
        for (let b = bar; b < this.count; b++) {
            const next = this.slots(b, staff).findIndex((s, i) => (b > bar || i > index) && (s.step || (verse !== null && s.words.has(verse))));
            if (next >= 0) return { bar: b, index: next };
        }
        return null;
    }

    /** Writes words below the notes from this one on, or removes the one that is there. Rests are left out. Returns the next place, or the last one. */
    setWords(bar: number, index: number, staff: StaffPlace, verse: number, words: Word[]): SlotPlace {
        let at = { bar, index };
        this.step(() => {
            let isChanged = false;
            for (const word of words.length ? words : [null]) {
                const slot = this.slots(at.bar, staff)[at.index];
                if (!slot) break;
                const old = slot.words.get(verse);
                if (old?.text !== word?.text || old?.goesOn !== word?.goesOn) {
                    isChanged = true;
                    this.writeWord(at.bar, slot, verse, word);
                }
                // A note that is held on is left out once it has no word.
                const isGone = !word && this.slots(at.bar, staff)[at.index]?.start !== slot.start;
                const next = this.nextSlot(isGone ? { ...at, index: at.index - 1 } : at, staff, word ? null : verse);
                if (!next) break;
                at = next;
            }
            if (isChanged) this.connectWords(bar, at.bar, staff, verse);
            return isChanged;
        });
        return at;
    }

    private writeWord(bar: number, slot: Slot, verse: number, word: Word | null) {
        this.open(slot.part, bar);
        setWord(this.elementAt(bar, slot)!, verse, word);
    }

    /**
     * Moves a word and those directly after it to the next or previous notes, as far
     * as the first note without a word in this bar or the next. Words over rests stay, apart
     * from the chosen one. Returns the new place, or null if there is no room.
     */
    moveWords(bar: number, index: number, staff: StaffPlace, verse: number, by: 1 | -1): SlotPlace | null {
        return this.step(() => {
            const collect = (b: number) => this.slots(b, staff).flatMap((slot, i) => (slot.step || (b === bar && i === index) ? [{ bar: b, index: i, slot }] : []));
            const slots = [...collect(bar), ...(bar + 1 < this.count ? collect(bar + 1) : [])];
            for (let b = bar - 1; b >= 0 && slots[0]?.bar === bar; b--) slots.unshift(...collect(b));
            const start = slots.findIndex(s => s.bar === bar && s.index === index);
            const free = slots.findIndex((s, i) => i >= start && !s.slot.words.has(verse));
            if (start < 0 || free === start) return null;
            const end = free < 0 ? slots.length : free;
            const [first, last] = by > 0 ? [start, end] : [start - 1, end - 1];
            if (first < 0 || last >= slots.length || (by < 0 && slots[first].slot.words.has(verse))) return null;
            const words = slots.slice(start, end).map(s => s.slot.words.get(verse)!);
            for (let i = first; i <= last; i++) this.writeWord(slots[i].bar, slots[i].slot, verse, words[i - start - by] ?? null);
            this.connectWords(slots[first].bar, slots[last].bar, staff, verse);
            // A note that is held on is left out once it has no word.
            const to = slots[start + by];
            return { bar: to.bar, index: this.slots(to.bar, staff).findIndex(s => s.start === to.slot.start) };
        });
    }

    /** After words were changed in these bars: brings the signs for "begins" and "ends" in line, up to the first word after them. */
    private connectWords(first: number, last: number, staff: StaffPlace, verse: number) {
        const lastWord = (b: number) => this.slots(b, staff).findLast(s => s.words.has(verse))?.words.get(verse);
        let isOpen = false;
        for (let b = first - 1; b >= 0; b--) {
            const word = lastWord(b);
            if (!word) continue;
            isOpen = word.goesOn;
            break;
        }
        for (let b = first; b < this.count; b++) {
            for (const slot of this.slots(b, staff)) {
                const word = slot.words.get(verse);
                if (!word) continue;
                this.open(slot.part, b);
                connect(this.elementAt(b, slot)!, verse, isOpen);
                isOpen = word.goesOn;
                if (b > last) return;
            }
        }
    }

    // ---------------------------------------------------------- Changing bars

    /** Corrects the key from this bar until the next key change. Notes without their own sign follow it. */
    setKey(bar: number, fifths: number): boolean {
        return this.step(() => {
            if (Math.abs(fifths) > 7 || fifths === this.fifths(0, bar)) return false;
            this.bars.forEach((measures, part) => {
                const until = endOf(measures, bar, m => stateAtStart(m).has('key#'));
                const was = this.fifths(part, bar);
                this.keepTies(part, bar, until, () => {
                    for (let b = bar; b < until; b++) {
                        const content = readBar(this.open(part, b));
                        for (let staff = 1; staff <= this.staves[part]; staff++) respell(content, staff, Infinity, 0, was, fifths);
                    }
                    const key = make(measures[bar], 'key');
                    key.append(make(key, 'fifths', String(fifths)));
                    this.setSign(part, bar, key);
                });
            });
            return true;
        });
    }

    /** Corrects a clef until the next clef on this staff. Notes keep their place on the lines, so their pitches change. */
    setClef(bar: number, part: number, staff: number, clef: 'treble' | 'bass'): boolean {
        return this.step(() => {
            const old = clefIn(this.stateIn(part, bar), staff);
            if (clefName(old) === clef) return false;
            const [sign, line] = clefs[clef];
            const el = make(this.bars[part][bar], 'clef');
            el.setAttribute('number', String(staff));
            el.append(make(el, 'sign', sign), make(el, 'line', line));
            const shift = bottomLine(el) - bottomLine(old);
            const measures = this.bars[part];
            const until = endOf(measures, bar, m => clefTimes(m, staff).length > 0);
            this.keepTies(part, bar, until, () => {
                for (let b = bar; b <= until && b < measures.length; b++) {
                    const next = clefTimes(measures[b], staff).find(at => b > bar || at > 0);
                    const fifths = this.fifths(part, b);
                    if (next !== 0) respell(readBar(this.open(part, b)), staff, next ?? Infinity, shift, fifths, fifths);
                    if (next !== undefined) break;
                }
                this.setSign(part, bar, el);
            });
            return true;
        });
    }

    /** Corrects the time signature from this bar until the next one. The notes stay as they are. */
    setTime(bar: number, beats: number, beatType: number) {
        this.step(() => {
            this.bars.forEach((measures, part) => {
                const until = endOf(measures, bar, m => stateAtStart(m).has('time#'));
                const time = make(measures[bar], 'time');
                time.append(make(time, 'beats', String(beats)), make(time, 'beat-type', String(beatType)));
                this.setSign(part, bar, time);
                for (let b = bar; b < until; b++) {
                    this.rewrite(part, b, content => {
                        for (const voice of content.voices) {
                            // Rests that stand for a whole bar follow its length.
                            const [only] = voice.events;
                            if (voice.events.length !== 1 || !only.notes[0] || !isBarRest(only.notes[0])) continue;
                            only.length = lengthOfTime(time);
                            put(only.notes[0], 'duration', String(only.length));
                        }
                    });
                }
            });
        });
    }

    /** Changes pitches in some bars, then makes the notes of each tie equal again, or removes the tie. Also rewrites the accidentals. */
    private keepTies(part: number, from: number, to: number, change: () => void) {
        const end = Math.min(to, this.count - 1);
        const ties: { bar: number; place: Place; other: { bar: number; place: Place } }[] = [];
        for (let bar = Math.max(0, from - 1); bar <= end; bar++) {
            for (const place of this.notes(bar).filter(n => n.part === part)) {
                const other = this.tiedTo(bar, place, 'start');
                if (other) ties.push({ bar, place, other });
            }
        }
        change();
        for (const { bar, place, other } of ties) {
            const [first, second] = [this.elementAt(bar, place)!, this.elementAt(other.bar, other.place)!];
            if (lineOf(first) !== lineOf(second)) {
                this.dropTie(other.bar, other.place, 'stop');
                this.dropTie(bar, place, 'start');
            } else if (alterOf(first) !== alterOf(second)) {
                this.open(part, other.bar);
                setPitch(this.elementAt(other.bar, other.place)!, lineOf(first)!, alterOf(first));
            }
        }
        for (let bar = from; bar <= end; bar++) this.writeAccidentals(part, bar);
    }

    /** Puts a clef, key or time signature at the start of a bar. */
    private setSign(part: number, bar: number, sign: Element) {
        writeSign(this.open(part, bar), sign, bar > 0 ? this.stateBefore(part, bar) : null);
    }

    setRepeat(bar: number, side: 'start' | 'end', on: boolean) {
        this.step(() => {
            const location = side === 'start' ? 'left' : 'right';
            const direction = side === 'start' ? 'forward' : 'backward';
            this.bars.forEach((_, part) => {
                const measure = this.open(part, bar);
                for (const repeat of repeatsOf(measure, direction)) removeFromBarline(repeat);
                if (!on) return;
                const repeat = make(measure, 'repeat');
                repeat.setAttribute('direction', direction);
                addRepeat(barlineOf(measure, location), repeat);
            });
        });
    }

    /** Adds an empty bar after this one. */
    insertBar(bar: number) {
        this.step(() => {
            // The new bar comes between notes that were tied across the bar line.
            for (const note of this.notes(bar)) {
                const other = this.tiedTo(bar, note, 'start');
                if (other?.bar !== bar + 1) continue;
                this.dropTie(other.bar, other.place, 'stop');
                this.dropTie(bar, note, 'start');
            }
            this.bars.forEach((measures, part) => {
                measures.splice(bar + 1, 0, make(measures[bar], 'measure'));
                this.fillEmptyStaves(this.open(part, bar + 1), part, bar + 1);
            });
        });
    }

    /** Before a bar goes away: signs that reach beyond it, such as the start of a repeat, move to the next or previous bar. */
    private keepSigns(part: number, bar: number) {
        const measures = this.bars[part];
        const measure = measures[bar];
        const [before, after] = [bar - 1, bar + 1];
        const endings = all(measure, 'ending');
        const [start, stop] = [endings.find(e => e.getAttribute('type') === 'start'), endings.find(e => e.getAttribute('type') !== 'start')];
        const [[forward], [backward]] = [repeatsOf(measure, 'forward'), repeatsOf(measure, 'backward')];
        const addEnding = (line: Element, ending: Element) => line.insertBefore(ending.cloneNode(true), child(line, 'repeat'));
        // What begins and ends within the bar goes away with it.
        if (start && !stop && measures[after]) addEnding(barlineOf(this.open(part, after), 'left'), start);
        if (stop && !start && measures[before]) addEnding(barlineOf(this.open(part, before), 'right'), stop);
        if (forward && !backward && measures[after]) addRepeat(barlineOf(this.open(part, after), 'left'), forward.cloneNode(true) as Element);
        if (backward && !forward && measures[before]) addRepeat(barlineOf(this.open(part, before), 'right'), backward.cloneNode(true) as Element);

        const begun = new Map<string, Element>();
        const ended = followOctaves(measure, begun);
        if (measures[before] && ended.length) {
            this.rewrite(part, before, content => content.extras.push(...ended.map(el => ({ at: barLength(content), node: el.cloneNode(true) }))));
        }
        if (measures[after] && begun.size) {
            this.rewrite(part, after, content => content.extras.unshift(...[...begun.values()].map(el => ({ at: 0, node: el.cloneNode(true) }))));
        }
    }

    /** False if this is the only bar. */
    deleteBar(bar: number): boolean {
        return this.step(() => {
            if (this.count < 2) return false;
            for (const note of this.notes(bar).filter(n => n.midi !== null)) this.untie(bar, note);
            const startedLine = this.startsNewLine(bar) && !this.startsNewLine(bar + 1);
            const sung = this.bars.flatMap((measures, part) => children(measures[bar], 'note').flatMap(n => [...wordsOf(n).keys()].map(verse => ({ part, staff: staffOf(n), verse }))));
            this.bars.forEach((measures, part) => {
                this.keepSigns(part, bar);
                if (bar + 1 < measures.length) {
                    // Signs in this bar still count for the bars after it.
                    const before = this.stateBefore(part, bar);
                    const after = this.stateBefore(part, bar + 1);
                    const next = this.open(part, bar + 1);
                    const own = stateAtStart(next);
                    restore(next, new Map([...after].filter(([key]) => !own.has(key))), before);
                    if (startedLine) {
                        const print = make(next, 'print');
                        print.setAttribute('new-system', 'yes');
                        next.prepend(print);
                    }
                }
                measures.splice(bar, 1);
            });
            for (const { verse, ...staff } of sung) this.connectWords(bar, bar - 1, staff, verse);
            return true;
        });
    }
}

// ------------------------------------------------------------------- Helpers

const accidentalNames = ['flat-flat', 'flat', 'natural', 'sharp', 'double-sharp'];

function noteIn(bar: Bar, place: Place): { event: Event; note: Element } | null {
    const event = bar.voices[place.voice]?.events[place.event];
    const note = event?.notes[place.note];
    return note ? { event, note } : null;
}

/** The note or rest nearest to a gap in its voice, or null if this is no gap. */
function besideGap(voice: Voice | undefined, event: number): Element | null {
    if (!voice?.events[event] || voice.events[event].notes.length) return null;
    const beside = voice.events.slice(0, event).findLast(e => e.notes.length) ?? voice.events.slice(event).find(e => e.notes.length);
    return beside?.notes[0] ?? null;
}

/** Puts a rest into the voice and onto the staff of another note. */
function belongWith(rest: Element, beside: Element) {
    for (const name of ['voice', 'staff']) for (const el of children(beside, name)) insert(rest, el.cloneNode(true) as Element);
}

/** Puts the rest that fits best into a gap. False if there is none at this place. */
function fillGap(bar: Bar, place: Place): boolean {
    const voice = bar.voices[place.voice];
    const beside = besideGap(voice, place.event);
    if (!beside) return false;
    const event = voice.events[place.event];
    const rest = make(beside, 'note');
    rest.append(make(rest, 'rest'));
    belongWith(rest, beside);
    event.notes = [rest];
    setLength(event, restLength(event.length));
    return true;
}

export const isSame = (a: Place, b: Place) => a.part === b.part && a.voice === b.voice && a.event === b.event && a.note === b.note;

/** The voices that each staff uses, in the order of the score. */
function voiceNames(measures: Element[]): { staff: number; name: string }[] {
    const found = new Map<string, { staff: number; name: string }>();
    for (const note of measures.flatMap(m => children(m, 'note'))) {
        const voice = { staff: staffOf(note), name: textOf(note, 'voice') || '1' };
        found.set(`${voice.staff}/${voice.name}`, found.get(`${voice.staff}/${voice.name}`) ?? voice);
    }
    return [...found.values()];
}

function endOf(measures: Element[], bar: number, isNext: (measure: Element) => boolean): number {
    const next = measures.findIndex((m, i) => i > bar && isNext(m));
    return next < 0 ? measures.length : next;
}

function notesInOrder(bar: Bar, staff: number): { el: Element; event: Event }[] {
    return bar.voices
        .flatMap(v => v.events)
        .flatMap(event => event.notes.map(el => ({ el, event })))
        .filter(({ el }) => staffOf(el) === staff && !isRest(el))
        .sort((a, b) => a.event.start - b.event.start || Number(b.event.isGrace) - Number(a.event.isGrace));
}

/** Moves the notes of a staff by some lines, as far as "to", and into another key. Their own sharps, flats and naturals stay. */
function respell(bar: Bar, staff: number, to: number, shift: number, oldFifths: number, newFifths: number) {
    const before = new Map<number, number>();
    const after = new Map<number, number>();
    for (const { el, event } of notesInOrder(bar, staff)) {
        const line = lineOf(el)!;
        const alter = alterOf(el);
        const target = Math.max(0, Math.min(69, event.start < to ? line + shift : line));
        const hasOwnSign = !!child(el, 'accidental') || alter !== (before.get(line) ?? keyAlter(line, oldFifths));
        const wanted = hasOwnSign ? alter : (after.get(target) ?? keyAlter(target, newFifths));
        // The sign of a note tied over from the bar before doesn't count for later notes.
        if (!hasTie(el, 'stop')) {
            before.set(line, alter);
            after.set(target, wanted);
        }
        if (target !== line || wanted !== alter) {
            setPitch(el, target, wanted);
            if (shift) remove(el, 'stem');
        }
    }
}

function barRest(like: Element, staff: number, voice: string, length: number, hasStaves: boolean): Event {
    const note = make(like, 'note');
    const rest = make(like, 'rest');
    rest.setAttribute('measure', 'yes');
    note.append(rest, make(like, 'duration', String(length)), make(like, 'voice', voice));
    if (hasStaves) note.append(make(like, 'staff', String(staff)));
    return { start: 0, length, notes: [note], isGrace: false };
}

/** A copy of a note with only its pitch, length, voice and staff. */
function bare(note: Element): Element {
    const copy = note.cloneNode(true) as Element;
    const keep = ['grace', 'pitch', 'rest', 'unpitched', 'duration', 'voice', 'type', 'dot', 'time-modification', 'staff'];
    for (const node of [...copy.childNodes]) if (node.nodeType !== 1 || !keep.includes((node as Element).tagName)) node.remove();
    return copy;
}

function removeTie(note: Element, type: 'start' | 'stop') {
    for (const tie of children(note, 'tie')) if (tie.getAttribute('type') === type) tie.remove();
    removeNotation(note, 'tied', type);
}

function photoPoint(note: Element): PhotoPoint | null {
    for (const node of note.childNodes) {
        const found = node.nodeType === 8 && PLACE.exec(node.nodeValue ?? '');
        if (found) return { x: Number(found[1]), y: Number(found[2]), page: Number(found[3] ?? 1) };
    }
    return null;
}
