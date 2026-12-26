/** Music files that come from other apps: tapped in the list of downloads, or passed on through their "Share" menu. */
import { router } from 'expo-router';
import { engine, type ReceivedFile } from '../modules/quavy-engine';
import { ask, messageOf, tell } from './dialogs';
import { addScore, loadLibrary, openScore, type Piece, type Score } from './library';
import { readPicked, storage } from './storage';

/** Any kind of file can be chosen, also huge ones. */
const LARGEST = 50_000_000;

/** Opens each file as a score, and tells the user which ones failed. On iPhones they must be copies, because they are deleted afterwards. */
export async function openFiles(files: (Pick<ReceivedFile, 'uri' | 'name' | 'failure'> & { size?: number })[], problem: string, use: (score: Score) => void): Promise<void> {
    const problems: string[] = [];
    for (const { uri, name, size = -1, failure } of files) {
        try {
            if (failure) throw new Error(failure);
            if (size > LARGEST) throw new Error('This file is too large.');
            use(openScore(await readPicked(uri), name));
        } catch (error) {
            problems.push(name ? `${name}: ${messageOf(error)}` : messageOf(error));
        } finally {
            storage.removePicked(uri);
        }
    }
    if (problems.length) await tell(problem, problems.join('\n\n'));
}

async function addReceived(): Promise<void> {
    await loadLibrary();
    const scores: Score[] = [];
    await openFiles(await engine!.takeReceived(), 'Could not open', score => scores.push(score));
    if (!scores.length) return;
    const names = scores.map(({ title, composer }) => (composer ? `${title}\n${composer}` : title));
    const question = scores.length === 1 ? 'Add this piece to your library?' : `Add these ${scores.length} pieces to your library?`;
    if (!(await ask(question, names.join('\n\n'), 'Add'))) return;
    const added: Piece[] = [];
    const problems: string[] = [];
    for (const score of scores) {
        try {
            added.push(addScore(score));
        } catch (error) {
            problems.push(`${score.title}: ${messageOf(error)}`);
        }
    }
    if (problems.length) await tell('Could not add', problems.join('\n\n'));
    if (scores.length === 1) added.forEach(piece => router.push(`/piece/${piece.id}`));
    // Any screen may be open now, also one with unsaved corrections, so don't leave it.
    else if (added.length) await tell('Added to your library', added.length === 1 ? 'The new piece is at the top of the list.' : `The ${added.length} new pieces are at the top of the list.`);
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
