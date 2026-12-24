// Corrects the grouping of staves into systems.
#pragma once

#include "clefcatch/engine.h"

namespace clefcatch {

/**
 * Most systems on a page are built alike. Where one differs, for instance
 * because a brace was missed, this changes it to match the others if possible.
 */
std::vector<System> repairSystems(const std::vector<System>& systems);

}  // namespace clefcatch
