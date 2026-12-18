# Pruebas manuales de la capa offline (P5b)

Requisitos: APK o web con sesión iniciada y red al menos una vez (para guardar ejercicios y grupos). Modo avión = sin red.
Tras cada paso, comprobar la píldora de pendientes (junto a «Sin conexión»).

1. **Crear entreno sin red**: modo avión, Entrenos, «Nuevo entreno». Abre `/entreno/-N`; aparece «1 cambio sin enviar». Pulsar «Nuevo entreno» otra vez crea un segundo entreno (cada pulsación, uno nuevo); solo `/entreno/actual` reutiliza el de hoy.
2. **Series sin red**: añadir 3 series (etiqueta «Pendiente»; si supera el PR, «Posible récord»), editar una, marcar/desmarcar hechas, reordenar (mantener pulsada y arrastrar).
3. **Borrar y deshacer**: borrar una serie y pulsar «Deshacer» en 6 s: vuelve. Borrar otra y esperar: no vuelve. Borrar un entreno desde la lista y deshacer.
4. **Recargar / matar la app** con pendientes: todo sigue ahí, con «Pendiente».
5. **Reconectar**: quitar modo avión. Debe pasar por «Sincronizando…» y quedar vacío; la ruta cambia a `/entreno/<id real>` sin parpadeo; un «Posible récord» se confirma («Nuevo récord») o desaparece. Comprobar en el servidor/otra sesión: sin series ni entrenos duplicados.
6. **Matar la app durante el envío** (reconectar y cerrar a la fuerza al instante): al abrir, se reenvía sin duplicados.
7. **401 sin red / caducada**: con pendientes, caducar la sesión (o revocarla desde otro dispositivo) y reconectar: va a Login, la píldora dice «Sesión caducada: inicia sesión para enviar». Iniciar sesión con la misma cuenta: se envía todo. Con otra cuenta: la cola de la primera se conserva en su base y no se mezcla.
8. **Conflictos**: provocar un rechazo (400/422 del servidor). La píldora pasa a «N cambios con problemas»; abrirla: texto de cada cambio, «Reintentar» y «Descartar».
9. **Cerrar sesión con pendientes**: Perfil, «Cerrar sesión» sin red: pregunta «Hay N cambios sin enviar…»; Cancelar mantiene la sesión; Aceptar sale y al volver a entrar (misma cuenta) se envían.
10. **Dos pestañas (web)**: misma cuenta en dos pestañas; encolar en una sin red y reconectar: solo una envía (sin duplicados) y ambas se actualizan.
11. **Coach**: con id negativo o cambios pendientes sin red, «Coach» responde «Sincroniza primero: sin conexión».
12. **Solo en línea**: (modo privado sin IndexedDB) todo funciona como antes y los errores de red aparecen en pantalla; el borrado sigue con «Deshacer».
13. **Pantallas solo en línea** (gráficas, historial, nuevo ejercicio, perfil): sin red muestran «Necesita conexión» / error de red, sin romperse.
