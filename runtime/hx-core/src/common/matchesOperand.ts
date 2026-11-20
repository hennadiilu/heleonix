// A boolean operand compares the subject's truthiness rather than its identity,
// so any subject can be tested for presence: `is: {true}` is the bare condition
// and `is: {false}` / `isNot: {true}` its negation. Strict equality against a
// boolean would be dead for every non-boolean subject, so nothing is lost.
export function matchesOperand(subject: unknown, operand: unknown): boolean {
  return typeof operand === "boolean" ? Boolean(subject) === operand : subject === operand
}
