import type { IStyleVariable } from "./IStyleVariable"

export interface IStyleEffect {
  /** Opens or closes a gate: the rules a qualifier put behind it apply while it is open. */
  setGate(gate: string, isOpen: boolean): void

  /**
   * Opens a gate for one pulse: until the animations and transitions started by the rules behind it have ended, or a
   * single frame when they start none. Pulses asked for within one frame are one; a pulse asked for while one still
   * plays restarts its animations. A pulse belongs to the element, so it plays on when the style is re-applied with
   * effects created anew. A gate is either pulsed or set, never both.
   */
  pulseGate(gate: string): void

  setVariable(variable: IStyleVariable, value: string): void

  removeVariable(variable: IStyleVariable): void

  addClass(id: string): void

  removeClass(id: string): void
}
