# @heleonix/hx-platform-web-client

Client runtime of the Heleonix web platform: `WebClientApplicationRuntime` renders an application into the live DOM of
a browser or a webview. All web platform logic lives in `@heleonix/hx-platform-web-core`; this package only supplies
the DOM (`DomDocument`) and the browser's event loop, so it renders exactly what `@heleonix/hx-platform-web-server`
renders on the server.

## Install
