package com.eloirebollo.mypr

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Háptica nativa: `reproducir({patron})` con la intensidad guardada, `configurar({intensidad})` y `capacidades()`. */
@CapacitorPlugin(name = "Haptico")
class HapticoPlugin : Plugin() {

    @PluginMethod
    fun reproducir(call: PluginCall) {
        val patron = PatronesHaptico.porNombre(call.getString("patron"))
        if (patron == null) {
            call.reject("Patrón desconocido")
            return
        }
        val via = HapticoMotor.reproducir(context, patron, vista = bridge?.webView)
        val o = JSObject()
        o.put("reproducido", via != null)
        o.put("via", via?.name)
        call.resolve(o)
    }

    @PluginMethod
    fun configurar(call: PluginCall) {
        val i = Intensidad.desde(call.getString("intensidad"))
        HapticoAlmacen.guardarIntensidad(context, i)
        val o = JSObject()
        o.put("intensidad", i.clave)
        call.resolve(o)
    }

    @PluginMethod
    fun capacidades(call: PluginCall) {
        val via = HapticoMotor.via(context)
        val o = JSObject()
        o.put("vibrador", via != null)
        o.put("via", via?.name)
        o.put("intensidad", HapticoAlmacen.intensidad(context).clave)
        call.resolve(o)
    }
}
