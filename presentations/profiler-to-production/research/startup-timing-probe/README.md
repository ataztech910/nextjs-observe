# iOS RN startup timing probe

This is an isolated diagnostic host, not an experiment benchmark. It reads the existing
`performance-observability/node_modules` through an ignored local symlink; it does not install
or modify that dependency directory. `native/host/ios/Pods` and build artifacts are local and
ignored. The app uses bundle ID `dev.observability.startuptiming`.

The on-screen data and interpretation are documented in `../04-rn-startup-waterfall.md`.
The native timestamp is from `application(_:didFinishLaunchingWithOptions:)`, not process
creation or tapping an icon. The React layout effect does not prove physical presentation.
