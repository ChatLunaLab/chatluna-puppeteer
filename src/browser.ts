import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import puppeteer, { type Browser, type BrowserContext, type BrowserContextOptions, type Page } from 'puppeteer-core'
import find from 'puppeteer-finder'
import type { Context } from 'cordis'
import type {} from '@cordisjs/plugin-http'
import { type Config, connectionOptions } from './config'

interface Connection {
  browser: Browser
  newPage: Browser['newPage']
  createContext: Browser['createBrowserContext']
  pages: Set<Page>
  contexts: Map<BrowserContext, () => Promise<void>>
}

export class BrowserSession {
  executable?: string
  private connection?: Connection
  private queue: Promise<unknown> = Promise.resolve()
  private readonly abort = new AbortController()

  constructor(
    private ctx: Context,
    private config: Config
  ) {}

  get browser(): Browser {
    if (!this.connection) throw new Error('Browser is idle; call puppeteer.page() to open it')
    return this.connection.browser
  }

  start() {
    return this.run(() => this.connect())
  }

  page() {
    return this.run(async () => {
      const connection = await this.connect()
      return this.trackPage(connection, await connection.newPage())
    })
  }

  stop() {
    return this.run(() => this.close())
  }

  restart() {
    return this.run(async () => {
      await this.close()
      await this.connect()
    })
  }

  health() {
    return this.run(async () => {
      try {
        if (this.connection?.browser.connected) {
          await this.connection.browser.version()
          return
        }
      } catch (error) {
        this.ctx.logger.warn('Browser health check failed: %s', error)
      }
      await this.close()
      await this.connect()
    })
  }

  dispose() {
    this.abort.abort(new Error('Browser service disposed'))
    return this.queue.then(() => this.close())
  }

  private run<T>(callback: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => {
      this.abort.signal.throwIfAborted()
      return callback()
    })
    this.queue = result.catch(() => {})
    return result
  }

  private async connect(): Promise<Connection> {
    if (this.connection?.browser.connected) return this.connection
    if (this.connection && !this.config.enableReconnect)
      throw new Error('Browser disconnected; automatic reconnect is disabled')
    await this.close()
    for (let attempt = 1; ; attempt++) {
      this.abort.signal.throwIfAborted()
      try {
        const browser = this.config.remote
          ? await puppeteer.connect(connectionOptions(this.config))
          : await this.launch()
        const connection: Connection = {
          browser,
          newPage: browser.newPage.bind(browser),
          createContext: browser.createBrowserContext.bind(browser),
          pages: new Set(),
          contexts: new Map()
        }
        this.connection = connection
        // Factory adapters preserve raw browser callers without patching Page.close or counting targets.
        browser.newPage = () => this.page()
        browser.createBrowserContext = (options) => this.context(options)
        return connection
      } catch (error) {
        if (attempt >= this.config.maxReconnectRetries) throw error
        this.ctx.logger.warn(
          'Browser connection failed, retrying (%d/%d): %s',
          attempt,
          this.config.maxReconnectRetries,
          error
        )
        await setTimeout(this.config.reconnectInterval, undefined, { signal: this.abort.signal })
      }
    }
  }

  private async launch() {
    const configured = this.config.executablePath
    if (configured && !existsSync(configured)) this.ctx.logger.warn('Browser executable not found; using discovery')
    this.executable = configured && existsSync(configured) ? configured : findExecutable()
    const args = [...this.config.args]
    const proxy = this.ctx.get('http')?.config.proxyAgent
    if (proxy && !args.some((arg) => arg.startsWith('--proxy-server'))) args.push(`--proxy-server=${proxy}`)
    const userDataDir = this.config.enableTempUserDataDir
      ? resolve(this.config.TempUserDataDir || join(tmpdir(), '.chatluna-puppeteer-userDataDir'))
      : undefined
    if (userDataDir) await mkdir(userDataDir, { recursive: true })
    return puppeteer.launch({
      executablePath: this.executable,
      headless: this.config.headless,
      args,
      userDataDir,
      defaultViewport: this.config.defaultViewport,
      acceptInsecureCerts: this.config.ignoreHTTPSErrors
    })
  }

  private context(options?: BrowserContextOptions) {
    return this.run(async () => {
      const connection = await this.connect()
      const context = await connection.createContext(options)
      const close = context.close.bind(context)
      const newPage = context.newPage.bind(context)
      connection.contexts.set(context, close)
      context.newPage = () => this.run(async () => this.trackPage(connection, await newPage()))
      context.close = async () => {
        await close()
        connection.contexts.delete(context)
        await this.run(() => this.closeIfIdle(connection))
      }
      return context
    })
  }

  private trackPage(connection: Connection, page: Page) {
    connection.pages.add(page)
    page.once('close', () => {
      connection.pages.delete(page)
      if (this.abort.signal.aborted) return
      this.run(() => this.closeIfIdle(connection)).catch((error) =>
        this.ctx.logger.warn('Idle browser cleanup failed: %s', error)
      )
    })
    return page
  }

  private async closeIfIdle(connection: Connection) {
    if (
      !this.config.immediateClose ||
      this.connection !== connection ||
      connection.pages.size ||
      connection.contexts.size
    )
      return
    // A popup or an externally opened tab is not ours to retire.
    if ((await connection.browser.pages()).some((page) => page.url() !== 'about:blank')) return
    await this.close()
  }

  private async close() {
    const connection = this.connection
    if (!connection) return
    this.connection = undefined
    if (!this.config.remote) {
      await connection.browser.close()
      return
    }
    try {
      if (!connection.browser.connected) return
      const results = await Promise.allSettled([
        ...[...connection.contexts.values()].map((close) => close()),
        ...[...connection.pages]
          .filter((page) => !connection.contexts.has(page.browserContext()))
          .map((page) => page.close())
      ])
      const errors = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
      if (errors.length) throw new AggregateError(errors, 'Failed to close owned browser resources')
    } finally {
      await connection.browser.disconnect()
    }
  }
}

function findExecutable() {
  const termux = '/data/data/com.termux/files/usr/bin/chromium-browser'
  if (existsSync(termux)) return termux
  return find()
}
