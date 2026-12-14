import { splitOnTopLevel } from "../interpolation/splitOnTopLevel"
import type { IQualifierUsage } from "./IQualifierUsage"
import { RULE_KEY_SEPARATOR } from "./RULE_KEY_SEPARATOR"
import { parseQualifierUsage } from "./parseQualifierUsage"

export function parseRuleKey(key: string): IQualifierUsage[] {
  const trimmed = key.trim()

  return trimmed === "" ? [] : splitOnTopLevel(trimmed, RULE_KEY_SEPARATOR).map(parseQualifierUsage)
}
