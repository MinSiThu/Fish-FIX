<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" alt="fish-fix" width="480">
  </picture>
</p>

<h3 align="center">Talk FIX to your broker from Node.js in a few lines of TypeScript.</h3>

<p align="center">
  A fast, zero-dependency FIX protocol client. It handles the session layer, so your code only deals with orders.
</p>

<p align="center">
  <img alt="FIX 4.4 tested live" src="https://img.shields.io/badge/FIX%204.4-tested%20live-22D3EE?style=flat-square">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-2563EB?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Node.js >= 22" src="https://img.shields.io/badge/node-%E2%89%A522-06B6D4?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-22D3EE?style=flat-square">
  <img alt="ESM + CJS" src="https://img.shields.io/badge/ESM%20%2B%20CJS-%E2%9C%93-2563EB?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-06B6D4?style=flat-square">
</p>

<p align="center">
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-how-it-works"><b>How it works</b></a> ·
  <a href="#-recipes"><b>Recipes</b></a> ·
  <a href="#-api"><b>API</b></a> ·
  <a href="#-examples"><b>Examples</b></a> ·
  <a href="#-benchmarks"><b>Benchmarks</b></a> ·
  <a href="#-roadmap"><b>Roadmap</b></a>
</p>

<p align="center">
  <img src="assets/demo.svg" alt="fish-fix placing buy and sell orders on a live FIX 4.4 sandbox" width="880">
</p>

<p align="center"><sub>☝️ This is real output: <a href="examples/02-buy-and-sell.ts">example 02</a> placing buy and sell orders on a live FIX 4.4 sandbox.</sub></p>

<div align="center">

|          ⚡ **0.8 µs**           |       🚀 **1.3 µs**        |        📦 **0**         |                ✅ **120+**                 |            🐟 **9**             |
| :------------------------------: | :------------------------: | :---------------------: | :----------------------------------------: | :-----------------------------: |
| to encode or decode<br>a message | `send()` overhead<br>(p50) | runtime<br>dependencies | offline tests, plus a<br>live broker suite | runnable,<br>commented examples |

</div>

---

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

await client.logon(); // connect, Logon, wait for the broker's reply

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

await client.logout(); // Logout, wait for the reply, close the socket
```

That's the whole program. Heartbeats, sequence numbers, checksums, resends and clean shutdown all happen inside fish-fix.

> **No broker yet?** Run `npm run example examples/08-offline-encode-decode.ts` to explore the wire format offline, or get a free sandbox session at [fixsim.com](https://fixsim.com) and run any example against it.

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### ⚡ Built for low latency

`send()` encodes and writes to the socket **before it returns**: no awaits, no queues. The encoder and decoder each make a single pass and work directly on bytes, and Nagle's algorithm is off from the moment the socket is created.

</td>
<td width="50%" valign="top">

### 🛡️ The whole session layer

Logon and Logout, Heartbeats, TestRequests, gap detection, ResendRequest replay (marked as possible duplicates, with gap fills), SequenceReset, and a clean shutdown even when the broker hangs up first. All handled.

</td>
</tr>
<tr>
<td valign="top">

### 🔢 Safe sequence numbers

Send is synchronous up to the socket write, so no matter how many `send()` calls you fire at once, every message gets its own consecutive MsgSeqNum. The tests check this over real TCP.

</td>
<td valign="top">

### 🎯 Strict on the wire

BodyLength and CheckSum are calculated for you, header fields go in the order the spec requires (strict engines reject anything else), and incoming messages with a bad checksum are rejected.

</td>
</tr>
<tr>
<td valign="top">

### 🧩 Pluggable everything

TCP and TLS are built in. You can bring your own `Transport` (for tests or proxies) and your own `MessageStore` (file, Redis, SQL) to keep sequence numbers across restarts.

</td>
<td valign="top">

### 🧪 Tested against a real broker

More than 120 offline tests run over real local TCP, including every example run as a separate process. A separate opt-in suite trades on a live FIX 4.4 sandbox.

</td>
</tr>
<tr>
<td valign="top">

### 🟦 TypeScript-first

Strict types, typed event names and payloads, and readable constants such as `Side.Sell`, `OrdType.Limit` and `ExecType.Trade`, so you never have to remember that `'2'` means Sell.

</td>
<td valign="top">

### 📦 Tiny and dependency-free

Zero runtime dependencies. ESM and CommonJS builds with type definitions. It works anywhere Node 22+ runs.

</td>
</tr>
</table>

### What you write vs. what fish-fix does

| You write                 | fish-fix takes care of                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `await client.logon()`    | TCP/TLS connect, Logon, sequence reset, waiting for the reply or the broker's reject reason         |
| `client.send(order)`      | CompIDs, MsgSeqNum, SendingTime, header order, BodyLength, CheckSum, keeping a copy for resend      |
| `client.on('message', …)` | Stream framing, checksum checks, sequence checks, gap detection, ResendRequests, de-duplication     |
| _nothing_                 | Heartbeats, answering TestRequests, detecting a silent broker, replaying messages the broker missed |
| `await client.logout()`   | Logout handshake, waiting for the reply, closing the socket                                         |

## 🔍 How it works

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
<summary><b>Cancel an order</b></summary>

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

Amending works the same way with `MsgType.OrderCancelReplaceRequest`. See [example 03](examples/03-order-lifecycle.ts) for the full status → amend → cancel flow.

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

Production sessions keep counting across restarts. Implement the 7-method `MessageStore` interface, backed by a file, Redis or SQL, and pass it in:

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

[Example 05](examples/05-message-logging.ts) also prints each message tag by tag in a readable form.

</details>

<details>
<summary><b>Unit-test your trading logic without a network</b></summary>

`Session` talks to the network only through a small `Transport` interface (`connect`, `write`, `close` and a few events). Plug in an in-memory fake broker and test fills, rejects and disconnects in milliseconds:

```ts
import { Session } from 'fish-fix';

const session = new Session(new FakeBroker(), {
  beginString: 'FIX.4.4',
  senderCompID: 'ME',
  targetCompID: 'FAKE',
});
```

[Example 09](examples/09-test-with-fake-broker.ts) builds a fake broker that fills orders in three slices and checks the average fill price.

</details>

## 📚 API

### `createClient(options)` → `Session`

| Option                 | Default       | Description                                                             |
| ---------------------- | ------------- | ----------------------------------------------------------------------- |
| `host`, `port`         | **required**  | Where the broker's FIX engine listens                                   |
| `beginString`          | **required**  | `'FIX.4.2'`, `'FIX.4.4'`, …                                             |
| `senderCompID`         | **required**  | Your CompID (49)                                                        |
| `targetCompID`         | **required**  | The broker's CompID (56)                                                |
| `tls`                  | `false`       | `true`, or Node `tls.ConnectionOptions`                                 |
| `heartbeatIntervalSec` | `30`          | HeartBtInt (108)                                                        |
| `resetSeqNumOnLogon`   | `false`       | Start both sides' sequence numbers at 1 (141=Y)                         |
| `username`, `password` |               | Sent on the Logon as tags 553 and 554                                   |
| `logonFields`          |               | Extra Logon fields, e.g. `[[1137, '9']]` for FIXT                       |
| `store`                | `MemoryStore` | Where sequence numbers and sent messages are kept                       |
| `responseTimeoutMs`    | `10000`       | How long to wait for a Logon or Logout reply                            |
| `connectTimeoutMs`     | `10000`       | TCP/TLS connect timeout                                                 |
| `noDelay`              | `true`        | Turns off Nagle's algorithm; leave it on for low latency                |
| `keepAlive`            | `true`        | TCP keep-alive: `true` waits 30 s before probing, or pass a delay in ms |
| `localAddress`         |               | The local network interface to connect from                             |

### Session

| Method / property      | Description                                                                      |
| ---------------------- | -------------------------------------------------------------------------------- |
| `logon()`              | Connect and log on. Resolves with the broker's Logon, or rejects with its reason |
| `send(message)`        | Send an application message. Resolves with its `MsgSeqNum`                       |
| `sendTestRequest(id?)` | Ping the broker. The matching Heartbeat arrives as an `adminMessage`             |
| `logout(reason?)`      | Log out cleanly and close the connection                                         |
| `state`                | `disconnected` · `connected` · `logon-sent` · `logged-on` · `logout-sent`        |

| Event                  | Payload                | When                                                                     |
| ---------------------- | ---------------------- | ------------------------------------------------------------------------ |
| `message`              | `Message`              | An application message arrives in sequence                               |
| `logon`                | `Message`              | The broker accepted the Logon                                            |
| `logout`               | `Message \| undefined` | The session ended (fires once); `undefined` means the connection dropped |
| `error`                | `Error`                | Session, network or store problems. **Always listen for this**           |
| `stateChange`          | `SessionState`         | Every state transition                                                   |
| `adminMessage`         | `Message`              | Heartbeat, TestRequest, ResendRequest, …                                 |
| `inbound` / `outbound` | `Message, Buffer`      | Every message with its exact bytes                                       |

### Message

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

Each example is a single runnable file that teaches one idea. Its comment block says what it shows, how to run it and what output to expect. [Read the guide →](examples/README.md)

| #   | Example                                                                   | You'll learn                                                       |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 01  | [Connect and log on](examples/01-connect-and-logon.ts)                    | The session lifecycle, states and error handling                   |
| 02  | [Buy and sell](examples/02-buy-and-sell.ts)                               | Limit and market orders, reading ExecutionReports                  |
| 03  | [Status, amend, cancel](examples/03-order-lifecycle.ts)                   | How a chain of ClOrdIDs works                                      |
| 04  | [Order blotter](examples/04-order-blotter.ts)                             | Concurrent orders across 7 stocks, tracked live                    |
| 05  | [Message logging](examples/05-message-logging.ts)                         | A raw audit log plus tag-by-tag inspection                         |
| 06  | [Persistent sequence numbers](examples/06-persistent-sequence-numbers.ts) | Writing your own `MessageStore`                                    |
| 07  | [Reconnect and shutdown](examples/07-reconnect-and-shutdown.ts)           | Backoff with jitter, Ctrl+C handling                               |
| 08  | [Encode and decode offline](examples/08-offline-encode-decode.ts)         | The wire format, checksums, repeating groups. **No broker needed** |
| 09  | [Test with a fake broker](examples/09-test-with-fake-broker.ts)           | A custom `Transport`, partial fills, VWAP. **No broker needed**    |

## 📊 Benchmarks

```bash
npm run bench
```

Node 26 on an Apple M1, over loopback:

| Operation                                     | fish-fix         |
| --------------------------------------------- | ---------------- |
| Encode a NewOrderSingle                       | **0.8 µs**       |
| Decode an ExecutionReport                     | **0.8 µs**       |
| Parse a stream of messages                    | **1.0 µs** / msg |
| `send()` overhead, p50                        | **1.3 µs**       |
| Order → ExecutionReport round trip, p50 / p99 | **39 / 90 µs**   |

<details>
<summary>What makes it fast, and how to keep it fast</summary>

- **Sequence numbers live in memory**, so `send()` is synchronous up to `socket.write()`. Store writes are made before the write but not awaited.
- **Incoming messages are processed straight away**, inside the socket's data event. Only resend handling is async, and later messages wait behind it so order is kept.
- **The encoder makes one pass** straight into a single `Buffer`, and the checksum is calculated over its bytes.
- **The parser reads BodyLength in place**, checks the checksum on the raw bytes and doesn't copy the received data.
- **Nagle's algorithm is off from the moment the socket is created**, and TCP keep-alive is on.

In production, the network costs far more than the library. Run your client close to the broker, ideally in the same data centre or cloud region, and keep your `message` handlers short.

Store calls are made before the socket write but not awaited. A synchronous store (like `MemoryStore`) is always up to date. An asynchronous one must apply calls in the order it receives them, and its failures arrive as `error` events.

</details>

## 🗺️ Roadmap

- [x] Initiator session: logon, heartbeats, sequence tracking, resend, gap fill
- [x] TCP and TLS transports, pluggable stores and transports
- [x] Low-latency send and receive paths
- [x] Live sandbox test suite, and all 9 examples run as tests with `npm test`
- [ ] Hold out-of-order messages while a gap is being filled, then deliver them
- [ ] Typed builders for common messages (NewOrderSingle, OrderCancelRequest, …)
- [ ] A typed API for repeating groups
- [ ] Data-dictionary validation (required fields, enum values)
- [ ] Acceptor (server) mode

Ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## 🛠️ Development

```bash
git clone <this repo> && cd fish-fix && npm install

npm test                  # 120+ offline tests: unit, local TCP and every example
npm run test:coverage     # around 97% statement coverage
npm run test:integration  # live broker tests (fill in .env from .env.example)
npm run bench             # latency benchmark
npm run build             # ESM + CJS + type definitions into dist/
```

<details>
<summary>Project layout</summary>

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
  <img src="assets/icon.svg" alt="" width="48"><br>
  <sub>MIT © Min Si Thu · If fish-fix saves you from writing a FIX engine, consider giving it a ⭐</sub>
</p>
