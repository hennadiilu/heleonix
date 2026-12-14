// A property of a static element: its literal value, or - bound - the hole it
// is written through.
export interface IStaticProperty {
  readonly name: string

  readonly value: unknown

  readonly hole: number | undefined
}
