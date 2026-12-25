/** The pieces that come with the app. Their sources are in assets/examples/README.md. */
import { Asset } from 'expo-asset';
import april from '../assets/examples/april.mxl';
import furElise from '../assets/examples/fur-elise.mxl';
import minuet from '../assets/examples/minuet.mxl';
import prelude from '../assets/examples/prelude-c.mxl';
import { listAll } from './collections';
import { addPiece, allPieces } from './library';
import { readPicked, storage } from './storage';

// New pieces are listed newest first, so the easiest one goes last.
const examples = [april, furElise, prelude, minuet];

export async function addExamples(): Promise<void> {
    for (const example of examples) {
        const asset = await Asset.fromModule(example).downloadAsync();
        addPiece(await readPicked(asset.localUri ?? asset.uri), asset.name, ['Examples']);
    }
    listAll();
}

const seen = 'examples-added';

/** Fills an empty library the first time only, so that deleted examples stay deleted. */
export async function addExamplesOnce(): Promise<void> {
    if (await storage.read(seen)) return;
    storage.write(seen, 'yes');
    if (!allPieces().length) await addExamples();
}
