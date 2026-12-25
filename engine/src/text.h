// Finds and reads printed text, such as the title above the music.
#pragma once

#include <array>
#include <opencv2/core.hpp>
#include <string>
#include <vector>

#include "model.h"

namespace quavy {

struct FoundText {
    /** In UTF-8. */
    std::string text;
    /** How sure the model is, from 0 to 1. */
    double confidence = 0;
    /** Clockwise from the top left. */
    std::array<cv::Point2f, 4> corners;
    /** The middle of the first letter of each word, as a share of the length. */
    std::vector<double> words;
};

/** Expects a grey picture with 8 bits per pixel. Text that runs up or down is left out. */
std::vector<FoundText> readText(const ModelLoader& load, const cv::Mat& image);

/** The same for several pictures. This loads the models only once. */
std::vector<std::vector<FoundText>> readTexts(const ModelLoader& load, const std::vector<cv::Mat>& images);

}  // namespace quavy
