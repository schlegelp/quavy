// Labels every pixel of the page: staff line, note head, clef and so on.
#pragma once

#include <opencv2/core.hpp>

#include "model.h"

namespace clefcatch {

/** Returns a PixelClass for every pixel of a grey image. */
cv::Mat segment(Model& model, const cv::Mat& grey);

/** The segmentation split into one 0/1 image per class. */
struct Masks {
    cv::Mat staff, symbols, stemsRests, noteHeads, clefsKeys;
};

/**
 * Splits the classes and blanks out noisy areas, such as fabric beside the
 * page, in the masks and in the grey image.
 */
Masks splitClasses(const cv::Mat& classes, cv::Mat& grey);

}  // namespace clefcatch
