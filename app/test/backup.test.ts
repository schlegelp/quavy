import { beforeEach, expect, it, vi } from 'vitest';

let storage: typeof import('../src/storage.web').storage;
const setInBackup = vi.fn();

beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    ({ storage } = await import('../src/storage.web'));
    vi.doMock('../src/storage', () => ({ storage }));
    vi.doMock('../modules/quavy-engine', () => ({ iphoneEngine: { setInBackup } }));
});

it('leaves the library out until the user wants it in, and remembers that', async () => {
    let backup = await import('../src/backup');
    backup.applyBackup();
    expect(setInBackup).toHaveBeenLastCalledWith(false);
    // Android sees from this that there was never an earlier backup to replace.
    expect(storage.readTextNow('backup')).toBeNull();
    backup.chooseBackup(true);
    expect(setInBackup).toHaveBeenLastCalledWith(true);
    vi.resetModules();
    vi.doMock('../src/storage', () => ({ storage }));
    backup = await import('../src/backup');
    backup.applyBackup();
    expect(setInBackup).toHaveBeenLastCalledWith(true);
    backup.chooseBackup(false);
    expect(setInBackup).toHaveBeenLastCalledWith(false);
    expect(storage.readTextNow('backup')).toBe('off');
});
