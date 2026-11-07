import { hashString } from "@heleonix/hx-utils"

// An id is `hx-` and a hash of what it identifies: a valid name on any platform,
// the same on a server and a client, and shared only by identical things. A
// development build puts a readable hint before the hash; callers derive it from
// what the hash covers, so it never changes what shares an id.
export function createStyleId(identity: string, hint?: string): string {
  const readable = DEV && hint ? slugify(hint) : ""

  return `hx-${readable && `${readable}-`}${hashString(identity)}`
}

function slugify(hint: string): string {
  return hint
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}
