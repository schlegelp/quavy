import { expect, it, vi } from 'vitest';

type Button = { text: string; onPress(): void };
const shown: { title: string; press(text: string): void }[] = [];
const listeners = new Set<(state: string) => void>();
const AppState = {
    currentState: 'active',
    addEventListener: (_: string, listener: (state: string) => void) => (listeners.add(listener), { remove: () => listeners.delete(listener) })
};
const change = (state: string) => {
    AppState.currentState = state;
    for (const listener of [...listeners]) listener(state);
};
vi.mock('react-native', () => ({
    Platform: { OS: 'android' },
    AppState,
    Alert: { alert: (title: string, _: string, buttons: Button[]) => shown.push({ title, press: text => buttons.find(b => b.text === text)!.onPress() }) }
}));

const settle = () => new Promise(done => setTimeout(done, 5));
const titles = () => shown.map(d => d.title);

it('shows one dialog at a time, and only while the app is on the screen', async () => {
    const { ask, tell } = await import('../src/dialogs');
    const answer = ask('Add?', '', 'Add');
    const told = tell('Problem', '');
    await settle();
    expect(titles()).toEqual(['Add?']);
    change('background');
    shown[0].press('Add');
    expect(await answer).toBe(true);
    await settle();
    expect(titles()).toEqual(['Add?']);
    change('active');
    await settle();
    expect(titles()).toEqual(['Add?', 'Problem']);
    shown[1].press('OK');
    await told;
    expect(listeners.size).toBe(0);
});
