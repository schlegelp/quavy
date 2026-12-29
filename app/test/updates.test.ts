import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let storage: typeof import('../src/storage.web').storage;
let updates: typeof import('../src/updates');
const ask = vi.fn();
const fetched = vi.fn();
const answer = (tag_name: unknown, ok = true) => fetched.mockResolvedValueOnce({ ok, json: async () => ({ tag_name }) });
const last = () => JSON.parse(storage.readTextNow('updates-last') ?? 'null');

/** Starts the app again. The files stay. */
async function restart() {
    vi.resetModules();
    vi.doMock('react-native', () => ({ Platform: { OS: 'android' } }));
    vi.doMock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.2' } } }));
    vi.doMock('../src/dialogs', () => ({ ask }));
    vi.doMock('../src/storage', () => ({ storage }));
    updates = await import('../src/updates');
}

beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetched);
    vi.useFakeTimers({ now: Date.parse('2027-01-01') });
    vi.resetModules();
    ({ storage } = await import('../src/storage.web'));
    await restart();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('looking for updates', () => {
    it('never goes online without permission', async () => {
        await updates.lookForUpdate();
        ask.mockResolvedValueOnce(false);
        await updates.startUpdates();
        await restart();
        await updates.startUpdates();
        expect(ask).toHaveBeenCalledTimes(1);
        expect(fetched).not.toHaveBeenCalled();
    });
    it('does not ask again while the question is open', async () => {
        let reply = (_: boolean) => {};
        ask.mockReturnValueOnce(new Promise(done => (reply = done)));
        const first = updates.startUpdates();
        await updates.startUpdates();
        reply(false);
        await first;
        await updates.startUpdates();
        expect(ask).toHaveBeenCalledTimes(1);
        expect(storage.readTextNow('updates')).toBe('off');
    });
    it('asks once, then looks once a day', async () => {
        ask.mockResolvedValueOnce(true);
        answer('v0.1.3');
        await updates.startUpdates();
        await vi.waitFor(() => expect(last()).toMatchObject({ version: '0.1.3' }));
        await restart();
        await updates.startUpdates();
        expect(fetched).toHaveBeenCalledTimes(1);
        vi.setSystemTime(Date.parse('2027-01-02T01:00'));
        answer('v0.2.0');
        await updates.startUpdates();
        expect(ask).toHaveBeenCalledTimes(1);
        expect(last()).toMatchObject({ version: '0.2.0' });
    });
    it('tries again after a failure, and ignores strange answers', async () => {
        storage.write('updates', 'on');
        await restart();
        fetched.mockRejectedValueOnce(new Error('offline'));
        await updates.lookForUpdate();
        answer('v9.9.9', false);
        await updates.lookForUpdate();
        // That was an answer too, so there is no second one on this day.
        await updates.lookForUpdate();
        expect(fetched).toHaveBeenCalledTimes(2);
        await restart();
        answer('<script>');
        await updates.lookForUpdate();
        expect(last()).toBeNull();
        expect(fetched).toHaveBeenCalledTimes(3);
    });
    it('gives up when there is no answer', async () => {
        storage.write('updates', 'on');
        await restart();
        fetched.mockImplementationOnce((_, { signal }) => new Promise((_, fail) => signal.addEventListener('abort', () => fail(new Error('stopped')))));
        const looking = updates.lookForUpdate();
        await vi.advanceTimersByTimeAsync(16_000);
        await looking;
        answer('v0.1.3');
        await updates.lookForUpdate();
        expect(last()).toMatchObject({ version: '0.1.3' });
    });
    it('forgets an answer that comes after it was switched off', async () => {
        storage.write('updates', 'on');
        await restart();
        let reply = (_: unknown) => {};
        fetched.mockReturnValueOnce(new Promise(done => (reply = done)));
        const looking = updates.lookForUpdate();
        updates.chooseUpdates(false);
        reply({ ok: true, json: async () => ({ tag_name: 'v0.1.3' }) });
        await looking;
        expect(last()).toBeNull();
    });
    it('stays quiet about a hidden version, but not about the next one', async () => {
        storage.write('updates', 'on');
        storage.write('updates-last', JSON.stringify({ at: 0, version: '0.1.3' }));
        await restart();
        updates.hideUpdate();
        answer('v0.1.3');
        await updates.lookForUpdate();
        expect(last()).toMatchObject({ version: '0.1.3', isHidden: true });
        vi.setSystemTime(Date.parse('2027-01-03'));
        answer('v0.1.4');
        await updates.lookForUpdate();
        expect(last().isHidden).toBeFalsy();
    });
    it.each([
        ['0.1.3', true],
        ['0.1.10', true],
        ['1.0.0', true],
        ['0.1.2', false],
        ['0.1.1', false],
        ['0.0.9', false],
        ['new', false]
    ])('knows whether %s is newer than 0.1.2', (version, expected) => expect(updates.isNewer(version, '0.1.2')).toBe(expected));
});
