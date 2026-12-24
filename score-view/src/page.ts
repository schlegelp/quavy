import type { FromView } from './messages';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function send(message: FromView) {
    const app = (window as { ReactNativeWebView?: { postMessage(text: string): void } }).ReactNativeWebView;
    if (app) app.postMessage(JSON.stringify(message));
    else if (window.parent !== window) window.parent.postMessage(message, '*');
}
