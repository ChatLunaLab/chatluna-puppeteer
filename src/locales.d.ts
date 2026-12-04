declare module '*.yml' {
  interface Messages {
    readonly [key: string]: string | Messages
  }
  const locale: {
    readonly _config: Readonly<Record<string, unknown>>
    readonly commands: Messages
    readonly tools: {
      readonly puppeteer_render: {
        readonly description: string
        readonly args: {
          readonly html: string
          readonly path: string
          readonly selector: string
          readonly width: string
          readonly height: string
        }
      }
    }
  }
  export default locale
}
