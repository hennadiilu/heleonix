import { findOnTopLevel } from "../interpolation/findOnTopLevel"
import { splitOnTopLevel } from "../interpolation/splitOnTopLevel"
import type { IQualifierUsage } from "./IQualifierUsage"

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

const ARG_BOUNDARY = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*:/

// `Name` or `Name(arg: value, ...)`. A comma separates arguments only before
// the next `name:`, so a value keeps its own commas (a media query list); an
// argument without a name is the positional one (`NthChild(2n+1)`).
export function parseQualifierUsage(text: string): IQualifierUsage {
  const trimmed = text.trim()
  const open = trimmed.indexOf("(")

  if (open < 0) {
    return { name: trimmed, args: {} }
  }

  const usage: IQualifierUsage = { name: trimmed.slice(0, open).trim(), args: {} }

  for (const raw of splitArguments(trimmed.slice(open + 1, trimmed.lastIndexOf(")")))) {
    const arg = raw.trim()
    const colon = findOnTopLevel(arg, ":")
    const name = colon > 0 ? arg.slice(0, colon).trim() : ""

    if (IDENTIFIER.test(name)) {
      usage.args[name] = arg.slice(colon + 1).trim()
    } else if (arg !== "") {
      usage.positional = arg
    }
  }

  return usage
}

function splitArguments(inner: string): string[] {
  const args: string[] = []

  for (const piece of splitOnTopLevel(inner, ",")) {
    if (args.length > 0 && !ARG_BOUNDARY.test(piece)) {
      args[args.length - 1] += `,${piece}`
    } else {
      args.push(piece)
    }
  }

  return args
}
