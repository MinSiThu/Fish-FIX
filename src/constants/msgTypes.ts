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
  OrderStatusRequest: 'H',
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
  PendingCancel: '6',
  Rejected: '8',
  PendingNew: 'A',
  PendingReplace: 'E',
} as const;

/** ExecType (150) values: what this ExecutionReport is telling you happened. */
export const ExecType = {
  New: '0',
  Canceled: '4',
  Replaced: '5',
  PendingCancel: '6',
  Rejected: '8',
  PendingReplace: 'E',
  Trade: 'F',
  OrderStatus: 'I',
} as const;

/** TimeInForce (59) values. */
export const TimeInForce = {
  Day: '0',
  GoodTillCancel: '1',
  ImmediateOrCancel: '3',
  FillOrKill: '4',
} as const;
