/** FIX CheckSum (10): sum of all bytes modulo 256, zero-padded to 3 digits. */
export function checksum(data: Buffer | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
  let sum = 0;
  for (const byte of buf) sum += byte;
  return String(sum % 256).padStart(3, '0');
}
