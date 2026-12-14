// An animation running on a node, as its environment reports it: a CSS
// animation playing a timeline, or a CSS transition moving a property.
export interface IWebAnimation {
  // The timeline a CSS animation plays; `undefined` for a transition.
  readonly timeline?: string

  // The property a CSS transition moves, as a longhand; `undefined` for an animation.
  readonly property?: string

  // Plays it again from its start, whether still playing or already ended.
  restart(): void

  // Settles once it has ended or been cancelled.
  waitForEnd(): Promise<void>
}
