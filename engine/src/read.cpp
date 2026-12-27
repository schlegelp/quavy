// Follows homr's staff2score.py, encoder_inference.py and decoder_inference.py.
#include "read.h"

#include <array>
#include <cmath>

namespace quavy {
namespace {

int64_t best(const Ort::Value& scores) {
    const float* data = scores.GetTensorData<float>();
    const auto size = static_cast<std::ptrdiff_t>(scores.GetTensorTypeAndShapeInfo().GetElementCount());
    return std::max_element(data, data + size) - data;
}

/** The probability of the best one. */
double confidence(const Ort::Value& scores) {
    const float* data = scores.GetTensorData<float>();
    const double top = data[best(scores)];
    double sum = 0;
    for (size_t i = 0; i < scores.GetTensorTypeAndShapeInfo().GetElementCount(); i++) sum += std::exp(data[i] - top);
    return 1 / sum;
}

/** The model was trained to be no surer than this of the length or kind of a symbol. */
constexpr double surest = 0.9;

}  // namespace

std::vector<Symbol> readStaff(Model& encoder, Model& decoder, const cv::Mat& image) {
    static const Vocabulary words;
    constexpr int64_t end = 2, memories = 32, heads = 8, size = 64;
    constexpr int maxSymbols = 608;

    // The first network turns the picture into a description of 1280 patches.
    std::vector<float> pixels;
    pixels.reserve(image.total());
    for (int y = 0; y < image.rows; y++)
        for (int x = 0; x < image.cols; x++) pixels.push_back(static_cast<float>((image.at<uchar>(y, x) / 255.0 - 0.7931) / 0.1738));
    std::vector<Ort::Value> input;
    input.push_back(Model::tensor(pixels, {1, 1, image.rows, image.cols}));
    auto description = encoder.run({"input"}, input, {"output"});

    // The second one writes the symbols one by one, each time looking at what it wrote before.
    std::vector<std::string> inNames{"rhythms", "pitchs", "lifts", "articulations", "slurs", "context", "cache_len"};
    std::vector<std::string> outNames{"out_rhythms", "out_pitchs", "out_lifts", "out_positions", "out_articulations", "out_slurs", "attention"};
    for (int64_t i = 0; i < memories; i++) {
        inNames.push_back("cache_in" + std::to_string(i));
        outNames.push_back("cache_out" + std::to_string(i));
    }
    const auto pointers = [](const std::vector<std::string>& names) {
        std::vector<const char*> result;
        for (const auto& n : names) result.push_back(n.c_str());
        return result;
    };
    const auto in = pointers(inNames), out = pointers(outNames);

    // Later steps remember the description, but the model still wants its first row.
    const auto shape = description[0].GetTensorTypeAndShapeInfo().GetShape();
    std::vector<float> firstRow(description[0].GetTensorData<float>(), description[0].GetTensorData<float>() + shape[2]);
    std::array<std::vector<int64_t>, 5> last{{{1}, {0}, {0}, {0}, {0}}};
    std::vector<Ort::Value> memory;
    Ort::AllocatorWithDefaultOptions allocator;
    const std::array<int64_t, 4> emptyShape{1, heads, 0, size};
    for (int64_t i = 0; i < memories; i++) memory.push_back(Ort::Value::CreateTensor<float>(allocator, emptyShape.data(), emptyShape.size()));

    std::vector<Symbol> symbols;
    for (int step = 0; step < maxSymbols; step++) {
        std::vector<int64_t> length{step};
        std::vector<Ort::Value> values;
        for (auto& token : last) values.push_back(Model::tensor(token, {1, 1}));
        values.push_back(step == 0 ? std::move(description[0]) : Model::tensor(firstRow, {1, 1, shape[2]}));
        values.push_back(Model::tensor(length, {1}));
        for (auto& m : memory) values.push_back(std::move(m));
        auto result = decoder.run(in, values, out);

        const int64_t rhythm = best(result[0]), pitch = best(result[1]), lift = best(result[2]);
        const int64_t position = best(result[3]), articulation = best(result[4]), slur = best(result[5]);
        if (rhythm == end) break;
        const auto word = [](const std::vector<std::string>& list, int64_t i) { return list.at(static_cast<size_t>(i)); };
        const float* place = result[6].GetTensorData<float>();
        symbols.push_back({word(words.rhythm, rhythm), word(words.pitch, pitch), word(words.lift, lift), word(words.articulation, articulation),
                           word(words.slur, slur), word(words.position, position), std::nullopt, std::nullopt});
        if (!std::isnan(place[0]) && !std::isnan(place[1])) symbols.back().place = cv::Point2d(place[0], place[1]);
        symbols.back().confidence = std::min({1.0, confidence(result[0]) / surest, confidence(result[1]), confidence(result[2])});
        last = {{{rhythm}, {pitch}, {lift}, {articulation}, {slur}}};
        memory.clear();
        for (size_t i = 7; i < result.size(); i++) memory.push_back(std::move(result[i]));
    }
    return symbols;
}

}  // namespace quavy
