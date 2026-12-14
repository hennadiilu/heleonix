// Generates hx.meta.json - the contracts of the framework's builtin components
// and style qualifiers, read from their TypeScript classes - so a consuming
// package's build and editor check and complete the builtins as they do any
// package's components and qualifiers.
// The generated artifact ships; regenerate by rebuilding - the committed
// output makes contract changes reviewable diffs.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import prettier from "prettier"
import { BUILTIN_TAGS } from "@heleonix/hx-language"
import { PackageAnalysis, createPackageTypeHosts } from "@heleonix/hx-plugin-core"

const context = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const analysis = new PackageAnalysis(context, createPackageTypeHosts(context, {}), [])

await analysis.analyze([])

const { meta, failures } = analysis.buildManifest()

if (failures.length > 0) {
  throw new Error(failures.map((failure) => `${failure.file}: ${failure.message}`).join("\n"))
}

// A builtin with no contract stays unchecked, as an undeclared programmatic
// component does.
const components = (meta.components ?? []).filter(
  (component) => BUILTIN_TAGS.has(component.name) && (component.props || component.events || component.open),
)
const qualifiers = meta.qualifiers ?? []
const out = path.join(context, "hx.meta.json")
const json = JSON.stringify({ schemaVersion: meta.schemaVersion, package: meta.package, components, qualifiers })
const options = (await prettier.resolveConfig(out)) ?? {}

fs.writeFileSync(out, await prettier.format(json, { ...options, filepath: out }))
console.log(`Generated ${out}: ${[...components, ...qualifiers].map((entry) => entry.name).join(", ")}.`)
