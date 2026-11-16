// The two event-loop hooks the scheduler flushes its phases on; a browser
// window is one as it is.
export interface IWebEventLoop {
  queueMicrotask(callback: () => void): void

  requestAnimationFrame(callback: () => void): void
}
