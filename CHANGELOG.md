# Changelog

## Unreleased

### Performance

- `send()` is now synchronous up to the socket write: sequence numbers are held in memory, with no awaits or queues on the hot path (overhead p50 3.0 µs → 1.3 µs).
- Inbound messages are processed synchronously; only resend handling is async, with later messages queued behind it to keep order.
- Encoder: single pass, writes directly into one Buffer, and calculates the checksum over its bytes (2.2 µs → 0.8 µs).
- Decoder and parser: no split arrays, the checksum is checked on raw bytes, the length field is parsed in place, and received bytes are not copied (2.7 µs → 0.8 µs).
- Checksum uses an indexed loop (it was 20% of CPU before); SendingTime is cached per millisecond.
- New `TcpTransport` / `createClient` options: `noDelay` (default `true`, now applied when the socket is created), `keepAlive` (default on, 30 s) and `localAddress`.
- Added `npm run bench`, a latency benchmark.

### Changed

- Store writes made on each send are issued before the socket write but no longer awaited. Store failures are reported as `error` events.

## 0.1.0 — Unreleased

- Initial project structure: message codec, streaming parser, initiator session, TCP/TLS transport, in-memory store.
