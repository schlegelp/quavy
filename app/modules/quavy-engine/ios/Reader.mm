#import "Reader.h"

#include <stdexcept>

#include "reading.h"

/** C++ errors must not reach Swift. */
template <typename Work>
static auto guarded(NSError **error, Work work) -> decltype(work()) {
    try {
        return work();
    } catch (const std::exception &problem) {
        NSString *message = [NSString stringWithUTF8String:problem.what()] ?: @"The music could not be read.";
        if (error) *error = [NSError errorWithDomain:@"QuavyEngine" code:1 userInfo:@{NSLocalizedDescriptionKey : message}];
        return nil;
    }
}

@implementation QuavyReader

+ (NSNumber *)isSideways:(NSString *)path longest:(NSInteger)longest error:(NSError **)error {
    return guarded(error, [&]() -> NSNumber * { return @(quavy::isSideways(path.fileSystemRepresentation, static_cast<int>(longest))); });
}

+ (NSString *)readPhotos:(NSArray<NSString *> *)paths
                   turns:(NSArray<NSNumber *> *)turns
                  models:(NSString *)models
                 strings:(BOOL)strings
                progress:(BOOL (^)(double))progress
                 heading:(void (^)(NSString *))heading
                   error:(NSError **)error {
    return guarded(error, [&]() -> NSString * {
        std::vector<quavy::PhotoFile> photos;
        for (NSUInteger i = 0; i < paths.count; i++) photos.push_back({paths[i].fileSystemRepresentation, turns[i].intValue});
        const std::string score = quavy::readPiece(
            models.fileSystemRepresentation, photos, strings,
            [&](double share) {
                if (!progress(share)) throw std::runtime_error("Reading was stopped.");
            },
            [&](const std::string &json) { heading([NSString stringWithUTF8String:json.c_str()] ?: @"{}"); });
        return [NSString stringWithUTF8String:score.c_str()];
    });
}

@end
