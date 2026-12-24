/**
 * The corrections a user can make to a score. A bar is never changed in place:
 * each step replaces it with a changed copy, so undoing means going back to
 * the bars from before.
 */
import {
    alterOf, type Bar, barLength, beamAgain, child, children, closestLength, closeUp, type Event, insert, isRest, keyAlter, type Length,
    lengthOf, lineOf, make, midiOf, put, QUARTER, readBar, readLength, remove, removeNotation, setLength, setPitch, staffOf, textOf, type Voice,
    writeBar
} from './bar';
import { restore, type State, updateState } from './unfold';

/** Points at a note within a bar. */
export interface Place {
    part: number;
    voice: number;
    event: number;
    note: number;
}

export interface NoteInfo extends Place {
    staff: number;
    /** From the start of the bar; 96 per quarter note. */
    start: number;
    /** Null for rests. */
    midi: number | null;
    isGrace: boolean;
    photo: PhotoPoint | null;
}

export interface PhotoPoint {
    page: number;
    x: number;
    y: number;
}

export type Clef = 'treble' | 'bass' | 'other';
const clefs = { treble: ['G', '2'], bass: ['F', '4'] } as const;

export interface Signs {
    fifths: number;
    beats: number;
    beatType: number;
    /** By part, then staff. */
    clefs: Clef[][];
    repeatStart: boolean;
    repeatEnd: boolean;
}

type Bars = Element[][];

const CHECKED = ' checked ';
const all = (el: Element, name: string) => [...el.getElementsByTagName(name)];

export class Correction {
    /** The bars of each part. */
    private bars: Bars;
    private past: Bars[] = [];
    private future: Bars[] = [];
    private readonly doc: Document;
    private readonly partElements: Element[];
    /** What is in force before each bar, worked out when needed. */
    private statesBefore: State[][] = [];
    private readonly countAtStart: number;

    constructor(source: string) {
        this.doc = new DOMParser().parseFromString(source, 'application/xml');
        const root = this.doc.documentElement;
        if (this.doc.getElementsByTagName('parsererror').length || root.tagName !== 'score-partwise') throw new Error('This is not a MusicXML score.');
        this.partElements = children(root, 'part');
        this.bars = this.partElements.map(p => children(p, 'measure'));
        if (!this.bars.length || !this.bars[0].length) throw new Error('This score has no bars.');
        for (const measures of this.bars) unifyUnits(measures);
        // Every part needs the same number of bars.
        const count = Math.max(...this.bars.map(b => b.length));
        for (const measures of this.bars) while (measures.length < count) measures.push(make(root, 'measure'));
        this.countAtStart = count;
        // An empty staff gets a rest, so that there is something to select and change.
        this.bars.forEach((measures, part) => measures.forEach((m, bar) => this.fillEmptyStaves(m, part, bar)));
        this.statesBefore = [];
    }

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
        this.statesBefore = [];
    }

    /** Runs one correction. If it returns false or null, nothing is kept. */
    private step<T>(action: () => T): T {
        const before = this.bars;
        this.bars = before.map(b => [...b]);
        const forget = () => {
            this.bars = before;
            this.statesBefore = [];
        };
        try {
            const result = action();
            if (result === false || result === null) forget();
            else {
                this.past.push(before);
                if (this.past.length > 200) this.past.shift();
                this.future = [];
                this.statesBefore = [];
            }
            return result;
        } catch (error) {
            forget();
            throw error;
        }
    }

    /** Only within step(): gives a copy of the bar to change. */
    private open(part: number, bar: number): Element {
        const copy = this.bars[part][bar].cloneNode(true) as Element;
        this.bars[part][bar] = copy;
        return copy;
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
            if (isRenumbered) this.bars[i].forEach((measure, bar) => measure.setAttribute('number', String(bar + 1)));
            part.replaceChildren(...this.bars[i].flatMap(measure => ['\n', measure]), '\n');
        });
        // Browsers differ in whether they write the first line themselves.
        const text = new XMLSerializer().serializeToString(this.doc).replace(/^\s*<\?xml[^>]*\?>\s*/, '');
        return `<?xml version="1.0" encoding="UTF-8"?>\n${text}`;
    }

    /** A small score with only this bar, drawn with the right clefs and key. */
    barXml(bar: number): string {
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
            for (const note of children(measure, 'note')) if (!this.hasBothEnds(measure, note)) removeTies(note);
            restore(measure, wanted, new Map());
            copy.append(measure);
            root.append(copy);
        });
        return new XMLSerializer().serializeToString(root);
    }

    private hasBothEnds(measure: Element, note: Element): boolean {
        const types = children(note, 'tie').map(t => t.getAttribute('type'));
        if (!types.length) return true;
        const same = children(measure, 'note').filter(n => midiOf(n) === midiOf(note) && textOf(n, 'voice') === textOf(note, 'voice'));
        const i = same.indexOf(note);
        const has = (n: Element | undefined, type: string) => !!n && children(n, 'tie').some(t => t.getAttribute('type') === type);
        return types.every(type => (type === 'start' ? has(same[i + 1], 'stop') : has(same[i - 1], 'start')));
    }

    /** An "8va" line that began in an earlier bar still changes how this bar is written. */
    private continueOctaves(part: number, bar: number, measure: Element) {
        const running = new Map<string, Element>();
        for (const earlier of this.bars[part].slice(0, bar)) {
            for (const shift of all(earlier, 'octave-shift')) {
                const direction = shift.closest('direction');
                if (!direction) continue;
                const key = `${textOf(direction, 'staff')}/${shift.getAttribute('number') ?? ''}`;
                if (shift.getAttribute('type') === 'stop') running.delete(key);
                else running.set(key, direction);
            }
        }
        for (const direction of running.values()) measure.prepend(direction.cloneNode(true));
    }

    private stateBefore(part: number, bar: number): State {
        if (!this.statesBefore[part]) {
            const running: State = new Map();
            this.statesBefore[part] = this.bars[part].map(measure => {
                const before = new Map(running);
                updateState(running, measure);
                return before;
            });
        }
        return this.statesBefore[part][bar] ?? new Map();
    }

    /** Clefs, key and time at the start of a bar. */
    private stateIn(part: number, bar: number): State {
        return new Map([...this.stateBefore(part, bar), ...stateAtStart(this.bars[part][bar])]);
    }

    private staves(part: number): number {
        // The number is normally in the first bar, but don't rely on it.
        const written = this.bars[part].slice(0, 1).flatMap(m => all(m, 'staves')).map(e => Number(e.textContent));
        return Math.max(1, ...written);
    }

    private expected(part: number, bar: number): number | null {
        const time = this.stateIn(part, bar).get('time#');
        if (time && child(time, 'senza-misura')) return null;
        return time ? lengthOfTime(time) : QUARTER * 4;
    }

    private fillEmptyStaves(measure: Element, part: number, bar: number) {
        const used = new Set(children(measure, 'note').map(staffOf));
        const missing = Array.from({ length: this.staves(part) }, (_, i) => i + 1).filter(s => !used.has(s));
        if (!missing.length) return;
        const content = readBar(measure);
        const length = barLength(content) || this.expected(part, bar) || QUARTER * 4;
        const names = this.bars[part].flatMap(m => children(m, 'note')).map(n => [staffOf(n), textOf(n, 'voice') || '1'] as const);
        for (const staff of missing) {
            // A voice that is not yet used in this bar: preferably one that this staff has elsewhere.
            const isFree = (name: string) => !content.voices.some(v => v.name === name);
            let next = (staff - 1) * 4 + 1;
            while (!isFree(String(next))) next++;
            const name = names.find(([s, n]) => s === staff && isFree(n))?.[1] ?? String(next);
            content.voices.push({ name, events: [barRest(measure, staff, name, length, this.staves(part) > 1)] });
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
                        part, voice, event, note, staff: staffOf(el), start: e.start, midi: midiOf(el), isGrace: e.isGrace, photo: photoPoint(el)
                    }))
                )
            )
        );
    }

    /** What the buttons need to know about the selected note. */
    describe(bar: number, place: Place): (Length & { isRest: boolean; alter: number; isTied: boolean; isGrace: boolean }) | null {
        const event = readBar(this.bars[place.part][bar]).voices[place.voice]?.events[place.event];
        const note = event?.notes[place.note];
        if (!note) return null;
        const isTied = children(note, 'tie').some(t => t.getAttribute('type') === 'start');
        return { ...readLength(event), isRest: isRest(note), alter: alterOf(note), isTied, isGrace: event.isGrace };
    }

    startsNewLine(bar: number): boolean {
        const measure = this.bars[0][bar];
        return bar === 0 || !measure || all(measure, 'print').some(p => p.getAttribute('new-system') === 'yes' || p.getAttribute('new-page') === 'yes');
    }

    signs(bar: number): Signs {
        const state = this.stateIn(0, bar);
        const time = state.get('time#');
        const key = state.get('key#');
        const repeats = all(this.bars[0][bar], 'repeat').map(r => r.getAttribute('direction'));
        return {
            fifths: (key && Number(textOf(key, 'fifths'))) || 0,
            beats: (time && Number(textOf(time, 'beats'))) || 4,
            beatType: (time && Number(textOf(time, 'beat-type'))) || 4,
            clefs: this.bars.map((_, part) => Array.from({ length: this.staves(part) }, (_, i) => clefName(clefIn(this.stateIn(part, bar), i + 1)))),
            repeatStart: repeats.includes('forward'),
            repeatEnd: repeats.includes('backward')
        };
    }

    /** Bars whose notes don't add up, with a short description of what is wrong. */
    problems(): Map<number, string> {
        const found = new Map<number, string>();
        for (let bar = 0; bar < this.count; bar++) {
            const problem = this.isChecked(bar) ? '' : this.problem(bar);
            if (problem) found.set(bar, problem);
        }
        return found;
    }

    private problem(bar: number): string {
        const expected = this.expected(0, bar);
        if (!expected) return '';
        const hands = this.bars.flatMap((measures, part) => {
            const voices = readBar(measures[bar]).voices;
            return Array.from({ length: this.staves(part) }, (_, i) => ({ part, staff: i + 1, covered: cover(voices, i + 1) }));
        });
        const beat = (QUARTER * 4) / this.signs(bar).beatType;
        const name = (i: number) => (hands.length === 1 ? 'This bar' : hands.length === 2 ? ['Right hand', 'Left hand'][i] : `Staff ${i + 1}`);
        const long = hands.findIndex(h => h.covered.end > expected);
        if (long >= 0) return `${name(long)}: ${inBeats(hands[long].covered.end / beat)} beats instead of ${inBeats(expected / beat)}`;
        // Notes can wander between the hands. Then there are gaps, but together the hands fill the bar.
        const wanders = this.bars.map((_, part) => {
            const own = hands.filter(h => h.part === part);
            const gaps = own.filter(h => h.covered.total < expected).length;
            return (gaps > 1 || this.crossesStaves(part, bar)) && merge(own.flatMap(h => h.covered.spans)).total >= expected;
        });
        const short = hands.map((_, i) => i).filter(i => hands[i].covered.total < expected && !wanders[hands[i].part]);
        if (!short.length) return '';
        // An upbeat, or a bar divided by a repeat sign, is short in every hand.
        const { end } = hands[0].covered;
        const isWhole = hands.every(h => h.covered.end === end && h.covered.total === end);
        if (isWhole && end > 0 && (bar === 0 || bar === this.count - 1 || this.isBesideRepeat(bar))) return '';
        const worst = short.reduce((a, b) => (hands[b].covered.total < hands[a].covered.total ? b : a));
        return `${name(worst)}: ${inBeats(hands[worst].covered.total / beat)} beats instead of ${inBeats(expected / beat)}`;
    }

    private crossesStaves(part: number, bar: number): boolean {
        return readBar(this.bars[part][bar]).voices.some(v => new Set(v.events.flatMap(e => e.notes).map(staffOf)).size > 1);
    }

    private isBesideRepeat(bar: number): boolean {
        const has = (b: number, direction: string) => this.bars.some(m => m[b] && all(m[b], 'repeat').some(r => r.getAttribute('direction') === direction));
        return has(bar, 'backward') || has(bar, 'forward') || has(bar - 1, 'backward') || has(bar + 1, 'forward');
    }

    isChecked(bar: number): boolean {
        return [...this.bars[0][bar].childNodes].some(n => n.nodeType === 8 && n.nodeValue === CHECKED);
    }

    /** The user looked at a flagged bar and says that it is right. */
    markChecked(bar: number) {
        this.step(() => {
            this.open(0, bar).append(this.doc.createComment(CHECKED));
        });
    }

    // --------------------------------------------------------- Changing notes

    /** Changes the event at a place, then beams its voice again. Returns null if nothing is there. */
    private changeEvent<T>(bar: number, place: Place, action: (event: Event, voice: Voice, content: Bar) => T): T | null {
        const beat = this.beamBeat(place.part, bar);
        return this.rewrite(place.part, bar, content => {
            const voice = content.voices[place.voice];
            const event = voice?.events[place.event];
            if (!event?.notes[place.note]) return null;
            // Whatever the user confirmed about this bar has to be checked again.
            content.extras = content.extras.filter(e => e.node.nodeValue !== CHECKED);
            const result = action(event, voice, content);
            closeUp(voice);
            beamAgain(voice, beat);
            return result;
        });
    }

    private beamBeat(part: number, bar: number): number {
        const time = this.stateIn(part, bar).get('time#');
        const isCompound = time && Number(textOf(time, 'beat-type')) === 8 && Number(textOf(time, 'beats')) % 3 === 0;
        return isCompound ? QUARTER * 1.5 : QUARTER;
    }

    /** Moves a note by lines and spaces; +1 is one step up. It gets the sharp or flat that applies there. */
    movePitch(bar: number, place: Place, by: number): boolean {
        return this.step(() => {
            const line = this.lineAt(bar, place);
            if (line === null || line + by < 0 || line + by > 69) return false;
            const to = line + by;
            this.setPitchAt(bar, place, to, this.alterInForce(bar, place, to));
            return true;
        });
    }

    /** Sets a sharp (1), flat (-1) or natural (0). As in print, it counts until the end of the bar. */
    setAlter(bar: number, place: Place, alter: number): boolean {
        return this.step(() => {
            const line = this.lineAt(bar, place);
            const info = this.describe(bar, place);
            if (line === null || !info || info.alter === alter) return false;
            const { start, staff } = this.notes(bar).find(n => isSame(n, place))!;
            // Later notes on the line follow, up to one with its own sign or one that already differed.
            const followers = this.notes(bar)
                .filter(n => n.part === place.part && n.staff === staff && n.start > start && this.lineAt(bar, n) === line)
                .sort((a, b) => a.start - b.start);
            const end = followers.findIndex(n => {
                const el = this.elementAt(bar, n)!;
                return !!child(el, 'accidental') || alterOf(el) !== info.alter;
            });
            for (const note of [place, ...followers.slice(0, end < 0 ? undefined : end)]) this.setPitchAt(bar, note, line, alter);
            return true;
        });
    }

    private elementAt(bar: number, place: Place): Element | null {
        const measure = this.bars[place.part]?.[bar];
        return (measure && readBar(measure).voices[place.voice]?.events[place.event]?.notes[place.note]) ?? null;
    }

    private lineAt(bar: number, place: Place): number | null {
        const note = this.elementAt(bar, place);
        return note && lineOf(note);
    }

    private fifths(part: number, bar: number): number {
        const key = this.stateIn(part, bar).get('key#');
        return (key && Number(textOf(key, 'fifths'))) || 0;
    }

    /** The sharp or flat that a note without its own sign would have here. */
    private alterInForce(bar: number, place: Place, line: number): number {
        const { start, staff } = this.notes(bar).find(n => isSame(n, place))!;
        let alter = keyAlter(line, this.fifths(place.part, bar));
        for (const { el, event } of notesInOrder(readBar(this.bars[place.part][bar]), staff)) {
            if (event.start >= start) break;
            if (lineOf(el) === line && !isTiedOver(el)) alter = alterOf(el);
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
            const measure = this.open(link.place.part, link.bar);
            const note = readBar(measure).voices[link.place.voice].events[link.place.event].notes[link.place.note];
            setPitch(note, line, alter);
            remove(note, 'accidental', 'stem');
            this.writeAccidentals(link.place.part, link.bar);
        }
    }

    /** Adds the printed sharps, flats and naturals that are needed, and drops wrong ones. */
    private writeAccidentals(part: number, bar: number) {
        const fifths = this.fifths(part, bar);
        const content = readBar(this.bars[part][bar]);
        for (let staff = 1; staff <= this.staves(part); staff++) {
            const inForce = new Map<number, number>();
            for (const { el } of notesInOrder(content, staff)) {
                const line = lineOf(el);
                if (line === null || isTiedOver(el)) continue;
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
        if (!note || !children(note, 'tie').some(t => t.getAttribute('type') === type)) return null;
        const other = this.neighbour(bar, place, type === 'start' ? 1 : -1);
        const line = lineOf(note);
        if (!other) return null;
        for (const [i, el] of other.event.notes.entries()) {
            const back = type === 'start' ? 'stop' : 'start';
            if (lineOf(el) === line && children(el, 'tie').some(t => t.getAttribute('type') === back)) return { bar: other.bar, place: { ...other.place, note: i } };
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
                    return true;
                }) ?? false
        );
    }

    /** Turns a chord or note into a rest of the same length, or a rest into a note. */
    toggleRest(bar: number, place: Place): Place | null {
        return this.step(() => {
            const note = this.elementAt(bar, place);
            if (!note) return null;
            if (isRest(note)) return this.makeNote(bar, place);
            const count = readBar(this.bars[place.part][bar]).voices[place.voice].events[place.event].notes.length;
            for (let i = 0; i < count; i++) this.untie(bar, { ...place, note: i });
            this.changeEvent(bar, place, event => {
                const [first] = event.notes;
                event.notes = [first];
                remove(first, 'chord', 'pitch', 'unpitched', 'accidental', 'stem', 'notehead', 'notations', 'lyric');
                insert(first, make(first, 'rest'));
            });
            this.writeAccidentals(place.part, bar);
            return { ...place, note: 0 };
        });
    }

    /** Only within step(). The new note has the pitch of the note before, or sits on the middle line. */
    private makeNote(bar: number, place: Place): Place | null {
        const { start, staff } = this.notes(bar).find(n => isSame(n, place))!;
        const before = this.notes(bar)
            .filter(n => n.part === place.part && n.staff === staff && n.midi !== null && n.start < start)
            .sort((a, b) => b.start - a.start)[0];
        const clef = clefIn(this.stateIn(place.part, bar), staff);
        const line = (before && this.lineAt(bar, before)) ?? bottomLine(clef) + 4;
        const alter = this.alterInForce(bar, place, line);
        this.changeEvent(bar, place, event => {
            setLength(event, readLength(event));
            setPitch(event.notes[0], line, alter);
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
            const chord = this.notes(bar).filter(n => n.part === place.part && n.voice === place.voice && n.event === place.event);
            const line = Math.max(...chord.map(n => this.lineAt(bar, n)!)) + 2;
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
                child(copy, 'rest')?.removeAttribute('measure');
                const added: Event = { ...event, notes: [copy] };
                if (!textOf(copy, 'type')) setLength(added, closestLength(event.length));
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
            if (!children(el, 'tie').some(t => t.getAttribute('type') === 'start')) continue;
            // The other end now comes one event later.
            const next = this.neighbour(bar, { ...at, event: at.event + 1 }, 1);
            const i = next?.event.notes.findIndex(n => lineOf(n) === lineOf(el)) ?? -1;
            if (next && i >= 0) this.dropTie(next.bar, { ...next.place, note: i }, 'stop');
            this.dropTie(bar, at, 'start');
        }
    }

    private chordAt(bar: number, place: Place) {
        const notes = readBar(this.bars[place.part][bar]).voices[place.voice].events[place.event].notes;
        return notes.map((el, note) => ({ el, at: { ...place, note } }));
    }

    /** Removes a note. If it stood alone, the notes after it move forwards. */
    deleteNote(bar: number, place: Place): Place | null {
        return this.step(() => {
            if (!this.elementAt(bar, place)) return null;
            this.untie(bar, place);
            const { staff } = this.notes(bar).find(n => isSame(n, place))!;
            const voices = this.changeEvent(bar, place, (event, voice, content) => {
                if (event.notes.length > 1) {
                    const [gone] = event.notes.splice(place.note, 1);
                    const first = event.notes[0];
                    remove(first, 'chord');
                    // Slurs and other signs belong to the chord, so they move to its next note.
                    const signs = child(gone, 'notations');
                    if (place.note === 0 && signs && !child(first, 'notations')) insert(first, signs);
                } else voice.events.splice(place.event, 1);
                const isEmpty = !voice.events.some(e => e.notes.length);
                if (isEmpty) content.voices.splice(place.voice, 1);
                return { left: isEmpty ? 0 : voice.events.length };
            });
            if (!voices) return null;
            this.fillEmptyStaves(this.bars[place.part][bar], place.part, bar);
            this.writeAccidentals(place.part, bar);
            // Select a note nearby.
            const rest = this.notes(bar).filter(n => n.part === place.part);
            const same = rest.filter(n => n.voice === place.voice && voices.left);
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
            if (children(note, 'tie').some(t => t.getAttribute('type') === 'start')) {
                const other = this.tiedTo(bar, place, 'start');
                if (other) this.dropTie(other.bar, other.place, 'stop');
                this.dropTie(bar, place, 'start');
                if (other) this.writeAccidentals(place.part, other.bar);
                return true;
            }
            const next = this.neighbour(bar, place, 1);
            const i = next?.event.notes.findIndex(n => lineOf(n) === lineOf(note)) ?? -1;
            if (!next || i < 0) return false;
            const to = { ...next.place, note: i };
            this.setPitchAt(next.bar, to, lineOf(note)!, alterOf(note));
            this.addTie(bar, place, 'start');
            this.addTie(next.bar, to, 'stop');
            remove(this.elementAt(next.bar, to)!, 'accidental');
            this.writeAccidentals(place.part, next.bar);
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
        const note = this.elementAt(bar, place)!;
        for (const tie of children(note, 'tie')) if (tie.getAttribute('type') === type) tie.remove();
        removeNotation(note, 'tied', type);
    }

    /** Removes the ties on both sides of a note, at both of their ends. */
    private untie(bar: number, place: Place) {
        for (const type of ['start', 'stop'] as const) {
            const other = this.tiedTo(bar, place, type);
            if (other) this.dropTie(other.bar, other.place, type === 'start' ? 'stop' : 'start');
            this.dropTie(bar, place, type);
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
                for (let b = bar; b < until; b++) {
                    const content = this.openForReading(part, b);
                    for (let staff = 1; staff <= this.staves(part); staff++) respell(content, staff, 0, Infinity, 0, was, fifths);
                }
                const key = make(measures[bar], 'key');
                key.append(make(key, 'fifths', String(fifths)));
                this.setSign(part, bar, 'key#', key);
                for (let b = bar; b < until; b++) this.writeAccidentals(part, b);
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
            const changed: number[] = [];
            for (let b = bar; b < measures.length; b++) {
                const next = clefTimes(measures[b], staff).find(at => b > bar || at > 0);
                const fifths = this.fifths(part, b);
                if (next !== 0) {
                    respell(this.openForReading(part, b), staff, 0, next ?? Infinity, shift, fifths, fifths);
                    changed.push(b);
                }
                if (next !== undefined) break;
            }
            this.setSign(part, bar, `clef#${staff}`, el);
            for (const b of changed) this.writeAccidentals(part, b);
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
                this.setSign(part, bar, 'time#', time);
                for (let b = bar; b < until; b++) {
                    this.rewrite(part, b, content => {
                        for (const voice of content.voices) {
                            // Rests that stand for a whole bar follow its length.
                            const [only] = voice.events;
                            if (voice.events.length !== 1 || !only.notes[0] || child(only.notes[0], 'rest')?.getAttribute('measure') !== 'yes') continue;
                            only.length = lengthOfTime(time);
                            put(only.notes[0], 'duration', String(only.length));
                        }
                    });
                }
            });
        });
    }

    private openForReading(part: number, bar: number): Bar {
        return readBar(this.open(part, bar));
    }

    /** Writes a clef, key or time signature at the start of a bar, unless it is already in force there. */
    private setSign(part: number, bar: number, key: string, sign: Element) {
        this.statesBefore = [];
        const measure = this.open(part, bar);
        const [name, number] = key.split('#');
        for (const attributes of attributesAtStart(measure)) {
            for (const el of children(attributes, name)) if ((el.getAttribute('number') ?? '') === number || (name === 'clef' && clefStaff(el) === clefStaff(sign))) el.remove();
            if (!attributes.children.length) attributes.remove();
        }
        const before = this.stateBefore(part, bar);
        const inForce = name === 'clef' ? clefIn(before, clefStaff(sign)) : before.get(key);
        if (bar > 0 && inForce && [...inForce.children].map(c => c.textContent).join() === [...sign.children].map(c => c.textContent).join()) return;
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
        this.statesBefore = [];
    }

    setRepeat(bar: number, side: 'start' | 'end', on: boolean) {
        this.step(() => {
            const location = side === 'start' ? 'left' : 'right';
            const direction = side === 'start' ? 'forward' : 'backward';
            this.bars.forEach((_, part) => {
                const measure = this.open(part, bar);
                for (const repeat of all(measure, 'repeat').filter(r => r.getAttribute('direction') === direction)) {
                    const line = repeat.parentElement!;
                    repeat.remove();
                    remove(line, 'bar-style');
                    if (!line.children.length) line.remove();
                }
                if (!on) return;
                let line = children(measure, 'barline').find(b => (b.getAttribute('location') ?? 'right') === location);
                if (!line) {
                    line = make(measure, 'barline');
                    line.setAttribute('location', location);
                    if (side === 'end') measure.append(line);
                    else measure.insertBefore(line, [...measure.children].find(c => c.tagName !== 'print') ?? null);
                }
                remove(line, 'bar-style');
                line.prepend(make(line, 'bar-style', side === 'start' ? 'heavy-light' : 'light-heavy'));
                const repeat = make(line, 'repeat');
                repeat.setAttribute('direction', direction);
                line.append(repeat);
            });
        });
    }

    /** Adds an empty bar after this one. */
    insertBar(bar: number) {
        this.step(() => {
            this.statesBefore = [];
            this.bars.forEach((measures, part) => {
                const measure = make(measures[bar], 'measure');
                measures.splice(bar + 1, 0, measure);
                this.statesBefore = [];
                this.fillEmptyStaves(measure, part, bar + 1);
            });
        });
    }

    /** False if this is the only bar. */
    deleteBar(bar: number): boolean {
        return this.step(() => {
            if (this.count < 2) return false;
            for (const note of this.notes(bar).filter(n => n.midi !== null)) this.untie(bar, note);
            const startedLine = this.startsNewLine(bar) && !this.startsNewLine(bar + 1);
            this.bars.forEach((measures, part) => {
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
            return true;
        });
    }
}

// ------------------------------------------------------------------- Helpers

const accidentalNames = ['flat-flat', 'flat', 'natural', 'sharp', 'double-sharp'];

export const isSame = (a: Place, b: Place) => a.part === b.part && a.voice === b.voice && a.event === b.event && a.note === b.note;

const firstStaff = (voice: Voice) => staffOf(voice.events.find(e => e.notes.length)?.notes[0] ?? voice.events[0].notes[0]);

/** Rewrites all durations with the same number of units per quarter note. */
function unifyUnits(measures: Element[]) {
    let divisions = 1;
    for (const el of measures.flatMap(m => [...m.getElementsByTagName('*')])) {
        if (el.tagName === 'divisions') {
            divisions = Number(el.textContent) || 1;
            el.textContent = String(QUARTER);
        } else if (el.tagName === 'duration' || el.tagName === 'offset') el.textContent = String(Math.round((Number(el.textContent) * QUARTER) / divisions));
    }
}

function lengthOfTime(time: Element): number {
    const types = children(time, 'beat-type').map(t => Number(t.textContent));
    // Beats can be written as a sum, such as 3+2.
    const beats = children(time, 'beats').map(b => (b.textContent ?? '').split('+').reduce((sum, n) => sum + Number(n), 0));
    return beats.reduce((sum, n, i) => sum + (n * QUARTER * 4) / (types[i] || 4), 0);
}

function attributesAtStart(measure: Element): Element[] {
    const found: Element[] = [];
    let now = 0;
    for (const el of measure.children) {
        if (el.tagName === 'attributes' && now === 0) found.push(el);
        const duration = Number(textOf(el, 'duration')) || 0;
        if (el.tagName === 'backup') now -= duration;
        else if (el.tagName === 'forward' || (el.tagName === 'note' && !child(el, 'chord'))) now += duration;
    }
    return found;
}

function stateAtStart(measure: Element): State {
    const state: State = new Map();
    const holder = make(measure, 'measure');
    holder.append(...attributesAtStart(measure).map(a => a.cloneNode(true)));
    updateState(state, holder);
    return state;
}

const clefStaff = (clef: Element) => Number(clef.getAttribute('number')) || 1;

function clefIn(state: State, staff: number): Element | undefined {
    return state.get(`clef#${staff}`) ?? (staff === 1 ? state.get('clef#') : undefined);
}

function clefName(clef: Element | undefined): Clef {
    if (!clef) return 'treble';
    const found = (['treble', 'bass'] as const).find(n => clefs[n][0] === textOf(clef, 'sign') && clefs[n][1] === (textOf(clef, 'line') || clefs[n][1]));
    return found && !Number(textOf(clef, 'clef-octave-change')) ? found : 'other';
}

/** The pitch of the lowest line, counted as in lineOf(). */
function bottomLine(clef: Element | undefined): number {
    const sign = clef ? textOf(clef, 'sign') : 'G';
    const line = clef && Number(textOf(clef, 'line'));
    const octaves = clef ? Number(textOf(clef, 'clef-octave-change')) || 0 : 0;
    if (sign === 'F') return 24 - ((line || 4) - 1) * 2 + octaves * 7;
    if (sign === 'C') return 28 - ((line || 3) - 1) * 2 + octaves * 7;
    return 32 - ((line || 2) - 1) * 2 + octaves * 7;
}

function clefTimes(measure: Element, staff: number): number[] {
    return readBar(measure)
        .extras.filter(e => e.node.nodeType === 1 && children(e.node as Element, 'clef').some(c => clefStaff(c) === staff))
        .map(e => e.at)
        .sort((a, b) => a - b);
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

const isTiedOver = (note: Element) => children(note, 'tie').some(t => t.getAttribute('type') === 'stop');

/** Moves the notes of a staff by some lines and into another key. Their own sharps, flats and naturals stay. */
function respell(bar: Bar, staff: number, from: number, to: number, shift: number, oldFifths: number, newFifths: number) {
    const before = new Map<number, number>();
    const after = new Map<number, number>();
    for (const { el, event } of notesInOrder(bar, staff)) {
        const line = lineOf(el)!;
        const alter = alterOf(el);
        const isInside = event.start >= from && event.start < to;
        const target = Math.max(0, Math.min(69, isInside ? line + shift : line));
        const hasOwnSign = !!child(el, 'accidental') || alter !== (before.get(line) ?? keyAlter(line, oldFifths));
        before.set(line, alter);
        const wanted = hasOwnSign ? alter : (after.get(target) ?? keyAlter(target, newFifths));
        after.set(target, wanted);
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

function removeTies(note: Element) {
    remove(note, 'tie');
    removeNotation(note, 'tied');
}

function photoPoint(note: Element): PhotoPoint | null {
    for (const node of note.childNodes) {
        const found = node.nodeType === 8 && /imgpos: (-?\d+), (-?\d+)(?: page: (\d+))?/.exec(node.nodeValue ?? '');
        if (found) return { x: Number(found[1]), y: Number(found[2]), page: Number(found[3] ?? 1) };
    }
    return null;
}

type Span = [from: number, to: number];

function merge(spans: Span[]) {
    const joined: Span[] = [];
    for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
        const last = joined.at(-1);
        // Triplets don't always divide evenly, so allow for rounding.
        if (last && from <= last[1] + 2) last[1] = Math.max(last[1], to);
        else joined.push([from, to]);
    }
    const total = joined.reduce((sum, [from, to]) => sum + to - from, 0);
    return { spans: joined, total, end: lengthOf(joined.map(([start, to]) => ({ start, length: to - start, notes: [], isGrace: false }))) };
}

/** Which parts of a bar are filled on this staff, counting notes that its voices play on the other staff. */
function cover(voices: Voice[], staff: number) {
    const spans: Span[] = [];
    for (const voice of voices) {
        const isMain = firstStaff(voice) === staff;
        for (const e of voice.events) if (e.length && e.notes.length && (isMain || staffOf(e.notes[0]) === staff)) spans.push([e.start, e.start + e.length]);
    }
    return merge(spans);
}

function inBeats(beats: number): string {
    const whole = Math.floor(beats + 0.01);
    const rest = ['', '¼', '½', '¾'][Math.round((beats - whole) * 4)];
    if (rest === undefined || Math.abs((beats - whole) * 4 - Math.round((beats - whole) * 4)) > 0.05) return beats.toFixed(1);
    return whole ? `${whole}${rest}` : rest || '0';
}
