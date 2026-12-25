// Turns the symbols of each part into bars, voices and beams, and writes MusicXML.
#pragma once

#include <string>

#include "chord_names.h"
#include "parts.h"

namespace quavy {

std::string toMusicXml(const std::vector<Part>& parts, const std::vector<PrintedChord>& chords = {});

}  // namespace quavy
