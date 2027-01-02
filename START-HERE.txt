# Master Gadgets RoboRoute · Master Map 1.6.2

Keep RoboRoute 1.6.1 on the Nord CE5. A fresh install needs camera and USB permission, measured lens height and the pairing address shown in Terminal.
Park, release the arrows, click Finish drive and close the old server with
Control+C in Terminal. Unzip and open Start-Live-Robot.command. Requires Node 20+.
Open http://localhost:8081 and enter the new code. If the Mac Wi-Fi address changed,
use the new Android pairing address printed in Terminal. Keep that address private.

## iPad drive only

Use trusted home Wi-Fi. Keep the full Mac login and the OnePlus pairing link private.
Open the iPad drive-only URL printed in Terminal (ends in /drive) in Safari and
enter the separate iPad code. Keep that tab visible. With the robot parked,
wait for phone tracking, stopped wheels, healthy hardware and more than 1 m
of front clearance. An adult on the Mac clicks Enable iPad and verifies
the conditions. This hands over manual steering only. Use one arrow at a
time. Diagonals steer while moving. Stop iPad or STOP ends the session.
The centre Pause button stops motion while keeping control. Release and
press an arrow again to move. Brief tracking gaps stop motion immediately.
A fresh press is required after tracking returns. A sustained tracking loss,
a connection timeout, switching away from Safari, or a safety stop requires
a fresh adult start from the Mac. There is no periodic approval timer.
The enabled iPad gets a front camera preview even if the Mac preview is off.
Use Hide camera to save bandwidth. Expect about two frames per second.
Stale images disappear. Always watch the robot directly.
This is a prototype, not a toy. An adult must first check braking, release,
STOP and link loss, stay at the physical switch and keep people clear.
Maximum command 80%. A 1 m front stop cannot protect the rear or sides.
A new Terminal launch rotates both codes. Do not expose the server online.

## Map first
The controller opens on Master map. Existing scan folders under
~/Library/Application Support/Master Gadgets/RoboRoute/room-scans are read automatically.
Wait for stationary tracking. Leave Record room geometry on in the phone app.
Choose Drive & map. Confirm the conditions only after physically checking them.
Hold ↑ with ← or → to steer. Release the arrows to stop. Use an unloaded vehicle
on a level clear floor with an adult next to the power switch. Stay away from people,
animals, edges and stairs. Verify actual braking distance, direction, STOP, release,
and USB/Wi-Fi loss before driving. Do not rely on the app to prevent collisions.

Blue is the current pass. Violet is earlier travel aligned with this pass. Amber
is sonar. A waiting pass is saved separately until sufficient overlap is measured.
Drive past the same distinctive furniture from similar angles to build overlap.
A third pass can connect two earlier passes. Finish drive saves and disarms.
The matcher runs on the Mac while the server is open. The home pin is optional.

Forward motion pauses for a missing or stale distance reading and for a reading
inside the selected stop distance. A physical bumper event is separate. Release
the arrows and check clearance, cables and the sensor. Resume only with a valid
reading and room to brake. Mapping can continue through a front pause as long
as position remains valid. A tracking loss can leave a gap. Never drive blind.

## Destinations
After parking, open Destinations to see saved passes, Home, preview and travel controls.
Choose destination accepts a point on independently verified floor with a valid
route. Automatic matches are approximate visual references only. They do not enable
motion, turn unknown floor into free space or splice recorded routes. A violet line
is not clearance. Use the scan selector to inspect originals. When recognition
is uncertain, optional manual matching still needs the exact location and heading.

## Storage and limits
The Mac compares every pair, including older scans with no link to the live
robot. The counts show total travel including repeat visits. Each section
has its own coordinates until new observations connect it. The small
previews show other connected groups, each at its own scale. Coral indicates
estimated obstacles supported by multiple passes without a contradicting
ray or driven centreline in that cell. Unexplored space stays unknown.
The main view follows the live frame. The private file includes original
tracks, cell measurements and sonar, links, transforms, stable aligned sections
and unresolved passes. The first migration backs up the earlier file.
Let the background rebuild finish. Check the pair count before closing.
No recorded video or phone keys are included. Keep the original folders too
for visual recognition and future rebuilds.
The original surveys stay independent. The combined view is rebuilt into a local
master-room.json with links and separate tracks, merged 10 cm cells
and sonar returns. Its orientation follows the selected pass. All recorded distances count toward total travel. These are metres travelled, not a measure of room area or coverage.
Geometry estimated from a moving phone or sonar can drift or match the wrong
place. Verify visually. Repeated patterns, featureless walls, moving furniture,
reflections or insufficient overlap may prevent matching. Keep the entire private
data directory backed up and out of GitHub. Unplaced passes stay in the original
files and the master index. Download map saves a PNG of the visible aligned survey while parked.
## Drive history

Master Map starts recording when the Mac server launches. The phone must be connected for live samples. The Mac shows the latest 60 events, search and export. Open Drive History.command opens the private archive. Keep the entire RoboRoute data folder backed up. The event files and map snapshots can reveal the layout of your home. Never upload them to a public repository.

- drive-history/events-*.jsonl records time, survey, position when verified, local stops, bumper reports, sonar warnings, tracking, power, drive and controller changes. A red contact marker is only placed on a matching survey with a fresh position. A contact reported after reconnect can have an unknown location. Unreported hits during a lost connection cannot be reconstructed.
- drive-history/map-*.json.gz preserves compressed revisions of the master survey when the server reads changes. Original surveys and their visual records remain in room-scans.
- private-sensor-trace-*.jsonl captures incoming measurements and motor commands in 64 MB parts. The recorder retains older parts. Archive periodically. Raw capture and new map snapshots pause below 1 GiB free. Make space and restart while parked. Check Drive history for recording warnings.
- The history summary distinguishes travel from floor evidence. If floor evidence is insufficient, keep the robot parked. Check tracking and depth before attempting a destination.

Each survey saves up to 12,000 path points, 5,000 sonar endpoints and 20,000
geometry cells. Brief camera-only estimates are not used for travel.
This supervised test build has not been validated for autonomous arrival in your home.

## Visual mapping

Start at any point. Drive and map a short slow circuit, returning to a distinctive view in the same direction. Keep the camera steady and well lit. Watch for the new keyframe count to rise, then finish the drive and let the background update complete. Mint shows corrected survey tracks. A loop constraint is a pair of matching views supported by another view. A single circuit may produce many constraints, or zero if evidence is weak.

The Mac keeps a one-time verified copy of existing room-scans beside that folder before migration. Keep your own backup too. New private .survey.slam.jsonl records hold timed features, depth and sensor observations. Never publish them. Rebuilding uses the original survey every time. Pose corrections affect the survey display only. Old untimed cells cannot be corrected individually. A continuous-looking path or a successful alignment is insufficient to authorize driving.

The Android app uses ARCore camera and inertial tracking. It supplements sparse features with textured corners located by measured depth or two-view triangulation. The Mac checks appearance and 3D geometry, fits a robust planar pose graph with calibrated wheel and gyro evidence when available, and compares independent scans using sonar and measured scene structure. Reflection, repeated furniture, uncertain scale and motion blur can still cause errors. Do not use for unattended navigation.
