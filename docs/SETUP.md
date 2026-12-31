# RoboRoute V2.0 RC3 (Mac) — setup and physical acceptance
**Development release, not a certified safety system.** Mac-hosted controller for OpenBot RTR-520, a dedicated Huawei P30 Android bridge, and optional iPad browser. No gamepad, stock OpenBot discovery, Google login or internet signaling service needed. Physical operation has not been tested with this build. The Android component must be built and installed before live use.

## RC2 users — Mac-only update
Stop the RC2 Terminal with Control+C. Extract the RC3 Mac Update ZIP and double-click Update-and-Start.command. The update locates your RC2 folder (or asks you to select it), backs up changed files, preserves the phone pairing URL and local route data, and starts RC3. On Huawei keep the existing RC2 APK and tap Connect Mac if necessary. After switching tabs, click Take control again; no motor motion automatically resumes.

## 1. Try the dashboard, with no robot
Clone the repository or extract the source ZIP. From the project directory, run `npm ci` (Node.js 20+ required). Double-click `Start-Simulator.command`. Open http://localhost:8081 and enter the access code printed in Terminal. Take control, confirm the simulated checks, enable floor drive, record a route and save. The map and obstacle test in this mode are synthetic. Quit with Control-C. It cannot connect to hardware.

## 2. Build the Huawei companion (one-time development setup)
If the [GitHub release](https://github.com/amitbhawani/mastergadgets-roboroute/releases) has a compiled RoboRoute APK, download and install it on the Huawei. Follow the build steps below only if the APK is unavailable. On your Mac, install Android Studio if it is not already installed. In SDK Manager install Android SDK Platform 35 and the required build tools. Double-click `Build-Android.command`. It uses the installed Gradle or an OpenBot Android Gradle wrapper in Downloads if available. If that wrapper's Gradle version is incompatible, open this project's `android` folder in Android Studio and sync using Gradle 8.9 or a compatible version for Android Gradle Plugin 8.7.3. Build the debug APK. Transfer the resulting APK to your Huawei P30 and install it. Do not install outside trusted sources. Google Play Services for AR must be present and operational, and the app must report Depth supported for autonomous mode. The separate MG app does not overwrite the official app.

## 3. Pair with the Mac
- Stop any earlier MG and OpenBot server (Control-C in its Terminal).
- Use the same trusted private Wi-Fi on Mac, Huawei and iPad. Do not expose the port to the internet.
- Double-click `Start-Live-Robot.command`; keep Terminal open. Mac dashboard: http://localhost:8081. Enter the new three-digit access code.
- On Huawei: force-stop the official OpenBot app, mount the phone firmly with rear camera pointing forward, power the robot on, connect the original robot USB OTG lead and allow USB permission in **RoboRoute**. No Bluetooth/gamepad.
- Enter the exact Huawei pairing URL (starts with ws://) printed in Terminal into the RoboRoute Android app, tap Connect Mac. If Terminal says SIMULATION, quit and open Start-Live-Robot.command. If a private IP is not detected, use System Settings > Wi-Fi > Details > TCP/IP > IPv4 Address to replace MAC_WIFI_IP in the printed pairing URL.
- Enter the measured rear camera lens height above the floor in cm and tap Start/reset tracking. Keep the app visible; don't lock the phone. Then tap Enable control on the Huawei when USB and Mac are connected.
- In the Mac dashboard confirm RTR_520 feature report, actual voltage and sonar. Tap Take control if necessary.

## 4. Mandatory physical acceptance test (first live run)
Keep all wheels supported off the ground, fingers clear, one person at physical power switch. In Setup & hardware checks, enter the enclosing radius about the camera's ground projection, including tray. Remove the tray/payload for testing. A 30-second lifted-wheel test is available; verify forward/reverse/left/right directions, RPM, release and STOP, phone STOP and unplug/link-loss cutoff. Test lights and status sound. If any test fails, cut physical power and do not proceed. Test actual sonar near 20–30 cm and remove the object to at least 60 cm. Confirm both recorded readings. Test bumpers only safely with wheels lifted; inspect and re-enable locally afterwards.

Before commissioning autonomous operation, verify braking on a flat clear floor at the permitted motor setting, ample clearance, no stairs, people, pets or fragile objects; monitor from beside robot. This controller is not collision certified and has no drop-off detection. A 65% motor demand cap is **not** a guaranteed speed; if it cannot brake within the configured clearance, do not use floor mode. A 30-second lifted-wheel test is limited to 80%. Do not bypass these gates. Select the checks only once physically verified. Enable floor drive. On every change of hardware or setup, re-test.

## 5. Teach and repeat
1. Start at marked living-room location and heading. Observe a broad clear route and possible alternate corridor; visually verify clearance around the entire measured footprint while teaching; slowly move so the phone produces fresh depth and tracking. Tap Record with Living room → kitchen selected. Hold driving arrows. Stop at the kitchen and tap Save route.
2. Manually turn around until facing the return path. Choose Kitchen → living room, Record, drive and Save. Teach each direction independently.
3. Place robot at the correct starting mark and recorded heading. With floor drive enabled, tap Go to Kitchen / Come Back. The planner uses measured spatial waypoints and observed clear cells, not a timed motor macro. It may rejoin a later waypoint using an observed clear detour. It stops if sonar is too close, no safe known detour exists, position/depth becomes stale or the controller is lost. It does not drive around a close obstacle blindly.
4. Routes and measured map are written to `data/live-routes.json` on Save. They can be restored only while the same continuous AR session on the Huawei remains valid. **After phone restart, AR reset, tracking discontinuity, or app pause, teach both routes again.** No persistent global localization or relocalization is implemented; don't treat old coordinates as the home map. Never move the robot while tracking is unavailable.

## 6. Use iPad
Open the iPad URL printed in Terminal on Safari, enter access code. Release control on the Mac, then Take control on iPad. A control transfer disarms the robot. Only one controller can command motion; other logged-in devices can stop it. Keep the controlling browser visible and robot in sight, with an operator at the cutoff.

## What to verify before any sale
Read [HARDWARE-AND-ACCEPTANCE.md](../HARDWARE-AND-ACCEPTANCE.md) and [TEST-RESULTS.txt](../TEST-RESULTS.txt). This is experimental software, not a shipping product. Android RC2 compilation and signature verification passed; physical acceptance and commercial certification remain pending. Use only with a physically supervised unloaded robot until all checks pass; no liquid or payload without validating capacity, balance and braking with the manufacturer. Do not sell as a finished or bug-free autonomous delivery system.
