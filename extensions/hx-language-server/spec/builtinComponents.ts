import fs from "node:fs"
import path from "node:path"
import { Analyzer } from "@heleonix/hx-analyzer"
import type { IComponentInfo } from "@heleonix/hx-analyzer"
import type { IMetaDocument } from "@heleonix/hx-language"

// The framework's builtin contracts, as an editor reads them from the
// hx.meta.json hx-core ships to every consumer.
export async function loadBuiltinComponents(): Promise<IComponentInfo[]> {
  const analyzer = new Analyzer()

  analyzer.addMeta(
    JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "../../runtime/hx-core/hx.meta.json"), "utf8"),
    ) as IMetaDocument,
  )
  await analyzer.analyze()

  return analyzer.getComponents()
}
