import { deflateSync, crc32 } from 'node:zlib'

function word(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
function chunk(type, data = Buffer.alloc(0)) {
  const contents = Buffer.concat([Buffer.from(type), data])
  return Buffer.concat([word(data.length), contents, word(crc32(contents))])
}
export function png(width, height, pixels) {
  const stride = width * 4 + 1
  const lines = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++)
    lines.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([word(width), word(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(lines, { level: 9 })),
    chunk('IEND'),
  ])
}
