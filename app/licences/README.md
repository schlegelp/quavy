# Licence texts

These are the texts that don't come with the libraries themselves. `npm run licences -w app` puts them together with those from the packages, and writes `assets/licences.json` for the credits screen.

Run it after a release build of the Android app, whenever a library was added or updated: it looks at what the build really contains. It stops when it finds a library with an unknown licence.
