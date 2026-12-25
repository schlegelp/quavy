// The text above the first staff.
#pragma once

#include "clefcatch/engine.h"
#include "model.h"

namespace clefcatch {

Heading readHeading(Model& finder, Model& reader, const Page& page);

}  // namespace clefcatch
