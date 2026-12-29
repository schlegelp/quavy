/**
 * Moves rests away from the notes of other voices, as in printed music: those
 * of the upper voice go up, the others down. alphaTab leaves the rests of the
 * upper voice where they are, and moves those of the lower one up.
 */
import type { Renderer } from './drawing';

interface Room {
    top: number;
    bottom: number;
}

/** How far each rest reaches up and down from its middle, in half spaces between lines, by its length. */
const reach: Record<number, [number, number]> = { 1: [0, 1], 2: [1, 0], 4: [3, 3], 8: [2, 2], 16: [2, 4], 32: [4, 4], 64: [4, 6] };

const roomOf = (duration: number, y: number, step: number): Room => {
    const [up, down] = reach[duration] ?? [2, 2];
    return { top: y - up * step, bottom: y + down * step };
};

/** The least distance between a rest and a note, in half spaces. */
const GAP = 0.5;

/** How far to move a rest that covers notes, in whole spaces. Zero if there is room. */
export function restOffset(duration: number, isUpper: boolean, y: number, step: number, notes: Room[]): number {
    const { top, bottom } = roomOf(duration, y, step);
    if (!notes.some(n => n.top < bottom && n.bottom > top)) return 0;
    const [space, gap] = [2 * step, GAP * step];
    return isUpper
        ? -Math.ceil((bottom + gap - Math.min(...notes.map(n => n.top))) / space) * space
        : Math.ceil((Math.max(...notes.map(n => n.bottom)) + gap - top) / space) * space;
}

export function moveRests(renderer: Renderer) {
    const { bar, collisionHelper: helper, emitBeatSkyline } = renderer;
    if (!bar.isMultiVoice) return;
    const notes = new Map<number, Room[]>();
    /** The rests of the upper voice. */
    const upper = new Map<number, Room & { duration: number }>();
    const moved = new Map<number, Room>();
    const { reserveBeatSlot } = helper;
    helper.reserveBeatSlot = (beat, top, bottom) => {
        if (!beat.isRest) notes.set(beat.displayStart, [...(notes.get(beat.displayStart) ?? []), { top, bottom }]);
        reserveBeatSlot.call(helper, beat, top, bottom);
    };
    // Instead of alphaTab's own rules. It begins with the upper voice.
    helper.applyRestCollisionOffset = (beat, y, step) => {
        // Hidden rests, which only carry the names of chords, need no room.
        if (beat.style) return 0;
        const isUpper = beat.voice.index === 0;
        const others = [...(notes.get(beat.displayStart) ?? [])];
        const above = upper.get(beat.displayStart);
        // Two equal rests are drawn as one.
        if (!isUpper && above && above.duration !== beat.playbackDuration) others.push(above);
        const offset = restOffset(beat.duration, isUpper, y, step, others);
        const room = roomOf(beat.duration, y + offset, step);
        if (isUpper) upper.set(beat.displayStart, { ...room, duration: beat.playbackDuration });
        if (offset) {
            moved.set(beat.id, room);
            reserveBeatSlot.call(helper, beat, room.top, room.bottom);
        }
        return offset;
    };
    // Names of chords and other things outside the staff stay clear of it.
    renderer.emitBeatSkyline = container => {
        emitBeatSkyline.call(renderer, container);
        const room = container.beat && moved.get(container.beat.id);
        if (!room) return;
        const left = renderer.voiceContainer.x + container.x;
        renderer.insertSkylineTop(left, left + container.width, -room.top);
        renderer.insertSkylineBottom(left, left + container.width, room.bottom - renderer.height);
    };
}
