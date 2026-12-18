// The one place the server asks "what time is it?". Tests freeze and move it with setNow().

let frozen: Date | null = null;

/** The current moment (UTC). Every time-related rule goes through this. */
export function utcNow(): Date {
  return frozen ? new Date(frozen.getTime()) : new Date();
}

/** Freeze the clock at a moment, or pass null to return to the real time. */
export function setNow(when: Date | null): void {
  frozen = when ? new Date(when.getTime()) : null;
}
