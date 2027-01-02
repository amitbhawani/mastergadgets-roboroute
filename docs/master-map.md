# Master Gadgets RoboRoute · Master Map 1.5.1

Keep the OnePlus Mapper 1.5 app and its settings. This is a full Mac package.
Park, release the arrows, click Finish drive and close the old server with
Control+C in Terminal. Unzip and open Start-Live-Robot.command. Requires Node 20+.
Open http://localhost:8081 and enter the new code. If the Mac Wi-Fi address changed,
use the new Android pairing address printed in Terminal. Keep that address private.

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
The original surveys stay independent. The combined view is rebuilt into a local
master-room.json with links and separate tracks, merged 10 cm cells
and sonar returns. Its orientation follows the selected pass. Only aligned distances
are added. These are metres travelled, not a measure of room area or coverage.
Geometry estimated from a moving phone or sonar can drift or match the wrong
place. Verify visually. Repeated patterns, featureless walls, moving furniture,
reflections or insufficient overlap may prevent matching. Keep the entire private
data directory backed up and out of GitHub. Unplaced passes stay in the original
files and the master index. Download map saves a PNG of the visible aligned survey while parked.
The raw log is bounded at 256 MB per launch.
Each survey saves up to 12,000 path points, 5,000 sonar endpoints and 20,000
geometry cells. Brief camera-only estimates are not used for travel.
This supervised test build has not been validated for autonomous arrival in your home.
