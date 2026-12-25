// Cuts out what is printed above a staff.
#pragma once

#include "quavy/engine.h"

namespace quavy {

struct Strip {
    /** As wide as the page, and straightened. Empty if there is no room above the staff. */
    cv::Mat image;
    /** Where the top line of the staff is in this picture. */
    double level = 0;
};

/** The heights of the top or bottom line of a staff at each pixel column. Beyond its ends, the line goes on straight. */
std::vector<double> lineAlong(const Staff& staff, int columns, bool top);

/** "height" pixels, down to one space into the staff. */
Strip cutAbove(const cv::Mat& page, const Staff& staff, int height);

}  // namespace quavy
