/**
 * Improves how alphaTab draws a score: clefs within a bar, and rests that
 * would cover notes. The build puts this behind alphaTab's own script, because
 * that script also runs in the thread that draws the score.
 */
import * as alphaTab from '@coderline/alphatab';
import { compareWithLastClef, drawChanges } from './clef-drawing';
import { moveRests } from './rest-drawing';

type Beat = alphaTab.model.Beat;
type Note = alphaTab.model.Note;

/** The parts of alphaTab's drawing code that are used here. They are not in its documentation, so check them after an update. */
export interface Renderer {
    bar: alphaTab.model.Bar;
    smuflMetrics: { oneStaffSpace: number; glyphWidths: Map<number, number>; glyphTop: Map<number, number>; glyphBottom: Map<number, number> };
    resources: alphaTab.RenderingResources;
    accidentalHelper: { getNoteSteps(note: Note): number; getMinSteps(beat: Beat): number; getMaxSteps(beat: Beat): number };
    collisionHelper: {
        /** Tells how much room a chord or rest needs, for bars with several voices. */
        reserveBeatSlot(beat: Beat, top: number, bottom: number): void;
        /** How far to move a rest, given its middle and the height of half a space between lines. */
        applyRestCollisionOffset(beat: Beat, y: number, step: number): number;
    };
    height: number;
    voiceContainer: { x: number };
    /** Is called for every beat once its place is known, to say how far it reaches above and below the staff. */
    emitBeatSkyline(container: { beat?: Beat; x: number; width: number }): void;
    insertSkylineTop(left: number, right: number, height: number): void;
    insertSkylineBottom(left: number, right: number, height: number): void;
    getScoreY(steps: number): number;
    addBeatGlyph(glyph: { beat: Beat; preNotes: PreNotes }): void;
    completeBeamingHelper(beams: Beams): void;
    createLinePreBeatGlyphs(): void;
    /** Bars with the same key share the layout of what stands before their notes. */
    buildLineHeaderKey(key: unknown): void;
}
/** Notes that are joined by beams, or a single one. */
export interface Beams {
    beats: Beat[];
    highestNoteInHelper: Note | null;
    lowestNoteInHelper: Note | null;
    preferredBeamDirection: unknown;
    invertBeamDirection: boolean;
    /** 0 is up and 1 is down. */
    beamDirection: number;
}
interface PreNotes {
    beginPlacement(): void;
    placeNormal(glyph: object): void;
    placeSpacing(width: number): void;
}
export interface Canvas {
    color: unknown;
    fillMusicFontSymbol(x: number, y: number, scale: number, symbol: number, center: boolean): void;
}
interface Factory {
    staffId: string;
    create(renderer: unknown, bar: alphaTab.model.Bar): Renderer;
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
        moveRests(renderer);
        return renderer;
    };
}
