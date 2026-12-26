// The words of a song, printed below a staff.
#pragma once

#include <string>
#include <vector>

#include "quavy/engine.h"
#include "text.h"

namespace quavy {

struct Syllable {
    /** In UTF-8, without hyphens. */
    std::string text;
    /** Counted from 1. */
    int verse = 1;
    /** Whether the word goes on after this syllable. */
    bool goesOn = false;
    /** Its middle, and the middle of its first letter. */
    double x = 0, left = 0;
    /** The distance between two staff lines there. */
    double unit = 1;
    /** The staff above it, as in Symbol, and which of its hands: 1 or 2. */
    int staffNumber = 0, hand = 1;
};

/** The words below each staff that can have some, from left to right and one verse after the other. All places are in the picture of the page, and staves are counted from its first one. */
std::vector<Syllable> readLyrics(TextReader& reader, const cv::Mat& page, const std::vector<System>& systems);

/** Leaves out all of them if there are only a few on the pages of a whole piece. Then they are something else. */
void checkLyrics(std::vector<Syllable>& syllables);

}  // namespace quavy
