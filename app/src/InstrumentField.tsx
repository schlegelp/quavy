import type { Instrument } from '@quavy/score-view/messages';
import { Chip, ChipField } from './Chip';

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
