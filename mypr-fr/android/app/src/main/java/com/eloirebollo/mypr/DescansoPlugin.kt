package com.eloirebollo.mypr

import android.Manifest
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Temporizador de descanso nativo: notificación con cuenta atrás (SystemUI, sin servicio) + alarma exacta de fin.
 * La parte nativa es la fuente de verdad mientras corre; JS la lee con `estado()` y con el evento `cambio`.
 */
@CapacitorPlugin(
    name = "Descanso",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notificaciones")],
)
class DescansoPlugin : Plugin() {

    /** Mi oyente: al destruirse una instancia vieja no se anula el de la nueva. */
    private var miOyente: ((EstadoDescanso?) -> Unit)? = null
    private var miOyenteHecha: ((OrdenHecha) -> Unit)? = null

    override fun load() {
        DescansoNotificaciones.crearCanales(context)
        val oyente: (EstadoDescanso?) -> Unit = { e -> notifyListeners("cambio", aJson(e)) }
        miOyente = oyente
        DescansoControl.oyente = oyente
        // retainUntilConsumed: si JS aún no ha registrado su oyente (arranque en frío), el evento se guarda hasta que lo haga
        val oyenteHecha: (OrdenHecha) -> Unit = { o -> notifyListeners("hecha", aJson(o), true) }
        miOyenteHecha = oyenteHecha
        DescansoControl.oyenteHecha = oyenteHecha
    }

    override fun handleOnDestroy() {
        if (DescansoControl.oyente === miOyente) DescansoControl.oyente = null
        miOyente = null
        if (DescansoControl.oyenteHecha === miOyenteHecha) DescansoControl.oyenteHecha = null
        miOyenteHecha = null
    }

    /** Abre los ajustes de notificaciones de la app (cuando ya no se puede preguntar por el permiso). */
    private fun abrirAjustesNotificaciones() {
        val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(i)
        } catch (t: Throwable) {
            Log.w("Descanso", "No se pudieron abrir los ajustes de notificaciones", t)
        }
    }

    /** PluginCall.getLong solo acepta Long: los enteros pequeños (15000) llegan como Integer. */
    private fun numero(call: PluginCall, nombre: String): Long? = (call.data.opt(nombre) as? Number)?.toLong()

    private fun aJson(e: EstadoDescanso?): JSObject {
        val o = JSObject()
        o.put("activo", e != null)
        o.put("totalMs", e?.totalMs ?: 0L)
        o.put("finMs", e?.finMs ?: JSONObject.NULL)
        o.put("pausadoMs", e?.pausadoMs ?: JSONObject.NULL)
        return o
    }

    private fun aJson(o: OrdenHecha): JSObject {
        val j = JSObject()
        j.put("serieId", o.serieId)
        j.put("entrenoId", o.entrenoId)
        j.put("ts", o.ts)
        return j
    }

    /** Serie próxima que manda JS ({serieId, entrenoId, ejercicio, texto, contador}); null si falta o es inválida. */
    private fun proximaDe(call: PluginCall): ProximaSerie? {
        val o = call.data.optJSONObject("proxima") ?: return null
        if (!o.has("serieId")) return null
        val ejercicio = o.optString("ejercicio", "")
        val texto = o.optString("texto", "")
        if (ejercicio.isBlank() || texto.isBlank()) return null
        val contador = if (o.isNull("contador")) null else o.optString("contador", "").ifBlank { null }
        return ProximaSerie(o.optLong("serieId"), o.optLong("entrenoId"), ejercicio.take(80), texto.take(80), contador?.take(16))
    }

    private fun permisoNotificaciones(): String =
        if (Build.VERSION.SDK_INT < 33) {
            if (DescansoNotificaciones.puedeNotificar(context)) "granted" else "denied"
        } else {
            getPermissionState("notificaciones").toString()
        }

    private fun alarmaExacta(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
    }

    private fun promovidas(): Boolean {
        if (Build.VERSION.SDK_INT < 36) return false
        return try {
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).canPostPromotedNotifications()
        } catch (t: Throwable) {
            false
        }
    }

    private fun estadoPermisos(): JSObject {
        val o = JSObject()
        o.put("notificaciones", permisoNotificaciones())
        o.put("notificacionesActivas", DescansoNotificaciones.puedeNotificar(context))
        o.put("finCanalActivo", DescansoNotificaciones.canalFinActivo(context, DescansoAlmacen.sonido(context)))
        o.put("alarmaExacta", alarmaExacta())
        o.put("liveUpdates", promovidas())
        return o
    }

    @PluginMethod
    fun iniciar(call: PluginCall) {
        val fin = numero(call, "finMs")
        val total = numero(call, "totalMs")
        if (fin == null || total == null) {
            call.reject("Faltan finMs o totalMs")
            return
        }
        val e = DescansoControl.iniciar(context, fin, total, call.getString("ejercicio"), call.getString("siguiente"), proximaDe(call), SonidoDescanso.resolver(call.getString("sonido"), call.getBoolean("sonidoComoAlarma")))
        if (e == null) {
            call.reject("totalMs debe ser positivo")
            return
        }
        // Primer uso: se pide POST_NOTIFICATIONS en este momento, no al arrancar la app
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notificaciones") == PermissionState.PROMPT) {
            requestPermissionForAlias("notificaciones", call, "tras_permiso_inicio")
        } else {
            if (!DescansoNotificaciones.puedeNotificar(context)) Log.w("Descanso", "Notificaciones denegadas: solo funcionará el temporizador web")
            call.resolve(estadoPermisos())
        }
    }

    @PermissionCallback
    fun tras_permiso_inicio(call: PluginCall) {
        if (DescansoNotificaciones.puedeNotificar(context)) {
            DescansoControl.repintar(context)
        } else {
            Log.w("Descanso", "El usuario denegó las notificaciones: sigue el temporizador web y la alarma sin aviso visible")
        }
        call.resolve(estadoPermisos())
    }

    @PluginMethod
    fun pausar(call: PluginCall) {
        DescansoControl.pausar(context, numero(call, "restanteMs"))
        call.resolve()
    }

    @PluginMethod
    fun reanudar(call: PluginCall) {
        DescansoControl.reanudar(context, numero(call, "finMs"))
        call.resolve()
    }

    @PluginMethod
    fun ajustar(call: PluginCall) {
        val delta = numero(call, "deltaMs")
        if (delta == null) {
            call.reject("Falta deltaMs")
            return
        }
        DescansoControl.ajustar(context, delta)
        call.resolve()
    }

    @PluginMethod
    fun cerrar(call: PluginCall) {
        DescansoControl.cerrar(context, avisarAJs = false)
        call.resolve()
    }

    /** La serie que toca ha cambiado (marcada, desmarcada, editada, otro entreno) o ya no hay ninguna (null). */
    @PluginMethod
    fun actualizarProxima(call: PluginCall) {
        DescansoControl.actualizarProxima(context, proximaDe(call), call.getBoolean("completado") ?: false)
        call.resolve()
    }

    /** Cierre de sesión o cambio de usuario: borra serie próxima, órdenes, «completado» y descanso, y repinta widget y notificación. */
    @PluginMethod
    fun limpiarUsuario(call: PluginCall) {
        DescansoControl.limpiarUsuario(context)
        call.resolve()
    }

    /** Órdenes «Hecha» pendientes de ejecutar (las que se pulsaron con la app cerrada o con JS parado). */
    @PluginMethod
    fun ordenesHecha(call: PluginCall) {
        val arr = org.json.JSONArray()
        DescansoControl.ordenes(context).forEach { arr.put(aJson(it)) }
        val r = JSObject()
        r.put("ordenes", arr)
        call.resolve(r)
    }

    /** JS ha ejecutado la orden: se borra y la notificación pasa a la serie siguiente (o a «Entreno completado»). */
    @PluginMethod
    fun confirmarHecha(call: PluginCall) {
        val serie = numero(call, "serieId")
        if (serie == null) {
            call.reject("Falta serieId")
            return
        }
        // Sin «proxima» en la llamada (orden caducada): no se toca la serie próxima vigente
        DescansoControl.confirmarHecha(context, serie, proximaDe(call), call.getBoolean("completado") ?: false, cambiarProxima = call.data.has("proxima"))
        call.resolve()
    }

    @PluginMethod
    fun estado(call: PluginCall) {
        call.resolve(aJson(DescansoControl.consultar(context)))
    }

    @PluginMethod
    fun quitarAvisoFin(call: PluginCall) {
        DescansoControl.quitarAvisoFin(context)
        call.resolve()
    }

    /** «Probar»: reproduce el sonido elegido (`sonido`; sin él, el guardado) con el canal de audio de su tipo; avisa si ese volumen está a cero. */
    @PluginMethod
    fun probarSonido(call: PluginCall) {
        val sonido = SonidoDescanso.resolver(call.getString("sonido"), call.getBoolean("sonidoComoAlarma")) ?: DescansoAlmacen.sonido(context)
        val o = JSObject()
        o.put("sonido", sonido.clave)
        val r = SonidoPrueba.reproducir(context, sonido)
        o.put("reproducido", r.reproducido)
        o.put("volumenCero", r.volumenCero)
        call.resolve(o)
    }

    /**
     * El usuario elige sonido en el selector: se guarda ya (sin esperar al siguiente descanso) para que el aviso de un descanso
     * en curso, los descansos iniciados desde widget/notificación y la comprobación del canal usen el sonido elegido.
     */
    @PluginMethod
    fun guardarSonido(call: PluginCall) {
        val sonido = TipoSonido.desde(call.getString("sonido"))
        if (sonido == null) {
            call.reject("Sonido desconocido")
            return
        }
        DescansoAlmacen.guardarSonido(context, sonido)
        call.resolve(estadoPermisos())
    }

    @PluginMethod
    fun permisos(call: PluginCall) {
        call.resolve(estadoPermisos())
    }

    @PluginMethod
    fun solicitarPermisos(call: PluginCall) {
        val estadoPermiso = if (Build.VERSION.SDK_INT >= 33) getPermissionState("notificaciones") else PermissionState.GRANTED
        if (estadoPermiso == PermissionState.PROMPT || estadoPermiso == PermissionState.PROMPT_WITH_RATIONALE) {
            requestPermissionForAlias("notificaciones", call, "tras_solicitar")
        } else {
            // Ya no se puede preguntar (denegado de forma permanente) o está concedido pero bloqueado en los ajustes
            if (!DescansoNotificaciones.puedeNotificar(context) ||
                !DescansoNotificaciones.canalFinActivo(context, DescansoAlmacen.sonido(context))
            ) abrirAjustesNotificaciones()
            call.resolve(estadoPermisos())
        }
    }

    @PermissionCallback
    fun tras_solicitar(call: PluginCall) {
        call.resolve(estadoPermisos())
    }
}
