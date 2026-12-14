import { parseConverterCall, type IConverterCall } from "@heleonix/hx-language"

/** A converter segment as the runtime reads it, or the reason the runtime would refuse it. */
export function readConverterCall(segment: string): IConverterCall | { readonly error: string } {
  try {
    return parseConverterCall(segment)
  } catch (error) {
    return { error: (error as Error).message }
  }
}
