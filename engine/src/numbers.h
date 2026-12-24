// Reads time signatures and the numbers above rests that last several bars.
#pragma once

#include "flatten.h"
#include "model.h"
#include "symbols.h"

namespace clefcatch {

/**
 * The note-reading model sees only the lower number of a time signature, and
 * can't count the bars of a long rest. A small second model reads both.
 */
std::vector<Symbol> readNumbers(Model& model, const StaffImage& staff, std::vector<Symbol> symbols);

}  // namespace clefcatch
