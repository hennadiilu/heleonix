import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import VirtualModulesPlugin from "webpack-virtual-modules"
import type { Compiler, WebpackError } from "webpack"
import { EXT_KIND, KINDS, type Kind } from "@heleonix/hx-language"
import {
  scan,
  parseAssetFileName,
  loadDependencyMetas,
  generateDefinitionSource,
  generateDefinitionSourceDeclaration,
  generateDefinitionDeclarations,
  isIncludedSource,
  isSkipped,
  resolveBuildSettings,
  createConfigReport,
  createPackageTypeHosts,
  CompiledAssets,
  PackageAnalysis,
  type IAssetFile,
  type IHxBuildSettings,
} from "@heleonix/hx-plugin-core"
import { IHxDefinitionSourceOptions } from "./IHxDefinitionSourceOptions"
import { IHxWebpackPluginOptions } from "./IHxWebpackPluginOptions"
import { IHxEmitDefinitionSourcesOptions } from "./IHxEmitDefinitionSourcesOptions"
import { IHxWebpackLoaderOptions } from "./IHxWebpackLoaderOptions"
import { HeleonixWebpackPluginError } from "./errors/HeleonixWebpackPluginError"
import { Errors } from "./errors/Errors"

const PLUGIN_NAME = "HxWebpackPlugin"

const HERE = fileURLToPath(import.meta.url)
const LOADER_PATH = path.join(path.dirname(HERE), `hxWebpackLoader${path.extname(HERE)}`)

// Guards against the same compiler being configured twice (double `apply`), which
// would otherwise duplicate the module rule and resolve aliases.
const appliedCompilers = new WeakSet<Compiler>()

const DEFAULT_DEFINITION_SOURCES: Readonly<Record<Kind, Required<IHxDefinitionSourceOptions>>> = {
  component: { className: "CompiledComponentDefinitionSource", moduleName: "hx-compiled-components" },
  dictionary: { className: "CompiledDictionaryDefinitionSource", moduleName: "hx-compiled-dictionaries" },
  config: { className: "CompiledConfigDefinitionSource", moduleName: "hx-compiled-configs" },
  style: { className: "CompiledStyleDefinitionSource", moduleName: "hx-compiled-styles" },
  theme: { className: "CompiledThemeDefinitionSource", moduleName: "hx-compiled-themes" },
}

// What the library-mode emission reads sources with - rebuilt whenever the
// build's settings change, since dimensions and TypeScript exclusions shape it.
interface ISession {
  readonly compiled: CompiledAssets

  // Validation and the manifest come from one analysis of the package.
  readonly analysis?: PackageAnalysis
}

export class HxWebpackPlugin {
  private readonly options: IHxWebpackPluginOptions
  private readonly kinds: readonly Kind[]
  private readonly sources: Record<Kind, Required<IHxDefinitionSourceOptions>>
  private readonly declarationFile?: string
  private readonly loading: "eager" | "lazy"
  private readonly chunkName?: (file: IAssetFile) => string | undefined
  private readonly emitJson?: boolean | ((file: IAssetFile) => string)
  private readonly emitMeta?: boolean | string
  private readonly validate?: { failOnWarnings?: boolean }
  private readonly emitDefinitionSources?: IHxEmitDefinitionSourcesOptions
  private readonly explicitClassNames: Partial<Record<Kind, string>>

  public constructor(options: IHxWebpackPluginOptions = {}) {
    this.options = options
    this.kinds = options.kinds ?? KINDS
    this.declarationFile = options.declarationFile
    this.loading = options.loading ?? "eager"
    this.chunkName = options.chunkName
    this.emitJson = options.emitJson
    this.emitMeta = options.emitMeta
    this.validate = options.validate === true ? {} : options.validate || undefined
    this.emitDefinitionSources =
      options.emitDefinitionSources === true ? {} : options.emitDefinitionSources || undefined
    this.explicitClassNames = {}
    this.sources = {} as Record<Kind, Required<IHxDefinitionSourceOptions>>

    for (const kind of this.kinds) {
      this.sources[kind] = { ...DEFAULT_DEFINITION_SOURCES[kind], ...options.sources?.[kind] }

      const explicit = options.sources?.[kind]?.className

      if (explicit) {
        this.explicitClassNames[kind] = explicit
      }
    }
  }

  public apply(compiler: Compiler): void {
    const logger = compiler.getInfrastructureLogger(PLUGIN_NAME)

    if (appliedCompilers.has(compiler)) {
      logger.warn(`${PLUGIN_NAME} is applied more than once for the same compiler; ignoring the extra registration.`)
      return
    }
    appliedCompilers.add(compiler)

    const context = compiler.context
    const selectedKinds = new Set(this.kinds)
    const exts = new Set(Object.keys(EXT_KIND).filter((ext) => selectedKinds.has(EXT_KIND[ext])))

    // The build's settings - these options over the package's `hx.config.json`,
    // shared with editors - re-read whenever a file they came from changes, or a
    // configuration appears where one was looked for.
    let settings = this.resolveSettings(context)
    let session: ISession | undefined

    // Shared by every source the loader compiles: a settings reload updates it in
    // place, and the files it lists make each compiled source depend on them.
    const loaderOptions: IHxWebpackLoaderOptions = {
      dimensions: settings.dimensions,
      dependencies: settings.lookup.files,
    }

    // Emit the declaration file typing the generated modules. It depends only on the
    // configuration, so writing it once here keeps it in sync; `writeIfChanged` avoids
    // touching it when unchanged so it never retriggers the watcher.
    if (this.declarationFile) {
      writeIfChanged(
        path.resolve(context, this.declarationFile),
        generateDefinitionDeclarations(this.kinds, this.sources),
      )
    }

    // The same interpretation `scan` uses, so the watch-rebuild candidate check
    // stays consistent with the full scan.
    const isCandidate = (file: string): boolean =>
      exts.has(path.extname(file)) && isIncludedSource(file, settings.include, settings.exclude)

    // 1. Register the loader for the selected Heleonix source extensions. `enforce: "pre"`
    //    keeps it ahead of any user loaders that might also match these extensions.
    const test = new RegExp(`\\.(${[...exts].map((ext) => ext.slice(1)).join("|")})$`)
    compiler.options.module.rules.push({
      test,
      enforce: "pre",
      use: [{ loader: LOADER_PATH, options: loaderOptions }],
    })

    // 2. Wire virtual modules + a resolve alias per generated source.
    const virtual = new VirtualModulesPlugin()
    virtual.apply(compiler)

    // Synthetic in-memory ids for the generated aggregator modules. They never touch
    // disk; the path only namespaces them under the project to avoid collisions.
    const virtualRoot = path.resolve(context, "node_modules/.cache/hx-plugin")
    const virtualPaths = {} as Record<Kind, string>

    compiler.options.resolve.alias = compiler.options.resolve.alias || {}
    const alias = compiler.options.resolve.alias as Record<string, string>

    for (const kind of this.kinds) {
      const { className, moduleName } = this.sources[kind]
      virtualPaths[kind] = path.join(virtualRoot, `${className}.js`)
      // `$` => exact match, so the bare specifier resolves to the virtual module.
      alias[`${moduleName}$`] = virtualPaths[kind]
    }

    // 3. Maintain the set of source files across (re)builds so most rebuilds avoid a
    //    full filesystem walk and only the affected kinds are regenerated.
    const assets = new Map<string, { kind: Kind; asset: IAssetFile }>()
    let firstRun = true

    const indexAsset = (file: string): Kind | null => {
      const result = parseAssetFileName(file, settings.dimensions)

      if (isSkipped(result)) {
        logger.debug(`Skipping '${file}': value '${result.unmatchedSegment}' is outside the configured dimensions.`)
        return null
      }

      const kind = EXT_KIND[result.ext]
      assets.set(file, { kind, asset: { absPath: file, ...result } })
      return kind
    }

    const regenerate = (): void => {
      const changedKinds = new Set<Kind>()

      if (firstRun) {
        firstRun = false
        assets.clear()

        let skipped = 0
        for (const file of scan(settings.include, exts, settings.exclude, context)) {
          if (indexAsset(file) === null) {
            skipped++
          }
        }

        if (skipped > 0) {
          logger.info(`Skipped ${skipped} source(s) outside the configured dimensions.`)
        }

        // Emit every selected kind once so its alias resolves even with zero sources.
        for (const kind of this.kinds) {
          changedKinds.add(kind)
        }
      } else {
        // Watch rebuild: react only to added/removed sources. Pure content edits keep
        // the aggregator unchanged (the loader recompiles the file on its own).
        for (const file of compiler.removedFiles ?? []) {
          const entry = assets.get(file)
          if (entry) {
            assets.delete(file)
            changedKinds.add(entry.kind)
          }
        }

        for (const file of compiler.modifiedFiles ?? []) {
          if (assets.has(file) || !isCandidate(file)) {
            continue
          }

          const kind = indexAsset(file)
          if (kind !== null) {
            changedKinds.add(kind)
          }
        }
      }

      if (changedKinds.size === 0) {
        return
      }

      const byKind = {} as Record<Kind, IAssetFile[]>
      for (const kind of changedKinds) {
        byKind[kind] = []
      }
      for (const { kind, asset } of assets.values()) {
        byKind[kind]?.push(asset)
      }

      for (const kind of changedKinds) {
        const content = generateDefinitionSource(this.sources[kind].className, byKind[kind], {
          loading: this.loading,
          chunkName: this.chunkName,
        })
        virtual.writeModule(virtualPaths[kind], content)
      }
    }

    // A changed configuration may change everything it shapes: which sources there
    // are, how they are named and compiled, how findings are reported.
    compiler.hooks.watchRun.tap(PLUGIN_NAME, () => {
      const watched = new Set([...settings.lookup.files, ...settings.lookup.missing])
      const changed = [...(compiler.modifiedFiles ?? []), ...(compiler.removedFiles ?? [])]

      if (changed.some((file) => watched.has(file))) {
        settings = this.resolveSettings(context)
        loaderOptions.dimensions = settings.dimensions
        loaderOptions.dependencies = settings.lookup.files
        session = undefined
        firstRun = true
      }
    })

    compiler.hooks.beforeCompile.tap(PLUGIN_NAME, regenerate)

    // A configuration that fails to load leaves the build on the defaults, reported
    // as an error until it is fixed - a watching build keeps running meanwhile.
    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      const report = createConfigReport(settings.lookup)

      if (report) {
        compilation.errors.push(
          new HeleonixWebpackPluginError(Errors.validation, report.text) as unknown as WebpackError,
        )
      }
    })

    // 4. Watch the scanned directories so adding/removing a source re-triggers a build,
    //    and the configuration's files - and where one may yet appear - so editing it does.
    compiler.hooks.afterCompile.tap(PLUGIN_NAME, (compilation) => {
      for (const dir of settings.include) {
        compilation.contextDependencies.add(dir)
      }

      for (const file of settings.lookup.files) {
        compilation.fileDependencies.add(file)
      }

      for (const file of settings.lookup.missing) {
        compilation.missingDependencies.add(file)
      }
    })

    // 5. Library-mode emission: standalone `.json` per compiled source (plus `.docs.json`
    //    sidecars / a docs bundle), plus plain (unbundled) definition-source modules
    //    importing the definitions by relative path. Emission is driven by the scanned
    //    asset set, not the module graph, so sources are emitted whether or not anything
    //    imports them.
    const ds = this.emitDefinitionSources
    const metaFile = this.emitMeta === true ? "hx.meta.json" : this.emitMeta || undefined

    if (!this.emitJson && !ds && !metaFile && !this.validate) {
      return
    }

    // Validation and the meta manifest come from one analysis of the package -
    // its own TypeScript projects and its dependencies' manifests - built once per
    // settings and reused across rebuilds.
    const getSession = (): ISession => {
      if (!session) {
        session = {
          compiled: new CompiledAssets(),
          ...(this.validate || metaFile
            ? {
                analysis: new PackageAnalysis(
                  context,
                  createPackageTypeHosts(context, settings),
                  loadDependencyMetas(context),
                  settings,
                ),
              }
            : {}),
        }
      }

      return session
    }

    // The definition sources import the `.json` assets, so `emitDefinitionSources`
    // implies definition emission; docs-only configurations emit no definitions.
    const emitDefinitionJson = Boolean(this.emitJson || ds)

    const customJsonName = typeof this.emitJson === "function" ? this.emitJson : undefined

    const formatJsonName = (file: IAssetFile): string =>
      toPosix(customJsonName ? customJsonName(file) : formatDefaultJsonAssetName(context, file))

    const classPrefix = derivePackageClassPrefix(context)
    const emittedClassNames = {} as Record<Kind, string>
    const dsFileNames = {} as Record<Kind, string>

    for (const kind of this.kinds) {
      emittedClassNames[kind] =
        this.explicitClassNames[kind] ??
        (classPrefix
          ? `${classPrefix}${kind.charAt(0).toUpperCase()}${kind.slice(1)}DefinitionSource`
          : this.sources[kind].className)
      dsFileNames[kind] = toPosix(ds?.fileName?.(kind) ?? `${this.sources[kind].moduleName}.js`)
    }

    const barrelFileName = ds && ds.barrelFileName !== false ? (ds.barrelFileName ?? "definitionsource.js") : undefined

    const { webpack } = compiler

    const emitFailure = (file: string, message: string): WebpackError =>
      new HeleonixWebpackPluginError(Errors.emitFailure, file, message) as unknown as WebpackError

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      compilation.hooks.processAssets.tapPromise(
        { name: PLUGIN_NAME, stage: webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL },
        async () => {
          const { compiled, analysis } = getSession()
          const sources = [...assets.values()].map((entry) => entry.asset)
          const failed = new Set<string>()
          const byKind = {} as Record<Kind, IAssetFile[]>

          for (const kind of this.kinds) {
            byKind[kind] = []
          }

          for (const { kind, asset } of assets.values()) {
            byKind[kind]?.push(asset)
            // Content edits must re-trigger emission even when nothing imports the file.
            compilation.fileDependencies.add(asset.absPath)

            if (emitDefinitionJson) {
              try {
                const definition = JSON.stringify(await compiled.compileDefinition(asset))

                compilation.emitAsset(formatJsonName(asset), new webpack.sources.RawSource(definition))
              } catch (error) {
                failed.add(asset.absPath)
                compilation.errors.push(emitFailure(asset.absPath, (error as Error).message))
              }
            }
          }

          if (analysis) {
            await analysis.analyze(sources)
          }

          if (analysis && this.validate) {
            for (const report of analysis.collectReports()) {
              const error = new HeleonixWebpackPluginError(Errors.validation, report.text) as unknown as WebpackError

              if (report.level === "error") {
                compilation.errors.push(error)
              } else {
                compilation.warnings.push(error)
              }
            }
          }

          if (analysis && metaFile) {
            const built = analysis.buildManifest()

            for (const failure of built.failures) {
              if (!failed.has(failure.file)) {
                compilation.errors.push(emitFailure(failure.file, failure.message))
              }
            }

            compilation.emitAsset(toPosix(metaFile), new webpack.sources.RawSource(JSON.stringify(built.meta)))
          }

          if (!ds) {
            return
          }

          // `minimized: true` keeps this build's minimizer away from the emitted
          // modules: they are consumed by *another* build, and minification would strip
          // the webpackChunkName magic comments that build needs for chunk grouping.
          const assetInfo = { minimized: true }

          for (const kind of this.kinds) {
            const dsFile = dsFileNames[kind]
            const content = generateDefinitionSource(emittedClassNames[kind], byKind[kind], {
              loading: this.loading,
              chunkName: this.chunkName,
              importAttributes: ds.jsonImportAttributes,
              request: (file) => resolveRelativeRequest(dsFile, formatJsonName(file)),
            })

            compilation.emitAsset(dsFile, new webpack.sources.RawSource(content), assetInfo)
            compilation.emitAsset(
              toDeclarationFileName(dsFile),
              new webpack.sources.RawSource(generateDefinitionSourceDeclaration(kind, emittedClassNames[kind])),
            )
          }

          if (barrelFileName) {
            // Pure re-exports, so the declaration content matches the module itself:
            // TypeScript maps the `.js` specifiers onto the sibling `.d.ts` files.
            const exports = `${this.kinds
              .map(
                (kind) =>
                  `export { ${emittedClassNames[kind]} } from ${JSON.stringify(
                    resolveRelativeRequest(barrelFileName, dsFileNames[kind]),
                  )}`,
              )
              .join("\n")}\n`

            compilation.emitAsset(barrelFileName, new webpack.sources.RawSource(exports), assetInfo)
            compilation.emitAsset(toDeclarationFileName(barrelFileName), new webpack.sources.RawSource(exports))
          }
        },
      )
    })
  }

  private resolveSettings(context: string): IHxBuildSettings {
    return resolveBuildSettings(context, {
      include: this.options.include,
      exclude: this.options.exclude,
      dimensions: this.options.dimensions,
      failOnWarnings: this.validate?.failOnWarnings,
    })
  }
}

function toPosix(filePath: string): string {
  return filePath.replace(/\\/g, "/")
}

function formatDefaultJsonAssetName(context: string, file: IAssetFile): string {
  const relative = path.relative(context, file.absPath)
  const withinContext = !path.isAbsolute(relative) && !relative.startsWith("..")

  return `${toPosix(withinContext ? relative : path.basename(file.absPath))}.json`
}

function toDeclarationFileName(jsFileName: string): string {
  return jsFileName.endsWith(".js") ? `${jsFileName.slice(0, -3)}.d.ts` : `${jsFileName}.d.ts`
}

function resolveRelativeRequest(fromFile: string, toFile: string): string {
  const fromDir = path.posix.dirname(fromFile)
  const relative = path.posix.relative(fromDir === "." ? "" : fromDir, toFile)

  return relative.startsWith(".") ? relative : `./${relative}`
}

function derivePackageClassPrefix(context: string): string | undefined {
  let name: unknown

  try {
    name = (JSON.parse(fs.readFileSync(path.join(context, "package.json"), "utf8")) as { name?: unknown }).name
  } catch {
    return undefined
  }

  if (typeof name !== "string") {
    return undefined
  }

  const segments = name.split(/[^a-zA-Z0-9]+/).filter(Boolean)

  if (segments.length === 0) {
    return undefined
  }

  return segments.map((segment) => segment[0].toUpperCase() + segment.slice(1)).join("")
}

function writeIfChanged(file: string, content: string): void {
  try {
    if (fs.readFileSync(file, "utf8") === content) {
      return
    }
  } catch {
    // File does not exist yet - fall through to write it.
  }

  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
