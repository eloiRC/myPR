// Genera los iconos web/PWA desde la marca. Uso: node scripts/logo/aplicar-web.mjs (sharp de la raíz del repo)
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { svgMarca } from './glifo.mjs'
const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public')
const png = (svg, px, f) => sharp(Buffer.from(svg)).resize(px, px).png().toFile(path.join(pub, f))
await png(svgMarca({ lado: 1024 }), 512, 'mypr.png')
await png(svgMarca({ lado: 1024 }), 192, 'mypr-192.png')
await png(svgMarca({ lado: 1024, redondeo: 0, borde: false, escala: 0.56 }), 512, 'mypr-maskable.png') // a sangre, glifo en zona segura (80 %)
await png(svgMarca({ lado: 1024 }), 180, 'apple-touch-icon.png')
console.log('Iconos web generados')
