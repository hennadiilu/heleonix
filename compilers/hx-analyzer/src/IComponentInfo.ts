import type { IMemberType } from "./IMemberType"

export interface IComponentInfo {
  name: string

  docs?: string

  open: boolean

  // Its props and the events its contract declares.
  members: IMemberType[]

  // The events it raises: those its contract declares, and those its template raises, each with its payload's fields.
  events: IMemberType[]

  file?: string

  line?: number

  character?: number
}
