package com.eloirebollo.mypr

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.res.Configuration
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews

/**
 * Pinta el widget del entreno en curso (RemoteViews, sin Glance). Punto único de actualización:
 * `WidgetEntreno.actualizar(ctx)` se llama desde los mismos sitios que repintan la notificación del descanso
 * (DescansoControl) y desde el proveedor. Solo lee SharedPreferences y no bloquea.
 *
 * El botón HECHA dispara la MISMA orden que el de la notificación: DescansoReceiver.ACCION_HECHA con la serie en la URI
 * (mypr://hecha/<serieId>), así que comparte guarda anti-rebote, cola nativa y ruta hacia JS.
 *
 * El toque en el cuerpo abre el entreno de la serie mostrada (mypr://app/entreno/<id>) o la lista (mypr://app/entrenos): nunca
 * /entreno/actual, que crearía el entreno de hoy. HECHA, +15 s, Seguir y Saltar llevan el extra «origen=widget»: el receptor puede exigir
 * el móvil desbloqueado (DescansoReceiver.PERMITIR_HECHA_BLOQUEADO).
 *
 * Caducidad: sin actualizaciones periódicas, una alarma inexacta (AlarmManager.set, sin despertar el móvil ni permiso especial)
 * repinta al vencer la serie próxima (3 h), el «Entreno completado» (6 h) o el «Marcando…» (5 s). Si el móvil duerme, salta
 * al despertar; mientras tanto HECHA ya comprueba la vigencia por su cuenta (DescansoControl.hecha).
 *
 * Privacidad: en la página de widgets de la pantalla de bloqueo (Android 16 QPR2+) el widget se ve sin desbloquear y no hay
 * API fiable para saber si se está pintando ahí. El ajuste «Ocultar pesos en el widget» (WidgetAjustes) quita ejercicio y pesos.
 */
object WidgetEntreno {
    private const val TAG = "WidgetEntreno"

    // Códigos de PendingIntent propios del widget (la notificación usa 1-4 y 10; aquí son independientes)
    private const val PI_ABRIR = 20
    private const val PI_HECHA = 21
    private const val PI_MAS15 = 22
    private const val PI_PAUSA = 23
    private const val PI_CADUCA = 24
    private const val PI_SALTAR = 25 // el 24 ya lo usa PI_CADUCA

    /**
     * Repinta todas las instancias. `parcial = true` cuando solo cambia el descanso (cronómetro, pausa): solo se mandan las
     * vistas de la cuenta atrás con partiallyUpdateAppWidget y no se reenvía el resto.
     */
    fun actualizar(ctx: Context, parcial: Boolean = false) {
        try {
            val app = ctx.applicationContext
            val mgr = AppWidgetManager.getInstance(app)
            val ids = mgr.getAppWidgetIds(ComponentName(app, WidgetEntrenoProvider::class.java))
            if (ids.isEmpty()) return
            val ahora = System.currentTimeMillis()
            val vista = vistaActual(app, ahora)
            for (id in ids) {
                val o = mgr.getAppWidgetOptions(id)
                val compacto = TextosWidget.esCompacto(
                    o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0),
                    o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0),
                )
                // En vertical el alto real del widget es MAX_HEIGHT; en horizontal, MIN_HEIGHT
                val vertical = app.resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT
                val anchoDp = o.getInt(if (app.resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT) AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0)
                val estrecho = TextosWidget.esEstrecho(anchoDp)
                val altoDp = o.getInt(if (vertical) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
                val bajo = TextosWidget.esBajo(compacto, altoDp)
                Log.d(TAG, "Widget $id: vertical=$vertical minW=${o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)} " +
                    "minH=${o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)} maxW=${o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0)} " +
                    "maxH=${o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)} compacto=$compacto bajo=$bajo")
                val layoutAlto = TextosWidget.esAlto(compacto, altoDp)
                Log.d(TAG, "Widget $id: layout=${if (compacto) "compacto" else if (layoutAlto) "alto" else "normal"} (altoUtil=$altoDp dp)")
                val layout = when {
                    compacto -> R.layout.widget_entreno_compacto
                    layoutAlto -> R.layout.widget_entreno_alto
                    else -> R.layout.widget_entreno
                }
                if (parcial) {
                    val rv = RemoteViews(app.packageName, layout)
                    pintarSecundario(rv, vista, bajo)
                    pintarDescanso(app, rv, vista.descanso, compacto, ahora, estrecho && !layoutAlto, layoutAlto)
                    mgr.partiallyUpdateAppWidget(id, rv)
                } else {
                    mgr.updateAppWidget(id, construir(app, layout, vista, compacto, bajo, ahora, layoutAlto, estrecho && !layoutAlto))
                }
            }
            if (!parcial) programarVencimiento(app, ahora)
        } catch (t: Throwable) {
            Log.w(TAG, "No se pudo actualizar el widget", t)
        }
    }

    /** Una sola alarma (código fijo): al volver a programar sustituye a la anterior; sin nada que vigilar, se cancela. */
    private fun programarVencimiento(ctx: Context, ahora: Long) {
        try {
            val proxima = DescansoAlmacen.proxima(ctx)
            val marcando = proxima?.let { p -> DescansoAlmacen.ordenes(ctx, ahora).firstOrNull { it.serieId == p.serieId && it.porJs && ahora - it.ts < OrdenesHecha.PLAZO_JS_MS } }
            val cuando = TextosWidget.proximoVencimiento(proxima != null, DescansoAlmacen.proximaTs(ctx), DescansoAlmacen.completadoTs(ctx), marcando?.ts, ahora)
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = PendingIntent.getBroadcast(
                ctx, PI_CADUCA, Intent(ctx, DescansoReceiver::class.java).setAction(DescansoReceiver.ACCION_WIDGET_CADUCA),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            if (cuando == null) am.cancel(pi) else am.set(AlarmManager.RTC, cuando, pi)
        } catch (t: Throwable) {
            Log.w(TAG, "No se pudo programar el repintado por caducidad", t)
        }
    }

    private fun vistaActual(ctx: Context, ahora: Long): VistaWidget {
        val e = DescansoAlmacen.leer(ctx, ahora)?.takeIf { !it.caducado(ahora) }
        val proxima = DescansoAlmacen.proxima(ctx)
        val orden = if (proxima == null) EstadoOrden.NINGUNA else OrdenesHecha.estado(DescansoAlmacen.ordenes(ctx, ahora), proxima.serieId, ahora)
        return TextosWidget.vista(
            proxima, DescansoAlmacen.proximaTs(ctx), orden, e, DescansoAlmacen.completadoTs(ctx), WidgetAjustes.ocultarPesos(ctx), ahora,
        )
    }

    private fun construir(ctx: Context, layout: Int, v: VistaWidget, compacto: Boolean, bajo: Boolean, ahora: Long, layoutAlto: Boolean = false, sinMas15: Boolean = false): RemoteViews {
        val rv = RemoteViews(ctx.packageName, layout)
        rv.setOnClickPendingIntent(R.id.w_raiz, abrirApp(ctx, v.entrenoId))
        texto(rv, R.id.w_kicker, v.kicker)
        // w_titulo es el texto GRANDE y w_detalle el secundario: con una serie, el dato (64 kg × 50 m) manda y el ejercicio pasa a secundario
        rv.setTextViewText(R.id.w_titulo, TextosWidget.principal(v))
        pintarSecundario(rv, v, bajo)
        // Layout alto: «Sin entreno» y «Completado» en una sola línea (si no, el autosize los pone a 40sp en dos)
        if (layoutAlto) rv.setInt(R.id.w_titulo, "setMaxLines", if (v.modo == ModoWidget.SERIE) 2 else 1)
        texto(rv, R.id.w_estado, v.estado)

        val boton = v.botonTexto
        if (boton == null) {
            rv.setViewVisibility(R.id.w_hecha, View.GONE)
        } else {
            rv.setViewVisibility(R.id.w_hecha, View.VISIBLE)
            rv.setTextViewText(R.id.w_hecha_texto, boton)
            // «MARCANDO…» no cabe a 14sp en el botón estrecho
            rv.setTextViewTextSize(R.id.w_hecha_texto, TypedValue.COMPLEX_UNIT_SP, if (layoutAlto) (if (boton.length > 7) 15f else 18f) else if (boton.length > 7) 11f else 14f)
            rv.setViewVisibility(R.id.w_hecha_icono, if (v.botonActivo) View.VISIBLE else View.GONE)
            rv.setInt(R.id.w_hecha, "setBackgroundResource", if (v.botonActivo) R.drawable.widget_boton_hecha else R.drawable.widget_boton_inactivo)
            rv.setTextColor(R.id.w_hecha_texto, ctx.getColor(if (v.botonActivo) R.color.widget_sobre_lima else R.color.widget_texto_suave))
            rv.setContentDescription(R.id.w_hecha, v.descripcionBoton ?: boton)
            if (v.botonActivo && v.serieId != null) {
                rv.setOnClickPendingIntent(R.id.w_hecha, accionHecha(ctx, v.serieId))
            } else {
                // Marcando… / en cola: el botón no hace nada, el toque cae al cuerpo (abre la app)
                rv.setOnClickPendingIntent(R.id.w_hecha, abrirApp(ctx, v.entrenoId))
            }
        }
        pintarDescanso(ctx, rv, v.descanso, compacto, ahora, sinMas15, layoutAlto)
        return rv
    }

    /** Línea secundaria; con poco alto y una cuenta atrás en marcha se oculta para que quepa la franja del descanso. */
    private fun pintarSecundario(rv: RemoteViews, v: VistaWidget, bajo: Boolean) {
        texto(rv, R.id.w_detalle, if (bajo && v.descanso != null) null else TextosWidget.secundario(v))
    }

    private fun texto(rv: RemoteViews, id: Int, t: String?) {
        if (t.isNullOrBlank()) {
            rv.setViewVisibility(id, View.GONE)
        } else {
            rv.setViewVisibility(id, View.VISIBLE)
            rv.setTextViewText(id, t)
        }
    }

    /** Fila de la cuenta atrás: Chronometer en cuenta atrás (lo dibuja el sistema, sin actualizaciones periódicas) o «En pausa». */
    private fun pintarDescanso(ctx: Context, rv: RemoteViews, d: DescansoWidget?, compacto: Boolean, ahora: Long, sinMas15: Boolean = false, layoutAlto: Boolean = false) {
        if (d == null) {
            rv.setViewVisibility(R.id.w_fila_descanso, View.GONE)
            rv.setChronometer(R.id.w_crono, SystemClock.elapsedRealtime(), null, false) // parado: no gasta
            return
        }
        rv.setViewVisibility(R.id.w_fila_descanso, View.VISIBLE)
        if (d.enPausa) {
            rv.setChronometer(R.id.w_crono, SystemClock.elapsedRealtime(), null, false)
            rv.setViewVisibility(R.id.w_crono, View.GONE)
            rv.setViewVisibility(R.id.w_pausa, View.VISIBLE)
            rv.setTextViewText(R.id.w_pausa, d.textoPausa ?: "")
        } else {
            val base = EstadoDescanso.disparoElapsed(d.finMs, ahora, SystemClock.elapsedRealtime())
            rv.setViewVisibility(R.id.w_pausa, View.GONE)
            rv.setViewVisibility(R.id.w_crono, View.VISIBLE)
            rv.setChronometerCountDown(R.id.w_crono, true)
            rv.setChronometer(R.id.w_crono, base, null, true)
        }
        // En el layout compacto no cabe el botón del descanso
        if (compacto) {
            rv.setViewVisibility(R.id.w_accion_descanso, View.GONE)
            rv.setViewVisibility(R.id.w_saltar_descanso, View.GONE)
        } else {
            // Layout normal con poco ancho: cronómetro más pequeño para que quepa con «Saltar» (el alto lleva el suyo en el XML)
            if (!layoutAlto) rv.setTextViewTextSize(R.id.w_crono, TypedValue.COMPLEX_UNIT_SP, if (sinMas15) 19f else 24f)
            rv.setViewVisibility(R.id.w_saltar_descanso, View.VISIBLE)
            rv.setTextViewText(R.id.w_saltar_descanso, TextosWidget.ETIQUETA_SALTAR)
            rv.setContentDescription(R.id.w_saltar_descanso, TextosWidget.DESCRIPCION_SALTAR)
            // Misma ACCION_CERRAR que la notificación, con origen=widget (el receptor decide si exige desbloqueo)
            rv.setOnClickPendingIntent(R.id.w_saltar_descanso, accionReceptor(ctx, DescansoReceiver.ACCION_CERRAR, PI_SALTAR))
            // Ancho justo (layout normal): sin «+15 s» para que el cronómetro y «Saltar» quepan; «Seguir» (pausa) se conserva
            rv.setViewVisibility(R.id.w_accion_descanso, if (sinMas15 && d.accion == AccionDescansoWidget.MAS15) View.GONE else View.VISIBLE)
            rv.setTextViewText(R.id.w_accion_descanso, d.etiquetaAccion)
            rv.setContentDescription(R.id.w_accion_descanso, if (d.accion == AccionDescansoWidget.MAS15) "Añadir 15 segundos al descanso" else "Reanudar el descanso")
            val (accion, codigo) = if (d.accion == AccionDescansoWidget.MAS15) DescansoReceiver.ACCION_MAS15 to PI_MAS15 else DescansoReceiver.ACCION_PAUSA to PI_PAUSA
            rv.setOnClickPendingIntent(R.id.w_accion_descanso, accionReceptor(ctx, accion, codigo))
        }
    }

    /** Toque en el cuerpo: abre MyPR con un enlace de la lista blanca de MainActivity/rutaDesdeUrl. */
    private fun abrirApp(ctx: Context, entrenoId: Long?): PendingIntent {
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(TextosWidget.uriCuerpo(entrenoId)), ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(ctx, PI_ABRIR, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Mismo intent que el «Hecha» de la notificación (acción + serie en la URI), con código propio. */
    private fun accionHecha(ctx: Context, serieId: Long): PendingIntent {
        val i = Intent(ctx, DescansoReceiver::class.java).setAction(DescansoReceiver.ACCION_HECHA)
            .setData(Uri.parse("mypr://hecha/$serieId")).putExtra(OrigenAccion.EXTRA, OrigenAccion.WIDGET)
        return PendingIntent.getBroadcast(ctx, PI_HECHA, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun accionReceptor(ctx: Context, accion: String, codigo: Int): PendingIntent {
        val i = Intent(ctx, DescansoReceiver::class.java).setAction(accion).putExtra(OrigenAccion.EXTRA, OrigenAccion.WIDGET)
        return PendingIntent.getBroadcast(ctx, codigo, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
