import fs from "node:fs"
import { compileAsset } from "./compileAsset"
import type { IAssetFile } from "./IAssetFile"

interface ICached<T> {
  readonly mtimeMs: number

  readonly value: T
}

/**
 * A package's sources compiled once per change, so a rebuild recompiles only the files edited since.
 */
export class CompiledAssets {
  private readonly definitions = new Map<string, ICached<Promise<unknown>>>()

  public compileDefinition(asset: IAssetFile): Promise<unknown> {
    return compileCached(this.definitions, asset, (source) =>
      compileAsset(asset.ext, source, asset.dimension, asset.name),
    )
  }
}

function compileCached<T>(cache: Map<string, ICached<T>>, asset: IAssetFile, compile: (source: string) => T): T {
  const mtimeMs = fs.statSync(asset.absPath).mtimeMs
  const hit = cache.get(asset.absPath)

  if (hit && hit.mtimeMs === mtimeMs) {
    return hit.value
  }

  const value = compile(fs.readFileSync(asset.absPath, "utf8"))

  cache.set(asset.absPath, { mtimeMs, value })

  return value
}
