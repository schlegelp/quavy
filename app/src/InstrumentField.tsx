import type { Instrument } from '@clefcatch/score-view/messages';
import { Chip, ChipField } from './Chip';

const choices: [Instrument, string][] = [
    ['piano', 'Piano'],
    ['guitar', 'Guitar'],
    ['ukulele', 'Ukulele']
];

interface Props {
    value: Instrument;
    disabled?: boolean;
    onChange(value: Instrument): void;
}

export function InstrumentField({ value, disabled, onChange }: Props) {
    return (
        <ChipField label="Instrument" isChoice>
            {choices.map(([instrument, label]) => (
                <Chip key={instrument} role="radio" label={label} isChosen={instrument === value} disabled={disabled} onPress={() => onChange(instrument)} />
            ))}
        </ChipField>
    );
}
