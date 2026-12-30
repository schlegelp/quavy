import type { FromView } from './messages';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The app has no web server, so scripts for other threads come from the page itself. */
export const scriptUrl = (script: string) => URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));

/** Only iPhones have this. It tells them what the page uses sound for. */
export const audioSession = (navigator as { audioSession?: { type: string } }).audioSession;

/** The first of those with the smallest distance. */
export const closest = <T>(all: T[], distance: (item: T) => number): T | undefined => (all.length ? all.reduce((a, b) => (distance(b) < distance(a) ? b : a)) : undefined);

export function send(message: FromView) {
    const app = (window as { ReactNativeWebView?: { postMessage(text: string): void } }).ReactNativeWebView;
    if (app) app.postMessage(JSON.stringify(message));
    else if (window.parent !== window) window.parent.postMessage(message, '*');
}

/** Tells the app why something that it asked for did not work. */
export const sendFailure = (error: unknown) => send({ type: 'failed', problem: error instanceof Error ? error.message : String(error) });
