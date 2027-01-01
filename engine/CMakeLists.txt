cmake_minimum_required(VERSION 3.24)
project(quavy_engine LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

include(FetchContent)
set(FETCHCONTENT_QUIET OFF)

# Error messages name the file they come from. Without this, the finished app
# would contain the folders of the computer that built it.
add_compile_options(-ffile-prefix-map=${CMAKE_CURRENT_SOURCE_DIR}/=engine/ -ffile-prefix-map=${CMAKE_BINARY_DIR}/=build/)

# OpenCV, reduced to the parts we need and built from source, so that the same
# recipe works for desktop, Android and iOS.
set(BUILD_ANDROID_PROJECTS OFF CACHE BOOL "")
set(BUILD_ANDROID_EXAMPLES OFF CACHE BOOL "")
set(BUILD_LIST imgcodecs,imgproc CACHE STRING "")
set(BUILD_SHARED_LIBS OFF CACHE BOOL "")
foreach(off BUILD_TESTS BUILD_PERF_TESTS BUILD_EXAMPLES BUILD_opencv_apps BUILD_JAVA BUILD_opencv_python3
        WITH_FFMPEG WITH_GSTREAMER WITH_OPENCL WITH_TIFF WITH_WEBP WITH_OPENJPEG WITH_JASPER WITH_OPENEXR
        WITH_AVIF WITH_JPEGXL WITH_GIF WITH_IMGCODEC_HDR WITH_IMGCODEC_SUNRASTER WITH_IMGCODEC_PFM
        WITH_PROTOBUF WITH_LAPACK WITH_ITT WITH_QUIRC WITH_ADE OPENCV_GENERATE_SETUPVARS)
  set(${off} OFF CACHE BOOL "")
endforeach()
set(BUILD_JPEG ON CACHE BOOL "")
set(BUILD_PNG ON CACHE BOOL "")
set(BUILD_ZLIB ON CACHE BOOL "")
set(OPENCV_VERSION 5.1.0)
# Every build folder would download its own copy. To share one, unpack it here.
set(shared_opencv ${CMAKE_CURRENT_SOURCE_DIR}/build/src/opencv-${OPENCV_VERSION})
if(EXISTS ${shared_opencv})
  set(FETCHCONTENT_SOURCE_DIR_OPENCV ${shared_opencv})
endif()
FetchContent_Declare(opencv
  URL https://github.com/opencv/opencv/archive/refs/tags/${OPENCV_VERSION}.tar.gz
  URL_HASH SHA256=638c1dae7e37e45afea21aa217dc667ad7cf57acc66cdf652c074f1e0e5ad6d2
  EXCLUDE_FROM_ALL)
FetchContent_MakeAvailable(opencv)
# The same for OpenCV's description of how it was built, which nothing here uses.
set(build_info ${opencv_BINARY_DIR}/modules/core/version_string.inc)
if(NOT EXISTS ${build_info})
  message(FATAL_ERROR "OpenCV keeps its build information in another place now.")
endif()
file(WRITE ${build_info} "\"OpenCV ${OPENCV_VERSION}\\n\"\n")

# ONNX Runtime runs the models. Its makers publish ready-built packages. Don't
# use 1.29 or newer: those contain code that reports usage to Microsoft.
set(ORT_VERSION 1.28.0)
if(ANDROID)
  FetchContent_Declare(onnxruntime
    URL https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/${ORT_VERSION}/onnxruntime-android-${ORT_VERSION}.aar
    URL_HASH SHA256=f351a0638696f54b35184290dbc001d66daae17281ad0b548d2c70347d53b8a9
    DOWNLOAD_NAME onnxruntime-android.zip)
  set(ORT_INCLUDE_FOLDER headers)
  set(ORT_FILE jni/${ANDROID_ABI}/libonnxruntime.so)
elseif(IOS)
  # For iPhones there is only this package for all systems, with another archive inside.
  # The builds for phones and for the simulator share the download.
  FetchContent_Declare(onnxruntime
    URL https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/${ORT_VERSION}/microsoft.ml.onnxruntime.${ORT_VERSION}.nupkg
    URL_HASH SHA256=769d1d3ea8ab6cd69f737c9dd4d4462aa4ad0ccfa106eaf506efc40d7bead5db
    DOWNLOAD_DIR ${CMAKE_CURRENT_SOURCE_DIR}/build/dl
    DOWNLOAD_NAME onnxruntime-all-${ORT_VERSION}.zip)
  if(CMAKE_OSX_SYSROOT MATCHES "[Ss]imulator")
    set(ORT_VARIANT onnxruntime.xcframework/ios-arm64_x86_64-simulator)
  else()
    set(ORT_VARIANT onnxruntime.xcframework/ios-arm64)
  endif()
  set(ORT_INCLUDE_FOLDER ios/${ORT_VARIANT}/onnxruntime.framework/Headers)
  set(ORT_FILE ios/${ORT_VARIANT}/onnxruntime.framework/onnxruntime)
elseif(APPLE AND CMAKE_SYSTEM_PROCESSOR STREQUAL "arm64")
  FetchContent_Declare(onnxruntime
    URL https://github.com/microsoft/onnxruntime/releases/download/v${ORT_VERSION}/onnxruntime-osx-arm64-${ORT_VERSION}.tgz
    URL_HASH SHA256=1268b359718099bde2cedb55787f182a130067bc4f31e8c88478c445b850d3d8)
  set(ORT_INCLUDE_FOLDER include)
  set(ORT_FILE lib/libonnxruntime.dylib)
else()
  message(FATAL_ERROR "No ONNX Runtime package is set up for this system yet.")
endif()
FetchContent_MakeAvailable(onnxruntime)
if(IOS)
  if(NOT EXISTS ${onnxruntime_SOURCE_DIR}/${ORT_FILE})
    file(ARCHIVE_EXTRACT INPUT ${onnxruntime_SOURCE_DIR}/runtimes/ios/native/onnxruntime.xcframework.zip
      DESTINATION ${onnxruntime_SOURCE_DIR}/ios PATTERNS "${ORT_VARIANT}/*")
    # The libraries for all systems, about 200 MB.
    file(REMOVE_RECURSE ${onnxruntime_SOURCE_DIR}/runtimes)
  endif()
  add_library(onnxruntime STATIC IMPORTED GLOBAL)
  target_link_libraries(onnxruntime INTERFACE "-framework Foundation" "-weak_framework CoreML")
else()
  add_library(onnxruntime SHARED IMPORTED GLOBAL)
endif()
set_target_properties(onnxruntime PROPERTIES
  IMPORTED_LOCATION ${onnxruntime_SOURCE_DIR}/${ORT_FILE}
  INTERFACE_INCLUDE_DIRECTORIES ${onnxruntime_SOURCE_DIR}/${ORT_INCLUDE_FOLDER})

add_library(quavy_engine STATIC
  src/prepare.cpp src/segment.cpp src/shapes.cpp src/staves.cpp src/notes.cpp src/systems.cpp src/repair.cpp src/flatten.cpp
  src/vocabulary.cpp src/symbols.cpp src/triplets.cpp src/read.cpp src/numbers.cpp src/blank_bars.cpp src/parts.cpp
  src/layout.cpp src/complete.cpp src/musicxml.cpp src/strip.cpp src/text.cpp src/heading.cpp src/chord_names.cpp src/place_chords.cpp src/chord_sheet.cpp src/lyrics.cpp src/place_lyrics.cpp src/tablature.cpp src/engine.cpp)
target_include_directories(quavy_engine PUBLIC include PRIVATE src)
target_include_directories(quavy_engine SYSTEM PUBLIC
  ${OPENCV_CONFIG_FILE_INCLUDE_DIR}
  ${opencv_SOURCE_DIR}/modules/core/include ${opencv_SOURCE_DIR}/modules/imgproc/include
  ${opencv_SOURCE_DIR}/modules/imgcodecs/include ${opencv_SOURCE_DIR}/modules/geometry/include)
target_link_libraries(quavy_engine PUBLIC opencv_imgproc opencv_geometry opencv_core onnxruntime)
# No fused multiply-add: results should not depend on the processor.
target_compile_options(quavy_engine PRIVATE -Wall -Wextra -ffp-contract=off)

if(ANDROID)
  return()  # The app's own module links the library.
endif()

add_executable(quavy-engine src/main.cpp)
# A plain program for iPhones too, to compare results in the simulator.
set_target_properties(quavy-engine PROPERTIES MACOSX_BUNDLE OFF)
target_link_libraries(quavy-engine PRIVATE quavy_engine opencv_imgcodecs)

add_executable(quavy-replay EXCLUDE_FROM_ALL tools/replay.cpp)
target_include_directories(quavy-replay PRIVATE src)
target_link_libraries(quavy-replay PRIVATE quavy_engine opencv_imgcodecs)
