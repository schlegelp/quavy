// Finds the staves among the pieces of staff line.
#pragma once

#include "clefcatch/engine.h"
#include "shapes.h"

namespace clefcatch {

/** Splits long, curved pieces of staff line into short, nearly straight ones. */
std::vector<Shape> splitWideFragments(const std::vector<Shape>& fragments);

/** Distance between staff lines, judged from the clefs. 0 if there are none. */
double unitFromClefs(const std::vector<Shape>& fragments, const std::vector<Shape>& clefs);

/** Staves from top to bottom. They may be curved and interrupted. */
std::vector<Staff> findStaves(std::vector<Shape> fragments, const std::vector<Shape>& clefs, const std::vector<Shape>& barLines,
                              const cv::Mat& staffMask, const cv::Mat& symbolMask);

}  // namespace clefcatch
