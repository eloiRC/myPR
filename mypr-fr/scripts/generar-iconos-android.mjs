// Genera el icono adaptativo y el splash del APK desde la marca (scripts/logo/glifo.mjs: «P» LED lima sobre pizarra), sin red.
// Uso: yarn apk:assets   (usa «sharp» de la raíz del repo; no es dependencia del front)
import sharp from 'sharp'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { svgMarca, glifo, LIME, BG } from './logo/glifo.mjs'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const res = path.join(aqui, '../android/app/src/main/res')

const FONDO_HEX = BG // fondo del icono adaptativo (pizarra de la marca)
const PALETA_C = '#0E1014' // paleta D: fondo del splash

const DENSIDADES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

/** Glifo de la marca (P LED) con alfa: {data,width,height} RGBA. mono=solo segmentos encendidos para el icono temático. */
async function logoConAlfa(mono) {
  const svg = svgMarca({ lado: 1024, fondo: null, escala: 0.94, glyph: glifo({ mostrarApagados: !mono, lit: mono ? '#FFFFFF' : LIME }) })
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

async function lienzoAdaptivo(logo, px, mono) {
  // zona segura: 66 dp de 108 dp; el logo ocupa ~56 dp de ancho
  const ancho = Math.round(px * (68 / 108)) // el glifo ocupa 0.94 del lienzo: ~64 dp de alto, dentro de la zona segura (66 dp)
  const buf = await sharp(logo.data, { raw: { width: logo.width, height: logo.height, channels: 4 } })
    .resize({ width: ancho })
    .raw().toBuffer({ resolveWithObject: true })
  if (mono) {
    for (let i = 0; i < buf.data.length; i += 4) { buf.data[i] = 255; buf.data[i + 1] = 255; buf.data[i + 2] = 255 }
  }
  const logoPng = await sharp(buf.data, { raw: { width: buf.info.width, height: buf.info.height, channels: 4 } }).png().toBuffer()
  return sharp({ create: { width: px, height: px, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: logoPng, gravity: 'center' }])
    .png().toBuffer()
}

async function ficha(px) {
  return sharp(Buffer.from(svgMarca({ lado: 1024 }))).resize(px, px).png().toBuffer()
}

const logo = await logoConAlfa(false)
const logoMono = await logoConAlfa(true)

for (const [dens, esc] of Object.entries(DENSIDADES)) {
  const dir = path.join(res, `mipmap-${dens}`)
  await mkdir(dir, { recursive: true })
  const adaptivo = Math.round(108 * esc)
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await lienzoAdaptivo(logo, adaptivo, false))
  await writeFile(path.join(dir, 'ic_launcher_monochrome.png'), await lienzoAdaptivo(logoMono, adaptivo, true))
  const legado = Math.round(48 * esc)
  const f = await ficha(legado)
  await writeFile(path.join(dir, 'ic_launcher.png'), f)
  await writeFile(path.join(dir, 'ic_launcher_round.png'), f)
}

await writeFile(path.join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${FONDO_HEX}</color>\n    <color name="splash_background">${PALETA_C}</color>\n</resources>\n`)
for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  await writeFile(path.join(res, 'mipmap-anydpi-v26', f),
    `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n</adaptive-icon>\n`)
}

// Splash: Android 12+ (icono animado, 288 dp con 2/3 visibles en círculo => ficha de 130 dp) y anteriores (drawable splash)
const splashPx = 288 * 4
const fichaSplash = await ficha(Math.round(130 * 4))
const dirSplash = path.join(res, 'drawable-xxxhdpi')
await mkdir(dirSplash, { recursive: true })
await writeFile(path.join(dirSplash, 'splash_icon.png'),
  await sharp({ create: { width: splashPx, height: splashPx, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: fichaSplash, gravity: 'center' }]).png().toBuffer())

// Quita los splash.png de la plantilla (logo de Capacitor) y los vestigios del icono de la plantilla
for (const d of ['drawable', 'drawable-land-hdpi', 'drawable-land-mdpi', 'drawable-land-xhdpi', 'drawable-land-xxhdpi', 'drawable-land-xxxhdpi',
  'drawable-port-hdpi', 'drawable-port-mdpi', 'drawable-port-xhdpi', 'drawable-port-xxhdpi', 'drawable-port-xxxhdpi']) {
  await rm(path.join(res, d, 'splash.png'), { force: true })
}
await rm(path.join(res, 'drawable/ic_launcher_background.xml'), { force: true })
await rm(path.join(res, 'drawable-v24'), { recursive: true, force: true })
await writeFile(path.join(res, 'drawable/splash.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item android:drawable="@color/splash_background"/>\n    <item>\n        <bitmap android:src="@drawable/splash_icon" android:gravity="center"/>\n    </item>\n</layer-list>\n`)
console.log('Iconos y splash generados en', res)
