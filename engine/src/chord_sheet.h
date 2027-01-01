// Pages without staves: the words of a song with the names of chords above them, as in many songbooks for guitar and ukulele.
#pragma once

#include <memory>
#include <opencv2/core.hpp>
#include <optional>
#include <string>
#include <vector>

#include "chord_names.h"
#include "quavy/engine.h"
#include "text.h"

namespace quavy {

/** What stands in a line of chords or in the words below it. */
struct SheetItem {
    enum Kind { BarLine, Chord, Word } kind = Word;
    /** The column where it begins, in the picture that was read. */
    double x = 0;
    /** Of a chord: first in the same picture, and on the photo once the page has been read. */
    cv::Point2d place;
    ChordName name{};
    /** For words. */
    std::string text;
    bool goesOn = false;
    int verse = 1;
};

struct SheetRow {
    /** From left to right. */
    std::vector<SheetItem> items;
    /** Such as "Chorus", if it begins here. */
    std::string label;
};

struct ChordSheet {
    std::vector<SheetRow> rows;
    /** The text above the first row. */
    Heading heading;
};

/** Expects a grey image with black on white. Nothing if there are too few chords for a song. */
std::optional<ChordSheet> readChordSheet(TextReader& reader, const cv::Mat& image);

/**
 * Writes the pages of one song as MusicXML with two parts: the chords, and rests with the words. The score view
 * makes the strums and the diagrams from it. The places in the sheets must be those on the photos. A null stands for a
 * page with something else, such as a cover.
 */
std::string toMusicXml(const std::vector<std::shared_ptr<const ChordSheet>>& pages);

}  // namespace quavy
