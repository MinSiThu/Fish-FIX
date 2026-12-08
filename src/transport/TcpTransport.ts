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
}

export class TcpTransport extends EventEmitter<TransportEvents> implements Transport {
  private socket: net.Socket | undefined;

  constructor(private readonly options: TcpTransportOptions) {
    super();
  }

  get connected(): boolean {
    return this.socket !== undefined && !this.socket.destroyed;
  }

  connect(): Promise<void> {
    const { host, port, connectTimeoutMs = 10_000 } = this.options;
    const tlsOptions = this.options.tls;

    return new Promise((resolve, reject) => {
      let socket: net.Socket;
      try {
        socket = tlsOptions
          ? tls.connect({
              host,
              port,
              // SNI must be a hostname; Node throws if given an IP address.
              ...(net.isIP(host) === 0 ? { servername: host } : {}),
              ...(tlsOptions === true ? {} : tlsOptions),
            })
          : net.connect({ host, port });
      } catch (err) {
        reject(new FixTransportError((err as Error).message, { cause: err }));
        return;
      }
      const readyEvent = tlsOptions ? 'secureConnect' : 'connect';

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new FixTransportError(`Connect timeout after ${connectTimeoutMs}ms`));
      }, connectTimeoutMs);

      socket.once(readyEvent, () => {
        clearTimeout(timer);
        socket.setNoDelay(true);
        this.emit('connect');
        resolve();
      });
      socket.once('error', (err) => {
        clearTimeout(timer);
        reject(new FixTransportError(err.message, { cause: err }));
      });
      socket.on('data', (chunk: Buffer) => this.emit('data', chunk));
      socket.on('error', (err) => this.emit('error', err));
      socket.on('close', (hadError) => this.emit('close', hadError));
      this.socket = socket;
    });
  }

  write(data: Buffer): void {
    if (!this.socket || this.socket.destroyed) throw new FixTransportError('Not connected');
    this.socket.write(data);
  }

  /** Graceful close (FIN); force-destroys if the peer has not closed within 1s. */
  close(): void {
    const socket = this.socket;
    if (!socket || socket.destroyed) return;
    socket.end();
    setTimeout(() => socket.destroy(), 1_000).unref();
  }
}
