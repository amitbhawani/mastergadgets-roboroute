# Map Pilot 1.2 — continuous markerless mapping, supervised hardware qualification

Use the new Mac ZIP in its own folder with the matched Android APK. This starts a fresh map; previous installations remain untouched. The live planner is experimental and will refuse unknown or stale floor. Do not claim unattended robot-vacuum coverage. See [START-HERE](START-HERE.txt).

# Map-first research branch (not a release)

See [Map-first research and acceptance gates](docs/MAP-FIRST-RESEARCH.md). This pilot does not replace RC26, and new maps no longer require a printed marker. Create a map while stationary using ARCore camera/IMU tracking. On restart, confirm a fresh consistent real-depth match to the saved map before movement. Uncertain matches remain stopped. Physical qualification is pending. Mac Pilot 1.2 keeps the matched Pilot 1.1 Android APK, checkpoints the existing map during manual and autonomous movement, and provides explicit recovery at the exact original start pose.

## RC26 — Explore & Map / OnePlus 13R
- Existing RC25 Home marker, V1/V2, pairing and route versions remain in the original Mac data folder. The updater backs up and compares route files before startup.
- New supervised bounded Explore & Map uses only fresh measured footprint-clear floor, encoder and pose checks, 100 cm sonar clearance and low measured speed. No reverse or blind turns; stops on loss, no frontier, stall, or scan limit (60 s / 4 m / 2 m radius / 12 steps).
- Measured raw-depth floor recovery can establish a floor when ARCore has not identified a plane, using actual confidence-filtered depth across a broad footprint and a stationary temporal stability check. Cannot create depth from reflections/no-return.
- Start landmarks and alignment distance/heading on saved routes. Phone model and floor-source diagnostics.
- Matched Android APK uses Google ARCore-compatible Android phones including OnePlus 13R. Not tested on that physical device. No printed marker for new maps; measure lens height and keep the camera mounting position fixed. Never operate unattended or allow children to drive.
- Before any physical autonomy, confirm actual braking, manual directions, physical stop, loss watchdog, sonar, clear level floor and no nearby people/pets/stairs. No motion re-arms automatically after a fault.

# Master Gadgets RoboRoute

**Teach your robot a route. Send it on a delivery. Bring it back.**

An independent, open-source robotics project from [Master Gadgets](https://mastergadgets.com), targeting the OpenBot RTR-520 with an Android smartphone, a Mac-hosted control dashboard and optional iPad control.

**Historical prerelease: v2.0.0-rc.25 — Home-first continuous teaching.** Confirming an empty Home library captures the robot’s actual starting pose before a 180° turn. Existing V1 remains intact; a draft at the verified endpoint resumes when ready. Transient manual sonar or tracking holds now keep the session armed, cut motion, and preserve recording; fresh verified pose is required to append, and a new held control is required to move. The Android bridge no longer reconnects on ordinary sonar holds. 45 cm is the minimum separately verified RC stopping clearance; never intentionally hit obstacles. Full safety stops still disarm. All RC24 changes remain: RC23's recurring floor-plane mismatch no longer erases a valid home-anchor visual-inertial pose. Recording and verified paused-route saving are independent of depth; true camera/anchor loss still pauses recording and stops autonomous motion. Paused save uses only recorded waypoints and does not assert current location. Existing marker frame and route file formats are unchanged. The updater verifies/backs up V1 and preserves pairing; a one-waypoint draft still requires actual teaching. Full obstacle-aware navigation still requires fresh depth and all existing hardware interlocks. For the first supervised hardware proof, a saved straight 0.6–2 m route can be replayed with fresh anchored pose (camera + phone IMU), live encoders, sonar >=100 cm, verified braking and adult at physical cutoff. It is stop-only, no turns or detours, no people/pets/stairs, and requires entire corridor clear including space beyond the goal. It stops on pose/heading deviation, stale sensors, excessive speed, no progress, or STOP. The exact physical Huawei/RTR-520 run is not yet verified; do not treat simulations as hardware validation.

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

**Important limitations (legacy route mode):** persistent legacy routes require the same unchanged landmark and mount, fresh ARCore tracking, and verified live clearance. Temporary mode remains session-only. This is landmark-based relocalization, not markerless whole-home SLAM; no autonomous dead reckoning, drop-off detection or certified collision avoidance. The published test record distinguishes simulated/automated checks from unverified live tests.

## Development

Node.js and Android source, test fixtures and documentation are in this repository. See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [release process](docs/RELEASING.md), [security guidance](SECURITY.md) and [test results](TEST-RESULTS.txt). Please report bugs with reproducible logs scrubbed of network addresses, credentials and private route/camera data.

## Credits and community

RoboRoute is developed by [Master Gadgets](https://mastergadgets.com), an independent project, not an official OpenBot product. It interoperates with [OpenBot's open-source platform](https://github.com/ob-f/OpenBot) and uses Android ARCore, USB serial and WebSockets. See [third-party notices](THIRD-PARTY-NOTICES.md).

If this project is useful, consider starring it, opening an issue with your hardware results, or submitting a pull request. We welcome reproducible improvements to smartphone-powered robotics.

RoboRoute's original source is available under the [MIT license](LICENSE); dependencies remain subject to their own licenses and terms.

Direct RC manual mode requires fresh front sonar for forward motion and the Mac commands zero at or below the selected clearance (60 cm preselected; phone backup: 45 cm). It does not provide turn/reverse collision avoidance or a measured speed limit. Operate unloaded, directly in sight, adult at physical power switch, no children, pets, stairs or obstacles nearby; hold an arrow to move and release to stop. It permits supervised route teaching with valid tracking and sonar, not automatic delivery. Protected autonomous driving remains independently commissioned and sonar-interlocked.

### Standalone Mac distribution (recommended from Pilot 1.3 onward)

Future Mac packages should be full, self-contained builds carrying the server,
dashboard, all localization modules and locked Node dependency; do not require
any previously installed folder. Use `scripts/package-standalone.sh` and
`scripts/test-standalone-package.sh` for release packaging. The standalone
launcher stores map, route, visual and spatial sidecars and pairing in
`~/Library/Application Support/Master Gadgets/RoboRoute`, not the extracted
application folder. Deleting earlier download folders is safe after the user
has moved to this storage. Import of legacy map data is optional, explicit, and
never overwrites data already in the new location. Keep the actual data private.
