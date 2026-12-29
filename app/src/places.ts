/** Something in a list. Rows of the same kind are usually equally high. */
interface PlacedRow {
    key: string;
    kind: string;
}

/** Until a row of the same kind was on the screen. */
const USUAL_HEIGHT = 68;

/** Knows where the rows of a list are. A list only draws the rows near the screen, so the heights of the others are guessed. */
export function createPlaces<Row extends PlacedRow>() {
    const heights = new Map<string, number>();
    /** A guess stays as it is. With each change, everything below the rows that were never seen would move. */
    const guesses = new Map<string, number>();
    /** On a screen with another width, titles have another number of lines. */
    let measuredWidth = 0;
    let rows: readonly Row[] = [];
    let start = 0;
    /** Where each row starts, and the end of the last one. Null if something has changed. */
    let tops: number[] | null = null;

    const guess = (kind: string) => {
        const seen = rows.filter(row => row.kind === kind).flatMap(row => heights.get(row.key) ?? []);
        if (!seen.length) return USUAL_HEIGHT;
        const middle = seen.sort((a, b) => a - b)[seen.length >> 1];
        guesses.set(kind, middle);
        return middle;
    };
    const all = () => {
        if (!tops) {
            tops = [start];
            // Guessing goes through all rows, so once for each kind has to do.
            const usual = new Map(guesses);
            for (const { key, kind } of rows) {
                let height = heights.get(key) ?? usual.get(kind);
                if (height === undefined) usual.set(kind, (height = guess(kind)));
                tops.push(tops.at(-1)! + height);
            }
        }
        return tops;
    };
    return {
        /** Takes the rows, and how much is above the first one. */
        set(nextRows: readonly Row[], nextStart: number) {
            rows = nextRows;
            start = nextStart;
            tops = null;
        },
        measured(key: string, { width, height }: { width: number; height: number }) {
            if (width !== measuredWidth) {
                heights.clear();
                guesses.clear();
                measuredWidth = width;
            }
            if (heights.get(key) === height) return;
            heights.set(key, height);
            tops = null;
        },
        /** In the form that FlatList wants. */
        layoutOf(index: number) {
            const offset = all()[index];
            return { index, offset, length: all()[index + 1] - offset };
        },
        /** The row at this height of the whole list, or the nearest one. */
        rowAt(y: number): Row | undefined {
            return rows.find((_, i) => all()[i + 1] > y) ?? rows.at(-1);
        }
    };
}
