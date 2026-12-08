/**
 * Latency benchmark for fish-fix.
 *
 *   npm run bench
 *
 * Measures:
 *   - encode / decode / stream-parse cost per message (microbenchmarks)
 *   - Session.send() overhead with a no-op transport (library cost only)
 *   - order → ExecutionReport round trip over local TCP (client + loopback + server)
 *
 * Numbers depend on the machine; compare runs on the same machine.
 */
import { EventEmitter } from 'node:events';
import net from 'node:net';
import {
  createClient,
  decode,
  encode,
  FixParser,
  Message,
  MsgType,
  OrdType,
  Session,
  Side,
  Tag,
  type Transport,
  type TransportEvents,
} from '../src/index.js';

const ITER = Number(process.env.BENCH_ITER ?? 200_000);
const RTT_ITER = Number(process.env.BENCH_RTT_ITER ?? 20_000);

function order(i: number) {
  return new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, `bench-${i}`)
    .set(Tag.Symbol, 'MSFT')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 100)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '410.25')
    .set(Tag.TimeInForce, '0')
    .set(Tag.TransactTime, '20260101-00:00:00.000');
}

const execReport = encode(
  new Message(MsgType.ExecutionReport, [
    [Tag.SenderCompID, 'SERVER'],
    [Tag.TargetCompID, 'CLIENT'],
    [Tag.MsgSeqNum, 2],
    [Tag.SendingTime, '20260101-00:00:00.000'],
    [Tag.ClOrdID, 'bench-1'],
    [Tag.OrderID, '12345'],
    [Tag.ExecID, '67890'],
    [Tag.ExecType, '0'],
    [Tag.OrdStatus, '0'],
    [Tag.Symbol, 'MSFT'],
    [Tag.Side, '1'],
    [Tag.OrderQty, 100],
    [Tag.Price, '410.25'],
    [Tag.LeavesQty, 100],
    [Tag.CumQty, 0],
    [Tag.AvgPx, 0],
  ]),
  'FIX.4.4',
);

function micro(name: string, fn: (i: number) => void) {
  for (let i = 0; i < 20_000; i++) fn(i); // warm up the JIT
  const start = process.hrtime.bigint();
  for (let i = 0; i < ITER; i++) fn(i);
  const ns = Number(process.hrtime.bigint() - start) / ITER;
  console.log(
    `  ${name.padEnd(34)} ${ns.toFixed(0).padStart(6)} ns/msg   ${(1e9 / ns / 1e3).toFixed(0).padStart(6)}k msg/s`,
  );
}

function percentiles(samplesNs: number[]) {
  const s = [...samplesNs].sort((a, b) => a - b);
  const p = (q: number) => (s[Math.min(s.length - 1, Math.floor(q * s.length))]! / 1000).toFixed(1);
  return `p50 ${p(0.5)}µs  p90 ${p(0.9)}µs  p99 ${p(0.99)}µs  p99.9 ${p(0.999)}µs  max ${(s.at(-1)! / 1000).toFixed(0)}µs`;
}

class NullTransport extends EventEmitter<TransportEvents> implements Transport {
  connected = true;
  async connect() {}
  write() {}
  close() {}
}

/** Minimal acceptor: answers Logon and acknowledges each order with a canned ExecutionReport. */
async function startServer() {
  let seq = 1;
  const server = net.createServer((socket) => {
    socket.setNoDelay(true);
    const parser = new FixParser();
    socket.on('data', (c) => parser.push(c));
    socket.on('error', () => undefined);
    parser.on('message', (m) => {
      const reply = (type: string, extra: Array<[number, string | number]>) =>
        socket.write(
          encode(
            new Message(type, [
              [Tag.SenderCompID, 'SERVER'],
              [Tag.TargetCompID, 'CLIENT'],
              [Tag.MsgSeqNum, seq++],
              [Tag.SendingTime, '20260101-00:00:00.000'],
              ...extra,
            ]),
            'FIX.4.4',
          ),
        );
      if (m.msgType === MsgType.Logon) reply(MsgType.Logon, [[Tag.HeartBtInt, 30]]);
      else if (m.msgType === MsgType.Logout) reply(MsgType.Logout, []);
      else if (m.msgType === MsgType.NewOrderSingle)
        reply(MsgType.ExecutionReport, [
          [Tag.ClOrdID, m.get(Tag.ClOrdID)!],
          [Tag.OrderID, '1'],
          [Tag.ExecID, '1'],
          [Tag.ExecType, '0'],
          [Tag.OrdStatus, '0'],
          [Tag.Symbol, 'MSFT'],
          [Tag.Side, '1'],
          [Tag.LeavesQty, 100],
          [Tag.CumQty, 0],
          [Tag.AvgPx, 0],
        ]);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: (server.address() as net.AddressInfo).port };
}

console.log(`fish-fix latency benchmark (node ${process.version}, ${ITER} iterations)\n`);

console.log('Codec');
const proto = order(1)
  .set(Tag.SenderCompID, 'CLIENT')
  .set(Tag.TargetCompID, 'SERVER')
  .set(Tag.MsgSeqNum, 1)
  .set(Tag.SendingTime, '20260101-00:00:00.000');
micro('encode NewOrderSingle', () => encode(proto, 'FIX.4.4'));
micro('decode ExecutionReport', () => decode(execReport));
{
  const parser = new FixParser();
  let n = 0;
  parser.on('message', () => n++);
  const batch = Buffer.concat(Array.from({ length: 64 }, () => execReport));
  micro('stream-parse (64 msgs per chunk)', (i) => {
    if (i % 64 === 0) parser.push(batch);
  });
  void n;
}

console.log('\nSession.send() with a no-op transport (library overhead)');
{
  const transport = new NullTransport();
  const session = new Session(transport, {
    beginString: 'FIX.4.4',
    senderCompID: 'CLIENT',
    targetCompID: 'SERVER',
  });
  // Force the logged-on state without a counterparty.
  (session as unknown as { _state: string })._state = 'logged-on';
  const samples: number[] = [];
  for (let i = 0; i < RTT_ITER + 2_000; i++) {
    const msg = order(i);
    const t0 = process.hrtime.bigint();
    await session.send(msg);
    if (i >= 2_000) samples.push(Number(process.hrtime.bigint() - t0));
  }
  console.log(`  send() → write()                   ${percentiles(samples)}`);
}

console.log(
  `\nRound trip over local TCP: NewOrderSingle → ExecutionReport (${RTT_ITER} sequential orders)`,
);
{
  const { server, port } = await startServer();
  const session = createClient({
    host: '127.0.0.1',
    port,
    beginString: 'FIX.4.4',
    senderCompID: 'CLIENT',
    targetCompID: 'SERVER',
    resetSeqNumOnLogon: true,
  });
  await session.logon();
  const samples: number[] = [];
  let resolveReport: (() => void) | undefined;
  session.on('message', () => resolveReport?.());
  for (let i = 0; i < RTT_ITER + 2_000; i++) {
    const done = new Promise<void>((r) => (resolveReport = r));
    const t0 = process.hrtime.bigint();
    await session.send(order(i));
    await done;
    if (i >= 2_000) samples.push(Number(process.hrtime.bigint() - t0));
  }
  console.log(`  ${percentiles(samples)}`);
  await session.logout();
  server.close();
}
