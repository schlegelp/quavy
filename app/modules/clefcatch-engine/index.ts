import { type NativeModule, requireOptionalNativeModule } from 'expo';

export interface Photo {
    uri: string;
    /** Quarter turns clockwise that make the photo upright. */
    turns: number;
}

export interface Reading {
    musicXml: string;
    seconds: number;
    /** The most memory the app has used so far. */
    peakMemoryMb: number;
}

declare class EngineModule extends NativeModule<{ progress(event: { share: number }): void }> {
    /** Converts photos in other formats, such as HEIC. Returns the address of the new file, or the same one if nothing had to be done. */
    asJpeg(uri: string): Promise<string>;
    isSideways(uri: string): Promise<boolean>;
    /** Reads the pages of one piece. */
    read(photos: Photo[]): Promise<Reading>;
    /** Ends the reading within a few seconds. Its promise then fails. */
    stop(): void;
}

/** Null where the engine is not built in: in Expo Go, in a browser, and for now on iPhones. */
export const engine = requireOptionalNativeModule<EngineModule>('ClefcatchEngine');
