import { Text, View } from 'react-native';
import { hasEmptyPages, isUnclear, type Piece } from './library';
import { useShareRead } from './reader';
import { makeStyles, useTexts } from './theme';

/** Such as "page 2" or "pages 1, 2 and 4". */
export const pagesText = (pages: number[]) => (pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, -1).join(', ')} and ${pages.at(-1)}`);

/** How far the reading of a scanned piece is, or that it went badly. */
export function ReadingStatus({ piece }: { piece: Piece }) {
    const styles = useStyles();
    const texts = useTexts();
    const share = useShareRead(piece.id);
    if (isUnclear(piece)) return <Text style={styles.problem}>The photo was hard to read</Text>;
    if (hasEmptyPages(piece)) return <Text style={texts.quiet}>No notes found on {pagesText(piece.scan!.empty!)}</Text>;
    if (!piece.unread) return null;
    if (piece.unread.problem) return <Text style={styles.problem}>Could not read the music</Text>;
    if (share === null) return <Text style={texts.quiet}>Waiting to be read</Text>;
    const percent = Math.round(share * 100);
    return (
        <View style={styles.reading}>
            <Text style={texts.quiet}>Reading the music… {percent}%</Text>
            <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
                <View style={[styles.bar, { width: `${percent}%` }]} />
            </View>
        </View>
    );
}

const useStyles = makeStyles(colours => ({
    reading: { gap: 6 },
    problem: { fontSize: 14, color: colours.accent },
    track: { height: 4, borderRadius: 2, backgroundColor: colours.line, overflow: 'hidden' },
    bar: { height: 4, backgroundColor: colours.accent }
}));
