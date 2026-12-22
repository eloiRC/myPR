import { crearEjercicio } from '../services/datos';
import { esFalloDeRed, TEXTO_NECESITA_CONEXION } from '../offline/glue';
import type { Unitat } from './medidas';

// Función para formatear el texto (primera letra mayúscula, resto minúsculas)
export const formatearTexto = (texto: string): string => {
    if (!texto) return '';
    return texto
        .split(' ')
        .map(palabra => palabra.charAt(0).toUpperCase() + palabra.slice(1).toLowerCase())
        .join(' ');
};

/**
 * Nombre que se guarda al editar: si no se ha cambiado, el que había; si se ha cambiado, solo se pone en mayúscula la
 * inicial de cada palabra y el resto queda como se ha escrito («Curl barra EZ», «Remo TRX»).
 */
export const nombreAlEditar = (escrito: string, anterior: string): string => {
    if (escrito === anterior || escrito.trim() === anterior) return anterior;
    return escrito.trim().replace(/(^|\s)(\p{Ll})/gu, (_, antes: string, letra: string) => antes + letra.toLocaleUpperCase('es'));
};

// Interfaz para el nuevo ejercicio
export interface NuevoEjercicio {
    Nom: string;
    gruposMusculares: number[];
    /** Cómo se mide la serie: repeticiones, segundos o metros (por defecto repeticiones) */
    unitat?: Unitat;
    /** Si usa peso externo (por defecto sí) */
    usaPes?: boolean;
}

// Función para guardar un nuevo ejercicio
export const guardarNuevoEjercicio = async (
    nuevoEjercicio: NuevoEjercicio,
    onSuccess: (ejercicioGuardado: any) => void,
    onError: (error: string) => void
): Promise<void> => {
    if (nuevoEjercicio.gruposMusculares.length === 0) {
        onError('Debes seleccionar al menos un grupo muscular');
        return;
    }

    if (nuevoEjercicio.gruposMusculares.length > 5) {
        onError('No puedes seleccionar más de 5 grupos musculares');
        return;
    }

    if (!nuevoEjercicio.Nom.trim()) {
        onError('El nombre del ejercicio no puede estar vacío');
        return;
    }

    try {
        const ejercicioGuardado = await crearEjercicio({
            nom: formatearTexto(nuevoEjercicio.Nom),
            grupsMusculars: nuevoEjercicio.gruposMusculares.filter(gm => gm !== null),
            unitat: nuevoEjercicio.unitat ?? 'reps',
            usaPes: nuevoEjercicio.usaPes ?? true
        });
        onSuccess(ejercicioGuardado.exerciciId);
    } catch (error) {
        console.error('Error al guardar el ejercicio:', error);
        onError(esFalloDeRed(error) ? `${TEXTO_NECESITA_CONEXION} para crear ejercicios.` : 'Error al guardar el ejercicio. Inténtalo de nuevo.');
    }
}; 