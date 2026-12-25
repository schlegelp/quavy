import { type ColorValue, Image } from 'react-native';
import folder from '../assets/icons/folder.png';
import library from '../assets/icons/library.png';
import starFull from '../assets/icons/star-full.png';
import star from '../assets/icons/star.png';

const icons = { folder, library, star, starFull };

export function Icon({ name, colour, size = 24 }: { name: keyof typeof icons; colour: ColorValue; size?: number }) {
    return <Image source={icons[name]} tintColor={colour} style={{ width: size, height: size }} />;
}
