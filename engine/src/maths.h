// Small helpers that behave like their Python and NumPy namesakes, so that
// results can be compared with homr number by number.
#pragma once

#include <algorithm>
#include <cmath>
#include <utility>
#include <vector>

namespace quavy {

/** Python's round(): halves go to the nearest even number. */
inline int roundEven(double v) { return static_cast<int>(std::nearbyint(v)); }

template <typename T>
double mean(const std::vector<T>& values) {
    double sum = 0;
    for (T v : values) sum += v;
    return values.empty() ? 0 : sum / static_cast<double>(values.size());
}

template <typename T>
T median(std::vector<T> values) {
    if (values.empty()) return T(0);
    const auto middle = values.begin() + static_cast<std::ptrdiff_t>(values.size() / 2);
    std::nth_element(values.begin(), middle, values.end());
    if (values.size() % 2) return *middle;
    return (*std::max_element(values.begin(), middle) + *middle) / T(2);
}

inline double deviation(const std::vector<double>& values) {
    const double m = mean(values);
    double sum = 0;
    for (double v : values) sum += (v - m) * (v - m);
    return values.empty() ? 0 : std::sqrt(sum / static_cast<double>(values.size()));
}

/** Index of the most likely class, and its probability. */
inline std::pair<int, double> mostLikely(const float* scores, int classes) {
    const float* top = std::max_element(scores, scores + classes);
    double sum = 0;
    for (int i = 0; i < classes; i++) sum += std::exp(static_cast<double>(scores[i]) - *top);
    return {static_cast<int>(top - scores), 1 / sum};
}

/** Sorts by one value, smallest first. Equal items keep their order, as in Python. */
template <typename T, typename Key>
void sortBy(std::vector<T>& items, Key key) {
    std::stable_sort(items.begin(), items.end(), [&](const T& a, const T& b) { return key(a) < key(b); });
}

/** The numbers of the most values that rise from each to the next. A few places of notes are read wrong, and must not push out all that follow. */
inline std::vector<size_t> longestRise(const std::vector<double>& values) {
    std::vector<size_t> length(values.size(), 1), before(values.size(), values.size()), result;
    size_t last = values.size();
    for (size_t i = 0; i < values.size(); i++) {
        for (size_t k = 0; k < i; k++) {
            if (values[k] >= values[i] || length[k] < length[i]) continue;
            length[i] = length[k] + 1;
            before[i] = k;
        }
        if (last == values.size() || length[i] > length[last]) last = i;
    }
    for (; last < values.size(); last = before[last]) result.push_back(last);
    std::reverse(result.begin(), result.end());
    return result;
}

/** The distance between staff lines, for each of some staves or parts of them. */
template <typename T>
std::vector<double> unitsOf(const std::vector<T>& items) {
    std::vector<double> units;
    for (const auto& i : items) units.push_back(i.unit);
    return units;
}

}  // namespace quavy
