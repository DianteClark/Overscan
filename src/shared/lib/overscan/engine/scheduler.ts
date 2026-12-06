/**
 * Frame based cooperative scheduler.
 *
 * Every script runs as an async function. Whenever a script needs to wait
 * (for a frame, an actor to finish moving, a button press...) it awaits
 * `scheduler.frame(token)`. Once per game tick the scheduler wakes every
 * waiting script. Cancelling a token (for example when the scene changes)
 * makes all scripts waiting on it throw `CancelledError` and unwind.
 */

export class CancelledError extends Error {
  constructor() {
    super("Script cancelled");
    this.name = "CancelledError";
  }
}

export class CancelToken {
  cancelled = false;
  private readonly parent?: CancelToken;
  private readonly onCancel: Array<() => void> = [];

  constructor(parent?: CancelToken) {
    this.parent = parent;
  }

  get isCancelled(): boolean {
    return this.cancelled || (this.parent?.isCancelled ?? false);
  }

  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    for (const fn of this.onCancel.splice(0)) fn();
  }

  child(): CancelToken {
    return new CancelToken(this);
  }

  throwIfCancelled() {
    if (this.isCancelled) {
      throw new CancelledError();
    }
  }

  addCancelListener(fn: () => void) {
    this.onCancel.push(fn);
  }
}

interface Waiter {
  resolve: () => void;
  reject: (err: Error) => void;
  token: CancelToken;
}

export class Scheduler {
  private waiters: Waiter[] = [];
  frameCount = 0;

  /** Wait until the next game tick */
  frame(token: CancelToken): Promise<void> {
    if (token.isCancelled) {
      return Promise.reject(new CancelledError());
    }
    return new Promise<void>((resolve, reject) => {
      this.waiters.push({ resolve, reject, token });
    });
  }

  /** Wait a number of ticks */
  async frames(token: CancelToken, count: number): Promise<void> {
    const n = Math.max(0, Math.round(count));
    for (let i = 0; i < n; i++) {
      await this.frame(token);
    }
  }

  /** Wait until `predicate` returns true, checking once per tick */
  async until(token: CancelToken, predicate: () => boolean): Promise<void> {
    while (!predicate()) {
      await this.frame(token);
    }
  }

  /** Wake every waiting script. Called once per tick by the game loop */
  tick() {
    this.frameCount++;
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) {
      if (waiter.token.isCancelled) {
        waiter.reject(new CancelledError());
      } else {
        waiter.resolve();
      }
    }
  }

  get pending(): number {
    return this.waiters.length;
  }
}

/** Let any scripts woken this tick run until they next wait */
export const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
};
