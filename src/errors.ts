export class FixError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** A message could not be decoded (bad framing, length or checksum). */
export class FixParseError extends FixError {}

/** The session protocol was violated (sequence too low, unexpected logon, ...). */
export class FixSessionError extends FixError {}

/** The underlying connection failed or closed unexpectedly. */
export class FixTransportError extends FixError {}
