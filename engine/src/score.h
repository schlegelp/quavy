// Turns the symbols of each part into bars, voices and beams, and writes MusicXML.
#pragma once

#include <string>

#include "parts.h"

namespace clefcatch {

std::string toMusicXml(const std::vector<Part>& parts);

}  // namespace clefcatch
