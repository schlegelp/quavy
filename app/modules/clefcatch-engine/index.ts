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
    isSideways(uri: string): Promise<boolean>;
    /** Reads the pages of one piece. */
    read(photos: Photo[]): Promise<Reading>;
}

/** Null where the engine is not built in: in Expo Go, in a browser, and for now on iPhones. */
export const engine = requireOptionalNativeModule<EngineModule>('ClefcatchEngine');
