import type { FromView, StringInstrument, Strumming, ToView, Version } from '@quavy/score-view/messages';
import { hasStrumming } from '@quavy/score-view/musicxml';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { Chip, ChipField, ChoiceField } from '../../Chip';
import { instrumentNames } from '../../InstrumentField';
import { usePreview } from '../../preview';
import { PreviewLayout } from '../../PreviewLayout';
import { ScoreView } from '../../ScoreView';
import { useTexts } from '../../theme';

const versions: Record<Version, string> = { simple: 'Melody and bass', full: 'As full as possible', strum: 'Chords to strum' };

/** Turns a piece for piano into one for guitar or ukulele, or a guitar piece into one for ukulele. The player shows how it will be, and the original stays as it is. */
export default function ArrangementScreen() {
    const texts = useTexts();
    const { id, instrument } = useLocalSearchParams<{ id: string; instrument: StringInstrument }>();
    const name = instrumentNames[instrument].toLowerCase();
    const { piece, xml, problem, isShown, ...preview } = usePreview(id);
    const [chosenVersion, setVersion] = useState<Version>('simple');
    // A piece with chords to strum has only those and a melody, so there is nothing for the other versions.
    const offered: Version[] = xml !== null && hasStrumming(xml) ? ['strum'] : (Object.keys(versions) as Version[]);
    const version = offered.includes(chosenVersion) ? chosenVersion : offered[0];
    /** The key, or null as long as the user has not chosen one. */
    const [semitones, setSemitones] = useState<number | null>(null);
    /** While another one is being made, the last one stays. */
    const [arrangement, setArrangement] = useState<Extract<FromView, { type: 'arranged' }> | null>(null);
    const isReady = arrangement?.asked.version === version && arrangement.asked.semitones === semitones;
    /** Changing chords in the preview needs the whole screen. */
    const [isChording, setChording] = useState(false);
    /** What the user has changed in the preview. */
    const strumming = useRef<Strumming>(undefined);

    const start = (version: Version, semitones: number | null) =>
        preview.send({ type: 'arrange', ...preview.source(), from: piece!.instrument, instrument, version, semitones, strumming: strumming.current });
    const onMessage = (message: FromView, answer: (message: ToView) => void) => {
        preview.receive(message, answer, () => {
            setChording(false);
            start(version, semitones);
        });
        if (message.type === 'arranged') {
            setArrangement(message);
            // The user has changed a chord, and the key stays as it was then.
            if (message.strumming) {
                strumming.current = message.strumming;
                setSemitones(message.asked.semitones);
            }
        } else if (message.type === 'chording') setChording(message.isOpen);
    };
    const choose = (version: Version, semitones: number | null) => {
        setVersion(version);
        setSemitones(semitones);
        start(version, semitones);
    };

    if (!piece) return null;
    if (problem) return <Text style={texts.empty}>{problem}</Text>;
    // Without "(guitar)" from an earlier arrangement.
    const title = `${piece.title.replace(/ \(guitar(?: chords)?\)$/, '')} (${name}${version === 'strum' ? ' chords' : ''})`;
    const keys = arrangement?.keys ?? [];
    return (
        <PreviewLayout
            title={`Arrange for ${name}`}
            isReady={isReady}
            onAdd={() => preview.add(title, instrument, arrangement!)}
            isAlone={isChording}
            choices={
                <>
                    <ChoiceField label="Version" options={offered.map(v => [v, versions[v]] as const)} chosen={version} onChoose={v => choose(v, semitones)} />
                    <ChipField label="Key" isChoice>
                        {!keys.length && <Chip role="radio" label="…" disabled onPress={() => {}} />}
                        {keys.map((key, i) => (
                            <Chip
                                key={key.name}
                                role="radio"
                                label={keys.length === 1 ? key.name : `${key.name} (${i ? 'easier' : 'original'})`}
                                isChosen={key.semitones === arrangement!.semitones}
                                onPress={() => choose(version, key.semitones)}
                            />
                        ))}
                    </ChipField>
                </>
            }
        >
            {isShown && <ScoreView onMessage={onMessage} />}
        </PreviewLayout>
    );
}
