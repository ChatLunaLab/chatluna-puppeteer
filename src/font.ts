import type { Context } from 'cordis'
import type { Page } from 'puppeteer-core'
import type { Config } from './config'

declare module 'cordis' {
  interface Context {
    glyph: { getFontDataUrl(name: string): string | undefined }
  }
}

export async function injectDefaultFont(page: Page, ctx: Context, config: Config, fontDataUrl?: string) {
  if (!config.enableFont) return
  try {
    const source = fontDataUrl ?? (config.fontName ? ctx.get('glyph')?.getFontDataUrl(config.fontName) : undefined)
    if (!source) return
    await page.evaluate(
      (source, mode) => {
        document.getElementById('chatluna-default-font')?.remove()
        const hasFont =
          [...document.styleSheets].some((sheet) => {
            try {
              return [...sheet.cssRules].some((rule) => rule instanceof CSSStyleRule && rule.style.fontFamily)
            } catch {
              // Cross-origin stylesheets do not expose cssRules.
              return false
            }
          }) || document.querySelector('[style*="font-family"]')
        if (mode === 'smart' && hasFont) return
        const style = document.createElement('style')
        style.id = 'chatluna-default-font'
        style.textContent = `@font-face { font-family: "ChatLunaDefaultFont"; src: url(${JSON.stringify(source)}); }
        *, *::before, *::after { font-family: "ChatLunaDefaultFont" !important; }`
        document.head.append(style)
      },
      source,
      config.fontInjectMode
    )
    await waitForFonts(page, config.defaultTimeout)
  } catch (error) {
    ctx.logger.warn('Default font injection failed: %s', error)
  }
}

export async function waitForFonts(page: Page, timeout: number) {
  const ready = await page.waitForFunction(
    async () => {
      await document.fonts.ready
      return true
    },
    { timeout }
  )
  await ready.dispose()
}
