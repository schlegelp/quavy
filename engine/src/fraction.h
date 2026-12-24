// Exact note lengths. Decimals would not do: three triplets must add up to a beat.
#pragma once

#include <compare>
#include <cstdint>
#include <numeric>
#include <stdexcept>

namespace clefcatch {

class Fraction {
public:
    constexpr Fraction(int64_t numerator = 0, int64_t denominator = 1) : n(numerator), d(denominator) {
        if (d == 0) throw std::invalid_argument("A fraction cannot have 0 below the line.");
        const int64_t common = std::gcd(n, d) * (d < 0 ? -1 : 1);
        n /= common;
        d /= common;
    }
    constexpr int64_t numerator() const { return n; }
    constexpr int64_t denominator() const { return d; }
    constexpr double value() const { return static_cast<double>(n) / static_cast<double>(d); }
    /** Rounded towards zero. */
    constexpr int whole() const { return static_cast<int>(n / d); }

    friend constexpr Fraction operator+(Fraction a, Fraction b) { return {a.n * b.d + b.n * a.d, a.d * b.d}; }
    friend constexpr Fraction operator-(Fraction a, Fraction b) { return {a.n * b.d - b.n * a.d, a.d * b.d}; }
    friend constexpr Fraction operator*(Fraction a, Fraction b) { return {a.n * b.n, a.d * b.d}; }
    friend constexpr Fraction operator/(Fraction a, Fraction b) { return {a.n * b.d, a.d * b.n}; }
    constexpr Fraction& operator+=(Fraction b) { return *this = *this + b; }
    friend constexpr bool operator==(Fraction a, Fraction b) = default;
    friend constexpr std::strong_ordering operator<=>(Fraction a, Fraction b) { return a.n * b.d <=> b.n * a.d; }

private:
    int64_t n, d;
};

}  // namespace clefcatch
