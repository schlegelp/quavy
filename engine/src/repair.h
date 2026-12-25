// Corrects the grouping of staves into systems.
#pragma once

#include <memory>
#include <vector>

#include "clefcatch/engine.h"

namespace clefcatch {

/**
 * Most systems on a page are built alike. Where one differs, for instance
 * because a brace was missed, this changes it to match the others if possible.
 */
std::vector<System> repairSystems(const std::vector<System>& systems);

/** The upper and lower staff of a grand staff. Empty if it has none. */
std::vector<std::shared_ptr<const Staff>> split(const Staff& staff);

}  // namespace clefcatch
