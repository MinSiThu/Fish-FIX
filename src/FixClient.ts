import { Session, type SessionOptions } from './session/index.js';
import { TcpTransport, type TcpTransportOptions } from './transport/index.js';

export type FixClientOptions = SessionOptions & TcpTransportOptions;

/**
 * Convenience entry point: a Session over a TCP/TLS transport.
 *
 * @example
 * const client = createClient({ host, port, beginString: 'FIX.4.4', senderCompID, targetCompID });
 * client.on('message', (msg) => console.log(msg.toJSON()));
 * await client.logon();
 */
export function createClient(options: FixClientOptions): Session {
  const { host, port, tls, connectTimeoutMs, noDelay, keepAlive, localAddress, ...sessionOptions } =
    options;
  const transport = new TcpTransport({
    host,
    port,
    tls,
    connectTimeoutMs,
    noDelay,
    keepAlive,
    localAddress,
  });
  return new Session(transport, sessionOptions);
}
