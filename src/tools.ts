import { resolve } from 'node:path'
import type { Context } from 'cordis'
import Schema from 'schemastery'
import type {} from '@chatluna/computer'
import type { ChatBlock } from '@chatluna/message'
import type {} from '@chatluna/storage-files'
import type { ToolCallContext } from '@chatluna/tool'
import { waitForFonts } from './font'
import type {} from './service'
import zh from './locales/zh.yml'
import en from './locales/en.yml'

interface RenderArgs {
  html?: string
  path?: string
  selector?: string
  width?: number
  height?: number
}

export function tools(ctx: Context) {
  const locale = en.tools.puppeteer_render
  ctx.tools.define({
    name: 'puppeteer_render',
    description: locale.description,
    locales: { zh: zh.tools.puppeteer_render },
    args: Schema.object({
      html: Schema.string().description(locale.args.html),
      path: Schema.string().pattern(/\S/).description(locale.args.path),
      selector: Schema.string().pattern(/\S/).description(locale.args.selector),
      width: Schema.natural().min(1).max(8192).description(locale.args.width),
      height: Schema.natural().min(1).max(8192).description(locale.args.height)
    }),
    traits: { effect: 'exec' },
    permission: (args: RenderArgs) =>
      args.path === undefined ? { risk: 'review' } : { name: 'fs:read', target: { path: args.path }, risk: 'review' },
    async run(args: RenderArgs, call: ToolCallContext) {
      if ((args.html === undefined) === (args.path === undefined)) {
        throw new Error('Provide exactly one of html or path.')
      }
      call.signal.throwIfAborted()
      const content = args.path === undefined ? args.html! : await readHtml(ctx, args.path, call)
      call.signal.throwIfAborted()
      const page = await ctx.puppeteer.page()
      try {
        call.signal.throwIfAborted()
        await page.setViewport({
          ...ctx.puppeteer.config.defaultViewport,
          width: args.width ?? ctx.puppeteer.config.defaultViewport.width,
          height: args.height ?? ctx.puppeteer.config.defaultViewport.height
        })
        await page.setContent(content)
        await page.waitForNetworkIdle({ signal: call.signal })
        await waitForFonts(page, ctx.puppeteer.config.defaultTimeout)
        const element = args.selector
          ? await page.waitForSelector(args.selector, { visible: true, signal: call.signal })
          : undefined
        call.signal.throwIfAborted()
        const image = await (element
          ? element.screenshot({ type: 'png' })
          : page.screenshot({ type: 'png', fullPage: true }))
        const buffer = Buffer.from(image)
        const storage = ctx.get('chatluna_storage')
        if (!storage) return { image: buffer.toString('base64') }
        const file = await storage.createTempFile(buffer, 'render.png', { mimeType: 'image/png' })
        return {
          image: `storage://${file.id}`,
          file_path: resolve((await storage.localPath(file.id))!)
        }
      } finally {
        await page.close()
      }
    },
    render: {
      result(_args: RenderArgs, value) {
        if (!value || typeof value !== 'object' || !('image' in value) || typeof value['image'] !== 'string') return
        const content: ChatBlock[] = [
          {
            type: 'file',
            mediaType: 'image/png',
            data: value['image'].startsWith('storage://')
              ? { type: 'reference', reference: value['image'] }
              : { type: 'data', data: value['image'] }
          }
        ]
        if (typeof value['file_path'] === 'string') {
          content.unshift({
            type: 'text',
            text: JSON.stringify({ image: value['image'], file_path: value['file_path'] })
          })
        }
        return { kind: 'generic', content }
      }
    }
  })
}

async function readHtml(ctx: Context, path: string, call: ToolCallContext) {
  const machine = await ctx.computer.of(call.agent, call.actor)
  const file = await ctx.computer.readFile(machine, path, 0)
  if (file.type !== 'text') throw new Error('The HTML file must contain UTF-8 text.')
  return file.text
}
