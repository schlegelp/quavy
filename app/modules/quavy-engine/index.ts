import { type NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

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

/** Positions count in distances between two staff lines, from the left end of the top line of the first staff. */
export interface TextLine {
    text: string;
    /** How sure the text model is, from 0 to 1. */
    confidence: number;
    left: number;
    right: number;
    /** How far the middle of the text is above the staff. */
    above: number;
    height: number;
    /** Positive if the line falls towards the right. */
    slope: number;
}

export interface Heading {
    /** Length of the staff. */
    width: number;
    lines: TextLine[];
}

/** A file from another app. The name is empty and the size is -1 if that app does not tell. */
export interface ReceivedFile {
    uri: string;
    name: string;
    size: number;
}

type Events = {
    progress(event: { share: number }): void;
    /** Comes early in a reading: the text above the first staff, as the JSON of a Heading. */
    heading(event: { json: string }): void;
};

declare class EngineModule<E extends Events = Events> extends NativeModule<E> {
    /** Converts photos in other formats, such as HEIC. Returns the address of the new file, or the same one if nothing had to be done. */
    asJpeg(uri: string): Promise<string>;
    isSideways(uri: string): Promise<boolean>;
    /** Reads the pages of one piece. The title is for Android's notification. "strings" means guitar or ukulele, and skips tablature. */
    read(photos: Photo[], title: string, strings: boolean): Promise<Reading>;
    /** Ends the reading within a few seconds. Its promise then fails. */
    stop(): void;
    /**
     * Between these two, reading goes on when the user leaves the app. It must start while the app is on the screen.
     * iPhones only allow about half a minute. After that, reading waits until the user comes back.
     */
    startWork(): void;
    endWork(): void;
    /** Unpacks a copy of a library into a folder next to the library. Fails if it is anything else, or not complete. */
    unpackLibrary(uri: string, folder: string): Promise<void>;
}

declare class IphoneEngineModule extends EngineModule {
    /** Writes the whole library into one file, then asks the user where to put it. False if the user has changed their mind. */
    saveLibrary(name: string): Promise<boolean>;
    /** Whether the phone's own backup takes the library. */
    setInBackup(isIn: boolean): void;
}

type AndroidEvents = Events & {
    /** Another app has passed on files. */
    received(): void;
};

/** What only Android has, or does in another way. Opening files from other apps is not written for iPhones yet. */
declare class AndroidEngineModule extends EngineModule<AndroidEvents> {
    /** The files that other apps have passed on since the last call. */
    takeReceived(): Promise<ReceivedFile[]>;
    /** Opens Android's share menu for a file, given by its "content" address. */
    share(contentUri: string, mimeType: string): void;
    /** Asks the user where to put a new zip file. Null if the user has changed their mind. The answer may never come if another app is opened meanwhile. */
    askWhereToSave(name: string): Promise<string | null>;
    /** Saves the whole library there as one file. */
    saveLibrary(uri: string): Promise<void>;
    /** Light or dark signs for Android's own buttons at the bottom edge. Also lets hidden bars disappear again after a swipe. */
    styleBars(isNight: boolean): void;
}

/** Null where the engine is not built in: in Expo Go and in a browser. */
export const engine = requireOptionalNativeModule<EngineModule>('QuavyEngine');

/** The same engine with what only one kind of phone has, and null on the other. */
export const androidEngine = Platform.OS === 'android' ? requireOptionalNativeModule<AndroidEngineModule>('QuavyEngine') : null;
export const iphoneEngine = Platform.OS === 'ios' ? requireOptionalNativeModule<IphoneEngineModule>('QuavyEngine') : null;
