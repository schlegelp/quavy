// Finds the beat for each chord name, from the notes below it.
#include <algorithm>
#include <cmath>
#include <map>
#include <set>

#include "bars.h"
#include "maths.h"

namespace quavy::xml {
namespace {

/** Notes that begin together, somewhere in a system. */
struct Moment {
    size_t bar = 0;
    /** In quarter notes from the start of the bar. */
    double time = 0;
    /** On the photo. */
    double x = 0;
};

/** In the order of time. The notes of other parts count too, as long as they have the same bars as this one. */
std::vector<Moment> momentsOf(const std::vector<Part>& parts, const Part& own, int system) {
    std::map<std::pair<size_t, int>, std::vector<double>> places;
    constexpr double steps = 960;
    for (const Part& part : parts) {
        if (part.bars.size() != own.bars.size()) continue;
        for (size_t b = 0; b < part.bars.size(); b++) {
            for (const auto& item : part.bars[b].items) {
                const auto* n = std::get_if<Note>(&item);
                // A rest for a whole bar stands in its middle.
                if (!n || !n->onPhoto || n->isGrace || n->isBarRest || n->system != system) continue;
                places[{b, roundEven(n->start * steps / part.divisions)}].push_back(n->onPhoto->x);
            }
        }
    }
    std::vector<Moment> result;
    for (auto& [when, xs] : places) {
        const Moment moment{when.first, when.second / steps, median(xs)};
        if (result.empty() || moment.x > result.back().x) result.push_back(moment);
    }
    return result;
}

bool hasNotes(const Part& part, int system) {
    return std::any_of(part.bars.begin(), part.bars.end(), [&](const Bar& bar) {
        return std::any_of(bar.items.begin(), bar.items.end(), [&](const Item& item) {
            const auto* n = std::get_if<Note>(&item);
            return n && n->system == system;
        });
    });
}

struct Metre {
    /** In quarter notes. */
    double beat = 1, bar = 4;
};

std::vector<Metre> metresOf(const Part& part) {
    std::vector<Metre> result;
    Metre now;
    for (const auto& bar : part.bars) {
        for (const auto& item : bar.items)
            if (const auto* t = std::get_if<Time>(&item)) now = {t->beatType >= 8 && t->beats % 3 == 0 ? 12.0 / t->beatType : std::min(1.0, 4.0 / t->beatType), 4.0 * t->beats / t->beatType};
        result.push_back(now);
    }
    return result;
}

/** Between two notes, the time goes on evenly. Names stand on beats. */
Moment between(const std::vector<Moment>& moments, const std::vector<Metre>& metres, double x) {
    const auto next = std::find_if(moments.begin(), moments.end(), [&](const Moment& m) { return m.x > x; });
    if (next == moments.begin()) return *next;
    const Moment before = *std::prev(next);
    const auto [beat, length] = metres[before.bar];
    const bool isLast = next == moments.end() || next->bar != before.bar;
    if (next == moments.end()) return before;
    const double end = isLast ? std::max(length, before.time + beat) : next->time;
    const double time = before.time + (end - before.time) * (x - before.x) / (next->x - before.x);
    const double onBeat = std::round(time / beat) * beat;
    if (onBeat >= end) return *next;
    return onBeat > before.time ? Moment{before.bar, onBeat, x} : before;
}

}  // namespace

void placeChords(std::vector<Part>& parts, const std::vector<PrintedChord>& names) {
    Part* own = nullptr;
    std::vector<Metre> metres;
    std::vector<Moment> moments;
    std::set<std::pair<size_t, int>> taken;
    for (const auto& printed : names) {
        if (&printed == &names.front() || printed.system != (&printed - 1)->system) {
            // The top one, unless the staves of the page were too different to tell which belong together.
            const auto found = std::find_if(parts.begin(), parts.end(), [&](const Part& p) { return hasNotes(p, printed.system); });
            own = found == parts.end() ? nullptr : &*found;
            metres = own ? metresOf(*own) : std::vector<Metre>{};
            moments = own ? momentsOf(parts, *own, printed.system) : std::vector<Moment>{};
            taken.clear();
        }
        if (moments.empty()) continue;
        Part& part = *own;
        // In spaces of the staff. Chords change on the beat more often than between two.
        const auto distance = [&](const Moment& m) {
            const double beats = m.time / metres[m.bar].beat;
            return std::abs(m.x - printed.x) / printed.unit + (std::abs(beats - std::round(beats)) > 0.01 ? 0.5 : 0);
        };
        Moment best = *std::min_element(moments.begin(), moments.end(), [&](const Moment& a, const Moment& b) { return distance(a) < distance(b); });
        const auto timeOf = [&](const Moment& m) { return std::pair(m.bar, roundEven(m.time * part.divisions)); };
        if (distance(best) > 2 || taken.contains(timeOf(best))) best = between(moments, metres, printed.x);
        const auto when = timeOf(best);
        if (!taken.insert(when).second) continue;
        part.bars[when.first].items.push_back(Harmony{when.second, printed.name});
    }
}

}  // namespace quavy::xml
