// Cuts out one staff, straightens it, and scales it for the note-reading model.
#pragma once

#include <functional>

#include "clefcatch/engine.h"

namespace clefcatch {

struct StaffImage {
    static constexpr int width = 1280, height = 256;

    /** Grey picture of the straightened staff. */
    cv::Mat image;
    /** The staff in the coordinates of this picture. */
    Staff staff;
    /** From this picture back to the page image. */
    std::function<cv::Point2d(cv::Point2d)> toPage;
};

/** The other staves of the page limit how much is cut out above and below. */
StaffImage flattenStaff(const Staff& staff, const std::vector<System>& systems, const cv::Mat& page);

}  // namespace clefcatch
