import type { DataObject } from "../common/DataObject"
import type { DeepReadonly } from "../common/DeepReadonly"
import type { MaybePromise } from "../common/MaybePromise"
import type { IActionContext } from "./IActionContext"
import { ActionParameters } from "./ActionParameters"

/**
 * What a template does beyond writing a value - a request, a save, a sign-in - run by `<Execute>`, which waits for it.
 * `execute` reads and writes its parameters as plain properties: a `readonly` one is an input, a mutable one is
 * written back to the state path its Execute binds it to - into a nested object or an array as well. It reads its own
 * writes at once, and what it writes up to its next `await`, or its end, reaches state as one write. One instance
 * serves every Execute naming it until the application stops, so a run keeps what it needs in locals and parameters,
 * never in fields.
 * @example
 * export class SubmitAction extends Action<{ readonly id: number; saving: boolean; savedId: number }> {
 *   public async execute(params: { readonly id: number; saving: boolean; savedId: number }): Promise<void> {
 *     params.saving = true
 *     params.savedId = await this.context.services.get(Api).save(params.id)
 *     params.saving = false
 *   }
 * }
 */
export abstract class Action<TParams extends DataObject<TParams> = object> {
  public constructor(protected readonly context: IActionContext) {}

  /**
   * The data an object or array read from `params` holds, as plain JavaScript, to read in bulk - search, sort, sum,
   * hand to a library - at the speed of plain code rather than through a view per item. It is what state holds now,
   * the run's own writes included, never a copy, so it is read-only: a development build freezes it, and a change
   * reaches state only by assigning a new value to a parameter. It does not follow later writes: read it again
   * after an `await`. Anything that is not a view of `params` is returned as it is.
   * @example
   * const rows = this.getRaw(params.rows).filter((row) => row.label.includes(params.query))
   */
  protected getRaw<T>(value: T): DeepReadonly<T> {
    return ActionParameters.getRaw(value) as DeepReadonly<T>
  }

  /** Runs the action with the parameters of one Execute. */
  public abstract execute(params: TParams): MaybePromise<void>
}
