import { MOST_PAGES, pagesIn } from './pdf';
import { TextDialog } from './TextDialog';

interface Props {
    /** How many pages the PDF has. */
    count: number;
    onDone(pages: number[]): void;
    onCancel(): void;
}

/** Asks which pages of a PDF to add. */
export function PagesDialog({ count, onDone, onCancel }: Props) {
    return (
        <TextDialog
            title="Which pages?"
            label="Pages"
            hint={`This PDF has ${count} pages. Choose those of one piece, at most ${MOST_PAGES}. The first page of the file is number 1.`}
            placeholder="For example: 12-14"
            // Only iPhones have this one. Number pads lack a hyphen or a comma.
            keyboardType="numbers-and-punctuation"
            action="Add"
            isRight={text => !!pagesIn(text, count)}
            onDone={text => onDone(pagesIn(text, count)!)}
            onCancel={onCancel}
        />
    );
}
