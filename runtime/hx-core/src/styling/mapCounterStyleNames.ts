import type { IStyleDeclarations } from "@heleonix/hx-language"

const QUOTED = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?/g

const WORD = /[^\s,]+/g

const COUNTER_FUNCTION = /(?<![\w-])(counters?)\(([^()]*)\)/g

// A counter style is named by a whole word of a property that takes one, and by
// the style argument of `counter()` / `counters()` in any value; quoted text
// never names one, and a name `ids` lacks is left as written.
export function mapCounterStyleNames(
  declarations: Readonly<IStyleDeclarations>,
  properties: ReadonlySet<string>,
  ids: ReadonlyMap<string, string>,
): IStyleDeclarations {
  if (ids.size === 0) {
    return [...declarations]
  }

  const mapped: IStyleDeclarations = new Array<string>(declarations.length)

  for (let i = 0; i < declarations.length; i += 2) {
    mapped[i] = declarations[i]
    mapped[i + 1] = mapValue(declarations[i + 1], properties.has(declarations[i]), ids)
  }

  return mapped
}

function mapValue(value: string, named: boolean, ids: ReadonlyMap<string, string>): string {
  const masked = value.replace(QUOTED, (quoted) => " ".repeat(quoted.length))
  const names = new Map<number, string>()

  if (named) {
    for (const match of masked.matchAll(WORD)) {
      names.set(match.index, match[0])
    }
  }

  for (const match of masked.matchAll(COUNTER_FUNCTION)) {
    const args = match[2].split(",")
    const index = match[1] === "counter" ? 1 : 2

    if (args.length > index) {
      const name = args[index].trim()
      const start = match.index + match[1].length + 1 + args.slice(0, index).join(",").length + 1

      names.set(start + args[index].indexOf(name), name)
    }
  }

  let mapped = value

  for (const [start, name] of [...names].sort(([a], [b]) => b - a)) {
    const id = ids.get(name)

    if (id) {
      mapped = `${mapped.slice(0, start)}${id}${mapped.slice(start + name.length)}`
    }
  }

  return mapped
}
