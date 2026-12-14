import { Action } from "@heleonix/hx-core"
import type { Todo } from "./Todo"

interface AddTodoParams {
  /** The title of the new todo (input). */
  readonly title: string
  /** The todos, receiving the new one at the end. */
  todos: Todo[]
  /** The draft the title was typed into, cleared once the todo is added. */
  draft: string
}

/** Adds a todo, keyed by a number one past the largest so far. */
export class AddTodoAction extends Action<AddTodoParams> {
  public static readonly hxName = "AddTodo"

  public execute(params: AddTodoParams): void {
    const title = (params.title ?? "").trim()

    if (!title) {
      return
    }

    params.todos ??= []

    const next = Math.max(0, ...params.todos.map((todo) => Number(todo.id.slice(1)))) + 1

    params.todos.push({ id: `t${next}`, title })
    params.draft = ""
  }
}
