import { CLOSE } from "./CLOSE"
import { OPEN } from "./OPEN"

const QUOTES = "'\""

const OPENERS = `([${OPEN}`

const CLOSERS = `)]${CLOSE}`

// Where `target` first occurs at or after `from` outside quotes and brackets,
// or -1; a scan resumed after an earlier match starts at the top level again.
export function findOnTopLevel(input: string, target: string, from = 0): number {
  let depth = 0
  let quote = ""

  for (let i = from; i < input.length; i++) {
    const ch = input.charAt(i)

    if (quote) {
      if (ch === quote) {
        quote = ""
      }
    } else if (QUOTES.includes(ch)) {
      quote = ch
    } else if (OPENERS.includes(ch)) {
      depth++
    } else if (CLOSERS.includes(ch)) {
      depth = Math.max(0, depth - 1)
    } else if (depth === 0 && input.startsWith(target, i)) {
      return i
    }
  }

  return -1
}
