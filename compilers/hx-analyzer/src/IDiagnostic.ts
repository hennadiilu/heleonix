import type { DiagnosticSeverity } from "./DiagnosticSeverity"

export interface IDiagnostic {
  code: string

  severity: DiagnosticSeverity

  message: string

  file: string

  subject?: string

  // Where the subject is in its file's source, as offsets, when the analyzer knows - a template's.
  start?: number

  end?: number

  // Where the subject starts (0-based) in a TypeScript source - a declaration TypeScript points at.
  line?: number

  character?: number
}
