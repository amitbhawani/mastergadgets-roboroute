# Master Gadgets RoboRoute

**Teach your robot a route. Send it on a delivery. Bring it back.**

An independent, open-source robotics project from [Master Gadgets](https://mastergadgets.com), targeting the OpenBot RTR-520 with an Android smartphone, a Mac-hosted control dashboard and optional iPad control.

**Current prerelease: v2.0.0-rc.18 (Mac only) — versioned routes, practice and map planning.** Keep RC15 Android installed and leave its AR session running. Existing RC17 saved routes appear as V1; recording a direction again creates a new version, while the other direction completes the active version. Choose a version to view, prepare, practice or deliver. Explore to map observed floor, or plan a route from the robot's current pose by clicking known-clear destinations on the map. Saving a plan never moves the robot. Practice records tracked arrival or stop; it does not silently change motor tuning. Autonomous setup confirms real sonar response and fresh samples rather than requiring a particular 20–30 cm object placement. Live depth, tracking, braking and all stop protections remain required. Physical playback and mapping remain unverified.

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

**Important limitations:** saved routes are only valid within the same continuous AR session. Resetting/pausing/restarting tracking requires reteaching. The prototype does not implement persistent home-map relocalization, drop-off detection or certified collision avoidance. The published test record distinguishes simulated/automated checks from unverified live tests.

## Development

Node.js and Android source, test fixtures and documentation are in this repository. See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [release process](docs/RELEASING.md), [security guidance](SECURITY.md) and [test results](TEST-RESULTS.txt). Please report bugs with reproducible logs scrubbed of network addresses, credentials and private route/camera data.

## Credits and community

RoboRoute is developed by [Master Gadgets](https://mastergadgets.com), an independent project, not an official OpenBot product. It interoperates with [OpenBot's open-source platform](https://github.com/ob-f/OpenBot) and uses Android ARCore, USB serial and WebSockets. See [third-party notices](THIRD-PARTY-NOTICES.md).

If this project is useful, consider starring it, opening an issue with your hardware results, or submitting a pull request. We welcome reproducible improvements to smartphone-powered robotics.

RoboRoute's original source is available under the [MIT license](LICENSE); dependencies remain subject to their own licenses and terms.

Direct RC manual mode requires fresh front sonar for forward motion and the Mac commands zero at or below the selected clearance (60 cm preselected; phone backup: 45 cm). It does not provide turn/reverse collision avoidance or a measured speed limit. Operate unloaded, directly in sight, adult at physical power switch, no children, pets, stairs or obstacles nearby; hold an arrow to move and release to stop. It permits supervised route teaching with valid tracking and sonar, not automatic delivery. Protected autonomous driving remains independently commissioned and sonar-interlocked.
