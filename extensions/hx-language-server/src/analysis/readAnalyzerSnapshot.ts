import type { Analyzer } from "@heleonix/hx-analyzer"
import type { IAnalyzerSnapshot } from "./IAnalyzerSnapshot"

/** What an analyzer's most recent analysis gives an editor. */
export function readAnalyzerSnapshot(analyzer: Analyzer): IAnalyzerSnapshot {
  return {
    converters: analyzer.getConverters(),
    actions: analyzer.getActions(),
    components: analyzer.getComponents(),
    themeTokens: analyzer.getThemeTokens(),
    qualifiers: analyzer.getQualifiers(),
    controlNames: analyzer.getControlNames(),
    controls: analyzer.getControls(),
    tags: analyzer.getTags(),
    scopes: analyzer.getStateScopes(),
    typeStatePath: (key, statePath) => analyzer.typeStatePath(key, statePath),
  }
}
