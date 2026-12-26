// Cuts out what is printed above or below a staff.
#pragma once

#include "quavy/engine.h"

namespace quavy {

struct Strip {
    /** As wide as the page, and straightened. Empty if there is no room above the staff. */
    cv::Mat image;
    /** Where the top line of the staff is in this picture. */
    double level = 0;
};

/** The heights of one line of a staff at each pixel column, counted from the top one. Beyond its ends, the line goes on straight. */
std::vector<double> lineAlong(const Staff& staff, int columns, size_t line);
inline size_t bottomLine(const Staff& staff) { return staff.grid.front().y.size() - 1; }

/** "height" pixels, down to one space into the staff. */
Strip cutAbove(const cv::Mat& page, const Staff& staff, int height);

/** What is below a line with these heights, from half a space above it. "level" is then the height of that line. */
Strip cutBelow(const cv::Mat& page, const std::vector<double>& line, double unit, int height);

}  // namespace quavy
