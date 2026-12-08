# Examples

Each example is a single, runnable file that teaches one idea. The comment block at the top of each one says what it shows, how to run it and what output to expect. They build on each other, so if you are new to FIX, read them in order.

| #   | Example                                                          | You will learn                                                               | Needs a broker? |
| --- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------- |
| 01  | [Connect and log on](01-connect-and-logon.ts)                    | Session lifecycle: logon, states, logout, error handling                     | yes             |
| 02  | [Buy and sell](02-buy-and-sell.ts)                               | Building orders (limit/market, Day/IOC) and reading ExecutionReports         | yes             |
| 03  | [Order lifecycle](03-order-lifecycle.ts)                         | Status request, amend (cancel/replace), cancel, the ClOrdID chain            | yes             |
| 04  | [Order blotter](04-order-blotter.ts)                             | Concurrent orders across many stocks, tracking state by ClOrdID              | yes             |
| 05  | [Message logging](05-message-logging.ts)                         | Raw audit log on disk plus annotated tag-by-tag console output               | yes             |
| 06  | [Persistent sequence numbers](06-persistent-sequence-numbers.ts) | Writing a custom `MessageStore`; continuing sequence numbers across restarts | yes             |
| 07  | [Reconnect and shutdown](07-reconnect-and-shutdown.ts)           | Exponential-backoff reconnect, graceful Ctrl+C shutdown                      | yes             |
| 08  | [Encode and decode](08-offline-encode-decode.ts)                 | Wire format, BodyLength, CheckSum, stream parsing, repeating groups          | **no**          |
| 09  | [Test with a fake broker](09-test-with-fake-broker.ts)           | A custom `Transport` that simulates partial fills; computing VWAP            | **no**          |

## Running

Examples 08 and 09 work straight away:

```bash
npm run example examples/08-offline-encode-decode.ts
```

The others connect to a FIX counterparty. Copy `.env.example` to `.env` and fill it in. A free sandbox such as [fixsim.com](https://fixsim.com) works:

```bash
cp .env.example .env
npm run example examples/01-connect-and-logon.ts
```

`npm run example` is `tsx` with `.env` loaded, so the examples run straight from TypeScript source with no build step.

## Sandbox limitations

The fixsim sandbox acknowledges orders, amends, cancels and status requests, but it does not simulate fills or market data. So in example 03, amends and cancels stop at _PendingReplace_ / _PendingCancel_, and in examples 02 and 04 orders stay _New_. Example 09 shows fills using a fake broker instead.

## In your own project

The examples import from `../src/index.js`. In an app that installs the package, import from `fish-fix` instead:

```ts
import { createClient, Message, MsgType, Side, Tag } from 'fish-fix';
```
