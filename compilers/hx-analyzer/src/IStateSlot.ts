import type { ITypeFact } from "@heleonix/hx-language"

/** A piece of a template's state: its type, decided from what declares, gives and writes it, and where each came from. */
export interface IStateSlot {
  name: string

  type: ITypeFact

  // Where its type comes from: its declaration, or each place giving or writing it.
  origins: string[]

  docs?: string

  // The template's own props type declares it, so whatever gives or writes it is checked against that.
  declared: boolean
}
