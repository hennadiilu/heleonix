import type { IMemberType } from "./IMemberType"
import type { MemberKind } from "./IMemberType"

/**
 * A type resolved from TypeScript into what builds and editors check against without TypeScript: its kind, the members
 * of an object, the element of an array, and the type parameter a generic contract leaves open.
 */
export interface ITypeFact {
  kind: MemberKind

  enumValues?: string[]

  /** An object's members; absent when they are not known - a library type such as `Date`, or one nested too deep. */
  members?: IMemberType[]

  /** An object that takes members it does not name - a string index signature. */
  open?: boolean

  /** An array's element. */
  element?: ITypeFact

  /** The type parameter of a generic contract this stands for (`T`), its kind `unknown` until a usage infers it. */
  parameter?: string
}
