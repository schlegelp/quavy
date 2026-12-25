// Note heads and bar lines.
#pragma once


#include "quavy/engine.h"
#include "shapes.h"

namespace quavy {

/** The first stem that touches each note head. */
std::vector<Shape> stemsOf(const std::vector<Shape>& heads, const std::vector<Shape>& stems);

/** Keeps the upright lines that are long and thin enough to be bar lines. */
std::vector<Shape> pickBarLines(const std::vector<Shape>& lines, double unit);

void addBarLines(std::vector<Staff>& staves, const std::vector<Shape>& barLines);

}  // namespace quavy
