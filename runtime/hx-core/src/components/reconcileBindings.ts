import type { IComponentProperty } from "@heleonix/hx-language"
import type { MaybePromise } from "../common/MaybePromise"
import { isThenable } from "../common/isThenable"

function hasBindingChanged(oldProp: IComponentProperty, newProp: IComponentProperty): boolean {
  return (
    oldProp.type !== newProp.type ||
    oldProp.value !== newProp.value ||
    (oldProp.converters ?? []).join("|") !== (newProp.converters ?? []).join("|")
  )
}

// One property after another, each waited for only when it is not done at once.
function reconcileFrom(
  properties: readonly IComponentProperty[],
  start: number,
  reconcile: (property: IComponentProperty) => MaybePromise<void>,
): MaybePromise<void> {
  for (let i = start; i < properties.length; i++) {
    const work = reconcile(properties[i])

    if (isThenable(work)) {
      return work.then(() => reconcileFrom(properties, i + 1, reconcile))
    }
  }
}

// A changed binding is bound over the old one, which the binder replaces in
// place: the target keeps its value until the new one is written, and no other
// scope's binding of it takes over in between. The same properties are each
// refreshed.
export function reconcileBindings(
  oldProps: readonly IComponentProperty[] | undefined,
  newProps: readonly IComponentProperty[] | undefined,
  apply: (property: IComponentProperty) => MaybePromise<void>,
  remove: (property: IComponentProperty) => void,
  refresh: (property: IComponentProperty) => MaybePromise<void>,
): MaybePromise<void> {
  if (oldProps === newProps) {
    return newProps ? reconcileFrom(newProps, 0, refresh) : undefined
  }

  const oldMap = new Map<string, IComponentProperty>()

  for (const property of oldProps ?? []) {
    oldMap.set(property.name, property)
  }

  const newMap = new Map<string, IComponentProperty>()

  for (const property of newProps ?? []) {
    newMap.set(property.name, property)
  }

  for (const [name, oldProp] of oldMap) {
    if (!newMap.has(name)) {
      remove(oldProp)
    }
  }

  return reconcileFrom([...newMap.values()], 0, (newProp) => {
    const oldProp = oldMap.get(newProp.name)

    return !oldProp || hasBindingChanged(oldProp, newProp) ? apply(newProp) : refresh(newProp)
  })
}
