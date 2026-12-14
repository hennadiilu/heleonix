import type { IComponentProperty, MemberRole } from "@heleonix/hx-language"

/** A usage's properties by what each is. */
export interface IUsageFacts {
  // Given to its component under their names; an action's arguments left out.
  readonly given: readonly IComponentProperty[]

  // Captures of an event (`click.type`, `add:click.type`): each writes the state it binds.
  readonly captures: readonly IComponentProperty[]

  // Given to what its component builds (`card:title`, `card.badge:label`).
  readonly addresses: readonly {
    readonly property: IComponentProperty
    readonly target: string
    readonly name: string
  }[]

  // The action it executes, when its contract names one: the action's static name, and its arguments.
  readonly call:
    | {
        readonly action: string | undefined
        readonly named: IComponentProperty | undefined
        readonly args: readonly IComponentProperty[]
      }
    | undefined

  // The static text of each property its contract declares with a role.
  readonly roleTexts: readonly {
    readonly role: MemberRole
    readonly value: unknown
    readonly property: IComponentProperty
  }[]
}
