# Master Gadgets RoboRoute

Master Map 1.6.2 for Mac · Android 1.6.1 for OnePlus Nord CE5 · OpenBot RTR-520

[Mac download](https://github.com/amitbhawani/mastergadgets-roboroute/releases/tag/v2.1.0-pilot.1.6.2) · [Android app](https://github.com/amitbhawani/mastergadgets-roboroute/releases/tag/v2.1.0-pilot.1.6.1) · [Setup and operation](docs/master-map.md)

The Mac records each drive, saves survey revisions and shows which observations belong together. Drive with the Mac or an iPad on a trusted local network. Set Home later. An installation already running the Nord 1.6.1 app needs only the Mac package.

## Start

1. Park the robot, finish any drive and stop the previous server with Control+C.
2. Extract the Mac ZIP and open Start-Live-Robot.command with Node.js 20 or newer installed. The standalone package includes the server dependency.
3. Open [the dashboard](http://localhost:8081) and use the code printed in Terminal. Pair the phone if needed. Expand Drive history to check recording.
4. Inspect power, bumpers, tracking, sonar and braking before supervised driving. Keep an adult at the physical power switch. Stop on a fault. A camera preview alone cannot establish readiness.

## What the map means

- [Room surveys](master-room.mjs) retain separate passes until there is corroborated overlap. Original scans remain on the Mac.
- [Visual matching](slam.mjs) and [pose graph correction](pose-graph.mjs) refine survey tracks where enough landmarks agree.
- [Relocalization](relocalize.mjs) uses [bounded translation search](correlative-search.mjs) on measured depth. See [research and limitations](docs/MAP-FIRST-RESEARCH.md).
- [Drive history](drive-history.mjs) separates a contact report, a sonar warning and a phone stop. It stores event records and compressed map revisions. [Raw telemetry](sensor-trace.mjs) is saved in parts while the server receives it.

This is a supervised prototype. A long drive or a visually matched loop does not establish a continuous patch of clear floor. Unknown space stays unknown. The software cannot guarantee autonomous return or unattended obstacle avoidance.

## Local storage

The launcher reuses ~/Library/Application Support/Master Gadgets/RoboRoute. Back up that entire folder. Keep maps, logs and pairing data private. No upload is needed. Check free space periodically.

## Development

Run npm ci and npm test. Run bash scripts/package-master.sh to build the standalone ZIP. The tests cover software behaviour. Physical qualification requires the actual robot.

[MIT license](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md) · [Master Gadgets](https://mastergadgets.com)
