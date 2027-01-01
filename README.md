# Master Gadgets RoboRoute

**Teach your robot a route. Send it on a delivery. Bring it back.**

An independent, open-source robotics project from [Master Gadgets](https://mastergadgets.com), targeting the OpenBot RTR-520 with an Android smartphone, a Mac-hosted control dashboard and optional iPad control.

**Current prerelease: v2.0.0-rc.23 — floor recovery and durable draft checkpoints.** Use matched RC23 Mac and Android. The installer backs up a stopped running RC22 draft before restart. The Android app revalidates a refined tracked floor plane without resetting the home marker; a different level requires explicit physical-floor confirmation. No automatic motor restart. The map retains draft points across process and AR session changes, but they cannot resume or save until the original fixed marker and last tracked endpoint are verified. Ordinary sonar holds keep recording open. Sensor faults preserve the V1 draft and stop motion; after an explicit Start driving, capture continues at the last verified stationary point when valid tracking/sonar returns. No extra Resume click for these interruptions, no automatic motor restart. Paused routes can be saved at their verified endpoint. RC23 snapshots a live RC22 draft before upgrading; future confirmed home-frame drafts are checkpointed locally. Stationary home-marker confirmation claims a free controller in the same operation; nonblocking prompts preserve heartbeat. The one-second motion watchdog remains unchanged. A single, fixed, measured 18 cm printed image is the offline reference for ARCore visual-inertial tracking, depth maps and route versions. Teach once in this frame; after restart locate the same marker and confirm its original position and mount. Routes and historical floor survive on the Mac. Historical floor is not treated as newly verified clearance. Old temporary RC19 routes cannot be transformed into this frame; re-teach once. The phone automatically detects supported USB serial hardware and requests permission when needed. Huawei USB host power roles are controlled by Android, not the app. Actual hardware relocalization and delivery are pending.

## What it implements

- Manual drive from the Mac or iPad on a trusted local network.
- Versioned spatial teach-and-repeat, planned map routes, supervised practice and **Go to Kitchen** / **Come Back**.
- ARCore visual-inertial position tracking, confidence-filtered raw depth, mapped floor/obstacles, and a planned known-clear detour where one is available. It stops if the route is blocked and no verified alternative exists.
- USB serial integration with the RTR-520: left/right motor demands, battery voltage, sonar, wheel RPM, bumpers, lights and status indicators where supported by the reported firmware.
- Phone camera preview and speaker status tones. No supported chassis buzzer command was verified.
- Controller lease, independent command timeout, emergency stop and telemetry/position freshness checks.
- A software-only simulation that cannot control hardware.

## Architecture

```text
Mac / iPad browser
       | local HTTP
       v
Mac Node.js server: route storage, planner, controller
       | local WebSocket
       v
Android companion: ARCore camera/depth/pose + local watchdog
       | USB OTG / serial
       v
OpenBot RTR-520: motors, sonar, bumpers, LEDs, encoders, battery
```

The phone remains the robot's camera and spatial sensing platform. A separate Android controller, Bluetooth discovery, and cloud signaling are not required. The trusted-LAN transport and short access code are not designed for untrusted networks or public internet exposure. Failed logins are locked after three per source address or five total until server restart.

## Quick start — simulation only

```bash
git clone https://github.com/amitbhawani/mastergadgets-roboroute.git
cd mastergadgets-roboroute
npm ci
npm test
node server.mjs --simulate
```

Open `http://localhost:8081`. Enter the three-digit access code printed in Terminal. Stop with Control+C. Simulation uses artificial pose, obstacles and hardware telemetry, not a real robot.

## Real hardware setup

The first target is RTR-520 with Huawei P30 (actual phone/firmware compatibility unverified for the new companion). Requires an Android handset with functional Google Play Services for AR, USB OTG, and a supported Depth mode for autonomous navigation. The Android source requires Android Studio/JDK 17+, SDK 35 and Gradle 8.9 or a compatible version. Download the companion APK from the [Releases page](https://github.com/amitbhawani/mastergadgets-roboroute/releases) if the automated build has completed successfully; otherwise build the Android source locally.

Read the full [setup guide](docs/SETUP.md) and [hardware acceptance checklist](HARDWARE-AND-ACCEPTANCE.md). Never bypass hardware or safety checks. Start with all wheels securely lifted, no payload, and an operator at the physical cutoff.

**Important limitations:** persistent routes require the same unchanged landmark and mount, fresh ARCore tracking, and verified live clearance. Temporary mode remains session-only. This is landmark-based relocalization, not markerless whole-home SLAM; no autonomous dead reckoning, drop-off detection or certified collision avoidance. The published test record distinguishes simulated/automated checks from unverified live tests.

## Development

Node.js and Android source, test fixtures and documentation are in this repository. See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [release process](docs/RELEASING.md), [security guidance](SECURITY.md) and [test results](TEST-RESULTS.txt). Please report bugs with reproducible logs scrubbed of network addresses, credentials and private route/camera data.

## Credits and community

RoboRoute is developed by [Master Gadgets](https://mastergadgets.com), an independent project, not an official OpenBot product. It interoperates with [OpenBot's open-source platform](https://github.com/ob-f/OpenBot) and uses Android ARCore, USB serial and WebSockets. See [third-party notices](THIRD-PARTY-NOTICES.md).

If this project is useful, consider starring it, opening an issue with your hardware results, or submitting a pull request. We welcome reproducible improvements to smartphone-powered robotics.

RoboRoute's original source is available under the [MIT license](LICENSE); dependencies remain subject to their own licenses and terms.

Direct RC manual mode requires fresh front sonar for forward motion and the Mac commands zero at or below the selected clearance (60 cm preselected; phone backup: 45 cm). It does not provide turn/reverse collision avoidance or a measured speed limit. Operate unloaded, directly in sight, adult at physical power switch, no children, pets, stairs or obstacles nearby; hold an arrow to move and release to stop. It permits supervised route teaching with valid tracking and sonar, not automatic delivery. Protected autonomous driving remains independently commissioned and sonar-interlocked.
