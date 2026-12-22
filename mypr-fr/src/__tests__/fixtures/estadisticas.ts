// Respuestas de ejemplo de POST /api/getEstadisticas (contrato §5.2) para pruebas y para ver la página sin Worker.
import { diasEntre, sumarDias } from '../../utils/rango';
import type { RespEstadisticas } from '../../utils/estadisticas';

const EJERCICIOS: RespEstadisticas['ejercicios'] = [
  { ejercicioId: 12, nombre: 'Sentadilla', archivado: false, unitat: 'reps', usaPes: true, grupos: [5, 6], sesiones: 6, series: 30, volumenKg: 15200 },
  { ejercicioId: 31, nombre: 'Press Banca', archivado: false, unitat: 'reps', usaPes: true, grupos: [1, 4], sesiones: 6, series: 24, volumenKg: 11800 },
  { ejercicioId: 44, nombre: 'Remo en polea', archivado: false, unitat: 'reps', usaPes: true, grupos: [2], sesiones: 5, series: 21, volumenKg: 8800 },
  { ejercicioId: 45, nombre: 'Dominadas', archivado: false, unitat: 'reps', usaPes: false, grupos: [2, 3], sesiones: 5, series: 18, volumenKg: 0 },
  { ejercicioId: 51, nombre: 'Plancha', archivado: false, unitat: 's', usaPes: false, grupos: [7], sesiones: 4, series: 12, volumenKg: 0 },
  { ejercicioId: 77, nombre: 'Hip thrust', archivado: false, unitat: 'reps', usaPes: true, grupos: [6], sesiones: 2, series: 8, volumenKg: 4100 },
];
const GRUPOS: RespEstadisticas['grupos'] = [
  { grupoId: 1, nombre: 'Pectoral', series: 48, volumenKg: 21400 },
  { grupoId: 2, nombre: 'Dorsal', series: 39, volumenKg: 8800 },
  { grupoId: 5, nombre: 'Cuádriceps', series: 30, volumenKg: 15200 },
  { grupoId: 6, nombre: 'Glúteo', series: 38, volumenKg: 19300 },
  { grupoId: 4, nombre: 'Tríceps', series: 24, volumenKg: 11800 },
  { grupoId: 3, nombre: 'Bíceps', series: 18, volumenKg: 0 },
  { grupoId: 7, nombre: 'Core', series: 12, volumenKg: 0 },
];

/** Respuesta determinista: entrena lunes, miércoles y sábado entre `desde` y `hasta` */
export function respuestaEjemplo(desde: string, hasta: string, hoy = hasta, opciones: { vacia?: boolean; sinDuracion?: boolean } = {}): RespEstadisticas {
  const n = diasEntre(desde, hasta);
  const dias: RespEstadisticas['dias'] = [];
  // Los días de las semanas del calendario que quedan fuera del rango también llegan
  const base = n < 84 ? sumarDias(hasta, -83) : desde;
  const diasDesde = sumarDias(base, -((new Date(base + 'T00:00:00Z').getUTCDay() + 6) % 7));
  if (!opciones.vacia) {
    for (let i = 0; i < 4000; i++) {
      const f = sumarDias(diasDesde, i);
      if (f > hasta) break;
      const dow = (new Date(f + 'T00:00:00Z').getUTCDay() + 6) % 7;
      if (dow === 0 || dow === 2 || dow === 5) dias.push({ fecha: f, entrenos: 1, series: 6 + ((i * 7) % 16), cargaTotal: 3000 + ((i * 131) % 4000) });
    }
  }
  const enRango = dias.filter((d) => d.fecha >= desde);
  return {
    v: 1, hoy,
    rango: { desde, hasta, dias: n },
    primeraSesion: opciones.vacia ? '2025-02-20' : '2025-02-20',
    totales: {
      sesiones: enRango.length, dias: enRango.length, series: enRango.reduce((a, d) => a + d.series, 0), volumenKg: enRango.reduce((a, d) => a + d.cargaTotal, 0),
      duracion: opciones.sinDuracion ? { mediaSeg: null, totalSeg: 0, medidas: 0 } : { mediaSeg: 3720, totalSeg: 33480, medidas: Math.min(9, enRango.length) },
    },
    anterior: { sesiones: Math.max(0, enRango.length - 2), dias: 11, series: 220, volumenKg: 74200 },
    racha: { actual: 6, mejor: 11, minDias: 2 },
    dias, diasDesde,
    grupos: opciones.vacia ? [] : GRUPOS,
    ejercicios: opciones.vacia ? [] : EJERCICIOS,
    records: opciones.vacia ? [] : [
      { ejercicioId: 12, fecha: sumarDias(hasta, -9), veces: 1, marca: { kg: 100, cantidad: 5 }, previa: { kg: 95, cantidad: 6 } },
      { ejercicioId: 51, fecha: sumarDias(hasta, -18), veces: 1, marca: { kg: 0, cantidad: 105 }, previa: { kg: 0, cantidad: 90 } },
      { ejercicioId: 31, fecha: sumarDias(hasta, -20), veces: 3, marca: { kg: 82.5, cantidad: 6 }, previa: { kg: 75, cantidad: 8 } },
    ],
    primeras: opciones.vacia ? [] : [{ ejercicioId: 77, fecha: sumarDias(hasta, -12), marca: { kg: 60, cantidad: 10 } }],
    ultimoRecordPrevio: opciones.vacia ? { ejercicioId: 12, fecha: '2026-11-03', nombre: 'Sentadilla' } : null,
  };
}
