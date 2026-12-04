import type { Context } from 'cordis'
import type {} from '@satorijs/core'
import h from '@satorijs/element'
import Schema from 'schemastery'
import type {} from '../service'

type Style = string | Record<string, string | number | string[]>
interface Attributes {
  src?: string
  lang?: string
  style?: Style
  selector: string
  timeout?: number
}

const Attributes: Schema<Partial<Attributes>, Attributes> = Schema.object({
  src: Schema.string(),
  lang: Schema.string(),
  style: Schema.union([String, Schema.dict(Schema.union([String, Number, Schema.array(String)]))]),
  selector: Schema.string().default('body'),
  timeout: Schema.natural()
})

export function html(ctx: Context) {
  ctx.component('html', async (input, children) => {
    const attrs = Attributes(input)
    const page = await ctx.puppeteer.page(attrs.src ? { url: attrs.src } : undefined)
    try {
      if (attrs.timeout !== undefined) page.setDefaultTimeout(attrs.timeout)
      if (!attrs.src) {
        const head: h[] = []
        const content = children
          .map(function transform(element): h | undefined {
            const children = element.children.map(transform).filter((child): child is h => !!child)
            if (element.type === 'head') {
              head.push(...children)
              return
            }
            const style: Style | undefined = element.attrs['style']
            return h(
              element.type,
              { ...element.attrs, style: style === undefined ? undefined : styleText(style) },
              children
            )
          })
          .filter((child): child is h => !!child)
        await page.setContent(
          h('html', { lang: attrs.lang }, [
            h('head', head),
            h('body', { style: `display: inline-block; ${styleText(attrs.style ?? '')}` }, content)
          ]).toString()
        )
      }
      await page.waitForNetworkIdle()
      const element = await page.$(attrs.selector)
      if (!element) throw new Error(`Screenshot selector not found: ${attrs.selector}`)
      return await ctx.puppeteer.screenshot(page, element)
    } finally {
      await page.close()
    }
  })
}

function styleText(style: Style) {
  if (typeof style === 'string') return style
  return Object.entries(style)
    .map(
      ([key, value]) =>
        `${key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}: ${Array.isArray(value) ? value.join(', ') : value}`
    )
    .join('; ')
}
