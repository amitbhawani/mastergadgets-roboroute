# RTR-520 hardware integration and acceptance checklist
The official firmware feature reply governs which board features are enabled. Presence in source is not proof that a particular production unit has that component populated or that its firmware is identical.

| Hardware | Implementation | Physical acceptance required |
|---|---|---|
| Four-wheel drive | USB serial differential left/right PWM; forward, reverse, pivot, deadman; phone watchdog + firmware heartbeat | Verify all wheels, directions, physical stop, USB and Wi-Fi loss, speed and braking |
| Front ultrasonic sonar | Actual reported centimetres, near/far commissioning, stop at <45 cm, stale readings fail closed | Measure known distances, compare UI, test sensor unplug, soft/angled/low objects and braking |
| Wheel encoders | Actual left/right reported RPM, feature flags for encoder positions; cross-check against AR pose for wheel jam/no progress | Verify changing RPM and stationary zeros, encoder availability |
| Bumper switches | Firmware events latch stop locally and on Mac; no claim of full perimeter coverage | With wheels lifted, trigger each installed bumper and confirm zero/latch |
| Main battery | Actual firmware voltage + low-voltage threshold; stale/low stops | Compare meter/manufacturer guidance; confirm low-battery protection without deliberate deep discharge |
| Front / rear LEDs and indicators | Firmware feature-gated front/back levels, RC7 camera brightness estimates for headlights with hysteresis, brake indication and motion-dependent turn signals | Test each present light independently; compare installed firmware behavior |
| Status LEDs | Feature-gated state patterns; no modification of native power/battery indicators | Inspect idle/record/mission/blocked/stop patterns on installed board |
| Chassis buzzer | No verified remote buzzer command in inspected upstream firmware; left to firmware | Confirm actual board/firmware support with manufacturer before adding control |
| Huawei speaker | Short phone-generated status/arrival/test tones; RC7 optional Android system speech at tracked destination | Test audio audibility and state transitions |
| Huawei camera | One ARCore camera session, JPEG preview to private LAN dashboard, RC7 pauses JPEG encoding while AR tracking remains active | Confirm mounting, orientation, preview and lighting stability |
| Huawei tracking / IMU | ARCore visual-inertial pose, spatial teaching and map coordinates | Validate pose + heading direction, drift, relocalization limits and tracking-loss stops |
| Huawei Depth | Confidence-filtered fresh Raw Depth points, floor-height validation, occupancy grid and A* detours; no stale reuse as fresh | Confirm actual Depth capability, frame freshness, correct floor/obstacle positions, repeats and blocked stops |
| Huawei battery | Battery % in dashboard; low reported phone battery prevents floor operation | Compare actual charge and check phone thermal behavior |
| Bluetooth, phone-to-phone controller | Deliberately unused; USB replaces Bluetooth, Mac/iPad Wi-Fi handles control | No competing controllers or USB readers |
| Other hardware/ports | No speculative commands to unknown components. Native USB connector, power switch and battery functions preserved | Confirm exact RTR-520 revision and supplied accessories with manufacturer |

## Live go/no-go gates
- Build and install the Android app; verify its USB permissions and camera/Depth on the actual P30.
- Every applicable hardware check above passes on the physical RTR-520.
- Confirm real stop distance is comfortably inside sonar gating distance, under the maximum permitted demand, with actual tray configuration tested separately. If it fails, prohibit floor drive; do not increase power or bypass checks.
- Run unloaded route both directions 10 times. Verify actual start/end marks and continuous tracking.
- Add a small non-fragile test obstacle in an already observed wide alternate corridor, from beyond the stopping margin. Verify a detour and rejoin only when mapped clearance is available. Block the entire corridor; robot must stop, never force its way through. No people/pets as test obstacles.
- Repeat link interruption, app pause, sonar failure and manual emergency stops. A physical operator is always necessary.
- A phone restart loses the coordinate frame; re-teaching is required. Persistent home-map relocalization is not implemented.
- Before commercial distribution: test across supported device/firmware variants, review battery and mechanical safety, authenticate/encrypt transport for untrusted networks, finish license notices and release signing, prepare support and update policy. The prototype uses trusted-LAN plaintext HTTP/WS, not production secure remote control.

## Reference material inspected
- RTR-520: https://openbot.heybene.ai/rtr-520
- Quickstart: https://openbot.heybene.ai/quickstart
- Firmware: https://github.com/ob-f/OpenBot/tree/master/firmware
- Firmware command implementation: https://github.com/ob-f/OpenBot/blob/master/firmware/openbot/openbot.ino
- Google ARCore device compatibility: https://developers.google.com/ar/devices
- Raw Depth: https://developers.google.com/ar/develop/java/depth/raw-depth
- USB serial library: https://github.com/mik3y/usb-serial-for-android
