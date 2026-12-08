# Fish-FIX

FIX protocol client SDK for Node.js, written in TypeScript. Ships ESM + CommonJS builds with type definitions.

## Install

```bash
npm install fish-fix
```

## Quick start

```ts
import { createClient, Message, MsgType, Tag } from 'fish-fix';

const client = createClient({
  host: 'fix.example.com',
  port: 9876,
  tls: true,
  beginString: 'FIX.4.4',
  senderCompID: 'CLIENT',
  targetCompID: 'SERVER',
});

client.on('message', (msg) => console.log(msg.toJSON()));
await client.logon();

await client.send(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, 'ord-1')
    .set(Tag.Symbol, 'AAPL')
    .set(Tag.Side, 1)
    .set(Tag.OrderQty, 100)
    .set(Tag.OrdType, 1)
    .set(Tag.TransactTime, new Date()),
);
```

See [examples/](examples/README.md) for 9 runnable, commented examples, from a first logon to custom stores, reconnect logic and testing with a fake broker.

## Features

- Encoding with automatic `BodyLength (9)` and `CheckSum (10)`
- Streaming parser framed on `BodyLength`, tolerant of split TCP chunks
- Initiator session: Logon/Logout, Heartbeat, TestRequest, gap detection, ResendRequest handling
- Pluggable `Transport` (TCP/TLS built in) and `MessageStore` (in-memory built in)

## Performance

The send and receive paths are built for low latency:

- **No waiting on the send path.** Sequence numbers are kept in memory, so `send()` encodes and writes to the socket before it returns, with no awaits or queues. Concurrent sends can't share a sequence number.
- **Messages are processed as they arrive.** Session messages such as TestRequest are answered within the same socket read. Only resend handling is async; while it runs, later messages wait behind it so order is kept.
- **Single-pass encoding and decoding.** The encoder writes straight into one `Buffer` and calculates the checksum over those bytes. The parser reads the length field in place and passes on the received bytes without copying them.
- **Socket tuning.** Nagle's algorithm is off from the moment the socket is created (`noDelay`, default `true`). TCP keep-alive is on (`keepAlive`), and `localAddress` lets you pick a network interface.

Measured with `npm run bench` (Node 26, Apple M1, loopback):

|                                               | Before      | After      |
| --------------------------------------------- | ----------- | ---------- |
| Encode a NewOrderSingle                       | 2.2 µs      | 0.8 µs     |
| Decode an ExecutionReport                     | 2.7 µs      | 0.8 µs     |
| `send()` overhead, p50                        | 3.0 µs      | 1.3 µs     |
| Order → ExecutionReport round trip, p50 / p99 | 48 / 122 µs | 39 / 90 µs |

In practice, the network usually costs far more than the library. A round trip to an internet sandbox takes about 280 ms, against 39 µs on loopback. To cut real-world latency:

- Run your client close to the broker, ideally in the same data centre or cloud region.
- Use a store with synchronous writes. `send()` doesn't wait for the store, but an async store is only eventually up to date.
- Keep `message` handlers short, and move logging and other I/O off the hot path.
- Build messages ahead of time where you can, and set only the fields that change.

The store calls on each send (`setNextSenderSeqNum`, `saveSent`) are made before the socket write but not awaited. A synchronous store (`MemoryStore`, or one using synchronous file I/O) is therefore up to date before the bytes leave. An asynchronous store must apply calls in the order it receives them. Store failures are reported as `error` events.

## Project layout

```
src/
  index.ts            public API
  FixClient.ts        createClient(): Session + TcpTransport
  errors.ts           FixError hierarchy
  constants/          Tag numbers, MsgType values, SOH
  message/            Message model, encoder, decoder/streaming parser, checksum
  session/            Session state machine and options/events types
  transport/          Transport interface, TCP/TLS implementation
  store/              MessageStore interface, MemoryStore
  utils/              UTC timestamp formatting
test/                 Vitest suites + MockTransport helper
examples/             Runnable, commented examples (see examples/README.md)
```

## Development

```bash
npm install
npm test                  # unit + local TCP tests (no network)
npm run test:coverage
npm run test:integration  # live test against the FIX endpoint in .env
npm run bench             # latency benchmark
npm run build
```

For the live test, copy `.env.example` to `.env` and fill in your counterparty (for example a fixsim.com sandbox session).

## License

MIT
