// Decides which staves belong together, with two small neural networks.
#pragma once

#include "clefcatch/engine.h"
#include "model.h"

namespace clefcatch {

struct Masks;

/** Joins staves that are pieces of one staff, side by side. */
std::vector<Staff> joinPieces(Model& model, const std::vector<Staff>& staves, const Masks& masks, const cv::Mat& grey);

/** Groups staves into systems and pairs of staves into grand staves. */
std::vector<System> groupStaves(Model& model, const std::vector<Staff>& staves, const Masks& masks, const cv::Mat& grey);

/** Joins two staves into a grand staff, at the places where both were measured. */
Staff mergeAtSharedPlaces(const Staff& upper, const Staff& lower);

}  // namespace clefcatch
