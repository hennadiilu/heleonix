import type { IScheduler, IStyleEffect, IStyleVariable } from "@heleonix/hx-core"
import type { IWebDocument } from "../IWebDocument"
import { formatCssVariableProperty } from "./formatCssVariableProperty"
import { formatCssVariableValue } from "./formatCssVariableValue"

export class WebStyleEffect<TNode> implements IStyleEffect {
  private readonly document: IWebDocument<TNode>

  private readonly roots: readonly TNode[]

  private readonly scheduler: IScheduler

  public constructor(document: IWebDocument<TNode>, roots: readonly TNode[], scheduler: IScheduler) {
    this.document = document
    this.roots = roots
    this.scheduler = scheduler
  }

  public setAttribute(name: string, value: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.setAttribute(root, name, value)
      }
    })
  }

  public removeAttribute(name: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.removeAttribute(root, name)
      }
    })
  }

  public setVariable(variable: IStyleVariable, value: string): void {
    const property = formatCssVariableProperty(variable.id)
    const css = formatCssVariableValue(variable, value)

    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        if (css === undefined) {
          this.document.removeStyleProperty(root, property)
        } else {
          this.document.setStyleProperty(root, property, css)
        }
      }
    })
  }

  public removeVariable(variable: IStyleVariable): void {
    const property = formatCssVariableProperty(variable.id)

    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.removeStyleProperty(root, property)
      }
    })
  }

  public addClass(id: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.addClass(root, id)
      }
    })
  }

  public removeClass(id: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.removeClass(root, id)
      }
    })
  }

  public setProperty(name: string, value: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.setStyleProperty(root, name, value)
      }
    })
  }

  public removeProperty(name: string): void {
    this.scheduler.scheduleCommit(() => {
      for (const root of this.roots) {
        this.document.removeStyleProperty(root, name)
      }
    })
  }
}
