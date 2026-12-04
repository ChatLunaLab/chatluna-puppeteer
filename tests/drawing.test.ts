import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { after, before, describe, test } from 'node:test'
import { Context } from 'cordis'
import puppeteer, { type Browser, type Page } from 'puppeteer-core'
import CanvasService, { type Canvas } from '../src/canvas'
import { SVG, Tag } from '../src/svg'

const executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

function imageURL(element: { attrs: Record<string, unknown> }) {
  const url = element.attrs['src']
  assert.ok(typeof url === 'string')
  return url
}

test('SVG builders stay browser-free and preserve chaining, attributes and escaped text', () => {
  const svg = new SVG({ width: 40, height: 20 })
  assert.equal(svg.line(0, 1, 2, 3, { strokeWidth: 2 }), svg)
  assert.equal(svg.circle(5, 6, 2), svg)
  assert.equal(svg.rect(2, 3, 12, 8), svg)
  const group = svg.g({ fontSize: 12 })
  assert.equal(group.parent, svg)
  assert.equal(group.text(`<>&"'`, 1, 2, { fill: 'red' }), group)
  assert.match(svg.outer, /stroke-width="2"/)
  assert.match(svg.outer, /<rect x="2" y="3" width="10" height="5"><\/rect>/)
  assert.match(svg.outer, /font-size="12"/)
  assert.match(svg.outer, /&lt;&gt;&amp;&quot;&#39;/)
  assert.equal(
    new Tag('text').attr({ title: `"<&'` }).data('<script/>').outer,
    '<text title="&quot;&lt;&amp;&#39;">&lt;script/&gt;</text>'
  )
})

test('SVG uses view box extents and fills non-square, translated coordinates correctly', () => {
  const svg = new SVG({ width: 40, height: 20, viewBox: { left: 10, top: 5, right: 90, bottom: 45 } }).fill('red')
  assert.match(svg.outer, /viewBox="10 5 80 40"/)
  assert.match(svg.outer, /<rect fill="red" x="10" y="5" width="80" height="40"/)
  assert.match(new SVG({ size: 20, width: 40, viewSize: 10 }).outer, /viewBox="0 0 20 10"/)
})

describe('Canvas and SVG with real Chrome', { skip: !existsSync(executablePath), timeout: 60_000 }, () => {
  let browser: Browser
  before(async () => {
    browser = await puppeteer.launch({ executablePath, headless: true })
  })
  after(async () => {
    await browser.close()
  })

  async function setup(prepare?: (page: Page) => Promise<void>) {
    const ctx = new Context()
    // Stub service boundaries only; browser drawing, HTTP requests and Cordis fibers are real.
    ctx.provide('http', {
      async get(source: string | URL, options: { responseType: 'blob' }) {
        assert.equal(options.responseType, 'blob')
        const response = await fetch(source)
        assert.ok(response.ok)
        return response.blob()
      }
    })
    ctx.provide('puppeteer', {
      async page() {
        const page = await browser.newPage()
        if (prepare) await prepare(page)
        return page
      }
    })
    const fiber = await ctx.plugin(CanvasService)
    return { ctx, fiber }
  }

  async function pixel(url: string, x = 0, y = 0) {
    const page = await browser.newPage()
    try {
      return await page.evaluate(
        async (url, x, y) => {
          const image = new Image()
          image.src = url
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.naturalWidth
          canvas.height = image.naturalHeight
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          return { width: canvas.width, height: canvas.height, rgba: [...context.getImageData(x, y, 1, 1).data] }
        },
        url,
        x,
        y
      )
    } finally {
      await page.close()
    }
  }

  test('queued state, paths, transforms and quoted text produce actual pixels without eval', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const canvas = await ctx.canvas.createCanvas(20, 10)
    const context = canvas.getContext('2d')
    assert.equal(context.canvas, canvas)
    assert.equal(context.fillStyle, '#000000')
    assert.equal(context.lineWidth, 1)
    context.fillStyle = 'red'
    context.fillRect(0, 0, 20, 10)
    context.save()
    context.translate(10, 0)
    context.fillStyle = 'blue'
    context.beginPath()
    context.rect(0, 0, 10, 10)
    context.fill()
    context.restore()
    context.fillRect(0, 0, 1, 1)
    context.font = '10px "sans-serif"'
    context.fillText("'); globalThis.injected = true; //", 100, 100)
    assert.throws(() => Reflect.get(context, 'measureText'), /unsupported canvas operation/)
    assert.throws(() => Reflect.get(context, 'createLinearGradient'), /unsupported canvas operation/)
    const [url, repeated] = await Promise.all([canvas.toDataURL(), canvas.toDataURL()])
    assert.equal(repeated, url)
    assert.deepEqual(await pixel(url, 0, 0), { width: 20, height: 10, rgba: [255, 0, 0, 255] })
    assert.deepEqual((await pixel(url, 15, 5)).rgba, [0, 0, 255, 255])
    for (const page of await browser.pages()) {
      assert.equal(await page.evaluate(() => Reflect.has(window, 'injected')), false)
    }
    assert.deepEqual((await canvas.toBuffer()).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    await canvas.dispose()
    await canvas.dispose()
    await assert.rejects(canvas.toDataURL(), /disposed/)
  })

  test('drawImage flushes other canvases and supports cross-page images, cropping and self-draw', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const source = await ctx.canvas.createCanvas(4, 2)
    source.getContext('2d').fillStyle = 'red'
    source.getContext('2d').fillRect(0, 0, 2, 2)
    source.getContext('2d').fillStyle = 'blue'
    source.getContext('2d').fillRect(2, 0, 2, 2)
    const target = await ctx.canvas.createCanvas(8, 4)
    const context = target.getContext('2d')
    context.drawImage(source, 0, 0)
    context.drawImage(source, 2, 0, 2, 2, 4, 0, 4, 4)
    context.drawImage(target, 0, 0, 2, 2, 0, 2, 2, 2)
    const url = await target.toDataURL()
    assert.deepEqual((await pixel(url, 0, 3)).rgba, [255, 0, 0, 255])
    assert.deepEqual((await pixel(url, 6, 3)).rgba, [0, 0, 255, 255])
    const image = await ctx.canvas.loadImage(await source.toBuffer())
    assert.equal(image.naturalWidth, 4)
    assert.equal(image.naturalHeight, 2)
    await source.dispose()
    context.drawImage(image, 0, 0, 8, 4)
    assert.deepEqual((await pixel(await target.toDataURL(), 7, 3)).rgba, [0, 0, 255, 255])
    image.dispose()
    context.drawImage(image, 0, 0)
    await assert.rejects(target.toDataURL(), /image has been disposed/)
  })

  test('loadImage accepts buffers, ArrayBuffers, URL objects and HTTP MIME types without retaining pages', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const svg = new SVG({ width: 7, height: 3 }).fill('lime').outer
    const data = Buffer.from(svg)
    const baseline = (await browser.pages()).length
    const url = `data:image/svg+xml;base64,${data.toString('base64')}`
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'image/svg+xml')
      response.end(data)
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    t.after(() => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))))
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const sources = [
      ctx.canvas.loadImage(data, 'image/svg+xml'),
      ctx.canvas.loadImage(Uint8Array.from(data).buffer, 'image/svg+xml'),
      ctx.canvas.loadImage(url),
      ctx.canvas.loadImage(new URL(url)),
      ctx.canvas.loadImage(`http://127.0.0.1:${address.port}/image.svg`)
    ]
    for (const image of await Promise.all(sources)) {
      assert.equal(image.naturalWidth, 7)
      assert.equal(image.naturalHeight, 3)
      assert.deepEqual((await pixel(image.toDataURL())).rgba, [0, 255, 0, 255])
      image.dispose()
    }
    assert.equal((await browser.pages()).length, baseline)
    await assert.rejects(ctx.canvas.loadImage(Buffer.from('invalid image')))
    assert.equal((await browser.pages()).length, baseline)
  })

  test('render closes pages on success, callback failure and queued drawing failure', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const baseline = (await browser.pages()).length
    const rendered = await ctx.canvas.render(3, 5, (context) => {
      context.fillStyle = 'red'
      context.fillRect(0, 0, 3, 5)
    })
    assert.equal(rendered.type, 'img')
    assert.deepEqual(await pixel(imageURL(rendered)), { width: 3, height: 5, rgba: [255, 0, 0, 255] })
    await assert.rejects(
      ctx.canvas.render(3, 5, () => {
        throw new Error('callback failed')
      }),
      /callback failed/
    )
    await assert.rejects(ctx.canvas.render(3, 5, (context) => context.arc(0, 0, -1, 0, 1)))
    assert.equal((await browser.pages()).length, baseline)
  })

  test('consumer fiber disposal releases forgotten canvases', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const baseline = (await browser.pages()).length
    let canvas: Canvas | undefined
    const consumer = await ctx.plugin({
      inject: ['canvas'],
      async apply(child: Context) {
        canvas = await child.canvas.createCanvas(2, 2)
      }
    })
    assert.ok(canvas)
    assert.equal((await browser.pages()).length, baseline + 1)
    await consumer.dispose()
    assert.equal((await browser.pages()).length, baseline)
    await assert.rejects(canvas.toDataURL(), /disposed/)
  })

  test('new canvases and retained images work after the browser is replaced', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const old = await ctx.canvas.createCanvas(2, 2)
    old.getContext('2d').fillStyle = 'red'
    old.getContext('2d').fillRect(0, 0, 2, 2)
    const image = await ctx.canvas.loadImage(await old.toBuffer())
    await browser.close()
    browser = await puppeteer.launch({ executablePath, headless: true })
    await assert.rejects(old.toDataURL(), /disposed|disconnected/)
    const current = await ctx.canvas.createCanvas(4, 4)
    current.getContext('2d').drawImage(image, 0, 0, 4, 4)
    assert.deepEqual((await pixel(await current.toDataURL(), 3, 3)).rgba, [255, 0, 0, 255])
    image.dispose()
  })

  test('SVG render clips precisely, honors magnification and closes its page', async (t) => {
    const { ctx } = await setup()
    t.after(() => ctx.fiber.dispose())
    const baseline = (await browser.pages()).length
    const svg = new SVG({
      width: 12,
      height: 6,
      magnif: 2,
      viewBox: { left: 10, top: 20, right: 34, bottom: 32 }
    }).fill('red')
    const output = await svg.render(ctx)
    assert.deepEqual(await pixel(imageURL(output), 23, 11), { width: 24, height: 12, rgba: [255, 0, 0, 255] })
    assert.equal((await browser.pages()).length, baseline)
  })

  test('SVG and Canvas close pages even when content setup fails', async (t) => {
    const { ctx } = await setup(async (page) => {
      page.setContent = async () => {
        throw new Error('content failed')
      }
    })
    t.after(() => ctx.fiber.dispose())
    const baseline = (await browser.pages()).length
    await assert.rejects(new SVG().render(ctx), /content failed/)
    await assert.rejects(ctx.canvas.createCanvas(2, 2), /content failed/)
    assert.equal((await browser.pages()).length, baseline)
  })
})
