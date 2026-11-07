import type { IApplicationBootstrap } from "../IApplicationBootstrap"
import type { IApplicationGraph } from "./IApplicationGraph"
import { StateManager } from "../state/StateManager"
import { DimensionManager } from "../dimensions/DimensionManager"
import { DefinitionLoader } from "../definitions/DefinitionLoader"
import { ClearableCollection } from "./ClearableCollection"
import { composeBindings } from "./composeBindings"
import { composeServices } from "./composeServices"
import { composeActions } from "./composeActions"
import { composeTheming } from "./composeTheming"
import { composeStyling } from "./composeStyling"
import { composeComponents } from "./composeComponents"

export function composeApplication(name: string, bootstrap: IApplicationBootstrap): IApplicationGraph {
  const clearables = new ClearableCollection()

  const state = clearables.add(new StateManager())

  const dimensions = new DimensionManager(bootstrap.dimensions ?? [])

  const runtime = new bootstrap.runtime()

  const { binder, configs, dictionaries, evaluator } = composeBindings(bootstrap, { dimensions, state, clearables })

  const services = composeServices(bootstrap, { clearables })

  const actions = composeActions(bootstrap, { configs, dictionaries, services, dimensions, clearables })

  const isHeadless = bootstrap.componentDefinition === undefined

  const themes = isHeadless ? undefined : composeTheming(bootstrap, { name, dimensions, runtime, clearables })

  const styles = isHeadless
    ? undefined
    : composeStyling(bootstrap, { dimensions, state, evaluator, runtime, themes, clearables })

  const { components, componentContext } = composeComponents(bootstrap, {
    runtime,
    dimensions,
    state,
    binder,
    evaluator,
    configs,
    dictionaries,
    actions,
    styles,
    clearables,
  })

  const ordered = clearables.getOrdered()

  return {
    runtime,
    scheduler: runtime.scheduler,
    dimensions,
    state,
    configs,
    dictionaries,
    actions,
    services,
    components,
    componentContext,
    themes,
    styles,
    isHeadless,
    clearables: ordered,
    // Every definition loader is clearable, so the clearables already list them all.
    loaders: ordered.filter((clearable) => clearable instanceof DefinitionLoader),
  }
}
