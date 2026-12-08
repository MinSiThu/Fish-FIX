<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" alt="fish-fix: FIX protocol client for Node.js and TypeScript" width="480">
  </picture>
</h1>

<p align="center">
  <b>A fast, zero-dependency FIX protocol client for Node.js and TypeScript.</b><br>
  Connect to your broker, send orders and read executions in a few lines of code.
</p>

<p align="center">
  <a href="https://github.com/MinSiThu/Fish-FIX/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/MinSiThu/Fish-FIX/actions/workflows/ci.yml/badge.svg"></a>
  <a href="#-faq"><img alt="FIX 4.4 tested live" src="https://img.shields.io/badge/FIX%204.4-tested%20live-22D3EE?style=flat-square"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-2563EB?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://nodejs.org/"><img alt="Node.js 22 or newer" src="https://img.shields.io/badge/node-22%2B-06B6D4?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="package.json"><img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-22D3EE?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2563EB?style=flat-square"></a>
</p>

<p align="center">
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-recipes">Recipes</a> ·
  <a href="#-api-reference">API</a> ·
  <a href="#-examples">Examples</a> ·
  <a href="#-benchmarks">Benchmarks</a> ·
  <a href="#-faq">FAQ</a>
</p>

<p align="center">
  <img src="assets/demo.svg" alt="Terminal recording: fish-fix logs on to a FIX 4.4 sandbox, places buy and sell orders and prints the ExecutionReports" width="880">
  <br>
  <sub>Real output from <a href="examples/02-buy-and-sell.ts">example 02</a>, trading on a live FIX 4.4 sandbox.</sub>
</p>

<div align="center">

|  ⚡ **0.8 µs**   | 🚀 **1.3 µs**  |   📦 **0**   |  ✅ **120+**  | 🐟 **9** |
| :--------------: | :------------: | :----------: | :-----------: | :------: |
| encode or decode | `send()` (p50) | runtime deps | offline tests | examples |

</div>

## What is fish-fix?

**fish-fix** is a [FIX protocol](https://www.fixtrading.org/what-is-fix/) (Financial Information eXchange) client library for **Node.js**, written in **TypeScript**. FIX is the standard messaging protocol that brokers, exchanges and trading firms use for orders and executions.

fish-fix runs the FIX **session layer** for you: logon, heartbeats, sequence numbers, checksums, resend requests and logout. Your code only builds orders and reads `ExecutionReport`s. Use it to:

- 📈 send **NewOrderSingle**, cancel and amend requests to a broker over **TCP or TLS**
- 🤖 build **algorithmic trading** bots, order routers and execution tools in Node.js
- 🧪 test trading logic against a **FIX sandbox** or a fake in-memory broker
- 🔍 encode, decode and inspect **raw FIX messages** offline

## 🚀 Quick start

```bash
npm install fish-fix
```

```ts
import { createClient, Message, MsgType, OrdType, Side, Tag } from 'fish-fix';

const client = createClient({
  host: 'fix.your-broker.com',
  port: 9876,
  beginString: 'FIX.4.4',
  senderCompID: 'MY_FIRM',
  targetCompID: 'BROKER',
});

client.on('error', (err) => console.error(err.message));
client.on('message', (msg) => console.log('←', msg.msgType, msg.toJSON()));

await client.logon(); // connect, send Logon, wait for the broker's reply

await client.send(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, 'order-1')
    .set(Tag.Symbol, 'AAPL')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 100)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '189.50')
    .set(Tag.TransactTime, new Date()),
);

await client.logout(); // send Logout, wait for the reply, close the socket
```

That's the whole program. Heartbeats, sequence numbers, checksums and resends happen inside fish-fix.

> [!TIP]
> **No broker yet?** Run `npm run example examples/08-offline-encode-decode.ts` to explore the wire format offline, or get a free sandbox session at [fixsim.com](https://fixsim.com) and run any example against it.

## ✨ Features

|     | Feature                   | What you get                                                                       |
| :-: | ------------------------- | ---------------------------------------------------------------------------------- |
| ⚡  | **Low latency**           | `send()` writes to the socket before it returns. No awaits, no queues, no Nagle.   |
| 🛡️  | **Full session layer**    | Logon, Logout, Heartbeat, TestRequest, ResendRequest, SequenceReset and gap fill.  |
| 🔢  | **Safe sequence numbers** | Fire many `send()` calls at once; each gets its own consecutive MsgSeqNum.         |
| 🎯  | **Strict on the wire**    | BodyLength, CheckSum and header order done for you. Bad checksums are rejected.    |
| 🔒  | **TCP and TLS**           | Plain TCP or TLS with your own certificates, plus TCP keep-alive.                  |
| 🧩  | **Pluggable**             | Bring your own `Transport` and `MessageStore` (file, Redis, SQL).                  |
| 🟦  | **TypeScript-first**      | Strict types, typed events, and readable constants like `Side.Sell`.               |
| 📦  | **Tiny**                  | Zero runtime dependencies. ESM and CommonJS builds with type definitions.          |
| 🧪  | **Tested for real**       | 120+ tests over local TCP, plus an opt-in suite that trades on a live FIX sandbox. |

### What you write, and what fish-fix does

| You write                 | fish-fix takes care of                                                    |
| ------------------------- | ------------------------------------------------------------------------- |
| `await client.logon()`    | Connect, send Logon, wait for the reply or the broker's reject reason     |
| `client.send(order)`      | CompIDs, MsgSeqNum, SendingTime, BodyLength, CheckSum, a copy for resends |
| `client.on('message', …)` | Framing, checksum and sequence checks, gap detection, ResendRequests      |
| _nothing_                 | Heartbeats, answering TestRequests, noticing a silent broker              |
| `await client.logout()`   | Logout handshake, waiting for the reply, closing the socket               |

## 🔍 How a FIX session works

```mermaid
sequenceDiagram
    autonumber
    participant App as Your app
    participant S as fish-fix Session
    participant B as Broker (FIX engine)

    App->>S: logon()
    S->>B: Logon 35=A · seq 1
    B-->>S: Logon 35=A
    S-->>App: logon() resolves

    App->>S: send(NewOrderSingle)
    Note over S: header, MsgSeqNum,<br/>BodyLength, CheckSum
    S->>B: 35=D · seq 2
    B-->>S: ExecutionReport 35=8
    S-->>App: 'message' event

    loop every HeartBtInt seconds
        S->>B: Heartbeat 35=0 (automatic)
    end

    App->>S: logout()
    S->>B: Logout 35=5
    B-->>S: Logout 35=5
    S-->>App: logout() resolves, socket closed
```

## 🍳 Recipes

<details>
<summary><b>Connect over TLS with a username and password</b></summary>

```ts
const client = createClient({
  host: 'fix.your-broker.com',
  port: 4443,
  tls: true, // or a Node tls.ConnectionOptions object, e.g. { ca, cert, key }
  beginString: 'FIX.4.4',
  senderCompID: 'MY_FIRM',
  targetCompID: 'BROKER',
  username: process.env.FIX_USER, // Logon tag 553
  password: process.env.FIX_PASS, // Logon tag 554
});
```

</details>

<details>
<summary><b>Track fills from ExecutionReports</b></summary>

```ts
import { ExecType, MsgType, OrdStatus, Tag } from 'fish-fix';

client.on('message', (er) => {
  if (er.msgType !== MsgType.ExecutionReport) return;

  if (er.get(Tag.ExecType) === ExecType.Trade) {
    console.log(`fill: ${er.getNumber(Tag.LastQty)} @ ${er.getNumber(Tag.LastPx)}`);
  }
  if (er.get(Tag.OrdStatus) === OrdStatus.Filled) {
    console.log(`${er.get(Tag.ClOrdID)} done, average price ${er.get(Tag.AvgPx)}`);
  }
});
```

</details>

<details>
<summary><b>Cancel or amend an order</b></summary>

```ts
await client.send(
  new Message(MsgType.OrderCancelRequest)
    .set(Tag.OrigClOrdID, 'order-1') // the order to cancel
    .set(Tag.ClOrdID, 'order-1-cancel') // a new ID for this request
    .set(Tag.Symbol, 'AAPL')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 100)
    .set(Tag.TransactTime, new Date()),
);
```

Amending works the same way with `MsgType.OrderCancelReplaceRequest`. [Example 03](examples/03-order-lifecycle.ts) shows the full status, amend and cancel flow.

</details>

<details>
<summary><b>Reconnect automatically</b></summary>

```ts
client.on('logout', (brokerLogout) => {
  // brokerLogout is undefined when the connection simply dropped
  setTimeout(() => client.logon().catch(console.error), 1_000);
});
```

[Example 07](examples/07-reconnect-and-shutdown.ts) adds exponential backoff with jitter and a graceful Ctrl+C shutdown.

</details>

<details>
<summary><b>Keep sequence numbers across restarts</b></summary>

Production FIX sessions keep counting across restarts. Implement the 7-method `MessageStore` interface, backed by a file, Redis or SQL, and pass it in:

```ts
const client = createClient({ ...options, store: new MyFileStore('fix-session.json') });
```

[Example 06](examples/06-persistent-sequence-numbers.ts) has a complete JSON-file store in about 40 lines.

</details>

<details>
<summary><b>Write an audit log of every raw message</b></summary>

```ts
client.on('outbound', (_msg, raw) => audit.write(`OUT ${raw.toString('latin1')}\n`));
client.on('inbound', (_msg, raw) => audit.write(`IN  ${raw.toString('latin1')}\n`));
```

[Example 05](examples/05-message-logging.ts) also prints each message tag by tag.

</details>

<details>
<summary><b>Unit-test your trading logic without a network</b></summary>

`Session` reaches the network only through a small `Transport` interface (`connect`, `write`, `close` and a few events). Plug in an in-memory fake broker and test fills, rejects and disconnects in milliseconds:

```ts
import { Session } from 'fish-fix';

const session = new Session(new FakeBroker(), {
  beginString: 'FIX.4.4',
  senderCompID: 'ME',
  targetCompID: 'FAKE',
});
```

[Example 09](examples/09-test-with-fake-broker.ts) builds a fake broker that fills orders in three slices and checks the average price.

</details>

## 📚 API reference

### `createClient(options)` returns a `Session`

| Option                 | Default       | Description                                              |
| ---------------------- | ------------- | -------------------------------------------------------- |
| `host`, `port`         | **required**  | Where the broker's FIX engine listens                    |
| `beginString`          | **required**  | `'FIX.4.2'`, `'FIX.4.4'`, …                              |
| `senderCompID`         | **required**  | Your CompID (tag 49)                                     |
| `targetCompID`         | **required**  | The broker's CompID (tag 56)                             |
| `tls`                  | `false`       | `true`, or Node `tls.ConnectionOptions`                  |
| `heartbeatIntervalSec` | `30`          | HeartBtInt (tag 108)                                     |
| `resetSeqNumOnLogon`   | `false`       | Start both sides' sequence numbers at 1 (141=Y)          |
| `username`, `password` |               | Sent on the Logon as tags 553 and 554                    |
| `logonFields`          |               | Extra Logon fields, e.g. `[[1137, '9']]` for FIXT        |
| `store`                | `MemoryStore` | Where sequence numbers and sent messages are kept        |
| `responseTimeoutMs`    | `10000`       | How long to wait for a Logon or Logout reply             |
| `connectTimeoutMs`     | `10000`       | TCP/TLS connect timeout                                  |
| `noDelay`              | `true`        | Turns off Nagle's algorithm. Leave it on for low latency |
| `keepAlive`            | `true`        | TCP keep-alive: `true` probes after 30 s, or pass ms     |
| `localAddress`         |               | The local network interface to connect from              |

### Session methods

| Method or property     | What it does                                                                |
| ---------------------- | --------------------------------------------------------------------------- |
| `logon()`              | Connects and logs on. Resolves with the broker's Logon, or rejects with why |
| `send(message)`        | Sends an application message. Resolves with its `MsgSeqNum`                 |
| `sendTestRequest(id?)` | Pings the broker. The matching Heartbeat arrives as an `adminMessage`       |
| `logout(reason?)`      | Logs out cleanly and closes the connection                                  |
| `state`                | `disconnected`, `connected`, `logon-sent`, `logged-on` or `logout-sent`     |

### Session events

| Event                  | Payload                | When it fires                                                  |
| ---------------------- | ---------------------- | -------------------------------------------------------------- |
| `message`              | `Message`              | An application message arrives in sequence                     |
| `logon`                | `Message`              | The broker accepted the Logon                                  |
| `logout`               | `Message \| undefined` | The session ended (once). `undefined` means the link dropped   |
| `error`                | `Error`                | Session, network or store problems. **Always listen for this** |
| `stateChange`          | `SessionState`         | Every state transition                                         |
| `adminMessage`         | `Message`              | Heartbeat, TestRequest, ResendRequest, …                       |
| `inbound` / `outbound` | `Message, Buffer`      | Every message, with its exact bytes                            |

### Building and reading messages

```ts
new Message(MsgType.NewOrderSingle)
  .set(Tag.Symbol, 'MSFT') // add or replace a field
  .set(Tag.OrderQty, 100) // numbers become strings
  .set(Tag.PossDupFlag, true) // booleans become Y/N
  .set(Tag.TransactTime, new Date()) // dates become FIX UTC timestamps
  .add(Tag.Text, 'a') // append, for repeating groups
  .add(Tag.Text, 'b');

msg.get(Tag.Symbol); // 'MSFT'
msg.getNumber(Tag.OrderQty); // 100
msg.getAll(Tag.Text); // ['a', 'b']
msg.toJSON(); // { 35: 'D', 55: 'MSFT', … }
```

The library also exports `encode()`, `decode()` and the streaming `FixParser`, plus the constants `Tag`, `MsgType`, `Side`, `OrdType`, `OrdStatus`, `ExecType` and `TimeInForce`.

## 🐟 Examples

Each example is one runnable file that teaches one idea. Its header comment says what it shows, how to run it and what output to expect. [Read the examples guide →](examples/README.md)

| #   | Example                                                                   | You'll learn                                          |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| 01  | [Connect and log on](examples/01-connect-and-logon.ts)                    | The session lifecycle, states and error handling      |
| 02  | [Buy and sell](examples/02-buy-and-sell.ts)                               | Limit and market orders, reading ExecutionReports     |
| 03  | [Status, amend, cancel](examples/03-order-lifecycle.ts)                   | How a chain of ClOrdIDs works                         |
| 04  | [Order blotter](examples/04-order-blotter.ts)                             | Concurrent orders across 7 stocks, tracked live       |
| 05  | [Message logging](examples/05-message-logging.ts)                         | A raw audit log plus tag-by-tag inspection            |
| 06  | [Persistent sequence numbers](examples/06-persistent-sequence-numbers.ts) | Writing your own `MessageStore`                       |
| 07  | [Reconnect and shutdown](examples/07-reconnect-and-shutdown.ts)           | Backoff with jitter, Ctrl+C handling                  |
| 08  | [Encode and decode offline](examples/08-offline-encode-decode.ts)         | Wire format, checksums, repeating groups (no broker)  |
| 09  | [Test with a fake broker](examples/09-test-with-fake-broker.ts)           | A custom `Transport`, partial fills, VWAP (no broker) |

## 📊 Benchmarks

```bash
npm run bench
```

Node 26 on an Apple M1, over loopback:

| Operation                                      | Time             |
| ---------------------------------------------- | ---------------- |
| Encode a NewOrderSingle                        | **0.8 µs**       |
| Decode an ExecutionReport                      | **0.8 µs**       |
| Parse a stream of messages                     | **1.0 µs** / msg |
| `send()` overhead, p50                         | **1.3 µs**       |
| Order to ExecutionReport round trip, p50 / p99 | **39 / 90 µs**   |

<details>
<summary><b>What makes it fast, and how to keep it fast</b></summary>

- **Sequence numbers live in memory**, so `send()` is synchronous up to `socket.write()`. Store writes start before the write but are not awaited.
- **Incoming messages are handled straight away**, inside the socket's data event. Only resend handling is async, and later messages wait behind it so order is kept.
- **The encoder makes one pass** into a single `Buffer`, and the checksum is computed over its bytes.
- **The parser reads BodyLength in place**, checks the checksum on the raw bytes and doesn't copy received data.
- **Nagle's algorithm is off from the moment the socket is created**, and TCP keep-alive is on.

In production, the network costs far more than the library. Run your client close to the broker, ideally in the same data centre or cloud region, and keep your `message` handlers short.

A synchronous store (like `MemoryStore`) is always up to date. An asynchronous one must apply calls in the order it receives them, and its failures arrive as `error` events.

</details>

## ❓ FAQ

<details>
<summary><b>What is the FIX protocol?</b></summary>

FIX (Financial Information eXchange) is an open standard for electronic trading messages. Brokers, exchanges, banks and funds use it to send orders, cancels and amends, and to report executions. A FIX message is a list of `tag=value` fields, such as `35=D` for a new order. The [FIX Trading Community](https://www.fixtrading.org/) maintains the standard.

</details>

<details>
<summary><b>Which FIX versions does fish-fix support?</b></summary>

FIX 4.4 is tested end to end against a live broker sandbox. The session layer is the same in FIX 4.2 and 4.3, so those should work with `beginString: 'FIX.4.2'` and so on. For FIXT.1.1 and FIX 5.0, pass `DefaultApplVerID` with `logonFields: [[1137, '9']]`. Versions other than 4.4 are not yet tested against a live broker.

</details>

<details>
<summary><b>Is it ready for production?</b></summary>

fish-fix is at version 0.1. The session layer is well tested, but read the [roadmap](#-roadmap) first: messages that arrive during a gap fill are not held back yet, and there is no built-in persistent store (you write one, as in [example 06](examples/06-persistent-sequence-numbers.ts)). Always certify against your broker's test (UAT) environment before trading real money.

</details>

<details>
<summary><b>Can I try it without a broker account?</b></summary>

Yes. Examples [08](examples/08-offline-encode-decode.ts) and [09](examples/09-test-with-fake-broker.ts) need no network at all. For a real FIX engine, [fixsim.com](https://fixsim.com) gives you a free FIX 4.4 sandbox session; put its details in `.env` and run any example.

</details>

<details>
<summary><b>Can I send market data requests or other message types?</b></summary>

Yes. `Message` is generic, so you can send any FIX message type, such as `MsgType.MarketDataRequest`, and read any reply from the `message` event. Typed builders for common messages are on the roadmap.

</details>

<details>
<summary><b>Does it work with CommonJS and plain JavaScript?</b></summary>

Yes. The package ships ESM and CommonJS builds with type definitions, so both `import { createClient } from 'fish-fix'` and `require('fish-fix')` work.

</details>

<details>
<summary><b>Can fish-fix act as a FIX server (acceptor)?</b></summary>

Not yet. fish-fix is a FIX initiator (client). Acceptor mode is on the roadmap.

</details>

## 🧭 Roadmap

- [x] Initiator session: logon, heartbeats, sequence tracking, resend, gap fill
- [x] TCP and TLS transports, pluggable stores and transports
- [x] Low-latency send and receive paths
- [x] Live sandbox test suite, and all 9 examples run as tests with `npm test`
- [ ] Hold out-of-order messages while a gap is being filled, then deliver them
- [ ] Typed builders for common messages (NewOrderSingle, OrderCancelRequest, …)
- [ ] A typed API for repeating groups
- [ ] Data-dictionary validation (required fields, enum values)
- [ ] Acceptor (server) mode

## 🛠️ Contributing

Ideas, issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
git clone https://github.com/MinSiThu/Fish-FIX.git && cd Fish-FIX && npm install

npm test                  # 120+ offline tests: unit, local TCP and every example
npm run test:coverage     # around 97% statement coverage
npm run test:integration  # live broker tests (fill in .env from .env.example)
npm run bench             # latency benchmark
npm run build             # ESM + CJS + type definitions into dist/
```

<details>
<summary><b>Project layout</b></summary>

```
src/
  index.ts            public API
  FixClient.ts        createClient(): Session + TcpTransport
  constants/          Tag numbers and MsgType, Side, OrdType, OrdStatus, ExecType values
  message/            Message model, encoder, decoder, streaming parser, checksum
  session/            Session state machine, options and event types
  transport/          Transport interface, TCP/TLS implementation
  store/              MessageStore interface, MemoryStore
assets/               Logo and demo
bench/                Latency benchmark
examples/             Runnable, commented examples
test/                 Vitest suites, local TCP acceptor, live sandbox suite
```

</details>

---

<p align="center">
  <img src="assets/icon.svg" alt="fish-fix icon" width="48"><br>
  <sub><a href="LICENSE">MIT</a> © Min Si Thu · If fish-fix saves you from writing a FIX engine, give it a ⭐</sub>
</p>
