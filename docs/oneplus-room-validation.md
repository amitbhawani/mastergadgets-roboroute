# OnePlus 13R room mapping validation

**Release held.** This branch is for engineering validation. There is no installer,
hardware approval or movement command in these experiments.

## Design references reviewed

* [OOMWOO](https://oomwoo.com/) and its [firmware](https://github.com/makerspet/oomwoo-firmware)
  separate board I/O from navigation. The reference [filter configuration](https://github.com/makerspet/oomwoo-one/blob/main/config/ekf.yaml)
  combines wheel velocity and inertial yaw rate. The [ROS navigation configuration](https://github.com/makerspet/oomwoo-one/blob/main/config/navigation.yaml)
  uses laser observations for localization and local obstacle costs. A single sonar range
  is not a laser scan. RoboRoute keeps separate local observations, stored map geometry,
  wheel and inertial checks and short-lived sonar risk. No vacuum board firmware is installed.
* [RTAB-Map](https://github.com/introlab/rtabmap/blob/master/corelib/src/Rtabmap.cpp)
  illustrates how to reject false returns to a remembered location. Here the paired
  Mac requires repeat geometrically consistent matches to references, with rejection
  of conflicting locations. This is limited place recognition, not global pose-graph SLAM.
* [ARCore supported devices](https://developers.google.com/ar/devices) lists the OnePlus 13R.
  [Automatic depth](https://developers.google.com/ar/reference/java/com/google/ar/core/Config.DepthMode)
  exposes both dense and raw data. Full depth is interpolated and used only for visualisation.
  Sparse confidence-filtered samples feed the floor grid. Runtime availability, frame age,
  physical lens height and device performance still matter. GPS never sets indoor coordinates.

## Integrated behaviour

The markerless Home frame survives on the Mac. A mapping drive sends the phone's
recording flag, which requests a local hold on tracking loss. The Mac zeroes
output, splits the path and disarms on prolonged loss. While stopped with fresh
zero encoders, the phone can restart a failed tracking session. Neither a
restart nor a place match clears a stop or begins a journey. When parked,
unexpected camera movement triggers a check of the location before new points
can be added. Small displacements can go undetected.

The coloured 8 cm voxel preview uses the phone camera and full depth estimates.
At least two different viewpoints must put a sample into a voxel. The 2D
overlay is display-only. The preview is bounded to 36,000 voxels, held in memory
during driving and flushed on stop. Loss of power before a flush can lose recent
colour changes. It does not identify furniture by name. Colour data and map files
can reveal private interiors. Keep them on a private network. Never commit them.

Near-floor diagnostics show the median third-nearest forward sample in left,
middle and right strips at camera height projected onto the floor plane, in cm
of forward distance. At least three distinct recent frames are required. The
value neither calibrates the chassis nor certifies driving. The dashboard's
clear-cell count uses the exact planning footprint, live grid and sonar risks.

## Reproducible bench evidence

Run `node scripts/front-coverage.mjs`, `node scripts/room-benchmark.mjs`,
`node --test test/room-benchmark.test.mjs` and `npm test`. The benchmark
uses a scripted survey in a synthetic 6 by 4.5 m room with three box obstacles,
a 72 degree forward field of view, 15 cm cells, deterministic missing samples,
perfect supplied poses and simplified motion. Obstacles are deemed detected
if a blocked cell is present within one cell of their rectangle. This is a
basic regression measure. It cannot certify measured geometry in a real home.

The independent scripted survey covered 1,033 of 1,078 free cells with 45 missed,
three obstacle matches and zero occupied cell centres marked free. A global
path existed. None of the four corner turns ended with the whole footprint
freshly verified. The autonomous tests hand off during the final straight after
a short pause. They use the same fixed controller thresholds in every case.

| Nominal handoff | Nearest simulated floor | Motor model | Outcome |
|---|---|---|---|
| 0.6 m | 40 cm | linear | stopped 14.4 cm from Home |
| 1.83 m | 40 cm | linear | held 1.33 m away, evidence expired |
| 1.83 m | 32 cm | linear | stopped 15.5 cm from Home |
| 1.83 m | 32 cm | no motion below 75% | stayed at handoff |

The 75% deadband is an adverse hypothetical. These parameters are not measured
optics, torque or braking performance. Changing only the simulated visibility
does not qualify a device. The real paired system must provide fresh floor
readings during a complete measured circuit, recognize Home after a restart,
and physically reach Home under supervision with zero final wheel motion and
a verified obstacle stop. Until then keep the release on hold.
