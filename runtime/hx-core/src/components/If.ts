import { Component } from "./Component"
import type { IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import type { PlatformComponent } from "./PlatformComponent"
import type { StateChangedHandler } from "../state/StateChangedHandler"
import type { MaybePromise } from "../common/MaybePromise"
import { thenMaybe } from "../common/thenMaybe"
import { isThenable } from "../common/isThenable"
import { matchesOperand } from "../common/matchesOperand"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"
import { reconcileBindings } from "./reconcileBindings"
import { StateAccess } from "../state/StateAccess"
import type { NoParts } from "./NoParts"

const VALUE_PROPERTY = "value"

const IS_PROPERTY = "is"

const IS_NOT_PROPERTY = "isNot"

const CONDITION_PROPERTIES: ReadonlySet<string> = new Set([VALUE_PROPERTY, IS_PROPERTY, IS_NOT_PROPERTY])

function collectConditionProperties(properties: IComponentProperty[] | undefined): IComponentProperty[] | undefined {
  return properties?.filter((property) => CONDITION_PROPERTIES.has(property.name))
}

function hasProperty(properties: IComponentProperty[] | undefined, name: string): boolean {
  return properties?.some((property) => property.name === name) ?? false
}

/**
 * Renders its children while a condition holds: the `value` subject alone tests its truthiness, `is` / `isNot`
 * compare it against an operand - the condition vocabulary of `@hx-if` in styles. It adds no element and no name
 * level of its own, so its children are addressed and styled as if they stood in its place.
 */
export class If extends Component<
  {
    /** The condition subject: any binding source - `{isSaving}`, `{sub:isInvalid}`, `{@Dict.key}`, `{#Config.path}`. */
    value: unknown

    /** Renders while the subject equals this operand; a boolean operand tests truthiness (`{false}` negates). */
    is?: string | number | boolean

    /** Renders while the subject differs from this operand; a boolean operand tests truthiness (bare `isNot` negates). */
    isNot?: string | number | boolean
  },
  object,
  NoParts
> {
  public static readonly hxName = "If"

  private isActive = false

  // The build, each flip and each update, one after another: a flip the
  // initial binding writes trigger, or one arriving while children still
  // build, waits for them instead of racing them.
  private rendering: Promise<void> | undefined = undefined

  // A flip heard while the build runs waits for it, and finds nothing to flip
  // when the build failed.
  private isBuilt = false

  public override build(
    fqName: string,
    definition: IComponentDefinition,
    usage: IComponentUsage,
    parent: Component | undefined,
    scopedParent: Component | undefined,
    platformParent: PlatformComponent | undefined,
  ): MaybePromise<void> {
    return thenMaybe(super.build(fqName, definition, usage, parent, scopedParent, platformParent), () =>
      this.enqueue(() =>
        thenMaybe(this.applyBindings(collectConditionProperties(usage.properties)), () => {
          this.isActive = this.evaluateCondition()

          const attached = this.isActive
            ? this.attachChildren(usage.children, parent, scopedParent, platformParent)
            : undefined

          return thenMaybe(attached, () => {
            this.isBuilt = true
          })
        }),
      ),
    )
  }

  public override update(newDefinition: IComponentDefinition, newUsage: IComponentUsage): MaybePromise<void> {
    return this.enqueue(() => {
      if (this.isDestroyed) {
        return
      }

      const oldProperties = this.usage.properties

      return thenMaybe(super.update(newDefinition, newUsage), () => {
        const bound = reconcileBindings(
          collectConditionProperties(oldProperties),
          collectConditionProperties(newUsage.properties),
          (property) => this.applyBinding(property),
          (property) => this.removeBinding(property),
          (property) => this.refreshBinding(property),
        )

        return thenMaybe(bound, () => {
          this.isActive = this.evaluateCondition()

          return this.reconcileChildren(
            this.isActive ? newUsage.children : undefined,
            this.parent,
            this.scopedParent,
            this.platformParent,
          )
        })
      })
    })
  }

  public override destroy(): void {
    for (const property of collectConditionProperties(this.usage.properties) ?? []) {
      this.removeBinding(property)
    }

    super.destroy()
  }

  // Runs at once while nothing renders; otherwise after what renders, done or failed.
  private enqueue(work: () => MaybePromise<void>): MaybePromise<void> {
    if (this.rendering !== undefined) {
      return this.track(this.rendering.catch(() => undefined).then(work))
    }

    const done = work()

    return isThenable(done) ? this.track(Promise.resolve(done)) : done
  }

  private track(rendering: Promise<void>): Promise<void> {
    const settle = (): void => {
      if (this.rendering === rendering) {
        this.rendering = undefined
      }
    }

    this.rendering = rendering
    rendering.then(settle, settle)

    return rendering
  }

  // Presence is lexical, as in `@hx-if`: `is={unset}` compares against
  // `undefined` rather than falling back to the bare truthiness test.
  private evaluateCondition(): boolean {
    const properties = this.usage.properties
    const subject = this.readValue(VALUE_PROPERTY)

    if (hasProperty(properties, IS_PROPERTY)) {
      return matchesOperand(subject, this.readValue(IS_PROPERTY))
    }

    if (hasProperty(properties, IS_NOT_PROPERTY)) {
      return !matchesOperand(subject, this.readValue(IS_NOT_PROPERTY))
    }

    return matchesOperand(subject, true)
  }

  private readValue(propertyName: string): unknown {
    return StateAccess.read(this.context.state, this, propertyName)
  }

  private applyBindings(properties: IComponentProperty[] | undefined): MaybePromise<void> {
    let chain: MaybePromise<void> = undefined

    for (const property of properties ?? []) {
      chain = thenMaybe(chain, () => this.applyBinding(property))
    }

    return chain
  }

  private applyBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    const targetFQPropertyName = this.context.components.getTargetFQPropertyName(this, property.name)

    this.context.state.changed.on(targetFQPropertyName, this.handleStateChanged)

    return this.context.binder.bind(targetFQPropertyName, property, this.scopedParent?.fqName ?? "")
  }

  private removeBinding(property: IComponentProperty): void {
    const targetFQPropertyName = this.context.components.getTargetFQPropertyName(this, property.name)

    this.context.state.changed.off(targetFQPropertyName, this.handleStateChanged)

    this.context.binder.unbind(targetFQPropertyName, this.scopedParent?.fqName ?? "")
  }

  private refreshBinding(property: IComponentProperty): MaybePromise<void> {
    if (this.isDestroyed) {
      return
    }

    return this.context.binder.rebind(
      this.context.components.getTargetFQPropertyName(this, property.name),
      property,
      this.scopedParent?.fqName ?? "",
    )
  }

  private readonly handleStateChanged: StateChangedHandler = () => {
    this.context.scheduler.scheduleCompute(this.renderJob)
  }

  private readonly renderJob = (): MaybePromise<void> => this.enqueue(() => this.flip())

  private async flip(): Promise<void> {
    if (this.isDestroyed || !this.isBuilt) {
      return
    }

    const isActive = this.evaluateCondition()

    if (isActive === this.isActive) {
      return
    }

    this.isActive = isActive

    try {
      await this.reconcileChildren(
        isActive ? this.usage.children : undefined,
        this.parent,
        this.scopedParent,
        this.platformParent,
      )

      // Destroyed by its owner while the children built: they were attached
      // after it let go of its own, so no one else will release them.
      if (this.isDestroyed) {
        for (const child of this.children) {
          this.context.components.destroy(child)
        }

        return
      }

      await this.context.components.restyle(this)
    } catch (e) {
      // A stop while the children build abandons the flip.
      if (!(e instanceof HeleonixError) || e.code !== Errors.staleComponent.code) {
        throw e
      }
    }
  }
}
