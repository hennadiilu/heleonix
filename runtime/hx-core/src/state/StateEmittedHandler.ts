import type { FQPropertyName } from "@heleonix/hx-language"

export type StateEmittedHandler = (fqEventName: FQPropertyName, payload: object) => void
