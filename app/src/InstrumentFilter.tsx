import type { Instrument } from '@quavy/score-view/messages';
import { ScrollView } from 'react-native';
import { Chip } from './Chip';
import { instrumentNames } from './InstrumentField';
import { useSideScroll } from './sideScroll';

interface Props {
    /** The instruments to choose from. */
    instruments: Instrument[];
    /** Null for all. */
    value: Instrument | null;
    onChange(value: Instrument | null): void;
}

/** One tap shows only the pieces for an instrument, and another one shows all again. */
export function InstrumentFilter({ instruments, value, onChange }: Props) {
    const sideScroll = useSideScroll();
    return (
        // With large text, they don't fit next to each other.
        <ScrollView horizontal {...sideScroll} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 10 }}>
            {instruments.map(instrument => (
                <Chip key={instrument} role="checkbox" icon={instrument} label={instrumentNames[instrument]} isChosen={instrument === value} onPress={() => onChange(instrument === value ? null : instrument)} />
            ))}
        </ScrollView>
    );
}
