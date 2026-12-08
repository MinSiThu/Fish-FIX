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
npm run build
```

For the live test, copy `.env.example` to `.env` and fill in your counterparty (for example a fixsim.com sandbox session).

## License

MIT
