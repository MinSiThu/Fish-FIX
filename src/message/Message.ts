import { ADMIN_MSG_TYPES, Tag } from '../constants/index.js';
import { toUtcTimestamp } from '../utils/time.js';

export type FieldValue = string | number | boolean | Date;

export interface Field {
  tag: number;
  value: string;
}

/**
 * An ordered collection of FIX fields. Order is preserved because repeating
 * groups depend on it. Header/trailer fields (8, 9, 10) are managed by the encoder.
 */
export class Message {
  readonly fields: Field[] = [];

  constructor(msgType?: string, fields: Iterable<[number, FieldValue]> = []) {
    if (msgType !== undefined) this.set(Tag.MsgType, msgType);
    for (const [tag, value] of fields) this.add(tag, value);
  }

  get msgType(): string | undefined {
    return this.get(Tag.MsgType);
  }

  get seqNum(): number | undefined {
    return this.getNumber(Tag.MsgSeqNum);
  }

  get isAdmin(): boolean {
    const type = this.msgType;
    return type !== undefined && ADMIN_MSG_TYPES.has(type);
  }

  /** Append a field (allows duplicates, e.g. in repeating groups). */
  add(tag: number, value: FieldValue): this {
    this.fields.push({ tag, value: formatValue(value) });
    return this;
  }

  /** Set a field, replacing the first occurrence if present. */
  set(tag: number, value: FieldValue): this {
    const formatted = formatValue(value);
    const existing = this.fields.find((f) => f.tag === tag);
    if (existing) existing.value = formatted;
    else this.fields.push({ tag, value: formatted });
    return this;
  }

  get(tag: number): string | undefined {
    return this.fields.find((f) => f.tag === tag)?.value;
  }

  getAll(tag: number): string[] {
    return this.fields.filter((f) => f.tag === tag).map((f) => f.value);
  }

  getNumber(tag: number): number | undefined {
    const value = this.get(tag);
    return value === undefined ? undefined : Number(value);
  }

  has(tag: number): boolean {
    return this.fields.some((f) => f.tag === tag);
  }

  remove(tag: number): this {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      if (this.fields[i]?.tag === tag) this.fields.splice(i, 1);
    }
    return this;
  }

  toJSON(): Record<number, string | string[]> {
    const out: Record<number, string | string[]> = {};
    for (const { tag, value } of this.fields) {
      const prev = out[tag];
      out[tag] =
        prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
    }
    return out;
  }
}

function formatValue(value: FieldValue): string {
  if (typeof value === 'boolean') return value ? 'Y' : 'N';
  if (value instanceof Date) return toUtcTimestamp(value);
  return String(value);
}
