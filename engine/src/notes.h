// Note heads and bar lines.
#pragma once

#include <optional>

#include "clefcatch/engine.h"
#include "shapes.h"

namespace clefcatch {

struct HeadWithStem {
    Shape head;
    std::optional<Shape> stem;
};

/** Pairs note heads with stems. This also tells stems and bar lines apart. */
std::vector<HeadWithStem> pairWithStems(std::vector<Shape> heads, const std::vector<Shape>& stems);

/** Keeps the upright lines that are long and thin enough to be bar lines. */
std::vector<Shape> pickBarLines(const std::vector<Shape>& lines, double unit);

void addBarLines(std::vector<Staff>& staves, const std::vector<Shape>& barLines);
void addNotes(std::vector<Staff>& staves, const std::vector<HeadWithStem>& heads, const cv::Mat& headMask);

}  // namespace clefcatch
