#pragma once

#include <onnxruntime_cxx_api.h>

#include <string>
#include <vector>

namespace clefcatch {

/** One neural network, loaded from an .onnx file. */
class Model {
public:
    Model(Ort::Env& env, const std::string& path) : session(env, path.c_str(), options()) {}

    std::vector<Ort::Value> run(const std::vector<const char*>& inputs, const std::vector<Ort::Value>& values, const char* output) {
        return session.Run(Ort::RunOptions{nullptr}, inputs.data(), values.data(), values.size(), &output, 1);
    }

    template <typename T>
    static Ort::Value tensor(std::vector<T>& data, const std::vector<int64_t>& shape) {
        static const auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
        return Ort::Value::CreateTensor<T>(memory, data.data(), data.size(), shape.data(), shape.size());
    }

private:
    static Ort::SessionOptions options() {
        Ort::SessionOptions result;
        result.SetLogSeverityLevel(3);
        return result;
    }
    Ort::Session session;
};

}  // namespace clefcatch
