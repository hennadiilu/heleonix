import type { IDimension } from "../dimensions/IDimension"
import type { IMemberType } from "../members/IMemberType"
import type { IComponentPartMetaEntry } from "./IComponentPartMetaEntry"

export interface IComponentMetaEntry {
  name: string

  dimension: IDimension

  docs?: string

  props?: IMemberType[]

  events?: IMemberType[]

  controls?: string[]

  // The type parameters its contract and part contracts leave open (`T`), which
  // each usage infers from what it binds.
  typeParameters?: string[]

  // What an override on a usage of it can target, and what each is given.
  // Absent when unknown - a programmatic component declaring no part contracts
  // (`TParts`) - so its overrides go unchecked.
  parts?: IComponentPartMetaEntry[]

  open?: boolean

  // It handles something - an event, a change - by building its children each
  // time, so they hold statements.
  handler?: boolean

  // It acts once, when it is built, so a handler may hold it.
  statement?: boolean
}
