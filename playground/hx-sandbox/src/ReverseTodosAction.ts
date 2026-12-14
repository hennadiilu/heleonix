import { Action } from "@heleonix/hx-core"
import type { Todo } from "./Todo"

interface ReverseTodosParams {
  /** The todos, reversed in place. */
  todos: Todo[]
}

/** Reverses the todos, so each one moves with what was typed into it. */
export class ReverseTodosAction extends Action<ReverseTodosParams> {
  public static readonly hxName = "ReverseTodos"

  public execute(params: ReverseTodosParams): void {
    params.todos?.reverse()
  }
}
