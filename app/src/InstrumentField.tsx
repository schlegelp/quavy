import type { Instrument } from '@quavy/score-view/messages';
import { Chip, ChipField } from './Chip';

export const instrumentNames: Record<Instrument, string> = { piano: 'Piano', guitar: 'Guitar', ukulele: 'Ukulele' };
export const instruments = Object.keys(instrumentNames) as Instrument[];

interface Props {
    value: Instrument;
    disabled?: boolean;
    /** As a question with large buttons, for a screen on which it must not be missed. */
    isLarge?: boolean;
    onChange(value: Instrument): void;
}

export function InstrumentField({ value, disabled, isLarge, onChange }: Props) {
    return (
        <ChipField label={isLarge ? 'Which instrument is this music for?' : 'Instrument'} isChoice>
            {instruments.map(instrument => (
                <Chip key={instrument} role="radio" icon={instrument} label={instrumentNames[instrument]} isChosen={instrument === value} isLarge={isLarge} disabled={disabled} onPress={() => onChange(instrument)} />
            ))}
        </ChipField>
    );
}
