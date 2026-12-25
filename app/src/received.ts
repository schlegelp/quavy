/** Music files that come from other apps: tapped in the list of downloads, or passed on through their "Share" menu. */
import { router } from 'expo-router';
import { engine } from '../modules/clefcatch-engine';
import { ask, messageOf, tell } from './dialogs';
import { addScore, loadLibrary, openScore, type Score } from './library';
import { readPicked } from './storage';

/** Android offers the app for every kind of file that it does not know, also for huge ones. */
const LARGEST = 50_000_000;

async function addReceived(): Promise<void> {
    await loadLibrary();
    const scores: Score[] = [];
    const problems: string[] = [];
    for (const { uri, name, size } of await engine!.takeReceived()) {
        try {
            if (size > LARGEST) throw new Error('This is not a MusicXML score.');
            scores.push(openScore(await readPicked(uri), name));
        } catch (error) {
            problems.push(name ? `${name}: ${messageOf(error)}` : messageOf(error));
        }
    }
    if (problems.length) await tell('Could not open', problems.join('\n\n'));
    if (!scores.length) return;
    const names = scores.map(({ title, composer }) => (composer ? `${title}\n${composer}` : title));
    const question = scores.length === 1 ? 'Add this piece to your library?' : `Add these ${scores.length} pieces to your library?`;
    if (!(await ask(question, names.join('\n\n'), 'Add'))) return;
    const added = scores.map(score => addScore(score));
    if (added.length === 1) router.push(`/piece/${added[0].id}`);
    // Any screen may be open now, also one with unsaved corrections, so don't leave it.
    else await tell('Added to your library', `The ${added.length} new pieces are at the top of the list.`);
}

let last: Promise<unknown> = Promise.resolve();

/** Offers to add the files that have arrived. One question at a time. */
const openReceived = () => (last = last.then(addReceived).catch(error => tell('Could not add the music', messageOf(error))));

/** Also looks for files that the app was started with. Returns how to stop. */
export function watchForFiles(): () => void {
    if (!engine) return () => {};
    const watch = engine.addListener('received', openReceived);
    void openReceived();
    return () => watch.remove();
}
