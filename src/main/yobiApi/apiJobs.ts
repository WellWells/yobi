export const PHONE_BEAT_MS = 5_000;
export const PHONE_KEEP_MS = 3 * 60_000;

interface Job {
  text: string;
  said: Promise<string>;
  stop: AbortController;
}

export class ApiJobs {
  private readonly jobs = new Map<string, Job>();

  constructor(private readonly keepMs = PHONE_KEEP_MS) {}

  owes(keyId: string, text: string): boolean {
    const job = this.jobs.get(keyId);
    return job !== undefined && (!text || text === job.text);
  }

  async ask(keyId: string, text: string, answer: (signal: AbortSignal) => Promise<string>): Promise<{ say: string; heard: () => void }> {
    const owed = this.owes(keyId, text) ? this.jobs.get(keyId) : undefined;
    const job = owed ?? this.start(keyId, text, answer);
    return { say: await job.said, heard: () => this.drop(keyId, job) };
  }

  stop(keyId: string): void {
    this.jobs.get(keyId)?.stop.abort();
    this.jobs.delete(keyId);
  }

  private start(keyId: string, text: string, answer: (signal: AbortSignal) => Promise<string>): Job {
    this.jobs.get(keyId)?.stop.abort();
    const stop = new AbortController();
    const job: Job = { text, stop, said: answer(stop.signal) };
    this.jobs.set(keyId, job);
    void job.said.then(() => { setTimeout(() => this.drop(keyId, job), this.keepMs).unref?.(); });
    return job;
  }

  private drop(keyId: string, job: Job): void {
    if (this.jobs.get(keyId) === job) this.jobs.delete(keyId);
  }
}
