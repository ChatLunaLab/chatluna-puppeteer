import type { ConnectOptions, LaunchOptions, ScreenshotOptions, Viewport } from 'puppeteer-core'
import Schema from 'schemastery'
import zh from './locales/zh.yml'
import en from './locales/en.yml'

export interface Config {
  remote: boolean
  endpoint?: string
  headers?: Record<string, string>
  executablePath?: string
  headless: LaunchOptions['headless']
  args: string[]
  enablePuppeteer: boolean
  enableCanvas: boolean
  registerHtmlComponent: boolean
  enableRestartCommand: boolean
  enableReconnect: boolean
  reconnectInterval: number
  maxReconnectRetries: number
  immediateClose: boolean
  enableKeepAlive: boolean
  keepAliveInterval: number
  enableFont: boolean
  fontName?: string
  fontInjectMode: 'force' | 'smart'
  enableTempUserDataDir: boolean
  TempUserDataDir?: string
  defaultTimeout: number
  defaultViewport: Viewport
  ignoreHTTPSErrors: boolean
  render: Pick<ScreenshotOptions, 'type' | 'quality'>
}

export const Config = Schema.intersect([
  Schema.object({ remote: Schema.boolean().default(false) }),
  Schema.union([
    Schema.object({
      remote: Schema.const(true).required(),
      endpoint: Schema.string()
        .pattern(/^https?:\/\/\S+$|^wss?:\/\/\S+$/)
        .required(),
      headers: Schema.dict(Schema.string().role('secret')).default({})
    }),
    Schema.object({
      remote: Schema.const(false),
      executablePath: Schema.string()
    })
  ]),
  Schema.object({
    headless: Schema.boolean().default(true),
    args: Schema.array(String).default([]),
    enablePuppeteer: Schema.boolean().default(true),
    enableCanvas: Schema.boolean().default(false),
    registerHtmlComponent: Schema.boolean().default(true),
    enableRestartCommand: Schema.boolean().default(false),
    immediateClose: Schema.boolean().default(false),
    enableReconnect: Schema.boolean().default(true),
    reconnectInterval: Schema.natural().default(1000),
    maxReconnectRetries: Schema.natural().min(1).default(3),
    enableKeepAlive: Schema.boolean().default(false),
    keepAliveInterval: Schema.natural().min(5000).default(30000),
    defaultTimeout: Schema.natural().default(30000),
    defaultViewport: Schema.object({
      width: Schema.natural().min(1).default(1280),
      height: Schema.natural().min(1).default(768),
      deviceScaleFactor: Schema.number().min(0).default(2)
    }),
    ignoreHTTPSErrors: Schema.boolean().default(false),
    enableTempUserDataDir: Schema.boolean().default(false),
    TempUserDataDir: Schema.string(),
    enableFont: Schema.boolean().default(false),
    fontName: Schema.string().role('dynamic', { name: 'glyph.fonts' }),
    fontInjectMode: Schema.union(['smart', 'force']).default('smart'),
    render: Schema.object({
      type: Schema.union(['png', 'jpeg', 'webp']).default('png'),
      quality: Schema.natural().max(100).default(80)
    })
  })
]).i18n({ zh: zh._config, en: en._config }) as Schema<Partial<Config>, Config>

export function connectionOptions(config: Config): ConnectOptions {
  const endpoint = new URL(config.endpoint!)
  return {
    ...(endpoint.protocol.startsWith('ws') ? { browserWSEndpoint: endpoint.href } : { browserURL: endpoint.href }),
    headers: config.headers,
    defaultViewport: config.defaultViewport,
    acceptInsecureCerts: config.ignoreHTTPSErrors
  }
}
