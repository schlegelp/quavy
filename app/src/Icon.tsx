import { type ColorValue, Image } from 'react-native';
import folder from '../assets/icons/folder.png';
import guitar from '../assets/icons/guitar.png';
import library from '../assets/icons/library.png';
import piano from '../assets/icons/piano.png';
import settings from '../assets/icons/settings.png';
import starFull from '../assets/icons/star-full.png';
import star from '../assets/icons/star.png';
import ukulele from '../assets/icons/ukulele.png';

const icons = { folder, guitar, library, piano, settings, star, starFull, ukulele };

interface Props {
    name: keyof typeof icons;
    colour: ColorValue;
    size?: number;
    /** For screen readers, if no text says the same. */
    label?: string;
}

export function Icon({ name, colour, size = 24, label }: Props) {
    return <Image source={icons[name]} accessibilityLabel={label} tintColor={colour} style={{ width: size, height: size }} />;
}
