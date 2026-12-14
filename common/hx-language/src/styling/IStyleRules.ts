import type { IStyleDeclarations } from "./IStyleDeclarations"

// Each rule's key followed by its declarations, in the order the rules are first written.
export type IStyleRules = (string | IStyleDeclarations)[]
