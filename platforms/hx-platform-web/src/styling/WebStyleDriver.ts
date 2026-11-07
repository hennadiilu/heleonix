import type { Component, IScheduler, IStyleDriver, IStyleEffect, IStyleRule } from "@heleonix/hx-core"
import type { IStyleDeclarations } from "@heleonix/hx-language"
import { composeKeyframes } from "./composeKeyframes"
import { composeRule } from "./composeRule"
import { WebStyleEffect } from "./WebStyleEffect"
import type { StyleSheetTarget } from "./StyleSheetTarget"

export class WebStyleDriver implements IStyleDriver {
  private readonly sheet: StyleSheetTarget

  private readonly rootsOf: (component: Component) => readonly HTMLElement[]

  private readonly scheduler: IScheduler

  public constructor(
    sheet: StyleSheetTarget,
    rootsOf: (component: Component) => readonly HTMLElement[],
    scheduler: IScheduler,
  ) {
    this.sheet = sheet
    this.rootsOf = rootsOf
    this.scheduler = scheduler
  }

  // Sheet writes go through the commit phase in order with the class changes of
  // the effects, so an element never shows a class whose rule is already gone or
  // not there yet, and a rule released and re-inserted before a flush survives it.
  public insertRule(rule: IStyleRule): void {
    const css = composeRule(rule)

    this.scheduler.scheduleCommit(() => this.sheet.insert(rule.id, css))
  }

  public insertKeyframes(id: string, frames: Readonly<Record<string, IStyleDeclarations>>): void {
    const css = composeKeyframes(id, frames)

    this.scheduler.scheduleCommit(() => this.sheet.insert(id, css))
  }

  public remove(id: string): void {
    this.scheduler.scheduleCommit(() => this.sheet.remove(id))
  }

  public createEffect(component: Component): IStyleEffect {
    return new WebStyleEffect(this.rootsOf(component), this.scheduler)
  }
}
