import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { FixTransportError, TcpTransport } from '../../src/index.js';

let server: net.Server | undefined;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = undefined;
});

/** Echo server on a random port. */
async function echoServer(): Promise<{ port: number; sockets: net.Socket[] }> {
  const sockets: net.Socket[] = [];
  server = net.createServer((s) => {
    sockets.push(s);
    s.on('error', () => undefined);
    s.on('data', (d) => s.write(d));
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return { port: (server.address() as net.AddressInfo).port, sockets };
}

describe('TcpTransport', () => {
  it('connects, writes, receives data and closes', async () => {
    const { port } = await echoServer();
    const t = new TcpTransport({ host: '127.0.0.1', port });
    let connected = 0;
    t.on('connect', () => connected++);
    expect(t.connected).toBe(false);

    await t.connect();
    expect(connected).toBe(1);
    expect(t.connected).toBe(true);

    const echoed = new Promise<Buffer>((r) => t.once('data', r));
    t.write(Buffer.from('hello'));
    expect((await echoed).toString()).toBe('hello');

    const closed = new Promise<boolean>((r) => t.once('close', r));
    t.close();
    expect(await closed).toBe(false);
    expect(t.connected).toBe(false);
  });

  it('emits close when the server hangs up', async () => {
    const { port, sockets } = await echoServer();
    const t = new TcpTransport({ host: '127.0.0.1', port });
    await t.connect();
    const closed = new Promise((r) => t.once('close', r));
    await new Promise((r) => setTimeout(r, 10));
    sockets[0]!.destroy();
    await closed;
    expect(t.connected).toBe(false);
  });

  it('rejects with FixTransportError when the port is closed', async () => {
    const { port } = await echoServer();
    await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    const t = new TcpTransport({ host: '127.0.0.1', port });
    t.on('error', () => undefined);
    await expect(t.connect()).rejects.toBeInstanceOf(FixTransportError);
  });

  it('throws when writing while disconnected', () => {
    const t = new TcpTransport({ host: '127.0.0.1', port: 1 });
    expect(() => t.write(Buffer.from('x'))).toThrow(FixTransportError);
  });

  it('fails the TLS handshake against a plain TCP server', async () => {
    const { port } = await echoServer();
    const t = new TcpTransport({
      host: '127.0.0.1',
      port,
      tls: { rejectUnauthorized: false },
      connectTimeoutMs: 1_000,
    });
    t.on('error', () => undefined);
    await expect(t.connect()).rejects.toBeInstanceOf(FixTransportError);
  });
});
