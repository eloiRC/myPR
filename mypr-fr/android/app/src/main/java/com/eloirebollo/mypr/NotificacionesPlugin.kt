package com.eloirebollo.mypr

import android.Manifest
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** Avisos locales de la app que no son del descanso: de momento, la respuesta del entrenador IA. */
@CapacitorPlugin(
    name = "Notificaciones",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notificaciones")],
)
class NotificacionesPlugin : Plugin() {

    private fun estado(): JSObject {
        val o = JSObject()
        o.put("activas", DescansoNotificaciones.puedeNotificar(context))
        return o
    }

    @PluginMethod
    fun mostrarCoach(call: PluginCall) {
        val id = (call.data.opt("entrenoId") as? Number)?.toLong()
        val mostrada = NotificacionesCoach.mostrar(context, call.getString("titulo"), call.getString("texto"), id)
        val o = JSObject()
        o.put("mostrada", mostrada)
        call.resolve(o)
    }

    @PluginMethod
    fun quitarCoach(call: PluginCall) {
        NotificacionesCoach.quitar(context)
        call.resolve()
    }

    /** Pregunta por POST_NOTIFICATIONS solo si aún se puede preguntar (Android 13+); nunca abre los ajustes. */
    @PluginMethod
    fun solicitarPermiso(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notificaciones") == PermissionState.PROMPT) {
            requestPermissionForAlias("notificaciones", call, "tras_solicitar")
        } else {
            call.resolve(estado())
        }
    }

    @PermissionCallback
    fun tras_solicitar(call: PluginCall) {
        call.resolve(estado())
    }
}
