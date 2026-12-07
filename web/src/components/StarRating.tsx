/** Calificación de 1 a 5 estrellas. */
export function StarRating({ value, onChange, size = 26 }: { value: number | null; onChange?: (value: number) => void; size?: number }) {
  return (
    <div className="estrellas" role="radiogroup" aria-label="Calificación">
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = (value ?? 0) >= star
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} de 5`}
            className={`estrella${filled ? ' llena' : ''}${value === star ? ' elegida' : ''}`}
            style={{ fontSize: size }}
            disabled={!onChange}
            onClick={() => onChange?.(star)}
          >
            {filled ? '★' : '☆'}
          </button>
        )
      })}
    </div>
  )
}
