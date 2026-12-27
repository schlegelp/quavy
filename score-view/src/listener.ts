/** Connects the microphone to the follower. The sound is neither stored nor sent anywhere. */
import type { FromWorker, ToWorker } from './follow-worker';
import type { Heard, Piece } from './follower';
import type { Practice } from './waiter';
import { $, audioSession, scriptUrl } from './page';

/** Runs in the audio thread and passes the sound on in blocks. */
const collector = `registerProcessor('collector', class extends AudioWorkletProcessor {
    constructor() {
        super();
        this.block = new Float32Array(1024);
        this.filled = 0;
        this.port.onmessage = event => { this.out = event.data; };
    }
    process([[channel]]) {
        if (!channel || !this.out) return true;
        this.block.set(channel, this.filled);
        this.filled += channel.length;
        if (this.filled >= this.block.length) {
            this.out.postMessage(this.block, [this.block.buffer]);
            this.block = new Float32Array(1024);
            this.filled = 0;
        }
        return true;
    }
});`;

export interface Listener {
    stop(): void;
    /** Expects the player at another place from now on. */
    goTo(tick: number): void;
}

/**
 * Starts listening and returns at once, even while the phone still asks for
 * permission. "onEnd" is called when listening
 * could not start (with the error) or was interrupted.
 */
export function listen(piece: Piece | Practice, at: number, onHeard: (heard: Heard) => void, onEnd: (error?: unknown) => void): Listener {
    let stopped = false;
    /** How many new places the follower has not heard of yet. */
    let moving = 0;
    const end = (error?: unknown) => {
        if (!stopped) onEnd(error);
    };
    let microphone: MediaStream | undefined;
    let context: AudioContext | undefined;
    let worker: Worker | undefined;
    const release = () => {
        for (const track of microphone?.getTracks() ?? []) track.stop();
        worker?.terminate();
        void context?.close();
    };
    const start = async () => {
        microphone = await navigator.mediaDevices.getUserMedia({
            // These are made for speech and would damage the sound of an instrument.
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
        });
        if (stopped) return release();
        // For example when a phone call takes over the microphone.
        microphone.getAudioTracks()[0].onended = () => end();
        context = new AudioContext();
        const script = scriptUrl(collector);
        await context.audioWorklet.addModule(script);
        URL.revokeObjectURL(script);
        if (stopped) return;
        const code = scriptUrl($('follower').textContent!);
        worker = new Worker(code);
        URL.revokeObjectURL(code);
        worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
            if (data === 'moved') moving--;
            else if (!moving) onHeard(data);
        };
        worker.onerror = end;
        const { port1, port2 } = new MessageChannel();
        worker.postMessage({ piece, rate: context.sampleRate, at, sound: port1 } satisfies ToWorker, [port1]);
        const node = new AudioWorkletNode(context, 'collector');
        node.port.postMessage(port2, [port2]);
        // Some browsers only run what leads to the loudspeaker. The node itself stays silent.
        context.createMediaStreamSource(microphone).connect(node).connect(context.destination);
        await context.resume();
        context.onstatechange = () => {
            if (context!.state !== 'running') end();
        };
    };
    // iPhones need to know that the page now also records.
    if (audioSession) audioSession.type = 'play-and-record';
    start().catch(end);
    return {
        stop() {
            stopped = true;
            release();
            if (audioSession) audioSession.type = 'playback';
        },
        goTo(tick) {
            at = tick;
            if (!worker) return;
            moving++;
            worker.postMessage({ at } satisfies ToWorker);
        }
    };
}
