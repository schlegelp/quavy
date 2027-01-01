// Names of chords printed above the music, such as "Am7" or "D/F#".
#pragma once

#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "text.h"
#include "quavy/engine.h"

namespace quavy {

struct ChordName {
    /** A step from A to G, and 1 for sharp or -1 for flat. */
    using Tone = std::pair<char, int>;
    Tone root;
    /** Named as in MusicXML, such as "minor-seventh". "none" where nothing is to be played. */
    std::string kind;
    /** What is printed after the root, such as "m7". */
    std::string text;
    std::optional<Tone> bass;
};

struct PrintedChord {
    ChordName name;
    /** The middle of its first letter. */
    double x = 0;
    /** The distance between two staff lines there. */
    double unit = 1;
    /** Where the staff below it begins and ends. */
    double left = 0, right = 0;
    /** Only a letter and a number, such as "C5". */
    bool isNumbered = false;
    /** The staves that are played together have the same number. */
    int system = 0;
};

/** Empty if this is no name of a chord. */
std::optional<ChordName> parseChordName(const std::string& text);

/** The names above the top staff of each system, with their places in the picture of the page. */
std::vector<std::vector<PrintedChord>> readChordNames(TextReader& reader, const cv::Mat& page, const std::vector<System>& systems);

/** Looks at all names of a piece, in their order. Removes what is something else, and understands German names, in which B is H. */
void checkChordNames(std::vector<PrintedChord>& names);

/** Understands German names, in which B is H. Needs all names of a piece. */
void translateGermanNames(const std::vector<ChordName*>& names);

}  // namespace quavy
