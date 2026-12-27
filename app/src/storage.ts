/** The app's own files. Paths are relative to its private folder. */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { androidEngine } from '../modules/quavy-engine';

const at = (path: string) => new File(Paths.document, ...path.split('/'));

export const storage = {
    /** Names of the folders inside a folder. */
    folders(path: string): string[] {
        const folder = new Directory(Paths.document, path);
        return folder.exists ? folder.list().flatMap(entry => (entry instanceof Directory ? [entry.name] : [])) : [];
    },
    /** The address of a file, for the engine and for showing pictures. */
    uri: (path: string): string => at(path).uri,
    /** Returns null when there is no such file. */
    async read(path: string): Promise<Uint8Array | null> {
        const file = at(path);
        return file.exists ? file.bytes() : null;
    },
    /** For small files that are needed before anything can be drawn. */
    readTextNow(path: string): string | null {
        const file = at(path);
        return file.exists ? file.textSync() : null;
    },
    async readBase64(path: string): Promise<string | null> {
        const file = at(path);
        return file.exists ? file.base64() : null;
    },
    write(path: string, data: string | Uint8Array): void {
        const file = at(path);
        file.parentDirectory.create({ intermediates: true, idempotent: true });
        // Write a new file first. If the phone is full, the old one stays as it is.
        const fresh = at(`${path}.new`);
        fresh.writeSync(data);
        fresh.moveSync(file, { overwrite: true });
    },
    /** Copies a file from elsewhere on the phone, such as a photo, into the app's folder. */
    async copyIn(uri: string, path: string): Promise<void> {
        const file = at(path);
        file.parentDirectory.create({ intermediates: true, idempotent: true });
        await new File(uri).copy(file);
    },
    /** Deletes the copies that the photo picker made, and the pages drawn from a PDF. Call it once they are in the app's folder. */
    clearPicked(): void {
        for (const name of ['ImagePicker', 'Pdf']) {
            const folder = new Directory(Paths.cache, name);
            try {
                if (folder.exists) folder.delete();
            } catch {
                // They only waste space, and the phone clears this place from time to time.
            }
        }
    },
    /** For a file that is certainly a copy, such as the one from openPdf(). What the user picked may be the original: use removePicked(). */
    removeCopy(uri: string): void {
        try {
            new File(uri).delete();
        } catch {
            // As above.
        }
    },
    /** iPhones make a copy of each file that the user picks, or passes on from another app. */
    removePicked(uri: string): void {
        if (Platform.OS === 'ios') storage.removeCopy(uri);
    },
    moveFolder(from: string, to: string): void {
        const target = new Directory(Paths.document, to);
        target.parentDirectory.create({ intermediates: true, idempotent: true });
        new Directory(Paths.document, from).moveSync(target);
    },
    removeFile(path: string): void {
        const file = at(path);
        if (file.exists) file.delete();
    },
    removeFolder(path: string): void {
        const folder = new Directory(Paths.document, path);
        if (folder.exists) folder.delete();
    }
};

export async function readPicked(uri: string): Promise<Uint8Array> {
    return new File(uri).bytes();
}

const HOUR = 60 * 60 * 1000;

/** Opens the phone's share menu for a file with this name and content. */
export async function shareFile(name: string, data: Uint8Array, mimeType: string): Promise<void> {
    const all = new Directory(Paths.cache, 'shared');
    // Clear earlier copies, so they don't pile up. Recent ones may still be on their way to another phone.
    if (all.exists) for (const old of all.list()) if (!(Number(old.name) > Date.now() - HOUR)) old.delete();
    // Each in a folder of its own, named after the time, because pieces can have the same title.
    const folder = new Directory(all, String(Date.now()));
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, name);
    file.writeSync(data);
    if (androidEngine) androidEngine.share(file.contentUri, mimeType);
    else await Sharing.shareAsync(file.uri, { mimeType });
}
