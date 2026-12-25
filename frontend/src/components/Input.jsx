import { forwardRef } from 'react'

const Input = forwardRef(function Input(
  { label, id, name, hint, error, className = '', ...rest },
  ref
) {
  const inputId = id || name
  const describedBy = error
    ? `${inputId}-error`
    : hint
    ? `${inputId}-hint`
    : undefined

  return (
    <div className={className}>
      {label && <label htmlFor={inputId}>{label}</label>}
      <input
        ref={ref}
        id={inputId}
        name={name}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {hint && !error && (
        <p id={`${inputId}-hint`} className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${inputId}-error`} className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  )
})

export default Input
