/**
 * Helpers shared by the examples. Nothing here is required to use fish-fix;
 * it just keeps each example focused on the one idea it demonstrates.
 */
import { Message, SOH, Tag, type FixClientOptions } from '../src/index.js';

/**
 * Read connection settings from environment variables (loaded from .env by
 * `npm run example`). Fails fast with a readable message if something is missing.
 */
export function loadConfig(overrides: Partial<FixClientOptions> = {}): FixClientOptions {
  const required = ['FIX_HOST', 'FIX_PORT', 'FIX_SENDER_COMP_ID', 'FIX_TARGET_COMP_ID'] as const;
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`Missing environment variables: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in your FIX counterparty details.');
    process.exit(1);
  }
  return {
    host: process.env.FIX_HOST!,
    port: Number(process.env.FIX_PORT),
    tls: process.env.FIX_TLS === 'true',
    beginString: process.env.FIX_BEGIN_STRING ?? 'FIX.4.4',
    senderCompID: process.env.FIX_SENDER_COMP_ID!,
    targetCompID: process.env.FIX_TARGET_COMP_ID!,
    heartbeatIntervalSec: 30,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Human-readable formatting
// ---------------------------------------------------------------------------

/** Tag number → name, built from the library's Tag constant plus a few extras. */
const TAG_NAMES: Record<number, string> = {
  ...Object.fromEntries(Object.entries(Tag).map(([name, num]) => [num, name])),
  31: 'LastPx',
  32: 'LastQty',
  41: 'OrigClOrdID',
  262: 'MDReqID',
  263: 'SubscriptionRequestType',
  264: 'MarketDepth',
  267: 'NoMDEntryTypes',
  269: 'MDEntryType',
  146: 'NoRelatedSym',
};

/** Value meanings for the enum-like tags you will see most often. */
const VALUE_NAMES: Record<number, Record<string, string>> = {
  [Tag.MsgType]: {
    '0': 'Heartbeat',
    '1': 'TestRequest',
    '2': 'ResendRequest',
    '3': 'Reject',
    '4': 'SequenceReset',
    '5': 'Logout',
    '8': 'ExecutionReport',
    '9': 'OrderCancelReject',
    A: 'Logon',
    D: 'NewOrderSingle',
    F: 'OrderCancelRequest',
    G: 'OrderCancelReplaceRequest',
    H: 'OrderStatusRequest',
    V: 'MarketDataRequest',
  },
  [Tag.Side]: { '1': 'Buy', '2': 'Sell', '5': 'SellShort' },
  [Tag.OrdType]: { '1': 'Market', '2': 'Limit', '3': 'Stop', '4': 'StopLimit' },
  [Tag.TimeInForce]: { '0': 'Day', '1': 'GTC', '3': 'IOC', '4': 'FOK' },
  [Tag.OrdStatus]: {
    '0': 'New',
    '1': 'PartiallyFilled',
    '2': 'Filled',
    '4': 'Canceled',
    '6': 'PendingCancel',
    '8': 'Rejected',
    A: 'PendingNew',
    E: 'PendingReplace',
  },
  [Tag.ExecType]: {
    '0': 'New',
    '4': 'Canceled',
    '5': 'Replaced',
    '6': 'PendingCancel',
    '8': 'Rejected',
    E: 'PendingReplace',
    F: 'Trade',
    I: 'OrderStatus',
  },
};

/** One-line wire view: `8=FIX.4.4 | 9=75 | 35=A | ...` (SOH shown as " | "). */
export function wire(raw: Buffer): string {
  return raw.toString('latin1').split(SOH).filter(Boolean).join(' | ');
}

/** Multi-line annotated view of a message, e.g. `  54 Side = 1 (Buy)`. */
export function explain(message: Message): string {
  return message.fields
    .map(({ tag, value }) => {
      const name = TAG_NAMES[tag] ?? '?';
      const meaning = VALUE_NAMES[tag]?.[value];
      return `  ${String(tag).padStart(4)} ${name.padEnd(22)} = ${value}${meaning ? `  (${meaning})` : ''}`;
    })
    .join('\n');
}

/** Short English summary of an ExecutionReport. */
export function summarizeReport(er: Message): string {
  const side = VALUE_NAMES[Tag.Side]![er.get(Tag.Side) ?? ''] ?? er.get(Tag.Side);
  const status = VALUE_NAMES[Tag.OrdStatus]![er.get(Tag.OrdStatus) ?? ''] ?? er.get(Tag.OrdStatus);
  const exec = VALUE_NAMES[Tag.ExecType]![er.get(Tag.ExecType) ?? ''] ?? er.get(Tag.ExecType);
  const price = er.get(Tag.Price) ? ` @ ${er.get(Tag.Price)}` : ' @ market';
  const num = (tag: number) => Number(er.get(tag) ?? 0); // brokers may send "0.000000000000"
  return (
    `${er.get(Tag.ClOrdID)}: ${side} ${num(Tag.OrderQty)} ${er.get(Tag.Symbol)}${price}` +
    ` → ${exec}, status ${status}, filled ${num(Tag.CumQty)}, open ${num(Tag.LeavesQty)}` +
    ` (broker OrderID ${er.get(Tag.OrderID)})`
  );
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A unique, readable ClOrdID. Each order (and each cancel/replace) needs a new one. */
let counter = 0;
export const newClOrdId = (prefix = 'ord') => `${prefix}-${Date.now().toString(36)}-${++counter}`;
