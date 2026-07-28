import { useId, type ReactNode } from 'react'

type Props = {
  label: string
  hint?: string
  error?: string
  children: (props: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': boolean }) => ReactNode
}

// A labelled control with its hint and error wired to it. The control is a
// render prop rather than a wrapped input so that a field can hold a select, a
// search box or anything else without this component growing a mode for each,
// and so the ids connecting label, hint and error are generated in one place
// instead of being invented by every caller.
export function Field({ label, hint, error, children }: Props) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined

  return <div className="field">
    <label className="field-label" htmlFor={id}>{label}</label>
    {children({ id, 'aria-describedby': describedBy, 'aria-invalid': Boolean(error) })}
    {error && <p className="field-error" id={errorId}>{error}</p>}
    {hint && <p className="field-hint" id={hintId}>{hint}</p>}
  </div>
}
