/**
 * Where an occurrence a handler handles comes from: the control that raised the event or holds the changed path, as
 * the handler's template reaches it.
 */
export interface IHandledSource {
  /** The control's path from the handler's template: its name at each level it has one, its tag where not; `""` for the template itself. */
  readonly path: string

  /** The control's name, when it has one. */
  readonly name?: string

  /** The control's tag. */
  readonly tag: string

  /**
   * For an event, the state of the template it comes from - the one the raising element or `<Raise>` is written in -
   * read live as the handling reads it: `{h:source.state.index}` is the index of the item a click came from.
   */
  readonly state?: unknown
}
