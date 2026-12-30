import { useSyncExternalStore } from 'react'

// Misma API que react-native-toast-message (la usaba la app nativa): los hooks llaman
// `Toast.show({ type, text1 })` y <Toaster /> los muestra unos segundos.
type Accion = { label: string; onClick: () => void }
type Item = { id: number; type: 'success' | 'error'; text1: string; accion?: Accion }

let items: Item[] = []
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())
let siguiente = 0

const quitar = (item: Item) => {
  items = items.filter((i) => i !== item)
  avisar()
}

export const Toast = {
  /** Con `accion` lleva un botón y se queda más tiempo, para que alcance a tocarse. */
  show({ type = 'success', text1, accion }: { type?: Item['type']; text1: string; accion?: Accion }) {
    const item: Item = { id: siguiente++, type, text1, accion }
    items = [...items, item]
    avisar()
    setTimeout(() => quitar(item), accion ? 7000 : 3000)
  },
}

export function Toaster() {
  const lista = useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => items,
  )
  return (
    <div className="toasts" role="status" aria-live="polite">
      {lista.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          {t.text1}
          {t.accion ? (
            <button
              type="button"
              className="enlace"
              onClick={() => {
                t.accion!.onClick()
                quitar(t)
              }}
            >
              {t.accion.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}
