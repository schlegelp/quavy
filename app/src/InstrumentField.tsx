import type { Instrument } from '@quavy/score-view/messages';
import { Pressable, Text, View } from 'react-native';
import { Chip, ChipField } from './Chip';
import { Icon } from './Icon';
import { makeStyles, useColours, useTexts } from './theme';

export const instrumentNames: Record<Instrument, string> = { piano: 'Piano', guitar: 'Guitar', ukulele: 'Ukulele' };
export const instruments = Object.keys(instrumentNames) as Instrument[];

interface Props {
    value: Instrument;
    disabled?: boolean;
    onChange(value: Instrument): void;
}

export function InstrumentField({ value, disabled, onChange }: Props) {
    return (
        <ChipField label="Instrument" isChoice>
            {instruments.map(instrument => (
                <Chip key={instrument} role="radio" icon={instrument} label={instrumentNames[instrument]} isChosen={instrument === value} disabled={disabled} onPress={() => onChange(instrument)} />
            ))}
        </ChipField>
    );
}

/** The same as a question with large buttons, for a screen on which it must not be missed. */
export function InstrumentQuestion({ value, disabled, onChange }: Props) {
    const styles = useStyles();
    const colours = useColours();
    const texts = useTexts();
    const question = 'Which instrument is this music for?';
    return (
        <View style={styles.field}>
            <Text style={texts.quiet}>{question}</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel={question} style={styles.tiles}>
                {instruments.map(instrument => {
                    const isChosen = instrument === value;
                    return (
                        <Pressable
                            key={instrument}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: isChosen }}
                            disabled={disabled}
                            style={[styles.tile, isChosen && styles.chosen]}
                            onPress={() => onChange(instrument)}
                        >
                            <Icon name={instrument} colour={isChosen ? colours.onTint : colours.quiet} size={40} />
                            <Text style={[styles.name, isChosen && styles.chosenName]}>{instrumentNames[instrument]}</Text>
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    field: { gap: 6 },
    tiles: { flexDirection: 'row', gap: 10 },
    tile: { flex: 1, minHeight: 98, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.card },
    chosen: { borderColor: colours.accent, backgroundColor: colours.tint },
    name: { fontSize: 15, color: colours.text },
    chosenName: { color: colours.onTint, fontWeight: '600' }
}));
