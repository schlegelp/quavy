import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { engine } from '../modules/quavy-engine';
import { ask, attempt, messageOf, tell } from './dialogs';
import { addScore, fileNameFor, type Piece, readScoreFile, removePiece } from './library';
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

export async function deletePiece({ id, title }: Piece): Promise<void> {
    if (!(await ask('Delete this piece?', `“${title}” will be removed from this phone.`, 'Delete', { isDanger: true }))) return;
    if (attempt('Could not delete the piece', () => removePiece(id))) stopReading(id);
}
