import type { IApplicationBootstrap } from "../IApplicationBootstrap"
import type { ApplicationRuntime } from "../platform/ApplicationRuntime"
import type { ComponentConstructor } from "../components/ComponentConstructor"
import { DeclarativeComponent } from "../components/DeclarativeComponent"
import { Content } from "../components/Content"
import { Children } from "../components/Children"
import { If } from "../components/If"
import { Raise } from "../components/Raise"
import { OnRaising } from "../components/OnRaising"
import { Update } from "../components/Update"
import { OnUpdating } from "../components/OnUpdating"
import { Execute } from "../components/Execute"
import { List } from "../components/List"
import { Item } from "../components/Item"
import { indexByHxName } from "./indexByHxName"

export function composeComponentConstructors(
  bootstrap: IApplicationBootstrap,
  deps: { runtime: ApplicationRuntime },
): Map<string, ComponentConstructor> {
  return indexByHxName<ComponentConstructor>(
    [DeclarativeComponent, Content, Children, If, Raise, OnRaising, Update, OnUpdating, Execute, List, Item],
    deps.runtime.componentConstructors,
    bootstrap.components ?? [],
  )
}
