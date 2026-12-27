// A score as MusicXML sees it: parts, bars, and notes that know when they start.
#pragma once

#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

#include "chord_names.h"
#include "lyrics.h"
#include "parts.h"

namespace quavy::xml {

struct Pitch {
    char step = 'C';
    std::string octave;
    /** 1 for sharp, -1 for flat. */
    std::optional<int> alter;
    bool operator==(const Pitch&) const = default;
};

/** One syllable below a note. */
struct Lyric {
    /** Counted from 1. */
    int verse = 1;
    std::string text;
    /** Whether the word began before, and whether it goes on after this syllable. */
    bool continues = false, goesOn = false;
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
    bool tieStarts = false, tieStops = false, slurStarts = false, slurStops = false, tupletStarts = false, tupletStops = false;
    std::vector<std::string> ornaments, articulations, direct;
    std::vector<Lyric> lyrics;
    std::optional<cv::Point> onPhoto;
    int page = 0;
    /** The model was not sure of it, so the user should look at it. */
    bool isUncertain = false;
    /** As in PrintedChord. */
    int system = -1;
    /** As in Symbol. */
    int staffNumber = -1;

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
struct Harmony { int time; ChordName name; };
struct Barline {
    int time;
    bool left;
    std::string style, repeat;
    std::optional<std::pair<std::string, int>> ending;
};
using Item = std::variant<Note, Clef, Key, Time, LongRest, StaffShown, Dynamics, OctaveShift, NewSystem, Harmony, Barline>;

struct Bar {
    int number = 1;
    std::vector<Item> items;
    /** Added for a rest over several bars. */
    bool isFiller = false;

    std::vector<Note*> notes();
    /** The notes, with the notes of a chord together. */
    std::vector<std::vector<Note*>> chords();
    /** When the last note ends. */
    int end() const;
    Barline& barline(bool left);
};

struct Part {
    bool twoStaves = false;
    int divisions = 1;  // per quarter note
    std::vector<Bar> bars;
};

/** Lays the symbols of one part out into bars. */
Part layOut(const quavy::Part& symbols);

/** Completes voices, ties, accidentals, stems, beams and tuplets. */
void complete(Part& part);

/** If the piece starts with an incomplete bar, shortens the rests of silent parts to match. */
void shortenPickupRests(std::vector<Part>& parts);

/** Writes the names of chords into the parts. The places of the names and of the notes have to be on the same photo. */
void placeChords(std::vector<Part>& parts, const std::vector<PrintedChord>& names);

/** Writes syllables below the notes that they belong to. Their places have to be on the same photo. */
void placeLyrics(std::vector<Part>& parts, const std::vector<Syllable>& syllables);

std::string write(const std::vector<Part>& parts);

}  // namespace quavy::xml
