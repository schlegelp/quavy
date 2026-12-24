import { strFromU8, unzipSync } from 'fflate';

/** Returns the MusicXML text of a .musicxml, .xml or compressed .mxl file. */
export function readMusicXml(data: Uint8Array): string {
    const zipped = data[0] === 0x50 && data[1] === 0x4b;
    if (!zipped) return decode(data);
    const files = unzipSync(data);
    const container = files['META-INF/container.xml'];
    const listed = container && /full-path\s*=\s*["']([^"']+)["']/.exec(strFromU8(container))?.[1];
    const name =
        listed && files[listed] ? listed : Object.keys(files).find(f => /\.(musicxml|xml)$/i.test(f) && !f.startsWith('META-INF'));
    if (!name) throw new Error('There is no score in this file.');
    return decode(files[name]);
}

function decode(data: Uint8Array): string {
    const utf16 = (data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff);
    return new TextDecoder(utf16 ? (data[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8').decode(data);
}
