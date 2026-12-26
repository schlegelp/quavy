// Finds the note for each syllable, from its place and from the order of both.
#include <algorithm>
#include <cmath>
#include <map>
#include <tuple>
#include <utility>

#include "bars.h"
#include "maths.h"

namespace quavy::xml {
namespace {

/** Notes of one staff that begin together, or a rest. */
struct Event {
    /** The one that gets the words. */
    Note* note = nullptr;
    /** On the photo. */
    double x = 0;
    /** What it costs to put a syllable here, in spaces of the staff. */
    double cost = 0;
};

/** Notes stand from left to right. If one does not, its place was read wrong, and is somewhere between the others. */
void repairPlaces(std::vector<Event>& events) {
    std::vector<double> xs;
    for (const auto& e : events) xs.push_back(e.x);
    const auto right = longestRise(xs);
    if (right.size() < 2) return;
    for (size_t i = 1; i < right.size(); i++) {
        const size_t from = right[i - 1], to = right[i];
        for (size_t k = from + 1; k < to; k++) events[k].x = xs[from] + (xs[to] - xs[from]) * static_cast<double>(k - from) / static_cast<double>(to - from);
    }
    const double usual = (xs[right.back()] - xs[right.front()]) / static_cast<double>(right.back() - right.front());
    for (size_t k = 0; k < right.front(); k++) events[k].x = xs[right.front()] - usual * static_cast<double>(right.front() - k);
    for (size_t k = right.back() + 1; k < events.size(); k++) events[k].x = xs[right.back()] + usual * static_cast<double>(k - right.back());
}

/** The part that a staff of the pages belongs to. */
const Part* partWith(std::vector<Part>& parts, int staffNumber) {
    for (auto& part : parts)
        for (auto& bar : part.bars)
            for (const Note* n : bar.notes())
                if (n->staffNumber == staffNumber && n->onPhoto) return &part;
    return nullptr;
}

/** The notes and rests of the staff above a syllable. */
std::vector<Event> eventsAbove(std::vector<Part>& parts, const Syllable& syllable) {
    std::vector<Event> events;
    bool isSlurred = false;
    for (auto& part : parts) {
        for (auto& bar : part.bars) {
            std::map<int, std::vector<Note*>> byTime;
            for (Note* n : bar.notes())
                if (n->staffNumber == syllable.staffNumber && n->staff == syllable.hand && n->onPhoto && !n->isGrace) byTime[n->start].push_back(n);
            for (auto& [time, notes] : byTime) {
                const bool hasNotes = std::any_of(notes.begin(), notes.end(), [](const Note* n) { return !n->isRest(); });
                if (hasNotes) std::erase_if(notes, [](const Note* n) { return n->isRest(); });
                sortBy(notes, [](const Note* n) { return std::pair(n->voice, n->isChord); });
                std::vector<double> places;
                bool starts = false, stops = false, isHeld = true;
                for (const Note* n : notes) {
                    places.push_back(n->onPhoto->x);
                    starts |= n->slurStarts;
                    stops |= n->slurStops;
                    isHeld &= n->tieStops;
                }
                // A syllable can last for several notes. Words over a rest are spoken or shouted.
                if (!isHeld) events.push_back({notes.front(), median(places), !hasNotes ? 2 : isSlurred ? 0.7 : 0});
                isSlurred = starts || (isSlurred && !stops);
            }
        }
    }
    repairPlaces(events);
    return events;
}

/** The note for each syllable, or null. Both stay in their order. */
std::vector<Note*> match(const std::vector<Syllable>& syllables, const std::vector<Event>& events) {
    // Further away than this, in spaces of the staff, it belongs to something else.
    constexpr double most = 6;
    const size_t n = syllables.size(), m = events.size();
    std::vector<std::vector<double>> costs(n + 1, std::vector<double>(m + 1));
    const auto cost = [&](size_t i, size_t k) {
        const Syllable& s = syllables[i];
        // In the middle below its note, or beginning there if it lasts for several.
        return std::min(std::abs(s.x - events[k].x), std::abs(s.left - events[k].x) + 0.4 * s.unit) / s.unit + events[k].cost;
    };
    for (size_t i = 1; i <= n; i++) {
        costs[i][0] = static_cast<double>(i) * most;
        for (size_t k = 1; k <= m; k++) costs[i][k] = std::min({costs[i - 1][k - 1] + cost(i - 1, k - 1), costs[i][k - 1], costs[i - 1][k] + most});
    }
    std::vector<Note*> result(n, nullptr);
    for (size_t i = n, k = m; i > 0 && k > 0;) {
        if (costs[i][k] == costs[i][k - 1]) k--;
        else if (costs[i][k] == costs[i - 1][k] + most) i--;
        else result[--i] = events[--k].note;
    }
    return result;
}

}  // namespace

void placeLyrics(std::vector<Part>& parts, const std::vector<Syllable>& syllables) {
    /** By part, hand and verse: whether a word is not complete yet. It can go on in the next line of music. */
    std::map<std::tuple<const Part*, int, int>, bool> isOpen;
    for (auto first = syllables.begin(); first != syllables.end();) {
        const auto end = std::find_if(first, syllables.end(), [&](const Syllable& s) { return s.staffNumber != first->staffNumber || s.hand != first->hand || s.verse != first->verse; });
        const std::vector<Syllable> verse(first, end);
        first = end;
        const auto notes = match(verse, eventsAbove(parts, verse.front()));
        const Part* part = partWith(parts, verse.front().staffNumber);
        for (size_t i = 0; i < verse.size(); i++) {
            const Syllable& s = verse[i];
            if (!notes[i]) continue;
            const bool continues = std::exchange(isOpen[{part, s.hand, s.verse}], s.goesOn);
            notes[i]->lyrics.push_back({s.verse, s.text, continues, s.goesOn});
        }
    }
}

}  // namespace quavy::xml
