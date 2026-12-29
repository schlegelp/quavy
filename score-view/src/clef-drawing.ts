/**
 * Draws clefs that change within a bar, which alphaTab can't do by itself.
 * See drawing.ts for how it gets there.
 */
import * as alphaTab from '@coderline/alphatab';
import type { ClefChange, DrawnClef } from './clefs';
import type { Beams, Canvas, Renderer } from './drawing';
import { sentChanges } from './send-changes';

type Beat = alphaTab.model.Beat;

/** By alphaTab's number of the clef: where its line is, counted in half spaces from the top line, and its signs in the music font from "15ma" to "15mb". */
const clefs = [
    { line: 4, steps: 38, signs: [0xe069, 0xe069, 0xe069, 0xe069, 0xe069] },
    { line: 4, steps: 32, signs: [0xe05c, 0xe05c, 0xe05c, 0xe05d, 0xe05c] },
    { line: 2, steps: 30, signs: [0xe05c, 0xe05c, 0xe05c, 0xe05d, 0xe05c] },
    { line: 2, steps: 26, signs: [0xe066, 0xe065, 0xe062, 0xe064, 0xe063] },
    { line: 6, steps: 38, signs: [0xe054, 0xe053, 0xe050, 0xe052, 0xe051] }
];
/** A clef within a bar is printed smaller than one at the start. */
const SIZE = 0.75;
/** The middle line, counted in the same way. */
const MIDDLE = 4;

/** Where a clef puts a note, compared with another clef. Positive is lower on the staff. alphaTab numbers the octaves from "15ma" (0) to "15mb" (4). */
const stepsBetween = (from: DrawnClef, to: DrawnClef) => clefs[to.clef].steps - clefs[from.clef].steps - 7 * (to.clefOttava - from.clefOttava);

class SmallClef {
    x = 0;
    y = 0;
    width = 0;
    height = 0;
    renderer!: Renderer;
    private readonly sign: number;
    constructor(private readonly change: DrawnClef) {
        this.sign = clefs[change.clef].signs[change.clefOttava];
    }
    doLayout() {
        this.y = this.renderer.getScoreY(clefs[this.change.clef].line);
        this.width = (this.renderer.smuflMetrics.glyphWidths.get(this.sign) ?? 0) * SIZE;
        this.height = this.getBoundingBoxBottom() - this.getBoundingBoxTop();
    }
    getBoundingBoxTop = () => this.y - (this.renderer.smuflMetrics.glyphTop.get(this.sign) ?? 0) * SIZE;
    getBoundingBoxBottom = () => this.y - (this.renderer.smuflMetrics.glyphBottom.get(this.sign) ?? 0) * SIZE;
    getBoundingBoxLeft = () => this.x;
    getBoundingBoxRight = () => this.x + this.width;
    populateSkyline() {}
    registerHeaderRod() {}
    applyHeaderRod() {}
    paint(x: number, y: number, canvas: Canvas) {
        const { color } = canvas;
        canvas.color = this.renderer.resources.mainGlyphColor;
        canvas.fillMusicFontSymbol(x + this.x, y + this.y, SIZE, this.sign, false);
        canvas.color = color;
    }
}

/** Times are rounded, for example in triplets. */
const NEAR = 10;

/** Grace notes come after the clef that their main note has. */
function startOf(beat: Beat): number {
    let main: Beat | null = beat;
    while (main && main.graceType !== alphaTab.model.GraceType.None) main = main.nextBeat?.voice === beat.voice ? main.nextBeat : null;
    return (main ?? beat).displayStart;
}

/** The first beat after a change. If several voices have one at the same time, only one of them gets the clef. */
export function beatAfter(bar: alphaTab.model.Bar, at: number): Beat | undefined {
    const first = bar.voices.flatMap(v => v.beats.filter(b => !b.isEmpty && startOf(b) + NEAR >= at).slice(0, 1));
    return first.sort((a, b) => startOf(a) - startOf(b))[0];
}

const known = new WeakMap<alphaTab.model.Score, ClefChange[]>();
function changesIn(bar: alphaTab.model.Bar): ClefChange[] {
    const { track } = bar.staff;
    const all = known.get(track.score) ?? sentChanges(track.score);
    known.set(track.score, all);
    return all.filter(c => c.bar === bar.index && c.staff === bar.staff.index && c.track === track.index);
}

/** Without anything else, so that it stays the same when the bar changes. */
const clefOf = ({ clef, clefOttava }: DrawnClef): DrawnClef => ({ clef, clefOttava });

/** alphaTab only looks at the clef of a bar. This lets it see another one for a moment. */
function withClef<T>(bar: alphaTab.model.Bar, clef: DrawnClef, action: () => T): T {
    const own = clefOf(bar);
    Object.assign(bar, clefOf(clef));
    try {
        return action();
    } finally {
        Object.assign(bar, own);
    }
}

/** A bar begins with a clef if it differs from the last one in the bar before, not from its first one. */
export function compareWithLastClef(renderer: Renderer) {
    const before = renderer.bar.previousBar;
    // A clef without notes after it is not drawn in its bar.
    const last = before && changesIn(before).findLast(c => beatAfter(before, c.at));
    if (!last) return;
    const { createLinePreBeatGlyphs, buildLineHeaderKey } = renderer;
    renderer.createLinePreBeatGlyphs = () => withClef(before, last, () => createLinePreBeatGlyphs.call(renderer));
    renderer.buildLineHeaderKey = key => withClef(before, last, () => buildLineHeaderKey.call(renderer, key));
}

/** alphaTab makes room for the notes with the highest and lowest pitch. With two clefs, others can stand higher or lower on the staff. */
function chooseByPlace(beams: Beams, placeOf: (note: alphaTab.model.Note) => number) {
    const notes = beams.beats.flatMap(b => b.notes).sort((a, b) => placeOf(a) - placeOf(b));
    if (notes.length) [beams.highestNoteInHelper, beams.lowestNoteInHelper] = [notes[0], notes.at(-1)!];
}

export function drawChanges(renderer: Renderer) {
    const { bar, accidentalHelper: helper } = renderer;
    const changes = changesIn(bar);
    if (!changes.length) return;
    const atStart = clefOf(bar);
    const clefAt = (beat: Beat): DrawnClef => changes.findLast(c => startOf(beat) + NEAR >= c.at) ?? atStart;
    const lower = (beat: Beat) => (beat.notes.length ? stepsBetween(atStart, clefAt(beat)) : 0);

    // alphaTab goes on choosing sharps and flats as if there was one clef, which is right: they count for a pitch until the end of the bar.
    const { getNoteSteps, getMinSteps, getMaxSteps } = helper;
    helper.getNoteSteps = note => getNoteSteps.call(helper, note) + lower(note.beat);
    helper.getMinSteps = beat => getMinSteps.call(helper, beat) + lower(beat);
    helper.getMaxSteps = beat => getMaxSteps.call(helper, beat) + lower(beat);

    const { completeBeamingHelper, addBeatGlyph } = renderer;
    // The direction of the stems depends on the clef of the bar.
    renderer.completeBeamingHelper = beams => {
        const own = beams.beats.length ? clefAt(beams.beats[0]) : atStart;
        const isMixed = beams.beats.some(beat => clefAt(beat) !== own);
        // Close enough for comparing: seven steps are twelve semitones.
        const place = (note: alphaTab.model.Note) => clefs[atStart.clef].steps + 7 + lower(note.beat) - (note.displayValue * 7) / 12;
        if (isMixed) chooseByPlace(beams, place);
        withClef(bar, own, () => completeBeamingHelper.call(renderer, beams));
        const { highestNoteInHelper: highest, lowestNoteInHelper: lowest } = beams;
        // alphaTab chose the direction as if all these notes had the first clef.
        if (!isMixed || !highest || !lowest || bar.isMultiVoice || beams.preferredBeamDirection !== null || highest.beat.graceType !== alphaTab.model.GraceType.None) return;
        const isUp = (place(highest) + place(lowest)) / 2 > MIDDLE;
        beams.beamDirection = isUp !== beams.invertBeamDirection ? 0 : 1;
    };

    const drawn = new Map(changes.map(c => [beatAfter(bar, c.at), c]));
    renderer.addBeatGlyph = glyph => {
        const change = drawn.get(glyph.beat);
        if (change) {
            const { preNotes } = glyph;
            const { beginPlacement } = preNotes;
            preNotes.beginPlacement = () => {
                beginPlacement.call(preNotes);
                const space = renderer.smuflMetrics.oneStaffSpace;
                preNotes.placeSpacing(space * 0.5);
                preNotes.placeNormal(new SmallClef(change));
                preNotes.placeSpacing(space * 0.7);
            };
        }
        addBeatGlyph.call(renderer, glyph);
    };
}
