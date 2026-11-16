import type { IWebEventLoop } from "@heleonix/hx-platform-web-core"

// There is no screen to paint, so frames are not timed: committed work waits
// until the markup is rendered, which runs every frame requested by then.
export class ServerEventLoop implements IWebEventLoop {
  private readonly frames: (() => void)[] = []

  public queueMicrotask(callback: () => void): void {
    void Promise.resolve().then(callback)
  }

  public requestAnimationFrame(callback: () => void): void {
    this.frames.push(callback)
  }

  public runFrames(): void {
    for (let frame = this.frames.shift(); frame; frame = this.frames.shift()) {
      frame()
    }
  }
}
