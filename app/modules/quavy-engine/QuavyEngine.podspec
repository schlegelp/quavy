Pod::Spec.new do |s|
  s.name = 'QuavyEngine'
  s.version = '0.1.0'
  s.summary = 'Reads sheet music from photos.'
  s.license = 'AGPL-3.0-only'
  s.author = 'The Quavy authors'
  s.homepage = 'https://github.com/schlegelp/quavy'
  s.source = { path: '.' }
  s.platforms = { ios: '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'

  s.source_files = 'ios/*.{h,mm,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp"'
  }

  # A link to the folder with the models, which ends up in the app as "models".
  s.resources = 'ios/models'

  # CMake builds the engine, as on Android.
  s.script_phase = {
    name: 'Build the engine',
    script: '"$PODS_TARGET_SRCROOT/ios/build-engine.sh"',
    execution_position: :before_compile,
    always_out_of_date: '1'
  }
  library = '"$(PODS_ROOT)/../../modules/quavy-engine/ios/build/$(PLATFORM_NAME)/libquavy.a"'
  s.user_target_xcconfig = {
    'OTHER_LDFLAGS' => "#{library} -lc++ -weak_framework CoreML",
    # The engine is only built for phones and for Macs with an Apple chip.
    'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64'
  }
end
