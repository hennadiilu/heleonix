import fs from "node:fs"
import type { IDiagnostic } from "@heleonix/hx-analyzer"

/**
 * Where a finding is, as `file:line:column`: where the analyzer places it, else where its subject first appears in
 * its file - the file alone when unknown.
 */
export function locateFinding(finding: Pick<IDiagnostic, "file" | "subject" | "start" | "line" | "character">): string {
  const { file, subject } = finding

  if (finding.line !== undefined) {
    return `${file}:${finding.line + 1}:${(finding.character ?? 0) + 1}`
  }

  if (finding.start === undefined && !subject) {
    return file
  }

  let text: string

  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return file
  }

  const offset = finding.start ?? text.indexOf(subject!)

  if (offset === -1) {
    return file
  }

  const before = text.slice(0, offset)
  const line = before.split("\n").length
  const column = offset - before.lastIndexOf("\n")

  return `${file}:${line}:${column}`
}
