import { createStyleId } from "../styling/createStyleId"

export function createThemeVariableId(path: string): string {
  return createStyleId(`theme ${path}`, path)
}
