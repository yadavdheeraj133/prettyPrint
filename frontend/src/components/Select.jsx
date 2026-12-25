import { forwardRef } from 'react'

const Select = forwardRef(function Select(
  { label, id, name, hint, error, options = [], className = '', children, ...rest },
  ref
) {
  const selectId = id || name
  const describedBy = error
    ? `${selectId}-error`
    : hint
    ? `${selectId}-hint`
    : undefined

  return (
    <div className={className}>
      {label && <label htmlFor={selectId}>{label}</label>}
      <select
        ref={ref}
        id={selectId}
        name={name}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...rest}
      >
        {children ||
          options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
      </select>
      {hint && !error && (
        <p id={`${selectId}-hint`} className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${selectId}-error`} className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  )
})

export default Select
