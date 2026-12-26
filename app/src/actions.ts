import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { engine } from '../modules/quavy-engine';
import { ask, attempt, messageOf, tell } from './dialogs';
import { addScore, fileNameFor, type Piece, readScoreFile, removePiece } from './library';
import { stopReading } from './reader';
import { isPdf } from './pdf';
import { openFiles } from './received';
import { shareFile, storage } from './storage';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** For an address with the name of a collection. The router decodes it once too often, which would change a name with "%20" in it. */
export const nameParam = (name: string) => ({ name: encodeURIComponent(name) });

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
    await openFiles(
        picked.assets.filter(file => !pdfs.includes(file)),
        'Could not import',
        score => addScore(score)
    );
    // Encoded for the same reason as the name of a collection.
    if (pdfs.length === 1) return router.push({ pathname: '/scan', params: { pdf: encodeURIComponent(pdfs[0].uri) } });
    for (const { uri } of pdfs) storage.removePicked(uri);
    if (pdfs.length) await tell('Could not import', 'Please choose one PDF at a time.');
}

const reminderSeen = 'share-reminder-seen';

export async function sharePiece(piece: Piece): Promise<void> {
    if (!(await storage.read(reminderSeen))) {
        const agreed = await ask(
            'Before you share',
            'Much sheet music is protected by copyright. Please only share music that you are allowed to pass on.',
            'Continue'
        );
        if (!agreed) return;
        storage.write(reminderSeen, 'yes');
    }
    try {
        await shareFile(fileNameFor(piece.title), await readScoreFile(piece.id), 'application/vnd.recordare.musicxml');
    } catch (error) {
        await tell('Could not share', messageOf(error));
    }
}

export async function deletePiece({ id, title }: Piece): Promise<void> {
    if (!(await ask('Delete this piece?', `“${title}” will be removed from this phone.`, 'Delete', true))) return;
    if (attempt('Could not delete the piece', () => removePiece(id))) stopReading(id);
}
