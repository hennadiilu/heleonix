import type { IStyleDeclarations } from "./IStyleDeclarations"

export function findStyleDeclaration(declarations: Readonly<IStyleDeclarations>, property: string): string | undefined {
  for (let i = 0; i < declarations.length; i += 2) {
    if (declarations[i] === property) {
      return declarations[i + 1]
    }
  }

  return undefined
}
