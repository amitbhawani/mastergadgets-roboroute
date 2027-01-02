# Map Pilot 1.2 (Mac-only continuous mapping update)

- Checkpoint aligned measured floor and obstacle evidence while moving and flush the last verified data before a tracking session changes.
- Keep saved map and pins visible during location recovery. Confirm the exact original map-start pose as a manual markerless recovery option; never rearm on alignment.
- Use valid regular phone depth frames as a secondary matching source when the dedicated probe is unavailable.
- Compatibility: Android Map Pilot 1.1 remains installed; update existing Mac folder in place with private backup. Physical autonomous operation remains unqualified.

# Map Pilot 1.1 (v2.1.0-pilot.1.1)

- Markerless local camera/IMU origin, persistent map and destination pins.
- Restart alignment from two consistent live-depth scans, followed by explicit stationary location confirmation. Uncertain location remains stopped.
- Separate storage for legacy marker maps and new markerless maps. Existing paired prerelease remains unchanged.
- Matched Mac and Android builds; physical autonomous operation not yet qualified.

# Unreleased — map-first research

- Global frontier planning, persistent pins, conservative replanning, stationary depth-to-map candidate search.
- Research-only directional occlusion/sonar simulation and private raw telemetry evidence capture.
- Hardware navigation acceptance pending; no release or update package.

## 2.0.0-rc.26
- Supervised bounded Explore & Map with fresh floor footprint validation and separate Android mode/watchdog; zero on loss and retain persisted map, routes unchanged.
- Raw-depth floor recovery using confidence-filtered measured point distribution and stationary stability, no synthesized floor. Route start/heading and Android model diagnostics.
- Mac data-only backup verification, remove stale fallback draft injection. OnePlus 13R compatible matched Android build, physical acceptance pending.

## v2.0.0-rc.25 — Home-first continuous teaching

- Capture actual Home starting pose before turning, with no overwrite of V1.
- Keep RC connected and armed through ordinary sonar/tracking holds; zero motor output, retain draft, recover at verified endpoint. No automatic movement.
- Match selected front clearance on phone and Mac; local sonar hold no longer reopens socket.
- One RC confirmation dialog, preserve mapping, depth and RC24 straight proof. Real floor journey still pending.

## v2.0.0-rc.24 — one supervised journey proof
- Separate ARCore visual-inertial pose from floor-depth state; invalidate clearance immediately on floor recheck or mismatch, retain authentic pose and unchanged marker frame.
- Save validated paused waypoints even away from endpoint (no inferred gap or destination claim); archive the draft only after successful saved route write. Keep durable draft/route backup across upgrades.
- Explicit supervised short straight-route proof, live anchored pose, wheel RPM, verified sonar and braking, 100 cm clearance, bounded speed, no blind turning or detouring. Full mapped navigation retains fresh depth gate.
- Complete simulated capture, persistent restore, save, restart, tracked straight arrival and fault stops. Physical acceptance remains pending.

## v2.0.0-rc.23 — Floor recovery and durable drafts
- Correct the stale floor-plane lockout: after a discrepancy, only a fresh, stable same-plane/same-level candidate may automatically recover. Deliberate local floor/lens-height recheck is required to select a different level. Keep the original landmark anchor/session; no old depth accepted.
- Authenticated updater reads a stationary live RC22 draft before restart. Confirmed home-frame drafts checkpoint locally and restore as non-replayable drafts, requiring original marker and endpoint verification. Invalidated drafts archive instead of replaying.
- No safety threshold or motor protection relaxation. Live RC22 observation recovered one V1 waypoint only, not a complete route; no missing segment fabricated. Physical acceptance pending.

## v2.0.0-rc.22 — Continuous route teaching (Mac only)
- Normal RC sonar hold stops motion, not the route lesson. Sensor-related stops keep the existing draft; explicitly re-enabling manual driving automatically resumes capture when the same stationary tracked endpoint and fresh sonar are verified. Never rearm or command motion automatically.
- Save a paused route at its last verified endpoint without appending an unobserved segment. Eliminate the teaching wall-clock timeout while retaining route point limits. Explicit emergency stop, invalid map, stale telemetry, bumper, and watchdog protections remain.
- Mac-only; keep RC20 APK. Save unsaved RC21 draft before restarting. Physical route continuation and delivery still require verification.

## v2.0.0-rc.21 — Mac-only controller confirmation fix
- Home marker confirmation atomically acquires an unowned controller while disarmed; no prior Take control required. Other owners, moving/armed robot, stale marker or invalid frame remain blocked.
- Nonblocking confirmation dialogs prevent heartbeat starvation; no timing or motor protection relaxation. Keep Android RC20.

## v2.0.0-rc.20 — Persistent home map
- Offline ARCore fixed 18 cm visual landmark defines a consistent local frame across restarts. Route versions, practice results, historical occupancy and learned encoder diagnostics persist on Mac.
- Reacquire and confirm the marker/mount; stale floor remains historical, observed obstacles conservatively retained. No blind replay, position-jump or moved-marker reuse. No conversion of RC19 temporary routes.
- USB attach handling, permission/replug recovery and explicit serial-data diagnostics. Android host-mode charging cannot be disabled from a normal APK.
- Physical landmark, reboot and playback testing remain pending.

# RC19 — 2027-01-01 (Mac + Android)
- Prioritize ARCore navigation capture before optional low-resolution preview. Poll each distinct frame for new raw depth, prefer RAW_DEPTH_ONLY when supported, preserve raw-frame timestamp freshness and confidence filtering, and report actual tracking failure and point counts.
- Show a visually distinct last-known (not live) pose and paused route endpoint; require fresh pose and return to the same heading/location before resuming. Clear depth freshness on tracking loss. No untracked motion is recorded or replayed.
- Switch from stationary protected floor mode to supervised direct RC without an emergency-stop cycle. Keep the 80% RC command and protected autonomous limits.
- RC18 physical observation: connection/camera/USB healthy, V1 draft paused with tracking unavailable, later sonar 49 cm and 11.41 V. Exact camera failure unavailable in RC15. RC19 physical validation pending; APK install starts a new AR session.

# RC18 — 2027-01-01 (Mac only)
- Import existing RC17 route as V1; retain immutable route versions per tracking session, paired directions, active version preview, version-specific practice results and selection. Backup legacy route format before migration; old coordinate sessions are archived, not replayed.
- Map-first planning: manual exploration updates live depth grid, then click known-clear destinations with the robot disarmed. Preview and save a version without motor output. Reject unknown/blocked cells, shifted start pose and stale depth.
- Replace mandatory 20–30 cm / 60 cm sonar placement sequence with regular fresh sonar sample proof and explicit measured response confirmation for autonomous commissioning. Braking, tracking, depth, safety stops, current physical supervision and the same speed/clearance limits remain.
- The user's RC17 live dashboard confirmed a saved kitchen route, active tracking, floor mode and waiting for fresh depth. RC18 physical practice/playback is not yet verified.

# RC17 — 2027-01-01 (Mac only)
- Record/resume/save spatial routes in the existing direct RC mode, without repeating near/far sonar commissioning while teaching. Require fresh tracking and sonar; pause and stop if either is lost, and invalidate the map/draft on a position jump.
- Keep motor output, stop-on-release, bumper, USB, battery and network protection unchanged. Recording does not authorize autonomous drive.
- Separate Prepare autonomous delivery from manual driving, after a route has been saved. It disarms stationary RC without latching an emergency stop and uses the existing protected setup. Autonomous commissioning, fresh depth and route start checks remain required.
- Verified via software tests; physical recording and delivery remain unverified.

# RC16 — 2027-01-01 (Mac only)
- In direct RC, offer 45 and 60 cm clearances; preselect 60 cm in the dashboard, preserving 100 cm backend default for missing settings.
- Explicit braking verification applies separately to any smaller clearance. RC15 Android's independent 45 cm stop, physical STOP/bumper, and link watchdogs remain.
- A normal Mac front block keeps manual mode armed. 30 cm or disabled protection is not supported; real braking margin is unverified.

# RC15 — 2027-01-01
- Fix foreground phone reconnect, persistent saved URL, retry with capped backoff, USB recovery, and readiness handshake after disarmed command. Keep motor watchdog and explicit local STOP/bumper latch; reconnect does not resume motion.
- Live RC14 diagnosis: front sonar 98–99 cm with 100 cm cutoff, robot voltage 11.76 V. Retain 80% RC command, default 100 cm stop and selectable 75 cm (verified braking only)/125 cm.
- Rename direct RC to Start driving; one confirmation per live page, route driving separate. Expose blocked clearance while remaining armed; no repeated connection taps for normal link loss.
- Physical RC15 acceptance remains pending.

# Changelog

## 2.0.0-rc.14 — combined steering and 100 cm forward stop
- Mac-only update. RC13 Android and firmware unchanged.
- Hold forward/reverse plus left/right concurrently; mix the two motor demands for curved motion. Single direction still drives straight or pivots; diagonal pad buttons also work with one pointer. Opposing inputs neutralize. Final release, pointer cancellation, blur and controller-loss stops remain.
- Direct RC forward travel (including arcs) stops at or below 100 cm, with reverse/pivot available to the supervising operator without clearing a normal obstacle stop. Require fresh input to restart forward; stale sonar still latches a stop. RC13 phone independently protects forward at 45 cm.
- This is a motor-command threshold, not a guarantee of 100 cm final clearance. Verify physical turning and stopping on the actual robot.

## 2.0.0-rc.13 — direct RC control separate from navigation
- Follow upstream OpenBot's direct left/right USB motor control and independent heartbeat architecture.
- Direct RC uses a distinct phone capability and wire mode. It does not use ARCore speed, RPM-based speed estimates, position jumps or camera tracking as motor gates. Protected route driving retains those spatial guards.
- Retain the 80% maximum demand, short ramp, release-to-stop, controller/network/USB/firmware watchdogs, bumper and battery checks. Fresh front sonar is required for forward movement; stop below 45 cm. Turns and reverse need direct operator supervision.
- Preserve phone stop reasons in hardware telemetry. Matched Android and Mac required; hardware acceptance remains pending.

## 2.0.0-rc.12 — anchored camera motion and stop diagnostics

- Live RC11 inspection confirmed a speed latch and a separate position jump. ARCore world coordinates can change between frames; use one tracked anchor for camera pose, floor height and depth point coordinates. Correct time intervals using Android monotonic capture timestamps, not packet-arrival times.
- Retain 80% RC command, 0.65 m/s camera-speed stop, deadman, battery, bumper and connection interlocks. Do not claim actual ground speed is known solely from camera estimates.
- Preserve the triggering speed, angular rate, displacement, sample duration, demand, encoder readings and sonar in last-motion-stop diagnostics.
- Tests show a burst of Wi-Fi packets representing 0.4 m/s no longer produces a false overspeed; a real above-limit position change still stops. No hardware acceptance claim.

## 2.0.0-rc.11 — matched 80% RC manual command

- Actual owner reports no floor motion below 80%; remove RC10's encoder-driven 30% hold and learned reduced ceiling. Ramp 65% → 72.5% → 80% with held input. Do not confuse PWM with actual ground speed.
- Mac and Android RC frame limits both accept 80%; new capability flag prevents mixed-version 80% operation. Protected floor/auto remain capped at 65%, with obstacle protection unchanged.
- Retain physical overspeed, deadman, emergency, battery, bumper, tracking and connection watchdogs. Supervised RC only; physical acceptance still pending.

## 2.0.0-rc.10 — Mac-only RC power stabilisation

- Live RC9 captured repeating cycle 30% → 43% → 62% → 0% and speed governor, despite already measured wheel rotation at 30%. RC now holds the working power while motion is measured, ramping slowly only while stationary. Short overspeed cuts power immediately and learns a lower ceiling; sustained overspeed still latches.
- Separate input-expiry status; deadman, emergency, bumper, tracking, battery, Wi-Fi/USB and protected route stops unchanged. Keep RC9 Android installed.
- 55 automated tests passed; physical continuous driving pending.

## 2.0.0-rc.9 — supervised RC manual mode

- Live evidence: RC8 falsely reported a 35 cm obstruction according to the operator; both forward and reverse were blocked. Added a distinct RC mode with sonar advisory only, for an unloaded robot under direct adult supervision with a clear area and physical stop.
- Actual bumper, battery, USB, Wi-Fi lease, hold-to-drive, tracking and speed safeguards still operate. No route teaching or autonomous delivery in RC mode; no bypass in protected mode. Matched RC9 Android required; stock firmware unchanged.
- Camera preview can stream even when spatial tracking is paused (motors remain protected).
- 52 automated tests passed; actual hardware motion remains to be verified.

## 2.0.0-rc.8 — Mac-only drive stability

- Live RC7 evidence: sonar 46 cm commanded 2% PWM; repeated stop on 0.65 m/s raw pose speed. Now stop cleanly at unusably low sonar cap, ramp output from 30% with time-gated adjustments, and immediately output zero for above-limit raw speed while requiring window-confirmed motion to latch. No higher motor or sustained speed limit.
- Rear running lights and automatic turn indicators can be disabled; brake and hardware safety status remain. Existing RC7 Android unchanged.
- 48 automated tests passed, including transient and sustained speed, sonar stop, and accessory commands. Physical continuous drive and autonomous depth remain unverified.

## 2.0.0-rc.7 — integrated hardware and route experience

- One-tap delivery when an adult has commissioned the current connection, route start is matched, and live tracking/depth/sonar are healthy. Safety stop still requires deliberate restart.
- Manual and automatic approach regulation, encoder + visual stall checks, brake light signaling, center stop on delivery, paused route recovery in the same coordinate frame.
- RC7 Android captures fresh depth whenever available, gives specific status, pauses JPEG encoding on request while preserving AR tracking and samples scene brightness for automatic headlights. Arrival can be spoken by phone TTS if available.
- 46 automated tests passed locally; physical acceptance remains pending.

## 2.0.0-rc.6 — 2026-12-31 (Mac-only)

- Live RC5 stop identified: measured speed exceeded supervised limit; bumper also latched.
- Manual floor output ramps from 40% to the existing 65% maximum only while a direction is held, and reduces proactively as measured speed rises. Progressively throttle near front obstacles starting at approximately 75–117 cm depending on measured speed, with the existing 45 cm stop boundary. Hard overspeed, bumper, sonar, battery and link stops remain.
- Keyboard arrows use the same held-input watchdog as the on-screen arrows; releasing or losing focus stops movement.
- 39 automated tests passed. Live continuous driving and route replay remain unverified. Existing RC2 and RC5 Android companions retain pairing compatibility.

## 2.0.0-rc.5 — 2026-12-31

- One Start driving action claims ownership and clears a previously inspected stop without auto-motion. Visible exact readiness guidance; telemetry and accessories are collapsed.
- A first-time 250-ms supervised floor-braking test at the existing 65% command cap with a metre of measured front clearance. No recording, repeated motion or autonomous mode during the test.
- Optional Android Connect / prepare action uses the saved local URL, waits for USB/command handshake and enables exactly once; never resumes motion on a fault. Existing RC2 Android remains compatible.
- 32 software tests passed locally. Lifted-wheel motion was reported by the owner on RC4; floor acceptance and real-world depth/navigation remain pending.

## 2.0.0-rc.4 — 2026-12-31 (Mac-only)

- Correct handling of bounded negative telemetry ages from RC2 USB/phone clock races: retain only the previously validated timestamp; lower readings still stop; never extend freshness limits.
- Battery readings now show age, cutoff and readiness; separate low-voltage and stale-reading stop reasons.
- Bench test retains 80% command cap and shows countdown.
- Five added regression tests, 28 total. Physical reproduction and validation still pending. No Android update needed.

## 2.0.0-rc.3 — 2026-12-31 (Mac-only)

- Fixed expired browser ownership: a stale owner is released whether disarmed or moving. Reclaiming never re-arms or revives previous motor commands.
- Every page loads with a unique controller ID; hidden tabs release control and stop.
- Clear control status and explicit Huawei enable-control instruction.
- Added unit and real HTTP regression tests for reclaim and Clear stop.
- Existing compiled Android RC2 companion is unchanged; in-place Mac update preserves its pairing URL and local route data.

- Mac camera preview can be hidden without interrupting AR tracking (phone camera and its image stream remain active).

## 2.0.0-rc.2 — 2026-12-31

- Always display live Huawei WebSocket pairing information, even when automatic Mac Wi-Fi IPv4 detection fails. Simulator clearly explains why it cannot pair.
- Random three-digit dashboard code; failed-login lockout, with the long phone token kept separate.
- Automated Android debug APK build, verification and release artifact workflow.
- Eighteen local Node tests pass. Real hardware acceptance pending.

## 2.0.0-rc.1 — 2026-12-31

First public source pre-release of Master Gadgets RoboRoute.

- Dedicated Android USB bridge and local Mac/iPad dashboard.
- Spatial route recording, known-clear occupancy mapping and guarded A* replanning.
- Firmware capability-gated telemetry, indicators, lights, and phone-generated status sounds.
- Route archive scoped to a continuous AR session.
- Controller lease and watchdogs; simulation isolated from physical hardware.
- Fifteen automated software tests, including HTTP/WebSocket mock-peer integration.

**Not yet verified:** Android build/install, actual RTR-520/Huawei P30 hardware, real-world navigation, real Mac/iPad browser rendering. No signed APK or commercial-grade safety certification. Earlier private experiments are not released because they used superseded connection mechanisms and are not current supported versions.

Future versions will be maintained in this repository with separate Git tags, release notes, and test evidence.


## v2.1.0-pilot.1.3 — matched localization hardware pilot

Persistent natural scene landmarks, measured 3D voxels, independent phone inertial / wheel evidence and bounded stationary relocalization. Complete in-place Mac update carries all modules and preserves map/pairing files. Hardware acceptance pending.
