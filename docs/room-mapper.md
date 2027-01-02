# Master Gadgets RoboRoute · Room Mapper 1.5

## Start in any clear part of your room
1. Park and disarm. End the old Mac server with Control+C and close the old phone controller.
2. Extract the full Mac ZIP. Open Start-Live-Robot.command. Node 20+ is required.
   Open http://localhost:8081 and enter the Terminal's three-digit code.
3. Install the matching RoboRoute Mapper APK on OnePlus. It installs alongside 1.4.
   Plug in the robot via USB. Choose RoboRoute Mapper if asked and approve camera and USB.
   Enter the Terminal's private Android pairing URL and measured lens height in cm.
   Leave Record room geometry on. Tap Connect / reset local stop after inspection.
4. Park anywhere with a view of distinct objects. Use Drive & map (or Drive from here
   if an old scan is unmatched). Confirm the actual operator and stop conditions.
   Steer with the arrow keys. Release them to stop. Overlap passes, look at furniture
   from more than one angle and avoid abrupt spins. The path and scan counts update.
   Finish drive saves and disarms. Continue in the same tracked room with Drive & map.
5. While parked use Plan a route and select two positions on a continuous blue path.
   The purple preview is saved locally. It does not move the robot. Select Set Home
   and click the blue path whenever ready. A Home pin does not certify a safe route.

## How to read the room
The blue line records the phone's tracked path. Teal cells are 3D camera features.
Grey surfaces come from observed depth. Amber dots are estimated sonar returns.
Faint blue rays show sensor coverage. Small purple dots mark brief camera-only estimates
when the anchored position failed. The display is a partial survey. Unseen areas,
glass, low surfaces and stairs can be missed. Geometry can drift, especially on
reflective floors. Only the separate measured-floor system can authorize navigation.
The display, sonar rays and route sketches cannot provide clearance. Do not rely
on a floor plan, collision avoidance, autonomous exploration or return being available.

## Returning to a saved room
The Mac keeps an independent file for each scan. If it recognizes the room, verify
the match. If unsure, Drive from here starts a separate scan without erasing the
old one. To extend an unmatched scan, select it, park at a known recorded position
and use Match saved position. Confirm the exact heading. The robot never resumes
motion automatically. A sustained loss of tracking stops the drive. Camera references
can restart while disarmed. If camera tracking itself fails, stops and gaps are expected.

## Data
Stored under ~/Library/Application Support/Master Gadgets/RoboRoute on this Mac.
First launch with no room scans checks up to 12 recent local diagnostic logs
(max 21 MB each, 65 MB total), recovering the longest single tracked session above
0.5 m. No old app folder is required. The original files stay in place. Keep the
private data folder backed up and off GitHub. No photos are written by the mapper.
Path checkpoints are about 1.5 seconds apart, room detail about 2 seconds. Per scan
limits are 12,000 saved positions, 5,000 sonar marks and 20,000 room cells of 10 cm.
The separate raw telemetry log is capped at 256 MB per launch. Do not expose the
server or pairing address outside your trusted LAN.

Supervised test build. Use an unloaded robot, an adult at the physical power cutoff
and a clear level area away from people, animals and stairs. Check braking, direction,
release and loss of control before use. No physical autonomous arrival is claimed.
