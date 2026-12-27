/** Shows the part of a photo that belongs to a bar. */
import type { Correction, NoteInfo, PhotoPoint } from './correct';

interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface Region {
    page: number;
    /** The bar itself. */
    bar: Box;
    /** The whole line of music around it. */
    line: Box;
    /** Distance between the two hands, as a measure of size. */
    gap: number;
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
const box = (points: PhotoPoint[]): Box => ({
    left: Math.min(...points.map(p => p.x)),
    right: Math.max(...points.map(p => p.x)),
    top: Math.min(...points.map(p => p.y)),
    bottom: Math.max(...points.map(p => p.y))
});

/** Finds a bar on the photo, from the places of its notes and of those around it. */
export function findOnPhoto(score: Correction, bar: number): Region | null {
    const line = score.barsInLine(bar);
    const bars = line.map(b => score.notes(b));
    const lineNotes = bars.flat().filter(n => n.photo);
    if (!lineNotes.length) return null;
    const { page } = lineNotes[0].photo!;
    const pointsOf = (notes: NoteInfo[] = []) => notes.flatMap(n => (n.photo?.page === page ? [n.photo] : []));

    const heights = (isFirst: boolean) =>
        lineNotes.filter(n => (n.part === lineNotes[0].part && n.staff === 1) === isFirst).map(n => n.photo!.y);
    const [upper, lower] = [heights(true), heights(false)];
    const all = box(pointsOf(lineNotes));
    const gap = upper.length && lower.length ? Math.max(40, Math.abs(middle(lower) - middle(upper))) : Math.max(120, (all.right - all.left) / 12);

    const here = line.indexOf(bar);
    const own = pointsOf(bars[here]);
    const before = pointsOf(bars.slice(0, here).flat());
    const after = pointsOf(bars.slice(here + 1).flat());
    const start = own.length ? box(own).left : before.length ? box(before).right : all.left;
    const stop = own.length ? box(own).right : after.length ? box(after).left : all.right;
    // The bar line is somewhere between the last note before it and the first note after it.
    const left = before.length ? (box(before).right + start) / 2 : start - gap * 0.6;
    const right = after.length ? (stop * 2 + box(after).left * 3) / 5 : stop + gap * 0.5;
    // Pages curl, so take the height from the notes nearby.
    const nearby = [...own, ...pointsOf(bars[here - 1]), ...pointsOf(bars[here + 1])];
    const near = nearby.length ? box(nearby) : all;
    const pad = gap * 0.45;
    return {
        page,
        gap,
        bar: { left, right: Math.max(right, left + gap * 0.5), top: near.top - pad, bottom: near.bottom + pad },
        line: { left: all.left - gap * 0.6, right: all.right + gap * 0.5, top: all.top - pad, bottom: all.bottom + pad }
    };
}

export interface Picture {
    image: HTMLImageElement;
    /** Quarter turns clockwise that make it upright. */
    turns: number;
}

export class PhotoView {
    /** From places on the upright photo to places on the canvas. */
    private scale = 1;
    private x = 0;
    private y = 0;

    constructor(private readonly canvas: HTMLCanvasElement) {}

    /** Marks a note and those that are uncertain, or a column with more room on one side, where the names of chords or the words are. */
    draw({ image, turns }: Picture, region: Region, isWide: boolean, marked: PhotoPoint | null, uncertain: PhotoPoint[], column?: { x: number | null; side: 'above' | 'below' }) {
        const { canvas } = this;
        const ratio = window.devicePixelRatio || 1;
        const [width, height] = [canvas.clientWidth, canvas.clientHeight];
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        const context = canvas.getContext('2d')!;
        if (!width) return;
        const own = isWide ? region.line : region.bar;
        const more = region.gap * 0.35;
        const view = { ...own, top: own.top - (column?.side === 'above' ? more : 0), bottom: own.bottom + (column?.side === 'below' ? more : 0) };
        this.scale = Math.min(width / (view.right - view.left), height / (view.bottom - view.top));
        this.x = width / 2 - ((view.left + view.right) / 2) * this.scale;
        this.y = height / 2 - ((view.top + view.bottom) / 2) * this.scale;

        context.setTransform(ratio * this.scale, 0, 0, ratio * this.scale, ratio * this.x, ratio * this.y);
        const { naturalWidth: w, naturalHeight: h } = image;
        context.save();
        if (turns === 1) context.translate(h, 0);
        else if (turns === 2) context.translate(w, h);
        else if (turns === 3) context.translate(0, w);
        context.rotate((turns * Math.PI) / 2);
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0);
        context.restore();

        // Fade the neighbouring bars.
        const { left, right } = region.bar;
        const far = 1e5;
        context.fillStyle = 'rgba(28, 28, 30, .45)';
        context.fillRect(left - far, -far, far, 2 * far);
        context.fillRect(right, -far, far, 2 * far);
        context.strokeStyle = '#d9480f';
        context.lineWidth = 2.5 / this.scale;
        if (column && column.x !== null) {
            context.setLineDash([6 / this.scale, 5 / this.scale]);
            context.beginPath();
            context.moveTo(column.x, view.top);
            context.lineTo(column.x, view.bottom);
            context.stroke();
            context.setLineDash([]);
        }
        const circle = ({ x, y, page }: PhotoPoint, size: number) => {
            if (page !== region.page) return;
            context.beginPath();
            context.arc(x, y, size * Math.max(region.gap * 0.11, 10 / this.scale), 0, 7);
            context.stroke();
        };
        if (marked) circle(marked, 1);
        context.setLineDash([5 / this.scale, 4 / this.scale]);
        for (const point of uncertain) circle(point, 1.4);
    }

    /** Turns a place on the canvas into a place on the photo. */
    toPhoto(x: number, y: number) {
        return { x: (x - this.x) / this.scale, y: (y - this.y) / this.scale };
    }
}
