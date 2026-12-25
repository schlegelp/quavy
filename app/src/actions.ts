import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { ask, messageOf, tell } from './dialogs';
import { addPiece, fileNameFor, type Piece, readScoreFile } from './library';
import { readPicked, shareFile, storage } from './storage';

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** For an address with the name of a collection. The router decodes it once too often, which would change a name with "%20" in it. */
export const nameParam = (name: string) => ({ name: encodeURIComponent(name) });

/** Lets the user choose files and adds them. */
export async function importFiles(): Promise<void> {
    // Phones don't know the MusicXML file types reliably, so allow any file and check it.
    const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        // On Android, read the chosen file directly. The copy would land in a
        // folder that Expo Go shares between projects and does not let us read.
        copyToCacheDirectory: Platform.OS !== 'android'
    });
    if (picked.canceled) return;
    const problems: string[] = [];
    for (const { uri, name } of picked.assets) {
        try {
            addPiece(await readPicked(uri), name);
        } catch (error) {
            problems.push(`${name}: ${messageOf(error)}`);
        }
    }
    if (problems.length) await tell('Could not import', problems.join('\n\n'));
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
