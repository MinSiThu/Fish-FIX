/** "000".."255", precomputed so formatting a checksum never allocates. */
const CHECKSUM_TEXT = Array.from({ length: 256 }, (_, i) => String(i).padStart(3, '0'));

/** Sum of bytes in [start, end) modulo 256. Indexed loop: much faster than for...of on a Buffer. */
export function checksumBytes(buf: Uint8Array, start = 0, end = buf.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += buf[i]!;
  return sum & 0xff;
}

/** FIX CheckSum (10): sum of all bytes modulo 256, zero-padded to 3 digits. */
export function checksum(data: Buffer | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
  return CHECKSUM_TEXT[checksumBytes(buf)]!;
}

export const formatChecksum = (sum: number): string => CHECKSUM_TEXT[sum & 0xff]!;
