import type { IApplicationBootstrap } from "../IApplicationBootstrap"
import type { ApplicationRuntime } from "../platform/ApplicationRuntime"
import type { ComponentConstructor } from "../components/ComponentConstructor"
import { DeclarativeComponent } from "../components/DeclarativeComponent"
import { Content } from "../components/Content"
import { Children } from "../components/Children"
import { If } from "../components/If"
import { indexByHxName } from "./indexByHxName"

export function composeComponentConstructors(
  bootstrap: IApplicationBootstrap,
  deps: { runtime: ApplicationRuntime },
): Map<string, ComponentConstructor> {
  return indexByHxName<ComponentConstructor>(
    [DeclarativeComponent, Content, Children, If],
    deps.runtime.componentConstructors,
    bootstrap.components ?? [],
  )
}
