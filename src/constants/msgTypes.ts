/** FIX MsgType (35) values. */
export const MsgType = {
  Heartbeat: '0',
  TestRequest: '1',
  ResendRequest: '2',
  Reject: '3',
  SequenceReset: '4',
  Logout: '5',
  ExecutionReport: '8',
  OrderCancelReject: '9',
  Logon: 'A',
  NewOrderSingle: 'D',
  OrderCancelRequest: 'F',
  OrderCancelReplaceRequest: 'G',
  MarketDataRequest: 'V',
  MarketDataSnapshotFullRefresh: 'W',
  MarketDataIncrementalRefresh: 'X',
} as const;

export type MsgTypeValue = (typeof MsgType)[keyof typeof MsgType];

/** Session-level (admin) message types. Everything else is application-level. */
export const ADMIN_MSG_TYPES: ReadonlySet<string> = new Set([
  MsgType.Heartbeat,
  MsgType.TestRequest,
  MsgType.ResendRequest,
  MsgType.Reject,
  MsgType.SequenceReset,
  MsgType.Logout,
  MsgType.Logon,
]);

/** Side (54) values. */
export const Side = {
  Buy: '1',
  Sell: '2',
  BuyMinus: '3',
  SellPlus: '4',
  SellShort: '5',
  SellShortExempt: '6',
} as const;

/** OrdType (40) values. */
export const OrdType = {
  Market: '1',
  Limit: '2',
  Stop: '3',
  StopLimit: '4',
} as const;

/** OrdStatus (39) values (common subset). */
export const OrdStatus = {
  New: '0',
  PartiallyFilled: '1',
  Filled: '2',
  Canceled: '4',
  Rejected: '8',
} as const;
