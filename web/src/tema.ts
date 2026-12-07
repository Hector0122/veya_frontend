import { colors } from './theme/colors'

/** Pasa los colores de src/theme/colors.ts (los mismos de la app nativa) a variables CSS. */
export function aplicarTema() {
  const s = document.documentElement.style
  for (const [nombre, valor] of Object.entries(colors)) {
    if (typeof valor === 'string') s.setProperty(`--${nombre}`, valor)
  }
  for (const [estado, valor] of Object.entries(colors.status)) s.setProperty(`--status-${estado}`, valor)
}
