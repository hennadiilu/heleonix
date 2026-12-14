import type { IMemberType } from "./IMemberType"

export interface IResolvedType {
  resolved: boolean

  members: IMemberType[]

  // The paths of the members that are functions, however deep (`settings.draw`, `handlers[]`).
  functions?: string[]
}
