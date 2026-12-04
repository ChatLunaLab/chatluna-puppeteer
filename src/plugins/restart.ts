import type { Context } from 'cordis'
import type {} from 'koishi'
import type {} from '../service'
import zh from '../locales/zh.yml'
import en from '../locales/en.yml'

export function restart(ctx: Context) {
  ctx.i18n.define('zh', { commands: zh.commands })
  ctx.i18n.define('en', { commands: en.commands })
  ctx.command('puppeteer.restart', { authority: 4 }).action(async ({ session }) => {
    try {
      await ctx.puppeteer.restart()
      return session?.text('.success')
    } catch (error) {
      ctx.logger.error('Browser restart failed: %s', error)
      return session?.text('.failed')
    }
  })
}
