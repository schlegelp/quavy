import { hasStrumming, uncertainNotes } from '@quavy/score-view/musicxml';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { engine } from '../modules/quavy-engine';
import { ask, attempt, messageOf, tell } from './dialogs';
import { addScore, fileNameFor, keep, type Piece, readScore, readScoreFile, removePiece } from './library';
import { isPdf } from './pdf';
import { stopReading } from './reader';
import { openFiles } from './received';
import { remind } from './reminders';
import { shareFile, storage } from './storage';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** The router decodes what an address contains once too often, which would change a text with "%20" in it. */
const forRouter = (text: string) => encodeURIComponent(text);

/** For an address with the name of a collection. */
export const nameParam = (name: string) => ({ name: forRouter(name) });

/** Lets the user choose files and adds them. A PDF opens the screen for scanning, because its music has to be read first. */
export async function importFiles(): Promise<void> {
    // Phones don't know the MusicXML file types reliably, so allow any file and check it.
    const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        // No second copy. iPhones have already made one, which openFiles deletes. On Android the chosen file can
        // be read directly, but a copy would land in a folder that Expo Go does not let us read.
        copyToCacheDirectory: false
    });
    if (picked.canceled) return;
    const pdfs = engine ? picked.assets.filter(isPdf) : [];
    // At once: while the other files are being read, the user may open another screen.
    if (pdfs.length === 1) await startScan(pdfs[0].uri);
    await openFiles(
        picked.assets.filter(file => !pdfs.includes(file)),
        'Could not import',
        score => addScore(score)
    );
    if (pdfs.length < 2) return;
    for (const { uri } of pdfs) storage.removePicked(uri);
    await tell('Could not import', 'Please choose one PDF at a time.');
}

/** Opens the screen for scanning a new piece, from a PDF if the user has chosen one. */
export async function startScan(pdf?: string): Promise<void> {
    if (await remind('scan')) router.push(pdf ? { pathname: '/scan', params: { pdf: forRouter(pdf) } } : '/scan');
    else if (pdf) storage.removePicked(pdf);
}

export async function sharePiece(piece: Piece): Promise<void> {
    if (!(await remind('share'))) return;
    try {
        await shareFile(fileNameFor(piece.title), await readScoreFile(piece.id), 'application/vnd.recordare.musicxml');
    } catch (error) {
        await tell('Could not share', messageOf(error));
    }
}

/** Opens the print window, but offers a look at uncertain notes first. */
export async function printPiece({ id }: Piece): Promise<void> {
    // Also if it is being scanned again at the moment.
    keep(id);
    try {
        const xml = await readScore(id);
        // Chords to strum are written again with each change, so corrections would not stay.
        const { count, bar } = hasStrumming(xml) ? { count: 0, bar: 0 } : uncertainNotes(xml);
        const notes = count === 1 ? 'one note' : `${count} notes`;
        if (!count || (await ask('Print with uncertain notes?', `Quavy was not sure about ${notes} when it read this piece.`, 'Print', { cancel: 'Check first' }))) router.push({ pathname: '/print/[id]', params: { id } });
        else router.push({ pathname: '/correct/[id]', params: { id, bar: String(bar) } });
    } catch (error) {
        await tell('Could not print', messageOf(error));
    }
}

export async function deletePiece({ id, title }: Piece): Promise<void> {
    if (!(await ask('Delete this piece?', `“${title}” will be removed from this phone.`, 'Delete', { isDanger: true }))) return;
    if (attempt('Could not delete the piece', () => removePiece(id))) stopReading(id);
}
