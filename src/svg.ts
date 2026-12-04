import h from '@satorijs/element'
import type { Context } from 'cordis'
import type {} from './service'

export type Attributes = Record<string, string | number | boolean>

function hyphenate(attributes: Attributes): Attributes {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`), value])
  )
}

function escapeHtml(source: string) {
  return source
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export class Tag {
  public parent?: Tag
  private children: Tag[] = []
  private attributes: Attributes = {}
  private innerText = ''

  constructor(public tag: string) {}

  child(tag: string) {
    const child = new Tag(tag)
    child.parent = this
    this.children.push(child)
    return child
  }

  attr(attributes: Attributes) {
    Object.assign(this.attributes, attributes)
    return this
  }

  data(innerText: string) {
    this.innerText = escapeHtml(innerText)
    return this
  }

  line(x1: number, y1: number, x2: number, y2: number, attr: Attributes = {}) {
    this.child('line').attr({ ...hyphenate(attr), x1, y1, x2, y2 })
    return this
  }

  circle(cx: number, cy: number, r: number, attr: Attributes = {}) {
    this.child('circle').attr({ ...hyphenate(attr), cx, cy, r })
    return this
  }

  rect(x1: number, y1: number, x2: number, y2: number, attr: Attributes = {}) {
    this.child('rect').attr({ ...hyphenate(attr), x: x1, y: y1, width: x2 - x1, height: y2 - y1 })
    return this
  }

  text(text: string, x: number, y: number, attr: Attributes = {}) {
    this.child('text')
      .attr({ ...hyphenate(attr), x, y })
      .data(text)
    return this
  }

  g(attr: Attributes = {}) {
    return this.child('g').attr(hyphenate(attr))
  }

  get outer(): string {
    const attributes = Object.entries(this.attributes)
      .map(([key, value]) => ` ${key}="${escapeHtml(String(value))}"`)
      .join('')
    return `<${this.tag}${attributes}>${this.inner}</${this.tag}>`
  }

  get inner(): string {
    return this.children.length ? this.children.map((child) => child.outer).join('') : this.innerText
  }
}

export interface ViewBox {
  left?: number
  right?: number
  top?: number
  bottom?: number
}

export interface SVGOptions {
  size?: number
  width?: number
  height?: number
  magnif?: number
  viewBox?: ViewBox
  viewSize?: number
}

export class SVG extends Tag {
  view: Required<ViewBox>
  width: number
  height: number
  private magnif?: number

  constructor(options: SVGOptions = {}) {
    super('svg')
    const { size = 200, viewSize = size, width = size, height = size, magnif } = options
    this.width = width
    this.height = height
    this.magnif = magnif
    const ratio = viewSize / size
    const { left = 0, top = 0, bottom = height * ratio, right = width * ratio } = options.viewBox ?? {}
    this.view = { left, bottom, top, right }
    this.attr({
      width,
      height,
      viewBox: `${left} ${top} ${right - left} ${bottom - top}`,
      xmlns: 'http://www.w3.org/2000/svg',
      version: '1.1'
    })
  }

  fill(color: string) {
    return this.rect(this.view.left, this.view.top, this.view.right, this.view.bottom, { fill: color })
  }

  async render(ctx: Context) {
    const page = await ctx.puppeteer.page()
    try {
      await page.setViewport({
        width: Math.ceil(this.width),
        height: Math.ceil(this.height),
        deviceScaleFactor: this.magnif ?? page.viewport()?.deviceScaleFactor
      })
      await page.setContent(`<!doctype html><body style="margin:0;line-height:0">${this.outer}</body>`)
      return h.image(
        await page.screenshot({
          type: 'png',
          clip: { x: 0, y: 0, width: this.width, height: this.height }
        }),
        'image/png'
      )
    } finally {
      if (!page.isClosed()) await page.close()
    }
  }
}
