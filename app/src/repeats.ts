/** Whether the player plays repeats, for pieces without a choice of their own. */
import { storage } from './storage';
import { createStore } from './store';

const file = 'repeats';
const choice = createStore(storage.readTextNow(file) !== 'skip');

export const usePlaysRepeats = () => choice.use();

export function choosePlaysRepeats(plays: boolean) {
    storage.write(file, plays ? 'play' : 'skip');
    choice.set(plays);
}
