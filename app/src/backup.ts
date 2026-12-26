/** Whether the phone's own backup may take the library, for example to iCloud or Google. Only if the user wants it. */
import { engine, iphoneEngine } from '../modules/quavy-engine';
import { storage } from './storage';
import { createStore } from './store';

/** On Android, LibraryBackup.kt reads this file. It is part of the backup, but not of a saved copy. */
const file = 'backup';
const choice = createStore(storage.readTextNow(file) === 'on');

export const canBackUp = !!engine;

export const useBackup = () => choice.use();

/** iPhones need to be told. Do so at every start too, for a new or restored library. */
export const applyBackup = () => iphoneEngine?.setInBackup(choice.get());

export function chooseBackup(isOn: boolean) {
    storage.write(file, isOn ? 'on' : 'off');
    choice.set(isOn);
    applyBackup();
}
