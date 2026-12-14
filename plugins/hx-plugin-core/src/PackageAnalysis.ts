import fs from "node:fs"
import path from "node:path"
import { Analyzer } from "@heleonix/hx-analyzer"
import type { IDiagnostic, ITypeProgramHost } from "@heleonix/hx-analyzer"
import type { IMetaDocument } from "@heleonix/hx-language"
import { buildLevelOf } from "./buildLevelOf"
import { buildMeta } from "./buildMeta"
import type { IAssetFile } from "./IAssetFile"
import type { IBuildReport } from "./IBuildReport"
import type { IHxBuildSettings } from "./IHxBuildSettings"
import type { IMetaFailure } from "./IMetaFailure"
import { locateFinding } from "./locateFinding"

const COMPILER_CODE = "HX_COMPILER_"

/**
 * A package analyzed the way editors analyze it - its sources against each other, its TypeScript contracts and its
 * dependencies' manifests - across rebuilds, re-reading only the sources changed since; what it validates and its
 * manifest (`hx.meta.json`) both come from that one analysis.
 */
export class PackageAnalysis {
  private readonly analyzer = new Analyzer()

  private readonly mtimes = new Map<string, number>()

  private findings: IDiagnostic[] = []

  private sources = new Set<string>()

  public constructor(
    private readonly context: string,
    typeHosts: readonly ITypeProgramHost[],
    dependencyMetas: readonly IMetaDocument[],
    private readonly settings: Pick<IHxBuildSettings, "severity" | "failOnWarnings"> = {
      severity: {},
      failOnWarnings: false,
    },
  ) {
    this.analyzer.setTypeProgramHosts(typeHosts)

    for (const meta of dependencyMetas) {
      this.analyzer.addMeta(meta)
    }
  }

  /** Analyzes the package's current sources, forgetting those gone. */
  public async analyze(sources: readonly IAssetFile[]): Promise<void> {
    this.sources = new Set(sources.map((asset) => asset.absPath))

    for (const asset of sources) {
      this.read(asset)
    }

    for (const known of [...this.mtimes.keys()]) {
      if (!this.sources.has(known)) {
        this.analyzer.removeFile(known)
        this.mtimes.delete(known)
      }
    }

    this.findings = await this.analyzer.analyze()
  }

  /**
   * The findings of the last analysis at their build levels. A source's own compile errors are left to whatever
   * compiles it (a bundler's loader); the cross-file findings are reported here.
   */
  public collectReports(): IBuildReport[] {
    const reports: IBuildReport[] = []

    for (const finding of this.findings) {
      if (finding.code.startsWith(COMPILER_CODE) && this.sources.has(finding.file)) {
        continue
      }

      const level = buildLevelOf(finding.code, finding.severity, this.settings)

      if (level) {
        reports.push({
          level,
          code: finding.code,
          text: `${finding.code}: ${finding.message} (${locateFinding(finding)})`,
        })
      }
    }

    return reports
  }

  /** The package's manifest as of the last analysis, and the sources it could not read. */
  public buildManifest(): { meta: IMetaDocument; failures: IMetaFailure[] } {
    const failures = this.findings
      .filter((finding) => finding.code.startsWith(COMPILER_CODE) && this.sources.has(finding.file))
      .map((finding) => ({ file: finding.file, message: finding.message }))

    return { meta: buildMeta(this.analyzer.collectManifest(), readPackageInfo(this.context)), failures }
  }

  private read(asset: IAssetFile): void {
    let mtimeMs: number

    try {
      mtimeMs = fs.statSync(asset.absPath).mtimeMs
    } catch {
      return
    }

    if (this.mtimes.get(asset.absPath) === mtimeMs) {
      return
    }

    this.mtimes.set(asset.absPath, mtimeMs)
    this.analyzer.setFile({
      path: asset.absPath,
      ext: asset.ext,
      name: asset.name,
      dimension: asset.dimension,
      source: fs.readFileSync(asset.absPath, "utf8"),
    })
  }
}

function readPackageInfo(context: string): { package?: string; version?: string } | undefined {
  let manifest: { name?: unknown; version?: unknown }

  try {
    manifest = JSON.parse(fs.readFileSync(path.join(context, "package.json"), "utf8")) as typeof manifest
  } catch {
    return undefined
  }

  return {
    ...(typeof manifest.name === "string" ? { package: manifest.name } : {}),
    ...(typeof manifest.version === "string" ? { version: manifest.version } : {}),
  }
}
