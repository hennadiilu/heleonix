import type { InterestNode } from "./InterestNode"

// Watches nodes it holds, told which one changed rather than its path, which is
// then never formatted.
export interface NodeWatcher {
  applyNodeChange(node: InterestNode | string, newValue: unknown, oldValue: unknown): void
}
