import fs from "node:fs"
import path from "node:path"
import type { IMetaDocument } from "@heleonix/hx-language"

// The framework's builtin contracts, as hx-core ships them to every consumer.
export const BUILTIN_META = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "../../runtime/hx-core/hx.meta.json"), "utf8"),
) as IMetaDocument
