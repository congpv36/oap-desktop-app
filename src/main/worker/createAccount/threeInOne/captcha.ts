import jpeg from 'jpeg-js'

const DIGIT_COUNT = 4
const CELL_LEFT = 23
const CELL_PITCH = 17
const CELL_WIDTH = 13
const CELL_TOP = 8
const CELL_BOTTOM = 22
const CELL_BITS = CELL_WIDTH * (CELL_BOTTOM - CELL_TOP + 1)
const BRIGHTNESS_THRESHOLD = 450
const MAX_DISTANCE = 15

const TEMPLATE_HEX: Record<string, string> = {
  '0': '07c07f839c38e1c38e1c71e3871c38e3c70e38e0e707f01f0',
  '1': '00e00f00f80fc0fe07f027803c01e00f007803c01e00f0078',
  '2': '07e07f879e38f003803c01e01e01e01f01f01f01f00ffcffe',
  '3': '07c07f879c38e007007807803c007001c00e3871e707f81f0',
  '5': '07f87fc3801c00e007f07fc38f003801c00e3871e787f81f0',
  '6': '03e07f839e3cc1c00ff07fc3cf1e78e1c78e3c70e707f80f8',
  '7': '1ff8ffc01e01e00e00f00f007003801c01e00e007003803c0',
  '8': '07e07f879c38f1e787383f81fc1e78e1c70e3871e787f81f8',
  '9': '07c07f07bc38f1c78e3c71e3cf0ff83dc01e38e1e707f01f0'
}

const TEMPLATES = Object.entries(TEMPLATE_HEX).map(([digit, hex]) => ({
  digit,
  bits: BigInt(`0x${hex}`).toString(2).padStart(CELL_BITS, '0')
}))

const distance = (left: string, right: string) => {
  let count = 0
  for (let index = 0; index < left.length; index++) if (left[index] !== right[index]) count++
  return count
}

export const readCaptcha = (image: Buffer): string | null => {
  const { width, height, data } = jpeg.decode(image, { useTArray: true })
  if (width < CELL_LEFT + CELL_PITCH * DIGIT_COUNT || height <= CELL_BOTTOM) return null

  const isLit = (x: number, y: number) => {
    const offset = (y * width + x) * 4
    return data[offset] + data[offset + 1] + data[offset + 2] > BRIGHTNESS_THRESHOLD
  }

  let text = ''
  for (let index = 0; index < DIGIT_COUNT; index++) {
    const left = CELL_LEFT + CELL_PITCH * index
    let bits = ''
    for (let y = CELL_TOP; y <= CELL_BOTTOM; y++) {
      for (let x = left; x < left + CELL_WIDTH; x++) bits += isLit(x, y) ? '1' : '0'
    }

    const best = TEMPLATES.map((template) => ({
      digit: template.digit,
      score: distance(bits, template.bits)
    })).sort((a, b) => a.score - b.score)[0]
    if (best.score > MAX_DISTANCE) return null
    text += best.digit
  }
  return text
}
