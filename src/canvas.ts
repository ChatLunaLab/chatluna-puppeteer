import type {} from '@cordisjs/plugin-http'
import h from '@satorijs/element'
import { Context, Service } from 'cordis'
import type { ElementHandle, Page } from 'puppeteer-core'
import type {} from './service'

declare module 'cordis' {
  interface Context {
    canvas: CanvasService
  }
}

type NativeContext = globalThis.CanvasRenderingContext2D
type DrawingState = {
  [K in keyof NativeContext as NativeContext[K] extends string | number | boolean ? K : never]: NativeContext[K]
} & { fillStyle: string; strokeStyle: string }
const methods = {
  arc: true,
  arcTo: true,
  beginPath: true,
  bezierCurveTo: true,
  clearRect: true,
  clip: true,
  closePath: true,
  ellipse: true,
  fill: true,
  fillRect: true,
  fillText: true,
  lineTo: true,
  moveTo: true,
  quadraticCurveTo: true,
  rect: true,
  reset: true,
  resetTransform: true,
  restore: true,
  rotate: true,
  roundRect: true,
  save: true,
  scale: true,
  setLineDash: true,
  setTransform: true,
  stroke: true,
  strokeRect: true,
  strokeText: true,
  transform: true,
  translate: true
}

/** Queued, serializable drawing operations; synchronous native queries are not available. */
export type CanvasRenderingContext2D = DrawingState &
  Pick<NativeContext, Exclude<keyof typeof methods, 'fill' | 'clip' | 'stroke'>> & {
    readonly canvas: Canvas
    fill(fillRule?: CanvasFillRule): void
    clip(fillRule?: CanvasFillRule): void
    stroke(): void
    drawImage(image: Canvas | Image, dx: number, dy: number): void
    drawImage(image: Canvas | Image, dx: number, dy: number, dw: number, dh: number): void
    drawImage(
      image: Canvas | Image,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number
    ): void
  }

type Command = { name: string; args?: unknown[]; value?: unknown; source?: Canvas | Image }

// The proxy implements this deliberately smaller interface dynamically. Keep its one
// structural assertion here, rather than claiming to implement the full native context.
function createContext(canvas: Canvas, state: Record<string, unknown>, commands: Command[]): CanvasRenderingContext2D {
  return new Proxy(
    { ...state, canvas },
    {
      get(target, name) {
        if (Reflect.has(target, name)) return Reflect.get(target, name)
        if (name === 'drawImage')
          return (source: Canvas | Image, ...args: number[]) => {
            commands.push({ name, source, args })
          }
        if (typeof name !== 'string') return undefined
        if (!Object.hasOwn(methods, name)) throw new TypeError(`unsupported canvas operation: ${name}`)
        return (...args: unknown[]) => {
          commands.push({ name, args: structuredClone(args) })
        }
      },
      set(target, name, value: unknown) {
        if (name === 'canvas' || !Reflect.has(state, name)) return false
        commands.push({ name: String(name), value })
        return Reflect.set(target, name, value)
      }
    }
  ) as CanvasRenderingContext2D
}

export class Canvas {
  private readonly commands: Command[] = []
  private readonly context: CanvasRenderingContext2D
  private pending = Promise.resolve()

  constructor(
    private readonly page: Page,
    private readonly element: ElementHandle<HTMLCanvasElement>,
    public readonly width: number,
    public readonly height: number,
    public readonly dispose: () => Promise<void>,
    state: Record<string, unknown>
  ) {
    this.context = createContext(this, state, this.commands)
  }

  getContext(type: '2d') {
    if (type !== '2d') throw new TypeError('only the 2d canvas context is supported')
    return this.context
  }

  toDataURL(type = 'image/png', quality?: number): Promise<string> {
    const commands = this.commands.splice(0)
    const result = this.pending.then(() => this.flush(commands, type, quality))
    this.pending = result.then(
      () => {},
      () => {}
    )
    return result
  }

  private async flush(commands: Command[], type: string, quality?: number) {
    if (this.page.isClosed()) throw new Error('canvas has been disposed or its browser disconnected')
    try {
      const batch = []
      for (const { source, ...command } of commands) {
        batch.push({ ...command, image: source === this ? true : await source?.toDataURL() })
      }
      return await this.element.evaluate(
        async (canvas, batch, type, quality) => {
          const context = canvas.getContext('2d')!
          for (const command of batch) {
            if (!command.args) {
              Reflect.set(context, command.name, command.value)
              continue
            }
            const args = command.args
            if (command.image === true) args.unshift(canvas)
            if (typeof command.image === 'string') {
              const image = new window.Image()
              image.src = command.image
              await image.decode()
              args.unshift(image)
            }
            const method: unknown = Reflect.get(context, command.name)
            if (typeof method !== 'function') throw new TypeError(`unsupported canvas operation: ${command.name}`)
            Reflect.apply(method, context, args)
          }
          return canvas.toDataURL(type, quality)
        },
        batch,
        type,
        quality
      )
    } catch (error) {
      await this.dispose()
      throw error
    }
  }

  async toBuffer(type = 'image/png', quality?: number) {
    const url = await this.toDataURL(type, quality)
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
  }
}

export class Image {
  constructor(
    private source: string | undefined,
    public readonly naturalWidth: number,
    public readonly naturalHeight: number
  ) {}

  toDataURL() {
    if (!this.source) throw new Error('image has been disposed')
    return this.source
  }

  dispose() {
    this.source = undefined
  }
}

export default class CanvasService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'canvas')
  }

  async createCanvas(width: number, height: number) {
    const page = await this.ctx.puppeteer.page()
    try {
      const dispose = this.ctx.effect(() => async () => {
        if (!page.isClosed()) await page.close()
      })
      page.once('close', dispose)
      await page.setContent('<!doctype html><body></body>')
      const element = await page.evaluateHandle(
        (width, height) => {
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          document.body.appendChild(canvas)
          return canvas
        },
        width,
        height
      )
      const state = await element.evaluate((canvas) => {
        const context = canvas.getContext('2d')!
        return Object.fromEntries(
          Object.getOwnPropertyNames(Object.getPrototypeOf(context))
            .map((name) => [name, Reflect.get(context, name)])
            .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
        )
      })
      return new Canvas(page, element, width, height, dispose, state)
    } catch (error) {
      if (!page.isClosed()) await page.close()
      throw error
    }
  }

  async render(width: number, height: number, callback: (context: CanvasRenderingContext2D) => void | Promise<void>) {
    const canvas = await this.createCanvas(width, height)
    try {
      await callback(canvas.getContext('2d'))
      return h.image(await canvas.toBuffer(), 'image/png')
    } finally {
      await canvas.dispose()
    }
  }

  async loadImage(source: string | URL | Buffer | ArrayBufferLike, type?: string): Promise<Image> {
    if (typeof source === 'string' || source instanceof URL) {
      const blob = await this.ctx.http.get(source, { responseType: 'blob' })
      return this.loadImage(Buffer.from(await blob.arrayBuffer()), type ?? (blob.type || undefined))
    }
    const data = Buffer.isBuffer(source) ? source : Buffer.from(source)
    const url = `data:${type ?? 'application/octet-stream'};base64,${data.toString('base64')}`
    const page = await this.ctx.puppeteer.page()
    try {
      const size = await page.evaluate(async (url) => {
        const image = new window.Image()
        image.src = url
        await image.decode()
        return { width: image.naturalWidth, height: image.naturalHeight }
      }, url)
      return new Image(url, size.width, size.height)
    } finally {
      if (!page.isClosed()) await page.close()
    }
  }

  static inject = ['puppeteer', 'http']
}
