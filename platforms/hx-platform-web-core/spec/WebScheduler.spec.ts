import type { HeleonixError } from "@heleonix/hx-core"
import type { IWebEventLoop } from "@heleonix/hx-platform-web-core"
import { WebScheduler } from "../src/WebScheduler"

interface Deferrals {
  eventLoop: IWebEventLoop
  tasks: (() => void)[]
  frames: (() => void)[]
}

const runWithEventLoop = (run: (stub: Deferrals) => void): void => {
  const tasks: (() => void)[] = []
  const frames: (() => void)[] = []

  run({
    eventLoop: {
      queueMicrotask: (callback) => void tasks.push(callback),
      requestAnimationFrame: (callback) => void frames.push(callback),
    },
    tasks,
    frames,
  })
}

describe("WebScheduler", () => {
  it("then coalesces compute jobs into one microtask flush", () => {
    runWithEventLoop(({ eventLoop, tasks, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCompute(() => void log.push("a"))
      scheduler.scheduleCompute(() => void log.push("b"))

      expect(log).toEqual([])
      expect(tasks.length).toBe(1)
      expect(frames.length).toBe(0)

      tasks[0]()
      expect(log).toEqual(["a", "b"])
    })
  })

  it("then coalesces commit jobs into one animation frame, deduplicating a repeated job", () => {
    runWithEventLoop(({ eventLoop, tasks, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []
      const job = (): void => void log.push("write")

      scheduler.scheduleCommit(job)
      scheduler.scheduleCommit(job)

      expect(frames.length).toBe(1)
      expect(tasks.length).toBe(0)

      frames[0]()
      expect(log).toEqual(["write"])
    })
  })

  it("then flushes style writes and property writes in the same frame", () => {
    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCommit(() => void log.push("property"))
      scheduler.scheduleCommit(() => void log.push("style"))

      expect(frames.length).toBe(1)

      frames[0]()
      expect(log).toEqual(["property", "style"])
    })
  })

  it("then keeps the two phases independent", () => {
    runWithEventLoop(({ eventLoop, tasks, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCompute(() => void log.push("compute"))
      scheduler.scheduleCommit(() => void log.push("commit"))

      expect(tasks.length).toBe(1)
      expect(frames.length).toBe(1)

      frames[0]()
      expect(log).toEqual(["commit"])

      tasks[0]()
      expect(log).toEqual(["commit", "compute"])
    })
  })

  it("then schedules a fresh flush for jobs queued after the previous one drained", () => {
    runWithEventLoop(({ eventLoop, tasks }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCompute(() => void log.push("first"))
      tasks[0]()

      scheduler.scheduleCompute(() => void log.push("second"))
      expect(tasks.length).toBe(2)

      tasks[1]()
      expect(log).toEqual(["first", "second"])
    })
  })

  it("then reports a throwing job and still runs the jobs queued behind it", () => {
    runWithEventLoop(({ eventLoop, tasks }) => {
      const errors: HeleonixError[] = []
      const scheduler = new WebScheduler(eventLoop, (error) => void errors.push(error))
      const log: string[] = []

      scheduler.scheduleCompute(() => {
        throw new Error("boom")
      })
      scheduler.scheduleCompute(() => void log.push("survivor"))

      tasks[0]()

      expect(log).toEqual(["survivor"])
      expect(errors.length).toBe(1)
      expect(String(errors[0])).toContain("boom")
    })
  })

  it("then reports a rejecting async job without stopping the flush", async () => {
    const errors: HeleonixError[] = []
    const log: string[] = []
    let flushFrame: (() => void) | undefined

    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop, (error) => void errors.push(error))

      scheduler.scheduleCommit(() => Promise.reject(new Error("async boom")))
      scheduler.scheduleCommit(() => void log.push("survivor"))

      flushFrame = frames[0]
      flushFrame()
    })

    await Promise.resolve()
    await Promise.resolve()

    expect(log).toEqual(["survivor"])
    expect(errors.length).toBe(1)
    expect(String(errors[0])).toContain("async boom")
  })

  it("then drops queued jobs on clear, so teardown work never flushes into a torn-down host", () => {
    runWithEventLoop(({ eventLoop, tasks, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCompute(() => void log.push("compute"))
      scheduler.scheduleCommit(() => void log.push("commit"))

      scheduler.clear()

      tasks[0]()
      frames[0]()

      expect(log).toEqual([])
    })
  })

  it("then holds commit jobs while a hold is open, flushing them all in one frame once the last is released", () => {
    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []
      const outer = scheduler.hold()
      const inner = scheduler.hold()

      scheduler.scheduleCommit(() => void log.push("theme"))
      scheduler.scheduleCommit(() => void log.push("style"))

      expect(frames.length).toBe(0)

      inner.dispose()
      inner.dispose()
      expect(frames.length).toBe(0)

      outer.dispose()
      expect(frames.length).toBe(1)

      frames[0]()
      expect(log).toEqual(["theme", "style"])
    })
  })

  it("then keeps the queue held when a frame requested before the hold arrives during it", () => {
    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCommit(() => void log.push("before"))

      const hold = scheduler.hold()

      scheduler.scheduleCommit(() => void log.push("during"))
      frames[0]()
      expect(log).toEqual([])

      hold.dispose()
      expect(frames.length).toBe(2)

      frames[1]()
      expect(log).toEqual(["before", "during"])
    })
  })

  it("then leaves the compute phase running while commits are held", () => {
    runWithEventLoop(({ eventLoop, tasks }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.hold()
      scheduler.scheduleCompute(() => void log.push("compute"))

      tasks[0]()
      expect(log).toEqual(["compute"])
    })
  })

  it("then lets a hold taken before a clear release nothing after it", () => {
    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const stale = scheduler.hold()

      scheduler.clear()

      const current = scheduler.hold()

      scheduler.scheduleCommit(() => {})
      stale.dispose()
      expect(frames.length).toBe(0)

      current.dispose()
      expect(frames.length).toBe(1)
    })
  })

  it("then stays usable after clear, so a restarted application schedules normally", () => {
    runWithEventLoop(({ eventLoop, frames }) => {
      const scheduler = new WebScheduler(eventLoop)
      const log: string[] = []

      scheduler.scheduleCommit(() => void log.push("dropped"))
      scheduler.clear()

      // The pending frame from before the clear is still the one that flushes:
      // clear leaves the scheduled flag set precisely so no second frame is asked for.
      scheduler.scheduleCommit(() => void log.push("kept"))
      expect(frames.length).toBe(1)

      frames[0]()
      expect(log).toEqual(["kept"])
    })
  })
})
