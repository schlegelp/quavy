/**
 * Draws clefs that change within a bar, which alphaTab can't do by itself.
 * The build puts this behind alphaTab's own script, because that script also
 * runs in the thread that draws the score.
 */
import * as alphaTab from '@coderline/alphatab';
import type { ClefChange, DrawnClef } from './clefs';

type Beat = alphaTab.model.Beat;
type Note = alphaTab.model.Note;

/** The parts of alphaTab's drawing code that are used here. They are not in its documentation, so check them after an update. */
interface Renderer {
    bar: alphaTab.model.Bar;
    smuflMetrics: { oneStaffSpace: number; glyphWidths: Map<number, number>; glyphTop: Map<number, number>; glyphBottom: Map<number, number> };
    resources: alphaTab.RenderingResources;
    accidentalHelper: { getNoteSteps(note: Note): number; getMinSteps(beat: Beat): number; getMaxSteps(beat: Beat): number };
    getScoreY(steps: number): number;
    addBeatGlyph(glyph: { beat: Beat; preNotes: PreNotes }): void;
    completeBeamingHelper(helper: { beats: Beat[] }): void;
    createLinePreBeatGlyphs(): void;
    /** Bars with the same key share the layout of what stands before their notes. */
    buildLineHeaderKey(key: unknown): void;
}
interface PreNotes {
    beginPlacement(): void;
    placeNormal(glyph: SmallClef): void;
    placeSpacing(width: number): void;
}
interface Canvas {
    color: unknown;
    fillMusicFontSymbol(x: number, y: number, scale: number, symbol: number, center: boolean): void;
}
interface Factory {
    staffId: string;
    create(renderer: unknown, bar: alphaTab.model.Bar): Renderer;
}

/** By alphaTab's number of the clef: where its line is, counted in half spaces from the top line, and its signs in the music font from "15ma" to "15mb". */
const clefs = [
    { line: 4, steps: 38, signs: [0xe069, 0xe069, 0xe069, 0xe069, 0xe069] },
    { line: 4, steps: 32, signs: [0xe05c, 0xe05c, 0xe05c, 0xe05d, 0xe05c] },
    { line: 2, steps: 30, signs: [0xe05c, 0xe05c, 0xe05c, 0xe05d, 0xe05c] },
    { line: 2, steps: 26, signs: [0xe066, 0xe065, 0xe062, 0xe064, 0xe063] },
    { line: 6, steps: 38, signs: [0xe054, 0xe053, 0xe050, 0xe052, 0xe051] }
];
/** How many octaves higher than they sound the notes are written, by alphaTab's number. */
const octaves = [-2, -1, 0, 1, 2];
/** A clef within a bar is printed smaller than one at the start. */
const SIZE = 0.75;

/** Where a clef puts a note, compared with another clef. Positive is lower on the staff. */
const stepsBetween = (from: DrawnClef, to: DrawnClef) => clefs[to.clef].steps - clefs[from.clef].steps - 7 * (octaves[to.ottava] - octaves[from.ottava]);

class SmallClef {
    x = 0;
    y = 0;
    width = 0;
    height = 0;
    renderer!: Renderer;
    private readonly sign: number;
    constructor(private readonly change: DrawnClef) {
        this.sign = clefs[change.clef].signs[change.ottava];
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
    let all = known.get(track.score);
    if (!all) {
        const { notices } = track.score;
        known.set(track.score, (all = notices.startsWith('[{"track"') ? (JSON.parse(notices) as ClefChange[]) : []));
    }
    return all.filter(c => c.bar === bar.index && c.staff === bar.staff.index && c.track === track.index);
}

const clefOf = (bar: alphaTab.model.Bar): DrawnClef => ({ clef: bar.clef, ottava: bar.clefOttava });

/** alphaTab only looks at the clef of a bar. This lets it see another one for a moment. */
function withClef<T>(bar: alphaTab.model.Bar, { clef, ottava }: DrawnClef, action: () => T): T {
    const own = clefOf(bar);
    Object.assign(bar, { clef, clefOttava: ottava });
    try {
        return action();
    } finally {
        Object.assign(bar, { clef: own.clef, clefOttava: own.ottava });
    }
}

/** A bar begins with a clef if it differs from the last one in the bar before, not from its first one. */
function compareWithLastClef(renderer: Renderer) {
    const before = renderer.bar.previousBar;
    // A clef without notes after it is not drawn in its bar.
    const last = before && changesIn(before).findLast(c => beatAfter(before, c.at));
    if (!last) return;
    const { createLinePreBeatGlyphs, buildLineHeaderKey } = renderer;
    renderer.createLinePreBeatGlyphs = () => withClef(before, last, () => createLinePreBeatGlyphs.call(renderer));
    renderer.buildLineHeaderKey = key => withClef(before, last, () => buildLineHeaderKey.call(renderer, key));
}

function drawChanges(renderer: Renderer) {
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
    renderer.completeBeamingHelper = beams => withClef(bar, beams.beats.length ? clefAt(beams.beats[0]) : atStart, () => completeBeamingHelper.call(renderer, beams));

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

/** alphaTab's script also runs in the thread that makes the sound, where nothing is drawn. */
const factories = (alphaTab?.Environment as unknown as { defaultRenderers?: Factory[] } | undefined)?.defaultRenderers;
const factory = factories?.find(f => f.staffId === 'score');
if (factory) {
    const { create } = factory;
    factory.create = (...given) => {
        const renderer = create.apply(factory, given);
        compareWithLastClef(renderer);
        drawChanges(renderer);
        return renderer;
    };
}
