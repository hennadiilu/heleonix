import type { IDisposable } from "../common/IDisposable"
import type { SchedulerJob } from "./SchedulerJob"

export interface IScheduler {
  scheduleCompute(job: SchedulerJob): void

  scheduleCommit(job: SchedulerJob): void

  // While any hold is open, commit jobs queue up instead of flushing; once the
  // last one is disposed, everything queued meanwhile flushes together.
  hold(): IDisposable
}
