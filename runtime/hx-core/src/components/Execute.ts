import { Statement } from "./Statement"
import type { ActionName, FQPropertyName } from "@heleonix/hx-language"
import {
  ACTION_ATTRIBUTE,
  COMPONENT_PROPERTY_SEPARATOR,
  IDENTIFIER_PATTERN,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
} from "@heleonix/hx-language"
import { ActionParameters } from "../actions/ActionParameters"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

const ACTION_NAME = new RegExp(`^${IDENTIFIER_PATTERN}$`)

function isParameter(name: string): boolean {
  return (
    name !== ACTION_ATTRIBUTE &&
    !name.includes(PROPERTY_NAME_SEGMENT_SEPARATOR) &&
    !name.includes(COMPONENT_PROPERTY_SEPARATOR)
  )
}

/**
 * Executes an action once, when it is built, and waits for it, so the statements after it see what it wrote. `action`
 * names the action; every other property is one of its parameters, `params.<property>` in its `execute`. An action
 * writing a parameter writes state through the property's binding like any write: `savedId={savedId}` receives what
 * it assigns to `params.savedId`, a nested field or an array item as well, while it still runs - what it writes up to
 * its next `await`, or its end, written as one. Only a parameter bound to a state path is written back. It renders
 * nothing.
 * @example <Execute action="Submit" id={rowId} saving={saving} savedId={savedId} />
 */
export class Execute extends Statement<{
  /** A parameter of the action, named by the property: `id={rowId}` is `params.id` in the action. */
  [parameter: string]: unknown

  /** The executed action, by its registry name: `Submit` for `SubmitAction`. */
  action: ActionName
}> {
  public static readonly hxName = "Execute"

  private parameters: ActionParameters | undefined

  public override destroy(): void {
    this.parameters?.close()

    super.destroy()
  }

  protected async act(): Promise<void> {
    const name = this.readProperty(ACTION_ATTRIBUTE)

    if (typeof name !== "string" || !ACTION_NAME.test(name)) {
      throw new HeleonixError(Errors.invalidActionName, this.fqName, String(name))
    }

    const action = this.context.actions.get(name)
    const targets = new Map<string, FQPropertyName>()
    const writable = new Set<string>()

    for (const property of this.usage.properties ?? []) {
      if (!isParameter(property.name)) {
        continue
      }

      targets.set(property.name, this.context.components.getTargetFQPropertyName(this, property.name))

      if (property.type === "state" && property.value) {
        writable.add(property.name)
      }
    }

    const parameters = new ActionParameters(
      this.context.state,
      name,
      targets,
      writable,
      () => !this.isDestroyed && this.context.components.isCurrent(this),
    )

    this.parameters = parameters

    try {
      const running = action.execute(parameters.values)

      parameters.flush()

      await running
    } finally {
      parameters.close()
    }
  }
}
