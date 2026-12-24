// Follows homr's vocabulary.py. The order must match the model exactly.
#include "symbols.h"

namespace clefcatch {

Vocabulary::Vocabulary() {
    const auto add = [](std::vector<std::string>& to, const std::string& prefix, const std::vector<std::string>& items) {
        for (const auto& i : items) to.push_back(prefix + i);
    };
    const auto numbers = [](int from, int to) {
        std::vector<std::string> result;
        for (int i = from; i <= to; i++) result.push_back(std::to_string(i));
        return result;
    };

    rhythm = {"PAD", "BOS", "EOS", "chord", "barline", "doublebarline", "bolddoublebarline", "repeatStart", "repeatEnd", "repeatEndStart",
              "voltaStart", "voltaStop", "voltaDiscontinue"};
    add(rhythm, "clef_F", numbers(3, 5));
    add(rhythm, "clef_C", numbers(1, 5));
    add(rhythm, "clef_G", numbers(1, 2));
    rhythm.push_back("clef_TAB5");
    add(rhythm, "keySignature_", numbers(-7, 7));
    add(rhythm, "timeSignature/", {"1", "2", "3", "4", "6", "8", "12", "16", "32", "48"});
    for (int i = 2; i <= 10; i++) rhythm.push_back("rest_" + std::to_string(i) + "m");
    std::vector<std::string> lengths;
    for (const char* base : {"0", "1", "2", "3", "4", "5", "6", "8", "10", "12", "16", "32", "64", "128"})
        for (const char* grace : {"", "G"})
            for (const char* dots : {"", ".", ".."}) lengths.push_back(std::string(base) + grace + dots);
    add(lengths, "", {"7", "11", "13", "18", "20", "21", "22", "24", "26", "28", "30", "34", "36", "40", "48", "56", "96"});
    add(rhythm, "note_", lengths);
    add(rhythm, "rest_", lengths);
    add(rhythm, "dynamic_", {"pppp", "ppp", "pp", "p", "mp", "mf", "f", "ff", "fff", "sfz", "sffz", "fp", "sf", "fz", "rf", "rfz", "sfp", "empty"});
    add(rhythm, "", {"clef_G2_8vb", "clef_G2_8va", "clef_F4_8vb", "clef_F4_8va", "octaveShift_8va", "octaveShift_8vb", "octaveShiftStop"});

    lift = {none, blank, "#", "##", "N", "b", "bb"};
    position = {none, "upper", "upper2", "lower", "lower2"};

    pitch = {none, blank};
    for (int octave = 9; octave >= 0; octave--)
        for (const char* step : {"B", "A", "G", "F", "E", "D", "C"}) pitch.push_back(step + std::to_string(octave));

    slur = {none, blank, "slurStart_slurStop", "slurStart", "slurStop"};
    for (const char* beam : {"beamStart", "beamContinue", "beamStop"}) {
        slur.push_back(beam);
        for (const char* s : {"slurStart_slurStop", "slurStart", "slurStop"}) slur.push_back(std::string(beam) + "_" + s);
    }

    articulation = {none, blank,
        "accent", "accent_accentStrong", "accent_arpeggiate", "accent_arpeggiate_fermata", "accent_arpeggiate_staccato", "accent_arpeggiate_tenuto",
        "accent_breathMark", "accent_breathMark_fermata", "accent_fermata", "accent_fermata_tremolo", "accent_staccatissimo", "accent_staccato",
        "accent_staccato_tenuto", "accent_staccato_tremolo", "accent_staccato_trill", "accent_tenuto", "accent_tremolo", "accent_trill",
        "accentStrong", "accentStrong_arpeggiate", "accentStrong_arpeggiate_fermata", "accentStrong_arpeggiate_staccato",
        "accentStrong_arpeggiate_tenuto", "accentStrong_breathMark", "accentStrong_breathMark_fermata", "accentStrong_fermata",
        "accentStrong_fermata_tremolo", "accentStrong_staccatissimo", "accentStrong_staccato", "accentStrong_staccato_tenuto",
        "accentStrong_staccato_tremolo", "accentStrong_staccato_trill", "accentStrong_tenuto", "accentStrong_tremolo", "accentStrong_trill",
        "arpeggiate", "arpeggiate_breathMark", "arpeggiate_fermata", "arpeggiate_fermata_staccato", "arpeggiate_fermata_tenuto",
        "arpeggiate_staccatissimo", "arpeggiate_staccatissimo_staccato", "arpeggiate_staccato", "arpeggiate_staccato_tenuto", "arpeggiate_tenuto",
        "arpeggiate_tremolo", "arpeggiate_trill", "breathMark", "breathMark_fermata", "breathMark_fermata_tenuto", "breathMark_staccato",
        "breathMark_tenuto", "breathMark_tremolo", "breathMark_trill", "fermata", "fermata_staccato", "fermata_tenuto", "fermata_tremolo",
        "fermata_trill", "fermata_turn", "mordent", "staccatissimo", "staccatissimo_staccato", "staccatissimo_staccato_tenuto",
        "staccatissimo_staccato_tenuto_trill", "staccatissimo_tenuto", "staccato", "staccato_tenuto", "staccato_tremolo", "staccato_trill",
        "staccato_turn", "tenuto", "tenuto_tremolo", "tenuto_trill", "tremolo", "trill", "trill_turn", "turn"};
    add(articulation, "dynamic_", {"piu", "dolce", "poco", "espress", "subito", "atempo", "leggiero", "pocopiu", "sempre"});
    add(articulation, "", {"accent_accentStrong_tremolo", "accent_arpeggiate_staccatissimo", "accent_fermata_trill",
                           "fermata_mordent_staccato_trill", "fermata_staccatissimo", "mordent_staccato", "mordent_trill"});
}

}  // namespace clefcatch
