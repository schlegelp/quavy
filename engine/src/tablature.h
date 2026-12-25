// Special to sheet music for guitar and ukulele.
#pragma once

#include "clefcatch/engine.h"

namespace clefcatch {

/** Removes tablature and chord diagrams, which homr's method takes for staves with notes. */
void removeTablature(Page& page);

}  // namespace clefcatch
