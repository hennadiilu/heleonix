import { Component } from "./Component"
import type { ComponentData } from "./ComponentData"
import type { ComponentParts } from "./ComponentParts"

export abstract class CustomComponent<
  TProps extends ComponentData<TProps> = object,
  TEvents extends ComponentData<TEvents> = object,
  TParts extends ComponentParts<TParts> | undefined = undefined,
> extends Component<TProps, TEvents, TParts> {}
