// The musical symbols that the note-reading model produces.
#pragma once

#include <opencv2/core.hpp>
#include <optional>
#include <string>
#include <vector>

#include "fraction.h"

namespace quavy {

/** Marks a property that a symbol doesn't have, such as the pitch of a bar line. */
inline const std::string none = ".";
/** Marks a property that is not set, such as a note without accidental. */
inline const std::string blank = "_";

struct Duration {
    /** In whole notes, with dots and tuplets worked in. 0 for grace notes. */
    Fraction length;
    int dots = 0;
    /** 3 and 2 for a triplet: three notes in the time of two. 1 and 1 otherwise. */
    int actual = 1, normal = 1;
    /** The printed kind: 1 for a whole note, 4 for a quarter and so on. 0 for a rest that fills the bar. */
    int kind = 1;
};

struct Symbol {
    /** Kind and length, for example note_4, rest_8., clef_G2, barline. */
    std::string rhythm;
    std::string pitch = none, lift = none, articulation = none, slur = none;
    /** upper, upper2, lower or lower2: the staff, and the second voice on it. */
    std::string position = none;
    /** Roughly where the symbol is, in the staff picture. */
    std::optional<cv::Point2d> place = {};
    /** The same place on the photo. */
    std::optional<cv::Point2d> onPhoto = {};
    /** Which photo that is, counted from 0. */
    int page = 0;
    /** Counts the rows of staves, over all pages once they are joined. */
    int system = -1;
    /** The number of its staff, counted over all pages once they are joined. The two staves of a grand staff count as one. */
    int staffNumber = -1;
    /** How sure the model was of the length, the pitch and the sharp or flat, whichever was least, from 0 to 1. */
    double confidence = 1;

    bool is(const char* prefix) const { return rhythm.starts_with(prefix); }
    bool isTimed() const { return is("note") || is("rest"); }
    /** Also a rest that fills the bar, however long that is. */
    bool isNoteOrRest() const { return isTimed() || is("measureRest"); }
    bool isGrace() const { return rhythm.find('G') != std::string::npos; }
    /** Notes and rests, but not grace notes. */
    bool takesTime() const { return isTimed() && !isGrace(); }
    bool isBarline() const { return rhythm.find("barline") != std::string::npos || rhythm.find("repeat") != std::string::npos; }
    /** A rest over several bars. */
    bool isMultiRest() const { return is("rest_") && rhythm.ends_with("m"); }
    bool isLower() const { return position.starts_with("lower"); }
    /** Only for notes and rests. */
    Duration duration() const;
    /** Only for key signatures. The number of sharps, or below 0, of flats. */
    int fifths() const { return std::stoi(rhythm.substr(rhythm.find('_') + 1)); }
    /** All properties in one line. */
    std::string text() const;
};

/** Symbols that start at the same time. */
using Chord = std::vector<Symbol>;

/** The model writes the word "chord" between symbols that belong together. */
std::vector<std::vector<size_t>> chordIndices(const std::vector<Symbol>& symbols);
std::vector<Chord> toChords(const std::vector<Symbol>& symbols);
std::vector<Symbol> fromChords(const std::vector<Chord>& chords);

/** A rest that fills the bar, for each staff. */
Chord barRest(bool grand);

bool hasLowerStaff(const std::vector<Symbol>& symbols);

/** Fixes typical mistakes of the model in one part of a page. */
std::vector<Symbol> cleanUp(const std::vector<Symbol>& symbols);

/** Clefs, keys and time signatures are printed on every line. Keeps only the changes. */
std::vector<Symbol> withoutRepeatedSigns(const std::vector<Symbol>& symbols);

/** Finds triplets that are printed without a 3 and were read as plain notes. */
std::vector<Symbol> restoreTriplets(std::vector<Symbol> symbols);

/** The words that the model knows, in the order of its outputs. */
struct Vocabulary {
    std::vector<std::string> rhythm, pitch, lift, articulation, slur, position;
    Vocabulary();
};

}  // namespace quavy
