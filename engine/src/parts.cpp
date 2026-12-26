// Follows the second half of homr's staff_parsing.py.
#include "parts.h"

#include <algorithm>

#include <map>
#include <optional>
#include <set>

namespace quavy {
namespace {

using Layout = std::vector<bool>;
/** For each staff of a system, the number of its part. */
using Slots = std::vector<size_t>;

Layout layoutOf(const System& system) {
    Layout result;
    for (const auto& s : system.staves) result.push_back(s.grand);
    return result;
}

Layout largestLayout(const std::vector<System>& systems) {
    Layout result;
    for (const auto& s : systems)
        if (s.staves.size() > result.size()) result = layoutOf(s);
    return result;
}

/** All ways to pick staves of the full layout that look like this system. */
void findSlots(const Layout& system, const Layout& full, size_t from, Slots& chosen, std::vector<Slots>& found) {
    if (chosen.size() == system.size()) {
        found.push_back(chosen);
        return;
    }
    for (size_t i = from; i < full.size(); i++) {
        if (full[i] != system[chosen.size()]) continue;
        chosen.push_back(i);
        findSlots(system, full, i + 1, chosen, found);
        chosen.pop_back();
    }
}

/** Publishers hide staves that only rest. Works out which ones are left, if there is no doubt. */
std::optional<std::vector<Slots>> assignSlots(const std::vector<System>& systems) {
    const Layout largest = largestLayout(systems);
    std::vector<Slots> result;
    for (const auto& s : systems) {
        const Layout layout = layoutOf(s);
        std::vector<Slots> found;
        Slots chosen;
        findSlots(layout, largest, 0, chosen, found);
        if (found.size() != 1) return std::nullopt;
        result.push_back(found[0]);
    }
    return result;
}

/** Clefs, or keys and time signatures, before the first note. */
Part leadingSigns(const Part& symbols, const std::vector<const char*>& kinds) {
    const auto wanted = [&](const Symbol& s) { return std::any_of(kinds.begin(), kinds.end(), [&](const char* k) { return s.is(k); }); };
    Part result;
    for (const auto& s : symbols) {
        if (s.isTimed() || s.is("measureRest") || s.rhythm.find("barline") != std::string::npos) break;
        if (!wanted(s)) continue;
        if (!result.empty() && (result.back().is("clef") || s.is("clef"))) result.push_back({"chord"});
        result.push_back(s);
    }
    return result;
}

/** Rests for a hidden staff, with the same bars as a visible one. */
Part restsLike(const Part& shown, bool grand, Part clefs) {
    Part result = std::move(clefs);
    for (const auto& s : leadingSigns(shown, {"keySignature", "timeSignature"})) result.push_back(s);
    const auto rest = [](const char* position) {
        Symbol s{"measureRest"};
        s.position = position;
        return s;
    };
    bool inBar = false;
    for (const auto& s : shown) {
        if (s.isTimed() && !inBar) {
            result.push_back(rest("upper"));
            if (grand) {
                result.push_back({"chord"});
                result.push_back(rest("lower"));
            }
            inBar = true;
        } else if (s.isBarline()) {
            result.push_back({s.rhythm});
            inBar = false;
        }
    }
    return result;
}

/** A page ends with a whole bar, also if the bar line at its end was missed. */
void closeLastBar(Part& part) {
    const auto last = std::find_if(part.rbegin(), part.rend(), [](const Symbol& s) { return s.rhythm != "newline"; });
    if (last != part.rend() && !last->isBarline()) part.insert(last.base(), {"barline"});
}

}  // namespace

std::vector<Part> readParts(std::vector<System> systems, const std::function<Part(const Staff&, const std::vector<System>&, size_t)>& read) {
    if (systems.empty()) return {};
    std::set<size_t> sizes;
    for (const auto& s : systems) sizes.insert(s.staves.size());
    std::vector<Slots> slots;
    if (sizes.size() > 1) {
        if (auto assigned = assignSlots(systems)) slots = std::move(*assigned);
        else {
            // The layout changes on the page, so read every staff as a line of its own.
            std::vector<System> single;
            for (auto& s : systems)
                for (auto& staff : s.staves) single.push_back({{std::move(staff)}, false});
            systems = std::move(single);
        }
    }
    if (slots.empty()) {
        for (const auto& s : systems) {
            Slots all(s.staves.size());
            for (size_t i = 0; i < all.size(); i++) all[i] = i;
            slots.push_back(std::move(all));
        }
    }
    const Layout layout = largestLayout(systems);

    std::map<std::pair<size_t, size_t>, Part> results;
    for (size_t row = 0; row < systems.size(); row++) {
        for (size_t i = 0; i < systems[row].staves.size(); i++) {
            auto symbols = read(systems[row].staves[i], systems, row);
            if (!symbols.empty()) results[{row, slots[row][i]}] = std::move(symbols);
        }
    }

    std::vector<Part> parts;
    for (size_t part = 0; part < layout.size(); part++) {
        Part all;
        for (size_t row = 0; row < systems.size(); row++) {
            Part symbols;
            if (const auto own = results.find({row, part}); own != results.end()) symbols = own->second;
            else {
                if (std::find(slots[row].begin(), slots[row].end(), part) != slots[row].end()) continue;
                const Part* shown = nullptr;
                for (size_t other : slots[row])
                    if (const auto r = results.find({row, other}); !shown && r != results.end()) shown = &r->second;
                if (!shown) continue;
                Part clefs;
                for (const auto& [key, value] : results) {
                    if (key.second != part) continue;
                    clefs = leadingSigns(value, {"clef"});
                    break;
                }
                symbols = restsLike(*shown, layout[part], std::move(clefs));
            }
            all.insert(all.end(), symbols.begin(), symbols.end());
            all.push_back({"newline"});
        }
        parts.push_back(cleanUp(all));
    }
    return parts;
}

std::vector<Part> joinPages(const std::vector<std::vector<Part>>& pages) {
    const std::vector<Part>* fullest = nullptr;
    for (const auto& page : pages)
        if (!fullest || page.size() > fullest->size()) fullest = &page;
    if (!fullest || fullest->empty()) return {};
    std::vector<Part> result(fullest->size());
    for (const auto& page : pages) {
        if (page.empty()) continue;
        // Extra parts, such as a voice, are printed above the piano, so count from below.
        const size_t missing = result.size() - page.size();
        for (size_t i = 0; i < result.size(); i++) {
            const Part rests = i < missing ? restsLike(page[0], hasLowerStaff((*fullest)[i]), {}) : Part{};
            const Part& symbols = i < missing ? rests : page[i - missing];
            closeLastBar(result[i]);
            result[i].insert(result[i].end(), symbols.begin(), symbols.end());
        }
    }
    if (pages.size() > 1)
        for (auto& part : result) part = withoutRepeatedSigns(part);
    return result;
}

}  // namespace quavy
