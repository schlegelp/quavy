// Finds the note for each syllable, from its place and from the order of both.
#include <algorithm>
#include <cmath>
#include <map>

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

/** The notes and rests of the staff in the middle of which this height is. */
std::vector<Event> eventsAt(std::vector<Part>& parts, const Syllable& where) {
    // The staff whose notes are closest, for each line of the page.
    std::map<std::tuple<size_t, int, int>, std::vector<double>> heights;
    for (size_t p = 0; p < parts.size(); p++)
        for (auto& bar : parts[p].bars)
            for (const Note* n : bar.notes())
                if (n->onPhoto && n->page == where.page) heights[{p, n->staff, n->system}].push_back(n->onPhoto->y);
    if (heights.empty()) return {};
    const auto distance = [&](const auto& entry) { return std::abs(median(entry.second) - where.staffY); };
    const auto best = std::min_element(heights.begin(), heights.end(), [&](const auto& a, const auto& b) { return distance(a) < distance(b); });
    if (distance(*best) > 8 * where.unit) return {};
    const auto [part, staff, system] = best->first;

    std::vector<Event> events;
    bool isSlurred = false;
    for (auto& bar : parts[part].bars) {
        std::map<int, std::vector<Note*>> byTime;
        for (Note* n : bar.notes())
            if (n->staff == staff && n->system == system && n->onPhoto && !n->isGrace) byTime[n->start].push_back(n);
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
    // Notes stand from left to right. If one does not, its place was read wrong, and is somewhere between the others.
    std::vector<double> xs;
    for (const auto& e : events) xs.push_back(e.x);
    const auto right = longestRise(xs);
    for (size_t i = 1; i < right.size(); i++) {
        const size_t from = right[i - 1], to = right[i];
        for (size_t k = from + 1; k < to; k++) events[k].x = xs[from] + (xs[to] - xs[from]) * static_cast<double>(k - from) / static_cast<double>(to - from);
    }
    if (right.size() > 1) {
        const double usual = (xs[right.back()] - xs[right.front()]) / static_cast<double>(right.back() - right.front());
        for (size_t k = 0; k < right.front(); k++) events[k].x = xs[right.front()] - usual * static_cast<double>(right.front() - k);
        for (size_t k = right.back() + 1; k < events.size(); k++) events[k].x = xs[right.back()] + usual * static_cast<double>(k - right.back());
    }
    return events;
}

/** Gives each syllable a place in "events", or -1. Both stay in their order. */
std::vector<int> match(const std::vector<Syllable>& syllables, const std::vector<Event>& events) {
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
    std::vector<int> result(n, -1);
    for (size_t i = n, k = m; i > 0 && k > 0;) {
        if (costs[i][k] == costs[i][k - 1]) k--;
        else if (costs[i][k] == costs[i - 1][k] + most) i--;
        else result[--i] = static_cast<int>(--k);
    }
    return result;
}

}  // namespace

void placeLyrics(std::vector<Part>& parts, const std::vector<Syllable>& syllables) {
    /** The verses with a word that goes on in the next line of music. */
    std::map<int, bool> isOpen;
    for (auto first = syllables.begin(); first != syllables.end();) {
        const auto end = std::find_if(first, syllables.end(), [&](const Syllable& s) { return s.page != first->page || s.row != first->row || s.verse != first->verse; });
        std::vector<Syllable> verse(first, end);
        first = end;
        verse.front().continues |= isOpen[verse.front().verse];
        isOpen[verse.front().verse] = verse.back().goesOn;
        const auto events = eventsAt(parts, verse.front());
        const auto places = match(verse, events);
        for (size_t i = 0; i < verse.size(); i++) {
            const Syllable& s = verse[i];
            if (places[i] >= 0) events[static_cast<size_t>(places[i])].note->lyrics.push_back({s.verse, s.text, s.continues, s.goesOn});
        }
    }
}

}  // namespace quavy::xml
