import type { IStyleRule } from "@heleonix/hx-core"
import { collectTimelineNames } from "@heleonix/hx-language"
import type { IWebAnimation } from "../IWebAnimation"

interface IGatedRule {
  readonly gates: readonly string[]

  readonly timelines: ReadonlySet<string>

  // Each declared property, split at its dashes.
  readonly properties: readonly (readonly string[])[]
}

// What the rules behind each gate animate - the timelines they play and the
// properties they declare - so a pulse waits for the animations its own rules
// start, and for none other running on the element.
export class WebGateRegistry {
  private readonly rules = new Map<string, IGatedRule>()

  public add(rule: IStyleRule): void {
    const gates = rule.conditions.flatMap((condition) => ("gate" in condition ? [condition.gate] : []))

    if (gates.length > 0) {
      this.rules.set(rule.id, {
        gates,
        timelines: new Set(collectTimelineNames(rule.declarations)),
        properties: rule.declarations.flatMap((part, index) => (index % 2 === 0 ? [part.split("-")] : [])),
      })
    }
  }

  public remove(id: string): void {
    this.rules.delete(id)
  }

  public isOwned(gate: string, animation: IWebAnimation): boolean {
    const property = animation.property?.split("-")

    for (const rule of this.rules.values()) {
      if (
        rule.gates.includes(gate) &&
        ((animation.timeline !== undefined && rule.timelines.has(animation.timeline)) ||
          (property !== undefined && rule.properties.some((declared) => this.isLonghandOf(property, declared))))
      ) {
        return true
      }
    }

    return false
  }

  // A transition reports the longhand it moves (`border-top-color`); a rule may
  // declare it or a shorthand setting it (`border-color`, `border`), whose words
  // the longhand repeats in order, starting with the same one.
  private isLonghandOf(longhand: readonly string[], declared: readonly string[]): boolean {
    if (longhand[0] !== declared[0]) {
      return false
    }

    let next = 1

    for (let i = 1; i < longhand.length && next < declared.length; i++) {
      if (longhand[i] === declared[next]) {
        next++
      }
    }

    return next === declared.length
  }
}
