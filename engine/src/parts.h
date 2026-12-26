// Puts the staves of a page together into parts: one list of symbols per instrument.
#pragma once

#include <functional>

#include "quavy/engine.h"
#include "symbols.h"

namespace quavy {

using Part = std::vector<Symbol>;

/** "read" is called once for every staff, from the top to the bottom of the page. It also gets all systems, which may have been divided, and the number of this one. */
std::vector<Part> readParts(std::vector<System> systems, const std::function<Part(const Staff&, const std::vector<System>&, size_t)>& read);

/** Puts the pages of a piece together. A part that is missing on a page gets rests there. */
std::vector<Part> joinPages(const std::vector<std::vector<Part>>& pages);

}  // namespace quavy
