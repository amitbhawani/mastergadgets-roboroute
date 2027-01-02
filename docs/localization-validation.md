# Localization validation — not a hardware-qualified release

Goal: one reusable metric map of the home; recognize a known location from natural
visual landmarks, plan a route to a saved destination, and reach Home again without
printed markers. No private camera images or maps belong in GitHub.

## Evidence path

- ARCore camera/IMU pose, metric feature cloud and raw depth (when supported and
  reported by the actual device), with image-patch landmark descriptors attached
  to measured 3D coordinates. Reacquisition requires geometrically consistent
  independent views; ambiguous matches are rejected.
- The phone gyroscope, gravity and linear acceleration and signed wheel RPM
  inform bounded short-gap estimates. Estimates do not authorize autonomous
  motion or add map clearance. GPS is not a reliable indoor room-scale reference.
- Sonar and bumpers are independent near-obstacle evidence. The persistent
  2D occupancy map and separate measured 3D voxel view use the recovered
  map coordinate frame; unknown space remains unknown. The 3D view is not a
  photorealistic mesh or semantic room model.
- Saved map data and landmark/model sidecars are local. Tracking interruptions
  do not erase the stored map. A new AR origin must be aligned before adding
  observations, and localization recovery does not start the motors.

## Real robot acceptance (pending)

Use a flat, enclosed, clear, unloaded area, with an adult beside the robot
and physical power switch accessible. Check genuine device sensor capability
and timestamps. Map a small room containing stable textured landmarks, then
verify independently measured map geometry and safe stopping against a real
obstacle. Save Home and a nearby destination. Restart tracking while stationary
and prove the same physical Home pose is recovered from natural landmarks;
verify map coordinates are preserved and no motor starts on recovery. Drive
the short known-clear journey and back under supervision; record a real
arrival and zero wheel motion, and repeat with a newly observed obstruction.
Stop if localization or clearance cannot be established. Fresh, usable
depth/clearance coverage remains necessary; a single forward camera may not
cover the complete swept footprint. A hardware acceptance failure is not a
successful release. Do not replace the current release on software tests alone.

Source-only validation branch, not a new public pilot or installable release.
