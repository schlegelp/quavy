import { defaultSettings, type Easing, type FromView, type PlaySettings, type ToView } from '@quavy/score-view/messages';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { Chip, ChipField } from '../../Chip';
import { attempt, messageOf } from '../../dialogs';
import { addVersion, loadScore, usePiece } from '../../library';
import { PreviewLayout } from '../../PreviewLayout';
import { usePlaysRepeats } from '../../repeats';
import { ScoreView } from '../../ScoreView';
import { useLook, useTexts } from '../../theme';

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
    const look = useLook();
    const playsRepeats = usePlaysRepeats();
    useKeepAwake();
    const { id } = useLocalSearchParams<{ id: string }>();
    const piece = usePiece(id);
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    const [easing, setEasing] = useState<Easing>({ reach: 12, notes: 3, rhythm: 'all' });
    /** While another one is being made, the last one stays. */
    const [eased, setEased] = useState<Extract<FromView, { type: 'eased' }> | null>(null);
    const isReady = !!eased && isSame(eased.asked, easing);
    /** A second tap must not add it twice. */
    const isAdded = useRef(false);
    // Another screen can open on top, such as the player with a piece from another app.
    const isFocused = useIsFocused();
    const settings = useRef<PlaySettings>({ ...defaultSettings, tempo: piece?.settings?.tempo ?? null, countIn: false });
    const reply = useRef<((message: ToView) => void) | null>(null);

    useEffect(() => {
        loadScore(id).then(setXml, error => setProblem(messageOf(error)));
    }, [id]);

    const start = (easing: Easing) => reply.current?.({ type: 'ease', xml: xml!, mark: piece?.scan?.mark, easing, settings: settings.current, playsRepeats, look });
    const onMessage = (message: FromView, answer: (message: ToView) => void) => {
        if (message.type === 'ready') {
            reply.current = answer;
            start(easing);
        } else if (message.type === 'eased') setEased(message);
        else if (message.type === 'failed') setProblem(message.problem);
        else if (message.type === 'settings') settings.current = message.settings;
    };
    const change = (part: Partial<Easing>) => {
        const next = { ...easing, ...part };
        setEasing(next);
        start(next);
    };
    const add = () => {
        if (isAdded.current) return;
        const title = piece!.title.replace(/ \(easier\)$/, '');
        isAdded.current = attempt('Could not add the easier version', () => {
            const { id } = addVersion(piece!, `${title} (easier)`, 'piano', eased!.xml, {
                // The preview has no count-in, but the piece does.
                ...settings.current,
                tempo: settings.current.tempo ?? eased!.tempo,
                countIn: defaultSettings.countIn
            });
            // The way back from the player leads to the list, not to this screen.
            router.replace({ pathname: '/piece/[id]', params: { id } });
        });
    };

    if (!piece) return null;
    if (problem) return <Text style={texts.empty}>{problem}</Text>;
    return (
        <PreviewLayout
            title="Make it easier"
            isReady={isReady && eased.changed > 0}
            onAdd={add}
            choices={
                <>
                    <Choice label="Widest reach of a hand" options={reaches} chosen={easing.reach} onChoose={reach => change({ reach })} />
                    <Choice label="Notes at once in each hand" options={counts} chosen={easing.notes} onChoose={notes => change({ notes })} />
                    <Choice label="Accompaniment" options={rhythms} chosen={easing.rhythm} onChoose={rhythm => change({ rhythm })} />
                    <Text style={texts.quiet}>{!isReady ? '…' : eased.changed ? `Changes ${eased.changed} of ${eased.bars} bars.` : 'With these choices, the piece stays as it is.'}</Text>
                </>
            }
        >
            {xml !== null && isFocused && <ScoreView onMessage={onMessage} />}
        </PreviewLayout>
    );
}

function Choice<T extends string | number | null>({ label, options, chosen, onChoose }: { label: string; options: [T, string][]; chosen: T; onChoose(value: T): void }) {
    return (
        <ChipField label={label} isChoice>
            {options.map(([value, name]) => (
                <Chip key={name} role="radio" label={name} isChosen={value === chosen} onPress={() => onChoose(value)} />
            ))}
        </ChipField>
    );
}
