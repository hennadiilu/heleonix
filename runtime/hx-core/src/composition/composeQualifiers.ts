import type { IApplicationBootstrap } from "../IApplicationBootstrap"
import type { StyleQualifier } from "../styling/qualifiers/StyleQualifier"
import { QualifierProvider } from "../styling/qualifiers/QualifierProvider"
import { PseudoQualifier } from "../styling/qualifiers/PseudoQualifier"
import { MediaQualifier } from "../styling/qualifiers/MediaQualifier"
import { IfQualifier } from "../styling/qualifiers/IfQualifier"
import { indexByHxName } from "./indexByHxName"

export function composeQualifiers(bootstrap: IApplicationBootstrap): QualifierProvider {
  const byName = new Map<string, StyleQualifier>([
    [MediaQualifier.hxName, new MediaQualifier()],
    [IfQualifier.hxName, new IfQualifier()],
  ])

  for (const [name, Qualifier] of indexByHxName(bootstrap.qualifiers ?? [])) {
    byName.set(name, new Qualifier())
  }

  return new QualifierProvider(byName, new PseudoQualifier())
}
