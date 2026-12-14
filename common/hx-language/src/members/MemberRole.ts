// What a member's text stands for, by the type it is declared with: static text
// naming a path, an event or an action (`StatePath`, `StateTarget`, `EventPath`,
// `EventName`, `ActionName`), the paths or events a handler handles
// (`StatePattern`, `EventPattern`), a style qualifier's `BindingSource` - or
// what a handler writes of an occurrence it handles (`HandledValue`).
export type MemberRole =
  | "statePath"
  | "stateTarget"
  | "eventPath"
  | "eventName"
  | "statePattern"
  | "eventPattern"
  | "actionName"
  | "bindingSource"
  | "handledValue"
