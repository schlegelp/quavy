// Finds the beat for each chord name, from the notes below it.
#include <algorithm>
#include <cmath>
#include <functional>
#include <map>
#include <set>

#include "bars.h"
#include "maths.h"

namespace quavy::xml {
namespace {

/** A time in the music, and its place in a system. */
struct Moment {
    size_t bar = 0;
    /** In quarter notes from the start of the bar. */
    double time = 0;
    /** On the photo. */
    double x = 0;
    /** Whether notes or rests begin here. Other moments only help to find the time between them. */
    bool isEvent = true;
};

struct Metre {
    /** In quarter notes. "bar" is how long the bar really is, which may be shorter than its time signature says. */
    double beat = 1, bar = 4;
};

/** For each bar. In a scan, a bar can be too short in one part only. */
std::vector<Metre> metresOf(const std::vector<Part>& parts, const Part& own) {
    std::vector<Metre> result;
    Metre now;
    for (size_t b = 0; b < own.bars.size(); b++) {
        for (const auto& item : own.bars[b].items)
            if (const auto* t = std::get_if<Time>(&item)) now = {t->beatType >= 8 && t->beats % 3 == 0 ? 12.0 / t->beatType : std::min(1.0, 4.0 / t->beatType), 4.0 * t->beats / t->beatType};
        double end = 0;
        for (const Part& part : parts)
            if (part.bars.size() == own.bars.size()) end = std::max(end, static_cast<double>(part.bars[b].end()) / part.divisions);
        result.push_back({now.beat, end > 0 ? end : now.bar});
    }
    return result;
}

/** The most moments that go from left to right. A few places are read wrong, and must not push out all that follow. */
std::vector<Moment> inOrder(const std::vector<Moment>& all) {
    std::vector<size_t> length(all.size(), 1), before(all.size(), all.size());
    size_t last = all.size();
    for (size_t i = 0; i < all.size(); i++) {
        for (size_t k = 0; k < i; k++) {
            if (all[k].x >= all[i].x || length[k] < length[i]) continue;
            length[i] = length[k] + 1;
            before[i] = k;
        }
        if (last == all.size() || length[i] > length[last]) last = i;
    }
    std::vector<Moment> result;
    for (; last < all.size(); last = before[last]) result.push_back(all[last]);
    std::reverse(result.begin(), result.end());
    return result;
}

/** In the order of time. The notes of other parts count too, as long as they have the same bars as this one. The staff goes from "left" to "right". */
std::vector<Moment> momentsOf(std::vector<Part>& parts, const Part& own, const std::vector<Metre>& metres, int system, double left, double right) {
    std::map<std::pair<size_t, int>, std::vector<double>> places;
    std::map<size_t, std::vector<double>> rests;
    constexpr double steps = 960;
    for (Part& part : parts) {
        if (part.bars.size() != own.bars.size()) continue;
        for (size_t b = 0; b < part.bars.size(); b++) {
            for (const Note* n : part.bars[b].notes()) {
                if (!n->onPhoto || n->isGrace || n->system != system) continue;
                if (n->isBarRest) rests[b].push_back(n->onPhoto->x);
                else places[{b, roundEven(n->start * steps / part.divisions)}].push_back(n->onPhoto->x);
            }
        }
    }
    std::vector<Moment> all;
    for (auto& [when, xs] : places) {
        all.push_back({when.first, when.second / steps, median(xs)});
        rests.erase(when.first);
    }
    // A rest for a whole bar stands in its middle.
    for (auto& [bar, xs] : rests) all.push_back({bar, metres[bar].bar / 2, median(xs), false});
    sortBy(all, [](const Moment& m) { return std::pair(m.bar, m.time); });
    auto result = inOrder(all);
    if (result.empty()) return result;
    if (const Moment first = result.front(); !first.isEvent && left < first.x) result.insert(result.begin(), {first.bar, 0, left, false});
    if (right > result.back().x) result.push_back({result.back().bar, metres[result.back().bar].bar, right, false});
    return result;
}

bool hasNotes(Part& part, int system) {
    return std::any_of(part.bars.begin(), part.bars.end(), [&](Bar& bar) {
        const auto notes = bar.notes();
        return std::any_of(notes.begin(), notes.end(), [&](const Note* n) { return n->system == system; });
    });
}

/** Between two moments, the time goes on evenly. Names stand on beats. "isFree" tells whether a bar has no name at its start yet. */
Moment between(const std::vector<Moment>& moments, const std::vector<Metre>& metres, double x, const std::function<bool(size_t)>& isFree) {
    x = std::min(x, moments.back().x - 0.01);
    const auto next = std::find_if(moments.begin(), moments.end(), [&](const Moment& m) { return m.x > x; });
    if (next == moments.begin()) return next->isEvent ? *next : Moment{next->bar, 0, x};
    const Moment& before = *std::prev(next);
    const auto startIn = [&](size_t bar) { return bar == before.bar ? before.time : 0; };
    const auto endIn = [&](size_t bar) { return bar == next->bar ? next->time : metres[bar].bar; };
    double left = 0;
    for (size_t b = before.bar; b <= next->bar; b++) left += endIn(b) - startIn(b);
    left *= (x - before.x) / (next->x - before.x);
    size_t bar = before.bar;
    for (; bar < next->bar && left >= endIn(bar) - startIn(bar); bar++) left -= endIn(bar) - startIn(bar);

    const auto [beat, length] = metres[bar];
    // Before the middle of a bar with only a rest. The first chord there begins with the bar.
    if (bar == next->bar && !next->isEvent && next->time < length && isFree(bar)) return {bar, 0, x};
    double time = std::round((startIn(bar) + left) / beat) * beat;
    if (bar == next->bar && next->isEvent && time >= next->time) return *next;
    if (time >= length) {
        if (bar < next->bar) return {bar + 1, 0, x};
        time = std::max(0.0, std::ceil(length / beat - 0.01) - 1) * beat;
    }
    return bar == before.bar && before.isEvent && time <= before.time ? before : Moment{bar, time, x};
}

}  // namespace

void placeChords(std::vector<Part>& parts, const std::vector<PrintedChord>& names) {
    Part* own = nullptr;
    std::vector<Metre> metres;
    std::vector<Moment> moments;
    std::set<std::pair<size_t, int>> taken;
    int system = -1;
    for (const auto& printed : names) {
        if (printed.system != system) {
            system = printed.system;
            // The top one, unless the staves of the page were too different to tell which belong together.
            const auto found = std::find_if(parts.begin(), parts.end(), [&](Part& p) { return hasNotes(p, system); });
            own = found == parts.end() ? nullptr : &*found;
            metres = own ? metresOf(parts, *own) : std::vector<Metre>{};
            moments = own ? momentsOf(parts, *own, metres, system, printed.left, printed.right) : std::vector<Moment>{};
            taken.clear();
        }
        if (moments.empty()) continue;
        Part& part = *own;
        // In spaces of the staff. Chords change on the beat more often than between two.
        const auto distance = [&](const Moment& m) {
            if (!m.isEvent) return 1e9;
            const double beats = m.time / metres[m.bar].beat;
            return std::abs(m.x - printed.x) / printed.unit + (std::abs(beats - std::round(beats)) > 0.01 ? 0.5 : 0);
        };
        Moment best = *std::min_element(moments.begin(), moments.end(), [&](const Moment& a, const Moment& b) { return distance(a) < distance(b); });
        const auto timeOf = [&](const Moment& m) { return std::pair(m.bar, roundEven(m.time * part.divisions)); };
        if (distance(best) > 2 || taken.contains(timeOf(best))) best = between(moments, metres, printed.x, [&](size_t bar) { return !taken.contains({bar, 0}); });
        const auto when = timeOf(best);
        if (!taken.insert(when).second) continue;
        part.bars[when.first].items.push_back(Harmony{when.second, printed.name});
    }
}

}  // namespace quavy::xml
