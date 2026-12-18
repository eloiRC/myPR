// Genera el icono adaptativo y el splash del APK a partir de public/mypr.png (sin red).
// Uso: yarn apk:assets   (usa «sharp», disponible en node_modules de la raíz del repo; no es dependencia del front)
// - Primer plano adaptativo: el logo (mancuerna + «mypr») con fondo transparente por diferencia con el fondo oscuro.
// - Fondo adaptativo: el azul casi negro del icono. Monocromo: el mismo logo en blanco (iconos con tema de Android 13+).
// - Splash: fondo paleta D (#0E1014) con la ficha del icono centrada.
import sharp from 'sharp'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const origen = path.join(aqui, '../public/mypr.png')
const res = path.join(aqui, '../android/app/src/main/res')

const FONDO = { r: 21, g: 22, b: 31 } // #15161F, color medio del fondo del icono
const FONDO_HEX = '#15161F'
const PALETA_C = '#0E1014' // paleta D (nombre histórico de la constante)
const LOGO = { left: 235, top: 370, width: 790, height: 510 } // mancuerna + texto dentro del PNG de 1254 px
const FICHA = { left: 115, top: 97, width: 1026, height: 1052 } // cuadrado redondeado (sin el borde negro)

const DENSIDADES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

/** Logo recortado con alfa según la distancia al fondo. Devuelve {data, width, height} RGBA. */
async function logoConAlfa() {
  const { data, info } = await sharp(origen).extract(LOGO).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.max(Math.abs(data[i] - FONDO.r), Math.abs(data[i + 1] - FONDO.g), Math.abs(data[i + 2] - FONDO.b))
    data[i + 3] = Math.max(0, Math.min(255, Math.round(((d - 10) / 45) * 255)))
  }
  return { data, width: info.width, height: info.height }
}

async function lienzoAdaptivo(logo, px, mono) {
  // zona segura: 66 dp de 108 dp; el logo ocupa ~56 dp de ancho
  const ancho = Math.round(px * (56 / 108))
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
  const lado = Math.min(FICHA.width, FICHA.height)
  return sharp(origen).extract({ left: FICHA.left, top: FICHA.top, width: lado, height: lado }).resize(px, px).png().toBuffer()
}

const logo = await logoConAlfa()

for (const [dens, esc] of Object.entries(DENSIDADES)) {
  const dir = path.join(res, `mipmap-${dens}`)
  await mkdir(dir, { recursive: true })
  const adaptivo = Math.round(108 * esc)
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await lienzoAdaptivo(logo, adaptivo, false))
  await writeFile(path.join(dir, 'ic_launcher_monochrome.png'), await lienzoAdaptivo(logo, adaptivo, true))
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
