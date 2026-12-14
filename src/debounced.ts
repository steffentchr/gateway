// Runs a task per account once a burst of triggers has settled. Runs for one account never
// overlap, so a slow older run can't land after a newer one.
export class Debounced {
  private readonly task: (accountId: number) => Promise<void>;
  private readonly delayMs: number;
  private readonly label: string;
  private readonly pending = new Map<number, NodeJS.Timeout>();
  private readonly chains = new Map<number, Promise<void>>();

  constructor(task: (accountId: number) => Promise<void>, delayMs: number, label: string) {
    this.task = task;
    this.delayMs = delayMs;
    this.label = label;
  }

  schedule(accountId: number) {
    clearTimeout(this.pending.get(accountId));
    this.pending.set(accountId, setTimeout(() => this.start(accountId), this.delayMs));
  }

  // Lets shutdown and tests flush pending runs instead of waiting out the delay.
  async idle() {
    for (const accountId of [...this.pending.keys()]) this.start(accountId);
    while (this.chains.size) await Promise.allSettled([...this.chains.values()]);
  }

  private start(accountId: number) {
    clearTimeout(this.pending.get(accountId));
    this.pending.delete(accountId);
    const run = (this.chains.get(accountId) ?? Promise.resolve())
      .then(() => this.task(accountId))
      .catch((err) => console.error(this.label, err));
    const tracked = run.finally(() => {
      if (this.chains.get(accountId) === tracked) this.chains.delete(accountId);
    });
    this.chains.set(accountId, tracked);
  }
}
