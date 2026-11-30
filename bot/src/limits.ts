/**
 * Fotos por post. Cada foto cuesta ~3 subrequests (getFile, descarga, blob) y
 * el plan gratuito permite 50 por invocacion; con 8 el peor caso ronda 38.
 */
export const MAX_PHOTOS_PER_POST = 8

/** Una sesion sin actividad se descarta a las 24 horas. */
export const SESSION_TTL_SECONDS = 24 * 60 * 60

/** Tope de texto acumulado por sesion (evita entradas gigantes a la IA). */
export const MAX_SESSION_CHARS = 30_000
export const MAX_SESSION_SEGMENTS = 80

/** Palabras minimas (sin contar marcadores de foto) para poder cerrar. */
export const MIN_WORDS_TO_CLOSE = 3

/** Espera para que terminen de llegar todas las fotos de un album. */
export const ALBUM_WAIT_SECONDS = 4
