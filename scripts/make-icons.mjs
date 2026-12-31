// Renders the app icons from public/icon.svg (and icon-maskable.svg) with sharp:
// favicons, the Apple touch icon, Android/PWA icons. Run: node scripts/make-icons.mjs
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'

const svg = readFileSync('public/icon.svg')
const mask = readFileSync('public/icon-maskable.svg')
// iOS rounds the corners itself and needs no safe zone: full bleed, the compass as big as on the app icon
const apple = Buffer.from(mask.toString().replace('scale(10)', 'scale(13.5)'))
const png = (src, size, flat = false) => {
  const s = sharp(src, { density: Math.max(72, Math.ceil((size / 512) * 72 * 4)) }).resize(size, size)
  return (flat ? s.flatten({ background: '#047857' }) : s).png().toBuffer()
}

const out = {
  'favicon-16x16.png': await png(svg, 16),
  'favicon-32x32.png': await png(svg, 32),
  'apple-touch-icon.png': await png(apple, 180, true),
  'android-chrome-192x192.png': await png(svg, 192),
  'android-chrome-512x512.png': await png(svg, 512),
  'maskable-512x512.png': await png(mask, 512, true),
}
for (const [name, buf] of Object.entries(out)) writeFileSync(`public/${name}`, buf)

// favicon.ico with 16 and 32 px PNG images inside (ICO allows PNG entries)
const imgs = [out['favicon-16x16.png'], out['favicon-32x32.png']]
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(imgs.length, 4)
let offset = 6 + 16 * imgs.length
const dir = imgs.map((b, i) => {
  const e = Buffer.alloc(16)
  const size = i === 0 ? 16 : 32
  e.writeUInt8(size, 0)
  e.writeUInt8(size, 1)
  e.writeUInt8(0, 2)
  e.writeUInt8(0, 3)
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(b.length, 8)
  e.writeUInt32LE(offset, 12)
  offset += b.length
  return e
})
writeFileSync('public/favicon.ico', Buffer.concat([header, ...dir, ...imgs]))
console.error('icons written:', Object.keys(out).join(', '), '+ favicon.ico')
