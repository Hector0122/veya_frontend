// Validación de entrada en el borde (antes class-validator en los DTO de Nest).
// Igual que el ValidationPipe con `whitelist`: solo pasan los campos conocidos;
// `undefined` y `null` no se validan (como @IsOptional).
import { badRequest } from './http'
import { ContentStatus } from './common/constants/content.constants'

export const STATUSES: string[] = Object.values(ContentStatus)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: string) => UUID_RE.test(v)

type Rule = { oneOf: string[] } | { int: [min: number, max?: number] } | 'boolean' | 'string' | 'uuid'

export function validate(body: unknown, rules: Record<string, Rule>, required: string[] = []): Record<string, unknown> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const errors: string[] = []
  for (const [key, rule] of Object.entries(rules)) {
    const v = input[key]
    if (v === undefined || v === null) {
      if (required.includes(key)) errors.push(`${key} es obligatorio`)
      else if (v === null) out[key] = null
      continue
    }
    const ok =
      rule === 'boolean' ? typeof v === 'boolean'
      : rule === 'string' ? typeof v === 'string'
      : rule === 'uuid' ? typeof v === 'string' && isUuid(v)
      : 'oneOf' in rule ? rule.oneOf.includes(v as string)
      : Number.isInteger(v) && (v as number) >= rule.int[0] && (rule.int[1] === undefined || (v as number) <= rule.int[1])
    if (ok) out[key] = v
    else errors.push(
      typeof rule === 'string' ? `${key} debe ser ${rule}`
      : 'oneOf' in rule ? `${key} debe ser uno de: ${rule.oneOf.join(', ')}`
      : `${key} debe ser un entero entre ${rule.int[0]} y ${rule.int[1] ?? '∞'}`,
    )
  }
  if (errors.length) throw badRequest(errors)
  return out
}
