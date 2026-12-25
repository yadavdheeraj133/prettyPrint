import { Link } from 'react-router-dom'

const VARIANT_CLASS = {
  yellow: '',
  violet: 'v',
  white: 'g',
  mint: 'm',
  pink: 'p',
}

export default function Button({
  variant = 'yellow',
  size,
  to,
  href,
  className = '',
  children,
  type = 'button',
  ...rest
}) {
  const classes = [
    'btn',
    VARIANT_CLASS[variant] ?? '',
    size === 'small' ? 'sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  if (to) {
    return (
      <Link to={to} className={classes} {...rest}>
        {children}
      </Link>
    )
  }

  if (href) {
    return (
      <a href={href} className={classes} {...rest}>
        {children}
      </a>
    )
  }

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  )
}
