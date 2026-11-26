/**
 * One-in-flight transaction queue per account.
 * Owns the sequence number: retries once on mismatch.
 */
export class SequenceManager {
  private busy = false;
  private sequence: bigint | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly fetchSequence: () => Promise<bigint>,
  ) {}

  /** Reset cached sequence (e.g. after a failed broadcast of unknown cause). */
  invalidate(): void {
    this.sequence = null;
  }

  async run<T>(fn: (sequence: bigint) => Promise<T>): Promise<T> {
    const runOne = async (): Promise<T> => {
      if (this.busy) {
        // serialized via queue; this guard is belt-and-suspenders
      }
      this.busy = true;
      try {
        if (this.sequence === null) {
          this.sequence = await this.fetchSequence();
        }
        try {
          const result = await fn(this.sequence);
          this.sequence = this.sequence + 1n;
          return result;
        } catch (err) {
          if (isSequenceMismatch(err)) {
            this.sequence = await this.fetchSequence();
            const result = await fn(this.sequence);
            this.sequence = this.sequence + 1n;
            return result;
          }
          // Unknown failure: do not blindly bump; refresh next time.
          this.sequence = null;
          throw err;
        }
      } finally {
        this.busy = false;
      }
    };
    const next = this.queue.then(runOne, runOne);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  get inFlight(): boolean {
    return this.busy;
  }
}

export function isSequenceMismatch(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err).toLowerCase();
  return msg.includes('sequence') && (msg.includes('mismatch') || msg.includes('incorrect') || msg.includes('expected'));
}
