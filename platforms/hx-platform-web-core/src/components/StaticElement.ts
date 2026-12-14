import type { IStaticNode, PlatformComponent } from "@heleonix/hx-core"
import type { EventPayloadCreator } from "../events/EventPayloadCreator"
import type { IEventRaiser } from "../events/IEventRaiser"

// A named node of the static content an element renders: it raises its events
// as the named element it stands for would.
export class StaticElement<TNode> implements IEventRaiser {
  public constructor(
    private readonly host: PlatformComponent,
    private readonly node: IStaticNode,
    private readonly native: TNode,
  ) {}

  public raiseEvent(eventName: string, event: unknown, createPayload: EventPayloadCreator): void {
    const native = this.native

    this.host["context"].components.raiseStaticEvent(this.host, this.node, eventName, () =>
      createPayload(event as Readonly<Record<string, unknown>>, native),
    )
  }

  public isHeard(eventName: string): boolean {
    return this.host["context"].components.isHeard(eventName)
  }
}
