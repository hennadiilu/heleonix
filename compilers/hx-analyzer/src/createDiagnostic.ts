import type { IDiagnostic } from "./IDiagnostic"

export function createDiagnostic(
  template: { code: string; severity: IDiagnostic["severity"]; message: string },
  file: string,
  subject: string | undefined,
  ...args: string[]
): IDiagnostic {
  let message = template.message

  args.forEach((arg, index) => {
    message = message.replaceAll(`{${index}}`, arg)
  })

  const result: IDiagnostic = { code: template.code, severity: template.severity, message, file }

  if (subject) {
    result.subject = subject
  }

  return result
}
