# Contributing

Start with a reproducible URL behavior or a small local HTTP fixture. Describe what the site serves, what PageGate reports, and why the report is wrong or incomplete.

Run `npm ci --ignore-scripts` and `npm test`. For interface changes, run `npm start` and check the local scan flow and a saved comparison. `npm run build` creates the static report viewer. Keep browser files dependency-free and use relative asset paths for repository hosting.

Preserve the distinction between confirmed failure and unverified evidence. Never mark a prior issue fixed just because a limited or interrupted scan omitted it. Keep network limits, cancel behavior, escaped HTML exports, and external URL identity intact.

New checks should include a fixture that demonstrates the defect and an adjacent valid case that must not be flagged. Avoid checks that only mirror implementation details. Do not commit real credentials, private site snapshots, or unreviewed customer HTML.
