# @heleonix/hx-platform-web-core

Environment-neutral core of the Heleonix web platform: everything the client and the server runtimes must agree on to
produce the same markup and CSS - the web platform component, styling and theming drivers, CSS composition, the
two-phase scheduler and the native element vocabulary (`hx.meta.json`).

It never touches a DOM. Each environment implements `IWebDocument` over its own nodes and supplies an `IWebEventLoop`:

- `@heleonix/hx-platform-web-client` - the live DOM (browsers and webviews).
- `@heleonix/hx-platform-web-server` - string nodes serialized to HTML.

## Install
