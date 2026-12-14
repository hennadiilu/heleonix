import { Converter } from "@heleonix/hx-core"

/** Adds one to a number, counting from zero when there is none yet. */
export class IncrementConverter extends Converter<number | undefined, number> {
  public static readonly hxName = "Increment"

  public format(value: number | undefined): Promise<number> {
    return Promise.resolve((value ?? 0) + 1)
  }

  public parse(value: number): Promise<number> {
    return Promise.resolve(value - 1)
  }
}
