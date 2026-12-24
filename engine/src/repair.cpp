// Follows homr's system_repair.py.
#include "repair.h"

#include <cmath>
#include <map>
#include <memory>
#include <optional>
#include <set>

#include "maths.h"
#include "systems.h"

namespace clefcatch {
namespace {

using StaffPtr = std::shared_ptr<const Staff>;
/** For each staff of a system, whether it is a grand staff. */
using Layout = std::vector<bool>;
using Pairs = std::set<std::pair<const Staff*, const Staff*>>;

struct Row {
    std::vector<StaffPtr> staves;
    bool certain = false;
};
using Rows = std::vector<Row>;

Layout layoutOf(const Row& row) {
    Layout result;
    for (const auto& s : row.staves) result.push_back(s->grand);
    return result;
}

std::vector<StaffPtr> flatten(const Rows& rows, size_t from, size_t to) {
    std::vector<StaffPtr> result;
    for (size_t i = from; i < to; i++) result.insert(result.end(), rows[i].staves.begin(), rows[i].staves.end());
    return result;
}
std::vector<StaffPtr> flatten(const Rows& rows) { return flatten(rows, 0, rows.size()); }

bool isUniform(const Rows& rows) {
    std::set<Layout> layouts;
    for (const auto& r : rows) layouts.insert(layoutOf(r));
    return layouts.size() == 1;
}

/** Nothing if there is no layout or if two are equally common. */
std::optional<Layout> mostCommon(const std::map<Layout, int>& counts) {
    const std::pair<const Layout, int>* best = nullptr;
    bool tie = false;
    for (const auto& entry : counts) {
        if (!best || entry.second > best->second) best = &entry, tie = false;
        else if (entry.second == best->second) tie = true;
    }
    return best && !tie ? std::optional(best->first) : std::nullopt;
}

int countOf(const std::map<Layout, int>& counts, const Layout& layout) {
    const auto found = counts.find(layout);
    return found == counts.end() ? 0 : found->second;
}

std::map<Layout, int> countLayouts(const Rows& rows) {
    std::map<Layout, int> counts;
    for (const auto& r : rows) counts[layoutOf(r)]++;
    return counts;
}

/** Typical gap between two staves, or nothing if they are not above each other. */
std::optional<double> gapBetween(const Staff& upper, const Staff& lower) {
    std::map<int, const StaffPoint*> points;
    for (const auto& p : upper.grid) points[roundEven(p.x)] = &p;
    std::vector<double> gaps;
    for (const auto& p : lower.grid)
        if (const auto above = points.find(roundEven(p.x)); above != points.end()) gaps.push_back(p.y.front() - above->second->y.back());
    return gaps.empty() ? std::nullopt : std::optional(median(gaps));
}

/**
 * Neighbouring single staves that could be a grand staff whose brace was missed.
 * If strict, they must clearly be closer to each other than to other single staves.
 */
Pairs possibleGrandStaves(const Rows& rows, bool strict, bool guessLoneStaves) {
    const auto staves = flatten(rows);
    std::map<const Staff*, size_t> systemOf;
    for (size_t i = 0; i < rows.size(); i++)
        for (const auto& s : rows[i].staves) systemOf[s.get()] = i;
    std::vector<double> known;
    for (const auto& s : staves)
        if (s->grand)
            for (const auto& p : s->grid)
                if (p.y.size() == 10) known.push_back((p.y[5] - p.y[4]) * 4 / (p.y[4] - p.y[0]));
    const double maxGap = known.empty() ? INFINITY : 1.5 * median(known);
    std::vector<std::optional<double>> measured;
    std::vector<double> gaps;
    for (size_t i = 0; i + 1 < staves.size(); i++) {
        measured.push_back(gapBetween(*staves[i], *staves[i + 1]));
        gaps.push_back(measured[i].value_or(staves[i + 1]->minY - staves[i]->maxY));
    }
    const auto single = [&](size_t i) { return !staves[i]->grand && !staves[i + 1]->grand; };
    Pairs result;
    for (size_t i = 0; i < gaps.size(); i++) {
        const Staff &upper = *staves[i], &lower = *staves[i + 1];
        if (!single(i) || !measured[i] || *measured[i] > maxGap * std::min(upper.unit, lower.unit)) continue;
        const double gap = *measured[i];
        const size_t a = systemOf[&upper], b = systemOf[&lower];
        const bool lone = rows[a].staves.size() == 1 && rows[b].staves.size() == 1;
        const bool guess = !strict && (guessLoneStaves || !lone);
        const bool closest = !(i > 0 && single(i - 1) && gap >= 0.8 * gaps[i - 1]) && !(i + 1 < gaps.size() && single(i + 1) && gap >= 0.8 * gaps[i + 1]);
        if (guess || a == b || closest) result.insert({&upper, &lower});
    }
    return result;
}

/** Matches staves with a layout. Two single staves may become a grand staff if they are a known pair. */
std::optional<std::vector<StaffPtr>> fitTo(const std::vector<StaffPtr>& staves, const Layout& layout, const Pairs& pairs) {
    std::vector<StaffPtr> result;
    size_t i = 0;
    for (bool grand : layout) {
        if (i < staves.size() && staves[i]->grand == grand) result.push_back(staves[i++]);
        else if (grand && i + 1 < staves.size() && !staves[i]->grand && !staves[i + 1]->grand && pairs.contains({staves[i].get(), staves[i + 1].get()})) {
            result.push_back(std::make_shared<Staff>(mergeAtSharedPlaces(*staves[i], *staves[i + 1])));
            i += 2;
        } else return std::nullopt;
    }
    return i == staves.size() ? std::optional(result) : std::nullopt;
}

/** Splits systems that repeat the layout and joins neighbours that have it together. */
Rows repairTo(const Rows& rows, const Layout& layout, bool strict, bool guessLoneStaves) {
    const auto pairs = possibleGrandStaves(rows, strict, guessLoneStaves);
    const bool anyGrand = std::find(layout.begin(), layout.end(), true) != layout.end();
    Rows result;
    for (size_t i = 0; i < rows.size();) {
        const Row& row = rows[i];
        const Layout own = layoutOf(row);
        const size_t repeats = own.size() / layout.size();
        bool isRepeat = repeats > 1 && own.size() == repeats * layout.size() && !row.certain;
        for (size_t k = 0; isRepeat && k < own.size(); k++) isRepeat = own[k] == layout[k % layout.size()];
        if (own != layout && isRepeat) {
            for (size_t k = 0; k < own.size(); k += layout.size()) {
                const auto start = row.staves.begin() + static_cast<std::ptrdiff_t>(k);
                result.push_back({{start, start + static_cast<std::ptrdiff_t>(layout.size())}});
            }
            i++;
            continue;
        }
        if (own != layout) {
            bool joined = false;
            for (size_t end = i + 1; end <= rows.size() && !joined; end++) {
                const auto group = flatten(rows, i, end);
                if (group.size() > 2 * layout.size()) break;
                // Nothing shows which single staves belong together if none are connected.
                if (!anyGrand && group.size() == end - i && end - i > 1) continue;
                if (auto fitted = fitTo(group, layout, pairs)) {
                    result.push_back({std::move(*fitted)});
                    i = end;
                    joined = true;
                }
            }
            if (joined) continue;
        }
        result.push_back(row);
        i++;
    }
    return result;
}

/** How many staves would end up in systems with this layout. Changing what was detected counts half. */
double scoreOf(const Rows& rows, const Layout& layout) {
    std::map<const Staff*, const Row*> source;
    for (const auto& r : rows)
        for (const auto& s : r.staves) source[s.get()] = &r;
    double score = 0;
    for (const auto& row : repairTo(rows, layout, true, true)) {
        if (layoutOf(row) != layout) continue;
        const bool contradicts = std::any_of(row.staves.begin(), row.staves.end(), [&](const StaffPtr& s) {
            const auto from = source.find(s.get());
            return from == source.end() || !std::all_of(from->second->staves.begin(), from->second->staves.end(), [&](const StaffPtr& other) {
                return std::find(row.staves.begin(), row.staves.end(), other) != row.staves.end();
            });
        });
        const auto size = row.staves.size() + static_cast<size_t>(std::count(layout.begin(), layout.end(), true));
        score += static_cast<double>(size) * (contradicts ? 0.5 : 1);
    }
    return score;
}

/** Layouts that mix single and grand staves, such as a voice with piano. */
std::map<Layout, int> mixedLayouts(const Rows& rows) {
    std::map<Layout, int> mixed;
    for (const auto& row : rows) {
        const Layout l = layoutOf(row);
        if (std::set<bool>(l.begin(), l.end()).size() > 1) mixed[l]++;
    }
    for (size_t i = 0; i + 1 < rows.size(); i++) {
        const Layout a = layoutOf(rows[i]), b = layoutOf(rows[i + 1]);
        if (a.size() == 1 && b.size() == 1 && a != b) mixed[{a[0], b[0]}]++;
    }
    return mixed;
}

std::optional<Layout> commonLayout(const Rows& rows) {
    const auto mixed = mixedLayouts(rows);
    if (const auto layout = mostCommon(mixed); layout && countOf(mixed, *layout) > 1) return layout;
    const auto counts = countLayouts(rows);
    std::set<Layout> candidates;
    for (const auto* from : {&counts, &mixed})
        for (const auto& [layout, count] : *from) candidates.insert(layout);
    std::optional<Layout> best;
    std::pair<double, int> bestScore;
    for (const auto& layout : candidates) {
        // A crease can connect grand staves, so several in one system must be seen twice.
        const bool allGrand = std::find(layout.begin(), layout.end(), false) == layout.end();
        if (layout.size() > 1 && allGrand && countOf(counts, layout) < 2) continue;
        const std::pair score{scoreOf(rows, layout), countOf(counts, layout)};
        if (!best || score > bestScore) best = layout, bestScore = score;
    }
    return best;
}

/** On a page of grand staves, a lone single staff at the end is probably not a staff at all. */
Rows withoutSingleStaffAtEnd(Rows rows, const Layout& layout) {
    size_t singles = 0;
    for (const auto& r : rows) singles += layoutOf(r) == Layout{false};
    const bool onlyGrand = std::find(layout.begin(), layout.end(), false) == layout.end();
    if (onlyGrand && singles == 1 && rows.size() >= 3 && layoutOf(rows.back()) == Layout{false}) rows.pop_back();
    return rows;
}

/** Groups staves by a repeating pattern of single and grand staves, if there is one. */
std::optional<Rows> groupByPattern(const Rows& rows) {
    const auto staves = flatten(rows);
    const size_t n = staves.size();
    struct Pattern {
        size_t trim, period, front, back;
    };
    std::optional<Pattern> best;
    for (size_t period = 1; period <= n / 2; period++) {
        for (size_t front = 0; front <= period; front++) {
            for (size_t back = 0; back <= period; back++) {
                if (front + back > n) continue;
                const size_t length = n - front - back;
                if (length < 2 * period || length % period != 0) continue;
                bool repeats = true;
                for (size_t i = period; repeats && i < length; i++) repeats = staves[front + i]->grand == staves[front + i - period]->grand;
                if (repeats && (!best || std::pair(front + back, period) < std::pair(best->trim, best->period))) best = {front + back, period, front, back};
            }
        }
    }
    if (!best) return std::nullopt;
    std::set<bool> kinds;
    for (size_t i = 0; i < best->period; i++) kinds.insert(staves[best->front + i]->grand);
    const bool nothingGrouped = std::all_of(rows.begin(), rows.end(), [](const Row& r) { return r.staves.size() == 1; });
    if (kinds.size() != 2 || (best->trim > 0 && !nothingGrouped)) return std::nullopt;
    Rows result;
    const size_t end = n - best->back;
    for (size_t i = 0; i < best->front; i++) result.push_back({{staves[i]}});
    for (size_t i = best->front; i < end; i += best->period)
        result.push_back({{staves.begin() + static_cast<std::ptrdiff_t>(i), staves.begin() + static_cast<std::ptrdiff_t>(i + best->period)}});
    for (size_t i = end; i < n; i++) result.push_back({{staves[i]}});
    return result;
}

/** The upper and lower staff of a grand staff. */
std::vector<StaffPtr> split(const Staff& staff) {
    std::vector<StaffPoint> above, below;
    std::vector<double> middles;
    for (const auto& p : staff.grid) {
        if (p.y.size() != 10) continue;
        above.emplace_back(p.x, std::vector(p.y.begin(), p.y.begin() + 5), p.angle);
        below.emplace_back(p.x, std::vector(p.y.begin() + 5, p.y.end()), p.angle);
        middles.push_back((p.y[4] + p.y[5]) / 2);
    }
    if (above.empty()) return {};
    auto upper = std::make_shared<Staff>(std::move(above)), lower = std::make_shared<Staff>(std::move(below));
    const double middle = median(middles);
    for (const auto& b : staff.barLines) (b.y < middle ? upper : lower)->barLines.push_back(b);
    for (const auto& n : staff.notes) (n.y < middle ? upper : lower)->notes.push_back(n);
    return {upper, lower};
}

/** Merges or splits grand staves so that the row gets the layout. */
std::optional<Row> convertTo(const Row& row, const Layout& layout) {
    if (layoutOf(row) == layout) return row;
    std::vector<StaffPtr> singles;
    for (const auto& s : row.staves) {
        const auto parts = s->grand ? split(*s) : std::vector{s};
        if (parts.empty()) return std::nullopt;
        singles.insert(singles.end(), parts.begin(), parts.end());
    }
    Row result{{}, row.certain};
    size_t i = 0;
    for (bool grand : layout) {
        if (grand && !gapBetween(*singles[i], *singles[i + 1])) return std::nullopt;
        result.staves.push_back(grand ? std::make_shared<Staff>(mergeAtSharedPlaces(*singles[i], *singles[i + 1])) : singles[i]);
        i += grand ? 2 : 1;
    }
    return result;
}

/** If all systems have equally many staves but not the same braces, uses the most common layout. */
Rows unifyBraces(const Rows& rows) {
    std::set<size_t> sizes;
    for (const auto& r : rows) {
        size_t size = 0;
        for (const auto& s : r.staves) size += s->grand ? 2 : 1;
        sizes.insert(size);
    }
    const auto layout = mostCommon(countLayouts(rows));
    if (sizes.size() != 1 || !layout) return rows;
    Rows result;
    for (const auto& r : rows) {
        auto converted = convertTo(r, *layout);
        if (!converted) return rows;
        result.push_back(std::move(*converted));
    }
    return result;
}

Rows repair(const Rows& detected) {
    const Rows rows = unifyBraces(detected);
    if (isUniform(rows) && rows[0].staves.size() > 1) return rows;
    const auto layout = commonLayout(rows);
    Rows repaired = rows;
    if (layout) {
        // Only guess at pairs of single staves if other systems show how the page is built.
        const auto mixed = mixedLayouts(rows);
        const bool shown = mostCommon(mixed) == layout && countOf(mixed, *layout) > 1;
        repaired = repairTo(rows, *layout, false, shown);
    }
    const bool anyCertain = std::any_of(rows.begin(), rows.end(), [](const Row& r) { return r.certain; });
    if (!isUniform(repaired) && !anyCertain)
        if (auto grouped = groupByPattern(rows)) return *grouped;
    return layout ? withoutSingleStaffAtEnd(std::move(repaired), *layout) : repaired;
}

}  // namespace

std::vector<System> repairSystems(const std::vector<System>& systems) {
    if (systems.empty()) return systems;
    Rows rows;
    for (const auto& system : systems) {
        Row row{{}, system.certain};
        for (const auto& staff : system.staves) row.staves.push_back(std::make_shared<Staff>(staff));
        rows.push_back(std::move(row));
    }
    std::vector<System> result;
    for (auto& row : repair(rows)) {
        System system;
        system.certain = row.certain;
        // As in homr, a system lists its staves from top to bottom.
        std::stable_sort(row.staves.begin(), row.staves.end(), [](const auto& a, const auto& b) { return a->minY < b->minY; });
        for (const auto& staff : row.staves) system.staves.push_back(*staff);
        result.push_back(std::move(system));
    }
    return result;
}

}  // namespace clefcatch
