# Contributing to fish-fix

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Getting started

```bash
npm install
npm test          # must pass: unit, local TCP and example smoke tests (offline, ~6 s)
npm run lint
npm run typecheck
```

`npm test` needs no network: it runs a small FIX acceptor on localhost. To also check against a real counterparty, copy `.env.example` to `.env`, fill in a sandbox session (e.g. from [fixsim.com](https://fixsim.com)), and run `npm run test:integration`.

## Making changes

- **Add a test for every behaviour change.** Session logic is tested with `MockTransport` (see `test/helpers/fixtures.ts`). Anything involving sockets is tested against `TestAcceptor` over real TCP.
- **Touching the hot path** (`encode`, `decode`, `FixParser`, `Session.send`)? Run `npm run bench` before and after, and include the numbers in your PR.
- **Changing a public API?** Update the README, any affected examples and `CHANGELOG.md`. The example smoke tests will fail if an example breaks.
- **Style** is enforced by Prettier and ESLint: run `npm run format` before committing.

## Reporting a bug

Please include:

- **Versions:** your Node.js version and the fish-fix version.
- **A minimal reproduction:** ideally a test using `MockTransport` or `TestAcceptor`.
- **The raw FIX messages involved.** The `inbound`/`outbound` events give you the exact bytes; see [example 05](examples/05-message-logging.ts). Remove credentials first.
