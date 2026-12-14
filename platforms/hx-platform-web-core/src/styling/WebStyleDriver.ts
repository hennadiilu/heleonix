import type { Component, IStyleDriver, IStyleEffect, IStyleRule } from "@heleonix/hx-core"
import type { IStyleDeclarations } from "@heleonix/hx-language"
import type { IWebDocument } from "../IWebDocument"
import type { WebScheduler } from "../WebScheduler"
import { composeKeyframes } from "./composeKeyframes"
import { composeRule } from "./composeRule"
import { WebClassChanges } from "./WebClassChanges"
import { WebGatePulses } from "./WebGatePulses"
import { WebGateRegistry } from "./WebGateRegistry"
import { WebStyleEffect } from "./WebStyleEffect"
import type { WebStyleSheet } from "./WebStyleSheet"

export class WebStyleDriver<TNode> implements IStyleDriver {
  private readonly sheet: WebStyleSheet

  private readonly document: IWebDocument<TNode>

  private readonly rootsOf: (component: Component) => readonly TNode[]

  private readonly scheduler: WebScheduler

  private readonly gates = new WebGateRegistry()

  private readonly pulses: WebGatePulses<TNode>

  private readonly classes: WebClassChanges<TNode>

  private readonly sheetChanges: (() => void)[] = []

  public constructor(
    sheet: WebStyleSheet,
    document: IWebDocument<TNode>,
    rootsOf: (component: Component) => readonly TNode[],
    scheduler: WebScheduler,
  ) {
    this.sheet = sheet
    this.document = document
    this.rootsOf = rootsOf
    this.scheduler = scheduler
    this.pulses = new WebGatePulses(document, scheduler, this.gates)
    this.classes = new WebClassChanges(document, scheduler)
  }

  // Sheet writes go through the commit phase with the class changes of the
  // effects, so an element never shows a class whose rule is already gone or not
  // there yet; they keep their order, so a rule released and re-inserted before a
  // commit survives it.
  public insertRule(rule: IStyleRule): void {
    const css = composeRule(rule)

    this.gates.add(rule)

    this.changeSheet(() => this.sheet.insert(rule.id, css))
  }

  public insertKeyframes(id: string, frames: Readonly<Record<string, IStyleDeclarations>>): void {
    const css = composeKeyframes(id, frames)

    this.changeSheet(() => this.sheet.insert(id, css))
  }

  public remove(id: string): void {
    this.gates.remove(id)

    this.changeSheet(() => this.sheet.remove(id))
  }

  public createEffect(component: Component): IStyleEffect {
    return new WebStyleEffect(this.document, this.rootsOf(component), this.scheduler, this.pulses, this.classes)
  }

  private changeSheet(change: () => void): void {
    this.sheetChanges.push(change)
    this.scheduler.scheduleCommit(this.applySheetChanges)
  }

  private readonly applySheetChanges = (): void => {
    for (const change of this.sheetChanges.splice(0)) {
      change()
    }

    this.sheet.flush()
  }
}
