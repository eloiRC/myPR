package com.eloirebollo.mypr;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Los plugins propios se registran antes de super.onCreate (que inicializa el puente)
        // Volver desde «Recientes» recrea la actividad con el intent con el que nació: si fue un aviso (mypr://app/...),
        // no se debe reabrir aquel enlace
        Intent entrante = getIntent();
        if (entrante != null && (entrante.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            entrante.setData(null);
        }
        registerPlugin(DescansoPlugin.class);
        registerPlugin(HapticoPlugin.class);
        registerPlugin(NotificacionesPlugin.class);
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
