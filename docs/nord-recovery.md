# Master Gadgets RoboRoute 1.6.1 for OnePlus Nord CE5

Android only, compatible with Master Map 1.6.0 on the Mac. This is a side-by-side, debug-signed test APK. No change to the Mac map store. Always keep a backup of the Mac RoboRoute folder under Library/Application Support/Master Gadgets.

1. Park the empty robot. Stop driving. Keep the existing Mac server running. Close RoboRoute 1.6 on the phone, disconnect USB and install RoboRoute 1.6.1. Keep the original app installed.
2. Open 1.6.1, allow camera access and plug in the RTR-520. Choose 1.6.1 and allow USB access. If Android automatically opens the older version, clear its USB launch default or disable that app. Never clear its data.
3. Leave Record room geometry on. Enter the same private ws:// address from the Mac Terminal and the actual rear lens height in centimetres. Tap Connect. Check the robot, bumpers, cable and surroundings. Once parked with fresh wheel data and no new contact reports for 2.2 seconds, tap **I checked the robot · Reset stop**. If the event number keeps increasing, stop and check the indicated switch and wiring. A quiet interval cannot prove physical release.
4. Keep the phone mounted facing a well-lit area with distinctive stationary objects. Wait for Tracking and more than 100 cm of front sonar clearance. Open the existing /drive address in Safari, use the separate iPad code if prompted and leave the page visible. On the Mac at localhost:8081, select Enable iPad and verify the safety conditions before accepting.
5. An adult must supervise beside the power switch, with verified stopping, release, link-loss and steering behaviour, clear level floor, no people, pets, stairs or edges nearby. Use short supervised movements. Release to stop. The front sonar does not cover the sides or rear. Stop iPad ends the session. Verify the distance rises and the saved pass count updates. New tracks stay separate until there is enough overlap to match.

## Changes

The robot firmware sends collision events with a location code. It has no explicit switch-release message. The app shows location, report number and age, and treats an unknown signal as a stop. Repeated signals, stale wheel data, USB changes and rolling wheels prevent acknowledgement. A fresh controller connection and disarmed command are required after the local reset. A restored camera frame never grants drive permission. Old geometry samples are discarded from working memory when establishing a fresh frame. Original survey files stay on the Mac. An actual hardware fault can still prevent driving.
