import { Action } from "@heleonix/hx-core"
import type { Message } from "./Message"

const PAGE = 30

const TOTAL = 300

interface LoadMessagesParams {
  /** The messages loaded so far, oldest first, receiving the page before them. */
  messages: Message[]
  /** Set while a page loads. */
  loading: boolean
  /** Whether to load older messages once some are loaded; otherwise only the newest load, once. */
  readonly older?: boolean
}

/** Loads the chat's newest page of messages, then - asked for older ones - the page before those loaded, as a request would. */
export class LoadMessagesAction extends Action<LoadMessagesParams> {
  public static readonly hxName = "LoadMessages"

  public async execute(params: LoadMessagesParams): Promise<void> {
    const loaded = params.messages ?? []

    if ((loaded.length > 0 && params.older !== true) || loaded.length >= TOTAL) {
      return
    }

    params.loading = true

    await new Promise((resolve) => setTimeout(resolve, 30))

    const first = TOTAL - loaded.length - PAGE
    const page: Message[] = []

    for (let index = first; index < first + PAGE; index++) {
      page.push({ id: `m${index}`, text: `Message ${index}` })
    }

    params.messages = [...page, ...loaded]
    params.loading = false
  }
}
