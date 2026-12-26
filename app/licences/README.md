# Licence texts

These are the texts that don't come with the libraries themselves. `npm run licences -w app` puts them together with those from the packages, and writes `assets/licences.json` for the credits screen.

Run it after a release build of the Android app and after `pod install` for iPhones, whenever a library was added or updated: it looks at what both versions really contain, and marks what is only in one of them. The app shows only what is in its own version. The script stops when it finds a library with an unknown licence.
