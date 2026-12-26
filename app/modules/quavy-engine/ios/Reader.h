#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Lets the app's Swift code call the engine. Errors have a message for the user. */
@interface QuavyReader : NSObject

/** "longest" is the longer side of the photo, in pixels. Returns yes or no as a number, because nil stands for an error. */
+ (nullable NSNumber *)isSideways:(NSString *)path longest:(NSInteger)longest error:(NSError **)error;

/** Returns MusicXML. Ends early if "progress" returns false. "heading" gets the text above the first staff, as JSON. */
+ (nullable NSString *)readPhotos:(NSArray<NSString *> *)paths
                            turns:(NSArray<NSNumber *> *)turns
                           models:(NSString *)models
                          strings:(BOOL)strings
                         progress:(BOOL (^)(double share))progress
                          heading:(void (^)(NSString *json))heading
                            error:(NSError **)error;

@end

NS_ASSUME_NONNULL_END
