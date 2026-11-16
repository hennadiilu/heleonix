# @heleonix/hx-platform-web-server

Server runtime of the Heleonix web platform: `WebServerApplicationRuntime` renders an application into string nodes
and serializes them as HTML - the attributes of the element the application's root selector names (theme variables)
and its content (component markup and the `<style>` sheets). All web platform logic lives in
`@heleonix/hx-platform-web-core`, so the markup is what `@heleonix/hx-platform-web-client` builds in the DOM.

## Install
