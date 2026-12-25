export default function Chip({ color = '', className = '', children, ...rest }) {
  return (
    <span className={`chip ${color} ${className}`.trim()} {...rest}>
      {children}
    </span>
  )
}
