import type { Instrument } from '@clefcatch/score-view/messages';
import { StyleSheet, Text, View } from 'react-native';
import { Chip } from './Chip';
import { quietStyle } from './theme';

const choices: [Instrument, string][] = [
    ['piano', 'Piano'],
    ['guitar', 'Guitar'],
    ['ukulele', 'Ukulele']
];

interface Props {
    value: Instrument | undefined;
    disabled?: boolean;
    onChange(value: Instrument): void;
}

export function InstrumentField({ value = 'piano', disabled, onChange }: Props) {
    return (
        <View style={styles.field}>
            <Text style={quietStyle}>Instrument</Text>
            <View accessibilityRole="radiogroup" style={styles.chips}>
                {choices.map(([instrument, label]) => (
                    <Chip key={instrument} role="radio" label={label} isChosen={instrument === value} disabled={disabled} onPress={() => onChange(instrument)} />
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    field: { gap: 6 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }
});
