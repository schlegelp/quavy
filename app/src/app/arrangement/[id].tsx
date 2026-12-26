import { defaultSettings, type FromView, type PlaySettings, type StringInstrument, type Strumming, type ToView, type Version } from '@quavy/score-view/messages';
import { hasStrumming } from '@quavy/score-view/musicxml';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../Button';
import { Chip, ChipField } from '../../Chip';
import { attempt, messageOf } from '../../dialogs';
import { instrumentNames } from '../../InstrumentField';
import { addVersion, loadScore, usePiece } from '../../library';
import { usePlaysRepeats } from '../../repeats';
import { ScoreView } from '../../ScoreView';
import { makeStyles, useLook, useTexts } from '../../theme';

const versions: Record<Version, string> = { simple: 'Melody and bass', full: 'As full as possible', strum: 'Chords to strum' };

/** Turns a piece for piano into one for guitar or ukulele, or a guitar piece into one for ukulele. The player shows how it will be, and the original stays as it is. */
export default function ArrangementScreen() {
    const styles = useStyles();
    const texts = useTexts();
    const look = useLook();
    const playsRepeats = usePlaysRepeats();
    useKeepAwake();
    const { bottom, left, right } = useSafeAreaInsets();
    const { id, instrument } = useLocalSearchParams<{ id: string; instrument: StringInstrument }>();
    const name = instrumentNames[instrument].toLowerCase();
    const piece = usePiece(id);
    const [xml, setXml] = useState<string | null>(null);
    const [problem, setProblem] = useState('');
    const [version, setVersion] = useState<Version>('simple');
    /** The key, or null as long as the user has not chosen one. */
    const [semitones, setSemitones] = useState<number | null>(null);
    /** While another one is being made, the last one stays. */
    const [arrangement, setArrangement] = useState<Extract<FromView, { type: 'arranged' }> | null>(null);
    const isStrummed = useMemo(() => xml !== null && hasStrumming(xml), [xml]);
    const isReady = arrangement?.asked.version === version && arrangement.asked.semitones === semitones;
    /** Changing chords in the preview needs the whole screen. */
    const [isChording, setChording] = useState(false);
    /** A second tap must not add it twice. */
    const isAdded = useRef(false);
    // Another screen can open on top, such as the player with a piece from another app.
    const isFocused = useIsFocused();
    const { width, height } = useWindowDimensions();
    const isWide = width > height;
    const settings = useRef<PlaySettings>({ ...defaultSettings, tempo: piece?.settings?.tempo ?? null, countIn: false });
    /** What the user has changed in the preview. */
    const strumming = useRef<Strumming>(undefined);
    const reply = useRef<((message: ToView) => void) | null>(null);

    useEffect(() => {
        loadScore(id).then(
            text => {
                // Such a piece has only the chords and a melody, so there is nothing for the other versions.
                if (hasStrumming(text)) setVersion('strum');
                setXml(text);
            },
            error => setProblem(messageOf(error))
        );
    }, [id]);

    const start = (version: Version, semitones: number | null) => {
        reply.current?.({ type: 'arrange', xml: xml!, mark: piece?.scan?.mark, from: piece!.instrument, instrument, version, semitones, strumming: strumming.current, settings: settings.current, playsRepeats, look });
    };
    const onMessage = (message: FromView, answer: (message: ToView) => void) => {
        if (message.type === 'ready') {
            reply.current = answer;
            setChording(false);
            start(version, semitones);
        } else if (message.type === 'arranged') {
            setArrangement(message);
            // The user has changed a chord, and the key stays as it was then.
            if (message.strumming) {
                strumming.current = message.strumming;
                setSemitones(message.asked.semitones);
            }
        } else if (message.type === 'chording') setChording(message.isOpen);
        else if (message.type === 'failed') setProblem(message.problem);
        else if (message.type === 'settings') settings.current = message.settings;
    };
    const choose = (version: Version, semitones: number | null) => {
        setVersion(version);
        setSemitones(semitones);
        start(version, semitones);
    };
    const add = () => {
        if (isAdded.current) return;
        // Without "(guitar)" from an earlier arrangement.
        const title = piece!.title.replace(/ \(guitar(?: chords)?\)$/, '');
        isAdded.current = attempt('Could not add the arrangement', () => {
            const { id } = addVersion(piece!, `${title} (${name}${version === 'strum' ? ' chords' : ''})`, instrument, arrangement!.xml, {
                // The preview has no count-in, but the piece does.
                ...settings.current,
                tempo: settings.current.tempo ?? arrangement!.tempo,
                countIn: defaultSettings.countIn
            });
            // The way back from the player leads to the list, not to this screen.
            router.replace({ pathname: '/piece/[id]', params: { id } });
        });
    };

    if (!piece) return null;
    if (problem) return <Text style={texts.empty}>{problem}</Text>;
    const keys = arrangement?.keys ?? [];
    const button = <Button kind="main" label="Add to library" disabled={!isReady} onPress={add} />;
    return (
        <View style={[styles.screen, isWide && styles.wide, { paddingBottom: bottom, paddingLeft: left, paddingRight: right }]}>
            <Stack.Screen options={{ title: `Arrange for ${name}` }} />
            <ScrollView style={[isWide ? styles.beside : styles.above, isChording && styles.away]} contentContainerStyle={styles.choices}>
                <ChipField label="Version" isChoice>
                    {(isStrummed ? (['strum'] as const) : (Object.keys(versions) as Version[])).map(v => (
                        <Chip key={v} role="radio" label={versions[v]} isChosen={v === version} onPress={() => choose(v, semitones)} />
                    ))}
                </ChipField>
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
                {isWide && button}
            </ScrollView>
            <View style={styles.score}>{xml !== null && isFocused && <ScoreView onMessage={onMessage} />}</View>
            {!isWide && <View style={[styles.actions, isChording && styles.away]}>{button}</View>}
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    screen: { flex: 1 },
    wide: { flexDirection: 'row' },
    choices: { padding: 16, gap: 12 },
    above: { flexGrow: 0 },
    away: { display: 'none' },
    beside: { flexGrow: 0, width: 250 },
    score: { flex: 1, borderTopWidth: 1, borderColor: colours.line },
    actions: { padding: 12, backgroundColor: colours.panel }
}));
