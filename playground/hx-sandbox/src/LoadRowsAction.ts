import { Action } from "@heleonix/hx-core"
import type { Row } from "./Row"

const PAGE = 40

const LAST = 400

interface LoadRowsParams {
  /** The rows loaded so far, receiving the next page at the end. */
  rows: Row[]
  /** Set while a page loads. */
  loading: boolean
}

/** Loads the feed's next page of rows, as a request would, until there are no more. */
export class LoadRowsAction extends Action<LoadRowsParams> {
  public static readonly hxName = "LoadRows"

  public async execute(params: LoadRowsParams): Promise<void> {
    params.rows ??= []

    if (params.rows.length >= LAST) {
      return
    }

    params.loading = true

    await new Promise((resolve) => setTimeout(resolve, 30))

    const from = params.rows.length

    for (let index = from; index < from + PAGE; index++) {
      params.rows.push({ id: `r${index}`, title: `Row ${index}` })
    }

    params.loading = false
  }
}
