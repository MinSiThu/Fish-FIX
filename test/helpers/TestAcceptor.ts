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

  constructor(
    private readonly compId = 'SERVER',
    private readonly beginString = 'FIX.4.4',
  ) {}

  async listen(): Promise<number> {
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return (this.server.address() as net.AddressInfo).port;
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
          break;
        case MsgType.TestRequest:
          reply(MsgType.Heartbeat, [[Tag.TestReqID, msg.get(Tag.TestReqID) ?? '']]);
          break;
        case MsgType.NewOrderSingle:
          reply(MsgType.ExecutionReport, [
            [Tag.ClOrdID, msg.get(Tag.ClOrdID) ?? ''],
            [37, 'X1'],
            [17, 'E1'],
            [150, '0'],
            [39, '0'],
            [Tag.Symbol, msg.get(Tag.Symbol) ?? ''],
            [Tag.Side, msg.get(Tag.Side) ?? ''],
            [151, msg.get(Tag.OrderQty) ?? '0'],
            [Tag.OrderQty, msg.get(Tag.OrderQty) ?? '0'],
            [Tag.OrdType, msg.get(Tag.OrdType) ?? ''],
            ...(msg.has(Tag.Price)
              ? ([[Tag.Price, msg.get(Tag.Price)!]] as Array<[number, string]>)
              : []),
            [14, 0],
            [6, 0],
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
