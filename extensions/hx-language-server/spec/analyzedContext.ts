import fs from "node:fs"
import path from "node:path"
import { Analyzer } from "@heleonix/hx-analyzer"
import { EXT_CONFIG, EXT_DICTIONARY, EXT_STYLE, EXT_TEMPLATE, EXT_THEME } from "@heleonix/hx-language"
import type { IMetaDocument } from "@heleonix/hx-language"
import { readAnalyzerSnapshot } from "../src/analysis/readAnalyzerSnapshot"
import type { ILanguageContext } from "../src/languages/ILanguageContext"
import { DefinitionRegistry } from "../src/sources/DefinitionRegistry"
import { WorkspaceDefinitionSource } from "../src/sources/WorkspaceDefinitionSource"

const EXTS = new Set([EXT_TEMPLATE, EXT_DICTIONARY, EXT_CONFIG, EXT_STYLE, EXT_THEME])

/**
 * A workspace folder as the language server sees it: indexed, and analyzed with the framework's builtin contracts and
 * the given manifests.
 */
export async function createAnalyzedContext(
  root: string,
  metas: readonly IMetaDocument[] = [],
): Promise<ILanguageContext> {
  const registry = new DefinitionRegistry()
  const analyzer = new Analyzer()

  registry.register(new WorkspaceDefinitionSource([root], new Set()))
  await registry.rebuild()

  analyzer.addMeta(
    JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "../../runtime/hx-core/hx.meta.json"), "utf8"),
    ) as IMetaDocument,
  )

  for (const meta of metas) {
    analyzer.addMeta(meta)
  }

  for (const file of fs.readdirSync(root)) {
    const ext = path.extname(file)

    if (EXTS.has(ext)) {
      const filePath = path.join(root, file)

      analyzer.setFile({
        path: filePath,
        ext,
        name: file.split(".")[0],
        dimension: {},
        source: fs.readFileSync(filePath, "utf8"),
      })
    }
  }

  await analyzer.analyze()

  return { index: registry.getIndex(), unusedEntrySeverity: undefined, ...readAnalyzerSnapshot(analyzer) }
}
