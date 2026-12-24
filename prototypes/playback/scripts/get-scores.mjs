// Downloads the sample scores. They come from a collection that describes
// itself as public domain but has no licence file, so we don't commit them.
import { mkdir, writeFile } from 'node:fs/promises';

const base = 'https://musetrainer.github.io/library/scores/';
const scores = {
    'minuet.mxl': 'Bach_Minuet_in_G_Major_BWV_Anh._114.mxl',
    'gymnopedie.mxl': 'Erik_Satie_-_Gymnopedie_No.1.mxl',
    'moonlight.mxl': 'Sonate_No._14_Moonlight_1st_Movement.mxl',
    'maple-leaf.mxl': 'Maple_Leaf_Rag_Scott_Joplin.mxl'
};
const dir = new URL('../public/scores/', import.meta.url);

await mkdir(dir, { recursive: true });
for (const [name, source] of Object.entries(scores)) {
    const response = await fetch(base + source);
    if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
    await writeFile(new URL(name, dir), Buffer.from(await response.arrayBuffer()));
    console.log('Saved', name);
}
