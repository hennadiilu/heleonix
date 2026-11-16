export const WebErrors = {
  noWebParent: {
    code: "HX_PLATFORM_WEB_0001",
    ...(DEV && {
      message: "The '{0}' web element was built outside a web root, so it has no document to render into.",
    }),
  },
}
