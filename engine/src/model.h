#pragma once

#include <onnxruntime_cxx_api.h>

#include <cstdlib>
#include <functional>
#include <string>
#include <vector>

namespace quavy {

/**
 * Starts ONNX Runtime. The version we use sends nothing. From version 1.29 on, the
 * ready-made packages report usage to Microsoft unless this variable is set first.
 */
inline Ort::Env startOnnxRuntime() {
    setenv("ORT_DISABLE_TELEMETRY", "1", 1);
    return Ort::Env(ORT_LOGGING_LEVEL_ERROR, "quavy");
}

/** One neural network, loaded from an .onnx file. */
class Model {
public:
    Model(Ort::Env& env, const std::string& path) : session(env, path.c_str(), options()) {}

    std::vector<Ort::Value> run(const std::vector<const char*>& inputs, const std::vector<Ort::Value>& values,
                                const std::vector<const char*>& outputs) {
        return session.Run(Ort::RunOptions{nullptr}, inputs.data(), values.data(), values.size(), outputs.data(), outputs.size());
    }

    /** A text stored in the model file. */
    std::string note(const char* name) const {
        Ort::AllocatorWithDefaultOptions allocator;
        const auto text = session.GetModelMetadata().LookupCustomMetadataMapAllocated(name, allocator);
        return text ? text.get() : "";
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
        result.DisableCpuMemArena();
        // It would plan one large block for each new size of picture, and texts have many sizes.
        result.DisableMemPattern();
        return result;
    }
    Ort::Session session;
};

/** Loads a model by its name. For steps that keep only one of their models in memory at a time. */
using ModelLoader = std::function<Model(const char*)>;

}  // namespace quavy
