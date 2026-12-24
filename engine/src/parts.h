// Puts the staves of a page together into parts: one list of symbols per instrument.
#pragma once

#include <functional>

#include "clefcatch/engine.h"
#include "symbols.h"

namespace clefcatch {

using Part = std::vector<Symbol>;

/** read is called once for every staff, from the top to the bottom of the page. */
std::vector<Part> readParts(std::vector<System> systems, const std::function<Part(const Staff&, const std::vector<System>&)>& read);

}  // namespace clefcatch
