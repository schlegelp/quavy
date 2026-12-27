// Bars in which nothing is printed, not even a rest.
#pragma once

#include <vector>

#include "quavy/engine.h"
#include "symbols.h"

namespace quavy {

/**
 * Writes a rest into every blank bar of one staff. Otherwise such a bar would get lost, and the
 * staff would run ahead of the others. The staff has to be in the coordinates of the symbols.
 */
std::vector<Symbol> fillBlankBars(const std::vector<Symbol>& symbols, const Staff& staff);

}  // namespace quavy
