// Runs the model that reads the music on one staff.
#pragma once

#include "model.h"
#include "symbols.h"

namespace clefcatch {

/** Expects the picture from flattenStaff(). */
std::vector<Symbol> readStaff(Model& encoder, Model& decoder, const cv::Mat& image);

}  // namespace clefcatch
