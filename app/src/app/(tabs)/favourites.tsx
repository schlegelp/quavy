import { byTitle, usePieces } from '../../library';
import { PieceList } from '../../PieceList';

export default function Favourites() {
    const pieces = usePieces();
    if (!pieces) return null;
    return <PieceList pieces={pieces.filter(p => p.favourite).sort(byTitle)} empty="Tap the star next to a piece in the library, and you will find it here." />;
}
