import type { Component } from "../components/Component"
import type { IViewportSpan } from "./IViewportSpan"

/** Where a list's items stand in what scrolls them, as a platform measures it, and how it lays them out. */
export interface IViewport {
  /** The tag of an element valid where the list's items stand, for the two spacers framing those it renders. */
  readonly spacerTag: string

  /**
   * The part of the list in view; `undefined` until the platform has laid it out - or, rendering on a server, never.
   * After `scrollTo`, the part in view there, until the platform measures it again.
   */
  readSpan(): IViewportSpan | undefined

  /** The size an item takes along the axis, as laid out; `undefined` until measured. */
  readSize(item: Component): number | undefined

  /** Sizes the spacers framing the rendered items, along the axis, and follows the items' sizes from now on. */
  layOut(start: Component, startSize: number, end: Component, endSize: number, items: readonly Component[]): void

  /**
   * Scrolls what scrolls the list so that its position `offset` is at the start of the view, once the layout last given
   * is in place - before it is shown, so the items rendered for the view there never show anywhere else.
   */
  scrollTo(offset: number): void

  dispose(): void
}
