import { Action } from "@heleonix/hx-core"
import type { Todo } from "./Todo"

interface RemoveTodoParams {
  /** The todo to remove (input). */
  readonly id: string
  /** The todos, losing that one. */
  todos: Todo[]
}

/** Removes a todo by its id. */
export class RemoveTodoAction extends Action<RemoveTodoParams> {
  public static readonly hxName = "RemoveTodo"

  public execute(params: RemoveTodoParams): void {
    const index = (params.todos ?? []).findIndex((todo) => todo.id === params.id)

    if (index >= 0) {
      params.todos.splice(index, 1)
    }
  }
}
