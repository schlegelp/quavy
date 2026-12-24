// Small helpers that behave like their Python and NumPy namesakes, so that
// results can be compared with homr number by number.
#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

namespace clefcatch {

/** Python's round(): halves go to the nearest even number. */
inline int roundEven(double v) { return static_cast<int>(std::nearbyint(v)); }

template <typename T>
double mean(const std::vector<T>& values) {
    double sum = 0;
    for (T v : values) sum += v;
    return values.empty() ? 0 : sum / static_cast<double>(values.size());
}

template <typename T>
double median(std::vector<T> values) {
    if (values.empty()) return 0;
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

/** Sorts by one value, smallest first. Equal items keep their order, as in Python. */
template <typename T, typename Key>
void sortBy(std::vector<T>& items, Key key) {
    std::stable_sort(items.begin(), items.end(), [&](const T& a, const T& b) { return key(a) < key(b); });
}

/** The distance between staff lines, for each of some staves or parts of them. */
template <typename T>
std::vector<double> unitsOf(const std::vector<T>& items) {
    std::vector<double> units;
    for (const auto& i : items) units.push_back(i.unit);
    return units;
}

}  // namespace clefcatch
