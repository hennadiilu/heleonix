import type { IStyleDeclarations } from "./IStyleDeclarations"

// A property written again keeps its place and takes the later value.
export function setStyleDeclaration(declarations: IStyleDeclarations, property: string, value: string): void {
  for (let i = 0; i < declarations.length; i += 2) {
    if (declarations[i] === property) {
      declarations[i + 1] = value

      return
    }
  }

  declarations.push(property, value)
}
