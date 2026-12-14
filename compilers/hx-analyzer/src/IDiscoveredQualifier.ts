import type { IMemberType } from "@heleonix/hx-language"

export interface IDiscoveredQualifier {
  className: string

  name: string

  hasHxName: boolean

  file: string

  line: number

  character: number

  docs?: string

  args: IMemberType[]

  // It extends `PulseQualifier`: its rules apply for a pulse each time something happens.
  pulse: boolean
}
