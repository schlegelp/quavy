// Cuts out what is printed above or below a staff.
#pragma once

#include "quavy/engine.h"

namespace quavy {

struct Strip {
    /** As wide as the page, and straightened. Empty if there is no room. */
    cv::Mat image;
    /** Where the line of the staff is that it was cut along. */
    double level = 0;
};

/** The heights of the top or bottom line of a staff at each pixel column. Beyond its ends, the line goes on straight. */
std::vector<double> lineAlong(const Staff& staff, int columns, bool top);

/** The usual distance from the bottom line of a staff to the top line of the one below. */
double roomBetween(const Staff& upper, const Staff& lower, int columns);

/** "height" pixels, down to one space into the staff. */
Strip cutAbove(const cv::Mat& page, const Staff& staff, int height);

/** "height" pixels, from half a space above the bottom line. */
Strip cutBelow(const cv::Mat& page, const Staff& staff, int height);

}  // namespace quavy
