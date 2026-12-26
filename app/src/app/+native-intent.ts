/** iPhones also give the router the address of a file that another app has passed on. It is not a page of the app: received.ts takes care of it. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
    if (!path.startsWith('file:')) return path;
    // While the app is open, nothing means to stay where it is.
    return initial ? '/' : '';
}
