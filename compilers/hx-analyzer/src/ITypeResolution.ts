import type { IDiscoveredClass } from "./IDiscoveredClass"
import type { IDiscoveredComponent } from "./IDiscoveredComponent"
import type { IDiscoveredQualifier } from "./IDiscoveredQualifier"
import type { IResolvedType } from "./IResolvedType"

/** What the projects' classes declare, and each requested type, by request id. */
export interface ITypeResolution {
  classes: IDiscoveredClass[]

  qualifiers: IDiscoveredQualifier[]

  components: IDiscoveredComponent[]

  types: Map<string, IResolvedType>
}
