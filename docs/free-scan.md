# Master Gadgets RoboRoute · Free Scan for OnePlus 13R Pilot 1.4

Keep your existing Pilot 1.4 phone app and USB connection. This Mac app needs Node 20+.
Park and disarm the robot. Close the previous Terminal server with Control+C.
Extract the whole ZIP, double-click Start-Live-Robot.command and open http://localhost:8081.
Enter the three-digit code from Terminal. If the phone did not reconnect, use the private
pairing address printed there. Leave tracking and persistent mapping enabled.

## Record one room over multiple drives

- Start anywhere in a new room with a stable camera position. Drive & scan creates
  a room without setting Home. Use the arrows to steer. Release to stop.
- An included private recovery, when present, appears automatically on first launch.
  "First" is the first recorded position, not Home. If no automatic match is available,
  park at a known point from the scan facing the original direction. Click Match position,
  then Use first position or select a point on the blue path. Only confirm the same
  spot and direction. If uncertain choose Separate scan. It keeps the old one in the list.
- Drive & scan appends to the active room. Finish drive parks the robot and saves
  the partial scan. With tracking intact, Drive & scan again extends it without realigning.
  An untracked interval leaves a gap. Long tracking loss stops the robot.
- Pin Home on path lets you click a previous position. Set Home here uses the parked
  robot's current position. Neither starts motion. With live localization and floor
  clearance use Choose destination and click measured floor to preview a route.
- Keep an adult at the physical cutoff. Use an unloaded robot on a clear level floor,
  away from steps, people and pets. Check braking and release before use. Verify
  location independently. Supervised research build. Physical return remains unverified.

## Data and limits

Blue is the observed path, sampled every 4 cm or ~10 degrees of rotation. Amber dots
approximate the front sonar endpoints relative to the phone. They can include false
echoes. Only the measured floor layer contributes clearance. 3D depends on the phone
supplying valid scene or spatial points. Missing observations remain unknown.
The survey autosaves about every 1.5 seconds during tracking and on stops, up to
12,000 path positions and 5,000 distinct sonar cells per room. A separate diagnostic
log saves incoming sensor data including poses, wheel RPM, IMU, sonar, depth and
scene samples when supplied, up to 256 MB per launch. No camera video is logged.
The map continues independently after this file fills. Close the app before backing
up or removing old private-sensor-trace files. Keep the data and pairing keys private.
Scans are under ~/Library/Application Support/Master Gadgets/RoboRoute/room-scans.
The earlier app's maps remain in their original location. This build leaves them intact.
