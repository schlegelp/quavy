import type { Easing, FromView } from '@quavy/score-view/messages';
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

const isSame = (a: Easing, b: Easing) => a.reach === b.reach && a.notes === b.notes && a.rhythm === b.rhythm;

/** Turns a piano piece into an easier one. The player shows how it will be, and the original stays as it is. */
export default function EasierScreen() {
    const texts = useTexts();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { piece, problem, isShown, ...preview } = usePreview(id);
    const [easing, setEasing] = useState<Easing>({ reach: 12, notes: 3, rhythm: 'all' });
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
            isReady={isReady && eased.changed > 0}
            onAdd={() => preview.add(`${piece.title.replace(/ \(easier\)$/, '')} (easier)`, 'piano', eased!)}
            choices={
                <>
                    <ChoiceField label="Widest reach of a hand" options={reaches} chosen={easing.reach} onChoose={reach => change({ reach })} />
                    <ChoiceField label="Notes at once in each hand" options={counts} chosen={easing.notes} onChoose={notes => change({ notes })} />
                    <ChoiceField label="Accompaniment" options={rhythms} chosen={easing.rhythm} onChoose={rhythm => change({ rhythm })} />
                    <Text style={texts.quiet}>{!isReady ? '…' : eased.changed ? `Changes ${eased.changed} of ${eased.bars} bars.` : 'With these choices, the piece stays as it is.'}</Text>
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
