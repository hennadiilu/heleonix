import type { IWebDocument } from "../IWebDocument"
import type { WebScheduler } from "../WebScheduler"

// The class changes of the next commit by node, the last change of a class
// winning, so a node takes the classes it gains in one write.
export class WebClassChanges<TNode> {
  private changes = new Map<TNode, Map<string, boolean>>()

  private readonly document: IWebDocument<TNode>

  private readonly scheduler: WebScheduler

  public constructor(document: IWebDocument<TNode>, scheduler: WebScheduler) {
    this.document = document
    this.scheduler = scheduler
  }

  public add(nodes: readonly TNode[], name: string): void {
    this.change(nodes, name, true)
  }

  public remove(nodes: readonly TNode[], name: string): void {
    this.change(nodes, name, false)
  }

  private change(nodes: readonly TNode[], name: string, isAdded: boolean): void {
    if (nodes.length === 0) {
      return
    }

    for (const node of nodes) {
      let classes = this.changes.get(node)

      if (!classes) {
        classes = new Map()
        this.changes.set(node, classes)
      }

      classes.set(name, isAdded)
    }

    this.scheduler.scheduleCommit(this.apply)
  }

  private readonly apply = (): void => {
    const changes = this.changes

    this.changes = new Map()

    for (const node of changes.keys()) {
      const classes = changes.get(node)!
      let added: string[] | undefined

      for (const name of classes.keys()) {
        if (classes.get(name)) {
          ;(added ??= []).push(name)
        } else {
          this.document.removeClass(node, name)
        }
      }

      if (added) {
        this.document.addClasses(node, added)
      }
    }
  }
}
