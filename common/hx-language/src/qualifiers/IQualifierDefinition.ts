import type { IMemberType } from "../members/IMemberType"

export interface IQualifierDefinition {
  name: string

  args: IMemberType[]

  // Its rules apply for a pulse each time something happens, lasting as long as the animations they start.
  pulse?: boolean
}
