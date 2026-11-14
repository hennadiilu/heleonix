import type { PlatformComponent } from "../components/PlatformComponent"
import type { IComponentContext } from "../components/IComponentContext"

export interface IComponentDriver {
  createRootHost(selector: string, context: IComponentContext): PlatformComponent | undefined
}
