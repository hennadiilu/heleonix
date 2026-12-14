import { Application } from "@heleonix/hx-core"
import { WebClientApplicationRuntime } from "@heleonix/hx-platform-web-client"
import { CompiledComponentDefinitionSource } from "hx-compiled-components"
import { CompiledDictionaryDefinitionSource } from "hx-compiled-dictionaries"
import { CompiledConfigDefinitionSource } from "hx-compiled-configs"
import { CompiledStyleDefinitionSource } from "hx-compiled-styles"
import { CompiledThemeDefinitionSource } from "hx-compiled-themes"
import { TruncateConverter } from "./TruncateConverter"
import { IncrementConverter } from "./IncrementConverter"
import { SignInAction } from "./SignInAction"
import { AddTodoAction } from "./AddTodoAction"
import { RemoveTodoAction } from "./RemoveTodoAction"
import { ReverseTodosAction } from "./ReverseTodosAction"
import { LoadRowsAction } from "./LoadRowsAction"
import { LoadMessagesAction } from "./LoadMessagesAction"
import { SessionService } from "./SessionService"
import dimensions from "../hx.dimensions.json"

export class SandboxApplication extends Application {
  public constructor() {
    super("SandboxApplication", {
      dimensions,
      runtime: WebClientApplicationRuntime,
      componentDefinition: {
        sources: [CompiledComponentDefinitionSource],
      },
      dictionaryDefinition: {
        sources: [CompiledDictionaryDefinitionSource],
      },
      configDefinition: {
        sources: [CompiledConfigDefinitionSource],
      },
      styleDefinition: {
        sources: [CompiledStyleDefinitionSource],
      },
      themeDefinition: {
        sources: [CompiledThemeDefinitionSource],
      },
      converters: [TruncateConverter, IncrementConverter],
      actions: [SignInAction, AddTodoAction, RemoveTodoAction, ReverseTodosAction, LoadRowsAction, LoadMessagesAction],
      services: [SessionService],
    })
  }

  public override async start(): Promise<void> {
    await this.dimensions.update({ env: "dev", customer: "customer1", culture: "en-US" })

    await super.start()
  }
}
