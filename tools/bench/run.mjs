import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import esbuild from "esbuild"

// Bundles the benchmark the way an application ships - `DEV` off, no names kept
// for closures, which would inflate every one of them, modern syntax left as it
// is rather than lowered into helpers - and runs it in plain Node with the
// collector exposed, so memory readings are what users get.
//
//   pnpm bench [ops|memory|count|check|profile] [jfb|orders] [rows] [filter]
//              [--save=name] [--compare=name] [--ab=<tree>] [--rounds=n]
//
// `--save` keeps the results under temp/bench/<name>.json; `--compare` prints
// each result next to the saved one. `--ab` builds the same benchmark against the
// sources of another checkout - an older commit's worktree - and runs the two in
// turns, `--rounds` times, so both see the machine as it is: results taken at
// different times are only comparable on a quiet machine.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const outDir = join(root, "temp", "bench")
const options = process.argv.slice(2).filter((arg) => arg.startsWith("--"))
const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))
const readOption = (name) => options.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const save = readOption("save")
const compare = readOption("compare")
const tree = readOption("ab")
const rounds = Number(readOption("rounds") ?? 3)

mkdirSync(outDir, { recursive: true })

async function bundle(sourceRoot, outfile) {
  await esbuild.build({
    entryPoints: [join(root, "tools", "bench", "e2e.ts")],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    tsconfig: join(sourceRoot, "tsconfig.json"),
    define: { DEV: "false" },
    logLevel: "warning",
  })
}

function run(file) {
  const resultsFile = join(outDir, "last.json")
  const child = spawnSync(process.execPath, ["--expose-gc", file, ...positional], {
    stdio: ["inherit", tree ? "ignore" : "inherit", "inherit"],
    env: { ...process.env, HX_BENCH_RESULTS: resultsFile },
  })

  if (child.status !== 0) {
    process.exit(child.status ?? 1)
  }

  return JSON.parse(readFileSync(resultsFile, "utf8"))
}

function findMedian(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
}

function formatRatio(value, before) {
  return typeof before === "number" && before > 0 ? `${((value / before) * 100).toFixed(0)}%` : "-"
}

const current = join(outDir, "e2e.mjs")

await bundle(root, current)

let results

if (tree) {
  const other = join(outDir, "e2e-ab.mjs")

  await bundle(resolve(tree), other)

  const runs = { before: [], after: [] }

  for (let round = 0; round < rounds; round++) {
    runs.before.push(run(other))
    runs.after.push(run(current))
  }

  results = {}

  console.log(`${"".padEnd(52)} ${"before".padStart(10)}    ${"after".padStart(10)}`)

  for (const key of Object.keys(runs.after[0])) {
    const before = findMedian(runs.before.map((result) => result[key]))
    const after = findMedian(runs.after.map((result) => result[key]))

    results[key] = after

    console.log(
      `${key.padEnd(52)} ${String(before).padStart(10)} -> ${String(after).padStart(10)}  ${formatRatio(after, before).padStart(6)}`,
    )
  }
} else {
  results = run(current)
}

if (compare) {
  const file = join(outDir, `${compare}.json`)
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}

  console.log(`\ncompared with "${compare}":`)

  for (const [key, value] of Object.entries(results)) {
    const before = saved[key]

    console.log(
      `${key.padEnd(52)} ${String(before ?? "-").padStart(10)} -> ${String(value).padStart(10)}  ${formatRatio(value, before).padStart(6)}`,
    )
  }
}

if (save) {
  const file = join(outDir, `${save}.json`)
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}

  writeFileSync(file, JSON.stringify({ ...saved, ...results }, null, 2))
}
