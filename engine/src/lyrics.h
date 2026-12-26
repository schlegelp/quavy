// The words of a song, printed below a staff.
#pragma once

#include <string>
#include <vector>

#include "model.h"
#include "quavy/engine.h"

namespace quavy {

struct Syllable {
    /** In UTF-8, without hyphens. */
    std::string text;
    /** Counted from 1. */
    int verse = 1;
    /** Whether the word began before, and whether it goes on after this syllable. */
    bool continues = false, goesOn = false;
    /** Its middle, and the middle of its first letter. */
    double x = 0, left = 0;
    /** The distance between two staff lines there. */
    double unit = 1;
    /** The middle of the staff above it. */
    double staffY = 0;
    int page = 0;
    /** Syllables with the same number stand below the same staff. */
    int row = 0;
};

/** The words below each staff that can have some, from left to right and one verse after the other. All places are in the picture of the page. */
std::vector<Syllable> readLyrics(const ModelLoader& load, const cv::Mat& page, const std::vector<System>& systems);

}  // namespace quavy
