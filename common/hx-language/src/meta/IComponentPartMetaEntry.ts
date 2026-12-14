import type { IMemberType } from "../members/IMemberType"

/**
 * A component a template builds in its own scope: what an override on a usage of the template's component reaches,
 * by the part's name or by its tag.
 */
export interface IComponentPartMetaEntry {
  tag: string

  name?: string

  /**
   * What it is given: the properties its usage sets, typed as the template's state types them, or what a programmatic
   * component's part contract gives it, with that component's type parameters left open. A component put in its place
   * by an override receives the same.
   */
  props?: IMemberType[]

  /**
   * What each override its usage gives puts in place of its target: a component's name (`""` for nothing), the parts
   * of an inline template, or `null` when only the running application knows - a dictionary or config entry.
   */
  overrides?: Record<string, string | IComponentPartMetaEntry[] | null>
}
