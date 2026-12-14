// Copies the fields of a dispatched event an element raises into the payload
// state keeps, beside the event itself as `native`.
export type EventPayloadCreator = (event: Readonly<Record<string, unknown>>, currentTarget: unknown) => object
