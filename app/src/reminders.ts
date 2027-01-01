/** What is shown only once: reminders of copyright, until the user has agreed, and the tips for taking photos. */
import { ask } from './dialogs';
import { storage } from './storage';

/**
 * "seen" is the file that says that the user has agreed. The one for scanning is not part of a copy of
 * the library, because older versions of the app refuse copies with files that they don't know.
 */
export const reminders = {
    share: { seen: 'share-reminder-seen', title: 'Before you share', request: 'Please only share music that you are allowed to pass on.' },
    scan: { seen: 'scan-reminder-seen', title: 'Before you scan', request: 'Please only scan music that you are allowed to copy.' }
};

function markSeen(file: string) {
    try {
        storage.write(file, 'yes');
    } catch {
        // On a full phone, it simply comes again.
    }
}

/** Returns whether to go on. */
export async function remind(of: keyof typeof reminders): Promise<boolean> {
    const { seen, title, request } = reminders[of];
    if (await storage.read(seen)) return true;
    const agreed = await ask(title, `Much sheet music is protected by copyright. ${request}`, 'Continue');
    if (agreed) markSeen(seen);
    return agreed;
}

const tipsSeen = 'photo-tips-seen';

export const photoTips = {
    areNew: () => storage.readTextNow(tipsSeen) === null,
    markSeen: () => markSeen(tipsSeen)
};
