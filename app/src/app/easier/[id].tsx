import type { Easing, FromView, Key } from '@quavy/score-view/messages';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { ChoiceField } from '../../Chip';
import { usePreview } from '../../preview';
import { PreviewLayout } from '../../PreviewLayout';
import { ScoreView } from '../../ScoreView';
import { useTexts } from '../../theme';

const reaches: [Easing['reach'], string][] = [
    [11, 'Seventh'],
    [12, 'Octave'],
    [14, 'Ninth'],
    [null, 'As written']
];
const counts: [Easing['notes'], string][] = [
    [2, '2'],
    [3, '3'],
    [4, '4'],
    [null, 'As written']
];
const rhythms: [Easing['rhythm'], string][] = [
    ['main', 'Main beats'],
    ['beat', 'Each beat'],
    ['all', 'As written']
];

const isSame = (a: Easing, b: Easing) => a.reach === b.reach && a.notes === b.notes && a.rhythm === b.rhythm && a.semitones === b.semitones;

const signsIn = (fifths: number) => (fifths ? `${Math.abs(fifths)} ${fifths > 0 ? 'sharp' : 'flat'}${Math.abs(fifths) > 1 ? 's' : ''}` : 'no sharps or flats');

/** Such as "Key: 5 flats" or "Key: no sharps or flats, 1 semitone lower". */
function keyLabel(keys: Key[] = [], semitones: number): string {
    const key = keys.find(k => k.semitones === semitones);
    if (!key) return 'Key';
    const distance = semitones ? `, ${Math.abs(semitones)} semitone${Math.abs(semitones) > 1 ? 's' : ''} ${semitones > 0 ? 'higher' : 'lower'}` : '';
    return `Key: ${signsIn(key.fifths)}${distance}`;
}

function summary({ changed, bars }: { changed: number; bars: number }, semitones: number): string {
    if (changed) return `${semitones ? 'Also changes' : 'Changes'} ${changed} of ${bars} bars.`;
    return semitones ? 'Apart from the key, the piece stays as it is.' : 'With these choices, the piece stays as it is.';
}

/** Turns a piano piece into an easier one. The player shows how it will be, and the original stays as it is. */
export default function EasierScreen() {
    const texts = useTexts();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { piece, problem, isShown, ...preview } = usePreview(id);
    const [easing, setEasing] = useState<Easing>({ reach: 12, notes: 3, rhythm: 'all', semitones: 0 });
    /** While another one is being made, the last one stays. */
    const [eased, setEased] = useState<Extract<FromView, { type: 'eased' }> | null>(null);
    const isReady = !!eased && isSame(eased.asked, easing);

    const start = (easing: Easing) => preview.send({ type: 'ease', ...preview.source(), easing });
    const change = (part: Partial<Easing>) => {
        const next = { ...easing, ...part };
        setEasing(next);
        start(next);
    };

    if (!piece) return null;
    if (problem) return <Text style={texts.empty}>{problem}</Text>;
    return (
        <PreviewLayout
            title="Make it easier"
            isReady={isReady && (eased.changed > 0 || easing.semitones !== 0)}
            onAdd={() => preview.add(`${piece.title.replace(/ \(easier\)$/, '')} (easier)`, 'piano', eased!)}
            choices={
                <>
                    <ChoiceField label="Widest reach of a hand" options={reaches} chosen={easing.reach} onChoose={reach => change({ reach })} />
                    <ChoiceField label="Notes at once in each hand" options={counts} chosen={easing.notes} onChoose={notes => change({ notes })} />
                    <ChoiceField label="Accompaniment" options={rhythms} chosen={easing.rhythm} onChoose={rhythm => change({ rhythm })} />
                    <ChoiceField
                        label={keyLabel(eased?.keys, easing.semitones)}
                        options={(eased?.keys ?? [{ semitones: 0, name: '' }]).map(k => [k.semitones, k.semitones ? k.name : 'As written'] as const)}
                        chosen={easing.semitones}
                        onChoose={semitones => change({ semitones })}
                    />
                    <Text style={texts.quiet}>{isReady ? summary(eased, easing.semitones) : '…'}</Text>
                </>
            }
        >
            {isShown && (
                <ScoreView
                    onMessage={(message, answer) => {
                        preview.receive(message, answer, () => start(easing));
                        if (message.type === 'eased') setEased(message);
                    }}
                />
            )}
        </PreviewLayout>
    );
}
