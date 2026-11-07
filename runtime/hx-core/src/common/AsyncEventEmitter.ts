import type { IEventEmitter } from "./IEventEmitter"
import type { MaybePromise } from "./MaybePromise"

// Handlers run one after another in subscription order, each awaited before the
// next, so an emit settles once every handler has.
export class AsyncEventEmitter<
  TEventHandler extends (...args: never[]) => MaybePromise<void>,
> implements IEventEmitter<TEventHandler> {
  public readonly handlers = new Set<TEventHandler>()

  public async emit(...args: Parameters<TEventHandler>): Promise<void> {
    for (const handler of [...this.handlers]) {
      await handler(...args)
    }
  }

  public on(handler: TEventHandler): void {
    this.handlers.add(handler)
  }

  public off(handler: TEventHandler): void {
    this.handlers.delete(handler)
  }

  public clear(): void {
    this.handlers.clear()
  }
}
