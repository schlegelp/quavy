import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { type Piece, photosOf } from './library';
import { placeUpright, turnsOf } from './photos';
import { makeStyles } from './theme';

/** The top of the first photo, where the title and composer usually are. */
export function PhotoPreview({ piece, onPress }: { piece: Piece; onPress(): void }) {
    const styles = useStyles();
    const [wide, setWide] = useState(0);
    // Most photos have this shape, so that they seldom have to be drawn twice.
    const [size, setSize] = useState({ width: 3, height: 4 });
    const [isMissing, setMissing] = useState(false);
    const [photo] = photosOf(piece);
    // The others can still be there.
    if (!photo || (isMissing && piece.scan!.photos === 1)) return null;
    const turns = turnsOf(piece.scan?.turns?.[0], size.width, size.height);
    const { tall, ...place } = placeUpright(size, turns, wide);
    const count = piece.scan!.photos;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={count > 1 ? `Show ${count} photos` : 'Show the whole photo'}
            onPress={onPress}
            onLayout={event => setWide(event.nativeEvent.layout.width)}
            style={styles.frame}
        >
            {wide > 0 && !isMissing && (
                <Image
                    source={{ uri: photo.uri }}
                    // Photos have far more pixels than the screen.
                    resizeMethod="resize"
                    onLoad={({ nativeEvent: { source } }) => source && setSize({ width: source.width, height: source.height })}
                    onError={() => setMissing(true)}
                    style={[styles.photo, place, { transform: [{ rotate: `${turns * 90}deg` }] }]}
                />
            )}
            <View style={styles.hint}>
                <Text style={styles.hintText}>{count > 1 ? `Show ${count} photos` : 'Show whole photo'}</Text>
            </View>
        </Pressable>
    );
}

const useStyles = makeStyles(colours => ({
    frame: { height: 200, borderRadius: 10, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.panel, overflow: 'hidden' },
    photo: { position: 'absolute' },
    hint: { position: 'absolute', right: 8, bottom: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(28, 28, 30, 0.75)' },
    hintText: { fontSize: 14, color: colours.onFill }
}));
