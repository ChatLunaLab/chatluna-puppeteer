import type { Context } from 'cordis'
import type {} from '@cordisjs/plugin-timer'
import { Config } from './config'
import Puppeteer from './service'
import Canvas from './canvas'
import { html } from './plugins/html'
import { restart } from './plugins/restart'
import { tools } from './tools'

export { Config } from './config'
export { default as Puppeteer, type PageOptions, type RenderCallback } from './service'
export { default as CanvasService } from './canvas'
export * from './svg'
export { injectDefaultFont } from './font'

export const name = 'chatluna-puppeteer'

export function apply(ctx: Context, config: Config) {
  if (!config.enablePuppeteer) return
  ctx.plugin(Puppeteer, config)
  ctx.inject(['puppeteer', 'tools', 'computer'], tools)
  if (config.enableCanvas) ctx.plugin(Canvas)
  if (config.registerHtmlComponent) ctx.inject(['puppeteer', 'satori'], html)
  if (config.enableRestartCommand && !config.immediateClose) ctx.inject(['puppeteer', 'koishi', 'i18n'], restart)
  if (config.enableKeepAlive && !config.immediateClose) {
    ctx.inject(['puppeteer', 'timer'], (ctx) => {
      let running = false
      ctx.setInterval(async () => {
        if (running) return
        running = true
        try {
          await ctx.puppeteer.health()
        } catch (error) {
          ctx.logger.warn('Browser keep-alive failed: %s', error)
        } finally {
          running = false
        }
      }, config.keepAliveInterval)
    })
  }
}
