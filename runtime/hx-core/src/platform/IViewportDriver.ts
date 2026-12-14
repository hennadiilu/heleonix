import type { Component } from "../components/Component"
import type { IViewport } from "./IViewport"
import type { Orientation } from "./Orientation"

/**
 * Measures, for a list rendering only the items in view, where it stands in whatever scrolls it - an element or the
 * page - and lays out the spacers keeping the room of the items it does not render. Every decision - which items,
 * how big the spacers, when to load more - stays with the list.
 */
export interface IViewportDriver {
  /** Starts following `component`'s place in view along `orientation`, calling `onChange` once that or a size changes. */
  createViewport(component: Component, orientation: Orientation, onChange: () => void): IViewport
}
