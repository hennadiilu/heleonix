import type { FQComponentName, FQPropertyName, IBindingExpression } from "@heleonix/hx-language"
import type { MaybePromise } from "../common/MaybePromise"

export interface IBinder {
  bind(targetFQ: FQPropertyName, binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<void>

  unbind(targetFQ: FQPropertyName, scopeFQ: FQComponentName): void

  rebind(targetFQ: FQPropertyName, binding: IBindingExpression, scopeFQ: FQComponentName): MaybePromise<void>
}
