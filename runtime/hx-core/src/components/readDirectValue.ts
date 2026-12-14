import type { UsagePlan } from "./UsagePlan"

// A parsed object or array is the usage's, so each read is given its own copy.
export function readDirectValue(plan: UsagePlan, index: number): unknown {
  const value = plan.directValues[index]

  return value !== null && typeof value === "object" ? JSON.parse(plan.direct[index].value) : value
}
