/** Showing the photos of a scan the right way up. */

/** Quarter turns clockwise that make a photo upright. For scans from before this was stored: phones lying flat over a page save photos sideways. */
export const turnsOf = (stored: number | undefined, width: number, height: number) => stored ?? (width > height ? 3 : 0);

/** Where to draw a photo so that it is upright, starts at the top left and is "wide" wide. It is turned around its centre. */
export function placeUpright(photo: { width: number; height: number }, turns: number, wide: number) {
    const isTurned = turns % 2 === 1;
    const tall = (wide * (isTurned ? photo.width : photo.height)) / (isTurned ? photo.height : photo.width);
    const [width, height] = isTurned ? [tall, wide] : [wide, tall];
    return { tall, width, height, left: (wide - width) / 2, top: (tall - height) / 2 };
}
