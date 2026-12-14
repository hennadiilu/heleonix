import { mapStyleValueSources } from "@heleonix/hx-language"

describe("mapStyleValueSources", () => {
  it("then replaces every source, telling one inside a quoted string from one outside it", () => {
    const seen: [string, boolean][] = []
    const mapped = mapStyleValueSources("{size}px solid {$Colors.border} 'Hi, {@Labels.name}!'", (source, text) => {
      seen.push([source, text])

      return source.toUpperCase()
    })

    expect(mapped).toBe("{SIZE}px solid {$COLORS.BORDER} 'Hi, {@LABELS.NAME}!'")
    expect(seen).toEqual([
      ["size", false],
      ["$Colors.border", false],
      ["@Labels.name", true],
    ])
  })

  it("then keeps escapes, empty braces and a value without sources as written", () => {
    const map = (source: string): string => `[${source}]`

    expect(mapStyleValueSources('"a \\" {x}" {} b', map)).toBe('"a \\" {[x]}" {} b')
    expect(mapStyleValueSources("1px solid red", map)).toBe("1px solid red")
    expect(mapStyleValueSources("'unclosed", map)).toBe("'unclosed")
  })
})
