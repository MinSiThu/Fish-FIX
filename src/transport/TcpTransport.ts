import { EventEmitter } from 'node:events';
import net from 'node:net';
import tls from 'node:tls';
import { FixTransportError } from '../errors.js';
import type { Transport, TransportEvents } from './Transport.js';

export interface TcpTransportOptions {
  host: string;
  port: number;
  /** Enable TLS. Pass `true` for defaults or a tls.ConnectionOptions object. */
  tls?: boolean | tls.ConnectionOptions;
  connectTimeoutMs?: number;
  /**
   * Disable Nagle's algorithm so each FIX message is sent immediately instead of being
   * held back to coalesce with later writes. Default true; leave it on for low latency.
   */
  noDelay?: boolean;
  /**
   * TCP keep-alive probes, which detect dead peers even when FIX heartbeats are slow.
   * `true` (default) starts probing after 30s idle; a number sets that delay in ms.
   */
  keepAlive?: boolean | number;
  /** Local interface address to connect from, e.g. a dedicated low-latency NIC. */
  localAddress?: string;
}

export class TcpTransport extends EventEmitter<TransportEvents> implements Transport {
  private socket: net.Socket | undefined;

  constructor(private readonly options: TcpTransportOptions) {
    super();
  }

  /** True while the socket can be written to (false as soon as close() has been called). */
  get connected(): boolean {
    return this.socket !== undefined && !this.socket.destroyed && this.socket.writable;
  }

  connect(): Promise<void> {
    const {
      host,
      port,
      connectTimeoutMs = 10_000,
      noDelay = true,
      keepAlive = true,
    } = this.options;
    const tlsOptions = this.options.tls;
    const socketOptions = {
      host,
      port,
      noDelay,
      keepAlive: keepAlive !== false,
      keepAliveInitialDelay: typeof keepAlive === 'number' ? keepAlive : 30_000,
      ...(this.options.localAddress ? { localAddress: this.options.localAddress } : {}),
    };

    return new Promise((resolve, reject) => {
      let socket: net.Socket;
      try {
        socket = tlsOptions
          ? tls.connect({
              ...socketOptions,
              // SNI must be a hostname; Node throws if given an IP address.
              ...(net.isIP(host) === 0 ? { servername: host } : {}),
              ...(tlsOptions === true ? {} : tlsOptions),
            })
          : net.connect(socketOptions);
      } catch (err) {
        reject(new FixTransportError((err as Error).message, { cause: err }));
        return;
      }
      // Apply socket options immediately, so even the first bytes (e.g. the TLS handshake
      // and Logon) are not delayed by Nagle's algorithm.
      socket.setNoDelay(noDelay);
      if (keepAlive !== false) socket.setKeepAlive(true, socketOptions.keepAliveInitialDelay);
      const readyEvent = tlsOptions ? 'secureConnect' : 'connect';

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new FixTransportError(`Connect timeout after ${connectTimeoutMs}ms`));
      }, connectTimeoutMs);

      socket.once(readyEvent, () => {
        clearTimeout(timer);
        this.emit('connect');
        resolve();
      });
      socket.once('error', (err) => {
        clearTimeout(timer);
        reject(new FixTransportError(err.message, { cause: err }));
      });
      // Only the current socket may raise events. An older socket that is still closing
      // (e.g. reconnecting right after a logout) must not report "close" for the new one.
      const isCurrent = () => this.socket === socket;
      socket.on('data', (chunk: Buffer) => isCurrent() && this.emit('data', chunk));
      socket.on('error', (err) => isCurrent() && this.emit('error', err));
      socket.on('close', (hadError) => isCurrent() && this.emit('close', hadError));
      const previous = this.socket;
      this.socket = socket;
      previous?.destroy();
    });
  }

  write(data: Buffer): void {
    // An ended socket would otherwise fail later with an async "write after end" error.
    if (!this.connected) throw new FixTransportError('Not connected');
    this.socket!.write(data);
  }

  /** Graceful close (FIN); force-destroys if the peer has not closed within 1s. */
  close(): void {
    const socket = this.socket;
    if (!socket || socket.destroyed) return;
    socket.end();
    setTimeout(() => socket.destroy(), 1_000).unref();
  }
}
