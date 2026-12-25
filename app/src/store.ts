import { useSyncExternalStore } from 'react';

/** A value outside React that screens can follow. */
export function createStore<T>(value: T) {
    const listeners = new Set<() => void>();
    const get = () => value;
    const listen = (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    };
    return {
        get,
        set(next: T) {
            value = next;
            for (const listener of listeners) listener();
        },
        use: () => useSyncExternalStore(listen, get, get)
    };
}
