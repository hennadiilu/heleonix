import type { FQPropertyName } from "@heleonix/hx-language"
import type { InterestNode } from "./InterestNode"

// Where a component reaches a path of state: its node, held while given
// interest, or - in a state that is not the application's own - the path itself.
export type StateHandle = InterestNode | FQPropertyName
