# Master Gadgets RoboRoute

**Teach your robot a route. Send it on a delivery. Bring it back.**

An independent, open-source robotics project from [Master Gadgets](https://mastergadgets.com), targeting the OpenBot RTR-520 with an Android smartphone, a Mac-hosted control dashboard and optional iPad control.

**Current release: v2.0.0-rc.1 — experimental source, not a production-ready product.** Fifteen automated software tests passed locally. Android compilation, real robot integration and physical safety acceptance for this release are pending. Do not operate without physical supervision and a cutoff operator.

## What it implements

- Manual drive from the Mac or iPad on a trusted local network.
- Spatial teach-and-repeat route recording with **Go to Kitchen** and **Come Back**.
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

The phone remains the robot's camera and spatial sensing platform. A separate Android controller, Bluetooth discovery, and cloud signaling are not required. The trusted-LAN transport is not designed for untrusted networks or public internet exposure.

## Quick start — simulation only

```bash
git clone https://github.com/amitbhawani/mastergadgets-roboroute.git
cd mastergadgets-roboroute
npm ci
npm test
node server.mjs --simulate
```

Open `http://localhost:8081`. Enter the access code printed in Terminal. Stop with Control+C. Simulation uses artificial pose, obstacles and hardware telemetry, not a real robot.

## Real hardware setup

The first target is RTR-520 with Huawei P30 (actual phone/firmware compatibility unverified for the new companion). Requires an Android handset with functional Google Play Services for AR, USB OTG, and a supported Depth mode for autonomous navigation. The Android source requires Android Studio/JDK 17+, SDK 35 and Gradle 8.9 or a compatible version. No APK is included; build the companion before attempting live operation.

Read the full [setup guide](docs/SETUP.md) and [hardware acceptance checklist](HARDWARE-AND-ACCEPTANCE.md). Never bypass hardware or safety checks. Start with all wheels securely lifted, no payload, and an operator at the physical cutoff.

**Important limitations:** saved routes are only valid within the same continuous AR session. Resetting/pausing/restarting tracking requires reteaching. The prototype does not implement persistent home-map relocalization, drop-off detection or certified collision avoidance. The published test record distinguishes simulated/automated checks from unverified live tests.

## Development

Node.js and Android source, test fixtures and documentation are in this repository. See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [release process](docs/RELEASING.md), [security guidance](SECURITY.md) and [test results](TEST-RESULTS.txt). Please report bugs with reproducible logs scrubbed of network addresses, credentials and private route/camera data.

## Credits and community

RoboRoute is developed by [Master Gadgets](https://mastergadgets.com), an independent project, not an official OpenBot product. It interoperates with [OpenBot's open-source platform](https://github.com/ob-f/OpenBot) and uses Android ARCore, USB serial and WebSockets. See [third-party notices](THIRD-PARTY-NOTICES.md).

If this project is useful, consider starring it, opening an issue with your hardware results, or submitting a pull request. We welcome reproducible improvements to smartphone-powered robotics.

RoboRoute's original source is available under the [MIT license](LICENSE); dependencies remain subject to their own licenses and terms.
