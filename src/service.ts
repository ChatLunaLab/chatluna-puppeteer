import { pathToFileURL } from 'node:url'
import { Context, Service } from 'cordis'
import h from '@satorijs/element'
import type { ElementHandle, GoToOptions, Page } from 'puppeteer-core'
import { BrowserSession } from './browser'
import { Config } from './config'
import { injectDefaultFont, waitForFonts } from './font'
import { SVG, type SVGOptions } from './svg'

export interface PageOptions {
  beforeGotoPage?: (page: Page) => Promise<void>
  url: string
  gotoOptions?: GoToOptions
  content?: string
}

export type RenderCallback = (page: Page, next: (handle?: ElementHandle | null) => Promise<string>) => Promise<string>

export default class Puppeteer extends Service {
  private readonly session: BrowserSession

  constructor(
    ctx: Context,
    public config: Config
  ) {
    super(ctx, 'puppeteer')
    this.session = new BrowserSession(this.ctx, config)
  }

  get browser() {
    return this.session.browser
  }

  get executable() {
    return this.session.executable
  }

  async [Service.init]() {
    this.ctx.effect(() => () => this.session.dispose())
    if (!this.config.immediateClose) await this.session.start()
  }

  async start() {
    await this.session.start()
  }

  stop() {
    return this.session.stop()
  }

  restart() {
    return this.session.restart()
  }

  health() {
    return this.session.health()
  }

  page = async (options?: PageOptions): Promise<Page> => {
    const page = await this.session.page()
    try {
      page.setDefaultTimeout(this.config.defaultTimeout)
      const setContent = page.setContent.bind(page)
      page.setContent = async (html, options) => {
        await setContent(html, options)
        await injectDefaultFont(page, this.ctx, this.config)
      }
      if (options) {
        await options.beforeGotoPage?.(page)
        await page.goto(
          /^(https?|file|data|about):/.test(options.url) ? options.url : pathToFileURL(options.url).href,
          options.gotoOptions
        )
      }
      if (options?.content !== undefined) await page.setContent(options.content)
      else await injectDefaultFont(page, this.ctx, this.config)
      return page
    } catch (error) {
      await page.close()
      throw error
    }
  }

  svg = (options?: SVGOptions) => new SVG(options)

  render = async (content: string, callback?: RenderCallback): Promise<string> => {
    const page = await this.page()
    try {
      await page.setContent(content)
      if (callback) return await callback(page, (handle) => this.screenshot(page, handle))
      return await this.screenshot(page, await page.$('body'))
    } finally {
      await page.close()
    }
  }

  async screenshot(page: Page, handle?: ElementHandle | null): Promise<string> {
    await waitForFonts(page, this.config.defaultTimeout)
    const type = this.config.render.type ?? 'png'
    const options = type === 'png' ? { type } : this.config.render
    const buffer = await (handle ? handle.screenshot(options) : page.screenshot(options))
    return h.image(Buffer.from(buffer), `image/${type}`).toString()
  }

  static override name = 'chatluna-puppeteer-service'
  static Config = Config
}

declare module 'cordis' {
  interface Context {
    puppeteer: Puppeteer
  }
}
