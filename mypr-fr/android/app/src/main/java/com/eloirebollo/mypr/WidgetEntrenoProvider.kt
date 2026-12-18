package com.eloirebollo.mypr

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/**
 * Tras reiniciar el móvil o actualizar el APK el sistema reenvía APPWIDGET_UPDATE (onUpdate): no hace falta BOOT_COMPLETED.
 * Widget del entreno en curso (RemoteViews). Todo el pintado va en WidgetEntreno.actualizar, que solo lee
 * SharedPreferences (nada bloqueante: cabe de sobra en el límite del receptor). Sin actualizaciones periódicas.
 */
class WidgetEntrenoProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetEntreno.actualizar(context)
    }

    /** Cambió el tamaño (redimensionado, giro): puede tocar cambiar entre el layout normal y el compacto. */
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        WidgetEntreno.actualizar(context)
    }
}
