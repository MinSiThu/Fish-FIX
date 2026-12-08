import net from 'node:net';
import { encode, FixParser, Message, MsgType, Tag } from '../../src/index.js';

/**
 * Minimal in-process FIX acceptor over real TCP. Answers Logon, Logout, TestRequest,
 * and NewOrderSingle (with an ExecutionReport). Records everything it receives.
 */
export class TestAcceptor {
  readonly received: Message[] = [];
  private readonly server = net.createServer((socket) => this.onConnection(socket));
  private readonly sockets = new Set<net.Socket>();
  private seq = 1;

  /** When set, behave like an expired sandbox: accept the Logon, then log out at once. */
  logoutAfterLogon = false;

  constructor(
    private readonly compId = 'SERVER',
    private readonly beginString = 'FIX.4.4',
  ) {}

  async listen(): Promise<number> {
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return (this.server.address() as net.AddressInfo).port;
  }

  /** Abruptly drop every client connection (simulates a network failure). */
  dropConnections(): void {
    for (const s of this.sockets) s.destroy();
  }

  async close(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  private onConnection(socket: net.Socket) {
    this.sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => this.sockets.delete(socket));
    const parser = new FixParser();
    socket.on('data', (chunk) => parser.push(chunk));
    parser.on('message', (msg) => {
      this.received.push(msg);
      const reply = (type: string, fields: Array<[number, string | number]> = []) => {
        const out = new Message(type, [
          [Tag.SenderCompID, this.compId],
          [Tag.TargetCompID, msg.get(Tag.SenderCompID) ?? ''],
          [Tag.MsgSeqNum, this.seq++],
          [Tag.SendingTime, '20260101-00:00:00.000'],
          ...fields,
        ]);
        socket.write(encode(out, this.beginString));
      };

      switch (msg.msgType) {
        case MsgType.Logon:
          if (msg.get(Tag.ResetSeqNumFlag) === 'Y') this.seq = 1;
          reply(MsgType.Logon, [
            [Tag.EncryptMethod, 0],
            [Tag.HeartBtInt, msg.get(Tag.HeartBtInt) ?? 30],
          ]);
          if (this.logoutAfterLogon) reply(MsgType.Logout);
          break;
        case MsgType.TestRequest:
          reply(MsgType.Heartbeat, [[Tag.TestReqID, msg.get(Tag.TestReqID) ?? '']]);
          break;
        case MsgType.NewOrderSingle:
          reply(MsgType.ExecutionReport, execReport(msg, '0', '0', msg.get(Tag.OrderQty)));
          break;
        case MsgType.OrderStatusRequest:
          reply(MsgType.ExecutionReport, execReport(msg, 'I', '0', '0'));
          break;
        case MsgType.OrderCancelReplaceRequest:
          reply(MsgType.ExecutionReport, [
            ...execReport(msg, '5', '0', msg.get(Tag.OrderQty)),
            [Tag.OrigClOrdID, msg.get(Tag.OrigClOrdID) ?? ''],
          ]);
          break;
        case MsgType.OrderCancelRequest:
          reply(MsgType.ExecutionReport, [
            ...execReport(msg, '4', '4', '0'),
            [Tag.OrigClOrdID, msg.get(Tag.OrigClOrdID) ?? ''],
          ]);
          break;
        case MsgType.Logout:
          reply(MsgType.Logout);
          socket.end();
          break;
      }
    });
  }
}

/** ExecutionReport fields echoing the request, with the given ExecType/OrdStatus/LeavesQty. */
function execReport(
  msg: Message,
  execType: string,
  ordStatus: string,
  leaves: string | undefined,
): Array<[number, string | number]> {
  const fields: Array<[number, string | number]> = [
    [Tag.ClOrdID, msg.get(Tag.ClOrdID) ?? ''],
    [Tag.OrderID, 'X1'],
    [Tag.ExecID, `E${Date.now()}`],
    [Tag.ExecType, execType],
    [Tag.OrdStatus, ordStatus],
    [Tag.Symbol, msg.get(Tag.Symbol) ?? ''],
    [Tag.Side, msg.get(Tag.Side) ?? ''],
    [Tag.LeavesQty, leaves ?? '0'],
    [Tag.OrderQty, msg.get(Tag.OrderQty) ?? '0'],
    [Tag.CumQty, 0],
    [Tag.AvgPx, 0],
  ];
  if (msg.has(Tag.OrdType)) fields.push([Tag.OrdType, msg.get(Tag.OrdType)!]);
  if (msg.has(Tag.Price)) fields.push([Tag.Price, msg.get(Tag.Price)!]);
  return fields;
}
