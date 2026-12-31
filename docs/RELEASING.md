# Release procedure

The GitHub repository is the canonical source of current code and version history. Do not create a separate repository for each version.

- Use semantic version tags: `v2.0.0-rc.1`, `v2.0.0-rc.2`, `v2.0.0`, `v2.0.1` etc.
- Branch for changes, review diffs, run the Node suite, and confirm Android compiles before promoting an Android-related update.
- Update `package.json`, lockfile, Android version name/code where applicable, docs and changelog.
- Record the exact tested commit and software/hardware results. Check that no local data, credentials, routes, private images, compiled secrets or signing keys are tracked.
- Create a GitHub release from the exact commit/tag; mark unverified development builds as pre-releases.
- Only attach binaries once they have been built, tested and reviewed. Preserve dependency notices; sign official release APKs securely and keep keys out of the repository.
- For a stable release require successful Android build, the physical checks in HARDWARE-AND-ACCEPTANCE.md, repeated real route and stop tests, and documented limitations. The MIT license does not constitute safety or commercial readiness.

Never automatically deploy newly committed code to a powered robot. Upgrade while disarmed, then repeat hardware compatibility and stop tests.
