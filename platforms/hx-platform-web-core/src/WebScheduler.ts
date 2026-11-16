import { Errors, HeleonixError } from "@heleonix/hx-core"
import type { IDisposable, IScheduler, SchedulerJob } from "@heleonix/hx-core"
import type { IWebEventLoop } from "./IWebEventLoop"

type SchedulerPhase = "compute" | "commit"

const reportAsUnhandled = (error: HeleonixError): void => {
  void Promise.reject(error)
}

export class WebScheduler implements IScheduler {
  private readonly computeQueue = new Set<SchedulerJob>()

  private readonly commitQueue = new Set<SchedulerJob>()

  private readonly eventLoop: IWebEventLoop

  private readonly reportError: (error: HeleonixError) => void

  private computeScheduled = false

  private commitScheduled = false

  private holds = 0

  // Bumped by a clear, so a hold taken before it releases nothing after it.
  private generation = 0

  public constructor(eventLoop: IWebEventLoop, reportError: (error: HeleonixError) => void = reportAsUnhandled) {
    this.eventLoop = eventLoop
    this.reportError = reportError
  }

  public clear(): void {
    this.computeQueue.clear()
    this.commitQueue.clear()

    this.holds = 0
    this.generation += 1
  }

  public scheduleCompute(job: SchedulerJob): void {
    this.computeQueue.add(job)

    if (!this.computeScheduled) {
      this.computeScheduled = true

      this.eventLoop.queueMicrotask(this.flushCompute)
    }
  }

  public scheduleCommit(job: SchedulerJob): void {
    this.commitQueue.add(job)

    if (this.holds === 0) {
      this.requestCommit()
    }
  }

  public hold(): IDisposable {
    const generation = this.generation
    let isReleased = false

    this.holds += 1

    return {
      dispose: () => {
        if (isReleased || generation !== this.generation) {
          return
        }

        isReleased = true
        this.holds -= 1

        if (this.holds === 0 && this.commitQueue.size > 0) {
          this.requestCommit()
        }
      },
    }
  }

  private requestCommit(): void {
    if (!this.commitScheduled) {
      this.commitScheduled = true

      this.eventLoop.requestAnimationFrame(() => this.flushCommit())
    }
  }

  private readonly flushCompute = (): void => {
    this.computeScheduled = false

    this.flush(this.computeQueue, "compute")
  }

  // A frame requested before a hold was taken finds the queue held, and leaves
  // it for the frame the release requests.
  private readonly flushCommit = (): void => {
    this.commitScheduled = false

    if (this.holds > 0) {
      return
    }

    this.flush(this.commitQueue, "commit")
  }

  private flush(queue: Set<SchedulerJob>, phase: SchedulerPhase): void {
    const jobs = Array.from(queue)

    queue.clear()

    for (const job of jobs) {
      try {
        const result = job()

        if (result instanceof Promise) {
          result.catch((e: unknown) => this.reportJobError(phase, e))
        }
      } catch (e) {
        this.reportJobError(phase, e)
      }
    }
  }

  private reportJobError(phase: SchedulerPhase, error: unknown): void {
    this.reportError(new HeleonixError(Errors.schedulerJob, phase, String(error)))
  }
}
