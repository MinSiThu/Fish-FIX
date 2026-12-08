/**
 * Run with: npm run example
 * Connection settings come from env vars (see .env.example; put real values in .env).
 */
import { createClient, Message, MsgType, Tag } from '../src/index.js';

const client = createClient({
  host: process.env.FIX_HOST ?? '127.0.0.1',
  port: Number(process.env.FIX_PORT ?? 9876),
  tls: process.env.FIX_TLS === 'true',
  beginString: process.env.FIX_BEGIN_STRING ?? 'FIX.4.4',
  senderCompID: process.env.FIX_SENDER_COMP_ID ?? 'CLIENT',
  targetCompID: process.env.FIX_TARGET_COMP_ID ?? 'SERVER',
  heartbeatIntervalSec: 30,
  resetSeqNumOnLogon: true,
});

client.on('stateChange', (s) => console.log('state:', s));
client.on('message', (msg) => console.log('app message:', msg.toJSON()));
client.on('error', (err) => console.error('error:', err.message));
if (process.env.FIX_DEBUG) {
  const show = (raw: Buffer) => raw.toString('latin1').replaceAll('\x01', '|');
  client.on('outbound', (_m, raw) => console.log('>>', show(raw)));
  client.on('inbound', (_m, raw) => console.log('<<', show(raw)));
}

await client.logon();

await client.send(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, `ord-${Date.now()}`)
    .set(Tag.Symbol, 'AAPL')
    .set(Tag.Side, 1) // Buy
    .set(Tag.OrderQty, 100)
    .set(Tag.OrdType, 2) // Limit
    .set(Tag.Price, '150.00')
    .set(Tag.TimeInForce, 0)
    .set(Tag.TransactTime, new Date()),
);

setTimeout(() => void client.logout('done'), 5_000);
