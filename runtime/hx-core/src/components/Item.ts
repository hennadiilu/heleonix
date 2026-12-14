import { DeclarativeComponent } from "./DeclarativeComponent"
import type { NoParts } from "./NoParts"

/**
 * An item of a `<List>`, one for each of its items: what every item receives, whatever renders it. On its own it
 * renders nothing - give it a component with the list's `Item:Component`, which reads these properties, and the
 * list's other `Item:` properties under their own names: `Item:selected={selectedId}` is `{selected}` there.
 * @example <List items={users} key="id"><Item:Component><span>{item.fullname}</span></Item:Component></List>
 */
export class Item extends DeclarativeComponent<
  {
    /** The item, bound both ways to its place in the list's items: a write to `item.fullname` reaches them. */
    item: unknown

    /** The item's position in the list's items, from 0. */
    index: number
  },
  NoParts
> {
  public static override readonly hxName = "Item"
}
