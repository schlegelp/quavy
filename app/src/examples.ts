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

/** Adds each example only once, so that deleted ones stay deleted. */
export async function addNewExamples(): Promise<void> {
    const data = await storage.read(seen);
    const text = data && new TextDecoder().decode(data);
    const known: readonly string[] = !text ? [] : text === 'yes' ? first : JSON.parse(text);
    const fresh = all.filter(name => !known.includes(name));
    if (!fresh.length) return;
    // Before adding them: if something goes wrong, they are missing, but they never come twice.
    storage.write(seen, JSON.stringify(all));
    await addExamples(fresh);
}
