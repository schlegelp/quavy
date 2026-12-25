/** The pieces that come with the app. Their sources are in assets/examples/README.md. */
import { Asset } from 'expo-asset';
import april from '../assets/examples/april.mxl';
import carcassi from '../assets/examples/carcassi-study.mxl';
import furElise from '../assets/examples/fur-elise.mxl';
import greensleeves from '../assets/examples/greensleeves.mxl';
import minuet from '../assets/examples/minuet.mxl';
import prelude from '../assets/examples/prelude-c.mxl';
import { listAll } from './collections';
import { addPiece } from './library';
import { readPicked, storage } from './storage';

// New pieces are listed newest first, so the easiest one goes last. The names must stay the same; see below.
const examples = { carcassi, greensleeves, april, furElise, prelude, minuet };
type Name = keyof typeof examples;
const all = Object.keys(examples) as Name[];

export async function addExamples(names: readonly Name[] = all): Promise<void> {
    for (const name of names) {
        const asset = await Asset.fromModule(examples[name]).downloadAsync();
        addPiece(await readPicked(asset.localUri ?? asset.uri), asset.name, ['Examples']);
    }
    listAll();
}

/** Has the names of the examples that were added. */
const seen = 'examples-added';
/** Until there were pieces for guitar, it only said "yes". */
const first: readonly Name[] = ['april', 'furElise', 'prelude', 'minuet'];

function readSeen(text: string | null): readonly string[] {
    if (text === null) return [];
    if (text === 'yes') return first;
    try {
        const names: unknown = JSON.parse(text);
        if (Array.isArray(names)) return names;
    } catch {
        // See below.
    }
    // The list is damaged. Better none than all of them twice.
    return all;
}

/** Adds each example only once, so that deleted ones stay deleted. */
export async function addNewExamples(): Promise<void> {
    const names = [...readSeen(storage.readTextNow(seen))];
    for (const name of all.filter(n => !names.includes(n))) {
        // Before adding it: if something goes wrong, one is missing, but none comes twice.
        names.push(name);
        storage.write(seen, JSON.stringify(names));
        await addExamples([name]);
    }
}
