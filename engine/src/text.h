// Finds and reads printed text, such as the title above the music.
#pragma once

#include <array>
#include <cctype>
#include <functional>
#include <opencv2/core.hpp>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "model.h"

namespace quavy {

/** Of a line of text, clockwise from the top left. */
using Corners = std::array<cv::Point2f, 4>;

struct FoundText {
    /** In UTF-8. */
    std::string text;
    /** How sure the model is, from 0 to 1. */
    double confidence = 0;
    Corners corners;
    /** The middle of the letter that each byte of the text belongs to, as a share of the length. */
    std::vector<double> places;
};

/** The parts of a text between its spaces or other separators, with their places in it. */
std::vector<std::pair<size_t, std::string>> wordsOf(const std::string& text, const char* separators = " ");

/** Whether a byte belongs to a letter, also to one with an accent. */
inline bool isLetter(unsigned char c) { return std::isalpha(c) || c >= 0x80; }

/** How many bytes of a text belong to letters. */
size_t lettersIn(const std::string& text);

/** Only the letters, as small ones. */
std::string lettersOf(const std::string& text);

/** With all kinds of dashes as hyphens between spaces. It has as many bytes, so that the places of letters stay right. */
std::string withPlainDashes(std::string text);

/** Loads its two models when they are needed first, and keeps them. They are small. */
class TextReader {
public:
    explicit TextReader(ModelLoader loader) : load(std::move(loader)) {}

    /**
     * Reads grey pictures with 8 bits per pixel, one after the other. Text that runs up or down
     * is left out. "isWanted" is asked before each line is read, because reading is slow. It and
     * "onFound" get the number of the picture.
     */
    void read(const std::vector<cv::Mat>& images, const std::function<bool(size_t, const Corners&)>& isWanted, const std::function<void(size_t, FoundText)>& onFound);

    /** All text in one picture. */
    std::vector<FoundText> read(const cv::Mat& image);

private:
    ModelLoader load;
    std::optional<Model> finder, reader;
    std::vector<std::string> alphabet;
};

}  // namespace quavy
