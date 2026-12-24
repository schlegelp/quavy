// A score as MusicXML sees it: parts, bars, and notes that know when they start.
#pragma once

#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

#include "parts.h"

namespace clefcatch::xml {

struct Pitch {
    char step = 'C';
    std::string octave;
    /** 1 for sharp, -1 for flat. */
    std::optional<int> alter;
    bool operator==(const Pitch&) const = default;
};

struct Slur {
    bool starts = false;
    int number = 1;
    bool operator==(const Slur&) const = default;
};

/** Times are counted in divisions from the start of the bar. */
struct Note {
    int staff = 1, voice = 1;
    std::optional<Pitch> pitch;  // none for a rest
    bool isChord = false, isGrace = false, isBarRest = false;
    int start = 0;
    std::optional<int> duration;
    /** 1 for whole, 4 for quarter and so on, 0 if not written. */
    int kind = 0;
    int dots = 0;
    std::optional<int> accidental;
    int actual = 1, normal = 1;
    /** Staff and voice as the model saw it, such as upper2. Empty for rests that fill a bar. */
    std::string position;
    std::string beamState;
    std::vector<std::pair<int, std::string>> beams;
    std::string stem;
    bool tremolo = false;
    std::vector<std::string> ties, tuplets, ornaments, articulations, direct;
    std::vector<Slur> slurs;
    std::optional<cv::Point> onPhoto;
    int page = 0;

    int end() const { return start + duration.value_or(0); }
    bool isRest() const { return !pitch; }
    bool isSecondVoice() const { return position.ends_with("2"); }
};

struct Clef { int time, staff; char sign, line; int octaves; };
struct Key { int time, fifths; };
struct Time { int time; int beats, beatType; };
struct LongRest { int time, bars; };
struct StaffShown { int time, staff; bool shown; };
struct Dynamics { int time, staff; std::vector<std::pair<std::string, std::string>> marks; };
struct OctaveShift { int time, staff; std::string type, placement; };
struct NewSystem { int time; };
struct Barline {
    int time;
    bool left;
    std::string style, repeat;
    std::optional<std::pair<std::string, int>> ending;
};
using Item = std::variant<Note, Clef, Key, Time, LongRest, StaffShown, Dynamics, OctaveShift, NewSystem, Barline>;

struct Bar {
    int number = 1;
    std::vector<Item> items;
    /** Added for a rest over several bars. */
    bool isFiller = false;

    std::vector<Note*> notes();
    /** The notes, with the notes of a chord together. */
    std::vector<std::vector<Note*>> chords();
    /** When the last note ends. */
    int end();
    Barline& barline(bool left);
};

struct Part {
    bool twoStaves = false;
    int divisions = 1;  // per quarter note
    std::vector<Bar> bars;
};

/** Lays the symbols of one part out into bars. */
Part layOut(const clefcatch::Part& symbols, bool twoStaves);

/** Completes voices, ties, accidentals, stems, beams and tuplets. */
void complete(Part& part);

/** If the piece starts with an incomplete bar, shortens the rests of silent parts to match. */
void shortenPickupRests(std::vector<Part>& parts);

std::string write(std::vector<Part>& parts);

inline int voiceNumber(int staff, int layer) { return (staff - 1) * 4 + layer + 1; }

}  // namespace clefcatch::xml
