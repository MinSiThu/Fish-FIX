import { EventEmitter } from 'node:events';
import type { Transport, TransportEvents } from '../../src/index.js';

/** In-memory transport: records writes, lets tests inject inbound bytes. */
export class MockTransport extends EventEmitter<TransportEvents> implements Transport {
  connected = false;
  readonly written: Buffer[] = [];

  async connect() {
    this.connected = true;
    this.emit('connect');
  }
  write(data: Buffer) {
    this.written.push(data);
  }
  close() {
    if (!this.connected) return;
    this.connected = false;
    this.emit('close', false);
  }
  receive(data: Buffer) {
    this.emit('data', data);
  }
}
