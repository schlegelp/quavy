// Finds and reads printed text, such as the title above the music.
#pragma once

#include <array>
#include <functional>
#include <opencv2/core.hpp>
#include <string>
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

/** The parts of a text between its spaces, with their places in it. */
std::vector<std::pair<size_t, std::string>> wordsOf(const std::string& text);

/** Expects a grey picture with 8 bits per pixel. Text that runs up or down is left out. */
std::vector<FoundText> readText(const ModelLoader& load, const cv::Mat& image);

/**
 * The same for several pictures, one after the other. This loads the models only once.
 * "isWanted" is asked before each line is read, because reading is slow. It and "onFound" get the number of the picture.
 */
void readTexts(const ModelLoader& load, const std::vector<cv::Mat>& images, const std::function<bool(size_t, const Corners&)>& isWanted, const std::function<void(size_t, FoundText)>& onFound);

}  // namespace quavy
