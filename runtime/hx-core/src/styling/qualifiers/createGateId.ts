import { stringifyQualifierUsage } from "@heleonix/hx-language"
import type { IQualifierUsage } from "@heleonix/hx-language"
import { hashString } from "@heleonix/hx-utils"

// An attribute-safe slug naming the gate a usage puts its rules behind; equal
// usages share one.
export function createGateId(usage: IQualifierUsage): string {
  return hashString(stringifyQualifierUsage(usage))
}
