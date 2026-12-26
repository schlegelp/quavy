/** Stand-in for trying the screens in a browser. Nothing is kept after a reload. */
const files = new Map<string, Uint8Array>();

export const storage = {
    folders: (path: string) => [
        ...new Set([...files.keys()].filter(f => f.startsWith(`${path}/`)).map(f => f.slice(path.length + 1).split('/')[0]))
    ],
    uri: (path: string): string => path,
    read: async (path: string) => files.get(path) ?? null,
    readTextNow(path: string): string | null {
        const data = files.get(path);
        return data ? new TextDecoder().decode(data) : null;
    },
    // Only for photos, and scanning needs the engine, which browsers don't have.
    readBase64: async (_path: string): Promise<string | null> => null,
    write(path: string, data: string | Uint8Array) {
        files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    },
    async copyIn(uri: string, path: string) {
        files.set(path, await readPicked(uri));
    },
    clearPicked() {},
    removeCopy(_uri: string) {},
    removePicked(_uri: string) {},
    moveFolder(from: string, to: string) {
        for (const [file, data] of [...files])
            if (file.startsWith(`${from}/`)) {
                files.delete(file);
                files.set(to + file.slice(from.length), data);
            }
    },
    removeFile: (path: string) => void files.delete(path),
    removeFolder(path: string) {
        for (const file of [...files.keys()]) if (file.startsWith(`${path}/`)) files.delete(file);
    }
};

export async function readPicked(uri: string): Promise<Uint8Array> {
    return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}

export async function shareFile(name: string, data: Uint8Array, mimeType: string): Promise<void> {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeType }));
    link.download = name;
    link.click();
}
