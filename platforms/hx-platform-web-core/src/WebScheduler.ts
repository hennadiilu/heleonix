import { Errors, HeleonixError } from "@heleonix/hx-core"
import type { IDisposable, IScheduler, SchedulerJob } from "@heleonix/hx-core"
import type { IWebEventLoop } from "./IWebEventLoop"

type SchedulerPhase = "compute" | "commit" | "read"

const reportAsUnhandled = (error: HeleonixError): void => {
  void Promise.reject(error)
}

export class WebScheduler implements IScheduler {
  private readonly computeQueue = new Set<SchedulerJob>()

  // The commit phase's jobs in the order scheduled, each with the target and
  // argument it is run with; a job scheduled with none runs once however often
  // it is scheduled.
  private commitJobs: ((target: never, argument: never) => unknown)[] = []

  private commitTargets: unknown[] = []

  private commitArguments: unknown[] = []

  private readonly scheduledCommits = new Set<SchedulerJob>()

  private readonly readQueue = new Set<SchedulerJob>()

  private readonly eventLoop: IWebEventLoop

  private readonly reportError: (error: HeleonixError) => void

  private computeScheduled = false

  private commitScheduled = false

  private taskCommitScheduled = false

  private isAnswering = false

  // While the commit phase runs, a read scheduled by it joins this frame's read phase.
  private isCommitting = false

  private isReading = false

  private holds = 0

  // Bumped by a clear, so a hold taken before it releases nothing after it.
  private generation = 0

  public constructor(eventLoop: IWebEventLoop, reportError: (error: HeleonixError) => void = reportAsUnhandled) {
    this.eventLoop = eventLoop
    this.reportError = reportError
  }

  public clear(): void {
    this.computeQueue.clear()
    this.commitJobs = []
    this.commitTargets = []
    this.commitArguments = []
    this.scheduledCommits.clear()
    this.readQueue.clear()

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
    if (this.scheduledCommits.has(job)) {
      return
    }

    this.scheduledCommits.add(job)
    this.commitJobs.push(job)
    this.commitTargets.push(undefined)
    this.commitArguments.push(undefined)

    if (this.holds === 0) {
      this.requestCommit()
    }
  }

  // A job run for a target, in turn with every other: a write many elements
  // schedule shares one job, with nothing made per write.
  public scheduleCommitFor<TTarget, TArgument = undefined>(
    job: (target: TTarget, argument: TArgument) => void,
    target: TTarget,
    argument?: TArgument,
  ): void {
    this.commitJobs.push(job as (target: never, argument: never) => unknown)
    this.commitTargets.push(target)
    this.commitArguments.push(argument)

    if (this.holds === 0) {
      this.requestCommit()
    }
  }

  // A read runs in the read phase right after a commit phase, so it reads what
  // all of the commit's writes produced, once; a write it schedules lands in the
  // next frame.
  public scheduleRead(job: SchedulerJob): void {
    this.readQueue.add(job)

    if (this.holds === 0 && !this.isCommitting) {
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

        if (this.holds === 0 && (this.commitJobs.length > 0 || this.readQueue.size > 0)) {
          this.requestCommit()
        }
      },
    }
  }

  // From a user's event until the next frame, what is computed in answer to it
  // is committed and read as soon as the stretch of work that scheduled it ends,
  // so the frame that follows the event draws it; what is held stays held, and a
  // write a read schedules still waits for a frame.
  public answerEvent(): void {
    if (!this.isAnswering) {
      this.isAnswering = true

      this.eventLoop.requestAnimationFrame(this.endAnswering)
    }

    this.requestTaskCommit()
  }

  private requestCommit(): void {
    if (this.isAnswering && !this.isReading) {
      this.requestTaskCommit()
    } else if (!this.commitScheduled) {
      this.commitScheduled = true

      this.eventLoop.requestAnimationFrame(() => this.flushCommit())
    }
  }

  private requestTaskCommit(): void {
    if (!this.taskCommitScheduled) {
      this.taskCommitScheduled = true

      this.eventLoop.queueMicrotask(this.flushTask)
    }
  }

  private readonly endAnswering = (): void => {
    this.isAnswering = false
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

    this.runCommit()
  }

  private readonly flushTask = (): void => {
    this.taskCommitScheduled = false

    while (this.computeQueue.size > 0) {
      this.flush(this.computeQueue, "compute")
    }

    if (this.holds === 0 && (this.commitJobs.length > 0 || this.readQueue.size > 0)) {
      this.runCommit()
    }
  }

  private runCommit(): void {
    this.isCommitting = true
    this.flushCommits()
    this.isCommitting = false

    this.isReading = true
    this.flush(this.readQueue, "read")
    this.isReading = false
  }

  private flushCommits(): void {
    const jobs = this.commitJobs
    const targets = this.commitTargets
    const args = this.commitArguments

    this.commitJobs = []
    this.commitTargets = []
    this.commitArguments = []
    this.scheduledCommits.clear()

    for (let i = 0; i < jobs.length; i++) {
      try {
        const result = (jobs[i] as (target: unknown, argument: unknown) => unknown)(targets[i], args[i])

        if (result instanceof Promise) {
          result.catch((e: unknown) => this.reportJobError("commit", e))
        }
      } catch (e) {
        this.reportJobError("commit", e)
      }
    }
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
