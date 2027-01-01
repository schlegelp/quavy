// Special to sheet music for guitar and ukulele.
#pragma once

#include "quavy/engine.h"

namespace quavy {

/** Removes tablature and chord diagrams, which homr's method takes for staves with notes. */
void removeTablature(Page& page);

/** The page without the chord diagrams between the staves. Their dots look like notes. */
cv::Mat withoutDiagrams(const cv::Mat& image, const std::vector<System>& systems);

}  // namespace quavy
