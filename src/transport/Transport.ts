import type { EventEmitter } from 'node:events';

export interface TransportEvents {
  connect: [];
  data: [chunk: Buffer];
  close: [hadError: boolean];
  error: [error: Error];
}

/** Byte-level connection abstraction so sessions can run over TCP, TLS, or a test double. */
export interface Transport extends EventEmitter<TransportEvents> {
  connect(): Promise<void>;
  write(data: Buffer): void;
  close(): void;
  readonly connected: boolean;
}
