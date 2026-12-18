package com.eloirebollo.mypr

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Ajustes del widget del entreno: `configurar({ocultarPesos})` y `ajustes()`. */
@CapacitorPlugin(name = "Widget")
class WidgetPlugin : Plugin() {

    private fun respuesta(): JSObject {
        val o = JSObject()
        o.put("ocultarPesos", WidgetAjustes.ocultarPesos(context))
        return o
    }

    @PluginMethod
    fun configurar(call: PluginCall) {
        val v = call.getBoolean("ocultarPesos")
        if (v == null) {
            call.reject("Falta ocultarPesos")
            return
        }
        WidgetAjustes.guardarOcultarPesos(context, v)
        WidgetEntreno.actualizar(context) // el cambio se ve al instante en el widget
        call.resolve(respuesta())
    }

    @PluginMethod
    fun ajustes(call: PluginCall) {
        call.resolve(respuesta())
    }
}
