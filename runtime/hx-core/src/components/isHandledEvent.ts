import { HANDLED_EVENT_PATTERN } from "@heleonix/hx-language"

const HANDLED_EVENT = new RegExp(`^${HANDLED_EVENT_PATTERN}$`)

const validEvents = new Set<string>()

// Whether a value names the events an `<OnRaising>` handles.
export function isHandledEvent(event: unknown): event is string {
  if (typeof event !== "string") {
    return false
  }

  if (validEvents.has(event)) {
    return true
  }

  if (!HANDLED_EVENT.test(event)) {
    return false
  }

  validEvents.add(event)

  return true
}
