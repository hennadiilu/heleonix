import type { IWebDocument } from "../IWebDocument"
import type { WebScheduler } from "../WebScheduler"
import type { IEventRaiser } from "./IEventRaiser"
import { DISCRETE_EVENTS } from "./DISCRETE_EVENTS"
import { EVENT_PAYLOAD_CREATORS } from "./EVENT_PAYLOAD_CREATORS"

// Hears every event an element can raise once per application, at its root
// element, and has each element the event reaches on its way up from its target
// raise it - a component, or a named node of static content - unless nothing in
// the application could hear it. What a discrete event raised changes is
// committed within its task.
export class WebEventDispatcher<TNode> {
  private readonly document: IWebDocument<TNode>

  private readonly scheduler: WebScheduler

  private stops: (() => void)[] = []

  public constructor(document: IWebDocument<TNode>, scheduler: WebScheduler) {
    this.document = document
    this.scheduler = scheduler
  }

  public attach(root: TNode): void {
    this.detach()

    for (const [eventName, createPayload] of EVENT_PAYLOAD_CREATORS) {
      const isDiscrete = DISCRETE_EVENTS.has(eventName)

      this.stops.push(
        this.document.listen(root, eventName, (event, path) => {
          let isRaised = false

          for (const node of path) {
            const raiser = this.document.findNodeData(node) as IEventRaiser | undefined

            if (raiser === undefined) {
              continue
            }

            if (!isRaised && !raiser.isHeard(eventName)) {
              return
            }

            raiser.raiseEvent(eventName, event, createPayload)

            isRaised = true
          }

          if (isDiscrete && isRaised) {
            this.scheduler.answerEvent()
          }
        }),
      )
    }
  }

  public register(node: TNode, raiser: IEventRaiser): void {
    this.document.setNodeData(node, raiser)
  }

  public unregister(node: TNode): void {
    this.document.setNodeData(node, undefined)
  }

  public clear(): void {
    this.detach()
  }

  private detach(): void {
    for (const stop of this.stops) {
      stop()
    }

    this.stops = []
  }
}
