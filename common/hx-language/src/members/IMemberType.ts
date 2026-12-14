import type { ITypeFact } from "./ITypeFact"
import type { MemberRole } from "./MemberRole"

export type MemberKind = "string" | "number" | "boolean" | "enum" | "object" | "array" | "unknown"

export interface IMemberType extends ITypeFact {
  name: string

  optional: boolean

  readonly?: boolean

  docs?: string

  role?: MemberRole
}
