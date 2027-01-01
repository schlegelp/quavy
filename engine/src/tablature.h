// Special to sheet music for guitar and ukulele.
#pragma once

#include "quavy/engine.h"

namespace quavy {

/** Removes staves that are really tablature or chord diagrams. homr's method takes those for staves with notes. */
void removeTablature(Page& page);

/** The page with the chord diagrams beside the staves painted over, because their dots look like notes. The same image if there are none. */
cv::Mat withoutDiagrams(const cv::Mat& image, const std::vector<System>& systems);

}  // namespace quavy
