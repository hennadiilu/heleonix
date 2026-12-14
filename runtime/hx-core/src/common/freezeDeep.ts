import { isPlainContainer } from "./isPlainContainer"

/** Freezes a plain container and every plain container inside it; anything else is left as it is. */
export function freezeDeep(value: unknown): void {
  if (!isPlainContainer(value) || Object.isFrozen(value)) {
    return
  }

  Object.freeze(value)

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      freezeDeep(value[index])
    }
  } else {
    for (const key of Object.keys(value)) {
      freezeDeep(value[key])
    }
  }
}
