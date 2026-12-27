/** Reminders of copyright. Each is shown only until the user has agreed to it once. */
import { ask } from './dialogs';
import { storage } from './storage';

/**
 * The files that say which of them the user has agreed to. The one for scanning is not part of a copy of
 * the library, because older versions of the app refuse copies with files that they don't know.
 */
const remindersSeen = { share: 'share-reminder-seen', scan: 'scan-reminder-seen' };

/** Returns whether to go on. */
export async function remind(of: keyof typeof remindersSeen, title: string, request: string): Promise<boolean> {
    if (await storage.read(remindersSeen[of])) return true;
    const agreed = await ask(title, `Much sheet music is protected by copyright. ${request}`, 'Continue');
    if (agreed) storage.write(remindersSeen[of], 'yes');
    return agreed;
}
