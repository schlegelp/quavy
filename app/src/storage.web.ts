/** Stand-in for trying the screens in a browser. Nothing is kept after a reload. */
const files = new Map<string, Uint8Array>();

export const storage = {
    folders: (path: string) => [
        ...new Set([...files.keys()].filter(f => f.startsWith(`${path}/`)).map(f => f.slice(path.length + 1).split('/')[0]))
    ],
    read: async (path: string) => files.get(path) ?? null,
    async readBase64(path: string): Promise<string | null> {
        const data = files.get(path);
        if (!data) return null;
        const url = await new Promise<string>(done => {
            const reader = new FileReader();
            reader.onload = () => done(reader.result as string);
            reader.readAsDataURL(new Blob([data as Uint8Array<ArrayBuffer>]));
        });
        return url.slice(url.indexOf(',') + 1);
    },
    write(path: string, data: string | Uint8Array) {
        files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    },
    async copyIn(uri: string, path: string) {
        files.set(path, await readPicked(uri));
    },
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
