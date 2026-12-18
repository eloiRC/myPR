"""Genera android/app/src/main/res/raw/tap_fin.wav: dos «taps» secos para el aviso de fin del descanso.

Sonido propio (seno puro con envolvente), sin derechos de terceros. Mono, 44,1 kHz, 16 bits.
Uso: python scripts/generar-sonido-tap.py   (desde mypr-fr)
"""
import math
import struct
import wave
from pathlib import Path

TASA = 44100
FRECUENCIA = 1200.0       # Hz
DECAIMIENTO = 0.060       # s: constante de tiempo de la envolvente exponencial
DURACION_TAP = 0.30       # s: se corta cuando la envolvente ya es inaudible
SEPARACION = 0.120        # s entre el inicio del primer tap y el del segundo
PICO = 0.89               # ~ -1 dBFS: normalizado sin recorte
FUNDIDO_FINAL = 0.004     # s: rampa corta al final para no dejar clic

DESTINO = Path(__file__).resolve().parent.parent / "android" / "app" / "src" / "main" / "res" / "raw" / "tap_fin.wav"


def generar() -> list[float]:
    total = int((SEPARACION + DURACION_TAP) * TASA)
    muestras = [0.0] * total
    for inicio_s in (0.0, SEPARACION):
        inicio = int(inicio_s * TASA)
        for i in range(int(DURACION_TAP * TASA)):
            t = i / TASA
            muestras[inicio + i] += math.sin(2 * math.pi * FRECUENCIA * t) * math.exp(-t / DECAIMIENTO)
    n_fundido = int(FUNDIDO_FINAL * TASA)
    for i in range(n_fundido):
        muestras[total - 1 - i] *= i / n_fundido
    maximo = max(abs(m) for m in muestras)
    return [m / maximo * PICO for m in muestras]


def main() -> None:
    muestras = generar()
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(DESTINO), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TASA)
        w.writeframes(b"".join(struct.pack("<h", round(m * 32767)) for m in muestras))
    print(f"{DESTINO} ({DESTINO.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
