import type { IStyleEffect, IStyleVariable } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import type { WebScheduler } from "../WebScheduler"
import type { WebClassChanges } from "./WebClassChanges"
import type { WebGatePulses } from "./WebGatePulses"
import { formatCssVariableProperty } from "./formatCssVariableProperty"
import { formatCssVariableValue } from "./formatCssVariableValue"
import { formatGateAttribute } from "./formatGateAttribute"

export class WebStyleEffect<TNode> implements IStyleEffect {
  private readonly document: IWebDocument<TNode>

  private readonly roots: readonly TNode[]

  private readonly scheduler: WebScheduler

  private readonly pulses: WebGatePulses<TNode>

  private readonly classes: WebClassChanges<TNode>

  public constructor(
    document: IWebDocument<TNode>,
    roots: readonly TNode[],
    scheduler: WebScheduler,
    pulses: WebGatePulses<TNode>,
    classes: WebClassChanges<TNode>,
  ) {
    this.document = document
    this.roots = roots
    this.scheduler = scheduler
    this.pulses = pulses
    this.classes = classes
  }

  public setGate(gate: string, isOpen: boolean): void {
    const attribute = formatGateAttribute(gate)

    this.write((root) =>
      isOpen ? this.document.setAttribute(root, attribute, "") : this.document.removeAttribute(root, attribute),
    )
  }

  public pulseGate(gate: string): void {
    for (const root of this.roots) {
      this.pulses.pulse(root, gate)
    }
  }

  public setVariable(variable: IStyleVariable, value: string): void {
    const property = formatCssVariableProperty(variable.id)
    const css = formatCssVariableValue(variable, value)

    this.write((root) =>
      css === undefined
        ? this.document.removeStyleProperty(root, property)
        : this.document.setStyleProperty(root, property, css),
    )
  }

  public removeVariable(variable: IStyleVariable): void {
    const property = formatCssVariableProperty(variable.id)

    this.write((root) => this.document.removeStyleProperty(root, property))
  }

  public addClass(id: string): void {
    this.classes.add(this.roots, id)
  }

  public removeClass(id: string): void {
    this.classes.remove(this.roots, id)
  }

  private write(change: (root: TNode) => void): void {
    this.scheduler.scheduleCommit(() => this.roots.forEach(change))
  }
}
