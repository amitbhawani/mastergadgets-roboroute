# Security and safety

RoboRoute is an experimental supervised robotics prototype. Do not connect the dashboard or robot bridge to the public internet. It uses HTTP and WebSocket on a trusted private LAN; pairing tokens and three-digit browser access codes are not suitable protection on an untrusted network. The browser code locks out repeated guesses until server restart; keep the separate long phone pairing URL private. Do not forward ports.

If you discover a vulnerability, use GitHub's private vulnerability-reporting feature if enabled, or contact the project maintainer through [Master Gadgets](https://mastergadgets.com) without publishing exploitable details or credentials. Include the affected commit, reproducible steps and mitigation.

If a motor, stopping or navigation fault occurs, physically cut power and discontinue live use until the issue is resolved. Report sanitized logs and reproduce in simulation if possible. The application is not a safety-certified controller or a substitute for a person at the physical cutoff.
