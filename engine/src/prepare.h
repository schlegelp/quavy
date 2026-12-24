// Getting a photo ready for the segmentation model.
#pragma once

#include <opencv2/core.hpp>

namespace clefcatch {

/** Cuts off what surrounds the paper. Sets origin to the top left corner of the result. */
cv::Mat cropToPaper(const cv::Mat& photo, cv::Point& origin);

/** Scales to 1920 pixels wide, exactly like the Pillow library, which homr uses. */
cv::Mat scaleToModelWidth(const cv::Mat& image);

/** Converts to grey and evens out the contrast. */
cv::Mat evenOutContrast(const cv::Mat& image);

}  // namespace clefcatch
