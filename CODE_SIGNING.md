# Code signing policy

Rabi is an open-source Windows desktop app maintained by [Eduardo Alvarez (edu612)](https://github.com/edu612). It is based on [Bloom](https://github.com/little-systems/bloom).

## Status

Rabi is preparing an application for free code signing through [SignPath.io](https://signpath.io/), with a certificate provided by [SignPath Foundation](https://signpath.org/) if the project is accepted. Current GitHub installers do not yet have a SignPath Authenticode signature. The Tauri updater checks its own signature before installing an update.

## Planned signing process

- Windows builds submitted to SignPath will come from the [Rabi source repository](https://github.com/edu612/Rabi) using GitHub Actions.
- [edu612](https://github.com/edu612) is the project maintainer and will review code changes and approve signing requests. Production signing requires approval for each release.
- The plan is to apply Authenticode before generating the final Tauri updater signature. Signed release files will be published on [GitHub Releases](https://github.com/edu612/Rabi/releases).

See the [Rabi privacy policy](PRIVACY.md) for the app’s local data and its optional and background network connections.
