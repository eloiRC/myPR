# Revisión de las animaciones (22-12-2026)

Alcance: `git diff` sin commitear más `utils/movimiento.ts`, `composables/useTransicionPantalla.ts`, `composables/useRecienMarcada.ts` y `__tests__/movimiento.test.ts`. Solo lectura de código.

Comprobado: tests (58 archivos, 746) y `vue-tsc -b` pasan. **Sin navegador ni WebView:** nada de lo visual se ha visto en pantalla.

**Resultado: 0 bloqueantes, 0 importantes, 7 menores.** Rutas relativas a `mypr-fr/src/`.

## Bloqueantes

Ninguno.

## Importantes

Ninguno.

## Menores

### 1. Al navegar dos veces en menos de 220 ms, la segunda pantalla se queda sin animación
`App.vue:35`, `composables/useTransicionPantalla.ts:17-19` y `:34-36`

Si la animación anterior sigue en marcha, `aplicar` quita la clase, fuerza el recálculo y pone la nueva. Eso cancela la animación vieja, y su `animationcancel` se despacha en el fotograma siguiente, con la clase nueva ya puesta. `limpiarTransicion` solo mira que el evento sea del contenedor, así que borra la clase nueva.

- Escenario: abrir un entreno y pulsar atrás enseguida. La portada aparece de golpe.
- Arreglo: quitar `@animationcancel`. Una clase que se quede puesta no hace daño: los fotogramas no dejan `transform` ni `opacity` al acabar, y la siguiente navegación la retira. Comparar `animationName` no basta (avanzar → avanzar usa el mismo).
- Estado: deducido del código y de cuándo se despachan los eventos según la especificación. No ejecutado.

### 2. Los botones de Comparar se hunden sin transición
`styles/comparar.css:47`

`.cmp-btn` define su propia `transition`, que sustituye a la global de `scale`. Conserva `transform 0.08s`, que ya no usa nadie. El botón salta a 0.97 y vuelve en seco.

- Arreglo: cambiar `transform 0.08s ease` por `scale var(--mov-pulsar) var(--mov-curva)`.
- Estado: confirmado en el código. Es el único control en uso afectado; `.segment-btn`, `.segment-nav` y `.chip-filter` tienen el mismo problema en `style.css`, pero ninguna plantilla los usa.

### 3. DESIGN.md se contradice sobre la pulsación
`DESIGN.md:272`

Sigue diciendo «`translateY(1px)` al pulsar», mientras que las líneas 269 y 308 describen `scale`.

- Arreglo: borrar esa parte de la línea 272.
- Estado: confirmado.

### 4. La píldora «Entrenador respondiendo…» se desplaza al pulsarla
`styles/chatbot.css:258-262`, `style.css:822`

Es un botón centrado con `transform: translateX(-50%)`. `scale` se aplica por fuera de `transform`, así que también encoge ese desplazamiento: se mueve un 1,5 % de su ancho a la derecha (unos 3,5 px con 230 px de ancho).

- Arreglo: centrarla con `translate: -50%` no sirve en WebView anterior a 104; mejor `left: 0; right: 0; margin-inline: auto; width: fit-content`, sin `transform`.
- Estado: calculado, no visto. Es el único botón con `transform` propio.

### 5. Marcar otra serie en menos de 260 ms corta el check de la anterior
`composables/useRecienMarcada.ts:11`, `:19-22`

Solo se recuerda una serie. Al marcar la B, la A pierde la clase y su check aparece completo de golpe. El estado final es correcto.

- Arreglo, si se quiere: un conjunto de ids, cada uno con su temporizador. También es razonable dejarlo así.
- Estado: confirmado en el código.

### 6. Volver con el historial a una pantalla hija se anima como avance
`utils/movimiento.ts:33`

`if (b > a) return 'avanzar'` no mira `delta`; el caso contrario (`:35`) sí.

- Escenario, solo en la PWA: portada → entreno → botón «Volver» (hace `push`) → atrás del sistema. El entreno entra desde la derecha. En el APK no ocurre, porque atrás en una pestaña minimiza la app.
- Arreglo: `if (b > a) return delta < 0 ? 'volver' : 'avanzar';`. Si se prefiere que mande la jerarquía, como dice DESIGN.md, dejarlo.
- Estado: confirmado ejecutando la función.

### 7. Un toque en el borde de una tarjeta ancha podría perderse
`style.css:822-824`

Al 97 %, una tarjeta de 328 px pierde unos 5 px por lado. Si se pulsa en esa franja, al soltar el dedo ya no está sobre el enlace y el clic puede ir al contenedor.

- Arreglo, si se confirma: una escala menor en tarjetas (0.985).
- Estado: sospecha. Android ajusta el objetivo del toque y puede compensarlo. Probar en el móvil tocando el borde de las tarjetas de la portada.

## Revisado sin fallos

- **Dirección:** `router.back()`, botón atrás de Android, `replace`, redirecciones, guardas canceladas, enlaces `mypr://`, recarga a mitad del historial y `history.state` ausente. La posición se lee del historial real y no se actualiza si la navegación falla.
- **Clases residuales:** con movimiento reducido no llega `animationend` y la clase se queda, sin efecto. Las animaciones de elementos hijos no la quitan.
- **Fixed, sticky y hojas:** hojas y píldora del chat van con Teleport a `body`. Los avisos `fixed` del entreno se recolocarían solo si salieran durante los 220 ms; DESIGN.md lo advierte. `overflow-x: clip` no rompe las bandas sticky; en WebView anterior a 90 se ignora y podría asomar scroll horizontal durante la entrada.
- **Desmontajes, foco y scroll:** `router-view` no lleva `key` nueva y el cambio no toca el foco ni el scroll.
- **Barra inferior:** rutas hijas, sin pestaña activa, primera carga, tras el login y redimensionado. En colores forzados el indicador no se ve, pero ya pasaba antes.
- **Check:** la orden «Hecha» de la notificación no anima; deshacer, error al guardar, cambio de modo o de tarjeta y desmontaje limpian el estado y el temporizador. Si el id temporal cambia, la animación se corta y no se repite. El avance automático (450 ms) llega después de la animación (260 ms). El trazo de 24 cubre el del icono (22,6).
- **Pulsación:** el enlace estirado de «Últimos 7 días» es `inline`, así que `scale` no le afecta y sigue cubriendo la tarjeta. No pasarlo a `flex` o `inline-block`: su `::after` se encogería al pulsar. Los deshabilitados no reaccionan.
- **WebView anterior a 104:** `scale` se ignora y las demás transiciones siguen valiendo. Se pierde el hundimiento, sin romper nada.
- **Movimiento reducido:** las cuatro animaciones quedan desactivadas.
- **Aprobado:** duraciones entre 100 y 260 ms; no hay animación de portada ni de fin de entreno.

Sin cubrir por tests: `useTransicionPantalla` (poner y quitar clases, orden de eventos).
